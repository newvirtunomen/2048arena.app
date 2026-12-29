/* 2048 Arena v2.0 — Research-Grade N-Tuple Reinforcement Learning Platform:
 * - Afterstate TD(0), Exact Multi-Step Backward TD(λ), Temporal Coherence (TC) Learning
 * - 2-Stage Value Functions (Stage 0: <1024, Stage 1: >=1024)
 * - 3 Network Architectures: light_4x4 (1MB), standard_6x4 (1.5MB), pro_5tuple (9MB)
 * - 8-Fold D4 Dihedral Symmetry Sharing + Optimistic Initialization + Adaptive Learning Rate
 * - Hybrid N-Tuple + Expectimax Search
 * - Lossless Float32Array Binary Serialization + Checksum + Validation-Seed Benchmark
 * - Explainable Decision Tree (4-dir afterstates + chance probabilities + feature attribution)
 * - Structural Heatmap & Game-Over Failure Diagnosis
 */
(function (root) {
  "use strict";

  const ARCH_CONFIGS = {
    light_4x4: {
      id: "light_4x4",
      label: "Light 4×4-Tuple (1 MB)",
      patterns: [
        [0, 1, 2, 3],
        [4, 5, 6, 7],
        [0, 1, 4, 5],
        [1, 2, 5, 6],
      ],
    },
    standard_6x4: {
      id: "standard_6x4",
      label: "Standard 6×4-Tuple (1.5 MB)",
      patterns: [
        [0, 1, 2, 3], // Outer edge row
        [4, 5, 6, 7], // Inner row
        [0, 1, 4, 5], // Corner 2x2
        [1, 2, 5, 6], // Edge-center 2x2
        [0, 1, 2, 4], // Corner L-hook
        [5, 6, 9, 10], // Center 2x2
      ],
    },
    pro_5tuple: {
      id: "pro_5tuple",
      label: "Pro 2×5-Tuple + 4×4-Tuple (9 MB)",
      patterns: [
        [0, 1, 2, 4, 5], // 5-tuple corner axe (classic Matsuzaki / Jaśkowski shape)
        [1, 2, 5, 6, 9], // 5-tuple edge-inner bridge
        [0, 1, 2, 3],
        [4, 5, 6, 7],
        [0, 1, 4, 5],
        [5, 6, 9, 10],
      ],
    },
  };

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
  const ARCH_SYM_CACHE = {};

  function getArchMeta(archId) {
    const id = ARCH_CONFIGS[archId] ? archId : "standard_6x4";
    if (!ARCH_SYM_CACHE[id]) {
      const cfg = ARCH_CONFIGS[id];
      const symTuples = cfg.patterns.map((pat) =>
        SYM_MAPS.map((m) => Uint8Array.from(pat.map((idx) => m[idx])))
      );
      const tableSizes = cfg.patterns.map((pat) => 1 << (pat.length * 4));
      ARCH_SYM_CACHE[id] = { cfg, symTuples, tableSizes };
    }
    return ARCH_SYM_CACHE[id];
  }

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
      for (let c = 0; c < 4; c++) arr[r * 4 + c] = valToRank(row[c]);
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

  function spawnRank(ranks, rng, prob4 = 0.1) {
    const empties = [];
    for (let i = 0; i < 16; i++) if (ranks[i] === 0) empties.push(i);
    if (!empties.length) return false;
    const cell = empties[Math.floor(rng() * empties.length)];
    ranks[cell] = rng() < prob4 ? 2 : 1;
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

  function computeTablesChecksum(tables) {
    let h = 2166136261 >>> 0;
    for (const lut of tables) {
      const stride = Math.max(1, Math.floor(lut.length / 2048));
      for (let i = 0; i < lut.length; i += stride) {
        const q = Math.round(lut[i] * 100) | 0;
        h ^= q & 0xff;
        h = Math.imul(h, 16777619);
        h ^= (q >>> 8) & 0xff;
        h = Math.imul(h, 16777619);
      }
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  function getStageForRanks(ranks, numStages) {
    if (numStages <= 1) return 0;
    for (let i = 0; i < 16; i++) {
      if (ranks[i] >= 10) return 1; // >= 1024 enters Stage 1!
    }
    return 0;
  }

  function tupleIndex(ranks, t) {
    if (t.length === 5) {
      return ranks[t[0]] | (ranks[t[1]] << 4) | (ranks[t[2]] << 8) | (ranks[t[3]] << 12) | (ranks[t[4]] << 16);
    }
    return ranks[t[0]] | (ranks[t[1]] << 4) | (ranks[t[2]] << 8) | (ranks[t[3]] << 12);
  }

  class NTupleTDNetwork {
    constructor(opts = {}) {
      this.arch = ARCH_CONFIGS[opts.arch] ? opts.arch : "standard_6x4";
      this.stages = opts.stages === 2 ? 2 : 1;
      this.algo = ["td0", "td_lambda", "tc"].includes(opts.algo) ? opts.algo : "tc";
      this.optimisticInit = Number(opts.optimisticInit || 0);
      this.meta = getArchMeta(this.arch);
      this.numPatterns = this.meta.cfg.patterns.length;
      this.featureCount = this.numPatterns * 8;
      this.initTables();
      this.episodes = 0;
      this.bestTrainScore = 0;
      this.bestTrainTile = 2;
      this.history = [];
      this.validationSummary = null;
    }

    initTables() {
      const totalTables = this.stages * this.numPatterns;
      this.tables = [];
      const initVal = this.optimisticInit / Math.max(1, this.featureCount);
      for (let s = 0; s < this.stages; s++) {
        for (let p = 0; p < this.numPatterns; p++) {
          const arr = new Float32Array(this.meta.tableSizes[p]);
          if (initVal !== 0) arr.fill(initVal);
          this.tables.push(arr);
        }
      }
      // Temporal Coherence auxiliary tables E (signed error sum) & A (abs error sum)
      if (this.algo === "tc") {
        this.tcE = [];
        this.tcA = [];
        for (let i = 0; i < totalTables; i++) {
          this.tcE.push(new Float32Array(this.tables[i].length));
          this.tcA.push(new Float32Array(this.tables[i].length));
        }
      } else {
        this.tcE = null;
        this.tcA = null;
      }
    }

    evaluateRanks(ranks) {
      const st = getStageForRanks(ranks, this.stages);
      const base = st * this.numPatterns;
      let sum = 0;
      for (let p = 0; p < this.numPatterns; p++) {
        const lut = this.tables[base + p];
        const syms = this.meta.symTuples[p];
        for (let s = 0; s < 8; s++) {
          sum += lut[tupleIndex(ranks, syms[s])];
        }
      }
      return sum;
    }

    evaluateGrid(grid) {
      if (!Array.isArray(grid) || grid.length !== 4) return 0;
      const ranks = new Uint8Array(16);
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 4; c++) {
          const v = grid[r][c];
          ranks[r * 4 + c] = v > 1 ? Math.min(15, Math.round(Math.log2(v))) : 0;
        }
      }
      return this.evaluateRanks(ranks);
    }

    updateRanks(ranks, tdError, alpha) {
      const st = getStageForRanks(ranks, this.stages);
      const base = st * this.numPatterns;
      const baseStep = (alpha * tdError) / this.featureCount;
      const useTc = this.algo === "tc" && this.tcE && this.tcA;

      for (let p = 0; p < this.numPatterns; p++) {
        const ti = base + p;
        const lut = this.tables[ti];
        const syms = this.meta.symTuples[p];
        const eArr = useTc ? this.tcE[ti] : null;
        const aArr = useTc ? this.tcA[ti] : null;

        for (let s = 0; s < 8; s++) {
          const idx = tupleIndex(ranks, syms[s]);
          if (useTc) {
            const A = aArr[idx];
            const coh = A > 1e-6 ? Math.abs(eArr[idx]) / A : 1.0;
            lut[idx] += baseStep * Math.max(0.05, coh);
            eArr[idx] += tdError;
            aArr[idx] += Math.abs(tdError);
          } else {
            lut[idx] += baseStep;
          }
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

    findBestMove(grid, useExpectimax2Ply = true, opts = {}) {
      const ranks = gridToRanks(grid);
      const dirVals = [null, null, null, null];
      let bestDir = -1;
      let bestScore = -Infinity;
      let nodes = 0;
      const maxNodes = Number(opts.maxNodes || Infinity);

      for (let dir = 0; dir < 4; dir++) {
        const mv = simMoveRanks(ranks, dir);
        nodes++;
        if (!mv.moved) continue;
        let val;
        if (!useExpectimax2Ply || nodes >= maxNodes) {
          val = mv.reward + this.evaluateRanks(mv.ranks);
        } else {
          const empties = [];
          for (let i = 0; i < 16; i++) if (mv.ranks[i] === 0) empties.push(i);
          if (!empties.length) {
            val = mv.reward + this.evaluateRanks(mv.ranks);
          } else {
            let expSum = 0;
            const stride = empties.length > 8 ? 2 : 1;
            let count = 0;
            for (let ei = 0; ei < empties.length; ei += stride) {
              if (nodes >= maxNodes) break;
              const cell = empties[ei];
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
            val = mv.reward + (count > 0 ? expSum / count : this.evaluateRanks(mv.ranks));
          }
        }
        dirVals[dir] = Number(val.toFixed(1));
        if (val > bestScore) { bestScore = val; bestDir = dir; }
      }
      return { bestDir, score: bestScore, dirVals, nodes, depth: useExpectimax2Ply ? 2 : 1, episodes: this.episodes };
    }

    // Hybrid N-Tuple + Adaptive Depth Expectimax (Sec 7.1)
    findBestMoveHybrid(grid, opts = {}) {
      const ranks = gridToRanks(grid);
      let empties0 = 0;
      for (let i = 0; i < 16; i++) if (ranks[i] === 0) empties0++;
      const depth = Number(opts.fixedDepth || (empties0 <= 4 ? 3 : 2));
      const maxNodes = Number(opts.maxNodes || 12000);
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      const deadline = t0 + Number(opts.timeBudgetMs || 35);
      let nodes = 0;

      const chanceEval = (rks, d, cumProb) => {
        nodes++;
        if (d <= 0 || cumProb < 0.01 || nodes >= maxNodes || ((nodes & 127) === 0 && (typeof performance !== "undefined" ? performance.now() : Date.now()) > deadline)) {
          return this.evaluateRanks(rks);
        }
        const emp = [];
        for (let i = 0; i < 16; i++) if (rks[i] === 0) emp.push(i);
        if (!emp.length) return this.evaluateRanks(rks);
        const stride = (d >= 2 && emp.length > 5) ? 2 : 1;
        let acc = 0, cnt = 0;
        const pCell = cumProb / emp.length;
        for (let ei = 0; ei < emp.length; ei += stride) {
          const c = emp[ei];
          rks[c] = 1;
          const v2 = maxEval(rks, d - 1, pCell * 0.9);
          rks[c] = 2;
          const v4 = (pCell * 0.1 >= 0.01 && nodes < maxNodes) ? maxEval(rks, d - 1, pCell * 0.1) : this.evaluateRanks(rks);
          rks[c] = 0;
          acc += 0.9 * v2 + 0.1 * v4;
          cnt++;
        }
        return cnt > 0 ? acc / cnt : this.evaluateRanks(rks);
      };

      const maxEval = (rks, d, cumProb) => {
        nodes++;
        let best = -Infinity, any = false;
        for (let dir = 0; dir < 4; dir++) {
          const mv = simMoveRanks(rks, dir);
          if (!mv.moved) continue;
          any = true;
          const v = mv.reward + (d <= 0 ? this.evaluateRanks(mv.ranks) : chanceEval(mv.ranks, d, cumProb));
          if (v > best) best = v;
        }
        return any ? best : 0;
      };

      let bestDir = -1, bestScore = -Infinity;
      const dirVals = [null, null, null, null];
      for (let dir = 0; dir < 4; dir++) {
        const mv = simMoveRanks(ranks, dir);
        nodes++;
        if (!mv.moved) continue;
        const val = mv.reward + chanceEval(mv.ranks, depth - 1, 1.0);
        dirVals[dir] = Number(val.toFixed(1));
        if (val > bestScore) { bestScore = val; bestDir = dir; }
      }
      return { bestDir, score: bestScore, dirVals, nodes, depth, episodes: this.episodes };
    }

    /**
     * Train episodes using TD(0), Exact Multi-Step Backward TD(λ), or Temporal Coherence Learning.
     * Supports pause/cancel via `opts.shouldCancel()`, validation-seed checkpoints, and adaptive alpha.
     */
    trainEpisodes(count = 200, alpha = 0.1, seed = "ntuple-v2", onProgress = null, opts = {}) {
      const rng = mulberry32(`${seed}::ep${this.episodes}`);
      const nEp = Math.max(1, Math.min(25000, Number(count) || 200));
      const baseAlpha = Math.max(0.002, Math.min(0.4, Number(alpha) || 0.1));
      const algo = opts.algo || this.algo;
      const lambda = Math.max(0, Math.min(0.92, Number(opts.lambda ?? (algo === "td_lambda" ? 0.5 : 0))));
      const shouldCancel = typeof opts.shouldCancel === "function" ? opts.shouldCancel : null;
      const batchSize = Math.max(10, Math.min(200, Math.floor(nEp / 10) || 10));

      let batchScoreSum = 0;
      let batchMaxTile = 2;
      let batchTdAbs = 0;
      let batchSteps = 0;
      let completedEps = 0;
      let cancelled = false;
      const curve = [];

      for (let ep = 1; ep <= nEp; ep++) {
        if (shouldCancel && shouldCancel()) {
          cancelled = true;
          break;
        }
        const board = new Uint8Array(16);
        spawnRank(board, rng);
        spawnRank(board, rng);
        let cur = board;
        let epScore = 0;
        const curAlpha = this.algo === "tc" ? baseAlpha : baseAlpha * (1 - 0.35 * (ep / nEp));

        // Record episode trajectory of (afterstate, nextReward) for exact backward TD(0)/TD(λ)/TC updates
        const trajAfter = [];
        const trajReward = [];

        for (let step = 0; step < 6000; step++) {
          const act = this.selectActionRanks(cur);
          if (act.bestDir < 0) break;
          epScore += act.bestReward;
          trajAfter.push(act.bestAfter);
          trajReward.push(act.bestReward);
          cur = new Uint8Array(act.bestAfter);
          spawnRank(cur, rng);
        }

        // Backward sweep over afterstates (exact TD(0) when lambda=0; exact TD(λ) return when lambda>0!)
        if (trajAfter.length > 0) {
          let nextVal = 0;
          let gLambda = 0;
          for (let t = trajAfter.length - 1; t >= 0; t--) {
            const after = trajAfter[t];
            const vCur = this.evaluateRanks(after);
            let target;
            if (t === trajAfter.length - 1) {
              target = 0; // terminal afterstate transitions directly to game over
              gLambda = 0;
            } else {
              const rNext = trajReward[t + 1];
              const td1Target = rNext + nextVal;
              if (lambda > 0) {
                gLambda = rNext + (1 - lambda) * nextVal + lambda * gLambda;
                target = gLambda;
              } else {
                target = td1Target;
              }
            }
            const tdErr = target - vCur;
            this.updateRanks(after, tdErr, curAlpha);
            nextVal = this.evaluateRanks(after);
            batchTdAbs += Math.abs(tdErr);
            batchSteps++;
          }
        }

        let maxR = 1;
        for (let i = 0; i < 16; i++) if (cur[i] > maxR) maxR = cur[i];
        const maxTile = 1 << maxR;
        this.episodes++;
        completedEps++;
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
          if (this.history.length > 120) this.history = this.history.slice(-120);
          if (typeof onProgress === "function") onProgress(pt, ep, nEp);
          batchScoreSum = 0;
          batchMaxTile = 2;
          batchTdAbs = 0;
          batchSteps = 0;
        }
      }

      return {
        episodes: this.episodes,
        completedEps,
        cancelled,
        arch: this.arch,
        algo: this.algo,
        stages: this.stages,
        bestTrainScore: this.bestTrainScore,
        bestTrainTile: this.bestTrainTile,
        curve,
      };
    }

    // Independent Validation-Seed Evaluation (Sec 7.2 — strictly separate from training seeds!)
    evaluateValidation(valSeeds = null, use2Ply = false, maxMoves = 3500) {
      const seeds = Array.isArray(valSeeds) && valSeeds.length
        ? valSeeds
        : Array.from({ length: 10 }, (_, i) => `val-holdout-${i + 1}`);
      const scores = [];
      const tiles = [];
      const movesArr = [];
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();

      for (const sd of seeds) {
        const rng = mulberry32(sd);
        const board = new Uint8Array(16);
        spawnRank(board, rng);
        spawnRank(board, rng);
        let sc = 0, mv = 0;
        while (mv < maxMoves) {
          let chosenDir = -1;
          if (!use2Ply) {
            const a = this.selectActionRanks(board);
            chosenDir = a.bestDir;
          } else {
            const g = [[0,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]];
            for (let i = 0; i < 16; i++) g[i >> 2][i & 3] = board[i] ? (1 << board[i]) : 0;
            chosenDir = this.findBestMove(g, true).bestDir;
          }
          if (chosenDir < 0) break;
          const res = simMoveRanks(board, chosenDir);
          if (!res.moved) break;
          for (let i = 0; i < 16; i++) board[i] = res.ranks[i];
          spawnRank(board, rng);
          sc += res.reward;
          mv++;
        }
        let maxR = 1;
        for (let i = 0; i < 16; i++) if (board[i] > maxR) maxR = board[i];
        scores.push(sc);
        tiles.push(1 << maxR);
        movesArr.push(mv);
      }

      const sorted = scores.slice().sort((a, b) => a - b);
      const n = scores.length;
      const avg = Math.round(scores.reduce((a, b) => a + b, 0) / n);
      const median = n % 2 ? sorted[Math.floor(n / 2)] : Math.round((sorted[n / 2 - 1] + sorted[n / 2]) / 2);
      const variance = scores.reduce((acc, s) => acc + (s - avg) ** 2, 0) / Math.max(1, n);
      const pct = (thr) => Math.round((tiles.filter((v) => v >= thr).length / n) * 100);
      const summary = {
        seedsCount: n,
        use2Ply,
        avgScore: avg,
        medianScore: median,
        stdScore: Math.round(Math.sqrt(variance)),
        maxScore: Math.max(...scores),
        maxTile: Math.max(...tiles),
        rate512: pct(512),
        rate1024: pct(1024),
        rate2048: pct(2048),
        rate4096: pct(4096),
        avgMoves: Math.round(movesArr.reduce((a, b) => a + b, 0) / n),
        elapsedMs: Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0),
      };
      this.validationSummary = summary;
      return summary;
    }

    // Lossless Full-Weight Export/Import (Sec 7.2 — zero truncation!)
    exportLosslessBundle(id = "", name = "") {
      const checksum = computeTablesChecksum(this.tables);
      return {
        id: id || `nt_${this.arch}_${this.algo}_ep${this.episodes}`,
        name: name || `${ARCH_CONFIGS[this.arch].label} · ${this.algo.toUpperCase()} (${this.episodes} ep)`,
        format: "arena2048-ntuple-lossless-v2",
        arch: this.arch,
        algo: this.algo,
        stages: this.stages,
        episodes: this.episodes,
        bestTrainScore: this.bestTrainScore,
        bestTrainTile: this.bestTrainTile,
        validationSummary: this.validationSummary,
        history: this.history.slice(-120),
        checksum,
        tables: this.tables.map((t) => new Float32Array(t)),
        auxTables: this.tcE && this.tcA
          ? this.tcE.map((t) => new Float32Array(t)).concat(this.tcA.map((t) => new Float32Array(t)))
          : null,
      };
    }

    importLosslessBundle(bundle) {
      if (!bundle || bundle.format !== "arena2048-ntuple-lossless-v2") return { ok: false, error: "Unsupported model format" };
      if (!ARCH_CONFIGS[bundle.arch]) return { ok: false, error: `Unknown architecture: ${bundle.arch}` };
      const meta = getArchMeta(bundle.arch);
      const stages = bundle.stages === 2 ? 2 : 1;
      const expectedTables = stages * meta.cfg.patterns.length;
      if (!Array.isArray(bundle.tables) || bundle.tables.length !== expectedTables) {
        return { ok: false, error: `Table count mismatch: expected ${expectedTables}` };
      }
      // Security & integrity check: verify exact lengths, finite values, and checksum
      let totalBytes = 0;
      const loaded = [];
      for (let i = 0; i < expectedTables; i++) {
        const expectedLen = meta.tableSizes[i % meta.cfg.patterns.length];
        const raw = bundle.tables[i];
        const arr = raw instanceof Float32Array ? new Float32Array(raw) : Float32Array.from(raw || []);
        if (arr.length !== expectedLen) return { ok: false, error: `Table ${i} size mismatch` };
        totalBytes += arr.byteLength;
        if (totalBytes > 32 * 1024 * 1024) return { ok: false, error: "Model exceeds 32MB safety cap" };
        for (let k = 0; k < arr.length; k++) {
          if (!Number.isFinite(arr[k])) arr[k] = 0;
        }
        loaded.push(arr);
      }
      const actualCksum = computeTablesChecksum(loaded);
      if (bundle.checksum && bundle.checksum !== actualCksum) {
        return { ok: false, error: `Checksum mismatch (${actualCksum} != ${bundle.checksum})` };
      }

      this.arch = bundle.arch;
      this.stages = stages;
      this.algo = ["td0", "td_lambda", "tc"].includes(bundle.algo) ? bundle.algo : "tc";
      this.meta = meta;
      this.numPatterns = meta.cfg.patterns.length;
      this.featureCount = this.numPatterns * 8;
      this.tables = loaded;
      this.episodes = Math.max(0, Number(bundle.episodes) || 0);
      this.bestTrainScore = Math.max(0, Number(bundle.bestTrainScore) || 0);
      this.bestTrainTile = Math.max(2, Number(bundle.bestTrainTile) || 2);
      this.history = Array.isArray(bundle.history) ? bundle.history.slice(-120) : [];
      this.validationSummary = bundle.validationSummary || null;
      if (this.algo === "tc" && Array.isArray(bundle.auxTables) && bundle.auxTables.length === expectedTables * 2) {
        this.tcE = bundle.auxTables.slice(0, expectedTables).map((t) => new Float32Array(t));
        this.tcA = bundle.auxTables.slice(expectedTables).map((t) => new Float32Array(t));
      } else if (this.algo === "tc") {
        this.tcE = loaded.map((t) => new Float32Array(t.length));
        this.tcA = loaded.map((t) => new Float32Array(t.length));
      } else {
        this.tcE = null;
        this.tcA = null;
      }
      return { ok: true, checksum: actualCksum };
    }

    // Lightweight sparse share format (backward compatible with v1 + extended to v2 archs)
    exportSparseWeights(maxEntriesPerTable = 2500) {
      const cap = Math.max(100, Math.min(20000, Number(maxEntriesPerTable) || 2500));
      const tables = this.tables.map((lut) => {
        const pairs = [];
        for (let i = 0; i < lut.length; i++) {
          const v = lut[i];
          if (Math.abs(v) > 0.05) pairs.push([i, Math.round(v * 10) / 10]);
        }
        pairs.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
        return pairs.slice(0, cap);
      });
      return {
        format: this.arch === "light_4x4" && this.stages === 1 ? "arena2048-ntuple-v1" : "arena2048-ntuple-sparse-v2",
        arch: this.arch,
        algo: this.algo,
        stages: this.stages,
        episodes: this.episodes,
        bestTrainScore: this.bestTrainScore,
        bestTrainTile: this.bestTrainTile,
        validationSummary: this.validationSummary,
        tables,
      };
    }

    importSparseWeights(obj) {
      if (!obj || !Array.isArray(obj.tables)) return false;
      if (obj.format === "arena2048-ntuple-v1" && obj.tables.length === 4) {
        this.arch = "light_4x4";
        this.stages = 1;
        this.meta = getArchMeta("light_4x4");
        this.numPatterns = 4;
        this.featureCount = 32;
        this.initTables();
      } else if (obj.format === "arena2048-ntuple-sparse-v2" && ARCH_CONFIGS[obj.arch]) {
        this.arch = obj.arch;
        this.stages = obj.stages === 2 ? 2 : 1;
        this.algo = ["td0", "td_lambda", "tc"].includes(obj.algo) ? obj.algo : "tc";
        this.meta = getArchMeta(this.arch);
        this.numPatterns = this.meta.cfg.patterns.length;
        this.featureCount = this.numPatterns * 8;
        if (obj.tables.length !== this.stages * this.numPatterns) return false;
        this.initTables();
      } else {
        return false;
      }

      for (let p = 0; p < this.tables.length; p++) {
        this.tables[p].fill(0);
        const pairs = obj.tables[p];
        if (!Array.isArray(pairs)) continue;
        const maxLen = this.tables[p].length;
        for (const pair of pairs) {
          if (Array.isArray(pair) && pair.length >= 2) {
            const idx = Number(pair[0]) | 0;
            const val = Number(pair[1]);
            if (idx >= 0 && idx < maxLen && Number.isFinite(val)) this.tables[p][idx] = val;
          }
        }
      }
      this.episodes = Math.max(0, Number(obj.episodes) || 0);
      this.bestTrainScore = Math.max(0, Number(obj.bestTrainScore) || 0);
      this.bestTrainTile = Math.max(2, Number(obj.bestTrainTile) || 2);
      this.validationSummary = obj.validationSummary || null;
      return true;
    }
  }

  let sharedNet = null;
  function getSharedNTupleNet(autoWarm = true) {
    if (!sharedNet) {
      sharedNet = new NTupleTDNetwork({ arch: "standard_6x4", algo: "tc", stages: 1 });
      // Auto-load official pre-trained weights if bundled
      if (root.ARENA_NTUPLE_PRETRAINED && sharedNet.importSparseWeights(root.ARENA_NTUPLE_PRETRAINED)) {
        return sharedNet;
      }
    }
    if (autoWarm && sharedNet.episodes === 0) {
      sharedNet.trainEpisodes(160, 0.12, "arena-warm-tc-v2");
    }
    return sharedNet;
  }

  function setSharedNTupleNet(net) {
    if (net instanceof NTupleTDNetwork) sharedNet = net;
  }

  // =========================================================
  // BOARD STRUCTURAL HEATMAP, SEARCH TREE & FAILURE DIAGNOSIS
  // =========================================================
  function computeBoardHeatmap(grid) {
    const n = Array.isArray(grid) ? grid.length : 4;
    let maxVal = 0, emptyCount = 0;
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
    let trappedCount = 0, mergePairs = 0;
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

        let tag = "neutral", heat = 0.35;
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
        branches.push({ dir: d.id, label: d.label, zh: d.zh, en: d.en, legal: false, expectedVal: -Infinity, gain: 0, children: [], afterstate: null, features: null });
        continue;
      }
      const afterEval = AI.analyzeBoardMetrics(mv.grid);
      const features = AI.computeFeatureContributions ? AI.computeFeatureContributions(mv.grid, AI.DEFAULT_AI_DNA) : null;
      const empties = [];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (mv.grid[r][c] === 0) empties.push([r, c]);
      const children = [];
      let expVal = mv.gained + AI.evalGeneralBoard(mv.grid);
      if (empties.length) {
        const sample = empties.slice(0, 4);
        let acc = 0;
        const cellProb = 1 / empties.length;
        for (const [er, ec] of sample) {
          const g2 = mv.grid.map((row) => row.slice());
          g2[er][ec] = 2;
          let bestResp = -Infinity, bestRespDir = -1;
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
            probPct: Number((cellProb * 90).toFixed(1)),
            bestReply: bestRespDir >= 0 ? dirs[bestRespDir].label : "✕",
            score: Math.round(score2),
          });
        }
        expVal = mv.gained + acc / sample.length;
      }
      const riskScore = Math.max(0, Math.min(100,
        (afterEval.empties <= 1 ? 55 : afterEval.empties <= 3 ? 30 : 5) +
        (afterEval.inCorner ? 0 : 30) +
        Math.max(0, 20 - Math.round(afterEval.monotonicity * 0.2))
      ));
      branches.push({
        dir: d.id,
        label: d.label,
        zh: d.zh,
        en: d.en,
        legal: true,
        epistemic: "search_estimate",
        expectedVal: Math.round(expVal),
        gain: mv.gained,
        afterstate: mv.grid,
        deltaEmpty: afterEval.empties - baseEval.empties,
        deltaMono: Math.round(afterEval.monotonicity - baseEval.monotonicity),
        deltaSmooth: Math.round(afterEval.smoothness - baseEval.smoothness),
        cornerSafe: afterEval.inCorner,
        riskScore,
        features,
        children,
      });
    }
    branches.sort((a, b) => (b.legal - a.legal) || (b.expectedVal - a.expectedVal));
    const multiAlgo = AI.compareAlgosOnPosition ? AI.compareAlgosOnPosition(grid) : [];
    return { baseEval, heatmap: computeBoardHeatmap(grid), branches, multiAlgo, epistemic: "search_estimate" };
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
    ARCH_CONFIGS,
    NTupleTDNetwork,
    getSharedNTupleNet,
    setSharedNTupleNet,
    computeTablesChecksum,
    computeBoardHeatmap,
    buildSearchTreeExplanation,
    diagnoseFailureCauses,
  };
  root.Game2048NTuple = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof self !== "undefined" ? self : globalThis));
