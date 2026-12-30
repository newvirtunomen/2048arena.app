/* 2048 Arena v2.0 — Dedicated Web Worker for Rigorous AI Lab Benchmarks,
 * N-Tuple RL Training (TD0 / TD-lambda / Temporal Coherence / Multi-Stage / Validation),
 * Multi-Algo Round-Robin AI League, Endgame Wilson-CI Solver & Replay Post-Mortem.
 */
"use strict";

importScripts("/js/core.js?v=501", "/js/engine.js?v=501", "/js/engine_v5.js?v=501", "/js/wasm_ai.js?v=501", "/js/ai.js?v=501", "/js/ntuple_pretrained.js?v=501", "/js/ntuple.js?v=501", "/js/ai_agent_v5.js?v=501");

const Core = self.Game2048Core;
const Engine = self.Game2048Engine;
const AI = self.Game2048AI;
const NTuple = self.Game2048NTuple;

const CANCELLED_JOBS = new Set();

function percentileOf(sortedArr, p) {
  if (!sortedArr.length) return 0;
  const idx = Math.max(0, Math.min(sortedArr.length - 1, Math.floor((p / 100) * (sortedArr.length - 1))));
  return sortedArr[idx];
}

function summarizeNumbers(arr) {
  if (!arr.length) return { mean: 0, median: 0, std: 0, p25: 0, p75: 0, p90: 0, min: 0, max: 0, ci95Low: 0, ci95High: 0 };
  const s = arr.slice().sort((a, b) => a - b);
  const n = s.length;
  const mean = s.reduce((a, b) => a + b, 0) / n;
  const mid = Math.floor(n / 2);
  const median = n % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  const variance = n > 1 ? s.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (n - 1) : 0;
  const std = Math.sqrt(variance);
  const se = n > 1 ? std / Math.sqrt(n) : 0;
  const halfCi = 1.96 * se;
  return {
    mean: Math.round(mean),
    median: Math.round(median),
    std: Math.round(std),
    p25: Math.round(percentileOf(s, 25)),
    p75: Math.round(percentileOf(s, 75)),
    p90: Math.round(percentileOf(s, 90)),
    min: Math.round(s[0]),
    max: Math.round(s[n - 1]),
    ci95Low: Math.max(0, Math.round(mean - halfCi)),
    ci95High: Math.round(mean + halfCi),
  };
}

function pickMoveWithBudget(algoId, g, budgetMode, budgetVal, depth, solverInst, algoRng, customDna, shouldCancel) {
  const opts = { shouldCancel };
  if (budgetMode === "fixed_time") {
    opts.timeBudgetMs = Math.max(1, Math.min(200, Number(budgetVal || 8)));
    opts.iterativeDeepening = true;
    opts.maxDepth = 5;
  } else if (budgetMode === "fixed_nodes") {
    opts.maxNodes = Math.max(16, Math.min(200000, Number(budgetVal || 600)));
    opts.iterativeDeepening = true;
    opts.maxDepth = 5;
  } else {
    opts.fixedDepth = Math.max(1, Math.min(4, Number(depth || 2)));
  }

  if (algoId === "expectimax_master") return solverInst.findBestMoveMaster(g, opts);
  if (algoId === "ntuple_td" && NTuple) {
    const net = NTuple.getSharedNTupleNet(true);
    return net.findBestMove(g, (opts.fixedDepth || depth || 2) >= 2, opts);
  }
  if (algoId === "ntuple_hybrid" && NTuple) {
    const net = NTuple.getSharedNTupleNet(true);
    return net.findBestMoveHybrid(g, opts);
  }
  if (algoId === "beam_search") return AI.runBeamSearchMove(g, 5, Math.min(4, opts.fixedDepth || 3), solverInst, opts);
  if (algoId === "custom_dna") return AI.runCustomDnaMove(g, customDna || AI.DEFAULT_AI_DNA, Math.min(2, opts.fixedDepth || 1));
  if (algoId === "expectimax") return AI.evaluateDirectionsExpectimax(g, Math.min(3, opts.fixedDepth || depth || 2), solverInst, opts);
  return AI.runSelectedAlgo(g, algoId, true, solverInst, algoRng, customDna, opts);
}

/**
 * Rigorous Fair Benchmark Engine (Sec 8.1 & 8.2):
 * - Independent per-algorithm timeout budget (later algorithms NEVER starve!)
 * - Supports fixed_time, fixed_nodes, and fixed_depth modes
 * - Tracks exact termination reason per run: normal | timeout | move_cap | error
 * - Reports mean/median/std/P25/P75/P90/95% CI, P50/P95 move latency, real node counts & paired-seed diffs
 */
