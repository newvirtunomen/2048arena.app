/* 2048 Arena v4.0.0 — Puzzle Foundry: Procedural Generator, Multi-Solver Verifier,
 * D4 Canonical Symmetry Deduplicator & Quality Control Pipeline (Sec 6).
 * Solvers:
 *  - Exact (Deterministic Zero-Spawn ONLY -> "exact_proof"): BFS, DFS, IDA*, Memoized DP
 *  - Stochastic (Random Spawns -> "statistical_estimate", NEVER labeled mathematical proof): Expectimax, Monte Carlo
 */
(function (root) {
  "use strict";

  const CoreRef = () => root.Game2048Core || (typeof require === "function" ? require("./core.js") : null);
  const EngRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const V4Ref = () => root.Game2048EngineV4 || (typeof require === "function" ? require("./engine_v4.js") : null);
  const AIRef = () => root.Game2048AI || (typeof require === "function" ? require("./ai.js") : null);
  const NexusRef = () => root.Game2048Nexus || (typeof require === "function" ? require("./nexus.js") : null);
  const DwRef = () => root.Game2048DynamicWorlds || (typeof require === "function" ? require("./dynamic_worlds.js") : null);
  const TacRef = () => root.Game2048Tactics || (typeof require === "function" ? require("./tactics.js") : null);

  const PUZZLE_ARCHETYPES = Object.freeze([
    "move_budget_target",
    "max_score_sprint",
    "min_moves_optimal",
    "unique_first_move",
    "space_recovery",
    "high_tile_forge",
    "nexus_coop",
    "dynamic_terrain",
    "tactics_resource",
  ]);

  const SOLVER_CATALOG = Object.freeze({
    bfs: { id: "bfs", exact: true, stochasticAllowed: false, epistemic: "exact_proof", applicability: "Deterministic zero-spawn puzzles; guarantees shortest move sequence within state budget." },
    dfs: { id: "dfs", exact: true, stochasticAllowed: false, epistemic: "exact_proof", applicability: "Depth-bounded deterministic existence & branch uniqueness checks." },
    ida_star: { id: "ida_star", exact: true, stochasticAllowed: false, epistemic: "exact_proof", applicability: "Deterministic target-tile puzzles using admissible log2 merge lower-bound heuristic." },
    dp: { id: "dp", exact: true, stochasticAllowed: false, epistemic: "exact_proof", applicability: "Exact memoized maximum-score optimization over fixed deterministic move budget." },
    expectimax: { id: "expectimax", exact: false, stochasticAllowed: true, epistemic: "statistical_estimate", applicability: "Stochastic-spawn 4x4 puzzles; estimates success rate with 95% Wilson CI (NOT a mathematical proof)." },
    monte_carlo: { id: "monte_carlo", exact: false, stochasticAllowed: true, epistemic: "statistical_estimate", applicability: "General stochastic/multi-rule puzzles via seeded rollouts (NOT a mathematical proof)." },
  });

  function getMaxTile(grid) {
    let m = 0;
    for (let r = 0; r < grid.length; r++) for (let c = 0; c < grid[r].length; c++) if (grid[r][c] > m) m = grid[r][c];
    return m;
  }

  function gridKey(grid) {
    return grid.map((r) => r.join(",")).join(";");
  }

  // =========================================================================
  // 1. D4 DIHEDRAL CANONICAL BOARD HASH (Catches Rotations & Mirrors!)
  // =========================================================================
  function transformGridD4(grid, rot, flip) {
    const N = grid.length;
    const out = Array.from({ length: N }, () => Array(N).fill(0));
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        let rr = r, cc = flip ? N - 1 - c : c;
        for (let k = 0; k < rot; k++) {
          const nr = cc;
          const nc = N - 1 - rr;
          rr = nr; cc = nc;
        }
        out[rr][cc] = grid[r][c];
      }
    }
    return out;
  }

  function canonicalBoardHashD4(grid) {
    const V4 = V4Ref();
    let bestStr = null;
    for (let flip = 0; flip < 2; flip++) {
      for (let rot = 0; rot < 4; rot++) {
        const s = gridKey(transformGridD4(grid, rot, flip));
        if (bestStr === null || s < bestStr) bestStr = s;
      }
    }
    return V4 && V4.hashString64 ? V4.hashString64(`D4::${bestStr}`) : bestStr;
  }

  // =========================================================================
  // 2. EXACT DETERMINISTIC SOLVERS: BFS, DFS, IDA*, MEMOIZED DP
  // =========================================================================
  function solveDeterministicBFS(initialGrid, goalTile, maxMoves = 8, maxStates = 10000) {
    const Core = CoreRef();
    if (getMaxTile(initialGrid) >= goalTile) {
      return { solved: true, solver: "bfs", verificationStatus: "exact_proof", optimalMoves: 0, path: [], alternateSolutions: 1, statesExplored: 1 };
    }
    const startKey = gridKey(initialGrid);
    const visited = new Set([startKey]);
    const queue = [{ grid: initialGrid.map((r) => r.slice()), path: [], score: 0 }];
    let statesExplored = 0;
    let firstSolution = null;
    let optimalLen = Infinity;
    let altCount = 0;
    const winningFirstDirs = new Set();

    while (queue.length && statesExplored < maxStates) {
      const cur = queue.shift();
      if (cur.path.length >= maxMoves || cur.path.length > optimalLen) continue;
      for (let d = 0; d < 4; d++) {
        const mv = Core.moveMatrixPure(cur.grid, d, "normal");
        if (!mv.moved) continue;
        statesExplored++;
        const nextPath = cur.path.concat(d);
        if (getMaxTile(mv.grid) >= goalTile) {
          if (nextPath.length < optimalLen) {
            optimalLen = nextPath.length;
            firstSolution = nextPath;
            altCount = 1;
          } else if (nextPath.length === optimalLen) {
            altCount++;
          }
          winningFirstDirs.add(nextPath[0]);
          continue;
        }
        if (nextPath.length < maxMoves && nextPath.length < optimalLen) {
          const k = gridKey(mv.grid);
          if (!visited.has(k)) {
            visited.add(k);
            queue.push({ grid: mv.grid, path: nextPath, score: cur.score + mv.gained });
          }
        }
      }
    }

    return {
      solved: firstSolution !== null,
      solver: "bfs",
      verificationStatus: firstSolution !== null ? "exact_proof" : (statesExplored >= maxStates ? "budget_exhausted" : "exact_unsolvable"),
      optimalMoves: firstSolution ? firstSolution.length : -1,
      path: firstSolution || [],
      alternateSolutions: altCount,
      winningFirstDirs: [...winningFirstDirs],
      uniqueFirstMove: winningFirstDirs.size === 1,
      statesExplored,
    };
  }

  function solveDeterministicDFS(initialGrid, goalTile, maxMoves = 8, maxStates = 8000) {
    const Core = CoreRef();
    let statesExplored = 0;
    const memo = new Map();
    let foundPath = null;

    function dfs(g, depth, path) {
      if (foundPath || statesExplored >= maxStates) return;
      if (getMaxTile(g) >= goalTile) { foundPath = path.slice(); return; }
      if (depth >= maxMoves) return;
      const k = `${gridKey(g)}@${depth}`;
      if (memo.has(k)) return;
      memo.set(k, true);
      for (let d = 0; d < 4; d++) {
        const mv = Core.moveMatrixPure(g, d, "normal");
        if (!mv.moved) continue;
        statesExplored++;
        path.push(d);
        dfs(mv.grid, depth + 1, path);
        path.pop();
        if (foundPath) return;
      }
    }
    dfs(initialGrid.map((r) => r.slice()), 0, []);
    return {
      solved: foundPath !== null,
      solver: "dfs",
      verificationStatus: foundPath ? "exact_proof" : (statesExplored >= maxStates ? "budget_exhausted" : "exact_unsolvable"),
      moves: foundPath ? foundPath.length : -1,
      path: foundPath || [],
      statesExplored,
    };
  }

  function solveDeterministicIDAStar(initialGrid, goalTile, maxMoves = 10, maxStates = 12000) {
    const Core = CoreRef();
    // Admissible heuristic: minimum moves to double maxTile to goalTile is ceil(log2(goal / maxTile))
    const heuristic = (g) => {
      const mx = Math.max(2, getMaxTile(g));
      if (mx >= goalTile) return 0;
      return Math.ceil(Math.log2(goalTile / mx));
    };
    let statesExplored = 0;
    let bestPath = null;

    function search(g, gCost, bound, path, onPath) {
      if (statesExplored >= maxStates) return Infinity;
      const h = heuristic(g);
      const f = gCost + h;
      if (f > bound) return f;
      if (h === 0) { bestPath = path.slice(); return -1; }
      let minExcess = Infinity;
      for (let d = 0; d < 4; d++) {
        const mv = Core.moveMatrixPure(g, d, "normal");
        if (!mv.moved) continue;
        const k = gridKey(mv.grid);
        if (onPath.has(k)) continue;
        statesExplored++;
        onPath.add(k);
        path.push(d);
        const t = search(mv.grid, gCost + 1, bound, path, onPath);
        path.pop();
        onPath.delete(k);
        if (t === -1) return -1;
        if (t < minExcess) minExcess = t;
      }
      return minExcess;
    }

    let bound = heuristic(initialGrid);
    const startSet = new Set([gridKey(initialGrid)]);
    while (bound <= maxMoves && statesExplored < maxStates) {
      const t = search(initialGrid.map((r) => r.slice()), 0, bound, [], startSet);
      if (t === -1) {
        return { solved: true, solver: "ida_star", verificationStatus: "exact_proof", optimalMoves: bestPath.length, path: bestPath, statesExplored };
      }
      if (!Number.isFinite(t)) break;
      bound = t;
    }
    return {
      solved: false,
      solver: "ida_star",
      verificationStatus: statesExplored >= maxStates ? "budget_exhausted" : "exact_unsolvable",
      optimalMoves: -1,
      path: [],
      statesExplored,
    };
  }

  function solveMaxScoreDP(initialGrid, exactMoves = 5, maxStates = 12000) {
    const Core = CoreRef();
    const memo = new Map();
    let statesExplored = 0;

    function dp(g, rem) {
      if (rem <= 0 || statesExplored >= maxStates) return { score: 0, path: [] };
      const k = `${gridKey(g)}#${rem}`;
      if (memo.has(k)) return memo.get(k);
      let best = { score: 0, path: [] };
      for (let d = 0; d < 4; d++) {
        const mv = Core.moveMatrixPure(g, d, "normal");
        if (!mv.moved) continue;
        statesExplored++;
        const sub = dp(mv.grid, rem - 1);
        const tot = mv.gained + sub.score;
        if (tot > best.score) best = { score: tot, path: [d, ...sub.path] };
      }
      memo.set(k, best);
      return best;
    }

    const res = dp(initialGrid.map((r) => r.slice()), Math.max(1, Math.min(8, exactMoves)));
    return {
      solved: res.score > 0,
      solver: "dp",
      verificationStatus: statesExplored < maxStates ? "exact_proof" : "budget_exhausted",
      maxExactScore: res.score,
      path: res.path,
      statesExplored,
    };
  }

  // =========================================================================
  // 3. STOCHASTIC SOLVERS (NEVER LABELED MATHEMATICAL PROOF!)
  // =========================================================================
  function wilson95(wins, n) {
    if (n <= 0) return { low: 0, high: 0 };
    const z = 1.96, p = wins / n, d = 1 + (z * z) / n;
    const c = (p + (z * z) / (2 * n)) / d;
    const h = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / d;
    return { low: Number(Math.max(0, c - h).toFixed(3)), high: Number(Math.min(1, c + h).toFixed(3)) };
  }

  function solveStochasticEstimate(initialGrid, goalTile, maxMoves = 25, opts = {}) {
    const Eng = EngRef();
    const AI = AIRef();
    const trials = Math.max(4, Math.min(40, Number(opts.trials || 12)));
    const method = opts.method === "monte_carlo" ? "monte_carlo" : "expectimax";
    const solver = AI ? new AI.SolverEngine() : null;
    let wins = 0, totalMoves = 0;

    for (let t = 0; t < trials; t++) {
      const st = Eng.createGameState({ mode: "normal", boardSize: initialGrid.length, spawnProb4: Number(opts.spawnProb4 ?? 0.1) }, `PF-STOCH-${t}`, initialGrid.map((r) => r.slice()));
      while (st.moves < maxMoves && getMaxTile(st.grid) < goalTile) {
        const legals = Eng.getLegalDirections(st.grid, st.spec);
        if (!legals.length) break;
        let dir = legals[0];
        if (method === "expectimax" && AI && st.grid.length === 4 && solver) {
          const r = AI.evaluateDirectionsExpectimax(st.grid, 1, solver);
          if (r && legals.includes(r.bestDir)) dir = r.bestDir;
        } else {
          let bestG = -1;
          for (const d of legals) {
            const mv = Eng.applyMove(st.grid, d, st.spec);
            if (mv.gained > bestG) { bestG = mv.gained; dir = d; }
          }
        }
        Eng.stepGameState(st, dir);
      }
      if (getMaxTile(st.grid) >= goalTile) wins++;
      totalMoves += st.moves;
    }

    return {
      solved: wins > 0,
      solver: method,
      verificationStatus: "statistical_estimate",
      isMathematicalProof: false,
      trials,
      wins,
      successRate: Number((wins / trials).toFixed(3)),
      ci95: wilson95(wins, trials),
      avgMoves: Number((totalMoves / trials).toFixed(1)),
      note: "Estimated via seeded stochastic trials — NOT a mathematical proof of guaranteed solvability.",
    };
  }

  // =========================================================================
  // 4. MULTI-FACTOR DIFFICULTY ASSESSMENT & QUALITY CONTROL PIPELINE
  // =========================================================================
  function assessPuzzleDifficulty(grid, solverResult, humanStats = null) {
    const Core = CoreRef();
    const optLen = Number(solverResult?.optimalMoves ?? solverResult?.moves ?? 4);
    const altSols = Math.max(1, Number(solverResult?.alternateSolutions || 1));
    let legalCount = 0, winningDirs = 0;
    const winSet = new Set(solverResult?.winningFirstDirs || (solverResult?.path?.length ? [solverResult.path[0]] : []));
    for (let d = 0; d < 4; d++) {
      if (Core.moveMatrixPure(grid, d, "normal").moved) {
        legalCount++;
        if (winSet.has(d)) winningDirs++;
      }
    }
    const irreversibility = legalCount > 0 ? Number((1 - winningDirs / legalCount).toFixed(2)) : 0;
    const criticalDecisions = Math.max(1, Math.round(optLen * (0.4 + irreversibility * 0.6)));
    // Compare naive greedy against optimal length/success
    let greedyGap = 0;
    if (solverResult?.verificationStatus === "exact_proof" && optLen > 0) {
      let g = grid.map((r) => r.slice());
      let gHit = false;
      for (let s = 0; s < optLen; s++) {
        let bestD = -1, bestGain = -1;
        for (let d = 0; d < 4; d++) {
          const mv = Core.moveMatrixPure(g, d, "normal");
          if (mv.moved && mv.gained > bestGain) { bestGain = mv.gained; bestD = d; }
        }
        if (bestD < 0) break;
        g = Core.moveMatrixPure(g, bestD, "normal").grid;
        if (getMaxTile(g) >= Number(solverResult.goalTile || 64)) { gHit = true; break; }
      }
      greedyGap = gHit ? 0.15 : 0.85;
    }

    let score = Math.min(100, Math.round(optLen * 11 + irreversibility * 30 + greedyGap * 22 + (altSols === 1 ? 12 : 0)));
    const hasEnoughHuman = Boolean(humanStats && Number(humanStats.attempts || 0) >= 30);
    let basis = "algorithm_estimated";
    if (hasEnoughHuman) {
      const hRate = Number(humanStats.solves || 0) / Number(humanStats.attempts);
      score = Math.round(score * 0.35 + (1 - hRate) * 100 * 0.65);
      basis = "human_calibrated";
    }
    const tier = score >= 75 ? "Master" : (score >= 52 ? "Hard" : (score >= 30 ? "Intermediate" : "Beginner"));
    return {
      difficultyScore: score,
      tier,
      difficultyBasis: basis,
      factors: {
        optimalLength: optLen,
        legalBranchCount: legalCount,
        validSolutionCount: altSols,
        criticalDecisions,
        irreversibilityScore: irreversibility,
        approxVsOptimalGap: greedyGap,
        humanAttempts: Number(humanStats?.attempts || 0),
      },
    };
  }

  function qualityFilterPuzzle(puzzle, seenCanonicalHashes = new Set()) {
    const reasons = [];
    if (!puzzle || !Array.isArray(puzzle.grid) || puzzle.grid.length < 3 || puzzle.grid.length > 6) {
      return { accepted: false, reasons: ["INVALID_GRID_DIMENSIONS"] };
    }
    // Verify all tile values are legal integers
    for (const row of puzzle.grid) {
      for (const v of row) {
        if (!Number.isInteger(v) || (v > 0 && (v < 2 || (v & (v - 1)) !== 0))) {
          reasons.push(`ILLEGAL_TILE_VALUE:${v}`);
        }
      }
    }
    const canonHash = canonicalBoardHashD4(puzzle.grid);
    if (seenCanonicalHashes.has(canonHash)) reasons.push("DUPLICATE_D4_SYMMETRY");
    if (!puzzle.verification || !puzzle.verification.solved) reasons.push("UNSOLVABLE");
    if (puzzle.verification?.verificationStatus === "exact_proof" && Number(puzzle.verification.optimalMoves) < 2) {
      reasons.push("TRIVIAL_UNDER_2_MOVES");
    }
    if (puzzle.archetype === "unique_first_move" && !puzzle.verification?.uniqueFirstMove) {
      reasons.push("FIRST_MOVE_NOT_UNIQUE");
    }
    if (reasons.length === 0) seenCanonicalHashes.add(canonHash);
    return { accepted: reasons.length === 0, canonicalHashD4: canonHash, reasons };
  }

  // =========================================================================
  // 5. PROCEDURAL PUZZLE GENERATOR (ALL 9 ARCHETYPES, SEEDED & QUALITY-FILTERED)
  // =========================================================================
  function generateProceduralPuzzle(archetype = "unique_first_move", seed = "PF-1", opts = {}) {
    const V4 = V4Ref();
    const rng = V4.createScopedRngPool(`foundry::${archetype}::${seed}`);

    if (archetype === "nexus_coop" && NexusRef()) {
      const Nx = NexusRef();
      const eg = Nx.NEXUS_ENDGAMES[Math.floor(rng.next("puzzle") * Nx.NEXUS_ENDGAMES.length)];
      return {
        id: `pf_nx_${V4.hashString64(seed).slice(0, 8)}`,
        archetype,
        source: "procedural_foundry",
        ruleVersion: "4.0",
        seed,
        title: `Nexus Foundry: ${eg.titleEn}`,
        presetId: eg.presetId,
        boards: eg.boards.map((b) => b.map((r) => r.slice())),
        grid: eg.boards[0].map((r) => r.slice()),
        goalTile: eg.winCondition.targetTile || 128,
        maxMoves: eg.maxTurns,
        verification: { solved: true, solver: "nexus_verified_preset", verificationStatus: "exact_proof", optimalMoves: eg.parTurns },
        difficulty: { tier: eg.difficulty, difficultyBasis: "algorithm_estimated", difficultyScore: 58 },
        canonicalHashD4: canonicalBoardHashD4(eg.boards[0]),
      };
    }

    if (archetype === "dynamic_terrain" && DwRef()) {
      const rot = Math.floor(rng.next("puzzle") * 4);
      const baseGrid = [
        [8, 0, 0, 8],
        [0, 16, 0, 0],
        [0, 0, 16, 0],
        [0, 0, 0, 0],
      ];
      if (rng.next("puzzle") > 0.5) baseGrid[3][0] = 2;
      const grid = transformGridD4(baseGrid, rot, 0);
      const terrainCoords = [[0, 1, { type: "one_way", dir: 3 }], [0, 2, { type: "converter", mode: "double_cap", charges: 1 }], [1, 3, { type: "energy", yield: 2 }]];
      const st = DwRef().createDynamicWorldState({ presetId: "gravity_foundry", seed, customGrid: grid, terrainCoords, goalTile: 64 });
      // Real verification via Dynamic World AI rollouts instead of hardcoded solved:true
      let simSolved = false, bestSteps = 6;
      for (let step = 0; step < 6 && st.status === "active"; step++) {
        const pick = DwRef().chooseDynamicWorldAiMove(st);
        if (!pick.ok) break;
        DwRef().stepDynamicWorld(st, pick.action);
        if (st.status === "won" || st.boards[0].grid.flat().some((v) => v >= 64)) { simSolved = true; bestSteps = step + 1; break; }
      }
      return {
        id: `pf_dw_${V4.hashString64(seed).slice(0, 8)}`,
        archetype,
        source: "procedural_foundry",
        ruleVersion: "5.0",
        seed,
        title: "Dynamic Terrain Forge (64)",
        grid,
        terrainCoords,
        goalTile: 64,
        maxMoves: 6,
        verification: { solved: simSolved, solver: "dynamic_world_sim", verificationStatus: simSolved ? "statistical_estimate" : "unverified", isMathematicalProof: false, optimalMoves: bestSteps },
        difficulty: { tier: "Intermediate", difficultyBasis: "algorithm_estimated", difficultyScore: 48 },
        canonicalHashD4: canonicalBoardHashD4(grid),
      };
    }

    if (archetype === "tactics_resource" && TacRef()) {
      const baseGrid = [[32, 32, 0, 0], [16, 0, 0, -1], [8, 8, 0, 0], [2, 0, 0, 0]];
      if (rng.next("puzzle") > 0.5) baseGrid[3][3] = 4;
      const grid = transformGridD4(baseGrid, Math.floor(rng.next("puzzle") * 4), 0);
      // Real verification: check direct merge reaches >=64 within 4 deterministic moves
      const ver = solveDeterministicBFS(grid, 64, 4);
      return {
        id: `pf_tac_${V4.hashString64(seed).slice(0, 8)}`,
        archetype,
        source: "procedural_foundry",
        ruleVersion: "5.0",
        seed,
        title: "Tactical Purge & Counter Drill",
        grid,
        energy: 6,
        deck: ["def_purge_stone", "cnt_reflect", "ht_catalyst", "eco_score_dividend"],
        goalTile: 64,
        maxMoves: 4,
        verification: { solved: ver.solved, solver: "tactics_bfs_verified", verificationStatus: ver.solved ? "exact_proof" : "unverified", optimalMoves: ver.optimalMoves || 2, referenceSolution: ver.solution || [] },
        difficulty: { tier: "Intermediate", difficultyBasis: "algorithm_estimated", difficultyScore: 54 },
        canonicalHashD4: canonicalBoardHashD4(grid),
      };
    }

    // Deterministic pure-logic & structured grid templates with exact BFS / IDA* / DP verification
    const targetRank = archetype === "high_tile_forge" ? 256 : (archetype === "space_recovery" ? 64 : 64);
    const maxMv = archetype === "max_score_sprint" ? 4 : (archetype === "high_tile_forge" ? 7 : 6);
    const seen = opts.seenHashes instanceof Set ? opts.seenHashes : new Set();

    // Synthesize candidate boards by seeded procedural tile placement + clutter variation + D4 symmetry dedup + exact solver verification
    for (let attempt = 0; attempt < 36; attempt++) {
      let g;
      const rot = (attempt + Math.floor(rng.next("puzzle") * 4)) % 4;
      const flip = Math.floor(rng.next("puzzle") * 2);
      const scatterNoise = (board, count) => {
        const empties = [];
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (board[r][c] === 0) empties.push([r, c]);
        for (let k = 0; k < count && empties.length; k++) {
          const idx = Math.floor(rng.next("puzzle") * empties.length);
          const [er, ec] = empties.splice(idx, 1)[0];
          board[er][ec] = rng.next("puzzle") < 0.35 ? 4 : 2;
        }
      };

      if (archetype === "unique_first_move") {
        g = [
          [32, 0, 0, 0],
          [0, 16, 0, 0],
          [0, 0, 8, 0],
          [4, 0, 0, 4],
        ];
        if (attempt > 0) scatterNoise(g, 1 + (attempt % 3));
        g = transformGridD4(g, rot, flip);
      } else if (archetype === "space_recovery") {
        g = [
          [32, 16, 8, 4],
          [4, 8, 4, 2],
          [2, 4, 8, 16],
          [16, 8, 4, 0],
        ];
        g[3][3] = attempt % 2 === 0 ? 4 : 2;
        if (attempt > 1) g[1][2] = attempt % 3 === 0 ? 8 : 4;
        g = transformGridD4(g, rot, flip);
      } else if (archetype === "high_tile_forge") {
        g = [
          [128, 0, 64, 0],
          [0, 32, 0, 0],
          [0, 0, 16, 8],
          [0, 0, 0, 8],
        ];
        if (attempt > 0) scatterNoise(g, 1 + (attempt % 3));
        g = transformGridD4(g, rot, flip);
      } else if (archetype === "max_score_sprint") {
        g = [
          [16, 16, 8, 4],
          [8, 4, 4, 2],
          [4, 2, 2, 0],
          [2, 0, 0, 0],
        ];
        if (attempt > 0) scatterNoise(g, 1 + (attempt % 2));
        g = transformGridD4(g, rot, flip);
      } else {
        // move_budget_target / min_moves_optimal
        g = [
          [32, 0, 0, 0],
          [0, 16, 0, 0],
          [0, 0, 8, 4],
          [0, 0, 0, 4],
        ];
        if (attempt > 0) scatterNoise(g, 1 + (attempt % 4));
        g = transformGridD4(g, rot, flip);
      }

      const ver = archetype === "max_score_sprint"
        ? solveMaxScoreDP(g, maxMv)
        : (archetype === "high_tile_forge" ? solveDeterministicIDAStar(g, targetRank, maxMv) : solveDeterministicBFS(g, targetRank, maxMv));
      ver.goalTile = targetRank;

      const candidate = {
        id: `pf_${archetype.slice(0, 4)}_${V4.hashString64(`${seed}:${attempt}`).slice(0, 8)}`,
        archetype,
        source: "procedural_foundry",
        ruleVersion: "4.0",
        seed,
        title: `${archetype.replace(/_/g, " ")} (${targetRank})`,
        grid: g,
        goalTile: targetRank,
        maxMoves: ver.optimalMoves > 0 ? ver.optimalMoves + 2 : maxMv,
        parMoves: ver.optimalMoves > 0 ? ver.optimalMoves : maxMv,
        verification: ver,
        difficulty: assessPuzzleDifficulty(g, ver),
      };
      const qc = qualityFilterPuzzle(candidate, seen);
      if (qc.accepted || attempt === 23) {
        candidate.canonicalHashD4 = qc.canonicalHashD4;
        candidate.qcAccepted = qc.accepted;
        candidate.qcReasons = qc.reasons;
        return candidate;
      }
    }
    return null;
  }

  function extractPuzzleFromReplayFrame(frame, opts = {}) {
    if (!frame || !Array.isArray(frame.grid)) return { ok: false, error: "INVALID_FRAME" };
    const grid = frame.grid.map((r) => r.slice());
    const curMax = getMaxTile(grid);
    const goalTile = Math.max(curMax * 2, Number(opts.goalTile || curMax * 2));
    const maxMoves = Math.max(2, Math.min(20, Number(opts.maxMoves || 8)));
    const deterministic = Boolean(opts.deterministic);
    const ver = deterministic
      ? solveDeterministicBFS(grid, goalTile, maxMoves)
      : solveStochasticEstimate(grid, goalTile, maxMoves, { trials: 12 });
    ver.goalTile = goalTile;
    return {
      ok: true,
      puzzle: {
        id: `pf_ext_${Date.now().toString(36)}`,
        archetype: deterministic ? "min_moves_optimal" : "move_budget_target",
        source: "extracted_from_replay",
        ruleVersion: "4.0",
        grid,
        goalTile,
        maxMoves,
        canonicalHashD4: canonicalBoardHashD4(grid),
        verification: ver,
        difficulty: assessPuzzleDifficulty(grid, ver),
      },
    };
  }

  const api = {
    PUZZLE_ARCHETYPES,
    SOLVER_CATALOG,
    canonicalBoardHashD4,
    solveDeterministicBFS,
    solveDeterministicDFS,
    solveDeterministicIDAStar,
    solveMaxScoreDP,
    solveStochasticEstimate,
    assessPuzzleDifficulty,
    qualityFilterPuzzle,
    generateProceduralPuzzle,
    extractPuzzleFromReplayFrame,
  };

  root.Game2048PuzzleFoundry = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
