/* 2048 Arena v3.0.0 — AI Lab 3.0: Unified 10-Algorithm Agent Registry,
 * Benchmark Studio 3.0 (Depth/Time/Node Budgets, 2048-32768, P95, NPS, CI95, Pause/Resume, Export),
 * Multi-Algorithm Explainability 3.0 & AI Tournament 3.0 (Round-Robin / Knockout, Strictly Isolated from Human LB).
 */
(function (root) {
  "use strict";

  const CoreRef = () => root.Game2048Core || (typeof require === "function" ? require("./core.js") : null);
  const EngineRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const AIRef = () => root.Game2048AI || (typeof require === "function" ? require("./ai.js") : null);
  const WasmRef = () => root.Game2048WasmAI || (typeof require === "function" ? require("./wasm_ai.js") : null);
  const NTupleRef = () => root.Game2048NTuple || (typeof require === "function" ? require("./ntuple.js") : null);

  function nowMs() {
    return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  function makeRng(seed) {
    const Core = CoreRef();
    if (Core && typeof Core.createSeededRng === "function") return Core.createSeededRng(String(seed || "AI3"));
    let a = 1234567;
    return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
  }

  // =========================================================================
  // 1. UNIFIED AI AGENT REGISTRY (10 ALGORITHMS, COMMON CONTRACT)
  // =========================================================================
  const AGENT_CATALOG = Object.freeze([
    { id: "random", name: "Random", family: "baseline", epistemicType: "simulation_stat", supportsSizes: [3, 4, 5, 6], supportsTopologies: ["rect", "toroidal", "portal", "masked", "hex"], supportsMergeRules: ["standard", "fibonacci", "threes", "wildcard"], supportsMultiBoard: true, supportsTactics: true, supportsDynamicTerrain: true },
    { id: "greedy", name: "Greedy (Immediate Merge)", family: "heuristic", epistemicType: "heuristic_search", supportsSizes: [3, 4, 5, 6], supportsTopologies: ["rect", "toroidal", "portal", "masked", "hex"], supportsMergeRules: ["standard", "fibonacci", "threes", "wildcard"], supportsMultiBoard: true, supportsTactics: true, supportsDynamicTerrain: true },
    { id: "expectimax", name: "Expectimax (Standard)", family: "search", epistemicType: "heuristic_search", supportsSizes: [4], supportsTopologies: ["rect"], supportsMergeRules: ["standard"], supportsMultiBoard: false, supportsTactics: false, supportsDynamicTerrain: false },
    { id: "expectimax_master", name: "Expectimax Master (TT/WASM)", family: "search", epistemicType: "heuristic_search", supportsSizes: [4], supportsTopologies: ["rect"], supportsMergeRules: ["standard"], supportsMultiBoard: false, supportsTactics: false, supportsDynamicTerrain: false },
    { id: "beam", name: "Beam-Expectimax", family: "search", epistemicType: "heuristic_search", supportsSizes: [4], supportsTopologies: ["rect"], supportsMergeRules: ["standard"], supportsMultiBoard: false, supportsTactics: false, supportsDynamicTerrain: false },
    { id: "monte_carlo", name: "Monte Carlo Rollout", family: "simulation", epistemicType: "simulation_stat", supportsSizes: [3, 4, 5, 6], supportsTopologies: ["rect"], supportsMergeRules: ["standard"], supportsMultiBoard: false, supportsTactics: false, supportsDynamicTerrain: false },
    { id: "mcts", name: "UCB1-MCTS", family: "simulation", epistemicType: "simulation_stat", supportsSizes: [4], supportsTopologies: ["rect"], supportsMergeRules: ["standard"], supportsMultiBoard: false, supportsTactics: false, supportsDynamicTerrain: false },
    { id: "ntuple_td", name: "N-Tuple TD Value Net", family: "rl", epistemicType: "learned_value", supportsSizes: [4], supportsTopologies: ["rect"], supportsMergeRules: ["standard"], supportsMultiBoard: false, supportsTactics: false, supportsDynamicTerrain: false },
    { id: "hybrid_search_ntuple", name: "Hybrid Search + N-Tuple", family: "hybrid", epistemicType: "learned_value", supportsSizes: [4], supportsTopologies: ["rect"], supportsMergeRules: ["standard"], supportsMultiBoard: false, supportsTactics: false, supportsDynamicTerrain: false },
    { id: "ai_dna", name: "Custom AI DNA", family: "evolutionary", epistemicType: "heuristic_search", supportsSizes: [3, 4, 5, 6], supportsTopologies: ["rect"], supportsMergeRules: ["standard"], supportsMultiBoard: false, supportsTactics: false, supportsDynamicTerrain: false },
  ]);

  function checkAgentCapability(agentId, ruleCtx = {}) {
    const meta = AGENT_CATALOG.find((a) => a.id === agentId);
    if (!meta) return { supported: false, reason: `Unknown agent '${agentId}'.` };
    const size = Number(ruleCtx.boardSize || 4);
    const topology = String(ruleCtx.topology || "rect");
    const mergeRule = String(ruleCtx.mergeRule || "standard");
    if (!meta.supportsSizes.includes(size)) {
      return { supported: false, reason: `${meta.name} only supports board sizes [${meta.supportsSizes.join(",")}] (got ${size}x${size}); refusing silent fallback.` };
    }
    if (!meta.supportsTopologies.includes(topology)) {
      return { supported: false, reason: `${meta.name} does not support topology '${topology}'; use Generalized Strategy AI instead.` };
    }
    if (!meta.supportsMergeRules.includes(mergeRule)) {
      return { supported: false, reason: `${meta.name} does not support merge rule '${mergeRule}'.` };
    }
    if (ruleCtx.multiBoard && !meta.supportsMultiBoard) {
      return { supported: false, reason: `${meta.name} is single-board bitboard/4x4 only; cannot run on Nexus multi-board state.` };
    }
    if (ruleCtx.tactics && !meta.supportsTactics) {
      return { supported: false, reason: `${meta.name} does not model opponent Tactics energy/skills.` };
    }
    if (ruleCtx.dynamicTerrain && !meta.supportsDynamicTerrain) {
      return { supported: false, reason: `${meta.name} does not model Dynamic World terrain cells.` };
    }
    return { supported: true, reason: "ok", meta };
  }

  function chooseUnifiedMove(agentId, grid, budget = {}, rng = Math.random, ctx = {}) {
    const AI = AIRef();
    const Core = CoreRef();
    const Wasm = WasmRef();
    const NT = NTupleRef();
    const t0 = nowMs();
    const N = Array.isArray(grid) ? grid.length : 4;
    const capCheck = checkAgentCapability(agentId, Object.assign({ boardSize: N }, ctx.ruleSpec || {}));
    if (!capCheck.supported) {
      return {
        bestDir: -1,
        unsupported: true,
        unsupportedReason: capCheck.reason,
        nodes: 0,
        elapsedMs: Number((nowMs() - t0).toFixed(3)),
        dirScores: [-Infinity, -Infinity, -Infinity, -Infinity],
        backend: "unsupported",
      };
    }
    const Eng = EngineRef();
    const ruleSpec = Eng && typeof Eng.defaultRuleSpec === "function"
      ? Eng.defaultRuleSpec(Object.assign({ boardSize: N }, ctx.ruleSpec || {}))
      : Object.assign({ mode: "normal", boardSize: N }, ctx.ruleSpec || {});
    const depth = Math.max(1, Math.min(4, Number(budget.depth || 2)));
    const maxNodes = Math.max(100, Number(budget.maxNodes || 25000));
    const timeBudgetMs = Math.max(2, Number(budget.timeBudgetMs || 20));
    const dirCount = Eng && typeof Eng.getDirCount === "function" ? Eng.getDirCount(ruleSpec) : 4;
    const isClassic4 = N === 4 && ruleSpec.topology === "rect" && ruleSpec.mergeRule === "standard" && ruleSpec.moveRule === "slide";
    const legal = [];
    for (let d = 0; d < dirCount; d++) {
      const mv = isClassic4 && Core ? Core.moveMatrixPure(grid, d, "normal") : (Eng ? Eng.applyMove(grid, d, ruleSpec) : { moved: false });
      if (mv.moved) legal.push(d);
    }
    if (!legal.length) return { bestDir: -1, nodes: 0, elapsedMs: 0, dirScores: Array(dirCount).fill(-Infinity), backend: "none" };

    let bestDir = legal[0];
    let dirScores = Array(dirCount).fill(-Infinity);
    let nodes = 0;
    let backend = "js";

    if (agentId === "random") {
      bestDir = legal[Math.floor(rng() * legal.length)];
      for (const d of legal) dirScores[d] = 1;
      nodes = legal.length;
      backend = "random";
    } else if (agentId === "greedy") {
      let bestG = -1;
      for (const d of legal) {
        const mv = isClassic4 && Core ? Core.moveMatrixPure(grid, d, "normal") : Eng.applyMove(grid, d, ruleSpec);
        dirScores[d] = mv.gained;
        nodes++;
        if (mv.gained > bestG) { bestG = mv.gained; bestDir = d; }
      }
      backend = "greedy";
    } else if (agentId === "expectimax_master" && N === 4) {
      let usedWasm = false;
      if (Wasm && Wasm.isReady && Wasm.isReady()) {
        const rw = Wasm.findBestMove(grid, { master: true, depth: Math.min(3, depth), maxNodes, timeBudgetMs });
        if (rw && rw.bestDir >= 0) {
          bestDir = rw.bestDir;
          dirScores = (rw.dirScores || dirScores).map((x) => (x === null || x === undefined ? -Infinity : x));
          nodes = Number(rw.nodes || 0);
          backend = "wasm";
          usedWasm = true;
        }
      }
      if (!usedWasm && AI) {
        const solver = ctx.solver || new AI.SolverEngine();
        const r = typeof solver.findBestMoveMaster === "function"
          ? solver.findBestMoveMaster(grid, { maxNodes, timeBudgetMs, fixedDepth: Math.min(3, depth) })
          : AI.evaluateDirectionsExpectimax(grid, Math.min(3, depth), solver, { maxNodes, timeBudgetMs });
        bestDir = r.bestDir >= 0 ? r.bestDir : legal[0];
        const rawScores = r.scores || r.dirScores;
        if (Array.isArray(rawScores)) {
          dirScores = rawScores.map((x) => (x === null || x === undefined ? -Infinity : x));
        }
        nodes = Number(r.nodes || 0);
        backend = "expectimax_master_js";
      }
    } else if (agentId === "expectimax" && N === 4 && AI) {
      const solver = ctx.solver || new AI.SolverEngine();
      const r = AI.evaluateDirectionsExpectimax(grid, Math.min(2, depth), solver, { maxNodes, timeBudgetMs });
      bestDir = r.bestDir >= 0 ? r.bestDir : legal[0];
      dirScores = (r.scores || r.dirScores || dirScores).map((x) => (x === null || x === undefined ? -Infinity : x));
      nodes = Number(r.nodes || 0);
      backend = "expectimax_js";
    } else if (agentId === "beam" && N === 4 && AI && typeof AI.runBeamSearchMove === "function") {
      const solver = ctx.solver || new AI.SolverEngine();
      const r = AI.runBeamSearchMove(grid, 6, Math.min(3, Math.max(2, depth)), solver, { maxNodes, timeBudgetMs });
      bestDir = r.bestDir >= 0 ? r.bestDir : legal[0];
      dirScores = (r.dirScores || dirScores).map((x) => (x === null || x === undefined ? -Infinity : x));
      nodes = Number(r.nodes || 0);
      backend = "beam_expectimax";
    } else if (agentId === "mcts" && N === 4 && AI && typeof AI.runMctsMove === "function") {
      const rolloutsPerDir = Math.max(4, Math.min(32, Math.floor(maxNodes / 400)));
      const r = AI.runMctsMove(grid, rolloutsPerDir, 16, rng, { maxNodes, timeBudgetMs });
      bestDir = r.bestDir >= 0 ? r.bestDir : legal[0];
      dirScores = (r.dirScores || dirScores).map((x) => (x === null || x === undefined ? -Infinity : x));
      nodes = Number(r.nodes || 0);
      backend = "ucb1_mcts";
    } else if (agentId === "monte_carlo" && AI) {
      const rollouts = Math.max(4, Math.min(40, Math.floor(maxNodes / 400)));
      let bestAvg = -Infinity;
      for (const d of legal) {
        let sum = 0;
        let doneR = 0;
        for (let i = 0; i < rollouts; i++) {
          const mv = Core.moveMatrixPure(grid, d, "normal");
          let g = mv.grid.map((row) => row.slice());
          let sc = mv.gained;
          doneR++;
          nodes++;
          if (N === 4) AI.simSpawn4(g, rng, 0.1);
          else {
            const emp = [];
            for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (g[r][c] === 0) emp.push([r, c]);
            if (emp.length) { const [er, ec] = emp[Math.floor(rng() * emp.length)]; g[er][ec] = rng() < 0.1 ? 4 : 2; }
          }
          for (let step = 0; step < 10; step++) {
            const ld = [0, 1, 2, 3].filter((x) => Core.moveMatrixPure(g, x, "normal").moved);
            if (!ld.length) break;
            const m2 = Core.moveMatrixPure(g, ld[Math.floor(rng() * ld.length)], "normal");
            g = m2.grid;
            sc += m2.gained;
            nodes++;
            if (N === 4) AI.simSpawn4(g, rng, 0.1);
            else {
              const emp = [];
              for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (g[r][c] === 0) emp.push([r, c]);
              if (emp.length) { const [er, ec] = emp[Math.floor(rng() * emp.length)]; g[er][ec] = rng() < 0.1 ? 4 : 2; }
            }
          }
          sum += sc;
          if (nowMs() - t0 > timeBudgetMs) break;
        }
        const avg = sum / Math.max(1, doneR);
        dirScores[d] = avg;
        if (avg > bestAvg) { bestAvg = avg; bestDir = d; }
      }
      backend = "monte_carlo_rollout";
    } else if ((agentId === "ntuple_td" || agentId === "hybrid_search_ntuple") && N === 4 && NT) {
      const net = ctx.ntNet || NT.getSharedNTupleNet(true);
      const useHybrid = agentId === "hybrid_search_ntuple";
      if (useHybrid && net && typeof net.findBestMoveHybrid === "function") {
        const rH = net.findBestMoveHybrid(grid, { maxNodes, timeBudgetMs });
        bestDir = rH.bestDir >= 0 ? rH.bestDir : legal[0];
        nodes = Number(rH.nodes || 0);
        const hScores = rH.dirVals || rH.dirScores;
        if (Array.isArray(hScores)) dirScores = hScores.map((x) => (x === null || x === undefined ? -Infinity : x));
      } else if (net && typeof net.findBestMove === "function") {
        const rN = net.findBestMove(grid, depth >= 2, { maxNodes, timeBudgetMs });
        bestDir = rN.bestDir >= 0 ? rN.bestDir : legal[0];
        nodes = Number(rN.nodes || 0);
        const nScores = rN.dirVals || rN.dirScores;
        if (Array.isArray(nScores)) dirScores = nScores.map((x) => (x === null || x === undefined ? -Infinity : x));
      }
      backend = useHybrid ? "hybrid_rl_search" : "ntuple_td";
    } else if (agentId === "ai_dna" && AI && typeof AI.runCustomDnaMove === "function") {
      const r = AI.runCustomDnaMove(grid, ctx.dnaWeights || AI.DEFAULT_AI_DNA, Math.min(2, depth));
      bestDir = r.bestDir >= 0 ? r.bestDir : legal[0];
      dirScores = (r.dirScores || dirScores).map((x) => (x === null || x === undefined ? -Infinity : x));
      nodes = Number(r.nodes || 0);
      backend = "custom_ai_dna";
    }

    return {
      bestDir,
      dirScores,
      nodes,
      elapsedMs: Number((nowMs() - t0).toFixed(3)),
      backend,
    };
  }

  // =========================================================================
  // 2. BENCHMARK STUDIO 3.0 (PAUSE/RESUME, PAIRED SEEDS, CI95, NPS, EXPORT)
  // =========================================================================
  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos);
    const hi = Math.ceil(pos);
    if (lo === hi) return sorted[lo];
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  function computeExperimentDigest(config) {
    const Eng = EngineRef();
    const s = JSON.stringify({
      agents: config.agents || [],
      seeds: config.seeds || [],
      depth: config.depth || 2,
      timeBudgetMs: config.timeBudgetMs || 20,
      nodeBudget: config.nodeBudget || 20000,
      boardSize: config.boardSize || 4,
      maxMoves: config.maxMoves || 800,
    });
    return Eng && Eng.fnv1aHex ? Eng.fnv1aHex(s) : String(s.length);
  }

  function createBenchmarkSession(config = {}) {
    const agents = Array.isArray(config.agents) && config.agents.length ? config.agents : ["greedy", "expectimax", "ntuple_td"];
    const gamesPerAgent = Math.max(1, Math.min(50, Number(config.gamesPerAgent || 3)));
    const seeds = Array.isArray(config.seeds) && config.seeds.length
      ? config.seeds.slice(0, 50)
      : Array.from({ length: gamesPerAgent }, (_, i) => `${config.seedPrefix || "BENCH3"}-${i + 1}`);
    const queue = [];
    for (const a of agents) for (const sd of seeds) queue.push({ agentId: a, seed: sd });

    return {
      id: `bm3_${Date.now().toString(36)}`,
      config: {
        agents,
        seeds,
        depth: Number(config.depth || 2),
        timeBudgetMs: Number(config.timeBudgetMs || 15),
        nodeBudget: Number(config.nodeBudget || 20000),
        boardSize: Number(config.boardSize || 4),
        maxMoves: Math.max(30, Number(config.maxMoves || 400)),
      },
      digest: computeExperimentDigest(Object.assign({}, config, { agents, seeds })),
      queue,
      cursor: 0,
      paused: false,
      results: [],
      startedAt: Date.now(),
    };
  }

  function runSingleBenchmarkGame(agentId, seed, cfg) {
    const Eng = EngineRef();
    const AI = AIRef();
    const NT = NTupleRef();
    const st = Eng.createGameState({ mode: "normal", boardSize: cfg.boardSize || 4 }, seed);
    const rng = makeRng(`agent::${agentId}::${seed}`);
    const ctx = { solver: AI ? new AI.SolverEngine() : null, ntNet: NT ? NT.getSharedNTupleNet(true) : null };
    const stepLatencies = [];
    let totalNodes = 0;
    const tStart = nowMs();

    while (st.moves < (cfg.maxMoves || 400)) {
      const r = chooseUnifiedMove(agentId, st.grid, { depth: cfg.depth, timeBudgetMs: cfg.timeBudgetMs, maxNodes: cfg.nodeBudget }, rng, ctx);
      if (r.bestDir < 0) break;
      stepLatencies.push(r.elapsedMs);
      totalNodes += r.nodes;
      const stepRes = Eng.stepGameState(st, r.bestDir);
      if (!stepRes.moved) break;
    }
    const wallMs = Math.max(0.1, nowMs() - tStart);
    stepLatencies.sort((a, b) => a - b);
    return {
      agentId,
      seed,
      score: st.score,
      maxTile: Eng.getGridMaxTile(st.grid),
      moves: st.moves,
      totalNodes,
      wallMs: Number(wallMs.toFixed(2)),
      avgDecisionMs: Number((stepLatencies.reduce((a, b) => a + b, 0) / Math.max(1, stepLatencies.length)).toFixed(3)),
      p95DecisionMs: Number(quantile(stepLatencies, 0.95).toFixed(3)),
      nps: Math.round((totalNodes / wallMs) * 1000),
      truncated: st.moves >= (cfg.maxMoves || 400),
    };
  }

  function stepBenchmarkSession(session, batchSize = 2) {
    if (!session || session.paused || session.cursor >= session.queue.length) return { done: session ? session.cursor >= session.queue.length : true };
    const end = Math.min(session.queue.length, session.cursor + Math.max(1, batchSize));
    for (let i = session.cursor; i < end; i++) {
      const job = session.queue[i];
      session.results.push(runSingleBenchmarkGame(job.agentId, job.seed, session.config));
    }
    session.cursor = end;
    return { done: session.cursor >= session.queue.length, progressPct: Math.round((session.cursor / Math.max(1, session.queue.length)) * 100) };
  }

  function summarizeBenchmarkSession(session) {
    const byAgent = {};
    const tiles = [2048, 4096, 8192, 16384, 32768];
    for (const a of session.config.agents) {
      const rows = session.results.filter((r) => r.agentId === a);
      const scores = rows.map((r) => r.score).sort((x, y) => x - y);
      const n = scores.length;
      const mean = n ? scores.reduce((x, y) => x + y, 0) / n : 0;
      const variance = n > 1 ? scores.reduce((acc, s) => acc + (s - mean) ** 2, 0) / (n - 1) : 0;
      const stdDev = Math.sqrt(variance);
      const se = n > 0 ? stdDev / Math.sqrt(n) : 0;
      const totalMs = rows.reduce((x, r) => x + r.wallMs, 0);
      const totalNodes = rows.reduce((x, r) => x + r.totalNodes, 0);
      const tileAttainment = {};
      for (const t of tiles) tileAttainment[t] = n ? Math.round((rows.filter((r) => r.maxTile >= t).length / n) * 100) : 0;
      byAgent[a] = {
        agentId: a,
        games: n,
        meanScore: Math.round(mean),
        medianScore: Math.round(quantile(scores, 0.5)),
        stdDev: Math.round(stdDev),
        ci95: [Math.max(0, Math.round(mean - 1.96 * se)), Math.round(mean + 1.96 * se)],
        quantiles: { p25: Math.round(quantile(scores, 0.25)), p50: Math.round(quantile(scores, 0.5)), p75: Math.round(quantile(scores, 0.75)), p95: Math.round(quantile(scores, 0.95)) },
        tileAttainment,
        avgDecisionMs: n ? Number((rows.reduce((x, r) => x + r.avgDecisionMs, 0) / n).toFixed(3)) : 0,
        p95DecisionMs: n ? Number(Math.max(...rows.map((r) => r.p95DecisionMs)).toFixed(3)) : 0,
        nps: totalMs > 0 ? Math.round((totalNodes / totalMs) * 1000) : 0,
        scorePerMs: totalMs > 0 ? Number((rows.reduce((x, r) => x + r.score, 0) / totalMs).toFixed(2)) : 0,
        scorePerKNode: totalNodes > 0 ? Number((rows.reduce((x, r) => x + r.score, 0) / (totalNodes / 1000)).toFixed(2)) : 0,
      };
    }
    return {
      id: session.id,
      digest: session.digest,
      completed: session.cursor,
      total: session.queue.length,
      byAgent,
      pairedSeeds: session.config.seeds,
    };
  }

  function exportBenchmarkCsv(session) {
    const head = "agentId,seed,score,maxTile,moves,totalNodes,wallMs,avgDecisionMs,p95DecisionMs,nps,truncated\n";
    return head + (session.results || []).map((r) =>
      [r.agentId, r.seed, r.score, r.maxTile, r.moves, r.totalNodes, r.wallMs, r.avgDecisionMs, r.p95DecisionMs, r.nps, r.truncated ? 1 : 0].join(",")
    ).join("\n");
  }

  // =========================================================================
  // 3. MULTI-ALGORITHM EXPLAINABILITY 3.0 (DISAGREEMENT & EPISTEMIC LABELS)
  // =========================================================================
  function explainBoardMultiAlgo(grid, opts = {}) {
    const Core = CoreRef();
    const Eng = EngineRef();
    if (!Array.isArray(grid) || grid.length !== 4 || !Core || !Eng) return null;
    const algos = opts.algos || ["expectimax", "ntuple_td", "greedy"];
    const votes = {};
    const dirNames = ["↑ Up", "↓ Down", "← Left", "→ Right"];

    for (const aid of algos) {
      const r = chooseUnifiedMove(aid, grid, { depth: Number(opts.depth || 2), maxNodes: 15000 });
      const meta = AGENT_CATALOG.find((x) => x.id === aid) || { epistemicType: "heuristic_search" };
      votes[aid] = {
        bestDir: r.bestDir,
        bestLabel: r.bestDir >= 0 ? dirNames[r.bestDir] : "--",
        dirScores: r.dirScores,
        elapsedMs: r.elapsedMs,
        nodes: r.nodes,
        epistemicType: meta.epistemicType,
      };
    }

    const chosenSet = new Set(Object.values(votes).map((v) => v.bestDir).filter((d) => d >= 0));
    const hasDisagreement = chosenSet.size > 1;
    const primaryDir = votes.expectimax?.bestDir ?? votes.ntuple_td?.bestDir ?? 0;

    const directions = [0, 1, 2, 3].map((d) => {
      const mv = Core.moveMatrixPure(grid, d, "normal");
      if (!mv.moved) return { dir: d, label: dirNames[d], legal: false };
      const tel = Eng.computeLiveHudTelemetry(mv.grid, { score: mv.gained });
      return {
        dir: d,
        label: dirNames[d],
        legal: true,
        afterGrid: mv.grid,
        immediateGain: mv.gained,
        emptyAfter: tel.emptyCount,
        monotonicityPct: tel.monotonicityPct,
        smoothnessPct: tel.smoothnessPct,
        cornerState: tel.cornerState,
        dangerScore: tel.dangerScore,
        expectimaxScore: votes.expectimax?.dirScores?.[d] ?? null,
        ntupleValue: votes.ntuple_td?.dirScores?.[d] ?? null,
      };
    });

    return {
      primaryDir,
      primaryLabel: primaryDir >= 0 ? dirNames[primaryDir] : "--",
      hasDisagreement,
      disagreementNote: hasDisagreement
        ? `Algorithm divergence detected (${Object.entries(votes).map(([k, v]) => `${k}:${v.bestLabel}`).join(" vs ")}) — treat position as strategically nuanced.`
        : `All ${algos.length} algorithms agree on ${dirNames[primaryDir]}.`,
      votes,
      directions,
      epistemicDistinction: {
        heuristic_search: "Depth-bounded Expectimax heuristic score (not exact game-tree proof)",
        learned_value: "TD N-Tuple learned expected remaining score approximation",
        simulation_stat: "Finite Monte Carlo sample mean",
        bfs_proven_optimal: "Only zero-spawn deterministic endgames admit BFS optimal proof",
      },
    };
  }

  // =========================================================================
  // 4. AI TOURNAMENT 3.0 (ROUND-ROBIN & KNOCKOUT, STRICTLY ISOLATED FROM HUMAN LB)
  // =========================================================================
  function runAiTournament(opts = {}) {
    const participants = Array.isArray(opts.agents) && opts.agents.length >= 2
      ? opts.agents
      : ["greedy", "expectimax", "ntuple_td", "hybrid_search_ntuple"];
    const format = opts.format === "knockout" ? "knockout" : "round_robin";
    const seeds = Array.isArray(opts.seeds) && opts.seeds.length ? opts.seeds : ["AIT-S1", "AIT-S2"];
    const cfg = { depth: Number(opts.depth || 1), maxMoves: Math.max(40, Number(opts.maxMoves || 180)), boardSize: 4, timeBudgetMs: 12, nodeBudget: 8000 };

    // Pre-run each participant on identical seeds for 100% fair paired comparison
    const perfByAgentSeed = {};
    for (const a of participants) {
      perfByAgentSeed[a] = {};
      for (const sd of seeds) {
        perfByAgentSeed[a][sd] = runSingleBenchmarkGame(a, sd, cfg);
      }
    }

    const stats = {};
    for (const a of participants) stats[a] = { agentId: a, rating: 1500, wins: 0, losses: 0, draws: 0, points: 0, totalScore: 0 };
    const matches = [];

    if (format === "round_robin") {
      for (let i = 0; i < participants.length; i++) {
        for (let j = i + 1; j < participants.length; j++) {
          const a = participants[i], b = participants[j];
          let sA = 0, sB = 0;
          for (const sd of seeds) { sA += perfByAgentSeed[a][sd].score; sB += perfByAgentSeed[b][sd].score; }
          const resA = sA > sB ? 1 : (sA < sB ? 0 : 0.5);
          stats[a].totalScore += sA; stats[b].totalScore += sB;
          if (resA === 1) { stats[a].wins++; stats[a].points += 3; stats[b].losses++; }
          else if (resA === 0) { stats[b].wins++; stats[b].points += 3; stats[a].losses++; }
          else { stats[a].draws++; stats[b].draws++; stats[a].points++; stats[b].points++; }
          const expA = 1 / (1 + Math.pow(10, (stats[b].rating - stats[a].rating) / 400));
          const delta = Math.round(32 * (resA - expA));
          stats[a].rating += delta;
          stats[b].rating -= delta;
          matches.push({ playerA: a, playerB: b, scoreA: sA, scoreB: sB, winner: resA === 1 ? a : (resA === 0 ? b : "draw") });
        }
      }
    } else {
      let bracket = participants.slice();
      let round = 1;
      while (bracket.length > 1) {
        const next = [];
        for (let i = 0; i < bracket.length; i += 2) {
          if (i + 1 >= bracket.length) { next.push(bracket[i]); continue; }
          const a = bracket[i], b = bracket[i + 1];
          let sA = 0, sB = 0;
          for (const sd of seeds) { sA += perfByAgentSeed[a][sd].score; sB += perfByAgentSeed[b][sd].score; }
          const winner = sA >= sB ? a : b;
          const loser = winner === a ? b : a;
          stats[winner].wins++; stats[winner].points += 3; stats[winner].rating += 20;
          stats[loser].losses++; stats[loser].rating -= 20;
          stats[a].totalScore += sA; stats[b].totalScore += sB;
          matches.push({ round, playerA: a, playerB: b, scoreA: sA, scoreB: sB, winner });
          next.push(winner);
        }
        bracket = next;
        round++;
      }
    }

    const standings = Object.values(stats).sort((x, y) => y.points - x.points || y.rating - x.rating || y.totalScore - x.totalScore);
    return {
      ok: true,
      humanLeaderboardIsolated: true,
      format,
      budgetGroup: opts.budgetGroup || "balanced",
      seeds,
      champion: standings[0]?.agentId || null,
      standings,
      matches,
      summaryReport: `${format.toUpperCase()} AI League (${seeds.length} paired seeds): Champion=${standings[0]?.agentId} (Rating ${standings[0]?.rating}, ${standings[0]?.wins}W-${standings[0]?.losses}L). Strictly isolated from human ranked leaderboards.`,
    };
  }

  const api = {
    AGENT_CATALOG,
    checkAgentCapability,
    chooseUnifiedMove,
    computeExperimentDigest,
    createBenchmarkSession,
    stepBenchmarkSession,
    summarizeBenchmarkSession,
    exportBenchmarkCsv,
    explainBoardMultiAlgo,
    runAiTournament,
  };

  root.Game2048AILabV3 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