function runArenaTask(msg) {
  const {
    jobId,
    algos = [],
    runsPer = 5,
    baseSeed = "arena-v2",
    depth = 2,
    maxMoves = 3500,
    perAlgoTimeoutMs = 25000,
    timeoutMs = 0,
    budgetMode = "fixed_depth", // fixed_depth | fixed_time | fixed_nodes
    budgetValue = 0,
    customDna = null,
    spawn4Prob = 0.1,
  } = msg;

  const tStart = performance.now();
  const effectivePerAlgoMs = Number(perAlgoTimeoutMs) || Math.max(8000, Math.floor((Number(timeoutMs) || 45000) / Math.max(1, algos.length)));
  const shouldCancel = () => CANCELLED_JOBS.has(jobId);
  const summary = [];
  const perRunScoresByAlgo = new Map();
  const seeds = Array.from({ length: Math.max(1, Math.min(100, Number(runsPer) || 5)) }, (_, i) => `${baseSeed}::run-${i + 1}`);

  for (const algo of algos) {
    if (shouldCancel()) break;
    const algoStart = performance.now();
    const solverInst = new AI.SolverEngine();
    const runRecords = [];
    const moveLatencies = [];
    let totalMs = 0;
    let totalNodes = 0;
    const termCounts = { normal: 0, timeout: 0, move_cap: 0, error: 0 };

    for (let rIdx = 0; rIdx < seeds.length; rIdx++) {
      if (shouldCancel()) break;
      if (performance.now() - algoStart > effectivePerAlgoMs) {
        termCounts.timeout++;
        break;
      }
      const runSeed = seeds[rIdx];
      self.postMessage({
        type: "progress",
        jobId,
        kind: "arena",
        algoId: algo.id,
        algoName: algo.name,
        runIndex: rIdx + 1,
        runsPer: seeds.length,
      });

      const boardRng = Core.createSeededRng(runSeed);
      const algoRng = Core.createSeededRng(`${runSeed}::${algo.id}`);
      const g = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      AI.simSpawn4(g, boardRng, spawn4Prob);
      AI.simSpawn4(g, boardRng, spawn4Prob);

      let score = 0;
      let moves = 0;
      let gameMs = 0;
      let gameNodes = 0;
      let termination = "normal";

      try {
        while (moves < maxMoves) {
          if (shouldCancel()) { termination = "timeout"; break; }
          if ((moves & 15) === 0 && performance.now() - algoStart > effectivePerAlgoMs) {
            termination = "timeout";
            break;
          }
          const t0 = performance.now();
          const res = pickMoveWithBudget(algo.id, g, budgetMode, budgetValue, depth, solverInst, algoRng, customDna, shouldCancel);
          const dt = performance.now() - t0;
          gameMs += dt;
          if (moveLatencies.length < 4000) moveLatencies.push(dt);
          gameNodes += Math.max(1, Number(res && res.nodes ? res.nodes : 1));
          if (!res || res.bestDir < 0) {
            termination = "normal";
            break;
          }
          const mv = AI.simMove4(g, res.bestDir);
          if (!mv.moved) {
            termination = "normal";
            break;
          }
          for (let rr = 0; rr < 4; rr++) g[rr] = mv.grid[rr];
          AI.simSpawn4(g, boardRng, spawn4Prob);
          score += mv.gained;
          moves++;
        }
        if (termination === "normal" && moves >= maxMoves) {
          // Verify whether the board still has legal moves -> if yes, it was truncated by move_cap!
          const stillAlive = [0, 1, 2, 3].some((d) => AI.simMove4(g, d).moved);
          if (stillAlive) termination = "move_cap";
        }
      } catch {
        termination = "error";
      }

      termCounts[termination] = (termCounts[termination] || 0) + 1;
      const mt = Math.max(...g.flat());
      runRecords.push({ seed: runSeed, score, maxTile: mt, moves, termination, gameMs: Math.round(gameMs), gameNodes });
      totalMs += gameMs;
      totalNodes += gameNodes;
    }

    if (runRecords.length) {
      const scoresAll = runRecords.map((x) => x.score);
      const completedOnly = runRecords.filter((x) => x.termination === "normal");
      const statsAll = summarizeNumbers(scoresAll);
      const statsCompleted = completedOnly.length ? summarizeNumbers(completedOnly.map((x) => x.score)) : null;
      const maxTiles = runRecords.map((x) => x.maxTile);
      const totMoves = runRecords.reduce((a, b) => a + b.moves, 0);
      const n = runRecords.length;
      const pct = (thr) => Math.round((maxTiles.filter((v) => v >= thr).length / n) * 100);
      const ci2048 = AI.computeWilsonCI(maxTiles.filter((v) => v >= 2048).length, n);
      const latSorted = moveLatencies.slice().sort((a, b) => a - b);

      perRunScoresByAlgo.set(algo.id, runRecords);
      summary.push({
        id: algo.id,
        name: algo.name,
        budgetMode,
        budgetValue,
        runs: n,
        completedRuns: completedOnly.length,
        terminationCounts: termCounts,
        avgScore: statsAll.mean,
        medianScore: statsAll.median,
        stdScore: statsAll.std,
        p25Score: statsAll.p25,
        p75Score: statsAll.p75,
        p90Score: statsAll.p90,
        ci95Low: statsAll.ci95Low,
        ci95High: statsAll.ci95High,
        completedAvgScore: statsCompleted ? statsCompleted.mean : null,
        maxScore: statsAll.max,
        maxTile: Math.max(...maxTiles),
        avgMoves: Math.round(totMoves / n),
        rate512: pct(512),
        rate1024: pct(1024),
        rate2048: pct(2048),
        rate2048Ci: ci2048,
        rate4096: pct(4096),
        avgMoveMs: Number((totalMs / Math.max(1, totMoves)).toFixed(2)),
        p50MoveMs: Number((percentileOf(latSorted, 50) || 0).toFixed(2)),
        p95MoveMs: Number((percentileOf(latSorted, 95) || 0).toFixed(2)),
        totalMs: Math.round(totalMs),
        totalNodes,
        nodesPerSec: totalMs > 0 ? Math.round((totalNodes / totalMs) * 1000) : 0,
        timedOut: termCounts.timeout > 0,
        epistemic: "statistical_ci",
      });
    }
    self.postMessage({ type: "partial", jobId, kind: "arena", summary });
  }

  // Paired-seed comparison matrix against first algorithm (baseline)
  const pairedDiffs = [];
  if (summary.length >= 2) {
    const baseId = summary[0].id;
    const baseRuns = perRunScoresByAlgo.get(baseId) || [];
    for (let i = 1; i < summary.length; i++) {
      const otherId = summary[i].id;
      const otherRuns = perRunScoresByAlgo.get(otherId) || [];
      const common = Math.min(baseRuns.length, otherRuns.length);
      let wins = 0, losses = 0, ties = 0;
      const diffs = [];
      for (let k = 0; k < common; k++) {
        const d = otherRuns[k].score - baseRuns[k].score;
        diffs.push(d);
        if (d > 0) wins++;
        else if (d < 0) losses++;
        else ties++;
      }
      const meanDiff = common ? Math.round(diffs.reduce((a, b) => a + b, 0) / common) : 0;
      pairedDiffs.push({ base: baseId, challenger: otherId, pairedSeeds: common, wins, losses, ties, meanScoreDiff: meanDiff });
    }
  }

  self.postMessage({
    type: "done",
    jobId,
    kind: "arena",
    seed: baseSeed,
    budgetMode,
    budgetValue,
    cancelled: shouldCancel(),
    elapsedMs: Math.round(performance.now() - tStart),
    summary,
    pairedDiffs,
  });
  CANCELLED_JOBS.delete(jobId);
}

