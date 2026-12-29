/* 2048 Arena — Real TD(0) N-Tuple Network Learning AI, Decision Tree Inspector,
 * Board Structural Heatmap & Game-Over Failure Root-Cause Analyzer.
 * Shared across Main Thread UI, Web Worker (js/ai_worker.js) and Node.js test suite.
 */
(function (root) {
  "use strict";

  const BASE_TUPLES = [
    [0, 1, 2, 3],   // Outer edge line
    [4, 5, 6, 7],   // Inner line
    [0, 1, 4, 5],   // Corner 2x2 block
    [1, 2, 5, 6],   // Edge-center 2x2 bridge
  ];

  // Build all 8 dihedral (D4) symmetries of a 4x4 board (indices 0..15)
  function buildSymmetryMaps() {
    const maps = [];
    for (let flip = 0; flip < 2; flip++) {
      for (let rot = 0; rot < 4; rot++) {
        const m = new Uint8Array(16);
        for (let r = 0; r < 4; r++) {
          for (let c = 0; c < 4; c++) {
            let rr = r, cc = flip ? 3 - c : c;
            for (let k = 0; k < rot; k++) {
              const nr = cc;
              const nc = 3 - rr;
              rr = nr;
              cc = nc;
            }
            m[r * 4 + c] = rr * 4 + cc;
          }
        }
        maps.push(m);
      }
    }
    return maps;
  }

  const SYM_MAPS = buildSymmetryMaps();
  const SYM_TUPLES = BASE_TUPLES.map((pat) =>
    SYM_MAPS.map((m) => Uint8Array.from(pat.map((idx) => m[idx])))
  );

  function valToRank(v) {
    if (!v || v < 2) return 0;
    let r = 0;
    let x = v;
    while (x > 1 && r < 15) {
      x >>= 1;
      r++;
    }
    return r;
  }

  function gridToRanks(grid) {
    const arr = new Uint8Array(16);
    for (let r = 0; r < 4; r++) {
      const row = grid[r];
      for (let c = 0; c < 4; c++) {
        arr[r * 4 + c] = valToRank(row[c]);
      }
    }
    return arr;
  }

  function simMoveRanks(ranks, dir) {
    const out = new Uint8Array(16);
    let moved = false;
    let reward = 0;
    for (let i = 0; i < 4; i++) {
      const line = [0, 0, 0, 0];
      let len = 0;
      for (let j = 0; j < 4; j++) {
        const idx =
          dir === 2 ? i * 4 + j :
          dir === 3 ? i * 4 + (3 - j) :
          dir === 0 ? j * 4 + i :
          (3 - j) * 4 + i;
        const v = ranks[idx];
        if (v > 0) line[len++] = v;
      }
      const merged = [0, 0, 0, 0];
      let mLen = 0;
      for (let k = 0; k < len; k++) {
        if (k + 1 < len && line[k] === line[k + 1] && line[k] < 15) {
          const nv = line[k] + 1;
          merged[mLen++] = nv;
          reward += 1 << nv;
          k++;
        } else {
          merged[mLen++] = line[k];
        }
      }
      for (let j = 0; j < 4; j++) {
        const idx =
          dir === 2 ? i * 4 + j :
          dir === 3 ? i * 4 + (3 - j) :
          dir === 0 ? j * 4 + i :
          (3 - j) * 4 + i;
        out[idx] = merged[j];
        if (out[idx] !== ranks[idx]) moved = true;
      }
    }
    return { ranks: out, moved, reward };
  }

  function spawnRank(ranks, rng) {
    const empties = [];
    for (let i = 0; i < 16; i++) if (ranks[i] === 0) empties.push(i);
    if (!empties.length) return false;
    const cell = empties[Math.floor(rng() * empties.length)];
    ranks[cell] = rng() < 0.9 ? 1 : 2;
    return true;
  }

  function mulberry32(seedStr) {
    let h = 2166136261 >>> 0;
    const s = String(seedStr || "ntuple-td");
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    let a = h >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class NTupleTDNetwork {
    constructor() {
      // 4 tables x 65,536 floats = 1 MB total memory
      this.tables = BASE_TUPLES.map(() => new Float32Array(65536));
      this.episodes = 0;
      this.bestTrainScore = 0;
      this.bestTrainTile = 2;
      this.history = [];
    }

    evaluateRanks(ranks) {
      let sum = 0;
      for (let p = 0; p < 4; p++) {
        const lut = this.tables[p];
        const syms = SYM_TUPLES[p];
        for (let s = 0; s < 8; s++) {
          const t = syms[s];
          const idx = ranks[t[0]] | (ranks[t[1]] << 4) | (ranks[t[2]] << 8) | (ranks[t[3]] << 12);
          sum += lut[idx];
        }
      }
      return sum;
    }

    updateRanks(ranks, delta) {
      const step = delta / 32.0; // 4 patterns x 8 symmetries = 32 features
      for (let p = 0; p < 4; p++) {
        const lut = this.tables[p];
        const syms = SYM_TUPLES[p];
        for (let s = 0; s < 8; s++) {
          const t = syms[s];
          const idx = ranks[t[0]] | (ranks[t[1]] << 4) | (ranks[t[2]] << 8) | (ranks[t[3]] << 12);
          lut[idx] += step;
        }
      }
    }

    selectActionRanks(ranks) {
      let bestDir = -1;
      let bestVal = -Infinity;
      let bestAfter = null;
      let bestReward = 0;
      for (let dir = 0; dir < 4; dir++) {
        const mv = simMoveRanks(ranks, dir);
        if (!mv.moved) continue;
        const val = mv.reward + this.evaluateRanks(mv.ranks);
        if (val > bestVal) {
          bestVal = val;
          bestDir = dir;
          bestAfter = mv.ranks;
          bestReward = mv.reward;
        }
      }
      return { bestDir, bestVal, bestAfter, bestReward };
    }

    // 2-ply expectimax with N-Tuple afterstate leaf evaluator (stronger online play)
    findBestMove(grid, useExpectimax2Ply = true) {
      const ranks = gridToRanks(grid);
      const dirVals = [null, null, null, null];
      let bestDir = -1;
      let bestScore = -Infinity;
      let nodes = 0;

      for (let dir = 0; dir < 4; dir++) {
        const mv = simMoveRanks(ranks, dir);
        if (!mv.moved) continue;
        nodes++;
        let val;
        if (!useExpectimax2Ply) {
          val = mv.reward + this.evaluateRanks(mv.ranks);
        } else {
          // Sample expectation over empty cells (capped to keep < 4ms/move)
          const empties = [];
          for (let i = 0; i < 16; i++) if (mv.ranks[i] === 0) empties.push(i);
          if (!empties.length) {
            val = mv.reward + this.evaluateRanks(mv.ranks);
          } else {
            let expSum = 0;
            const stride = empties.length > 8 ? 2 : 1;
            let count = 0;
            for (let ei = 0; ei < empties.length; ei += stride) {
              const cell = empties[ei];
              // Spawn 2 (0.9) and 4 (0.1)
              mv.ranks[cell] = 1;
              const r2 = this.selectActionRanks(mv.ranks);
              nodes += 4;
              const v2 = r2.bestDir >= 0 ? r2.bestVal : 0;

              mv.ranks[cell] = 2;
              const r4 = this.selectActionRanks(mv.ranks);
              nodes += 4;
              const v4 = r4.bestDir >= 0 ? r4.bestVal : 0;

              mv.ranks[cell] = 0;
              expSum += 0.9 * v2 + 0.1 * v4;
              count++;
            }
            val = mv.reward + expSum / Math.max(1, count);
          }
        }
        dirVals[dir] = Number(val.toFixed(1));
        if (val > bestScore) {
          bestScore = val;
          bestDir = dir;
        }
      }
      return { bestDir, score: bestScore, dirVals, nodes, episodes: this.episodes };
    }

    trainEpisodes(count = 150, alpha = 0.08, seed = "ntuple-v1", onProgress = null) {
      const rng = mulberry32(`${seed}::ep${this.episodes}`);
      const nEp = Math.max(1, Math.min(3000, Number(count) || 150));
      const baseAlpha = Math.max(0.005, Math.min(0.25, Number(alpha) || 0.08));
      const batchSize = Math.max(10, Math.floor(nEp / 10));
      let batchScoreSum = 0;
      let batchMaxTile = 2;
      let batchTdAbs = 0;
      let batchSteps = 0;
      const curve = [];

      for (let ep = 1; ep <= nEp; ep++) {
        const board = new Uint8Array(16);
        spawnRank(board, rng);
        spawnRank(board, rng);
        let prevAfter = null;
        let epScore = 0;
        let cur = board;
        const curAlpha = baseAlpha * (1 - 0.35 * (ep / nEp));

        for (let step = 0; step < 3000; step++) {
          const act = this.selectActionRanks(cur);
          if (act.bestDir < 0) {
            if (prevAfter) {
              const tdErr = 0 - this.evaluateRanks(prevAfter);
              this.updateRanks(prevAfter, curAlpha * tdErr);
              batchTdAbs += Math.abs(tdErr);
              batchSteps++;
            }
            break;
          }
          if (prevAfter) {
            const target = act.bestReward + this.evaluateRanks(act.bestAfter);
            const tdErr = target - this.evaluateRanks(prevAfter);
            this.updateRanks(prevAfter, curAlpha * tdErr);
            batchTdAbs += Math.abs(tdErr);
            batchSteps++;
          }
          epScore += act.bestReward;
          prevAfter = act.bestAfter;
          cur = new Uint8Array(act.bestAfter);
          spawnRank(cur, rng);
        }

        let maxR = 1;
        for (let i = 0; i < 16; i++) if (cur[i] > maxR) maxR = cur[i];
        const maxTile = 1 << maxR;
        this.episodes++;
        if (epScore > this.bestTrainScore) this.bestTrainScore = epScore;
        if (maxTile > this.bestTrainTile) this.bestTrainTile = maxTile;
        batchScoreSum += epScore;
        if (maxTile > batchMaxTile) batchMaxTile = maxTile;

        if (ep % batchSize === 0 || ep === nEp) {
          const denom = ep % batchSize === 0 ? batchSize : ep % batchSize;
          const pt = {
            episode: this.episodes,
            avgScore: Math.round(batchScoreSum / denom),
            maxTile: batchMaxTile,
            meanTdErr: Number((batchTdAbs / Math.max(1, batchSteps)).toFixed(1)),
          };
          curve.push(pt);
          this.history.push(pt);
          if (this.history.length > 60) this.history = this.history.slice(-60);
          if (typeof onProgress === "function") onProgress(pt, ep, nEp);
          batchScoreSum = 0;
          batchMaxTile = 2;
          batchTdAbs = 0;
          batchSteps = 0;
        }
      }
      return {
        episodes: this.episodes,
        bestTrainScore: this.bestTrainScore,
        bestTrainTile: this.bestTrainTile,
        curve,
      };
    }

    exportSparseWeights(maxEntriesPerTable = 2500) {
      const tables = this.tables.map((lut) => {
        const pairs = [];
        for (let i = 0; i < lut.length; i++) {
          const v = lut[i];
          if (Math.abs(v) > 0.05) pairs.push([i, Math.round(v * 10) / 10]);
        }
        pairs.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
        return pairs.slice(0, maxEntriesPerTable);
      });
      return {
        format: "arena2048-ntuple-v1",
        episodes: this.episodes,
        bestTrainScore: this.bestTrainScore,
        bestTrainTile: this.bestTrainTile,
        tables,
      };
    }

    importSparseWeights(obj) {
      if (!obj || obj.format !== "arena2048-ntuple-v1" || !Array.isArray(obj.tables) || obj.tables.length !== 4) {
        return false;
      }
      for (let p = 0; p < 4; p++) {
        this.tables[p].fill(0);
        const pairs = obj.tables[p];
        if (!Array.isArray(pairs)) continue;
        for (const pair of pairs) {
          if (Array.isArray(pair) && pair.length >= 2) {
            const idx = Number(pair[0]) | 0;
            const val = Number(pair[1]);
            if (idx >= 0 && idx < 65536 && Number.isFinite(val)) this.tables[p][idx] = val;
          }
        }
      }
      this.episodes = Math.max(0, Number(obj.episodes) || 0);
      this.bestTrainScore = Math.max(0, Number(obj.bestTrainScore) || 0);
      this.bestTrainTile = Math.max(2, Number(obj.bestTrainTile) || 2);
      return true;
    }
  }

  // Singleton warm-started network (lazy-bootstrapped with 120 quick TD(0) episodes on first call)
  let sharedNet = null;
  function getSharedNTupleNet(autoWarm = true) {
    if (!sharedNet) sharedNet = new NTupleTDNetwork();
    if (autoWarm && sharedNet.episodes === 0) {
      sharedNet.trainEpisodes(120, 0.1, "arena-warm-v1");
    }
    return sharedNet;
  }

  // =========================================================
  // BOARD STRUCTURAL HEATMAP, SEARCH TREE & FAILURE DIAGNOSIS
  // =========================================================
  function computeBoardHeatmap(grid) {
    const n = Array.isArray(grid) ? grid.length : 4;
    let maxVal = 0;
    let emptyCount = 0;
    const dist = {};
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const v = Number(grid[r][c] || 0);
        if (v > maxVal) maxVal = v;
        if (v === 0) emptyCount++;
        else if (v > 0) dist[v] = (dist[v] || 0) + 1;
      }
    }

    const cells = [];
    let trappedCount = 0;
    let mergePairs = 0;
    for (let r = 0; r < n; r++) {
      const rowOut = [];
      for (let c = 0; c < n; c++) {
        const v = Number(grid[r][c] || 0);
        if (v <= 0) {
          rowOut.push({ r, c, value: v, heat: 0.15, tag: v === 0 ? "empty" : "obstacle" });
          continue;
        }
        const neigh = [];
        if (r > 0) neigh.push(grid[r - 1][c]);
        if (r < n - 1) neigh.push(grid[r + 1][c]);
        if (c > 0) neigh.push(grid[r][c - 1]);
        if (c < n - 1) neigh.push(grid[r][c + 1]);
        const hasSame = neigh.some((x) => x === v);
        if (hasSame) mergePairs++;
        const minNeigh = Math.min(...neigh.filter((x) => x > 0), Infinity);
        const isCorner = (r === 0 || r === n - 1) && (c === 0 || c === n - 1);
        const isTrapped = v < maxVal / 4 && neigh.every((x) => x > 0 && x >= v * 4);
        if (isTrapped) trappedCount++;

        let tag = "neutral";
        let heat = 0.35;
        if (v === maxVal && isCorner) { tag = "anchor_good"; heat = 0.95; }
        else if (v === maxVal && !isCorner) { tag = "anchor_risk"; heat = 0.85; }
        else if (isTrapped) { tag = "trapped"; heat = 0.9; }
        else if (hasSame) { tag = "merge_ready"; heat = 0.72; }
        else if (minNeigh < Infinity && Math.abs(Math.log2(v) - Math.log2(minNeigh)) <= 1) { tag = "chain_ok"; heat = 0.52; }
        rowOut.push({ r, c, value: v, heat, tag });
      }
      cells.push(rowOut);
    }

    const corners = [grid[0][0], grid[0][n - 1], grid[n - 1][0], grid[n - 1][n - 1]];
    const cornerAnchored = maxVal > 0 && corners.includes(maxVal);
    return {
      size: n,
      maxVal,
      emptyCount,
      cornerAnchored,
      trappedCount,
      mergePairs: Math.floor(mergePairs / 2),
      distribution: dist,
      cells,
    };
  }

  function buildSearchTreeExplanation(grid, aiMod) {
    const AI = aiMod || root.Game2048AI;
    if (!AI || !Array.isArray(grid) || grid.length !== 4) return null;
    const dirs = [
      { id: 0, label: "↑", zh: "向上", en: "Up" },
      { id: 1, label: "↓", zh: "向下", en: "Down" },
      { id: 2, label: "←", zh: "向左", en: "Left" },
      { id: 3, label: "→", zh: "向右", en: "Right" },
    ];
    const baseEval = AI.analyzeBoardMetrics(grid);
    const branches = [];
    for (const d of dirs) {
      const mv = AI.simMove4(grid, d.id);
      if (!mv.moved) {
        branches.push({ dir: d.id, label: d.label, zh: d.zh, en: d.en, legal: false, expectedVal: -Infinity, gain: 0, children: [] });
        continue;
      }
      const afterEval = AI.analyzeBoardMetrics(mv.grid);
      // Sample 2-ply response branches (worst-case 4-spawn vs typical 2-spawn)
      const empties = [];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (mv.grid[r][c] === 0) empties.push([r, c]);
      const children = [];
      let expVal = mv.gained + AI.evalGeneralBoard(mv.grid);
      if (empties.length) {
        const sample = empties.slice(0, 4);
        let acc = 0;
        for (const [er, ec] of sample) {
          const g2 = mv.grid.map((row) => row.slice());
          g2[er][ec] = 2;
          let bestResp = -Infinity;
          let bestRespDir = -1;
          for (let d2 = 0; d2 < 4; d2++) {
            const m2 = AI.simMove4(g2, d2);
            if (!m2.moved) continue;
            const s2 = m2.gained + AI.evalGeneralBoard(m2.grid);
            if (s2 > bestResp) { bestResp = s2; bestRespDir = d2; }
          }
          const score2 = bestRespDir >= 0 ? bestResp : -500;
          acc += score2;
          children.push({
            spawn: `(${er + 1},${ec + 1})=2`,
            bestReply: bestRespDir >= 0 ? dirs[bestRespDir].label : "✕",
            score: Math.round(score2),
          });
        }
        expVal = mv.gained + acc / sample.length;
      }
      branches.push({
        dir: d.id,
        label: d.label,
        zh: d.zh,
        en: d.en,
        legal: true,
        expectedVal: Math.round(expVal),
        gain: mv.gained,
        deltaEmpty: afterEval.empties - baseEval.empties,
        deltaMono: Math.round(afterEval.monotonicity - baseEval.monotonicity),
        cornerSafe: afterEval.inCorner,
        children,
      });
    }
    branches.sort((a, b) => (b.legal - a.legal) || (b.expectedVal - a.expectedVal));
    return { baseEval, heatmap: computeBoardHeatmap(grid), branches };
  }

  function diagnoseFailureCauses(grid) {
    const hm = computeBoardHeatmap(grid);
    const causes = [];
    if (!hm.cornerAnchored) {
      causes.push({
        code: "corner_unanchored",
        severity: "high",
        zh: `最大块 ${hm.maxVal} 脱离角落，导致棋盘单调链断裂`,
        en: `Max tile ${hm.maxVal} drifted out of corner, breaking monotonic ordering`,
      });
    }
    if (hm.trappedCount >= 2) {
      causes.push({
        code: "trapped_small_tiles",
        severity: "high",
        zh: `发现 ${hm.trappedCount} 枚孤立小方块被大块夹死，阻塞合并通道`,
        en: `${hm.trappedCount} small tiles trapped between large tiles, blocking merges`,
      });
    }
    if (hm.emptyCount === 0 && hm.mergePairs === 0) {
      causes.push({
        code: "board_saturation",
        severity: "medium",
        zh: "空格耗尽且相邻数字奇偶错位（缺乏可合并对）",
        en: "Empty cells exhausted with checkerboard parity mismatch (0 merge pairs)",
      });
    }
    if (!causes.length) {
      causes.push({
        code: "endgame_squeeze",
        severity: "low",
        zh: "高阶残局空间压缩（建议练习蛇形排列与双方向锁边）",
        en: "Tight endgame space compression (practice snake-chain & 2-direction locking)",
      });
    }
    return { heatmap: hm, causes };
  }

  const api = {
    NTupleTDNetwork,
    getSharedNTupleNet,
    computeBoardHeatmap,
    buildSearchTreeExplanation,
    diagnoseFailureCauses,
  };
  root.Game2048NTuple = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof self !== "undefined" ? self : globalThis));
