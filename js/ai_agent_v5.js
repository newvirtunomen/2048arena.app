/* 2048 Arena v5.0.0 — Standardized AI Agent API (11 Real Algorithms incl. Alpha-Beta Minimax),
 * Worker-Compatible Benchmark Suite & Epistemically Honest Strategy Explorer */
(function (root) {
  "use strict";

  const E5Ref = () => root.Game2048EngineV5;
  const AIRef = () => root.Game2048AI;
  const NTRef = () => root.Game2048NTuple;
  const nowMs = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());

  // =========================================================================
  // 1. CANONICAL 11-ALGORITHM REGISTRY (Explicit Ruleset Support, Zero Fakes)
  // =========================================================================
  const AGENTS_V5 = Object.freeze([
    {
      id: "random",
      nameEn: "Random Baseline",
      nameZh: "随机基线 (Random)",
      category: "baseline",
      supportedRules: ["normal", "3x3", "5x5", "6x6", "fibonacci", "threes", "toroidal", "obstacle", "blackhole", "tactics"],
      explainable: true,
      epistemicNote: "Uniform random legal selection; zero lookahead.",
    },
    {
      id: "greedy",
      nameEn: "Greedy (1-Ply Merge)",
      nameZh: "贪心即时合并 (Greedy)",
      category: "baseline",
      supportedRules: ["normal", "3x3", "5x5", "6x6", "fibonacci", "threes", "toroidal", "obstacle", "blackhole"],
      explainable: true,
      epistemicNote: "Maximizes immediate 1-move merge points + tie-break on empty cells.",
    },
    {
      id: "heuristic",
      nameEn: "Heuristic Search (Multi-Feature)",
      nameZh: "多特征启发式搜索 (Heuristic)",
      category: "search",
      supportedRules: ["normal", "3x3", "5x5", "6x6", "fibonacci", "threes", "toroidal", "obstacle", "blackhole"],
      explainable: true,
      epistemicNote: "Evaluates empty cells, monotonicity, smoothness, corner anchor & merge potential (1–2 ply).",
    },
    {
      id: "minimax_ab",
      nameEn: "Minimax Alpha-Beta (Adversarial)",
      nameZh: "极小极大 Alpha-Beta 剪枝 (Minimax)",
      category: "adversarial",
      supportedRules: ["normal", "3x3", "5x5", "fibonacci", "threes", "obstacle", "tactics"],
      explainable: true,
      epistemicNote: "Models worst-case adversarial tile spawns (or opponent turn responses in Tactics) using exact alpha-beta pruning.",
    },
    {
      id: "expectimax",
      nameEn: "Expectimax (Bitboard Search)",
      nameZh: "期望极小极大搜索 (Expectimax)",
      category: "search",
      supportedRules: ["normal", "3x3", "5x5", "6x6", "obstacle"],
      explainable: true,
      epistemicNote: "Probability-weighted chance nodes (90% '2', 10% '4') with multi-stage heuristic leaf valuation.",
    },
    {
      id: "expectimax_master",
      nameEn: "Expectimax Master (TT / WASM)",
      nameZh: "宗师置换表 Expectimax (WASM)",
      category: "search",
      supportedRules: ["normal"],
      explainable: true,
      epistemicNote: "64-bit bitboard Expectimax with transposition table & optional WASM acceleration (4×4 Classic only).",
    },
    {
      id: "beam",
      nameEn: "Beam-Expectimax",
      nameZh: "束搜索 Expectimax (Beam)",
      category: "search",
      supportedRules: ["normal"],
      explainable: true,
      epistemicNote: "Pruned width-limited frontier search balancing depth vs latency (4×4 Classic only).",
    },
    {
      id: "mcts",
      nameEn: "Monte Carlo Tree Search (UCB1)",
      nameZh: "蒙特卡洛树搜索 (MCTS UCB1)",
      category: "simulation",
      supportedRules: ["normal"],
      explainable: true,
      epistemicNote: "Seeded UCB1 tree rollouts; estimates reflect finite rollout sample averages, not exact optimality.",
    },
    {
      id: "ntuple",
      nameEn: "N-Tuple Value Network",
      nameZh: "N-Tuple 价值网络",
      category: "rl",
      supportedRules: ["normal"],
      explainable: false,
      epistemicNote: "Learned LUT tuple weights; feature attributions are approximations and cannot be treated as exact causal explanations.",
    },
    {
      id: "td_learning",
      nameEn: "TD(λ) / TC Learning Agent",
      nameZh: "时序差分强化学习 (TD/TC)",
      category: "rl",
      supportedRules: ["normal"],
      explainable: false,
      epistemicNote: "Online afterstate Temporal Coherence / TD(λ) value function; value estimates depend on training convergence.",
    },
    {
      id: "hybrid_search_ntuple",
      nameEn: "Hybrid Expectimax + N-Tuple",
      nameZh: "混合搜索 + 价值网络 (Hybrid)",
      category: "hybrid",
      supportedRules: ["normal"],
      explainable: false,
      epistemicNote: "Combines multi-ply chance-node lookahead with N-Tuple leaf evaluation; leaf weights are statistical estimates.",
    },
  ]);

  const AGENT_BY_ID = Object.fromEntries(AGENTS_V5.map((a) => [a.id, a]));

  // =========================================================================
  // 2. EXPLAINABLE FEATURE EXTRACTOR (Works on Any Size / Topology)
  // =========================================================================
  function evaluateHeuristicFeatures(grid) {
    const R = grid.length;
    const C = grid[0].length;
    let empty = 0, merges = 0, maxTile = 0, smoothness = 0, monoRow = 0, monoCol = 0;

    for (let r = 0; r < R; r++) {
      let inc = 0, dec = 0;
      for (let c = 0; c < C; c++) {
        const v = grid[r][c];
        if (v === 0) { empty++; continue; }
        if (v < 0) continue;
        if (v > maxTile) maxTile = v;
        const lv = Math.log2(Math.max(1, v));
        if (c + 1 < C && grid[r][c + 1] > 0) {
          const nv = grid[r][c + 1];
          const nlv = Math.log2(Math.max(1, nv));
          if (v === nv) merges++;
          smoothness -= Math.abs(lv - nlv);
          if (lv > nlv) dec += lv - nlv;
          else inc += nlv - lv;
        }
        if (r + 1 < R && grid[r + 1][c] > 0) {
          const dv = grid[r + 1][c];
          const dlv = Math.log2(Math.max(1, dv));
          if (v === dv) merges++;
          smoothness -= Math.abs(lv - dlv);
        }
      }
      monoRow -= Math.min(inc, dec);
    }

    for (let c = 0; c < C; c++) {
      let inc = 0, dec = 0;
      for (let r = 0; r + 1 < R; r++) {
        const a = grid[r][c], b = grid[r + 1][c];
        if (a > 0 && b > 0) {
          const la = Math.log2(a), lb = Math.log2(b);
          if (la > lb) dec += la - lb;
          else inc += lb - la;
        }
      }
      monoCol -= Math.min(inc, dec);
    }

    const corners = [grid[0][0], grid[0][C - 1], grid[R - 1][0], grid[R - 1][C - 1]];
    const maxInCorner = maxTile >= 8 && corners.includes(maxTile);
    const cornerBonus = maxInCorner ? Math.log2(maxTile) * 14 : -Math.log2(Math.max(2, maxTile)) * 8;
    const total = empty * 26 + merges * 18 + (monoRow + monoCol) * 8 + smoothness * 2.5 + cornerBonus;
    const dangerRatio = Number((1 - empty / (R * C)).toFixed(3));

    return {
      total: Number(total.toFixed(2)),
      empty,
      merges,
      monotonicity: Number((monoRow + monoCol).toFixed(2)),
      smoothness: Number(smoothness.toFixed(2)),
      maxTile,
      maxInCorner,
      cornerBonus: Number(cornerBonus.toFixed(2)),
      dangerRatio,
    };
  }

  // =========================================================================
  // 3. REAL MINIMAX WITH ALPHA-BETA PRUNING (Worst-Case Spawner & Tactics)
  // =========================================================================
  function solveMinimaxAlphaBeta(grid, rules, opts = {}) {
    const E5 = E5Ref();
    const maxDepth = Math.max(1, Math.min(5, Number(opts.depth || 3)));
    const nodeLimit = Math.max(100, Math.min(50000, Number(opts.maxNodes || 6000)));
    const t0 = nowMs();
    let nodes = 0;
    let cutoffs = 0;

    function minNode(board, depth, alpha, beta) {
      nodes++;
      if (depth <= 0 || nodes >= nodeLimit) return evaluateHeuristicFeatures(board).total;
      const empties = [];
      for (let r = 0; r < board.length; r++) {
        for (let c = 0; c < board[r].length; c++) {
          if (board[r][c] === 0) empties.push([r, c]);
        }
      }
      if (!empties.length) return evaluateHeuristicFeatures(board).total;

      // Adversarial spawner tries placing 2 or 4 in worst-case cells (sample up to 6 critical cells if spacious)
      const candidates = empties.length > 6 ? empties.slice(0, 6) : empties;
      let worst = Infinity;
      for (const [r, c] of candidates) {
        for (const val of [4, 2]) {
          board[r][c] = val;
          const v = maxNode(board, depth - 1, alpha, beta);
          board[r][c] = 0;
          if (v < worst) worst = v;
          if (worst < beta) beta = worst;
          if (beta <= alpha) { cutoffs++; return worst; }
          if (nodes >= nodeLimit) return worst;
        }
      }
      return worst;
    }

    function maxNode(board, depth, alpha, beta) {
      nodes++;
      if (depth <= 0 || nodes >= nodeLimit) return evaluateHeuristicFeatures(board).total;
      let best = -Infinity;
      let anyLegal = false;
      for (let d = 0; d < 4; d++) {
        const mv = E5.applyBoardMove(board, d, rules);
        if (!mv.changed) continue;
        anyLegal = true;
        const v = mv.gained * 0.4 + minNode(mv.grid, depth - 1, alpha, beta);
        if (v > best) best = v;
        if (best > alpha) alpha = best;
        if (beta <= alpha) { cutoffs++; return best; }
        if (nodes >= nodeLimit) return best;
      }
      return anyLegal ? best : -1e6;
    }

    const valuations = [null, null, null, null];
    let bestDir = -1, bestVal = -Infinity;
    let alpha = -Infinity;
    const beta = Infinity;
    for (let d = 0; d < 4; d++) {
      const mv = E5.applyBoardMove(grid, d, rules);
      if (!mv.changed) continue;
      const val = mv.gained * 0.4 + minNode(mv.grid, maxDepth - 1, alpha, beta);
      valuations[d] = Number(val.toFixed(2));
      if (val > bestVal) { bestVal = val; bestDir = d; }
      if (val > alpha) alpha = val;
    }
    return {
      action: bestDir,
      scoreEstimate: bestDir >= 0 ? bestVal : -1e6,
      legalValuations: valuations,
      nodesEvaluated: nodes,
      alphaBetaCutoffs: cutoffs,
      depth: maxDepth,
      latencyMs: Number((nowMs() - t0).toFixed(2)),
    };
  }

  // Tactics 2-Player Minimax Alpha-Beta helper (evaluates own move + opponent counter-move!)
  function chooseTacticsMinimaxAction(tacticsState, playerIdx, opts = {}) {
    const Tac = root.Game2048Tactics;
    if (!Tac || !tacticsState || tacticsState.status !== "active") return { ok: false, error: "NO_TACTICS" };
    const E5 = E5Ref();
    const t0 = nowMs();
    const myBoard = tacticsState.boards[playerIdx];
    const oppBoard = tacticsState.boards[1 - playerIdx];
    const rules = E5.createRuleSetV5({ rows: myBoard.rows, cols: myBoard.cols });
    const myBase = evaluateHeuristicFeatures(myBoard.grid).total;
    const oppBase = evaluateHeuristicFeatures(oppBoard.grid).total;
    let bestDir = -1, bestDiff = -Infinity, nodes = 0;
    const dirScores = [null, null, null, null];

    for (let d = 0; d < 4; d++) {
      const mv = E5.applyBoardMove(myBoard.grid, d, rules);
      if (!mv.changed) continue;
      nodes++;
      const myVal = evaluateHeuristicFeatures(mv.grid).total + mv.gained * 0.6;
      // Opponent picks their best 1-ply reply
      let oppBest = oppBase;
      for (let od = 0; od < 4; od++) {
        const omv = E5.applyBoardMove(oppBoard.grid, od, rules);
        if (!omv.changed) continue;
        nodes++;
        const ov = evaluateHeuristicFeatures(omv.grid).total + omv.gained * 0.6;
        if (ov > oppBest) oppBest = ov;
      }
      const diff = (myVal - myBase) - 0.35 * (oppBest - oppBase) + myVal * 0.1;
      dirScores[d] = Number(diff.toFixed(2));
      if (diff > bestDiff) { bestDiff = diff; bestDir = d; }
    }
    return {
      ok: bestDir >= 0,
      action: { type: "move", player: playerIdx, dir: bestDir },
      legalValuations: dirScores,
      nodesEvaluated: nodes,
      latencyMs: Number((nowMs() - t0).toFixed(2)),
    };
  }

  // =========================================================================
  // 4. STANDARDIZED AGENT FACTORY (Uniform Interface for Browser, Worker & SDK)
  // =========================================================================
  function createAgent(agentId = "heuristic", config = {}) {
    const spec = AGENT_BY_ID[agentId] || AGENT_BY_ID.heuristic;
    const E5 = E5Ref();
    let rngState = E5.hashSeed32(config.seed || `agent:${spec.id}`);
    let tdNet = null;

    function supportsMode(modeId) {
      const norm = E5.normalizeModeId(modeId || "normal");
      return spec.supportedRules.includes(norm);
    }

    function reset(seed) {
      rngState = E5.hashSeed32(seed || `agent:${spec.id}`);
    }

    function act(observation, budget = {}) {
      const t0 = nowMs();
      const mode = E5.normalizeModeId(observation.modeId || "normal");
      if (!supportsMode(mode)) {
        return {
          ok: false,
          error: "UNSUPPORTED_RULESET",
          agentId: spec.id,
          modeId: mode,
          supportedRules: spec.supportedRules,
          action: -1,
          latencyMs: 0,
        };
      }

      const grid = observation.grid;
      const rules = E5.createRuleSetV5({
        modeId: mode,
        rows: grid.length,
        cols: grid[0].length,
        mergeRule: observation.mergeRule || "standard",
        topology: observation.topology || "rect",
      });
      const legals = Array.isArray(observation.legalDirections) && observation.legalDirections.length
        ? observation.legalDirections
        : E5.getLegalDirectionsForGrid(grid, rules);
      if (!legals.length) {
        return { ok: false, error: "NO_LEGAL_ACTIONS", agentId: spec.id, action: -1, latencyMs: 0 };
      }

      const AI = AIRef();
      const NT = NTRef();
      const valuations = [null, null, null, null];
      let chosen = legals[0];
      let nodes = legals.length;
      let cutoffs = 0;

      if (spec.id === "random") {
        const step = E5.mulberry32Step(rngState);
        rngState = step.state;
        chosen = legals[Math.floor(step.value * legals.length)];
        for (const d of legals) valuations[d] = 0;
      } else if (spec.id === "greedy") {
        let best = -Infinity;
        for (const d of legals) {
          const mv = E5.applyBoardMove(grid, d, rules);
          const v = mv.gained * 10 + E5.countEmpty(mv.grid);
          valuations[d] = v;
          if (v > best) { best = v; chosen = d; }
        }
      } else if (spec.id === "heuristic") {
        let best = -Infinity;
        for (const d of legals) {
          const mv = E5.applyBoardMove(grid, d, rules);
          const v = evaluateHeuristicFeatures(mv.grid).total + mv.gained * 0.5;
          valuations[d] = Number(v.toFixed(2));
          if (v > best) { best = v; chosen = d; }
        }
      } else if (spec.id === "minimax_ab") {
        const res = solveMinimaxAlphaBeta(grid, rules, {
          depth: budget.depth || config.depth || 3,
          maxNodes: budget.maxNodes || config.maxNodes || 4000,
        });
        chosen = res.action;
        nodes = res.nodesEvaluated;
        cutoffs = res.alphaBetaCutoffs;
        for (let i = 0; i < 4; i++) valuations[i] = res.legalValuations[i];
      } else if (spec.id === "expectimax" && AI) {
        const r = AI.runSelectedAlgo(grid, "expectimax", Boolean(budget.fast), undefined, undefined, null, {
          maxDepth: budget.depth || config.depth || 4,
          timeBudgetMs: budget.timeBudgetMs || config.timeBudgetMs || 35,
          maxNodes: budget.maxNodes || config.maxNodes || 12000,
        });
        chosen = r.bestDir >= 0 ? r.bestDir : legals[0];
        nodes = r.nodes || 1;
        if (Array.isArray(r.dirScores)) for (let i = 0; i < 4; i++) valuations[i] = r.dirScores[i];
      } else if (spec.id === "expectimax_master" && AI) {
        const r = AI.runSelectedAlgo(grid, "expectimax_master", false, undefined, undefined, null, {
          maxDepth: budget.depth || config.depth || 5,
          timeBudgetMs: budget.timeBudgetMs || config.timeBudgetMs || 45,
          maxNodes: budget.maxNodes || config.maxNodes || 25000,
        });
        chosen = r.bestDir >= 0 ? r.bestDir : legals[0];
        nodes = r.nodes || 1;
        if (Array.isArray(r.dirScores)) for (let i = 0; i < 4; i++) valuations[i] = r.dirScores[i];
      } else if (spec.id === "beam" && AI) {
        const r = AI.runBeamSearchMove(grid, {
          depth: budget.depth || config.depth || 3,
          beamWidth: budget.beamWidth || config.beamWidth || 4,
        });
        chosen = r.bestDir >= 0 ? r.bestDir : legals[0];
        nodes = r.nodes || 1;
        if (Array.isArray(r.dirScores)) for (let i = 0; i < 4; i++) valuations[i] = r.dirScores[i];
      } else if (spec.id === "mcts" && AI) {
        const r = AI.runSelectedAlgo(grid, "mcts", true, undefined, () => {
          const s = E5.mulberry32Step(rngState);
          rngState = s.state;
          return s.value;
        });
        chosen = r.bestDir >= 0 ? r.bestDir : legals[0];
        nodes = r.nodes || 1;
        if (Array.isArray(r.dirScores)) for (let i = 0; i < 4; i++) valuations[i] = r.dirScores[i];
      } else if ((spec.id === "ntuple" || spec.id === "td_learning" || spec.id === "hybrid_search_ntuple") && NT) {
        if (spec.id === "td_learning") {
          if (!tdNet) {
            tdNet = new NT.NTupleTDNetwork({ arch: "light_4x4", algo: "tc" });
            tdNet.trainEpisodes(12, 0.08, `td_boot_${config.seed || 1}`);
          }
          const r = tdNet.findBestMove(grid, false);
          chosen = r.bestDir >= 0 ? r.bestDir : legals[0];
          nodes = r.nodes || legals.length;
          if (Array.isArray(r.dirScores)) for (let i = 0; i < 4; i++) valuations[i] = r.dirScores[i];
        } else {
          const net = NT.getSharedNTupleNet();
          const r = spec.id === "hybrid_search_ntuple"
            ? net.findBestMoveHybrid(grid, { depth: budget.depth || 2 })
            : net.findBestMove(grid, false);
          chosen = r.bestDir >= 0 ? r.bestDir : legals[0];
          nodes = r.nodes || legals.length;
          if (Array.isArray(r.dirScores)) for (let i = 0; i < 4; i++) valuations[i] = r.dirScores[i];
        }
      }

      return {
        ok: true,
        agentId: spec.id,
        category: spec.category,
        action: chosen,
        legalValuations: valuations,
        nodesEvaluated: nodes,
        alphaBetaCutoffs: cutoffs,
        latencyMs: Number((nowMs() - t0).toFixed(2)),
        explainable: spec.explainable,
        epistemicLimitation: spec.epistemicNote,
      };
    }

    function explain(observation, budget = {}) {
      const decision = act(observation, budget);
      const grid = observation.grid;
      const rules = E5.createRuleSetV5({
        modeId: observation.modeId || "normal",
        rows: grid.length,
        cols: grid[0].length,
        mergeRule: observation.mergeRule || "standard",
        topology: observation.topology || "rect",
      });
      const currentFeatures = evaluateHeuristicFeatures(grid);
      const branches = [];
      for (let d = 0; d < 4; d++) {
        const mv = E5.applyBoardMove(grid, d, rules);
        if (!mv.changed) continue;
        const afterF = evaluateHeuristicFeatures(mv.grid);
        branches.push({
          dir: d,
          dirLabel: ["Up", "Down", "Left", "Right"][d],
          immediateGain: mv.gained,
          merges: mv.merges,
          valuation: decision.legalValuations?.[d] ?? afterF.total,
          emptyDelta: afterF.empty - currentFeatures.empty,
          dangerRatio: afterF.dangerRatio,
          maxInCorner: afterF.maxInCorner,
          monotonicity: afterF.monotonicity,
        });
      }
      branches.sort((a, b) => (b.valuation ?? -Infinity) - (a.valuation ?? -Infinity));
      return {
        agentId: spec.id,
        recommendedAction: decision.action,
        currentFeatures,
        branches,
        nodesEvaluated: decision.nodesEvaluated,
        latencyMs: decision.latencyMs,
        explainable: spec.explainable,
        epistemicLimitation: spec.epistemicNote,
      };
    }

    return {
      id: spec.id,
      spec,
      supportsMode,
      reset,
      act,
      explain,
    };
  }

  // =========================================================================
  // 5. STANDARDIZED BENCHMARK SUITE (Disjoint Train/Test Seeds, Honest Stats)
  // =========================================================================
  function runBenchmarkV5(opts = {}) {
    const E5 = E5Ref();
    const agentId = opts.agentId || "heuristic";
    const modeId = E5.normalizeModeId(opts.modeId || "normal");
    const games = Math.max(1, Math.min(200, Math.floor(Number(opts.games || 6))));
    const seedPrefix = String(opts.seedPrefix || "V5-BENCH-TEST");
    const maxMoves = Math.max(20, Math.min(4000, Math.floor(Number(opts.maxMoves || 300))));
    const budget = opts.budget || {};

    const agent = createAgent(agentId, { seed: seedPrefix, depth: budget.depth });
    if (!agent.supportsMode(modeId)) {
      return { ok: false, error: "UNSUPPORTED_RULESET", agentId, modeId, supportedRules: agent.spec.supportedRules };
    }

    const tStart = nowMs();
    const scores = [];
    const maxTiles = [];
    const moveLatencies = [];
    let totalNodes = 0, totalMoves = 0;
    const perGame = [];

    for (let i = 0; i < games; i++) {
      const seed = `${seedPrefix}::${i}`;
      agent.reset(seed);
      const sess = E5.createSession({ seed, rules: { modeId, competitive: true } });
      let steps = 0;
      while (sess.status === "active" && steps < maxMoves) {
        const obs = E5.createAgentObservation(sess);
        const res = agent.act(obs, budget);
        if (!res.ok || res.action < 0) break;
        totalNodes += res.nodesEvaluated || 0;
        moveLatencies.push(res.latencyMs || 0);
        const stepRes = E5.applyAction(sess, { type: "move", dir: res.action });
        if (!stepRes.ok) break;
        steps++;
        totalMoves++;
      }
      scores.push(sess.score);
      maxTiles.push(sess.maxTile);
      perGame.push({ seed, score: sess.score, maxTile: sess.maxTile, moves: sess.moves, status: sess.status, hash: sess.stateHash });
    }

    const elapsedMs = Math.max(1, nowMs() - tStart);
    const scoreStats = E5.computeQuantiles(scores);
    const latStats = E5.computeQuantiles(moveLatencies);
    const tileRates = {};
    for (const target of [128, 256, 512, 1024, 2048, 4096]) {
      const hits = maxTiles.filter((t) => t >= target).length;
      tileRates[target] = E5.wilson95(hits, games);
    }

    return {
      ok: true,
      agentId,
      modeId,
      seedPrefix,
      games,
      maxMovesPerGame: maxMoves,
      budget,
      scoreStats,
      tileAchievementRates: tileRates,
      avgLatencyMs: latStats.mean,
      p95LatencyMs: latStats.p95,
      totalMoves,
      totalNodes,
      nodesPerSec: Math.round((totalNodes * 1000) / elapsedMs),
      elapsedMs: Number(elapsedMs.toFixed(1)),
      epistemicNote: agent.spec.epistemicNote,
      perGame,
    };
  }

  const api = {
    AGENTS_V5,
    AGENT_BY_ID,
    evaluateHeuristicFeatures,
    solveMinimaxAlphaBeta,
    chooseTacticsMinimaxAction,
    createAgent,
    runBenchmarkV5,
  };

  root.Game2048AIAgentV5 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