function runSolverTask(msg) {
  const { jobId, matrix, targetTile = 2048, totalTrials = 40, seed = "solver-v2", depth = 2, maxSteps = 600, timeoutMs = 25000 } = msg;
  const tStart = performance.now();
  const solverInst = new AI.SolverEngine();
  const shouldCancel = () => CANCELLED_JOBS.has(jobId);
  const maxCur = Math.max(...matrix.flat());
  if (maxCur >= targetTile) {
    self.postMessage({
      type: "done", jobId, kind: "solver", epistemic: "deterministic",
      bestDir: -1, rate: 100, ci: { rate: 100, low: 100, high: 100 }, totalDone: 0, dirResults: [],
      elapsedMs: Math.round(performance.now() - tStart),
    });
    return;
  }

  const legalDirs = [0, 1, 2, 3].filter((d) => AI.simMove4(matrix, d).moved);
  if (!legalDirs.length) {
    self.postMessage({
      type: "done", jobId, kind: "solver", epistemic: "deterministic",
      bestDir: -1, rate: 0, ci: { rate: 0, low: 0, high: 0 }, totalDone: 0, dirResults: [],
      elapsedMs: Math.round(performance.now() - tStart),
    });
    return;
  }

  const perDir = Math.max(4, Math.round(totalTrials / legalDirs.length));
  const dirResults = [];
  let bestDir = legalDirs[0], bestRate = -1, timedOut = false;

  for (const d of legalDirs) {
    let wins = 0, winSteps = 0, totScore = 0, done = 0;
    for (let t = 1; t <= perDir; t++) {
      if (shouldCancel() || performance.now() - tStart > timeoutMs) { timedOut = true; break; }
      if (t === 1 || t % 2 === 0 || t === perDir) {
        self.postMessage({ type: "progress", jobId, kind: "solver", dir: d, trial: t, perDir });
      }
      const rng = Core.createSeededRng(`${seed}::d${d}::t${t}`);
      const mv0 = AI.simMove4(matrix, d);
      if (!mv0.moved) continue;
      const g = mv0.grid.map((r) => r.slice());
      AI.simSpawn4(g, rng);
      let steps = 1, sc = mv0.gained, reached = Math.max(...g.flat()) >= targetTile;
      while (!reached && steps < maxSteps) {
        const ev = AI.evaluateDirectionsExpectimax(g, Math.max(1, Math.min(2, depth)), solverInst);
        if (ev.bestDir < 0) break;
        const mv = AI.simMove4(g, ev.bestDir);
        if (!mv.moved) break;
        for (let rr = 0; rr < 4; rr++) g[rr] = mv.grid[rr];
        AI.simSpawn4(g, rng);
        steps++;
        sc += mv.gained;
        if (Math.max(...g.flat()) >= targetTile) { reached = true; break; }
      }
      done++;
      totScore += sc;
      if (reached) { wins++; winSteps += steps; }
    }
    if (done > 0) {
      const ci = AI.computeWilsonCI(wins, done);
      dirResults.push({
        dir: d, rate: ci.rate, ciLow: ci.low, ciHigh: ci.high,
        wins, done, avgWinSteps: wins > 0 ? Math.round(winSteps / wins) : 0, avgScore: Math.round(totScore / done),
      });
      if (ci.rate > bestRate || (ci.rate === bestRate && totScore > 0)) { bestRate = ci.rate; bestDir = d; }
    }
    if (timedOut) break;
  }

  const bestObj = dirResults.find((x) => x.dir === bestDir) || dirResults[0] || { rate: 0, ciLow: 0, ciHigh: 0, wins: 0, done: 0 };
  self.postMessage({
    type: "done", jobId, kind: "solver", epistemic: "probabilistic",
    seed, targetTile, maxSteps, timedOut, bestDir,
    rate: bestObj.rate, ci: { rate: bestObj.rate, low: bestObj.ciLow, high: bestObj.ciHigh },
    totalDone: dirResults.reduce((a, b) => a + b.done, 0),
    dirResults, elapsedMs: Math.round(performance.now() - tStart),
  });
  CANCELLED_JOBS.delete(jobId);
}

