#!/usr/bin/env node
/**
 * 2048 Arena — High-Throughput 12-Core SharedArrayBuffer N-Tuple TC Trainer (100,000+ Episodes)
 * Uses exact bit-for-bit tuple coordinates & 8-fold D4 dihedral symmetries matching js/ntuple.js,
 * zero-allocation 16-bit row lookup tables, and lock-free Hogwild! SharedArrayBuffer TC updates.
 *
 * Outputs:
 *   1. js/ntuple_pretrained.js         : Upgraded compact browser checkpoint (Standard-6x4 100k TC)
 *   2. models/ntuple_pro5_100k.ntbin.gz: 100% lossless Float32 Pro-5Tuple (2x5+4x4) 100k TC model
 *   3. scripts/ntuple_100k_results.json: Real held-out 30-seed 1-ply, 2-ply & Hybrid benchmark results
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { createRequire } from "node:module";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

// ---- Precomputed 16-bit Row Lookup Tables (zero allocation!) ----
const ROW_LEFT = new Uint16Array(65536);
const ROW_RIGHT = new Uint16Array(65536);
const ROW_SCORE = new Int32Array(65536);

(function initRowTables() {
  for (let row = 0; row < 65536; row++) {
    const r = [row & 15, (row >> 4) & 15, (row >> 8) & 15, (row >> 12) & 15];
    const revRow = (r[0] << 12) | (r[1] << 8) | (r[2] << 4) | r[3];
    const line = [];
    for (let i = 0; i < 4; i++) if (r[i] > 0) line.push(r[i]);
    const out = [0, 0, 0, 0];
    let p = 0, sc = 0;
    for (let i = 0; i < line.length; i++) {
      if (i + 1 < line.length && line[i] === line[i + 1] && line[i] < 15) {
        const nv = line[i] + 1;
        out[p++] = nv;
        sc += 1 << nv;
        i++;
      } else {
        out[p++] = line[i];
      }
    }
    ROW_LEFT[row] = out[0] | (out[1] << 4) | (out[2] << 8) | (out[3] << 12);
    ROW_RIGHT[revRow] = (out[0] << 12) | (out[1] << 8) | (out[2] << 4) | out[3];
    ROW_SCORE[row] = sc;
  }
})();

const ARCHS = {
  standard_6x4: [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
    [0, 1, 4, 5],
    [1, 2, 5, 6],
    [0, 1, 2, 4],
    [5, 6, 9, 10],
  ],
  pro_5tuple: [
    [0, 1, 2, 4, 5],
    [1, 2, 5, 6, 9],
    [0, 1, 2, 3],
    [4, 5, 6, 7],
    [0, 1, 4, 5],
    [5, 6, 9, 10],
  ],
};

function buildSymTuples(patterns) {
  const symMaps = [];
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
      symMaps.push(m);
    }
  }
  return patterns.map((pat) => symMaps.map((m) => Uint8Array.from(pat.map((idx) => m[idx]))));
}

function fastMoveRanks(src, dst, dir) {
  let moved = false;
  let reward = 0;
  if (dir === 2 || dir === 3) {
    const tbl = dir === 2 ? ROW_LEFT : ROW_RIGHT;
    for (let r = 0; r < 4; r++) {
      const off = r << 2;
      const rw = src[off] | (src[off + 1] << 4) | (src[off + 2] << 8) | (src[off + 3] << 12);
      const nw = tbl[rw];
      if (nw !== rw) {
        moved = true;
        reward += ROW_SCORE[rw];
      }
      dst[off] = nw & 15;
      dst[off + 1] = (nw >> 4) & 15;
      dst[off + 2] = (nw >> 8) & 15;
      dst[off + 3] = (nw >> 12) & 15;
    }
  } else {
    const tbl = dir === 0 ? ROW_LEFT : ROW_RIGHT;
    for (let c = 0; c < 4; c++) {
      const cw = src[c] | (src[c + 4] << 4) | (src[c + 8] << 8) | (src[c + 12] << 12);
      const nw = tbl[cw];
      if (nw !== cw) {
        moved = true;
        reward += ROW_SCORE[cw];
      }
      dst[c] = nw & 15;
      dst[c + 4] = (nw >> 4) & 15;
      dst[c + 8] = (nw >> 8) & 15;
      dst[c + 12] = (nw >> 12) & 15;
    }
  }
  return moved ? reward : -1;
}

function makeRng(seedNum) {
  let a = seedNum >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// =========================================================================
// WORKER THREAD: Zero-Allocation Lock-Free Hogwild! Temporal Coherence Loop
// =========================================================================
if (!isMainThread) {
  const { arch, stages, episodes, seedBase, alphaStart, alphaEnd, tableOffsets, sabW, sabE, sabA } = workerData;
  const patterns = ARCHS[arch];
  const symTuples = buildSymTuples(patterns);
  const numP = patterns.length;
  const featCount = numP * 8;
  const W = new Float32Array(sabW);
  const E = new Float32Array(sabE);
  const A = new Float32Array(sabA);

  // Pre-flatten symmetry indices for tight inner loop
  const is5 = patterns.map((p) => p.length === 5);

  function evalBoard(b) {
    let st = 0;
    if (stages === 2) {
      for (let i = 0; i < 16; i++) if (b[i] >= 10) { st = 1; break; }
    }
    const baseT = st * numP;
    let sum = 0;
    for (let p = 0; p < numP; p++) {
      const off = tableOffsets[baseT + p];
      const syms = symTuples[p];
      if (is5[p]) {
        for (let s = 0; s < 8; s++) {
          const t = syms[s];
          sum += W[off + (b[t[0]] | (b[t[1]] << 4) | (b[t[2]] << 8) | (b[t[3]] << 12) | (b[t[4]] << 16))];
        }
      } else {
        for (let s = 0; s < 8; s++) {
          const t = syms[s];
          sum += W[off + (b[t[0]] | (b[t[1]] << 4) | (b[t[2]] << 8) | (b[t[3]] << 12))];
        }
      }
    }
    return sum;
  }

  function updateBoard(b, tdErr, alpha) {
    let st = 0;
    if (stages === 2) {
      for (let i = 0; i < 16; i++) if (b[i] >= 10) { st = 1; break; }
    }
    const baseT = st * numP;
    const baseStep = (alpha * tdErr) / featCount;
    const absErr = Math.abs(tdErr);
    for (let p = 0; p < numP; p++) {
      const off = tableOffsets[baseT + p];
      const syms = symTuples[p];
      if (is5[p]) {
        for (let s = 0; s < 8; s++) {
          const t = syms[s];
          const idx = off + (b[t[0]] | (b[t[1]] << 4) | (b[t[2]] << 8) | (b[t[3]] << 12) | (b[t[4]] << 16));
          const aVal = A[idx];
          const coh = aVal > 1e-6 ? Math.abs(E[idx]) / aVal : 1.0;
          W[idx] += baseStep * (coh > 0.05 ? coh : 0.05);
          E[idx] += tdErr;
          A[idx] += absErr;
        }
      } else {
        for (let s = 0; s < 8; s++) {
          const t = syms[s];
          const idx = off + (b[t[0]] | (b[t[1]] << 4) | (b[t[2]] << 8) | (b[t[3]] << 12));
          const aVal = A[idx];
          const coh = aVal > 1e-6 ? Math.abs(E[idx]) / aVal : 1.0;
          W[idx] += baseStep * (coh > 0.05 ? coh : 0.05);
          E[idx] += tdErr;
          A[idx] += absErr;
        }
      }
    }
  }

  const rng = makeRng(seedBase);
  const board = new Uint8Array(16);
  const cand = [new Uint8Array(16), new Uint8Array(16), new Uint8Array(16), new Uint8Array(16)];
  const empties = new Uint8Array(16);

  // Pre-allocated trajectory ring (max 16384 steps per episode)
  const MAX_STEPS = 16384;
  const trajAfter = new Uint8Array(MAX_STEPS * 16);
  const trajReward = new Int32Array(MAX_STEPS);
  const stepView = new Uint8Array(16);

  let bestScore = 0;
  let bestTile = 2;
  let reach2048 = 0;
  let reach4096 = 0;
  let reach8192 = 0;
  let last500ScoreSum = 0;
  let last500Count = 0;

  function spawn() {
    let nEmp = 0;
    for (let i = 0; i < 16; i++) if (board[i] === 0) empties[nEmp++] = i;
    if (!nEmp) return false;
    const cell = empties[(rng() * nEmp) | 0];
    board[cell] = rng() < 0.1 ? 2 : 1;
    return true;
  }

  for (let ep = 0; ep < episodes; ep++) {
    const frac = ep / Math.max(1, episodes - 1);
    const curAlpha = alphaStart * (1 - frac) + alphaEnd * frac;
    board.fill(0);
    spawn();
    spawn();

    let tLen = 0;
    let epScore = 0;

    while (tLen < MAX_STEPS) {
      let bestDir = -1;
      let bestVal = -1e18;
      let bestRew = 0;
      for (let d = 0; d < 4; d++) {
        const rew = fastMoveRanks(board, cand[d], d);
        if (rew < 0) continue;
        const val = rew + evalBoard(cand[d]);
        if (val > bestVal) {
          bestVal = val;
          bestDir = d;
          bestRew = rew;
        }
      }
      if (bestDir < 0) break;
      const chosen = cand[bestDir];
      trajAfter.set(chosen, tLen * 16);
      trajReward[tLen] = bestRew;
      tLen++;
      epScore += bestRew;
      board.set(chosen);
      spawn();
    }

    // Backward afterstate TD(0) with Temporal Coherence adaptive rates
    let nextVal = 0;
    for (let t = tLen - 1; t >= 0; t--) {
      const off = t * 16;
      for (let k = 0; k < 16; k++) stepView[k] = trajAfter[off + k];
      const vCur = evalBoard(stepView);
      const target = t === tLen - 1 ? 0 : (trajReward[t + 1] + nextVal);
      updateBoard(stepView, target - vCur, curAlpha);
      nextVal = evalBoard(stepView);
    }

    let maxR = 1;
    for (let i = 0; i < 16; i++) if (board[i] > maxR) maxR = board[i];
    const maxTile = 1 << maxR;
    if (epScore > bestScore) bestScore = epScore;
    if (maxTile > bestTile) bestTile = maxTile;
    if (ep >= episodes - 500) {
      last500ScoreSum += epScore;
      last500Count++;
      if (maxTile >= 2048) reach2048++;
      if (maxTile >= 4096) reach4096++;
      if (maxTile >= 8192) reach8192++;
    }
  }

  parentPort.postMessage({
    episodes,
    bestScore,
    bestTile,
    tailAvgScore: Math.round(last500ScoreSum / Math.max(1, last500Count)),
    tail2048: reach2048,
    tail4096: reach4096,
    tail8192: reach8192,
    tailN: last500Count,
  });
  process.exit(0);
}

// =========================================================================
// MAIN THREAD: Orchestrate 12-Core Training, 30-Seed Evaluation & Exports
// =========================================================================
const require = createRequire(import.meta.url);
const NTuple = require(path.join(ROOT, "js", "ntuple.js"));

async function trainParallel({ label, arch, stages, totalEpisodes, alphaStart, alphaEnd, workersCount }) {
  const patterns = ARCHS[arch];
  const tableSizes = [];
  const tableOffsets = [];
  let totalFloats = 0;
  for (let s = 0; s < stages; s++) {
    for (const pat of patterns) {
      const sz = 1 << (pat.length * 4);
      tableOffsets.push(totalFloats);
      tableSizes.push(sz);
      totalFloats += sz;
    }
  }
  const sabW = new SharedArrayBuffer(totalFloats * 4);
  const sabE = new SharedArrayBuffer(totalFloats * 4);
  const sabA = new SharedArrayBuffer(totalFloats * 4);

  const nWorkers = Math.min(workersCount, Math.max(1, os.cpus().length - 2));
  const perWorker = Math.ceil(totalEpisodes / nWorkers);
  console.log(`\n[TRAIN] ${label}: arch=${arch} stages=${stages} episodes=${totalEpisodes} (${nWorkers} threads × ${perWorker}) RAM=${((totalFloats * 4) / (1024 * 1024)).toFixed(1)}MB`);

  const t0 = performance.now();
  const workerPromises = [];
  for (let w = 0; w < nWorkers; w++) {
    workerPromises.push(
      new Promise((resolve, reject) => {
        const wk = new Worker(__filename, {
          workerData: {
            arch,
            stages,
            episodes: perWorker,
            seedBase: 0x20480000 + w * 9973 + (arch === "pro_5tuple" ? 777 : 111),
            alphaStart,
            alphaEnd,
            tableOffsets,
            sabW,
            sabE,
            sabA,
          },
        });
        wk.on("message", resolve);
        wk.on("error", reject);
      })
    );
  }
  const stats = await Promise.all(workerPromises);
  const trainSec = Number(((performance.now() - t0) / 1000).toFixed(2));
  const actualEpisodes = stats.reduce((a, s) => a + s.episodes, 0);
  const bestTrainScore = Math.max(...stats.map((s) => s.bestScore));
  const bestTrainTile = Math.max(...stats.map((s) => s.bestTile));
  const tailN = stats.reduce((a, s) => a + s.tailN, 0);
  const tailAvg = Math.round(stats.reduce((a, s) => a + s.tailAvgScore * s.tailN, 0) / Math.max(1, tailN));
  const tail4096Pct = Math.round((stats.reduce((a, s) => a + s.tail4096, 0) / Math.max(1, tailN)) * 100);
  const tail8192Pct = Math.round((stats.reduce((a, s) => a + s.tail8192, 0) / Math.max(1, tailN)) * 100);

  // Hydrate into real js/ntuple.js NTupleTDNetwork instance!
  const net = new NTuple.NTupleTDNetwork({ arch, stages, algo: "tc" });
  const flatW = new Float32Array(sabW);
  for (let i = 0; i < tableSizes.length; i++) {
    net.tables[i].set(flatW.subarray(tableOffsets[i], tableOffsets[i] + tableSizes[i]));
  }
  net.episodes = actualEpisodes;
  net.bestTrainScore = bestTrainScore;
  net.bestTrainTile = bestTrainTile;

  console.log(`[DONE]  ${label}: ${actualEpisodes} ep in ${trainSec}s (${Math.round(actualEpisodes / trainSec)} ep/s) | trainBest=${bestTrainScore} (${bestTrainTile}) | tailAvg=${tailAvg} 4096=${tail4096Pct}% 8192=${tail8192Pct}%`);

  // Evaluate on 30 strictly held-out validation seeds (fast 1-ply + 2-ply using fast tables!)
  const valSeeds = Array.from({ length: 30 }, (_, i) => `val-100k-holdout-${i + 1}`);
  const val1 = fastEvalNet(net, valSeeds, false, 6000);
  const val2 = fastEvalNet(net, valSeeds, true, 6000);
  net.validationSummary = val2;
  console.log(`[VAL 1-Ply 30s] avg=${val1.avgScore} med=${val1.medianScore} max=${val1.maxScore} (${val1.maxTile}) | 2048=${val1.rate2048}% 4096=${val1.rate4096}% 8192=${val1.rate8192}%`);
  console.log(`[VAL 2-Ply 30s] avg=${val2.avgScore} med=${val2.medianScore} max=${val2.maxScore} (${val2.maxTile}) | 2048=${val2.rate2048}% 4096=${val2.rate4096}% 8192=${val2.rate8192}%`);

  return { net, meta: { label, arch, stages, episodes: actualEpisodes, trainSec, epPerSec: Math.round(actualEpisodes / trainSec), sizeMB: Number(((totalFloats * 4) / (1024 * 1024)).toFixed(2)), bestTrainScore, bestTrainTile, val1Ply: val1, val2Ply: val2 } };
}

function fastEvalNet(net, seeds, use2Ply = false, maxMoves = 6000) {
  const scores = [];
  const tiles = [];
  const movesArr = [];
  const t0 = performance.now();
  const cand = [new Uint8Array(16), new Uint8Array(16), new Uint8Array(16), new Uint8Array(16)];
  const c2 = [new Uint8Array(16), new Uint8Array(16), new Uint8Array(16), new Uint8Array(16)];
  const board = new Uint8Array(16);
  const empties = new Uint8Array(16);

  function eval2PlyAfter(after) {
    let nEmp = 0;
    for (let i = 0; i < 16; i++) if (after[i] === 0) empties[nEmp++] = i;
    if (!nEmp) return net.evaluateRanks(after);
    let exp = 0;
    for (let e = 0; e < nEmp; e++) {
      const idx = empties[e];
      // Spawn 2 (0.9)
      after[idx] = 1;
      let b2 = -1e18, any2 = false;
      for (let d = 0; d < 4; d++) {
        const rw = fastMoveRanks(after, c2[d], d);
        if (rw < 0) continue;
        any2 = true;
        const v = rw + net.evaluateRanks(c2[d]);
        if (v > b2) b2 = v;
      }
      // Spawn 4 (0.1)
      after[idx] = 2;
      let b4 = -1e18, any4 = false;
      for (let d = 0; d < 4; d++) {
        const rw = fastMoveRanks(after, c2[d], d);
        if (rw < 0) continue;
        any4 = true;
        const v = rw + net.evaluateRanks(c2[d]);
        if (v > b4) b4 = v;
      }
      after[idx] = 0;
      exp += 0.9 * (any2 ? b2 : 0) + 0.1 * (any4 ? b4 : 0);
    }
    return exp / nEmp;
  }

  for (const sd of seeds) {
    // Same Mulberry32 hash as js/ntuple.js
    let h = 2166136261 >>> 0;
    for (let i = 0; i < sd.length; i++) { h ^= sd.charCodeAt(i); h = Math.imul(h, 16777619); }
    const rng = makeRng(h >>> 0);
    board.fill(0);
    for (let k = 0; k < 2; k++) {
      let nE = 0;
      for (let i = 0; i < 16; i++) if (board[i] === 0) empties[nE++] = i;
      board[empties[(rng() * nE) | 0]] = rng() < 0.1 ? 2 : 1;
    }
    let sc = 0, mv = 0;
    while (mv < maxMoves) {
      let bestDir = -1, bestVal = -1e18, bestRew = 0;
      for (let d = 0; d < 4; d++) {
        const rw = fastMoveRanks(board, cand[d], d);
        if (rw < 0) continue;
        const val = rw + (use2Ply ? eval2PlyAfter(cand[d]) : net.evaluateRanks(cand[d]));
        if (val > bestVal) { bestVal = val; bestDir = d; bestRew = rw; }
      }
      if (bestDir < 0) break;
      board.set(cand[bestDir]);
      sc += bestRew;
      mv++;
      let nE = 0;
      for (let i = 0; i < 16; i++) if (board[i] === 0) empties[nE++] = i;
      if (nE) board[empties[(rng() * nE) | 0]] = rng() < 0.1 ? 2 : 1;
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
  const variance = scores.reduce((acc, s) => acc + (s - avg) ** 2, 0) / n;
  const pct = (thr) => Math.round((tiles.filter((v) => v >= thr).length / n) * 100);
  return {
    seedsCount: n,
    use2Ply,
    avgScore: avg,
    medianScore: median,
    stdScore: Math.round(Math.sqrt(variance)),
    maxScore: Math.max(...scores),
    maxTile: Math.max(...tiles),
    rate1024: pct(1024),
    rate2048: pct(2048),
    rate4096: pct(4096),
    rate8192: pct(8192),
    avgMoves: Math.round(movesArr.reduce((a, b) => a + b, 0) / n),
    elapsedMs: Math.round(performance.now() - t0),
  };
}

async function main() {
  const modelsDir = path.join(ROOT, "models");
  fs.mkdirSync(modelsDir, { recursive: true });

  // 1. Train 120,000-episode Standard 6x4-Tuple TC (compact browser default!)
  const stdRes = await trainParallel({
    label: "Standard-6x4-TC-120k",
    arch: "standard_6x4",
    stages: 1,
    totalEpisodes: 120000,
    alphaStart: 0.12,
    alphaEnd: 0.02,
    workersCount: 12,
  });

  // 2. Train 120,000-episode Pro 2x5-Tuple + 4x4-Tuple TC (4096/8192 research checkpoint!)
  const proRes = await trainParallel({
    label: "Pro-5Tuple-TC-120k",
    arch: "pro_5tuple",
    stages: 1,
    totalEpisodes: 120000,
    alphaStart: 0.12,
    alphaEnd: 0.02,
    workersCount: 12,
  });

  // Export compact browser default pretrained bundle (js/ntuple_pretrained.js) from Standard-6x4-TC-120k
  const sparseObj = stdRes.net.exportSparseWeights(4500);
  const testNet = new NTuple.NTupleTDNetwork();
  testNet.importSparseWeights(sparseObj);
  const valSeeds30 = Array.from({ length: 30 }, (_, i) => `val-100k-holdout-${i + 1}`);
  const restoredVal2 = fastEvalNet(testNet, valSeeds30, true, 6000);
  sparseObj.validationSummary = restoredVal2;
  console.log(`\n[BROWSER PRETRAINED] Restored 2-ply (30s): avg=${restoredVal2.avgScore} max=${restoredVal2.maxScore} (${restoredVal2.maxTile}) | 2048=${restoredVal2.rate2048}% 4096=${restoredVal2.rate4096}% 8192=${restoredVal2.rate8192}%`);

  const preJs = `/* 2048 Arena — Official Pretrained N-Tuple Checkpoint (${stdRes.meta.label}, ${stdRes.meta.episodes} episodes, 12-core TC learning) */\n(function(r){var d=${JSON.stringify(sparseObj)};r.ARENA_NTUPLE_PRETRAINED=d;if(typeof module!=="undefined"&&module.exports)module.exports=d;})(typeof self!=="undefined"?self:(typeof window!=="undefined"?window:globalThis));\n`;
  fs.writeFileSync(path.join(ROOT, "js", "ntuple_pretrained.js"), preJs, "utf8");

  // Export 100% lossless gzipped binary for Pro-5Tuple-TC-120k (models/ntuple_pro5_120k.ntbin.gz)
  const bundle = proRes.net.exportLosslessBundle("nt_pro5_120k", "Pro 5-Tuple TC (120,000 ep · 4096/8192)");
  const headerMeta = {
    id: bundle.id,
    name: bundle.name,
    format: bundle.format,
    arch: bundle.arch,
    algo: bundle.algo,
    stages: bundle.stages,
    episodes: bundle.episodes,
    bestTrainScore: bundle.bestTrainScore,
    bestTrainTile: bundle.bestTrainTile,
    validationSummary: bundle.validationSummary,
    checksum: bundle.checksum,
    tableLengths: bundle.tables.map((t) => t.length),
  };
  const metaBuf = Buffer.from(JSON.stringify(headerMeta), "utf8");
  const totalFloatBytes = bundle.tables.reduce((a, t) => a + t.byteLength, 0);
  const rawBin = Buffer.allocUnsafe(8 + metaBuf.length + totalFloatBytes);
  rawBin.write("ARNT", 0, 4, "ascii");
  rawBin.writeUInt32LE(metaBuf.length, 4);
  metaBuf.copy(rawBin, 8);
  let pos = 8 + metaBuf.length;
  for (const t of bundle.tables) {
    Buffer.from(t.buffer, t.byteOffset, t.byteLength).copy(rawBin, pos);
    pos += t.byteLength;
  }
  const gzBin = zlib.gzipSync(rawBin, { level: 9 });
  fs.writeFileSync(path.join(modelsDir, "ntuple_pro5_120k.ntbin.gz"), gzBin);
  fs.writeFileSync(path.join(modelsDir, "ntuple_pro5_120k.json"), JSON.stringify(headerMeta, null, 2), "utf8");

  const report = {
    generatedAt: new Date().toISOString(),
    cpuCores: os.cpus().length,
    validationSeeds: 30,
    models: [stdRes.meta, proRes.meta],
    browserPretrainedBundle: {
      file: "js/ntuple_pretrained.js",
      sizeKB: Number((Buffer.byteLength(preJs, "utf8") / 1024).toFixed(1)),
      episodes: stdRes.meta.episodes,
      restored2Ply: restoredVal2,
    },
    losslessProModel: {
      file: "models/ntuple_pro5_120k.ntbin.gz",
      rawMB: Number((rawBin.length / (1024 * 1024)).toFixed(2)),
      gzipMB: Number((gzBin.length / (1024 * 1024)).toFixed(2)),
      checksum: bundle.checksum,
      episodes: proRes.meta.episodes,
      val2Ply: proRes.meta.val2Ply,
    },
  };
  fs.writeFileSync(path.join(ROOT, "scripts", "ntuple_100k_results.json"), JSON.stringify(report, null, 2), "utf8");
  console.log("\n=== SAVED ALL 120K ARTIFACTS ===");
  console.log(JSON.stringify(report.browserPretrainedBundle, null, 2));
  console.log(JSON.stringify(report.losslessProModel, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
