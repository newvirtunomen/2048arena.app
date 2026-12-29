/* 2048 Arena v2.0.0 — AI Lab 2.0: 4 Performance Tiers & Real-Time AI Coach (Sec 5.2, 5.4)
 * - 4 Performance Profiles: eco | balanced | performance | research (auto-selected by device capability)
 * - Live 4-direction AI Coach: candidate evaluations, expected afterstate boards, empty delta,
 *   merge count, monotonicity, corner retention, risk level, short-term vs long-term value split,
 *   and explicit epistemic distinction (heuristic score vs search expectation vs empirical stats).
 * - Post-Game Coach Report: overall grade, blunders, best moves, collapse cause & study plan.
 */
(function (root) {
  "use strict";

  const PERF_PREF_KEY = "arena2048_ai_perf_tier_v2";

  const PERFORMANCE_PROFILES = {
    eco: {
      id: "eco",
      labelEn: "Eco (Battery & Thermal Friendly)",
      labelZh: "节能档（低功耗/移动端友好）",
      depth: 1,
      maxNodes: 2500,
      timeBudgetMs: 6,
      useWasm: true,
      use2PlyNTuple: false,
      autoMoveDelayMs: 260,
    },
    balanced: {
      id: "balanced",
      labelEn: "Balanced (Default)",
      labelZh: "均衡档（推荐默认）",
      depth: 2,
      maxNodes: 16000,
      timeBudgetMs: 14,
      useWasm: true,
      use2PlyNTuple: true,
      autoMoveDelayMs: 130,
    },
    performance: {
      id: "performance",
      labelEn: "Performance (WASM + SIMD Master)",
      labelZh: "性能档（WASM + SIMD 大师）",
      depth: 3,
      maxNodes: 60000,
      timeBudgetMs: 32,
      useWasm: true,
      use2PlyNTuple: true,
      autoMoveDelayMs: 65,
    },
    research: {
      id: "research",
      labelEn: "Research (Max Depth & Multi-Algo)",
      labelZh: "研究档（全预算/算法实验）",
      depth: 3,
      maxNodes: 180000,
      timeBudgetMs: 80,
      useWasm: true,
      use2PlyNTuple: true,
      autoMoveDelayMs: 40,
    },
  };

  function detectDefaultProfile() {
    try {
      const saved = localStorage.getItem(PERF_PREF_KEY);
      if (saved && PERFORMANCE_PROFILES[saved]) return saved;
    } catch {}
    const cores = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
    const mem = typeof navigator !== "undefined" && navigator.deviceMemory ? navigator.deviceMemory : 4;
    const isSmall = typeof window !== "undefined" && window.innerWidth < 520;
    if (cores <= 2 || mem <= 2) return "eco";
    if (isSmall && cores <= 4) return "eco";
    if (cores >= 8 && mem >= 8 && !isSmall) return "performance";
    return "balanced";
  }

  function getPerformanceProfile(tierId) {
    const id = PERFORMANCE_PROFILES[tierId] ? tierId : detectDefaultProfile();
    return PERFORMANCE_PROFILES[id];
  }

  function setPerformanceProfile(tierId) {
    if (!PERFORMANCE_PROFILES[tierId]) return getPerformanceProfile();
    try { localStorage.setItem(PERF_PREF_KEY, tierId); } catch {}
    return PERFORMANCE_PROFILES[tierId];
  }

  function countEmpties(grid) {
    let n = 0;
    for (let r = 0; r < grid.length; r++) for (let c = 0; c < grid[r].length; c++) if (grid[r][c] === 0) n++;
    return n;
  }

  function countAdjacentMerges(grid) {
    const N = grid.length;
    let m = 0;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const v = grid[r][c];
        if (v <= 0) continue;
        if (c + 1 < N && grid[r][c + 1] === v) m++;
        if (r + 1 < N && grid[r + 1][c] === v) m++;
      }
    }
    return m;
  }

  function isMaxInCorner(grid) {
    const N = grid.length;
    let mx = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (grid[r][c] > mx) mx = grid[r][c];
    if (mx <= 2) return true;
    return grid[0][0] === mx || grid[0][N - 1] === mx || grid[N - 1][0] === mx || grid[N - 1][N - 1] === mx;
  }

  function computeMonotonicityPct(grid) {
    const N = grid.length;
    let good = 0, total = 0;
    for (let r = 0; r < N; r++) {
      let inc = 0, dec = 0;
      for (let c = 0; c < N - 1; c++) {
        if (grid[r][c] <= grid[r][c + 1]) inc++;
        if (grid[r][c] >= grid[r][c + 1]) dec++;
      }
      good += Math.max(inc, dec);
      total += N - 1;
    }
    for (let c = 0; c < N; c++) {
      let inc = 0, dec = 0;
      for (let r = 0; r < N - 1; r++) {
        if (grid[r][c] <= grid[r + 1][c]) inc++;
        if (grid[r][c] >= grid[r + 1][c]) dec++;
      }
      good += Math.max(inc, dec);
      total += N - 1;
    }
    return Math.round((good / Math.max(1, total)) * 100);
  }

  function classifyRisk(empties, merges, inCorner) {
    if (empties <= 1 && merges === 0) return { level: "critical", labelEn: "Critical (Near Deadlock)", labelZh: "危急（濒临死局）" };
    if (empties <= 2 || !inCorner) return { level: "high", labelEn: "High Risk", labelZh: "高风险" };
    if (empties <= 4) return { level: "medium", labelEn: "Moderate", labelZh: "中等风险" };
    return { level: "low", labelEn: "Stable", labelZh: "局势稳健" };
  }

  /**
   * Analyze all 4 candidate moves for AI Coach in Free Practice mode.
   */
  function analyzePositionForCoach(grid, opts = {}) {
    const ai = root.Game2048AI;
    const core = root.Game2048Core;
    if (!Array.isArray(grid) || grid.length !== 4 || !core) return null;
    const prof = getPerformanceProfile(opts.tier);
    const dirNames = ["↑ Up", "↓ Down", "← Left", "→ Right"];
    const baseEmpties = countEmpties(grid);

    // Search expectation scores via WASM or Expectimax
    let searchRes = null;
    const wasm = root.Game2048WasmAI;
    if (prof.useWasm && wasm && wasm.isReady && wasm.isReady()) {
      searchRes = wasm.findBestMove(grid, { depth: Math.min(2, prof.depth), maxNodes: prof.maxNodes });
    }
    if (!searchRes && ai && ai.evaluateDirectionsExpectimax) {
      searchRes = ai.evaluateDirectionsExpectimax(grid, Math.min(2, prof.depth));
    }

    // Optional N-Tuple learned value estimate (long-term expected remaining score)
    const ntNet = root.Game2048NTuple ? root.Game2048NTuple.getSharedNTupleNet(true) : null;

    const candidates = [];
    let bestDir = -1;
    let bestLongTerm = -Infinity;

    for (let d = 0; d < 4; d++) {
      const mv = core.moveMatrixPure(grid, d, "normal");
      if (!mv.moved) {
        candidates.push({ dir: d, label: dirNames[d], legal: false });
        continue;
      }
      const after = mv.grid;
      const empAfter = countEmpties(after);
      const mergesAfter = countAdjacentMerges(after);
      const monoPct = computeMonotonicityPct(after);
      const inCorner = isMaxInCorner(after);
      const risk = classifyRisk(empAfter, mergesAfter, inCorner);
      const sArr = searchRes ? (searchRes.scores || searchRes.dirScores) : null;
      const searchVal = Array.isArray(sArr) && Number.isFinite(sArr[d])
        ? Math.round(sArr[d])
        : null;
      let ntVal = null;
      if (ntNet && typeof ntNet.evaluateGrid === "function") {
        ntVal = Math.round(mv.gained + ntNet.evaluateGrid(after));
      }
      const longTermRank = searchVal !== null ? searchVal : (ntVal !== null ? ntVal : (mv.gained + empAfter * 120 + monoPct * 8));
      if (longTermRank > bestLongTerm) {
        bestLongTerm = longTermRank;
        bestDir = d;
      }
      candidates.push({
        dir: d,
        label: dirNames[d],
        legal: true,
        afterGrid: after,
        shortTermGain: mv.gained,
        longTermExpectation: longTermRank,
        ntupleExpectedRemaining: ntVal,
        emptyAfter: empAfter,
        emptyDelta: empAfter - baseEmpties,
        mergeOpportunities: mergesAfter,
        monotonicityPct: monoPct,
        maxInCorner: inCorner,
        risk,
      });
    }

    const bestCand = candidates.find((c) => c.dir === bestDir) || null;
    const greedyBest = candidates.filter((c) => c.legal).sort((a, b) => b.shortTermGain - a.shortTermGain)[0] || null;
    const shortVsLongDiverge = Boolean(bestCand && greedyBest && bestCand.dir !== greedyBest.dir);

    return {
      profile: prof.id,
      backend: searchRes && searchRes.backend ? searchRes.backend : "js_expectimax",
      recommendedDir: bestDir,
      recommendedLabel: bestCand ? bestCand.label : "--",
      candidates,
      shortVsLongDiverge,
      shortVsLongNote: shortVsLongDiverge
        ? `Short-term greedy prefers ${greedyBest.label} (+${greedyBest.shortTermGain}), while long-term search prefers ${bestCand.label} (better structure/empties).`
        : "Short-term merge gain aligns with long-term positional expectation.",
      epistemicDisclaimer: {
        en: "Values combine depth-bounded Expectimax heuristic estimates & N-Tuple RL value approximations — not guaranteed optimal play under random spawns.",
        zh: "估值结合有限深度 Expectimax 启发式搜索与 N-Tuple 价值网络近似估计，在随机出块下不代表绝对最优解。",
      },
    };
  }

  /**
   * Generate structured Post-Game Coach Report from a recorded frame timeline.
   */
  function generatePostGameReport(frames = [], runMeta = {}) {
    const valid = Array.isArray(frames) ? frames : [];
    const sampleStep = Math.max(1, Math.floor(valid.length / 24));
    let checked = 0, optimalMatches = 0, blunders = 0, cornerBreaks = 0;
    const keyBlunders = [];
    const bestMoves = [];
    const ai = root.Game2048AI;

    for (let i = 0; i < valid.length - 1; i += sampleStep) {
      const f = valid[i];
      const nxt = valid[i + 1];
      if (!f || !Array.isArray(f.grid) || f.grid.length !== 4) continue;
      const beforeCorner = isMaxInCorner(f.grid);
      const afterCorner = nxt && nxt.grid ? isMaxInCorner(nxt.grid) : beforeCorner;
      if (beforeCorner && !afterCorner) cornerBreaks++;

      if (ai && ai.evaluateDirectionsExpectimax) {
        const res = ai.evaluateDirectionsExpectimax(f.grid, 1);
        const dScores = res ? (res.scores || res.dirScores) : null;
        if (res && res.bestDir >= 0 && Array.isArray(dScores)) {
          checked++;
          const played = nxt ? Number(nxt.dir) : -1;
          if (played === res.bestDir) {
            optimalMatches++;
            if (nxt && nxt.delta >= 64 && bestMoves.length < 3) {
              bestMoves.push({ step: i + 1, dir: played, delta: nxt.delta, score: nxt.score });
            }
          } else if (played >= 0 && Number.isFinite(dScores[played]) && Number.isFinite(dScores[res.bestDir])) {
            const gap = dScores[res.bestDir] - dScores[played];
            if (gap > 2500) {
              blunders++;
              if (keyBlunders.length < 5) {
                keyBlunders.push({ step: i + 1, playedDir: played, betterDir: res.bestDir, scoreGap: Math.round(gap) });
              }
            }
          }
        }
      }
    }

    const lastGrid = valid.length ? valid[valid.length - 1].grid : null;
    const diag = lastGrid && lastGrid.length === 4 && root.Game2048NTuple
      ? root.Game2048NTuple.diagnoseFailureCauses(lastGrid)
      : null;

    const matchRate = checked > 0 ? Math.round((optimalMatches / checked) * 100) : 0;
    const grade = matchRate >= 85 && blunders <= 1 ? "S" : (matchRate >= 72 ? "A" : (matchRate >= 58 ? "B" : (matchRate >= 42 ? "C" : "D")));
    const weaknesses = [];
    if (cornerBreaks >= 2) weaknesses.push({ code: "corner_drift", en: "Max tile left its corner anchor multiple times", zh: "最大块多次脱离锚定角落" });
    if (blunders >= 3) weaknesses.push({ code: "tactical_blunder", en: `${blunders} high-cost positional mistakes detected`, zh: `检测到 ${blunders} 次高代价走位失误` });
    if (diag && diag.causes && diag.causes[0]) {
      weaknesses.push({ code: diag.causes[0].code, en: diag.causes[0].en || diag.causes[0].code, zh: diag.causes[0].zh || diag.causes[0].code });
    }

    const recommendedLessons = root.Game2048Training && typeof root.Game2048Training.recommendAdaptiveTraining === "function"
      ? root.Game2048Training.recommendAdaptiveTraining([runMeta], keyBlunders.map(() => ({ grade: "blunder" })))
      : [];

    return {
      grade,
      sampledMoves: checked,
      aiAgreementPct: matchRate,
      blunders,
      cornerBreaks,
      keyBlunders,
      bestMoves,
      collapseDiagnosis: diag,
      weaknesses,
      recommendedLessons: recommendedLessons.slice(0, 3),
    };
  }

  const api = {
    PERFORMANCE_PROFILES,
    detectDefaultProfile,
    getPerformanceProfile,
    setPerformanceProfile,
    analyzePositionForCoach,
    generatePostGameReport,
  };

  root.Game2048Coach = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