function runReplayAnalyzeTask(msg) {
  const { jobId, frames = [], timeoutMs = 15000 } = msg;
  const tStart = performance.now();
  const solverInst = new AI.SolverEngine();
  const totalMoves = Math.max(0, frames.length - 1);
  const stride = Math.max(1, Math.ceil(totalMoves / 140));
  let checked = 0, excellent = 0, good = 0, inaccuracies = 0, blunders = 0;
  const mistakes = [];
  const curve = [];

  for (let i = 1; i < frames.length; i += stride) {
    if (CANCELLED_JOBS.has(jobId) || performance.now() - tStart > timeoutMs) break;
    const prevMat = frames[i - 1] && frames[i - 1].m;
    const chosenDir = frames[i] && frames[i].d;
    if (!Array.isArray(prevMat) || prevMat.length !== 4 || chosenDir < 0 || chosenDir > 3) continue;
    const ev = AI.evaluateDirectionsExpectimax(prevMat, 2, solverInst);
    if (ev.bestDir === -1 || ev.scores[chosenDir] === null) continue;
    checked++;
    const valid = ev.scores.filter((s) => s !== null);
    const mn = Math.min(...valid), mx = Math.max(...valid);
    const span = Math.max(1, mx - mn);
    const lossRatio = (mx - ev.scores[chosenDir]) / span;
    const mAfter = AI.analyzeBoardMetrics(frames[i].m || prevMat);
    const risk = Math.max(0, Math.min(100, (mAfter.empties <= 1 ? 60 : mAfter.empties <= 3 ? 30 : 5) + (mAfter.inCorner ? 0 : 30)));
    curve.push({
      step: i,
      score: Number(frames[i].s || 0),
      empties: mAfter.empties,
      monotonicity: mAfter.monotonicity,
      risk,
      health: Math.round((mAfter.monotonicity * 0.45) + (mAfter.smoothness * 0.25) + (Math.min(10, mAfter.empties) * 3)),
    });
    if (chosenDir === ev.bestDir || lossRatio <= 0.05) excellent++;
    else if (lossRatio <= 0.16) good++;
    else if (lossRatio <= 0.35) inaccuracies++;
    else {
      blunders++;
      const bestExp = AI.explainMoveStrategy ? AI.explainMoveStrategy(prevMat, ev.bestDir) : null;
      const multi = AI.compareAlgosOnPosition ? AI.compareAlgosOnPosition(prevMat, ["expectimax", "ntuple_td", "greedy"]) : [];
      mistakes.push({
        step: i,
        chosen: chosenDir,
        best: ev.bestDir,
        lossPct: Math.round(lossRatio * 100),
        matrix: prevMat,
        multiAlgoVotes: multi,
        epistemic: "search_estimate",
        reasonZh: bestExp ? bestExp.summaryZh : "",
        reasonEn: bestExp ? bestExp.summaryEn : "",
      });
    }
  }

  mistakes.sort((a, b) => b.lossPct - a.lossPct);
  const acc = checked > 0 ? Math.round(((excellent + good) / checked) * 100) : 100;
  self.postMessage({
    type: "done", jobId, kind: "replay_analyze", epistemic: "search_estimate",
    checked, accuracy: acc, excellent, good, inaccuracies, blunders,
    topMistakes: mistakes.slice(0, 6), curve, elapsedMs: Math.round(performance.now() - tStart),
  });
  CANCELLED_JOBS.delete(jobId);
}

