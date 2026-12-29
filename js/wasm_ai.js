/* 2048 Arena v2.0 — WebAssembly + SIMD (v128) High-Performance AI Engine Bridge
 * Loads real compiled WebAssembly binaries:
 *   - /wasm/arena_engine.wasm (64-bit i64 Bitboard move tables, O(1) heuristic, 1MB TT, Expectimax)
 *   - /wasm/arena_simd.wasm   (128-bit v128 f32x4 vectorized dot-product / batch scorer)
 * Automatically falls back cleanly to pure JS on environments without WebAssembly or SIMD.
 */
(function (root) {
  "use strict";

  let engineExports = null;
  let simdExports = null;
  let ready = false;
  let simdReady = false;
  let initPromise = null;
  let initError = null;
  let initElapsedMs = 0;

  function valToNibble(v) {
    if (!v || v < 2) return 0;
    let r = 0;
    let x = v;
    while (x > 1 && r < 15) {
      x >>= 1;
      r++;
    }
    return r;
  }

  function gridToBitboard(grid) {
    let bb = 0n;
    for (let r = 0; r < 4; r++) {
      const row = grid[r];
      let rw = 0n;
      for (let c = 0; c < 4; c++) {
        rw |= BigInt(valToNibble(row[c])) << BigInt(c * 4);
      }
      bb |= rw << BigInt(r * 16);
    }
    return BigInt.asIntN(64, bb);
  }

  function bitboardToGrid(bbSigned) {
    const bb = BigInt.asUintN(64, bbSigned);
    const out = [
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ];
    for (let r = 0; r < 4; r++) {
      const rw = Number((bb >> BigInt(r * 16)) & 0xffffn);
      for (let c = 0; c < 4; c++) {
        const nib = (rw >> (c * 4)) & 0xf;
        out[r][c] = nib > 0 ? (1 << nib) : 0;
      }
    }
    return out;
  }

  async function loadBinary(url, nodeRelPath) {
    if (typeof process !== "undefined" && process.versions && process.versions.node && typeof require === "function") {
      const fs = require("node:fs");
      const path = require("node:path");
      const p = path.resolve(__dirname, "..", nodeRelPath);
      return fs.readFileSync(p);
    }
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${url}`);
    return new Uint8Array(await resp.arrayBuffer());
  }

  async function init(opts = {}) {
    if (ready) return { ok: true, simd: simdReady, initElapsedMs };
    if (initPromise) return initPromise;
    initPromise = (async () => {
      if (typeof WebAssembly === "undefined") {
        initError = "WebAssembly unsupported";
        return { ok: false, simd: false, error: initError };
      }
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      try {
        const engineUrl = opts.engineUrl || "/wasm/arena_engine.wasm";
        const simdUrl = opts.simdUrl || "/wasm/arena_simd.wasm";
        const engBytes = await loadBinary(engineUrl, "wasm/arena_engine.wasm");
        const { instance } = await WebAssembly.instantiate(engBytes, {});
        engineExports = instance.exports;
        engineExports.init_tables();
        ready = true;
        // Optional 128-bit SIMD companion module (feature-detected safely!)
        try {
          const simdBytes = await loadBinary(simdUrl, "wasm/arena_simd.wasm");
          if (WebAssembly.validate(simdBytes)) {
            const sRes = await WebAssembly.instantiate(simdBytes, {});
            simdExports = sRes.instance.exports;
            simdReady = true;
          }
        } catch {
          simdReady = false;
        }
        initElapsedMs = Number(((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0).toFixed(2));
        return { ok: true, simd: simdReady, initElapsedMs };
      } catch (err) {
        initError = String(err && err.message ? err.message : err);
        ready = false;
        return { ok: false, simd: false, error: initError };
      }
    })();
    return initPromise;
  }

  function initSyncNode() {
    if (ready) return { ok: true, simd: simdReady, initElapsedMs };
    if (typeof process === "undefined" || !process.versions || !process.versions.node || typeof require !== "function") {
      return { ok: false, simd: false, error: "Not Node.js" };
    }
    const fs = require("node:fs");
    const path = require("node:path");
    const t0 = performance.now();
    const engBytes = fs.readFileSync(path.resolve(__dirname, "..", "wasm/arena_engine.wasm"));
    engineExports = new WebAssembly.Instance(new WebAssembly.Module(engBytes)).exports;
    engineExports.init_tables();
    ready = true;
    try {
      const simdBytes = fs.readFileSync(path.resolve(__dirname, "..", "wasm/arena_simd.wasm"));
      if (WebAssembly.validate(simdBytes)) {
        simdExports = new WebAssembly.Instance(new WebAssembly.Module(simdBytes)).exports;
        simdReady = true;
      }
    } catch {
      simdReady = false;
    }
    initElapsedMs = Number((performance.now() - t0).toFixed(2));
    return { ok: true, simd: simdReady, initElapsedMs };
  }

  function moveGrid(grid, dir) {
    if (!ready || !engineExports) return null;
    const bb = gridToBitboard(grid);
    const nb = engineExports.move_board(bb, dir | 0);
    const moved = nb !== bb;
    const gained = moved ? engineExports.move_score(bb, dir | 0) : 0;
    return { grid: bitboardToGrid(nb), moved, gained, bitboard: nb };
  }

  function evalGrid(grid) {
    if (!ready || !engineExports) return null;
    return engineExports.eval_board(gridToBitboard(grid));
  }

  function findBestMove(grid, opts = {}) {
    if (!ready || !engineExports) return null;
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    // Guard against tiles >= 32768 (rank >= 15) where 4-bit nibble saturates -> fall back to JS
    let empties = 0;
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const v = grid[r][c];
        if (v === 0) empties++;
        else if (v >= 32768 || v < 0) return null;
      }
    }
    const bb = gridToBitboard(grid);
    let depth = Number(opts.fixedDepth || opts.depth || 0);
    if (!depth) {
      if (opts.master) depth = empties <= 4 ? 3 : 2;
      else depth = empties <= 3 ? 3 : 2;
    }
    depth = Math.max(1, Math.min(4, depth | 0));
    const nodeLimit = BigInt(Math.max(1000, Math.min(500000, Math.floor(Number(opts.maxNodes || (opts.master ? 60000 : 18000))))));
    if (engineExports.set_node_limit) engineExports.set_node_limit(nodeLimit);
    const bestDir = engineExports.find_best_move(bb, depth);
    const nodes = Number(engineExports.get_nodes());
    const dirScores = [
      engineExports.get_dir_score(0),
      engineExports.get_dir_score(1),
      engineExports.get_dir_score(2),
      engineExports.get_dir_score(3),
    ];
    const elapsedMs = Number(((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0).toFixed(3));
    return {
      bestDir,
      depth,
      nodes,
      dirScores,
      elapsedMs,
      backend: "wasm",
      simd: simdReady,
    };
  }

  function simdDot(vecA, vecB) {
    if (!simdReady || !simdExports) {
      let s = 0;
      const n = Math.min(vecA.length, vecB.length);
      for (let i = 0; i < n; i++) s += vecA[i] * vecB[i];
      return s;
    }
    const n = Math.min(4096, Math.min(vecA.length, vecB.length));
    const paddedLen = Math.ceil(n / 4) * 4;
    const len4 = paddedLen >> 2;
    const memA = new Float32Array(simdExports.memory.buffer, 0x0000, paddedLen);
    const memB = new Float32Array(simdExports.memory.buffer, 0x4000, paddedLen);
    memA.fill(0);
    memB.fill(0);
    for (let i = 0; i < n; i++) {
      memA[i] = vecA[i];
      memB[i] = vecB[i];
    }
    return simdExports.simd_dot_f32(len4);
  }

  function benchMoves(iters = 1000000) {
    if (!ready || !engineExports) return null;
    const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
    engineExports.bench_moves(0x1234012300120001n, iters | 0);
    const ms = Math.max(0.01, (typeof performance !== "undefined" ? performance.now() : Date.now()) - t0);
    return { iters, elapsedMs: Number(ms.toFixed(2)), movesPerSec: Math.round(iters / (ms / 1000)) };
  }

  const api = {
    init,
    initSyncNode,
    isReady: () => ready,
    hasSimd: () => simdReady,
    getStatus: () => ({ ready, simdReady, initElapsedMs, initError }),
    gridToBitboard,
    bitboardToGrid,
    moveGrid,
    evalGrid,
    findBestMove,
    simdDot,
    benchMoves,
  };

  root.Game2048WasmAI = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  // Auto-initialize asynchronously in browser / Web Worker
  if (typeof window !== "undefined" || (typeof self !== "undefined" && typeof importScripts === "function")) {
    init().catch(() => {});
  }
})(typeof self !== "undefined" ? self : (typeof window !== "undefined" ? window : globalThis));
