/* 2048 Arena v2.0.0 — Full-Featured Replay Studio 2.0 (Sec 3.3)
 * Real event-based replay engine supporting:
 *  - Playback speeds: 0.25x, 0.5x, 1x, 2x, 4x, 8x
 *  - Step forward/back & scrub bar
 *  - Key moment markers (milestones, big merges, blunders)
 *  - SVG score curve & move direction distribution chart
 *  - AI recommended move comparison per frame
 *  - Branch simulation ("Practice From Here")
 *  - Shareable URL codec, JSON export/import & Server Replay Verification badge
 */
(function (root) {
  "use strict";

  const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
  const DIR_NAMES = ["↑ Up", "↓ Down", "← Left", "→ Right", "↗ NE", "↙ SW"];

  /**
   * Build frame-by-frame timeline from a RunDescriptor or recorded moves+snapshots.
   * @param {object} descriptor
   */
  function buildTimeline(descriptor) {
    const eng = root.Game2048Engine;
    if (!descriptor || typeof descriptor !== "object") return { ok: false, error: "Invalid replay payload" };

    // Case 1: Deterministic RunDescriptor v1 with events + seed -> reconstruct exact frames
    if (eng && Array.isArray(descriptor.events) && descriptor.events.length && descriptor.seed) {
      const rp = eng.replayRunDescriptor(descriptor);
      if (!rp.ok) return { ok: false, error: rp.error || "Replay failed" };
      const dirCounts = [0, 0, 0, 0, 0, 0];
      const keyMoments = [];
      const rpFrames = Array.isArray(rp.frames) && rp.frames.length ? rp.frames : null;
      const frames = [];
      if (rpFrames) {
        let prevSc = 0, prevMax = 2;
        for (let i = 0; i < rpFrames.length; i++) {
          const rf = rpFrames[i];
          const g = (rf.grid || rf.m || []).map((r) => r.slice());
          const d = Number(rf.dir ?? rf.d ?? -1);
          if (i > 0 && d >= 0 && d < dirCounts.length) dirCounts[d]++;
          const sc = Number(rf.score ?? rf.s ?? 0);
          const delta = Math.max(0, sc - prevSc);
          const curMax = eng.getGridMaxTile ? eng.getGridMaxTile(g) : Math.max(2, ...g.flat().filter((v) => v > 0));
          frames.push({
            step: i,
            dir: d,
            grid: g,
            score: sc,
            delta,
            maxTile: curMax,
            spawn: rf.spawn || null,
            hash: eng.computeBoardHash(g, { score: sc, moves: i }),
          });
          if (i > 0 && curMax > prevMax && curMax >= 128) {
            keyMoments.push({ step: i, kind: "milestone", label: `${curMax} Tile`, score: sc });
            prevMax = curMax;
          } else if (delta >= 256) {
            keyMoments.push({ step: i, kind: "big_merge", label: `+${delta}`, score: sc });
          }
          prevSc = sc;
        }
      } else {
        const specInput = descriptor.rules || descriptor.ruleSpec || { mode: descriptor.mode || "normal", boardSize: descriptor.boardSize || 4 };
        const initGrid = descriptor.initialBoard || descriptor.initialGrid || null;
        const st = eng.createGameState(specInput, descriptor.seed, initGrid);
        frames.push({
          step: 0,
          dir: -1,
          grid: st.grid.map((r) => r.slice()),
          score: st.score,
          delta: 0,
          maxTile: eng.getGridMaxTile(st.grid),
          hash: eng.computeBoardHash(st.grid, { score: st.score, moves: 0 }),
        });
        let prevMax = frames[0].maxTile;
        for (let i = 0; i < descriptor.events.length; i++) {
          const ev = descriptor.events[i];
          if (!ev || ev.t !== "move") continue;
          const d = Number(ev.d);
          if (d >= 0 && d < dirCounts.length) dirCounts[d]++;
          const beforeSc = st.score;
          const stepRes = eng.stepGameState(st, d);
          if (!stepRes.moved) continue;
          const delta = st.score - beforeSc;
          const curMax = eng.getGridMaxTile(st.grid);
          const frameIdx = frames.length;
          frames.push({
            step: frameIdx,
            dir: d,
            grid: st.grid.map((r) => r.slice()),
            score: st.score,
            delta,
            maxTile: curMax,
            spawn: stepRes.spawn || null,
            hash: eng.computeBoardHash(st.grid, { score: st.score, moves: frameIdx }),
          });
          if (curMax > prevMax && curMax >= 128) {
            keyMoments.push({ step: frameIdx, kind: "milestone", label: `${curMax} Tile`, score: st.score });
            prevMax = curMax;
          } else if (delta >= 256) {
            keyMoments.push({ step: frameIdx, kind: "big_merge", label: `+${delta}`, score: st.score });
          }
        }
      }
      return {
        ok: true,
        descriptor,
        verifiedLocal: Boolean(rp.verified),
        frames,
        dirCounts,
        keyMoments,
        finalScore: frames[frames.length - 1].score,
        finalMaxTile: frames[frames.length - 1].maxTile,
      };
    }

    // Case 2: Snapshot array replay (legacy recordings from index.html use {m, s, d} or {grid, score, dir})
    if (Array.isArray(descriptor.frames) && descriptor.frames.length) {
      const dirCounts = [0, 0, 0, 0, 0, 0];
      const keyMoments = [];
      let prevMax = 2;
      const frames = descriptor.frames.map((f, idx) => {
        const rawGrid = f.grid || f.matrix || f.m || [];
        const g = rawGrid.map((r) => r.slice());
        const d = Number(f.dir ?? f.d ?? -1);
        if (d >= 0 && d < 6) dirCounts[d]++;
        const sc = Number(f.score ?? f.s ?? 0);
        const prevRaw = idx > 0 ? descriptor.frames[idx - 1] : null;
        const prevSc = prevRaw ? Number(prevRaw.score ?? prevRaw.s ?? 0) : 0;
        const flatPos = g.flat().filter((v) => v > 0);
        const mx = flatPos.length ? Math.max(2, ...flatPos) : 2;
        if (idx > 0 && mx > prevMax && mx >= 128) {
          keyMoments.push({ step: idx, kind: "milestone", label: `${mx} Tile`, score: sc });
          prevMax = mx;
        }
        return { step: idx, dir: d, grid: g, score: sc, delta: Math.max(0, sc - prevSc), maxTile: mx };
      });
      return {
        ok: true,
        descriptor,
        verifiedLocal: true,
        frames,
        dirCounts,
        keyMoments,
        finalScore: frames[frames.length - 1].score,
        finalMaxTile: frames[frames.length - 1].maxTile,
      };
    }

    return { ok: false, error: "Replay contains neither events nor frames" };
  }

  function renderScoreCurveSvg(frames, currentStep = 0) {
    if (!frames || frames.length < 2) return "";
    const w = 320, h = 76, pad = 6;
    const maxSc = Math.max(10, ...frames.map((f) => f.score));
    const n = frames.length - 1;
    const pts = frames.map((f, i) => {
      const x = pad + (i / n) * (w - pad * 2);
      const y = h - pad - (f.score / maxSc) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
    const cx = pad + (Math.min(currentStep, n) / n) * (w - pad * 2);
    const cy = h - pad - ((frames[Math.min(currentStep, n)]?.score || 0) / maxSc) * (h - pad * 2);
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Replay score progression curve" style="width:100%;height:72px;display:block;">
      <polyline fill="none" stroke="var(--arena-gold, #d97706)" stroke-width="2" points="${pts}" />
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="var(--arena-terracotta, #df5933)" />
    </svg>`;
  }

  function renderDirectionStatsHtml(dirCounts) {
    const total = Math.max(1, dirCounts.reduce((a, b) => a + b, 0));
    const labels = ["↑", "↓", "←", "→"];
    return `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;font-size:11px;text-align:center;">
      ${labels.map((lb, i) => {
        const pct = Math.round((dirCounts[i] / total) * 100);
        return `<div style="padding:4px;border-radius:8px;background:var(--bg-subtle);border:1px solid var(--border);">
          <div style="font-weight:800;">${lb} ${pct}%</div>
          <div style="font-size:10px;color:var(--text-muted);">${dirCounts[i]}</div>
        </div>`;
      }).join("")}
    </div>`;
  }

  function compareFrameWithAi(frame, nextFrame) {
    const ai = root.Game2048AI;
    if (!ai || !frame || !Array.isArray(frame.grid) || frame.grid.length !== 4) return null;
    const res = ai.evaluateDirectionsExpectimax ? ai.evaluateDirectionsExpectimax(frame.grid, 2) : null;
    if (!res || res.bestDir < 0) return null;
    const playedDir = nextFrame ? nextFrame.dir : -1;
    const matched = playedDir === res.bestDir;
    return {
      playedDir,
      playedLabel: playedDir >= 0 ? DIR_NAMES[playedDir] : "End",
      aiDir: res.bestDir,
      aiLabel: DIR_NAMES[res.bestDir],
      matched,
      dirScores: res.dirScores || [],
      note: matched ? "Matches AI optimal direction" : `AI prefers ${DIR_NAMES[res.bestDir]} over ${playedDir >= 0 ? DIR_NAMES[playedDir] : "--"}`,
    };
  }

  function encodeShareCode(descriptor) {
    const compact = {
      v: 2,
      m: descriptor.mode || "normal",
      s: descriptor.seed || "",
      sz: descriptor.boardSize || 4,
      ev: (descriptor.events || []).map((e) => (e && e.t === "move" ? e.d : -1)).filter((d) => d >= 0).slice(0, 1200).join(""),
    };
    const json = JSON.stringify(compact);
    if (typeof btoa === "function") return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return Buffer.from(json, "utf8").toString("base64url");
  }

  function decodeShareCode(code) {
    try {
      const clean = String(code || "").trim();
      if (!clean || clean.length > 8192) return null;
      let json;
      if (typeof atob === "function") {
        const b64 = clean.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (clean.length % 4)) % 4);
        json = decodeURIComponent(escape(atob(b64)));
      } else {
        json = Buffer.from(clean, "base64url").toString("utf8");
      }
      const c = JSON.parse(json);
      if (!c || !c.s) return null;
      return {
        mode: String(c.m || "normal"),
        seed: String(c.s),
        boardSize: Number(c.sz || 4),
        events: String(c.ev || "").split("").map((ch) => ({ t: "move", d: Number(ch) })).filter((e) => Number.isInteger(e.d) && e.d >= 0 && e.d <= 5),
      };
    } catch {
      return null;
    }
  }

  // =========================================================================
  // REPLAY STUDIO 3.0 — 6-TIER MOVE QUALITY, MULTI-ALGO DISAGREEMENT,
  // EVAL & RISK CURVES, WHAT-IF BRANCHING, KEY CLIPS & AUTO POST-GAME REPORT
  // =========================================================================
  const DEFAULT_QUALITY_THRESHOLDS = Object.freeze({
    goodDropRatio: 0.08,
    suboptimalDropRatio: 0.22,
    blunderDropRatio: 0.40,
    highRiskDanger: 78,
  });

  function classifyMoveQuality(frame, nextFrame, opts = {}) {
    const ai = root.Game2048AI || (typeof require === "function" ? require("./ai.js") : null);
    const eng = root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
    const nt = root.Game2048NTuple || (typeof require === "function" ? require("./ntuple.js") : null);
    const th = Object.assign({}, DEFAULT_QUALITY_THRESHOLDS, opts.thresholds || {});
    if (!ai || !frame || !Array.isArray(frame.grid) || frame.grid.length !== 4 || !nextFrame) return null;

    const playedDir = Number(nextFrame.dir ?? -1);
    if (playedDir < 0 || playedDir > 3) return null;
    const expRes = ai.evaluateDirectionsExpectimax ? ai.evaluateDirectionsExpectimax(frame.grid, 2) : null;
    const scoreArr = expRes && (Array.isArray(expRes.scores) ? expRes.scores : (Array.isArray(expRes.dirScores) ? expRes.dirScores : null));
    if (!expRes || !scoreArr) return null;

    const bestDir = expRes.bestDir;
    const bestScore = scoreArr[bestDir];
    const playedScore = scoreArr[playedDir];
    const finiteScores = scoreArr.filter((v) => typeof v === "number" && Number.isFinite(v));
    const spread = finiteScores.length > 1 ? Math.max(1, Math.max(...finiteScores) - Math.min(...finiteScores)) : 1;
    const dropRatio = Number.isFinite(bestScore) && Number.isFinite(playedScore) ? Math.max(0, (bestScore - playedScore) / spread) : 0;

    // Cross-check with N-Tuple value network for multi-algorithm disagreement (Sec 6)
    let ntDir = -1;
    const ntNet = nt && nt.getSharedNTupleNet ? nt.getSharedNTupleNet(true) : null;
    const core = root.Game2048Core || (typeof require === "function" ? require("./core.js") : null);
    if (ntNet && core) {
      let bestNt = -Infinity;
      for (let d = 0; d < 4; d++) {
        const mv = core.moveMatrixPure(frame.grid, d, "normal");
        if (!mv.moved) continue;
        const v = mv.gained + ntNet.evaluateGrid(mv.grid);
        if (v > bestNt) { bestNt = v; ntDir = d; }
      }
    }
    const multiAlgoDisagree = ntDir >= 0 && bestDir >= 0 && ntDir !== bestDir;
    const telAfter = eng && eng.computeLiveHudTelemetry ? eng.computeLiveHudTelemetry(nextFrame.grid, { score: nextFrame.score }) : null;
    const dangerAfter = telAfter ? telAfter.dangerScore : 0;

    let quality = "good";
    if (playedDir === bestDir) {
      quality = "best";
    } else if (multiAlgoDisagree && playedDir === ntDir) {
      quality = "uncertain";
    } else if (dropRatio >= th.blunderDropRatio) {
      quality = "blunder";
    } else if (dangerAfter >= th.highRiskDanger && dropRatio >= th.goodDropRatio) {
      quality = "high_risk";
    } else if (dropRatio >= th.suboptimalDropRatio) {
      quality = "suboptimal";
    } else if (dropRatio <= th.goodDropRatio) {
      quality = "good";
    } else {
      quality = multiAlgoDisagree ? "uncertain" : "suboptimal";
    }

    return {
      step: frame.step,
      playedDir,
      playedLabel: DIR_NAMES[playedDir],
      aiDir: bestDir,
      aiLabel: DIR_NAMES[bestDir],
      ntDir,
      multiAlgoDisagree,
      dropRatio: Number(dropRatio.toFixed(3)),
      dangerAfter,
      evalNorm: Math.round((1 - Math.min(1, dropRatio)) * 100),
      quality, // best | good | suboptimal | blunder | high_risk | uncertain
    };
  }

  function analyzeFullReplayV3(timeline, opts = {}) {
    if (!timeline || !timeline.ok || !Array.isArray(timeline.frames)) return null;
    const frames = timeline.frames;
    const maxSamples = Math.max(8, Math.min(60, Number(opts.maxSamples || 30)));
    const stride = Math.max(1, Math.floor((frames.length - 1) / maxSamples));
    const counts = { best: 0, good: 0, suboptimal: 0, blunder: 0, high_risk: 0, uncertain: 0 };
    const stepAnalyses = [];
    const keyMistakes = [];
    const evalCurve = [];
    const riskCurve = [];

    for (let i = 0; i < frames.length - 1; i += stride) {
      const cls = classifyMoveQuality(frames[i], frames[i + 1], opts);
      if (!cls) continue;
      counts[cls.quality]++;
      stepAnalyses.push(cls);
      evalCurve.push({ step: cls.step, val: cls.evalNorm });
      riskCurve.push({ step: cls.step, val: cls.dangerAfter });
      if (cls.quality === "blunder" || cls.quality === "high_risk") {
        keyMistakes.push({
          step: cls.step,
          quality: cls.quality,
          playedLabel: cls.playedLabel,
          aiLabel: cls.aiLabel,
          dropRatio: cls.dropRatio,
          grid: frames[i].grid.map((r) => r.slice()),
          maxTile: frames[i].maxTile,
          goalTile: Math.min(2048, Math.max(64, (frames[i].maxTile || 64) * 2)),
          reason: `Step ${cls.step}: Played ${cls.playedLabel} instead of ${cls.aiLabel} (${cls.quality})`,
        });
      }
    }

    const total = Math.max(1, stepAnalyses.length);
    const qualityScorePct = Math.round(((counts.best + counts.good * 0.85 + counts.uncertain * 0.75 + counts.suboptimal * 0.45) / total) * 100);
    const lastFrame = frames[frames.length - 1];
    const failureCause = lastFrame && lastFrame.grid.flat().filter((v) => v === 0).length === 0
      ? "Board filled without remaining merge paths (space/corner collapse)"
      : "Session ended cleanly";

    return {
      totalChecked: stepAnalyses.length,
      counts,
      qualityScorePct,
      evalCurve,
      riskCurve,
      stepAnalyses,
      keyMistakes: keyMistakes.slice(0, 6),
      autoReport: {
        finalScore: timeline.finalScore,
        finalMaxTile: timeline.finalMaxTile,
        qualityScorePct,
        bestCount: counts.best,
        blunderCount: counts.blunder,
        uncertainCount: counts.uncertain,
        failureCause,
        trainingAdvice: counts.blunder >= 2
          ? "Review your flagged blunders below — click any key position to jump directly into Endgame Training."
          : "Strong structural discipline! Push toward 2048/4096 with Advanced Endgames or Puzzle Rush.",
        trainablePositions: keyMistakes.slice(0, 4),
      },
    };
  }

  function renderEvalAndRiskCurvesSvg(evalCurve = [], riskCurve = []) {
    if (evalCurve.length < 2) return "";
    const w = 320, h = 84, pad = 8;
    const toPts = (arr) => arr.map((p, i) => {
      const x = pad + (i / Math.max(1, arr.length - 1)) * (w - pad * 2);
      const y = h - pad - (Math.max(0, Math.min(100, p.val)) / 100) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Move evaluation and board risk progression curves" style="width:100%;height:80px;display:block;">
      <polyline fill="none" stroke="#16a34a" stroke-width="2" points="${toPts(evalCurve)}" />
      <polyline fill="none" stroke="#dc2626" stroke-width="1.6" stroke-dasharray="4 3" points="${toPts(riskCurve)}" />
      <text x="${pad}" y="11" font-size="9" fill="#16a34a">Eval %</text>
      <text x="${w - 46}" y="11" font-size="9" fill="#dc2626">Risk %</text>
    </svg>`;
  }

  function simulateWhatIfBranch(grid, altDir, horizon = 6) {
    const eng = root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
    const ai = root.Game2048AI || (typeof require === "function" ? require("./ai.js") : null);
    if (!eng || !Array.isArray(grid)) return null;
    const st = eng.createGameState({ mode: "normal", boardSize: grid.length }, `WHATIF-${altDir}`, grid.map((r) => r.slice()));
    const first = eng.stepGameState(st, altDir);
    if (!first.moved) return { ok: false, error: "Alternative direction is illegal here" };
    for (let i = 1; i < horizon; i++) {
      const r = ai && grid.length === 4 ? ai.evaluateDirectionsExpectimax(st.grid, 1) : { bestDir: eng.getLegalDirections(st.grid, st.spec)[0] ?? -1 };
      if (!r || r.bestDir < 0) break;
      eng.stepGameState(st, r.bestDir);
    }
    return {
      ok: true,
      altDir,
      altLabel: DIR_NAMES[altDir],
      projectedGain: st.score,
      projectedMaxTile: eng.getGridMaxTile(st.grid),
      projectedEmpties: st.grid.flat().filter((v) => v === 0).length,
      endGrid: st.grid,
    };
  }

  function encodeKeyClip(timeline, startStep = 0, endStep = 10) {
    if (!timeline || !timeline.descriptor) return "";
    const evs = (timeline.descriptor.events || []).slice(Math.max(0, startStep), Math.max(startStep + 1, endStep));
    return encodeShareCode(Object.assign({}, timeline.descriptor, { events: evs }));
  }

  const api = {
    SPEEDS,
    DIR_NAMES,
    DEFAULT_QUALITY_THRESHOLDS,
    buildTimeline,
    renderScoreCurveSvg,
    renderDirectionStatsHtml,
    compareFrameWithAi,
    classifyMoveQuality,
    analyzeFullReplayV3,
    renderEvalAndRiskCurvesSvg,
    simulateWhatIfBranch,
    encodeKeyClip,
    encodeShareCode,
    decodeShareCode,
  };

  root.Game2048ReplayStudio = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