// Multi-Objective Pareto Evolution for 8-Feature Multi-Stage AI DNA (Sec 6.3)
function runEvolveDnaTask(msg) {
  const { jobId, baseDna = null, seed = "evolve-dna-v2", generations = 3, candidates = 6, maxMoves = 420, timeoutMs = 22000 } = msg;
  const tStart = performance.now();
  const rng = Core.createSeededRng(`${seed}::mut`);
  let champion = AI.sanitizeAiDna(baseDna || AI.DEFAULT_AI_DNA);

  const evalDnaFitness = (dna) => {
    let totalScore = 0, bestTile = 2, totalMoves = 0;
    for (let r = 1; r <= 2; r++) {
      const bRng = Core.createSeededRng(`${seed}::g${r}`);
      const g = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      AI.simSpawn4(g, bRng); AI.simSpawn4(g, bRng);
      let sc = 0, mvCnt = 0;
      while (mvCnt < maxMoves) {
        const pick = AI.runCustomDnaMove(g, dna, 1);
        if (pick.bestDir < 0) break;
        const mv = AI.simMove4(g, pick.bestDir);
        if (!mv.moved) break;
        for (let rr = 0; rr < 4; rr++) g[rr] = mv.grid[rr];
        AI.simSpawn4(g, bRng);
        sc += mv.gained;
        mvCnt++;
      }
      totalScore += sc;
      totalMoves += mvCnt;
      bestTile = Math.max(bestTile, ...g.flat());
    }
    const avgScore = Math.round(totalScore / 2);
    const avgMoves = Math.round(totalMoves / 2);
    // Multi-objective scalarized score + Pareto tracking
    const multiObj = avgScore + bestTile * 1.5 + avgMoves * 2.0;
    return { avgScore, maxTile: bestTile, avgMoves, multiObj };
  };

  const baseFit = evalDnaFitness(champion);
  let bestFit = baseFit;
  const history = [{ gen: 0, dna: champion, avgScore: bestFit.avgScore, maxTile: bestFit.maxTile, avgMoves: bestFit.avgMoves }];
  const keys = ["wEmpty", "wMono", "wSmooth", "wCorner", "wMerge", "wSnake", "wEdge", "wIsolation", "lateEmptyBoost", "lateMonoBoost"];

  for (let gen = 1; gen <= Math.max(1, Math.min(5, generations)); gen++) {
    if (CANCELLED_JOBS.has(jobId) || performance.now() - tStart > timeoutMs) break;
    const pool = [];
    for (let c = 0; c < Math.max(2, Math.min(10, candidates)); c++) {
      const mut = Object.assign({}, champion);
      const numMut = 2 + Math.floor(rng() * 3);
      for (let k = 0; k < numMut; k++) {
        const fk = keys[Math.floor(rng() * keys.length)];
        const delta = Math.round((rng() * 2 - 1) * (gen === 1 ? 45 : 25));
        mut[fk] = Math.max(10, Math.min(200, (mut[fk] || 100) + delta));
      }
      pool.push(AI.sanitizeAiDna(mut));
    }
    for (let idx = 0; idx < pool.length; idx++) {
      if (CANCELLED_JOBS.has(jobId) || performance.now() - tStart > timeoutMs) break;
      self.postMessage({ type: "progress", jobId, kind: "evolve", gen, totalGens: generations, idx: idx + 1, totalCand: pool.length, bestAvg: bestFit.avgScore });
      const fit = evalDnaFitness(pool[idx]);
      if (fit.multiObj > bestFit.multiObj) {
        champion = pool[idx];
        bestFit = fit;
      }
    }
    history.push({ gen, dna: champion, avgScore: bestFit.avgScore, maxTile: bestFit.maxTile, avgMoves: bestFit.avgMoves });
  }

  const sensitivity = AI.analyzeDnaSensitivity ? AI.analyzeDnaSensitivity(champion, `${seed}::sens`, 30, 220) : null;
  self.postMessage({
    type: "done", jobId, kind: "evolve",
    baseAvg: baseFit.avgScore, bestAvg: bestFit.avgScore, bestMaxTile: bestFit.maxTile,
    dna: champion, dnaCode: AI.encodeAiDna(champion), dnaCodeV2: AI.encodeAiDnaV2(champion),
    sensitivity, history, elapsedMs: Math.round(performance.now() - tStart),
  });
  CANCELLED_JOBS.delete(jobId);
}

