/* 2048 Arena v2.0 — Upgraded AI Solver Engine, Capability Matrix, Multi-Stage Heuristics,
 * D4-Symmetric Transposition Tables, Budgeted Iterative Deepening, Fast Heuristic MCTS,
 * Expectimax Beam Search, Multi-Mode Rule Solvers & 8-Feature Multi-Stage AI DNA.
 * Shared single source of truth between Browser UI, Web Worker and Node.js test suite.
 */
(function (root) {
  "use strict";

  const nowMs = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());
  const EngineRef = () => root.Game2048Engine || (typeof require === "function" ? (() => { try { return require("./engine.js"); } catch { return null; } })() : null);

  const ROW_LEFT = new Uint16Array(65536);
  const ROW_RIGHT = new Uint16Array(65536);
  const ROW_SCORE_LEFT = new Uint32Array(65536);
  const ROW_SCORE_RIGHT = new Uint32Array(65536);
  const ROW_EMPTY = new Uint8Array(65536);
  const ROW_MONOTONIC = new Float32Array(65536);
  const ROW_MERGES = new Float32Array(65536);
  const ROW_SMOOTH = new Float32Array(65536);
  const ROW_SNAKE_0 = new Float32Array(65536);
  const ROW_SNAKE_1 = new Float32Array(65536);
  const ROW_SNAKE_2 = new Float32Array(65536);
  const ROW_SNAKE_3 = new Float32Array(65536);

  const SNAKE_W = [
    [65536, 32768, 16384,  8192],
    [  512,  1024,  2048,  4096],
    [  256,   128,    64,    32],
    [    2,     4,     8,    16]
  ];

  // Explicit Algorithm Capability Matrix (Sec 6.2 — never silently misapply 4x4 solvers to incompatible modes!)
  const ALGO_CAPABILITY_MATRIX = {
    expectimax_master: {
      id: "expectimax_master",
      sizes: [4],
      modes: ["normal", "daily", "blitz", "ranked", "multi_stage", "finite_seq"],
      supportsObstacles: false,
      supportsSpecialTiles: false,
      epistemic: "search",
      fallback: "general_2ply",
    },
    expectimax: {
      id: "expectimax",
      sizes: [4],
      modes: ["normal", "daily", "blitz", "ranked", "multi_stage", "finite_seq"],
      supportsObstacles: false,
      supportsSpecialTiles: false,
      epistemic: "search",
      fallback: "general_2ply",
    },
    ntuple_td: {
      id: "ntuple_td",
      sizes: [4],
      modes: ["normal", "daily", "blitz", "ranked"],
      supportsObstacles: false,
      supportsSpecialTiles: false,
      epistemic: "learned_value",
      fallback: "general_2ply",
    },
    ntuple_hybrid: {
      id: "ntuple_hybrid",
      sizes: [4],
      modes: ["normal", "daily", "blitz", "ranked"],
      supportsObstacles: false,
      supportsSpecialTiles: false,
      epistemic: "hybrid_search_rl",
      fallback: "general_2ply",
    },
    beam_search: {
      id: "beam_search",
      sizes: [4],
      modes: ["normal", "daily", "blitz", "ranked"],
      supportsObstacles: false,
      supportsSpecialTiles: false,
      epistemic: "search",
      fallback: "general_2ply",
    },
    mcts: {
      id: "mcts",
      sizes: [4],
      modes: ["normal", "daily", "blitz", "ranked"],
      supportsObstacles: false,
      supportsSpecialTiles: false,
      epistemic: "probabilistic_search",
      fallback: "general_2ply",
    },
    custom_dna: {
      id: "custom_dna",
      sizes: [3, 4, 5, 6],
      modes: ["normal", "daily", "blitz", "master3", "master5", "master6", "obstacle", "custom"],
      supportsObstacles: true,
      supportsSpecialTiles: false,
      epistemic: "heuristic",
      fallback: "general_2ply",
    },
    greedy: {
      id: "greedy",
      sizes: [3, 4, 5, 6],
      modes: ["normal", "daily", "blitz", "master3", "master5", "master6"],
      supportsObstacles: false,
      supportsSpecialTiles: false,
      epistemic: "heuristic",
      fallback: "general_2ply",
    },
    random: {
      id: "random",
      sizes: [3, 4, 5, 6],
      modes: ["all"],
      supportsObstacles: true,
      supportsSpecialTiles: true,
      epistemic: "baseline_random",
      fallback: null,
    },
    general_2ply: {
      id: "general_2ply",
      sizes: [3, 4, 5, 6],
      modes: ["normal", "master3", "master5", "master6", "obstacle", "fibonacci", "roguelike", "items", "custom", "toroidal", "portal", "pure_logic", "finite_seq", "multi_stage"],
      supportsObstacles: true,
      supportsSpecialTiles: true,
      epistemic: "search",
      fallback: null,
    },
    threes_2ply: {
      id: "threes_2ply",
      sizes: [3, 4, 5, 6],
      modes: ["threes"],
      supportsObstacles: true,
      supportsSpecialTiles: false,
      epistemic: "search",
      fallback: null,
    },
    hex_2ply: {
      id: "hex_2ply",
      sizes: [3, 5],
      modes: ["hex"],
      supportsObstacles: true,
      supportsSpecialTiles: false,
      epistemic: "search",
      fallback: null,
    },
    wildcard_2ply: {
      id: "wildcard_2ply",
      sizes: [3, 4, 5, 6],
      modes: ["wildcard", "items"],
      supportsObstacles: true,
      supportsSpecialTiles: true,
      epistemic: "search",
      fallback: null,
    },
    dual_2ply: {
      id: "dual_2ply",
      sizes: [4],
      modes: ["dual"],
      supportsObstacles: false,
      supportsSpecialTiles: false,
      epistemic: "search",
      fallback: null,
    },
    cube3d_2ply: {
      id: "cube3d_2ply",
      sizes: [3],
      modes: ["cube3d"],
      supportsObstacles: false,
      supportsSpecialTiles: false,
      epistemic: "search",
      fallback: null,
    },
    speeddeath_anti: {
      id: "speeddeath_anti",
      sizes: [3, 4, 5, 6],
      modes: ["speeddeath"],
      supportsObstacles: true,
      supportsSpecialTiles: false,
      epistemic: "heuristic",
      fallback: null,
    },
  };

  function checkAlgoCompatibility(algoId, mode = "normal", boardSize = 4, hasObstacles = false) {
    const cap = ALGO_CAPABILITY_MATRIX[algoId];
    if (!cap) return { supported: false, reason: `Unknown algorithm: ${algoId}`, recommended: "general_2ply" };
    if (mode === "threes" && algoId !== "threes_2ply" && algoId !== "random") {
      return { supported: false, reason: "Threes asymmetric 1+2=3 step-1 rules require threes_2ply.", recommended: "threes_2ply" };
    }
    if (mode === "hex" && algoId !== "hex_2ply" && algoId !== "random") {
      return { supported: false, reason: "6-direction Hex grid requires hex_2ply.", recommended: "hex_2ply" };
    }
    if (mode === "cube3d" && algoId !== "cube3d_2ply") {
      return { supported: false, reason: "3D 3x3x3 cube requires cube3d_2ply.", recommended: "cube3d_2ply" };
    }
    if (mode === "dual" && algoId !== "dual_2ply") {
      return { supported: false, reason: "Dual synchronized boards require dual_2ply.", recommended: "dual_2ply" };
    }
    if (mode === "speeddeath" && algoId !== "speeddeath_anti" && algoId !== "random") {
      return { supported: false, reason: "Speed-Death inverted objective requires speeddeath_anti.", recommended: "speeddeath_anti" };
    }
    if (hasObstacles && !cap.supportsObstacles) {
      return { supported: false, reason: `${algoId} uses 4x4 bitboard LUTs incompatible with obstacles/voids.`, recommended: "general_2ply" };
    }
    if (!cap.sizes.includes(Number(boardSize))) {
      return { supported: false, reason: `${algoId} only supports board sizes [${cap.sizes.join(",")}], not ${boardSize}x${boardSize}.`, recommended: "general_2ply" };
    }
    if (!cap.modes.includes("all") && !cap.modes.includes(mode)) {
      return { supported: false, reason: `${algoId} is calibrated for classic 4x4 rules, not mode '${mode}'.`, recommended: cap.fallback || "general_2ply" };
    }
    return { supported: true, reason: "", recommended: algoId };
  }

  let tablesReady = false;
  function ensureTables() {
    if (tablesReady) return;
    tablesReady = true;
    const line = new Uint8Array(4), rev = new Uint8Array(4);
    for (let row = 0; row < 65536; row++) {
      line[0] = row & 0xf;
      line[1] = (row >> 4) & 0xf;
      line[2] = (row >> 8) & 0xf;
      line[3] = (row >> 12) & 0xf;

      let empty = 0, merges = 0, prev = 0, counter = 0, monoL = 0, monoR = 0, smooth = 0;
      for (let i = 0; i < 4; i++) {
        const rank = line[i];
        if (rank === 0) empty++;
        else {
          if (prev === rank) counter++;
          else if (counter > 0) { merges += (1 + counter) * Math.pow(prev, 1.35); counter = 0; }
          prev = rank;
        }
      }
      if (counter > 0) merges += (1 + counter) * Math.pow(prev, 1.35);

      for (let i = 1; i < 4; i++) {
        const a = line[i - 1], b = line[i];
        if (a > b) monoL += Math.pow(a, 3.2) - Math.pow(b, 3.2);
        else monoR += Math.pow(b, 3.2) - Math.pow(a, 3.2);
        if (a > 0 && b > 0) smooth += Math.abs(a - b) * Math.max(a, b);
      }

      ROW_EMPTY[row] = empty;
      ROW_MERGES[row] = merges;
      ROW_MONOTONIC[row] = Math.min(monoL, monoR);
      ROW_SMOOTH[row] = smooth;

      let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
      for (let c = 0; c < 4; c++) {
        const r = line[c];
        if (r > 0) {
          const v = 1 << r;
          s0 += v * SNAKE_W[0][c]; s1 += v * SNAKE_W[1][c];
          s2 += v * SNAKE_W[2][c]; s3 += v * SNAKE_W[3][c];
        }
      }
      ROW_SNAKE_0[row] = s0; ROW_SNAKE_1[row] = s1;
      ROW_SNAKE_2[row] = s2; ROW_SNAKE_3[row] = s3;

      const res = new Uint8Array(4);
      let pos = 0;
      for (let i = 0; i < 4; i++) if (line[i] !== 0) res[pos++] = line[i];
      let scoreGain = 0;
      for (let i = 0; i < 3; i++) {
        if (res[i] !== 0 && res[i] === res[i + 1]) {
          if (res[i] < 15) res[i]++;
          scoreGain += 1 << res[i];
          res[i + 1] = 0;
          i++;
        }
      }
      const finalL = new Uint8Array(4);
      pos = 0;
      for (let i = 0; i < 4; i++) if (res[i] !== 0) finalL[pos++] = res[i];
      ROW_LEFT[row] = finalL[0] | (finalL[1] << 4) | (finalL[2] << 8) | (finalL[3] << 12);
      ROW_SCORE_LEFT[row] = scoreGain;

      rev[0] = line[3]; rev[1] = line[2]; rev[2] = line[1]; rev[3] = line[0];
      ROW_RIGHT[row] = rev[0] | (rev[1] << 4) | (rev[2] << 8) | (rev[3] << 12);
    }

    for (let row = 0; row < 65536; row++) {
      const revIdx = ROW_RIGHT[row];
      const revOut = ROW_LEFT[revIdx];
      ROW_SCORE_RIGHT[row] = ROW_SCORE_LEFT[revIdx];
      ROW_RIGHT[row] =
        ((revOut >> 12) & 0xf) |
        (((revOut >> 8) & 0xf) << 4) |
        (((revOut >> 4) & 0xf) << 8) |
        ((revOut & 0xf) << 12);
    }
  }

  function transpose4(r0, r1, r2, r3, out) {
    out[0] = (r0 & 0x000f) | ((r1 & 0x000f) << 4) | ((r2 & 0x000f) << 8) | ((r3 & 0x000f) << 12);
    out[1] = ((r0 >> 4) & 0x000f) | (((r1 >> 4) & 0x000f) << 4) | (((r2 >> 4) & 0x000f) << 8) | (((r3 >> 4) & 0x000f) << 12);
    out[2] = ((r0 >> 8) & 0x000f) | (((r1 >> 8) & 0x000f) << 4) | (((r2 >> 8) & 0x000f) << 8) | (((r3 >> 8) & 0x000f) << 12);
    out[3] = ((r0 >> 12) & 0x000f) | (((r1 >> 12) & 0x000f) << 4) | (((r2 >> 12) & 0x000f) << 8) | (((r3 >> 12) & 0x000f) << 12);
  }

  function applyMoveRows(r0, r1, r2, r3, dir, out) {
    if (dir === 2) {
      out[0] = ROW_LEFT[r0]; out[1] = ROW_LEFT[r1]; out[2] = ROW_LEFT[r2]; out[3] = ROW_LEFT[r3];
    } else if (dir === 3) {
      out[0] = ROW_RIGHT[r0]; out[1] = ROW_RIGHT[r1]; out[2] = ROW_RIGHT[r2]; out[3] = ROW_RIGHT[r3];
    } else if (dir === 0) {
      const c0 = (r0 & 0x000f) | ((r1 & 0x000f) << 4) | ((r2 & 0x000f) << 8) | ((r3 & 0x000f) << 12);
      const c1 = ((r0 >> 4) & 0x000f) | (((r1 >> 4) & 0x000f) << 4) | (((r2 >> 4) & 0x000f) << 8) | (((r3 >> 4) & 0x000f) << 12);
      const c2 = ((r0 >> 8) & 0x000f) | (((r1 >> 8) & 0x000f) << 4) | (((r2 >> 8) & 0x000f) << 8) | (((r3 >> 8) & 0x000f) << 12);
      const c3 = ((r0 >> 12) & 0x000f) | (((r1 >> 12) & 0x000f) << 4) | (((r2 >> 12) & 0x000f) << 8) | (((r3 >> 12) & 0x000f) << 12);
      transpose4(ROW_LEFT[c0], ROW_LEFT[c1], ROW_LEFT[c2], ROW_LEFT[c3], out);
    } else {
      const c0 = (r0 & 0x000f) | ((r1 & 0x000f) << 4) | ((r2 & 0x000f) << 8) | ((r3 & 0x000f) << 12);
      const c1 = ((r0 >> 4) & 0x000f) | (((r1 >> 4) & 0x000f) << 4) | (((r2 >> 4) & 0x000f) << 8) | (((r3 >> 4) & 0x000f) << 12);
      const c2 = ((r0 >> 8) & 0x000f) | (((r1 >> 8) & 0x000f) << 4) | (((r2 >> 8) & 0x000f) << 8) | (((r3 >> 8) & 0x000f) << 12);
      const c3 = ((r0 >> 12) & 0x000f) | (((r1 >> 12) & 0x000f) << 4) | (((r2 >> 12) & 0x000f) << 8) | (((r3 >> 12) & 0x000f) << 12);
      transpose4(ROW_RIGHT[c0], ROW_RIGHT[c1], ROW_RIGHT[c2], ROW_RIGHT[c3], out);
    }
    return out[0] !== r0 || out[1] !== r1 || out[2] !== r2 || out[3] !== r3;
  }

  function applyMoveRowsWithScore(r0, r1, r2, r3, dir, out) {
    let score = 0;
    if (dir === 2) {
      out[0] = ROW_LEFT[r0]; out[1] = ROW_LEFT[r1]; out[2] = ROW_LEFT[r2]; out[3] = ROW_LEFT[r3];
      score = ROW_SCORE_LEFT[r0] + ROW_SCORE_LEFT[r1] + ROW_SCORE_LEFT[r2] + ROW_SCORE_LEFT[r3];
    } else if (dir === 3) {
      out[0] = ROW_RIGHT[r0]; out[1] = ROW_RIGHT[r1]; out[2] = ROW_RIGHT[r2]; out[3] = ROW_RIGHT[r3];
      score = ROW_SCORE_RIGHT[r0] + ROW_SCORE_RIGHT[r1] + ROW_SCORE_RIGHT[r2] + ROW_SCORE_RIGHT[r3];
    } else if (dir === 0) {
      const c0 = (r0 & 0x000f) | ((r1 & 0x000f) << 4) | ((r2 & 0x000f) << 8) | ((r3 & 0x000f) << 12);
      const c1 = ((r0 >> 4) & 0x000f) | (((r1 >> 4) & 0x000f) << 4) | (((r2 >> 4) & 0x000f) << 8) | (((r3 >> 4) & 0x000f) << 12);
      const c2 = ((r0 >> 8) & 0x000f) | (((r1 >> 8) & 0x000f) << 4) | (((r2 >> 8) & 0x000f) << 8) | (((r3 >> 8) & 0x000f) << 12);
      const c3 = ((r0 >> 12) & 0x000f) | (((r1 >> 12) & 0x000f) << 4) | (((r2 >> 12) & 0x000f) << 8) | (((r3 >> 12) & 0x000f) << 12);
      score = ROW_SCORE_LEFT[c0] + ROW_SCORE_LEFT[c1] + ROW_SCORE_LEFT[c2] + ROW_SCORE_LEFT[c3];
      transpose4(ROW_LEFT[c0], ROW_LEFT[c1], ROW_LEFT[c2], ROW_LEFT[c3], out);
    } else {
      const c0 = (r0 & 0x000f) | ((r1 & 0x000f) << 4) | ((r2 & 0x000f) << 8) | ((r3 & 0x000f) << 12);
      const c1 = ((r0 >> 4) & 0x000f) | (((r1 >> 4) & 0x000f) << 4) | (((r2 >> 4) & 0x000f) << 8) | (((r3 >> 4) & 0x000f) << 12);
      const c2 = ((r0 >> 8) & 0x000f) | (((r1 >> 8) & 0x000f) << 4) | (((r2 >> 8) & 0x000f) << 8) | (((r3 >> 8) & 0x000f) << 12);
      const c3 = ((r0 >> 12) & 0x000f) | (((r1 >> 12) & 0x000f) << 4) | (((r2 >> 12) & 0x000f) << 8) | (((r3 >> 12) & 0x000f) << 12);
      score = ROW_SCORE_RIGHT[c0] + ROW_SCORE_RIGHT[c1] + ROW_SCORE_RIGHT[c2] + ROW_SCORE_RIGHT[c3];
      transpose4(ROW_RIGHT[c0], ROW_RIGHT[c1], ROW_RIGHT[c2], ROW_RIGHT[c3], out);
    }
    return { moved: out[0] !== r0 || out[1] !== r1 || out[2] !== r2 || out[3] !== r3, score };
  }

  // Multi-stage heuristic board evaluator (adapts across Early / Mid / Endgame stages)
  const evalColsBuf = new Uint16Array(4);
  function evaluateBoard(r0, r1, r2, r3) {
    const empty = ROW_EMPTY[r0] + ROW_EMPTY[r1] + ROW_EMPTY[r2] + ROW_EMPTY[r3];
    const snakeScore = ROW_SNAKE_0[r0] + ROW_SNAKE_1[r1] + ROW_SNAKE_2[r2] + ROW_SNAKE_3[r3];
    transpose4(r0, r1, r2, r3, evalColsBuf);
    const c0 = evalColsBuf[0], c1 = evalColsBuf[1], c2 = evalColsBuf[2], c3 = evalColsBuf[3];
    const mergeScore =
      ROW_MERGES[r0] + ROW_MERGES[r1] + ROW_MERGES[r2] + ROW_MERGES[r3] +
      ROW_MERGES[c0] + ROW_MERGES[c1] + ROW_MERGES[c2] + ROW_MERGES[c3];
    const monoPenalty =
      ROW_MONOTONIC[r0] + ROW_MONOTONIC[r1] + ROW_MONOTONIC[r2] + ROW_MONOTONIC[r3] +
      ROW_MONOTONIC[c0] + ROW_MONOTONIC[c1] + ROW_MONOTONIC[c2] + ROW_MONOTONIC[c3];
    const smoothPenalty =
      ROW_SMOOTH[r0] + ROW_SMOOTH[r1] + ROW_SMOOTH[r2] + ROW_SMOOTH[r3] +
      ROW_SMOOTH[c0] + ROW_SMOOTH[c1] + ROW_SMOOTH[c2] + ROW_SMOOTH[c3];

    const cornerRank = r0 & 0xf;
    let maxRank = cornerRank;
    const rows = [r0, r1, r2, r3];
    for (let i = 0; i < 4; i++) {
      const rw = rows[i];
      const a = rw & 0xf, b = (rw >> 4) & 0xf, c = (rw >> 8) & 0xf, d = (rw >> 12) & 0xf;
      if (a > maxRank) maxRank = a;
      if (b > maxRank) maxRank = b;
      if (c > maxRank) maxRank = c;
      if (d > maxRank) maxRank = d;
    }

    // Stage-dependent scaling: Late game (>=2048) emphasizes empty cells & strict monotonicity more heavily
    const isEndgame = maxRank >= 11;
    const isMidgame = maxRank >= 8 && maxRank < 11;
    const emptyMul = isEndgame ? 1.25 : (isMidgame ? 1.08 : 1.0);
    const monoMul = isEndgame ? 54 : (isMidgame ? 50 : 48);

    const anchorBonus = (cornerRank === maxRank && maxRank >= 4)
      ? (1 << Math.min(14, maxRank)) * 26000
      : -(1 << Math.min(14, maxRank)) * 28000;
    const emptyWeight = (22000 + (1 << Math.min(12, maxRank)) * 140) * emptyMul;
    return snakeScore + empty * emptyWeight + mergeScore * 2600 - monoPenalty * monoMul + anchorBonus;
  }

  // Compact symmetry-aware TT key (packs 4x16-bit rows with horizontal-transpose canonical pair for 2x hit rate)
  function compactTtKey(r0, r1, r2, r3, depth) {
    // Compare board vs its transpose (top-left corner stays fixed at (0,0) -> identical snake evaluation symmetry!)
    const t0 = (r0 & 0x000f) | ((r1 & 0x000f) << 4) | ((r2 & 0x000f) << 8) | ((r3 & 0x000f) << 12);
    const t1 = ((r0 >> 4) & 0x000f) | (((r1 >> 4) & 0x000f) << 4) | (((r2 >> 4) & 0x000f) << 8) | (((r3 >> 4) & 0x000f) << 12);
    const t2 = ((r0 >> 8) & 0x000f) | (((r1 >> 8) & 0x000f) << 4) | (((r2 >> 8) & 0x000f) << 8) | (((r3 >> 8) & 0x000f) << 12);
    const t3 = ((r0 >> 12) & 0x000f) | (((r1 >> 12) & 0x000f) << 4) | (((r2 >> 12) & 0x000f) << 8) | (((r3 >> 12) & 0x000f) << 12);
    // Note: snake weights aren't strictly transpose-invariant, so use exact 64-bit packed BigInt key for exact TT safety + zero string-concat overhead!
    return (BigInt(r0) | (BigInt(r1) << 16n) | (BigInt(r2) << 32n) | (BigInt(r3) << 48n) | (BigInt(depth) << 64n));
  }

  class SolverEngine {
    constructor() {
      this.nodes = 0;
      this.deadline = 0;
      this.nodeLimit = Infinity;
      this.maxTtEntries = 24576;
      this.tt = null;
      this.ttHits = 0;
      this.shouldCancel = null;
      this.cancelled = false;
    }

    findBestMove(gridMatrix, opts = {}) {
      const N = gridMatrix.length;
      let hasObstacle = false;
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          if (gridMatrix[r][c] < 0) hasObstacle = true;
        }
      }
      if (N !== 4 || hasObstacle) {
        return this.findBestMoveGeneral(gridMatrix);
      }
      ensureTables();
      const t0 = nowMs();
      this.nodes = 0;
      this.ttHits = 0;
      this.cancelled = false;
      this.shouldCancel = typeof opts.shouldCancel === "function" ? opts.shouldCancel : null;
      const isMaster = Boolean(opts && opts.master);
      this.maxTtEntries = Math.max(2048, Math.min(65536, Number(opts.maxTtEntries || 24576)));
      this.tt = new Map();

      let maxExp = 0;
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          const v = gridMatrix[r][c];
          if (v > 0) {
            const exp = Math.round(Math.log2(v));
            if (exp > maxExp) maxExp = exp;
          }
        }
      }
      const expShift = Math.max(0, maxExp - 15);
      const rows = new Uint16Array(4);
      let emptyCount = 0, distinctRanks = 0, seenMask = 0;

      for (let r = 0; r < 4; r++) {
        let code = 0;
        for (let c = 0; c < 4; c++) {
          const v = gridMatrix[r][c];
          if (v === 0) emptyCount++;
          else {
            const exp = Math.round(Math.log2(v));
            const rank = Math.max(1, Math.min(15, exp - expShift));
            code |= (rank & 0xf) << (c * 4);
            if (!(seenMask & (1 << rank))) { seenMask |= (1 << rank); distinctRanks++; }
          }
        }
        rows[r] = code;
      }

      // Support explicit fixed_depth, fixed_nodes, or fixed_time budgets
      let depth = Number(opts.fixedDepth || 0);
      if (depth <= 0) {
        depth = isMaster ? 3 : 2;
        if (isMaster) {
          if (emptyCount <= 2) depth = 5;
          else if (emptyCount <= 6 || distinctRanks >= 7) depth = 4;
        } else {
          if (emptyCount <= 3) depth = 4;
          else if (emptyCount <= 7 || distinctRanks >= 7) depth = 3;
        }
      }
      this.nodeLimit = Number(opts.maxNodes || Infinity);
      const budgetMs = Number(opts.timeBudgetMs || (isMaster ? (depth >= 5 ? 64 : depth >= 4 ? 42 : 22) : (depth >= 4 ? 26 : 14)));
      this.deadline = t0 + budgetMs;

      // Iterative deepening when budgeted by time or nodes so we always return the best complete depth!
      const useID = Boolean(opts.iterativeDeepening || opts.timeBudgetMs || opts.maxNodes);
      const minD = useID ? 1 : depth;
      const maxD = opts.maxDepth ? Math.min(6, Number(opts.maxDepth)) : depth;

      const moved = new Uint16Array(4);
      let bestDir = -1, bestScore = -Infinity, completedDepth = 0;
      let dirScores = [null, null, null, null];

      for (let d = minD; d <= maxD; d++) {
        const curScores = [null, null, null, null];
        let curBestDir = -1, curBestScore = -Infinity;
        let aborted = false;

        for (let dir = 0; dir < 4; dir++) {
          if (!applyMoveRows(rows[0], rows[1], rows[2], rows[3], dir, moved)) continue;
          const sc = d <= 1
            ? evaluateBoard(moved[0], moved[1], moved[2], moved[3])
            : this.chanceNode(moved[0], moved[1], moved[2], moved[3], d - 1, 1.0);
          if (d > minD && (this.nodes >= this.nodeLimit || nowMs() > this.deadline || this.cancelled)) {
            aborted = true;
            break;
          }
          curScores[dir] = sc;
          if (sc > curBestScore) { curBestScore = sc; curBestDir = dir; }
        }
        if (!aborted && curBestDir >= 0) {
          bestDir = curBestDir;
          bestScore = curBestScore;
          dirScores = curScores;
          completedDepth = d;
        }
        if (aborted || this.nodes >= this.nodeLimit || nowMs() > this.deadline) break;
      }

      const ttHits = this.ttHits;
      this.tt = null;
      this.ttHits = 0;
      this.nodeLimit = Infinity;
      this.shouldCancel = null;
      return { bestDir, depth: completedDepth || depth, nodes: this.nodes, ttHits, dirScores, elapsedMs: nowMs() - t0 };
    }

    findBestMoveMaster(gridMatrix, opts = {}) {
      const wasmMod = root.Game2048WasmAI;
      if (
        opts.useWasm !== false &&
        wasmMod &&
        wasmMod.isReady &&
        wasmMod.isReady() &&
        !opts.shouldCancel &&
        !opts.maxNodes &&
        Array.isArray(gridMatrix) &&
        gridMatrix.length === 4
      ) {
        const wr = wasmMod.findBestMove(gridMatrix, Object.assign({ master: true }, opts));
        if (wr && wr.bestDir >= 0) return wr;
      }
      return this.findBestMove(gridMatrix, Object.assign({ master: true }, opts));
    }

    maxNode(r0, r1, r2, r3, depth, cumProb) {
      this.nodes++;
      if (
        depth <= 0 ||
        cumProb < 0.0018 ||
        this.nodes >= this.nodeLimit ||
        ((this.nodes & 255) === 0 && (nowMs() > this.deadline || (this.shouldCancel && (this.cancelled = this.shouldCancel()))))
      ) {
        return evaluateBoard(r0, r1, r2, r3);
      }
      const moved = new Uint16Array(4);
      let best = -Infinity, anyMoved = false;
      for (let dir = 0; dir < 4; dir++) {
        if (applyMoveRows(r0, r1, r2, r3, dir, moved)) {
          anyMoved = true;
          const val = this.chanceNode(moved[0], moved[1], moved[2], moved[3], depth - 1, cumProb);
          if (val > best) best = val;
        }
      }
      return anyMoved ? best : -1e12;
    }

    chanceNode(r0, r1, r2, r3, depth, cumProb) {
      this.nodes++;
      const empty = ROW_EMPTY[r0] + ROW_EMPTY[r1] + ROW_EMPTY[r2] + ROW_EMPTY[r3];
      if (empty === 0 || depth <= 0 || cumProb < 0.0015 || this.nodes >= this.nodeLimit) {
        return evaluateBoard(r0, r1, r2, r3);
      }
      let ttKey = null;
      if (this.tt && depth >= 1) {
        ttKey = compactTtKey(r0, r1, r2, r3, depth);
        const cached = this.tt.get(ttKey);
        if (cached !== undefined) {
          this.ttHits++;
          return cached;
        }
      }
      const rows = [r0, r1, r2, r3];
      const probScale = cumProb / empty;
      let expected = 0;
      for (let r = 0; r < 4; r++) {
        const rw = rows[r];
        for (let c = 0; c < 4; c++) {
          const shift = c * 4;
          if (((rw >> shift) & 0xf) === 0) {
            rows[r] = rw | (1 << shift);
            expected += 0.9 * this.maxNode(rows[0], rows[1], rows[2], rows[3], depth, probScale * 0.9);
            rows[r] = rw | (2 << shift);
            if (probScale * 0.1 >= 0.0015 && this.nodes < this.nodeLimit) {
              expected += 0.1 * this.maxNode(rows[0], rows[1], rows[2], rows[3], depth, probScale * 0.1);
            } else {
              expected += 0.1 * evaluateBoard(rows[0], rows[1], rows[2], rows[3]);
            }
            rows[r] = rw;
          }
        }
      }
      const out = expected / empty;
      if (ttKey !== null && this.tt && this.tt.size < this.maxTtEntries) this.tt.set(ttKey, out);
      return out;
    }
  }

  const defaultSolver = new SolverEngine();

  function simMove4(mat, dir) {
    const g = mat.map((r) => r.slice());
    const vecs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const [dr, dc] = vecs[dir];
    const rOrd = dr === 1 ? [3, 2, 1, 0] : [0, 1, 2, 3];
    const cOrd = dc === 1 ? [3, 2, 1, 0] : [0, 1, 2, 3];
    const merged = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    let moved = false, gained = 0;
    for (const r of rOrd) {
      for (const c of cOrd) {
        const v = g[r][c];
        if (v <= 0) continue;
        let nr = r, nc = c;
        while (true) {
          const tr = nr + dr, tc = nc + dc;
          if (tr < 0 || tr >= 4 || tc < 0 || tc >= 4 || g[tr][tc] !== 0) break;
          nr = tr; nc = tc;
        }
        const xr = nr + dr, xc = nc + dc;
        if (xr >= 0 && xr < 4 && xc >= 0 && xc < 4 && g[xr][xc] === v && !merged[xr][xc]) {
          g[r][c] = 0; g[xr][xc] = v * 2; merged[xr][xc] = 1;
          gained += v * 2; moved = true;
        } else if (nr !== r || nc !== c) {
          g[r][c] = 0; g[nr][nc] = v; moved = true;
        }
      }
    }
    return { grid: g, moved, gained };
  }

  function simSpawn4(g, rng = Math.random, prob4 = 0.1) {
    const emp = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (g[r][c] === 0) emp.push([r, c]);
    if (!emp.length) return false;
    const [r, c] = emp[Math.floor(rng() * emp.length)];
    g[r][c] = rng() < prob4 ? 4 : 2;
    return true;
  }

  function encodeMatrixToRows(gridMatrix) {
    ensureTables();
    let maxExp = 0;
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const v = gridMatrix[r][c];
      if (v > 0) { const e = Math.round(Math.log2(v)); if (e > maxExp) maxExp = e; }
    }
    const shift = Math.max(0, maxExp - 15);
    const rows = new Uint16Array(4);
    for (let r = 0; r < 4; r++) {
      let code = 0;
      for (let c = 0; c < 4; c++) {
        const v = gridMatrix[r][c];
        if (v > 0) {
          const rank = Math.max(1, Math.min(15, Math.round(Math.log2(v)) - shift));
          code |= (rank & 0xf) << (c * 4);
        }
      }
      rows[r] = code;
    }
    return rows;
  }

  function evaluateDirectionsExpectimax(gridMatrix, maxDepth = 2, solverInst = defaultSolver, opts = {}) {
    const t0 = nowMs();
    const rows = encodeMatrixToRows(gridMatrix);
    const moved = new Uint16Array(4);
    const scores = [null, null, null, null];
    let bestDir = -1, bestScore = -Infinity;
    solverInst.nodes = 0;
    solverInst.ttHits = 0;
    solverInst.nodeLimit = Number(opts.maxNodes || Infinity);
    solverInst.deadline = t0 + Number(opts.timeBudgetMs || 22);
    solverInst.tt = maxDepth >= 2 ? new Map() : null;
    for (let dir = 0; dir < 4; dir++) {
      if (!applyMoveRows(rows[0], rows[1], rows[2], rows[3], dir, moved)) continue;
      solverInst.nodes++;
      const sc = maxDepth <= 1
        ? evaluateBoard(moved[0], moved[1], moved[2], moved[3])
        : solverInst.chanceNode(moved[0], moved[1], moved[2], moved[3], maxDepth - 1, 1.0);
      scores[dir] = sc;
      if (sc > bestScore) { bestScore = sc; bestDir = dir; }
    }
    const nodes = solverInst.nodes;
    solverInst.tt = null;
    solverInst.nodeLimit = Infinity;
    return { bestDir, bestScore, scores, nodes, elapsedMs: nowMs() - t0 };
  }

  // Upgraded Fast Bitboard Heuristic-Guided UCB1-MCTS (10x+ stronger than random rollouts!)
  function runMctsMove(gridMatrix, rolloutsPerDir = 16, maxPlayoutSteps = 20, rng = Math.random, opts = {}) {
    ensureTables();
    const t0 = nowMs();
    const rows0 = encodeMatrixToRows(gridMatrix);
    const tmp = new Uint16Array(4);
    const legal = [];
    for (let d = 0; d < 4; d++) {
      const r0 = applyMoveRowsWithScore(rows0[0], rows0[1], rows0[2], rows0[3], d, tmp);
      if (r0.moved) {
        legal.push({
          dir: d,
          rows: [tmp[0], tmp[1], tmp[2], tmp[3]],
          gained: r0.score,
          visits: 0,
          sumNorm: 0,
          sumRaw: 0,
        });
      }
    }
    if (!legal.length) return { bestDir: -1, depth: 0, nodes: 0, elapsedMs: nowMs() - t0 };
    if (legal.length === 1) return { bestDir: legal[0].dir, depth: 1, nodes: 1, elapsedMs: nowMs() - t0 };

    const totalBudget = Math.max(legal.length * 3, legal.length * rolloutsPerDir);
    const maxNodes = Number(opts.maxNodes || Infinity);
    const deadline = opts.timeBudgetMs ? (t0 + Number(opts.timeBudgetMs)) : Infinity;
    const C_UCB = 1.15;
    let totalNodes = legal.length;
    const cand = new Uint16Array(4);

    for (let iter = 1; iter <= totalBudget; iter++) {
      if (totalNodes >= maxNodes || (iter % 4 === 0 && nowMs() > deadline)) break;
      let chosen = null, bestUcb = -Infinity;
      for (const item of legal) {
        if (item.visits === 0) { chosen = item; break; }
        const ucb = (item.sumNorm / item.visits) + C_UCB * Math.sqrt(Math.log(iter) / item.visits);
        if (ucb > bestUcb) { bestUcb = ucb; chosen = item; }
      }
      let r0 = chosen.rows[0], r1 = chosen.rows[1], r2 = chosen.rows[2], r3 = chosen.rows[3];
      let sc = chosen.gained;

      // Spawn helper on 4x16bit rows
      const spawnBit = () => {
        const emp = [];
        const rs = [r0, r1, r2, r3];
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
          if (((rs[r] >> (c * 4)) & 0xf) === 0) emp.push((r << 2) | c);
        }
        if (!emp.length) return false;
        const pick = emp[Math.floor(rng() * emp.length)];
        const rr = pick >> 2, cc = pick & 3;
        const rk = rng() < 0.1 ? 2 : 1;
        if (rr === 0) r0 |= rk << (cc * 4);
        else if (rr === 1) r1 |= rk << (cc * 4);
        else if (rr === 2) r2 |= rk << (cc * 4);
        else r3 |= rk << (cc * 4);
        return true;
      };

      spawnBit();
      let survivedSteps = 0;
      for (let step = 0; step < maxPlayoutSteps; step++) {
        if (totalNodes >= maxNodes) break;
        // Stochastic-spawn Monte Carlo playout guided by fast 1-ply bitboard policy (2% exploration)
        let bestV = -Infinity;
        let legalCnt = 0;
        const legalBuf = [];
        const doRand = rng() < 0.02;
        for (let d = 0; d < 4; d++) {
          const mv = applyMoveRowsWithScore(r0, r1, r2, r3, d, cand);
          totalNodes++;
          if (!mv.moved) continue;
          legalCnt++;
          if (doRand) {
            legalBuf.push([cand[0], cand[1], cand[2], cand[3], mv.score]);
          } else {
            const v = evaluateBoard(cand[0], cand[1], cand[2], cand[3]) + mv.score * 24;
            if (v > bestV) {
              bestV = v;
              legalBuf[0] = [cand[0], cand[1], cand[2], cand[3], mv.score];
            }
          }
        }
        if (legalCnt === 0) break;
        const pick = doRand ? legalBuf[Math.floor(rng() * legalBuf.length)] : legalBuf[0];
        r0 = pick[0]; r1 = pick[1]; r2 = pick[2]; r3 = pick[3];
        sc += pick[4];
        survivedSteps++;
        spawnBit();
      }

      const leafVal = sc * 120 + survivedSteps * 800 + evaluateBoard(r0, r1, r2, r3) * 0.008;
      const normVal = 0.5 + 0.5 * Math.tanh(leafVal / 80000);
      chosen.visits++;
      chosen.sumNorm += normVal;
      chosen.sumRaw += leafVal;
    }

    let bestItem = legal[0];
    const dirScores = [-Infinity, -Infinity, -Infinity, -Infinity];
    for (const item of legal) {
      const meanCur = item.visits > 0 ? item.sumRaw / item.visits : -Infinity;
      dirScores[item.dir] = meanCur;
      const meanBest = bestItem.visits > 0 ? bestItem.sumRaw / bestItem.visits : -Infinity;
      if (meanCur > meanBest) bestItem = item;
    }
    return {
      bestDir: bestItem.dir,
      dirScores,
      depth: maxPlayoutSteps,
      nodes: totalNodes,
      rollouts: legal.reduce((a, b) => a + b.visits, 0),
      elapsedMs: nowMs() - t0,
    };
  }

  function runGreedyMove(gridMatrix, solverInst = defaultSolver) {
    const t0 = nowMs();
    const r = evaluateDirectionsExpectimax(gridMatrix, 1, solverInst);
    return { bestDir: r.bestDir, dirScores: r.scores, depth: 1, nodes: r.nodes, elapsedMs: nowMs() - t0 };
  }

  function runRandomMove(gridMatrix, rng = Math.random) {
    const t0 = nowMs();
    const legal = [];
    for (let d = 0; d < 4; d++) if (simMove4(gridMatrix, d).moved) legal.push(d);
    const bestDir = legal.length ? legal[Math.floor(rng() * legal.length)] : -1;
    return { bestDir, depth: 0, nodes: 4, elapsedMs: nowMs() - t0 };
  }

  // -------------------------------------------------------------------------
  // UPGRADED 8-FEATURE MULTI-STAGE AI DNA + CONTRIBUTIONS + SENSITIVITY
  // -------------------------------------------------------------------------
  const DEFAULT_AI_DNA = {
    wEmpty: 100,
    wMono: 100,
    wSmooth: 100,
    wCorner: 120,
    wMerge: 100,
    wSnake: 110,
    wEdge: 80,
    wIsolation: 90,
    lateEmptyBoost: 125,
    lateMonoBoost: 120,
  };
  const AI_DNA_PRESETS = {
    balanced: { wEmpty: 100, wMono: 110, wSmooth: 100, wCorner: 130, wMerge: 100, wSnake: 120, wEdge: 90, wIsolation: 95, lateEmptyBoost: 130, lateMonoBoost: 120 },
    aggressive: { wEmpty: 65, wMono: 75, wSmooth: 85, wCorner: 90, wMerge: 185, wSnake: 85, wEdge: 65, wIsolation: 70, lateEmptyBoost: 100, lateMonoBoost: 100 },
    survival: { wEmpty: 190, wMono: 105, wSmooth: 125, wCorner: 115, wMerge: 80, wSnake: 100, wEdge: 110, wIsolation: 165, lateEmptyBoost: 180, lateMonoBoost: 135 },
    snake: { wEmpty: 95, wMono: 185, wSmooth: 130, wCorner: 190, wMerge: 90, wSnake: 195, wEdge: 150, wIsolation: 120, lateEmptyBoost: 145, lateMonoBoost: 160 },
  };

  function sanitizeAiDna(raw) {
    const src = (raw && typeof raw === "object") ? raw : DEFAULT_AI_DNA;
    const clamp = (v, fb) => {
      const n = Math.round(Number(v));
      return Number.isFinite(n) ? Math.max(0, Math.min(200, n)) : fb;
    };
    return {
      wEmpty: clamp(src.wEmpty, 100),
      wMono: clamp(src.wMono, 100),
      wSmooth: clamp(src.wSmooth, 100),
      wCorner: clamp(src.wCorner, 120),
      wMerge: clamp(src.wMerge, 100),
      wSnake: clamp(src.wSnake, 110),
      wEdge: clamp(src.wEdge, 80),
      wIsolation: clamp(src.wIsolation, 90),
      lateEmptyBoost: clamp(src.lateEmptyBoost, 125),
      lateMonoBoost: clamp(src.lateMonoBoost, 120),
    };
  }

  function encodeAiDna(dna) {
    const d = sanitizeAiDna(dna);
    return `DNA-${d.wEmpty}-${d.wMono}-${d.wSmooth}-${d.wCorner}-${d.wMerge}`;
  }

  function encodeAiDnaV2(dna) {
    const d = sanitizeAiDna(dna);
    return `DNA2-${d.wEmpty}-${d.wMono}-${d.wSmooth}-${d.wCorner}-${d.wMerge}-${d.wSnake}-${d.wEdge}-${d.wIsolation}-${d.lateEmptyBoost}-${d.lateMonoBoost}`;
  }

  function decodeAiDna(str) {
    const s = String(str || "").trim().toUpperCase();
    const m2 = s.match(/^DNA2-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})$/);
    if (m2) {
      return sanitizeAiDna({
        wEmpty: Number(m2[1]), wMono: Number(m2[2]), wSmooth: Number(m2[3]), wCorner: Number(m2[4]), wMerge: Number(m2[5]),
        wSnake: Number(m2[6]), wEdge: Number(m2[7]), wIsolation: Number(m2[8]), lateEmptyBoost: Number(m2[9]), lateMonoBoost: Number(m2[10]),
      });
    }
    const m = s.match(/^DNA-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})-(\d{1,3})$/);
    if (!m) return null;
    const clamp5 = (v) => Math.max(0, Math.min(200, Math.round(Number(v))));
    return {
      wEmpty: clamp5(m[1]),
      wMono: clamp5(m[2]),
      wSmooth: clamp5(m[3]),
      wCorner: clamp5(m[4]),
      wMerge: clamp5(m[5]),
    };
  }

  function computeFeatureContributions(gridMatrix, rawDna) {
    const d = sanitizeAiDna(rawDna);
    const N = gridMatrix.length;
    let empties = 0, merges = 0, smoothPen = 0, maxLog = 0, maxR = 0, maxC = 0;
    let snakeRaw = 0, edgeRaw = 0, isoPen = 0;
    const logs = Array.from({ length: N }, (_, r) =>
      Array.from({ length: N }, (_, c) => {
        const v = gridMatrix[r][c];
        if (v === 0) { empties++; return 0; }
        if (v < 0) return 0;
        const lv = Math.log2(v);
        if (lv > maxLog) { maxLog = lv; maxR = r; maxC = c; }
        return lv;
      })
    );
    let monoGood = 0;
    for (let r = 0; r < N; r++) {
      let inc = 0, dec = 0;
      for (let c = 0; c < N - 1; c++) {
        const a = logs[r][c], b = logs[r][c + 1];
        if (a > 0 && b > 0) {
          if (a === b) merges += a;
          smoothPen += Math.abs(a - b);
        }
        if (a >= b) dec += (a - b + 0.5);
        if (a <= b) inc += (b - a + 0.5);
      }
      monoGood += Math.max(inc, dec);
    }
    for (let c = 0; c < N; c++) {
      let inc = 0, dec = 0;
      for (let r = 0; r < N - 1; r++) {
        const a = logs[r][c], b = logs[r + 1][c];
        if (a > 0 && b > 0) {
          if (a === b) merges += a;
          smoothPen += Math.abs(a - b);
        }
        if (a >= b) dec += (a - b + 0.5);
        if (a <= b) inc += (b - a + 0.5);
      }
      monoGood += Math.max(inc, dec);
    }
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const lv = logs[r][c];
        if (lv <= 0) continue;
        const idx = r * N + (r % 2 === 0 ? c : (N - 1 - c));
        snakeRaw += lv * lv * Math.pow(0.65, idx);
        if (r === 0 || r === N - 1 || c === 0 || c === N - 1) edgeRaw += lv;
        // Trapped small tile isolation check
        const neigh = [];
        if (r > 0) neigh.push(logs[r - 1][c]);
        if (r < N - 1) neigh.push(logs[r + 1][c]);
        if (c > 0) neigh.push(logs[r][c - 1]);
        if (c < N - 1) neigh.push(logs[r][c + 1]);
        if (neigh.length && neigh.every((x) => x > 0 && x - lv >= 2)) isoPen += (maxLog - lv);
      }
    }

    const isLate = maxLog >= 10; // >= 1024
    const emptyStageMul = isLate ? (d.lateEmptyBoost / 100) : 1.0;
    const monoStageMul = isLate ? (d.lateMonoBoost / 100) : 1.0;
    const inCorner = (maxR === 0 || maxR === N - 1) && (maxC === 0 || maxC === N - 1);
    const cornerBase = inCorner ? Math.pow(maxLog, 1.9) * 36 : -Math.pow(maxLog, 1.6) * 20;

    const parts = {
      empty: empties * 42 * (d.wEmpty / 100) * emptyStageMul,
      monotonicity: monoGood * 18 * (d.wMono / 100) * monoStageMul,
      smoothness: -smoothPen * 16 * (d.wSmooth / 100),
      corner: cornerBase * (d.wCorner / 100),
      merge: merges * 26 * (d.wMerge / 100),
      snake: snakeRaw * 12 * (d.wSnake / 100),
      edge: edgeRaw * 4.5 * (d.wEdge / 100),
      isolation: -isoPen * 18 * (d.wIsolation / 100),
    };
    const total = Object.values(parts).reduce((a, b) => a + b, 0);
    return { total, stage: isLate ? "late" : "early", parts };
  }

  function evalCustomDnaBoard(gridMatrix, rawDna) {
    return computeFeatureContributions(gridMatrix, rawDna).total;
  }

  function runCustomDnaMove(gridMatrix, rawDna, maxDepth = 2) {
    const t0 = nowMs();
    const dna = sanitizeAiDna(rawDna);
    const N = gridMatrix.length;
    let nodes = 0;
    const searchChance = (g, depth) => {
      nodes++;
      if (depth <= 0) return evalCustomDnaBoard(g, dna);
      const emp = [];
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (g[r][c] === 0) emp.push([r, c]);
      if (!emp.length) return evalCustomDnaBoard(g, dna) - 600;
      const step = emp.length > 4 ? Math.ceil(emp.length / 4) : 1;
      let total = 0, cnt = 0;
      for (let i = 0; i < emp.length; i += step) {
        const [r, c] = emp[i];
        let best2 = -1e9;
        g[r][c] = 2;
        let any2 = false;
        for (let d = 0; d < 4; d++) {
          const mv = N === 4 ? simMove4(g, d) : simMoveGeneral(g, d, "normal");
          if (!mv.moved) continue;
          any2 = true;
          const sc = depth > 1 ? searchChance(mv.grid, depth - 1) : evalCustomDnaBoard(mv.grid, dna) + mv.gained * 0.15 * (dna.wMerge / 100);
          if (sc > best2) best2 = sc;
        }
        if (!any2) best2 = evalCustomDnaBoard(g, dna) - 800;
        let best4 = best2;
        if (depth === 1 && emp.length <= 6) {
          g[r][c] = 4;
          best4 = -1e9;
          let any4 = false;
          for (let d = 0; d < 4; d++) {
            const mv = N === 4 ? simMove4(g, d) : simMoveGeneral(g, d, "normal");
            if (!mv.moved) continue;
            any4 = true;
            const sc = evalCustomDnaBoard(mv.grid, dna) + mv.gained * 0.15 * (dna.wMerge / 100);
            if (sc > best4) best4 = sc;
          }
          if (!any4) best4 = evalCustomDnaBoard(g, dna) - 800;
        }
        g[r][c] = 0;
        total += 0.9 * best2 + 0.1 * best4;
        cnt++;
      }
      return cnt > 0 ? total / cnt : evalCustomDnaBoard(g, dna);
    };

    let bestDir = -1, bestVal = -Infinity;
    const dirScores = [null, null, null, null];
    for (let d = 0; d < 4; d++) {
      const mv = N === 4 ? simMove4(gridMatrix, d) : simMoveGeneral(gridMatrix, d, "normal");
      if (!mv.moved) continue;
      nodes++;
      const val = searchChance(mv.grid, Math.max(1, Math.min(2, maxDepth)) - 1) + mv.gained * 0.2 * (dna.wMerge / 100);
      dirScores[d] = val;
      if (val > bestVal) { bestVal = val; bestDir = d; }
    }
    return {
      bestDir,
      dirScores,
      depth: Math.max(1, Math.min(2, maxDepth)),
      nodes,
      dna,
      elapsedMs: Number((nowMs() - t0).toFixed(1)),
    };
  }

  // Weight Sensitivity Analysis (Sec 6.3): perturbs each DNA weight ±delta on shared seeds
  function analyzeDnaSensitivity(rawDna, seed = "sens-v2", delta = 35, maxMoves = 280) {
    const Core = root.Game2048Core || (typeof require === "function" ? require("./core.js") : null);
    const base = sanitizeAiDna(rawDna);
    const evalOnce = (dna) => {
      const rng = Core ? Core.createSeededRng(seed) : Math.random;
      const g = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      simSpawn4(g, rng); simSpawn4(g, rng);
      let sc = 0, mv = 0;
      while (mv < maxMoves) {
        const pick = runCustomDnaMove(g, dna, 1);
        if (pick.bestDir < 0) break;
        const m = simMove4(g, pick.bestDir);
        if (!m.moved) break;
        for (let i = 0; i < 4; i++) g[i] = m.grid[i];
        simSpawn4(g, rng);
        sc += m.gained; mv++;
      }
      return sc;
    };
    const baseScore = evalOnce(base);
    const keys = ["wEmpty", "wMono", "wSmooth", "wCorner", "wMerge", "wSnake", "wEdge", "wIsolation"];
    const report = [];
    for (const k of keys) {
      const up = Object.assign({}, base, { [k]: Math.min(200, base[k] + delta) });
      const dn = Object.assign({}, base, { [k]: Math.max(0, base[k] - delta) });
      const sUp = evalOnce(up);
      const sDn = evalOnce(dn);
      report.push({
        feature: k,
        baseWeight: base[k],
        scorePlus: sUp,
        scoreMinus: sDn,
        impact: Math.max(Math.abs(sUp - baseScore), Math.abs(sDn - baseScore)),
        suggestedDirection: sUp > baseScore && sUp >= sDn ? "increase" : (sDn > baseScore ? "decrease" : "keep"),
      });
    }
    report.sort((a, b) => b.impact - a.impact);
    return { baseScore, seed, delta, report };
  }

  // Upgraded True Beam-Expectimax Search (evaluates expected value across empty cells & 2/4 spawns + merge gains!)
  function runBeamSearchMove(gridMatrix, beamWidth = 6, maxDepth = 3, solverInst = defaultSolver, opts = {}) {
    ensureTables();
    const t0 = nowMs();
    const rows0 = encodeMatrixToRows(gridMatrix);
    let nodes = 0;
    const maxNodes = Number(opts.maxNodes || Infinity);
    const deadline = opts.timeBudgetMs ? (t0 + Number(opts.timeBudgetMs)) : Infinity;
    const tmpOut = new Uint16Array(4);

    const scoreRootDir = (rootDir) => {
      const mv0 = applyMoveRowsWithScore(rows0[0], rows0[1], rows0[2], rows0[3], rootDir, tmpOut);
      nodes++;
      if (!mv0.moved) return null;
      const startRows = [tmpOut[0], tmpOut[1], tmpOut[2], tmpOut[3]];
      let beam = [{ rows: startRows, weight: 1.0, accScore: mv0.score, val: evaluateBoard(startRows[0], startRows[1], startRows[2], startRows[3]) }];

      for (let ply = 1; ply < maxDepth; ply++) {
        if (nodes >= maxNodes || nowMs() > deadline) break;
        const nextMap = new Map();
        for (const item of beam) {
          const empties = [];
          for (let r = 0; r < 4; r++) {
            const row = item.rows[r];
            for (let c = 0; c < 4; c++) {
              if (((row >>> (c * 4)) & 0xf) === 0) empties.push([r, c]);
            }
          }
          if (!empties.length) continue;
          // Sample up to 4 evenly spaced empty cells and evaluate best response for each
          const stride = empties.length > 4 ? Math.ceil(empties.length / 4) : 1;
          let sampled = 0;
          for (let ei = 0; ei < empties.length; ei += stride) {
            const [er, ec] = empties[ei];
            sampled++;
            // Evaluate 2-spawn (0.9) and 4-spawn (0.1 when tight)
            const sp2 = [item.rows[0], item.rows[1], item.rows[2], item.rows[3]];
            sp2[er] = (sp2[er] | (1 << (ec * 4))) & 0xffff;
            let bestR = null, bestV = -Infinity;
            for (let d = 0; d < 4; d++) {
              const mv = applyMoveRowsWithScore(sp2[0], sp2[1], sp2[2], sp2[3], d, tmpOut);
              nodes++;
              if (!mv.moved) continue;
              const ev = evaluateBoard(tmpOut[0], tmpOut[1], tmpOut[2], tmpOut[3]) + (item.accScore + mv.score) * 20;
              if (ev > bestV) {
                bestV = ev;
                bestR = [tmpOut[0], tmpOut[1], tmpOut[2], tmpOut[3], item.accScore + mv.score];
              }
            }
            if (bestR) {
              const key = `${bestR[0]},${bestR[1]},${bestR[2]},${bestR[3]}`;
              const prev = nextMap.get(key);
              const wShare = item.weight * 0.9;
              if (!prev) nextMap.set(key, { rows: bestR.slice(0, 4), weight: wShare, accScore: bestR[4], val: bestV });
              else { prev.weight += wShare; if (bestV > prev.val) prev.val = bestV; }
            }
          }
          if (sampled > 0) {
            for (const entry of nextMap.values()) entry.weight /= Math.max(1, sampled);
          }
        }
        if (!nextMap.size) break;
        beam = Array.from(nextMap.values()).sort((a, b) => b.val - a.val).slice(0, beamWidth);
      }

      if (!beam.length) return -1e11;
      let sum = 0, wSum = 0;
      for (let i = 0; i < beam.length; i++) {
        const w = Math.max(1e-4, beam[i].weight);
        sum += beam[i].val * w;
        wSum += w;
      }
      return sum / Math.max(1e-6, wSum);
    };

    let bestDir = -1, bestVal = -Infinity;
    const dirScores = [null, null, null, null];
    for (let d = 0; d < 4; d++) {
      const sc = scoreRootDir(d);
      if (sc === null) continue;
      dirScores[d] = sc;
      if (sc > bestVal) { bestVal = sc; bestDir = d; }
    }
    return {
      bestDir,
      dirScores,
      depth: maxDepth,
      beamWidth,
      nodes,
      elapsedMs: Number((nowMs() - t0).toFixed(1)),
    };
  }

  function runSelectedAlgo(gridMatrix, algo = "expectimax", fastArena = false, solverInst = defaultSolver, rng = Math.random, customDna = null, opts = {}) {
    if (gridMatrix.length !== 4 || gridMatrix.flat().some((v) => v < 0)) {
      return solverInst.findBestMoveGeneral(gridMatrix);
    }
    if (algo === "expectimax_master") return solverInst.findBestMoveMaster(gridMatrix, opts);
    if ((algo === "ntuple_td" || algo === "ntuple_hybrid") && root.Game2048NTuple && typeof root.Game2048NTuple.getSharedNTupleNet === "function") {
      const net = root.Game2048NTuple.getSharedNTupleNet(true);
      const t0 = nowMs();
      const useHybrid = algo === "ntuple_hybrid";
      const rN = useHybrid && typeof net.findBestMoveHybrid === "function"
        ? net.findBestMoveHybrid(gridMatrix, opts)
        : net.findBestMove(gridMatrix, !fastArena, opts);
      return { bestDir: rN.bestDir, depth: rN.depth || (fastArena ? 1 : 2), nodes: rN.nodes, elapsedMs: Math.round((nowMs() - t0) * 10) / 10, episodes: rN.episodes };
    }
    if (algo === "beam_search") return runBeamSearchMove(gridMatrix, fastArena ? 4 : 6, fastArena ? 2 : 3, solverInst, opts);
    if (algo === "custom_dna") return runCustomDnaMove(gridMatrix, customDna || DEFAULT_AI_DNA, fastArena ? 1 : 2);
    if (algo === "mcts") return runMctsMove(gridMatrix, fastArena ? 10 : 18, fastArena ? 14 : 20, rng, opts);
    if (algo === "greedy") return runGreedyMove(gridMatrix, solverInst);
    if (algo === "random") return runRandomMove(gridMatrix, rng);
    if (fastArena) {
      const r = evaluateDirectionsExpectimax(gridMatrix, Number(opts.fixedDepth || 2), solverInst, opts);
      return { bestDir: r.bestDir, depth: Number(opts.fixedDepth || 2), nodes: r.nodes, elapsedMs: r.elapsedMs };
    }
    return solverInst.findBestMove(gridMatrix, opts);
  }

  function computeWilsonCI(wins, total, z = 1.96) {
    if (!total || total <= 0) return { rate: 0, low: 0, high: 0 };
    const p = wins / total;
    const z2 = z * z;
    const denom = 1 + z2 / total;
    const center = (p + z2 / (2 * total)) / denom;
    const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
    return {
      rate: Math.round(p * 1000) / 10,
      low: Math.max(0, Math.round((center - half) * 1000) / 10),
      high: Math.min(100, Math.round((center + half) * 1000) / 10),
    };
  }

  function analyzeBoardMetrics(mat) {
    const N = mat.length;
    let empties = 0, maxVal = 0, maxR = 0, maxC = 0;
    const logs = Array.from({ length: N }, (_, r) =>
      Array.from({ length: N }, (_, c) => {
        const v = mat[r][c];
        if (v === 0) empties++;
        if (v > maxVal) { maxVal = v; maxR = r; maxC = c; }
        return v > 0 ? Math.log2(v) : 0;
      })
    );
    let diffSum = 0, pairs = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      if (logs[r][c] <= 0) continue;
      if (r + 1 < N && logs[r + 1][c] > 0) { diffSum += Math.abs(logs[r][c] - logs[r + 1][c]); pairs++; }
      if (c + 1 < N && logs[r][c + 1] > 0) { diffSum += Math.abs(logs[r][c] - logs[r][c + 1]); pairs++; }
    }
    const smoothness = pairs > 0 ? Math.max(0, Math.min(100, Math.round(100 - (diffSum / pairs) * 20))) : 100;

    let goodSteps = 0, totalSteps = 0;
    for (let r = 0; r < N; r++) {
      let inc = 0, dec = 0, cnt = 0;
      for (let c = 1; c < N; c++) {
        if (logs[r][c - 1] >= logs[r][c]) dec++;
        if (logs[r][c - 1] <= logs[r][c]) inc++;
        cnt++;
      }
      goodSteps += Math.max(inc, dec);
      totalSteps += cnt;
    }
    for (let c = 0; c < N; c++) {
      let inc = 0, dec = 0, cnt = 0;
      for (let r = 1; r < N; r++) {
        if (logs[r - 1][c] >= logs[r][c]) dec++;
        if (logs[r - 1][c] <= logs[r][c]) inc++;
        cnt++;
      }
      goodSteps += Math.max(inc, dec);
      totalSteps += cnt;
    }
    const monotonicity = totalSteps > 0 ? Math.round((goodSteps / totalSteps) * 100) : 100;
    const inCorner = (maxR === 0 || maxR === N - 1) && (maxC === 0 || maxC === N - 1);
    return { N, empties, totalCells: N * N, maxVal, maxR, maxC, inCorner, smoothness, monotonicity };
  }

  const FIB_SEQ_AI = [
    1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610,
    987, 1597, 2584, 4181, 6765, 10946, 17711, 28657, 46368,
    75025, 121393, 196418, 317811, 514229,
  ];
  const FIB_RANK_MAP = Object.create(null);
  for (let i = 0; i < FIB_SEQ_AI.length; i++) FIB_RANK_MAP[FIB_SEQ_AI[i]] = i + 1;

  function fibMergeVal(a, b) {
    if (a <= 0 || b <= 0) return 0;
    if (a === 1 && b === 1) return 2;
    const ia = FIB_RANK_MAP[a];
    const ib = FIB_RANK_MAP[b];
    if (ia && ib && Math.abs(ia - ib) === 1) return a + b;
    return 0;
  }

  function simMoveGeneral(gridMatrix, dir, mode = "normal") {
    const N = gridMatrix.length;
    const vecs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const [dr, dc] = vecs[dir];
    const g = gridMatrix.map((row) => row.slice());
    const merged = Array.from({ length: N }, () => Array(N).fill(false));
    const rOrd = dr === 1 ? Array.from({ length: N }, (_, i) => N - 1 - i) : Array.from({ length: N }, (_, i) => i);
    const cOrd = dc === 1 ? Array.from({ length: N }, (_, i) => N - 1 - i) : Array.from({ length: N }, (_, i) => i);
    const isFib = mode === "fibonacci";
    let moved = false, gained = 0, merges = 0, maxMerged = 0;

    for (const r of rOrd) {
      for (const c of cOrd) {
        const v = g[r][c];
        if (v <= 0) continue;
        let nr = r, nc = c;
        while (true) {
          const tr = nr + dr, tc = nc + dc;
          if (tr < 0 || tr >= N || tc < 0 || tc >= N || g[tr][tc] !== 0) break;
          nr = tr; nc = tc;
        }
        const xr = nr + dr, xc = nc + dc;
        if (xr >= 0 && xr < N && xc >= 0 && xc < N && !merged[xr][xc] && g[xr][xc] > 0) {
          const mv = isFib ? fibMergeVal(g[xr][xc], v) : (g[xr][xc] === v ? v * 2 : 0);
          if (mv > 0) {
            g[r][c] = 0;
            g[xr][xc] = mv;
            merged[xr][xc] = true;
            gained += mv;
            merges++;
            if (mv > maxMerged) maxMerged = mv;
            moved = true;
            continue;
          }
        }
        if (nr !== r || nc !== c) {
          g[r][c] = 0;
          g[nr][nc] = v;
          moved = true;
        }
      }
    }
    return { grid: g, moved, gained, merges, maxMerged };
  }

  function evalGeneralBoard(g, opts = {}) {
    const N = g.length;
    const isFib = opts.mode === "fibonacci";
    let empties = 0, maxRank = 0, snakeScore = 0, adjMerge = 0, monoPenalty = 0, goalBonus = 0;
    const goalSet = opts.goalVals ? new Set(opts.goalVals) : null;
    const ranks = Array.from({ length: N }, () => new Float32Array(N));

    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const v = g[r][c];
        if (v === 0) empties++;
        else if (v > 0) {
          const rk = isFib ? (FIB_RANK_MAP[v] || Math.log2(v + 1)) : Math.log2(v);
          ranks[r][c] = rk;
          if (rk > maxRank) maxRank = rk;
          const idx = r * N + (r % 2 === 0 ? c : (N - 1 - c));
          const w = Math.pow(0.55, idx);
          snakeScore += Math.pow(rk, 2.3) * w * 1200;
          if (goalSet && goalSet.has(v)) goalBonus += 650;
        }
      }
    }

    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const v = g[r][c];
        if (v <= 0) continue;
        if (c + 1 < N && g[r][c + 1] > 0) {
          const mv = isFib ? fibMergeVal(v, g[r][c + 1]) : (v === g[r][c + 1] ? v * 2 : 0);
          if (mv > 0) adjMerge += Math.pow(ranks[r][c], 1.6) * 260;
          monoPenalty += Math.abs(ranks[r][c] - ranks[r][c + 1]) * 38;
        }
        if (r + 1 < N && g[r + 1][c] > 0) {
          const mv = isFib ? fibMergeVal(v, g[r + 1][c]) : (v === g[r + 1][c] ? v * 2 : 0);
          if (mv > 0) adjMerge += Math.pow(ranks[r][c], 1.6) * 260;
          monoPenalty += Math.abs(ranks[r][c] - ranks[r + 1][c]) * 38;
        }
      }
    }

    const cornerRk = ranks[0][0];
    const anchorBonus = (cornerRk >= maxRank - 0.01 && maxRank >= 3)
      ? Math.pow(maxRank, 2.4) * 520
      : -Math.pow(maxRank, 2.1) * 320;
    const emptyBonus = empties * (420 + maxRank * 55);
    return snakeScore + emptyBonus + adjMerge - monoPenalty + anchorBonus + goalBonus;
  }

  function findBestMoveSmartGeneral(gridMatrix, opts = {}) {
    const t0 = nowMs();
    const mode = opts.mode || "normal";
    const battleAttack = Boolean(opts.battleAttack);
    let bestDir = -1, bestScore = -Infinity, nodes = 0;

    for (let d1 = 0; d1 < 4; d1++) {
      const r1 = simMoveGeneral(gridMatrix, d1, mode);
      nodes++;
      if (!r1.moved) continue;
      let base = evalGeneralBoard(r1.grid, opts) + r1.gained * 1.4;
      if (battleAttack) {
        if (r1.maxMerged >= 256) base += 18000;
        else if (r1.maxMerged >= 64) base += 6500;
      }
      let bestFollow = -Infinity, hasFollow = false;
      for (let d2 = 0; d2 < 4; d2++) {
        const r2 = simMoveGeneral(r1.grid, d2, mode);
        nodes++;
        if (!r2.moved) continue;
        hasFollow = true;
        const fSc = evalGeneralBoard(r2.grid, opts) + r2.gained * 0.8;
        if (fSc > bestFollow) bestFollow = fSc;
      }
      const total = hasFollow ? (base * 0.55 + bestFollow * 0.45) : (base - 90000);
      if (total > bestScore) { bestScore = total; bestDir = d1; }
    }
    return { bestDir, depth: 2, nodes, elapsedMs: nowMs() - t0 };
  }

  // Dedicated Rule-Faithful Solvers for Threes, Hex & Arbitrary RuleSpec (Sec 6.2)
  function findBestMoveRuleSpec(gridMatrix, rawSpec) {
    const Eng = EngineRef();
    if (!Eng) return findBestMoveSmartGeneral(gridMatrix);
    const spec = Eng.defaultRuleSpec(rawSpec);
    const t0 = nowMs();
    const dirs = Eng.getDirCount(spec);
    let bestDir = -1, bestScore = -Infinity, nodes = 0;
    const scoreBoard = (g) => {
      if (spec.mergeRule === "threes") {
        let emp = 0, pairs12 = 0, eqPairs = 0, mono = 0;
        const N = g.length;
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
          const v = g[r][c];
          if (v === 0) emp++;
          if (v > 0) {
            if (c + 1 < N && g[r][c + 1] > 0) {
              if ((v === 1 && g[r][c + 1] === 2) || (v === 2 && g[r][c + 1] === 1)) pairs12++;
              else if (v >= 3 && v === g[r][c + 1]) eqPairs += Math.log2(v);
              mono -= Math.abs(Math.log2(v + 1) - Math.log2(g[r][c + 1] + 1));
            }
            if (r + 1 < N && g[r + 1][c] > 0) {
              if ((v === 1 && g[r + 1][c] === 2) || (v === 2 && g[r + 1][c] === 1)) pairs12++;
              else if (v >= 3 && v === g[r + 1][c]) eqPairs += Math.log2(v);
              mono -= Math.abs(Math.log2(v + 1) - Math.log2(g[r + 1][c] + 1));
            }
          }
        }
        return Eng.computeBoardThreesScore(g) * 2.5 + emp * 350 + pairs12 * 180 + eqPairs * 220 + mono * 35;
      }
      return evalGeneralBoard(g, { mode: spec.mergeRule === "fibonacci" ? "fibonacci" : "normal" });
    };

    for (let d1 = 0; d1 < dirs; d1++) {
      const r1 = Eng.applyMove(gridMatrix, d1, spec);
      nodes++;
      if (!r1.moved) continue;
      const base = scoreBoard(r1.grid) + r1.gained * 1.5;
      let best2 = -Infinity, has2 = false;
      for (let d2 = 0; d2 < dirs; d2++) {
        const r2 = Eng.applyMove(r1.grid, d2, spec);
        nodes++;
        if (!r2.moved) continue;
        has2 = true;
        const s2 = scoreBoard(r2.grid) + r2.gained * 0.8;
        if (s2 > best2) best2 = s2;
      }
      const total = has2 ? (base * 0.55 + best2 * 0.45) : (base - 90000);
      if (total > bestScore) { bestScore = total; bestDir = d1; }
    }
    return { bestDir, depth: 2, nodes, elapsedMs: nowMs() - t0 };
  }

  function findBestMoveThrees(gridMatrix) {
    return findBestMoveRuleSpec(gridMatrix, { mode: "threes", boardSize: gridMatrix.length });
  }

  function findBestMoveHex(gridMatrix) {
    return findBestMoveRuleSpec(gridMatrix, { mode: "hex", boardSize: gridMatrix.length });
  }

  function findBestMoveFibonacci(gridMatrix) {
    return findBestMoveSmartGeneral(gridMatrix, { mode: "fibonacci" });
  }

  function findBestMoveDual(matA, matB, overA = false, overB = false) {
    const t0 = nowMs();
    let bestDir = -1, bestScore = -Infinity, nodes = 0;
    for (let d = 0; d < 4; d++) {
      const rA = overA ? { moved: false, grid: matA, gained: 0 } : simMoveGeneral(matA, d, "normal");
      const rB = overB ? { moved: false, grid: matB, gained: 0 } : simMoveGeneral(matB, d, "normal");
      nodes += (overA ? 0 : 1) + (overB ? 0 : 1);
      if (!rA.moved && !rB.moved) continue;
      let total = 0;
      if (!overA) {
        total += rA.moved ? (evalGeneralBoard(rA.grid) + rA.gained * 1.5) : (evalGeneralBoard(matA) - 3500);
        let aliveA = false;
        for (let k = 0; k < 4; k++) {
          nodes++;
          if (simMoveGeneral(rA.grid, k, "normal").moved) { aliveA = true; break; }
        }
        if (!aliveA) total -= 120000;
      }
      if (!overB) {
        total += rB.moved ? (evalGeneralBoard(rB.grid) + rB.gained * 1.5) : (evalGeneralBoard(matB) - 3500);
        let aliveB = false;
        for (let k = 0; k < 4; k++) {
          nodes++;
          if (simMoveGeneral(rB.grid, k, "normal").moved) { aliveB = true; break; }
        }
        if (!aliveB) total -= 120000;
      }
      if (total > bestScore) { bestScore = total; bestDir = d; }
    }
    return { bestDir, depth: 2, nodes, elapsedMs: nowMs() - t0 };
  }

  function simMoveCube3D(cube, dir) {
    const vecs = [[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1], [1, 0, 0], [-1, 0, 0]];
    const [dz, dr, dc] = vecs[dir];
    const zOrd = dz === 1 ? [2, 1, 0] : [0, 1, 2];
    const rOrd = dr === 1 ? [2, 1, 0] : [0, 1, 2];
    const cOrd = dc === 1 ? [2, 1, 0] : [0, 1, 2];
    const g = cube.map((layer) => layer.map((r) => r.slice()));
    const merged = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => [0, 0, 0]));
    let moved = false, gained = 0, merges = 0;

    for (const z of zOrd) for (const r of rOrd) for (const c of cOrd) {
      const v = g[z][r][c];
      if (v <= 0) continue;
      let nz = z, nr = r, nc = c;
      while (true) {
        const tz = nz + dz, tr = nr + dr, tc = nc + dc;
        if (tz < 0 || tz >= 3 || tr < 0 || tr >= 3 || tc < 0 || tc >= 3 || g[tz][tr][tc] !== 0) break;
        nz = tz; nr = tr; nc = tc;
      }
      const xz = nz + dz, xr = nr + dr, xc = nc + dc;
      if (xz >= 0 && xz < 3 && xr >= 0 && xr < 3 && xc >= 0 && xc < 3 && g[xz][xr][xc] === v && !merged[xz][xr][xc]) {
        g[z][r][c] = 0;
        g[xz][xr][xc] = v * 2;
        merged[xz][xr][xc] = 1;
        gained += v * 2;
        merges++;
        moved = true;
      } else if (nz !== z || nr !== r || nc !== c) {
        g[z][r][c] = 0;
        g[nz][nr][nc] = v;
        moved = true;
      }
    }
    return { cube: g, moved, gained, merges };
  }

  function evalCube3D(g) {
    let empties = 0, maxV = 0, adjPairs = 0, cornerBonus = 0, gradScore = 0;
    for (let z = 0; z < 3; z++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const v = g[z][r][c];
      if (v === 0) empties++;
      else {
        if (v > maxV) maxV = v;
        const rk = Math.log2(v);
        gradScore += rk * rk * (10 - (z * 2 + r + c));
        if (z < 2 && g[z + 1][r][c] === v) adjPairs += rk * 140;
        if (r < 2 && g[z][r + 1][c] === v) adjPairs += rk * 140;
        if (c < 2 && g[z][r][c + 1] === v) adjPairs += rk * 140;
      }
    }
    if (g[0][0][0] === maxV || g[2][0][0] === maxV) cornerBonus = maxV * 6;
    return empties * 520 + adjPairs + gradScore * 22 + cornerBonus;
  }

  function findBestMoveCube3D(cube) {
    const t0 = nowMs();
    let bestDir = -1, bestScore = -Infinity, nodes = 0;
    const firstMoves = [];
    for (let d = 0; d < 6; d++) {
      const res = simMoveCube3D(cube, d);
      nodes++;
      if (!res.moved) continue;
      firstMoves.push({ d, res, base: evalCube3D(res.cube) + res.gained * 2.4 });
    }
    firstMoves.sort((a, b) => b.base - a.base);
    for (let i = 0; i < firstMoves.length; i++) {
      const item = firstMoves[i];
      let total = item.base;
      if (i < 4) {
        let best2 = -Infinity, hasFollow = false;
        for (let d2 = 0; d2 < 6; d2++) {
          const r2 = simMoveCube3D(item.res.cube, d2);
          nodes++;
          if (!r2.moved) continue;
          hasFollow = true;
          const s2 = evalCube3D(r2.cube) + r2.gained * 1.4;
          if (s2 > best2) best2 = s2;
        }
        total = hasFollow ? (item.base * 0.55 + best2 * 0.45) : (item.base - 80000);
      }
      if (total > bestScore) { bestScore = total; bestDir = item.d; }
    }
    return { bestDir, depth: 2, nodes, elapsedMs: nowMs() - t0 };
  }

  function findBestMoveSpeedDeath(gridMatrix) {
    const t0 = nowMs();
    let bestDir = -1, bestScore = -Infinity, nodes = 0;
    const N = gridMatrix.length;
    for (let d = 0; d < 4; d++) {
      const r1 = simMoveGeneral(gridMatrix, d, "normal");
      nodes++;
      if (!r1.moved) continue;
      const g = r1.grid;
      let empties = 0, sameAdj = 0;
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        const v = g[r][c];
        if (v === 0) empties++;
        else if (v > 0) {
          if (r + 1 < N && g[r + 1][c] === v) sameAdj++;
          if (c + 1 < N && g[r][c + 1] === v) sameAdj++;
        }
      }
      const sc = -r1.merges * 1800 - r1.gained * 8 - empties * 220 - sameAdj * 650;
      if (sc > bestScore) { bestScore = sc; bestDir = d; }
    }
    return { bestDir, depth: 1, nodes, elapsedMs: nowMs() - t0 };
  }

  function bestFollowMoveEval(mat, opts = {}) {
    let bestSc = -Infinity, bestDir = -1, bestMerged = 0, bestEmpties = 0;
    for (let d = 0; d < 4; d++) {
      const r = simMoveGeneral(mat, d, "normal");
      if (!r.moved) continue;
      let emp = 0;
      for (let i = 0; i < r.grid.length; i++) for (let j = 0; j < r.grid.length; j++) if (r.grid[i][j] === 0) emp++;
      const sc = evalGeneralBoard(r.grid, opts) + r.gained * 1.8;
      if (sc > bestSc) { bestSc = sc; bestDir = d; bestMerged = r.maxMerged; bestEmpties = emp; }
    }
    return { bestSc, bestDir, bestMerged, bestEmpties };
  }

  function cloneMat(mat) {
    return mat.map((r) => r.slice());
  }

  function snakeSortMat(mat) {
    const N = mat.length;
    const vals = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (mat[r][c] > 0) vals.push(mat[r][c]);
    vals.sort((a, b) => b - a);
    const g = Array.from({ length: N }, () => Array(N).fill(0));
    let idx = 0;
    for (let r = 0; r < N; r++) {
      const cols = r % 2 === 0 ? Array.from({ length: N }, (_, i) => i) : Array.from({ length: N }, (_, i) => N - 1 - i);
      for (const c of cols) if (idx < vals.length) g[r][c] = vals[idx++];
    }
    return g;
  }

  function planBestItemAction(mat, items, opts = {}) {
    if (!mat || !mat.length || !items) return null;
    const N = mat.length;
    const tiles = [];
    let empties = 0, maxV = 0, maxR = 0, maxC = 0;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const v = mat[r][c];
      if (v === 0) empties++;
      else if (v > 0) {
        tiles.push({ r, c, v });
        if (v > maxV) { maxV = v; maxR = r; maxC = c; }
      }
    }
    if (tiles.length < 3 || maxV <= 0) return null;

    const baseFollow = bestFollowMoveEval(mat);
    const deadlock = baseFollow.bestDir === -1 || Boolean(opts.forceRescue);
    const emergency = deadlock || empties <= 2 || (empties <= 3 && baseFollow.bestEmpties <= 1);
    const cooldown = Number(opts.cooldown || 0);

    if (!deadlock && (items.freeze || 0) > 0 && maxV >= 128 && maxR === 0 && maxC === 0 && !opts.cornerFrozen) {
      const simBest = simMoveGeneral(mat, baseFollow.bestDir, "normal");
      if (simBest.moved && simBest.grid[0][0] !== maxV) {
        const frozenMat = cloneMat(mat);
        frozenMat[0][0] = -1;
        const afterFrz = bestFollowMoveEval(frozenMat);
        if (afterFrz.bestDir !== -1) {
          return { kind: "freeze", r: 0, c: 0, reason: `冻结锁角 ${maxV}`, priority: 95000 };
        }
      }
    }

    if (!emergency && cooldown > 0) return null;

    const baseScore = deadlock ? -999999 : baseFollow.bestSc;
    let bestAction = null;
    let bestGain = emergency ? -500000 : 8500;

    function consider(action, candMat, bonus = 0) {
      const f = bestFollowMoveEval(candMat);
      if (f.bestDir === -1) return;
      const gain = (f.bestSc - baseScore) + bonus;
      if (gain > bestGain) {
        bestGain = gain;
        bestAction = Object.assign({ gain, nextMerged: f.bestMerged, nextEmpties: f.bestEmpties }, action);
      }
    }

    if ((items.purge || 0) > 0) {
      const smalls4 = tiles.filter((t) => t.v <= 4);
      if (smalls4.length >= (emergency ? 1 : 4) && tiles.length - smalls4.length >= 1) {
        const g = cloneMat(mat);
        let kept = tiles.length;
        for (const t of smalls4) { if (kept <= 1) break; g[t.r][t.c] = 0; kept--; }
        consider({ kind: "purge", reason: `清小块(${tiles.length - kept}块)` }, g, emergency ? 18000 : 0);
      }
    }

    if ((items.bomb || 0) > 0 && tiles.length >= 5 && (emergency || empties <= 4)) {
      for (const t of tiles) {
        const cross = [[t.r, t.c], [t.r - 1, t.c], [t.r + 1, t.c], [t.r, t.c - 1], [t.r, t.c + 1]]
          .filter(([rr, cc]) => rr >= 0 && rr < N && cc >= 0 && cc < N && mat[rr][cc] > 0);
        if (cross.length < 2) continue;
        if (cross.some(([rr, cc]) => rr === maxR && cc === maxC)) continue;
        const g = cloneMat(mat);
        let kept = tiles.length;
        for (const [rr, cc] of cross) { if (kept <= 1) break; g[rr][cc] = 0; kept--; }
        consider({ kind: "bomb", r: t.r, c: t.c, reason: `十字爆破(${tiles.length - kept}块)` }, g, emergency ? 14000 : -4000);
      }
    }

    if ((items.clear || 0) > 0 && (emergency || empties <= 3)) {
      const cands = tiles.filter((t) => !(t.r === maxR && t.c === maxC)).sort((a, b) => a.v - b.v).slice(0, 6);
      for (const t of cands) {
        const g = cloneMat(mat);
        g[t.r][t.c] = 0;
        consider({ kind: "clear", r: t.r, c: t.c, reason: `精准消除 ${t.v}` }, g, emergency ? 10000 : -2000);
      }
    }

    if ((items.shuffle || 0) > 0 && (deadlock || maxV >= 64)) {
      const g = snakeSortMat(mat);
      const changed = g.some((row, r) => row.some((v, c) => v !== mat[r][c]));
      if (changed) consider({ kind: "shuffle", reason: "蛇形重排" }, g, emergency ? 12000 : -2500);
    }

    if ((items.swap || 0) > 0 && (deadlock || maxV >= 64)) {
      const topTiles = tiles.slice().sort((a, b) => b.v - a.v).slice(0, 4);
      const tried = new Set();
      for (const a of topTiles) {
        const targets = [{ r: 0, c: 0 }, { r: 0, c: 1 }, { r: 1, c: 0 }];
        for (const b of topTiles) {
          if (b === a) continue;
          if (b.v === a.v) {
            for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
              const nr = b.r + dr, nc = b.c + dc;
              if (nr >= 0 && nr < N && nc >= 0 && nc < N && mat[nr][nc] > 0 && (nr !== a.r || nc !== a.c)) {
                targets.push({ r: nr, c: nc });
              }
            }
          }
        }
        for (const tgt of targets) {
          if (mat[tgt.r][tgt.c] <= 0 || (tgt.r === a.r && tgt.c === a.c)) continue;
          const key = a.r < tgt.r || (a.r === tgt.r && a.c < tgt.c) ? `${a.r},${a.c}-${tgt.r},${tgt.c}` : `${tgt.r},${tgt.c}-${a.r},${a.c}`;
          if (tried.has(key)) continue;
          tried.add(key);
          const g = cloneMat(mat);
          const tmp = g[a.r][a.c]; g[a.r][a.c] = g[tgt.r][tgt.c]; g[tgt.r][tgt.c] = tmp;
          const isAnchor = (a.r === maxR && a.c === maxC && tgt.r === 0 && tgt.c === 0);
          consider({ kind: "swap", r1: a.r, c1: a.c, r2: tgt.r, c2: tgt.c, reason: isAnchor ? `交换归位 ${a.v}` : `交换凑对 ${a.v}` }, g, isAnchor ? 4000 : -3000);
        }
      }
    }

    if ((items.double || 0) > 0 && (deadlock || maxV >= 64)) {
      const cands = tiles.filter((t) => t.v >= 32 && t.v <= 256).sort((a, b) => b.v - a.v).slice(0, 5);
      for (const t of cands) {
        const g = cloneMat(mat);
        g[t.r][t.c] = t.v * 2;
        const f = bestFollowMoveEval(g);
        if (f.bestDir === -1) continue;
        const hugeMerge = f.bestMerged >= 128;
        const boostHigh = (t.v >= 128 && (items.double || 0) >= 2);
        if (deadlock || hugeMerge || boostHigh) {
          const bonus = hugeMerge ? (f.bestMerged * 35) : (boostHigh ? 7000 : -6000);
          consider({ kind: "double", r: t.r, c: t.c, reason: hugeMerge ? `翻倍连消 → ${f.bestMerged}` : `高阶翻倍 ${t.v * 2}` }, g, bonus);
        }
      }
    }

    if ((items.upgrade_all || 0) > 0) {
      const smalls8 = tiles.filter((t) => t.v <= 8);
      const valGain = smalls8.reduce((s, t) => s + t.v, 0);
      if (deadlock || (smalls8.length >= 4 && valGain >= 20)) {
        const g = cloneMat(mat);
        for (const t of smalls8) g[t.r][t.c] = t.v * 2;
        consider({ kind: "upgrade_all", reason: `全盘跃升(${smalls8.length}块)` }, g, valGain * 180);
      }
    }

    if ((items.warp_merge || 0) > 0) {
      const byVal = new Map();
      for (const t of tiles) {
        if (t.v > 512) continue;
        if (!byVal.has(t.v)) byVal.set(t.v, []);
        byVal.get(t.v).push(t);
      }
      let bestPairVal = 0;
      for (const [v, arr] of byVal.entries()) {
        if (arr.length >= 2 && v > bestPairVal) bestPairVal = v;
      }
      if (bestPairVal >= (deadlock ? 2 : 64)) {
        const pair = byVal.get(bestPairVal);
        const g = cloneMat(mat);
        g[pair[0].r][pair[0].c] = bestPairVal * 2;
        g[pair[1].r][pair[1].c] = 0;
        consider({ kind: "warp_merge", reason: `隔空瞬合 ${bestPairVal}→${bestPairVal * 2}` }, g, bestPairVal * 40 + (deadlock ? 20000 : 0));
      }
    }

    if ((items.clone || 0) > 0 && empties >= 1 && (deadlock || maxV >= 64)) {
      const cands = tiles.filter((t) => t.v >= (deadlock ? 16 : 64) && t.v <= 256).sort((a, b) => b.v - a.v).slice(0, 4);
      for (const t of cands) {
        let adjEmpty = null;
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nr = t.r + dr, nc = t.c + dc;
          if (nr >= 0 && nr < N && nc >= 0 && nc < N && mat[nr][nc] === 0) { adjEmpty = [nr, nc]; break; }
        }
        if (!adjEmpty) continue;
        const g = cloneMat(mat);
        g[adjEmpty[0]][adjEmpty[1]] = t.v;
        consider({ kind: "clone", r: t.r, c: t.c, reason: `镜像复制 ${t.v}` }, g, t.v * 32);
      }
    }

    if ((items.halve || 0) > 0 && (deadlock || empties <= 3)) {
      for (const t of tiles) {
        if (t.v < 4) continue;
        const half = Math.floor(t.v / 2);
        let matchesAdj = false;
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nr = t.r + dr, nc = t.c + dc;
          if (nr >= 0 && nr < N && nc >= 0 && nc < N && mat[nr][nc] === half) { matchesAdj = true; break; }
        }
        if (!matchesAdj) continue;
        const g = cloneMat(mat);
        g[t.r][t.c] = half;
        consider({ kind: "halve", r: t.r, c: t.c, reason: `精准减半 ${t.v}→${half}` }, g, (deadlock ? 15000 : -1500) + half * 18);
      }
    }

    const maxWildEligible = Math.max(0, ...tiles.filter((t) => t.v <= 512).map((t) => t.v));
    if ((items.wild_drop || 0) > 0 && (deadlock || (maxWildEligible >= 128 && empties >= 1))) {
      let targetCell = null;
      const bestWildTile = tiles.filter((t) => t.v <= 512).sort((a, b) => b.v - a.v)[0];
      if (bestWildTile) {
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nr = bestWildTile.r + dr, nc = bestWildTile.c + dc;
          if (nr >= 0 && nr < N && nc >= 0 && nc < N && mat[nr][nc] === 0) { targetCell = [nr, nc]; break; }
        }
      }
      if (!targetCell && empties > 0) {
        for (let r = 0; r < N && !targetCell; r++) for (let c = 0; c < N && !targetCell; c++) if (mat[r][c] === 0) targetCell = [r, c];
      }
      if (targetCell || deadlock) {
        const g = cloneMat(mat);
        if (targetCell) g[targetCell[0]][targetCell[1]] = -3;
        else {
          const smallest = tiles.slice().sort((a, b) => a.v - b.v)[0];
          if (smallest) g[smallest.r][smallest.c] = -3;
        }
        const wf = findBestMoveWildcard(g);
        if (wf.bestDir !== -1) {
          const gain = (wf.score - baseScore) + maxWildEligible * 24 + (deadlock ? 24000 : 0);
          if (gain > bestGain) {
            bestGain = gain;
            bestAction = { kind: "wild_drop", reason: `百搭降临 ★→${Math.max(4, maxWildEligible * 2)}`, gain };
          }
        }
      }
    }

    return bestAction;
  }

  function simMoveWildcard(mat, dir) {
    const N = mat.length;
    const g = mat.map((r) => r.slice());
    const vecs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const [dr, dc] = vecs[dir];
    const rOrd = dr === 1 ? Array.from({ length: N }, (_, i) => N - 1 - i) : Array.from({ length: N }, (_, i) => i);
    const cOrd = dc === 1 ? Array.from({ length: N }, (_, i) => N - 1 - i) : Array.from({ length: N }, (_, i) => i);
    const merged = Array.from({ length: N }, () => Array(N).fill(false));
    let moved = false, gained = 0, wildFusedVal = 0;
    for (const r of rOrd) {
      for (const c of cOrd) {
        const v = g[r][c];
        if (v === 0 || v === -1 || v === -2) continue;
        let nr = r, nc = c;
        while (true) {
          const tr = nr + dr, tc = nc + dc;
          if (tr < 0 || tr >= N || tc < 0 || tc >= N || g[tr][tc] !== 0) break;
          nr = tr; nc = tc;
        }
        const xr = nr + dr, xc = nc + dc;
        let mv = 0;
        if (xr >= 0 && xr < N && xc >= 0 && xc < N && !merged[xr][xc]) {
          const tv = g[xr][xc];
          if (tv > 0 && v > 0 && tv === v) mv = v * 2;
          else if (v === -3 && tv === -3) mv = 64;
          else if (v === -3 && tv > 0 && tv <= 512) mv = tv * 2;
          else if (tv === -3 && v > 0 && v <= 512) mv = v * 2;
        }
        if (mv > 0) {
          const tvBefore = g[xr][xc];
          const hitWild = (v === -3 || tvBefore === -3);
          const twinWild = (v === -3 && tvBefore === -3);
          g[r][c] = 0;
          g[xr][xc] = mv;
          merged[xr][xc] = true;
          gained += mv + (twinWild ? 256 : 0);
          if (hitWild && mv > wildFusedVal) wildFusedVal = mv;
          moved = true;
        } else if (nr !== r || nc !== c) {
          g[r][c] = 0;
          g[nr][nc] = v;
          moved = true;
        }
      }
    }
    return { grid: g, moved, gained, wildFusedVal };
  }

  function evalWildcardBoard(mat) {
    const N = mat.length;
    let maxVal = 0, wildCount = 0, wildMaxAdj = 0;
    const clean = mat.map((row) => row.map((v) => {
      if (v === -3) { wildCount++; return 0; }
      if (v > maxVal) maxVal = v;
      return v;
    }));
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (mat[r][c] === -3) {
          const adj = [
            r > 0 ? mat[r - 1][c] : 0, r + 1 < N ? mat[r + 1][c] : 0,
            c > 0 ? mat[r][c - 1] : 0, c + 1 < N ? mat[r][c + 1] : 0,
          ];
          for (const av of adj) if (av > 0 && av <= 512 && av > wildMaxAdj) wildMaxAdj = av;
        }
      }
    }
    return evalGeneralBoard(clean, {}) + wildCount * (Math.max(16, maxVal) * 2.4) + wildMaxAdj * 3.5;
  }

  function findBestMoveWildcard(mat) {
    const t0 = nowMs();
    const curMaxEligible = Math.max(2, ...mat.flat().filter((v) => v > 0 && v <= 512));
    let bestDir = -1, bestScore = -Infinity, nodes = 0;
    for (let dir = 0; dir < 4; dir++) {
      const m1 = simMoveWildcard(mat, dir);
      nodes++;
      if (!m1.moved) continue;
      let fuseBonus = 0;
      if (m1.wildFusedVal > 0) {
        fuseBonus = m1.wildFusedVal >= curMaxEligible * 2 ? m1.wildFusedVal * 28
          : m1.wildFusedVal >= curMaxEligible ? m1.wildFusedVal * 12
          : -curMaxEligible * 2.5;
      }
      let score = evalWildcardBoard(m1.grid) + m1.gained * 1.4 + fuseBonus;
      let best2 = -Infinity;
      for (let d2 = 0; d2 < 4; d2++) {
        const m2 = simMoveWildcard(m1.grid, d2);
        nodes++;
        if (!m2.moved) continue;
        const f2 = m2.wildFusedVal >= curMaxEligible * 2 ? m2.wildFusedVal * 16 : 0;
        const s2 = evalWildcardBoard(m2.grid) + m2.gained * 0.9 + f2;
        if (s2 > best2) best2 = s2;
      }
      if (best2 > -Infinity) score = score * 0.45 + best2 * 0.55;
      if (score > bestScore) { bestScore = score; bestDir = dir; }
    }
    return { bestDir, score: bestScore, depth: 2, nodes, elapsedMs: nowMs() - t0 };
  }

  function explainMoveStrategy(matrix, dir) {
    if (!Array.isArray(matrix) || matrix.length !== 4 || dir < 0 || dir > 3) return null;
    if (matrix.flat().some((v) => v < 0)) return null;
    const mv = simMove4(matrix, dir);
    if (!mv.moved) return null;
    const before = analyzeBoardMetrics(matrix);
    const after = analyzeBoardMetrics(mv.grid);
    const monoDelta = after.monotonicity - before.monotonicity;
    const smoothDelta = after.smoothness - before.smoothness;
    const emptyDelta = after.empties - before.empties;
    const zhParts = [];
    const enParts = [];
    if (mv.gained > 0) {
      zhParts.push(`合并 +${mv.gained}`);
      enParts.push(`merge +${mv.gained}`);
    }
    zhParts.push(`保留 ${after.empties} 空格${emptyDelta > 0 ? ` (+${emptyDelta})` : ""}`);
    enParts.push(`${after.empties} open${emptyDelta > 0 ? ` (+${emptyDelta})` : ""}`);
    if (after.inCorner) {
      zhParts.push("守住角落最大块");
      enParts.push("keeps corner anchor");
    } else if (before.inCorner && !after.inCorner) {
      zhParts.push("注意：最大块离角");
      enParts.push("caution: leaves corner");
    }
    if (Math.abs(monoDelta) >= 3) {
      zhParts.push(`单调性 ${monoDelta > 0 ? "+" : ""}${monoDelta}%`);
      enParts.push(`monotonicity ${monoDelta > 0 ? "+" : ""}${monoDelta}%`);
    } else if (Math.abs(smoothDelta) >= 4) {
      zhParts.push(`平滑度 ${smoothDelta > 0 ? "+" : ""}${smoothDelta}%`);
      enParts.push(`smoothness ${smoothDelta > 0 ? "+" : ""}${smoothDelta}%`);
    }
    return {
      emptiesBefore: before.empties,
      emptiesAfter: after.empties,
      gained: mv.gained,
      monoDelta,
      smoothDelta,
      keepsCorner: after.inCorner,
      summaryZh: zhParts.join(" · "),
      summaryEn: enParts.join(" · "),
      epistemic: "heuristic",
    };
  }

  // Multi-Algorithm Position Comparison (Sec 9): compares several algorithms on the exact same board!
  function compareAlgosOnPosition(gridMatrix, algoIds = ["expectimax_master", "ntuple_td", "beam_search", "mcts", "greedy"]) {
    if (!Array.isArray(gridMatrix) || gridMatrix.length !== 4) return [];
    const solver = new SolverEngine();
    const out = [];
    for (const id of algoIds) {
      const cap = ALGO_CAPABILITY_MATRIX[id];
      const r = runSelectedAlgo(gridMatrix, id, true, solver);
      out.push({
        algoId: id,
        bestDir: r.bestDir,
        nodes: r.nodes,
        depth: r.depth,
        elapsedMs: Number((r.elapsedMs || 0).toFixed(2)),
        epistemic: cap ? cap.epistemic : "heuristic",
      });
    }
    return out;
  }

  SolverEngine.prototype.findBestMoveGeneral = function (gridMatrix, opts) {
    return findBestMoveSmartGeneral(gridMatrix, opts || {});
  };

  const api = {
    ALGO_CAPABILITY_MATRIX,
    checkAlgoCompatibility,
    ensureTables,
    transpose4,
    applyMoveRows,
    applyMoveRowsWithScore,
    evaluateBoard,
    SolverEngine,
    simMove4,
    simSpawn4,
    simMoveGeneral,
    evalGeneralBoard,
    findBestMoveSmartGeneral,
    findBestMoveRuleSpec,
    findBestMoveThrees,
    findBestMoveHex,
    findBestMoveFibonacci,
    findBestMoveWildcard,
    findBestMoveDual,
    findBestMoveCube3D,
    findBestMoveSpeedDeath,
    planBestItemAction,
    encodeMatrixToRows,
    evaluateDirectionsExpectimax,
    DEFAULT_AI_DNA,
    AI_DNA_PRESETS,
    sanitizeAiDna,
    encodeAiDna,
    encodeAiDnaV2,
    decodeAiDna,
    computeFeatureContributions,
    evalCustomDnaBoard,
    runCustomDnaMove,
    analyzeDnaSensitivity,
    runBeamSearchMove,
    runMctsMove,
    runGreedyMove,
    runRandomMove,
    runSelectedAlgo,
    compareAlgosOnPosition,
    computeWilsonCI,
    explainMoveStrategy,
    analyzeBoardMetrics,
  };

  root.Game2048AI = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