function runSeedAiTask(msg) {
  const { jobId, seed = "2048-ARENA", spawn4Prob = 0.1, algo = "expectimax", customDna = null, maxMoves = 1600, timeoutMs = 20000 } = msg;
  const tStart = performance.now();
  const solverInst = new AI.SolverEngine();
  const rng = typeof Core.createTrackedSeededRng === "function" ? Core.createTrackedSeededRng(seed) : Core.createSeededRng(seed);
  const g = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const prob4 = Math.max(0, Math.min(0.5, Number(spawn4Prob ?? 0.1)));
  let spawnIdx = 0;
  const spawnWithProb = (mat) => {
    const emp = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (mat[r][c] === 0) emp.push([r, c]);
    if (!emp.length) return false;
    const [rr, cc] = emp[Math.floor(rng() * emp.length)];
    mat[rr][cc] = typeof rng.nextSpawnValue === "function"
      ? rng.nextSpawnValue(spawnIdx++, prob4, false, 2)
      : (rng() < prob4 ? 4 : 2);
    return true;
  };
  spawnWithProb(g);
  spawnWithProb(g);
  let score = 0, moves = 0;
  while (moves < maxMoves && !CANCELLED_JOBS.has(jobId) && performance.now() - tStart < timeoutMs) {
    if ((moves & 31) === 0) {
      self.postMessage({ type: "progress", jobId, kind: "seed_ai", moves, score, maxTile: Math.max(...g.flat()) });
    }
    const res = pickMoveWithBudget(algo, g, "fixed_depth", 0, 2, solverInst, rng, customDna, () => CANCELLED_JOBS.has(jobId));
    if (!res || res.bestDir < 0) break;
    const mv = AI.simMove4(g, res.bestDir);
    if (!mv.moved) break;
    for (let rr = 0; rr < 4; rr++) g[rr] = mv.grid[rr];
    spawnWithProb(g);
    score += mv.gained;
    moves++;
  }
  self.postMessage({
    type: "done", jobId, kind: "seed_ai", seed, algo, score,
    maxTile: Math.max(...g.flat()), moves, finalGrid: g, elapsedMs: Math.round(performance.now() - tStart),
  });
  CANCELLED_JOBS.delete(jobId);
}

// Batch Seed Difficulty Evaluator & Hard-Seed Finder (Sec 11)
function runSeedBatchEvalTask(msg) {
  const { jobId, seeds = [], spawn4Prob = 0.1, maxMoves = 900 } = msg;
  const tStart = performance.now();
  const solver = new AI.SolverEngine();
  const results = [];
  for (let i = 0; i < seeds.length; i++) {
    if (CANCELLED_JOBS.has(jobId)) break;
    const sd = String(seeds[i] || `SEED-${i + 1}`);
    const rng = Core.createTrackedSeededRng(sd);
    const g = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    let spIdx = 0;
    const sp = () => {
      const emp = [];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (g[r][c] === 0) emp.push([r, c]);
      if (!emp.length) return false;
      const [rr, cc] = emp[Math.floor(rng() * emp.length)];
      g[rr][cc] = rng.nextSpawnValue(spIdx++, spawn4Prob, false, 2);
      return true;
    };
    sp(); sp();
    let sc = 0, mv = 0;
    while (mv < maxMoves) {
      const r = AI.evaluateDirectionsExpectimax(g, 1, solver);
      if (r.bestDir < 0) break;
      const m = AI.simMove4(g, r.bestDir);
      if (!m.moved) break;
      for (let rr = 0; rr < 4; rr++) g[rr] = m.grid[rr];
      sp();
      sc += m.gained; mv++;
    }
    const maxTile = Math.max(...g.flat());
    const difficulty = sc < 5000 ? "brutal" : (sc < 10000 ? "hard" : (sc < 16000 ? "standard" : "favorable"));
    results.push({ seed: sd, aiScore: sc, maxTile, moves: mv, difficulty });
    self.postMessage({ type: "progress", jobId, kind: "seed_batch", done: i + 1, total: seeds.length, latest: results[results.length - 1] });
  }
  results.sort((a, b) => a.aiScore - b.aiScore); // Hardest seeds first!
  self.postMessage({ type: "done", jobId, kind: "seed_batch", results, elapsedMs: Math.round(performance.now() - tStart) });
  CANCELLED_JOBS.delete(jobId);
}

function runTrainNTupleTask(msg) {
  const {
    jobId,
    episodes = 300,
    alpha = 0.1,
    lambda = 0.5,
    algo = "tc",
    arch = "standard_6x4",
    stages = 1,
    optimisticInit = 0,
    seed = "ntuple-v2",
    importBundle = null,
    importWeights = null,
    reset = false,
    runValidation = true,
  } = msg;
  const tStart = performance.now();
  let net = NTuple.getSharedNTupleNet(false);
  if (reset || net.arch !== arch || net.stages !== (stages === 2 ? 2 : 1) || net.algo !== algo) {
    net = new NTuple.NTupleTDNetwork({ arch, algo, stages, optimisticInit });
    NTuple.setSharedNTupleNet(net);
  }
  if (importBundle) net.importLosslessBundle(importBundle);
  else if (importWeights) net.importSparseWeights(importWeights);

  const res = net.trainEpisodes(
    episodes,
    alpha,
    seed,
    (pt, ep, total) => {
      self.postMessage({ type: "progress", jobId, kind: "train_ntuple", point: pt, ep, total });
    },
    { algo, lambda, shouldCancel: () => CANCELLED_JOBS.has(jobId) }
  );

  const validation = runValidation && !res.cancelled ? net.evaluateValidation(null, false, 3000) : net.validationSummary;
  const lossless = net.exportLosslessBundle();
  self.postMessage({
    type: "done",
    jobId,
    kind: "train_ntuple",
    episodes: res.episodes,
    cancelled: res.cancelled,
    arch: net.arch,
    algo: net.algo,
    stages: net.stages,
    bestTrainScore: res.bestTrainScore,
    bestTrainTile: res.bestTrainTile,
    curve: res.curve,
    history: net.history,
    validation,
    losslessBundle: lossless,
    weights: net.exportSparseWeights(2000),
    elapsedMs: Math.round(performance.now() - tStart),
  });
  CANCELLED_JOBS.delete(jobId);
}

// Enhanced AI Duel + Round-Robin Multi-Algo League with Key Move Divergence Detection (Sec 8.4)
function runAiDuelTask(msg) {
  const { jobId, algoA = "expectimax_master", algoB = "ntuple_td", seed = "DUEL-2048", maxMoves = 1000, customDna = null } = msg;
  const tStart = performance.now();
  const solverA = new AI.SolverEngine();
  const solverB = new AI.SolverEngine();
  const rngA = Core.createSeededRng(seed);
  const rngB = Core.createSeededRng(seed);
  const algoRngA = Core.createSeededRng(seed + "::A");
  const algoRngB = Core.createSeededRng(seed + "::B");
  const gA = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const gB = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  AI.simSpawn4(gA, rngA); AI.simSpawn4(gA, rngA);
  AI.simSpawn4(gB, rngB); AI.simSpawn4(gB, rngB);
  let sA = 0, sB = 0, mA = 0, mB = 0, deadA = false, deadB = false;
  let msA = 0, msB = 0;
  const keyDivergences = [];
  const frames = [{ step: 0, gA: gA.map((r) => r.slice()), gB: gB.map((r) => r.slice()), sA: 0, sB: 0 }];

  const stepOne = (g, algo, solver, aRng, bRng) => {
    const t0 = performance.now();
    const res = AI.runSelectedAlgo(g, algo, true, solver, aRng, customDna);
    const dt = performance.now() - t0;
    if (!res || res.bestDir < 0) return { moved: false, gained: 0, dir: -1, dt };
    const mv = AI.simMove4(g, res.bestDir);
    if (!mv.moved) return { moved: false, gained: 0, dir: -1, dt };
    for (let r = 0; r < 4; r++) g[r] = mv.grid[r];
    AI.simSpawn4(g, bRng);
    return { moved: true, gained: mv.gained, dir: res.bestDir, dt };
  };

  for (let step = 1; step <= maxMoves && (!deadA || !deadB); step++) {
    if (CANCELLED_JOBS.has(jobId)) break;
    const sameBefore = !deadA && !deadB && JSON.stringify(gA) === JSON.stringify(gB);
    let dA = -1, dB = -1;
    if (!deadA) {
      const rA = stepOne(gA, algoA, solverA, algoRngA, rngA);
      msA += rA.dt; dA = rA.dir;
      if (rA.moved) { sA += rA.gained; mA++; } else deadA = true;
    }
    if (!deadB) {
      const rB = stepOne(gB, algoB, solverB, algoRngB, rngB);
      msB += rB.dt; dB = rB.dir;
      if (rB.moved) { sB += rB.gained; mB++; } else deadB = true;
    }
    if (sameBefore && dA !== dB && dA >= 0 && dB >= 0 && keyDivergences.length < 8) {
      keyDivergences.push({ step, dirA: dA, dirB: dB, sA, sB });
    }
    if (step % 4 === 0 || (deadA && deadB)) {
      frames.push({ step, gA: gA.map((r) => r.slice()), gB: gB.map((r) => r.slice()), sA, sB });
    }
    if (step % 40 === 0) {
      self.postMessage({ type: "progress", jobId, kind: "ai_duel", step, sA, sB, maxA: Math.max(...gA.flat()), maxB: Math.max(...gB.flat()) });
    }
  }
  self.postMessage({
    type: "done", jobId, kind: "ai_duel", seed, algoA, algoB,
    sA, sB, mA, mB,
    avgMsA: Number((msA / Math.max(1, mA)).toFixed(2)),
    avgMsB: Number((msB / Math.max(1, mB)).toFixed(2)),
    maxA: Math.max(...gA.flat()), maxB: Math.max(...gB.flat()),
    winner: sA > sB ? "A" : (sB > sA ? "B" : "draw"),
    keyDivergences,
    frames: frames.slice(0, 260),
    elapsedMs: Math.round(performance.now() - tStart),
  });
  CANCELLED_JOBS.delete(jobId);
}

// Multi-Algorithm Round-Robin League (Sec 8.4)
function runAiLeagueTask(msg) {
  const { jobId, algos = ["expectimax", "ntuple_td", "beam_search", "mcts", "greedy"], seedsCount = 4, baseSeed = "LEAGUE-RR", maxMoves = 1000, customDna = null } = msg;
  const tStart = performance.now();
  const seeds = Array.from({ length: Math.max(2, Math.min(20, Number(seedsCount) || 4)) }, (_, i) => `${baseSeed}::S${i + 1}`);
  const scoreMap = {};
  const standings = {};
  for (const a of algos) {
    scoreMap[a] = [];
    standings[a] = { algo: a, wins: 0, losses: 0, draws: 0, points: 0, avgScore: 0, maxTile: 2 };
  }

  for (let ai = 0; ai < algos.length; ai++) {
    const algo = algos[ai];
    const solver = new AI.SolverEngine();
    for (let si = 0; si < seeds.length; si++) {
      if (CANCELLED_JOBS.has(jobId)) break;
      const bRng = Core.createSeededRng(seeds[si]);
      const aRng = Core.createSeededRng(`${seeds[si]}::${algo}`);
      const g = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      AI.simSpawn4(g, bRng); AI.simSpawn4(g, bRng);
      let sc = 0, mv = 0;
      while (mv < maxMoves) {
        const res = AI.runSelectedAlgo(g, algo, true, solver, aRng, customDna);
        if (!res || res.bestDir < 0) break;
        const m = AI.simMove4(g, res.bestDir);
        if (!m.moved) break;
        for (let rr = 0; rr < 4; rr++) g[rr] = m.grid[rr];
        AI.simSpawn4(g, bRng);
        sc += m.gained; mv++;
      }
      scoreMap[algo].push(sc);
      standings[algo].maxTile = Math.max(standings[algo].maxTile, ...g.flat());
    }
    const arr = scoreMap[algo];
    standings[algo].avgScore = arr.length ? Math.round(arr.reduce((x, y) => x + y, 0) / arr.length) : 0;
    self.postMessage({ type: "progress", jobId, kind: "ai_league", doneAlgos: ai + 1, totalAlgos: algos.length, algo });
  }

  const pairings = [];
  for (let i = 0; i < algos.length; i++) {
    for (let j = i + 1; j < algos.length; j++) {
      const a = algos[i], b = algos[j];
      let wA = 0, wB = 0, dr = 0;
      const n = Math.min(scoreMap[a].length, scoreMap[b].length);
      for (let k = 0; k < n; k++) {
        if (scoreMap[a][k] > scoreMap[b][k]) { wA++; standings[a].wins++; standings[b].losses++; standings[a].points += 3; }
        else if (scoreMap[b][k] > scoreMap[a][k]) { wB++; standings[b].wins++; standings[a].losses++; standings[b].points += 3; }
        else { dr++; standings[a].draws++; standings[b].draws++; standings[a].points += 1; standings[b].points += 1; }
      }
      pairings.push({ a, b, winsA: wA, winsB: wB, draws: dr });
    }
  }
  const table = Object.values(standings).sort((x, y) => y.points - x.points || y.avgScore - x.avgScore);
  self.postMessage({ type: "done", jobId, kind: "ai_league", seeds, table, pairings, elapsedMs: Math.round(performance.now() - tStart) });
  CANCELLED_JOBS.delete(jobId);
}

self.onmessage = (ev) => {
  const msg = ev.data || {};
  try {
    if (msg.type === "cancel" && msg.jobId) {
      CANCELLED_JOBS.add(msg.jobId);
      return;
    }
    if (msg.type === "arena") runArenaTask(msg);
    else if (msg.type === "solver") runSolverTask(msg);
    else if (msg.type === "replay_analyze") runReplayAnalyzeTask(msg);
    else if (msg.type === "evolve_dna") runEvolveDnaTask(msg);
    else if (msg.type === "seed_ai") runSeedAiTask(msg);
    else if (msg.type === "seed_batch") runSeedBatchEvalTask(msg);
    else if (msg.type === "train_ntuple") runTrainNTupleTask(msg);
    else if (msg.type === "ai_duel") runAiDuelTask(msg);
    else if (msg.type === "ai_league") runAiLeagueTask(msg);
  } catch (err) {
    self.postMessage({ type: "error", jobId: msg.jobId, error: String((err && err.message) || err) });
  }
};
