#!/usr/bin/env node
/**
 * 2048 Arena — Zero-Dependency Spec-Compliant WebAssembly (.wasm) Compiler
 * Emits two real, WebAssembly.validate()-verified binaries:
 *   1. wasm/arena_engine.wasm : 64-bit i64 Bitboard move tables, O(1) 8-line heuristic,
 *      1 MB native linear-memory Transposition Table, and recursive Expectimax solver
 *      with probability pruning and real node counter.
 *   2. wasm/arena_simd.wasm   : Real 128-bit WebAssembly SIMD (v128 / f32x4) batch evaluator
 *      for vectorized 4-lane heuristic & feature dot-product acceleration.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WASM_DIR = path.join(ROOT, "wasm");
fs.mkdirSync(WASM_DIR, { recursive: true });

// ---- Low-level WASM Binary Encoding Helpers ----
const T_I32 = 0x7f;
const T_I64 = 0x7e;
const T_F32 = 0x7d;
const T_F64 = 0x7c;
const T_V128 = 0x7b;
const T_VOID = 0x40;

function uleb(v) {
  let n = BigInt(v);
  if (n < 0n) throw new Error("uleb negative: " + v);
  const out = [];
  do {
    let b = Number(n & 0x7fn);
    n >>= 7n;
    if (n !== 0n) b |= 0x80;
    out.push(b);
  } while (n !== 0n);
  return out;
}

function sleb(v) {
  let n = BigInt(v);
  const out = [];
  let more = true;
  while (more) {
    let b = Number(n & 0x7fn);
    n >>= 7n;
    if ((n === 0n && (b & 0x40) === 0) || (n === -1n && (b & 0x40) !== 0)) {
      more = false;
    } else {
      b |= 0x80;
    }
    out.push(b);
  }
  return out;
}

function f32Bytes(val) {
  const b = new ArrayBuffer(4);
  new DataView(b).setFloat32(0, val, true);
  return [...new Uint8Array(b)];
}

function f64Bytes(val) {
  const b = new ArrayBuffer(8);
  new DataView(b).setFloat64(0, val, true);
  return [...new Uint8Array(b)];
}

function strBytes(s) {
  const b = [...Buffer.from(s, "utf8")];
  return [...uleb(b.length), ...b];
}

function section(id, payload) {
  return [id, ...uleb(payload.length), ...payload];
}

function vec(items) {
  const flat = [];
  for (const it of items) flat.push(...it);
  return [...uleb(items.length), ...flat];
}

// Opcodes
const OP = {
  unreachable: [0x00],
  nop: [0x01],
  block: (bt = T_VOID) => [0x02, bt],
  loop: (bt = T_VOID) => [0x03, bt],
  if: (bt = T_VOID) => [0x04, bt],
  else: [0x05],
  end: [0x0b],
  br: (l) => [0x0c, ...uleb(l)],
  br_if: (l) => [0x0d, ...uleb(l)],
  return: [0x0f],
  call: (idx) => [0x10, ...uleb(idx)],
  drop: [0x1a],
  select: [0x1b],

  local_get: (i) => [0x20, ...uleb(i)],
  local_set: (i) => [0x21, ...uleb(i)],
  local_tee: (i) => [0x22, ...uleb(i)],
  global_get: (i) => [0x23, ...uleb(i)],
  global_set: (i) => [0x24, ...uleb(i)],

  i32_load: (align = 2, off = 0) => [0x28, ...uleb(align), ...uleb(off)],
  i64_load: (align = 3, off = 0) => [0x29, ...uleb(align), ...uleb(off)],
  f32_load: (align = 2, off = 0) => [0x2a, ...uleb(align), ...uleb(off)],
  f64_load: (align = 3, off = 0) => [0x2b, ...uleb(align), ...uleb(off)],
  i32_load16_u: (align = 1, off = 0) => [0x2f, ...uleb(align), ...uleb(off)],

  i32_store: (align = 2, off = 0) => [0x36, ...uleb(align), ...uleb(off)],
  i64_store: (align = 3, off = 0) => [0x37, ...uleb(align), ...uleb(off)],
  f32_store: (align = 2, off = 0) => [0x38, ...uleb(align), ...uleb(off)],
  f64_store: (align = 3, off = 0) => [0x39, ...uleb(align), ...uleb(off)],
  i32_store16: (align = 1, off = 0) => [0x3b, ...uleb(align), ...uleb(off)],

  i32_const: (v) => [0x41, ...sleb(v)],
  i64_const: (v) => [0x42, ...sleb(v)],
  f32_const: (v) => [0x43, ...f32Bytes(v)],
  f64_const: (v) => [0x44, ...f64Bytes(v)],

  i32_eqz: [0x45],
  i32_eq: [0x46],
  i32_ne: [0x47],
  i32_lt_s: [0x48],
  i32_lt_u: [0x49],
  i32_gt_s: [0x4a],
  i32_le_s: [0x4c],
  i32_ge_s: [0x4e],

  i64_eqz: [0x50],
  i64_eq: [0x51],
  i64_ne: [0x52],
  i64_ge_s: [0x59],

  f32_lt: [0x5d],
  f64_lt: [0x63],
  f64_gt: [0x64],
  f64_le: [0x65],
  f64_ge: [0x66],

  i32_add: [0x6a],
  i32_sub: [0x6b],
  i32_mul: [0x6c],
  i32_and: [0x71],
  i32_or: [0x72],
  i32_xor: [0x73],
  i32_shl: [0x74],
  i32_shr_s: [0x75],
  i32_shr_u: [0x76],

  i64_add: [0x7c],
  i64_mul: [0x7e],
  i64_and: [0x83],
  i64_or: [0x84],
  i64_xor: [0x85],
  i64_shl: [0x86],
  i64_shr_u: [0x88],

  f32_add: [0x92],
  f32_sub: [0x93],
  f32_mul: [0x94],

  f64_add: [0xa0],
  f64_sub: [0xa1],
  f64_mul: [0xa2],
  f64_div: [0xa3],

  i32_wrap_i64: [0xa7],
  i64_extend_i32_u: [0xad],
  f32_convert_i32_s: [0xb2],
  f32_demote_f64: [0xb6],
  f64_convert_i32_s: [0xb7],
  f64_promote_f32: [0xbb],

  // SIMD 0xfd prefix ops
  v128_load: (align = 4, off = 0) => [0xfd, ...uleb(0), ...uleb(align), ...uleb(off)],
  v128_store: (align = 4, off = 0) => [0xfd, ...uleb(11), ...uleb(align), ...uleb(off)],
  f32x4_extract_lane: (lane) => [0xfd, ...uleb(31), lane],
  f32x4_add: [0xfd, ...uleb(228)],
  f32x4_mul: [0xfd, ...uleb(230)],
};

function emit(...parts) {
  const out = [];
  for (const p of parts) {
    if (Array.isArray(p)) out.push(...p);
    else out.push(p);
  }
  return out;
}

function makeFuncBody(localDecls, bodyBytes) {
  const localsEnc = vec(localDecls.map(([cnt, typ]) => [...uleb(cnt), typ]));
  const full = [...localsEnc, ...bodyBytes, ...OP.end];
  return [...uleb(full.length), ...full];
}

// =========================================================================
// MODULE 1: wasm/arena_engine.wasm (Universal Core + Bitboard + TT + Expectimax)
// =========================================================================
function buildArenaEngineWasm() {
  // Memory layout (32 pages = 2,097,152 bytes):
  //   0x000000 .. 0x01FFFF : rowLeft  (65536 * u16)
  //   0x020000 .. 0x03FFFF : rowRight (65536 * u16)
  //   0x040000 .. 0x07FFFF : rowScore (65536 * i32)
  //   0x080000 .. 0x0BFFFF : rowHeur  (65536 * f32)
  //   0x0C0000 .. 0x1BFFFF : TT       (65536 * 16 bytes: +0 key:i64, +8 val:f32, +12 meta:i32)
  //   0x1C0000 .. 0x1C003F : scratch  (4 * f64 dirScores for find_best_move inspection!)
  const OFF_LEFT = 0x000000;
  const OFF_RIGHT = 0x020000;
  const OFF_SCORE = 0x040000;
  const OFF_HEUR = 0x080000;
  const OFF_TT = 0x0c0000;
  const OFF_DIR_SCORES = 0x1c0000;

  // Function Signatures (Type Section)
  const types = [
    [0x60, 0, 0],                                    // 0: () -> ()
    [0x60, 1, T_I64, 1, T_I64],                      // 1: (i64) -> i64
    [0x60, 2, T_I64, T_I32, 1, T_I64],               // 2: (i64, i32) -> i64
    [0x60, 2, T_I64, T_I32, 1, T_I32],               // 3: (i64, i32) -> i32
    [0x60, 1, T_I64, 1, T_F64],                      // 4: (i64) -> f64
    [0x60, 0, 1, T_I64],                             // 5: () -> i64
    [0x60, 3, T_I64, T_I32, T_F64, 1, T_F64],        // 6: (i64, i32, f64) -> f64
    [0x60, 1, T_I32, 1, T_F64],                      // 7: (i32) -> f64
    [0x60, 1, T_I64, 0],                             // 8: (i64) -> ()
  ];

  // Function indices:
  // 0: init_tables() -> ()
  // 1: transpose(i64) -> i64
  // 2: move_left(i64) -> i64
  // 3: move_right(i64) -> i64
  // 4: move_up(i64) -> i64
  // 5: move_down(i64) -> i64
  // 6: move_board(i64, i32) -> i64
  // 7: move_score(i64, i32) -> i32
  // 8: eval_board(i64) -> f64
  // 9: clear_tt() -> ()
  // 10: reset_nodes() -> ()
  // 11: get_nodes() -> i64
  // 12: expectimax_chance(i64, i32, f64) -> f64
  // 13: expectimax_max(i64, i32, f64) -> f64
  // 14: find_best_move(i64, i32) -> i32
  // 15: get_dir_score(i32) -> f64
  // 16: bench_moves(i64, i32) -> i64
  const F_INIT = 0, F_TRANSPOSE = 1, F_MLEFT = 2, F_MRIGHT = 3, F_MUP = 4, F_MDOWN = 5;
  const F_MBOARD = 6, F_MSCORE = 7, F_EVAL = 8, F_CLEAR_TT = 9, F_RESET_NODES = 10, F_GET_NODES = 11;
  const F_ECHANCE = 12, F_EMAX = 13, F_BEST = 14, F_DIRSCORE = 15, F_BENCH = 16, F_SET_LIMIT = 17;

  const funcTypeIndices = [
    0, 1, 1, 1, 1, 1,
    2, 3, 4, 0, 0, 5,
    6, 6, 3, 7, 2, 8,
  ];

  // ---- Func 0: init_tables() ----
  // Populates rowLeft, rowRight, rowScore, rowHeur for all row = 0..65535
  // Locals (i32): 0=row, 1=r0, 2=r1, 3=r2, 4=r3, 5=revRow, 6=c0, 7=c1, 8=c2, 9=c3, 10=score, 11=res, 12=revRes
  //               13=empties, 14=merges, 15=monoL, 16=monoR, 17=sumRankPow, 18=i, 19=a, 20=b, 21=diff
  // Locals (f64): 22=h
  const f0 = makeFuncBody(
    [[22, T_I32], [1, T_F64]],
    emit(
      OP.i32_const(0), OP.local_set(0),
      OP.loop(),
        // Extract 4 nibbles: r0=(row)&15, r1=(row>>4)&15, r2=(row>>8)&15, r3=(row>>12)&15
        OP.local_get(0), OP.i32_const(15), OP.i32_and, OP.local_set(1),
        OP.local_get(0), OP.i32_const(4), OP.i32_shr_u, OP.i32_const(15), OP.i32_and, OP.local_set(2),
        OP.local_get(0), OP.i32_const(8), OP.i32_shr_u, OP.i32_const(15), OP.i32_and, OP.local_set(3),
        OP.local_get(0), OP.i32_const(12), OP.i32_shr_u, OP.i32_const(15), OP.i32_and, OP.local_set(4),

        // revRow = (r0<<12) | (r1<<8) | (r2<<4) | r3
        OP.local_get(1), OP.i32_const(12), OP.i32_shl,
        OP.local_get(2), OP.i32_const(8), OP.i32_shl, OP.i32_or,
        OP.local_get(3), OP.i32_const(4), OP.i32_shl, OP.i32_or,
        OP.local_get(4), OP.i32_or, OP.local_set(5),

        // ---- Heuristic for this row ----
        // empties = (r0==0)+(r1==0)+(r2==0)+(r3==0)
        OP.local_get(1), OP.i32_eqz,
        OP.local_get(2), OP.i32_eqz, OP.i32_add,
        OP.local_get(3), OP.i32_eqz, OP.i32_add,
        OP.local_get(4), OP.i32_eqz, OP.i32_add,
        OP.local_set(13),

        // Adjacent merges & monotonicity
        OP.i32_const(0), OP.local_set(14), // merges
        OP.i32_const(0), OP.local_set(15), // monoL (ascending penalty)
        OP.i32_const(0), OP.local_set(16), // monoR (descending penalty)
        OP.i32_const(0), OP.local_set(17), // sum(r^3)

        // Pair helper macro for (a,b) in (r0,r1), (r1,r2), (r2,r3)
        ...[
          [1, 2],
          [2, 3],
          [3, 4],
        ].flatMap(([la, lb]) => emit(
          // if (a > 0 && a == b) merges++
          OP.local_get(la), OP.i32_const(0), OP.i32_gt_s,
          OP.local_get(la), OP.local_get(lb), OP.i32_eq,
          OP.i32_and,
          OP.if(),
            OP.local_get(14), OP.i32_const(1), OP.i32_add, OP.local_set(14),
          OP.end,
          // mono penalties using rank^3 difference (strong monotonic gradient)
          OP.local_get(la), OP.local_get(lb), OP.i32_gt_s,
          OP.if(),
            // a > b: penalize monoL by (a^3 - b^3)
            OP.local_get(15),
            OP.local_get(la), OP.local_get(la), OP.i32_mul, OP.local_get(la), OP.i32_mul,
            OP.local_get(lb), OP.local_get(lb), OP.i32_mul, OP.local_get(lb), OP.i32_mul,
            OP.i32_sub, OP.i32_add, OP.local_set(15),
          OP.else,
            // b >= a: penalize monoR by (b^3 - a^3)
            OP.local_get(16),
            OP.local_get(lb), OP.local_get(lb), OP.i32_mul, OP.local_get(lb), OP.i32_mul,
            OP.local_get(la), OP.local_get(la), OP.i32_mul, OP.local_get(la), OP.i32_mul,
            OP.i32_sub, OP.i32_add, OP.local_set(16),
          OP.end,
        )),

        // sum(r^3) over r0..r3
        ...[1, 2, 3, 4].flatMap((lr) => emit(
          OP.local_get(17),
          OP.local_get(lr), OP.local_get(lr), OP.i32_mul, OP.local_get(lr), OP.i32_mul,
          OP.i32_add, OP.local_set(17),
        )),

        // h = 200000.0 + empties*270.0 + merges*700.0 - min(monoL, monoR)*47.0 - sum(r^3)*11.0
        // (classic Nneonneo/Bitboard 2048 row heuristic tuned for 4096+ play!)
        OP.f64_const(200000.0),
        OP.local_get(13), OP.f64_convert_i32_s, OP.f64_const(270.0), OP.f64_mul, OP.f64_add,
        OP.local_get(14), OP.f64_convert_i32_s, OP.f64_const(700.0), OP.f64_mul, OP.f64_add,
        // min(monoL, monoR)
        OP.local_get(15), OP.local_get(16),
        OP.local_get(15), OP.local_get(16), OP.i32_lt_s, OP.select,
        OP.f64_convert_i32_s, OP.f64_const(47.0), OP.f64_mul, OP.f64_sub,
        OP.local_get(17), OP.f64_convert_i32_s, OP.f64_const(11.0), OP.f64_mul, OP.f64_sub,
        OP.local_set(22),

        // Store rowHeur[row] (f32)
        OP.local_get(0), OP.i32_const(2), OP.i32_shl,
        OP.local_get(22), OP.f32_demote_f64,
        OP.f32_store(2, OFF_HEUR),

        // ---- Shift & Merge Left for row -> c0..c3 ----
        // Compact non-zero tiles into c0..c3 (locals 6..9)
        OP.i32_const(0), OP.local_set(6),
        OP.i32_const(0), OP.local_set(7),
        OP.i32_const(0), OP.local_set(8),
        OP.i32_const(0), OP.local_set(9),
        OP.i32_const(0), OP.local_set(18), // write count
        ...[1, 2, 3, 4].flatMap((lr) => emit(
          OP.local_get(lr),
          OP.if(),
            OP.local_get(18), OP.i32_const(0), OP.i32_eq, OP.if(), OP.local_get(lr), OP.local_set(6), OP.else,
            OP.local_get(18), OP.i32_const(1), OP.i32_eq, OP.if(), OP.local_get(lr), OP.local_set(7), OP.else,
            OP.local_get(18), OP.i32_const(2), OP.i32_eq, OP.if(), OP.local_get(lr), OP.local_set(8), OP.else,
            OP.local_get(lr), OP.local_set(9),
            OP.end, OP.end, OP.end,
            OP.local_get(18), OP.i32_const(1), OP.i32_add, OP.local_set(18),
          OP.end,
        )),

        // Merge left on compacted c0,c1,c2,c3
        OP.i32_const(0), OP.local_set(10), // score = 0
        // If c0 != 0 && c0 == c1 && c0 < 15:
        OP.local_get(6), OP.i32_const(0), OP.i32_gt_s,
        OP.local_get(6), OP.local_get(7), OP.i32_eq, OP.i32_and,
        OP.local_get(6), OP.i32_const(15), OP.i32_lt_s, OP.i32_and,
        OP.if(),
          OP.local_get(6), OP.i32_const(1), OP.i32_add, OP.local_tee(6),
          OP.i32_const(1), OP.local_get(6), OP.i32_shl, OP.local_get(10), OP.i32_add, OP.local_set(10),
          OP.drop,
          // shift c2->c1, c3->c2, 0->c3
          OP.local_get(8), OP.local_set(7),
          OP.local_get(9), OP.local_set(8),
          OP.i32_const(0), OP.local_set(9),
          // Now check if new c1 == c2 (was old c2==c3):
          OP.local_get(7), OP.i32_const(0), OP.i32_gt_s,
          OP.local_get(7), OP.local_get(8), OP.i32_eq, OP.i32_and,
          OP.local_get(7), OP.i32_const(15), OP.i32_lt_s, OP.i32_and,
          OP.if(),
            OP.local_get(7), OP.i32_const(1), OP.i32_add, OP.local_set(7),
            OP.i32_const(1), OP.local_get(7), OP.i32_shl, OP.local_get(10), OP.i32_add, OP.local_set(10),
            OP.i32_const(0), OP.local_set(8),
          OP.end,
        OP.else,
          // c0 != c1 -> check c1 == c2
          OP.local_get(7), OP.i32_const(0), OP.i32_gt_s,
          OP.local_get(7), OP.local_get(8), OP.i32_eq, OP.i32_and,
          OP.local_get(7), OP.i32_const(15), OP.i32_lt_s, OP.i32_and,
          OP.if(),
            OP.local_get(7), OP.i32_const(1), OP.i32_add, OP.local_set(7),
            OP.i32_const(1), OP.local_get(7), OP.i32_shl, OP.local_get(10), OP.i32_add, OP.local_set(10),
            OP.local_get(9), OP.local_set(8),
            OP.i32_const(0), OP.local_set(9),
          OP.else,
            // check c2 == c3
            OP.local_get(8), OP.i32_const(0), OP.i32_gt_s,
            OP.local_get(8), OP.local_get(9), OP.i32_eq, OP.i32_and,
            OP.local_get(8), OP.i32_const(15), OP.i32_lt_s, OP.i32_and,
            OP.if(),
              OP.local_get(8), OP.i32_const(1), OP.i32_add, OP.local_set(8),
              OP.i32_const(1), OP.local_get(8), OP.i32_shl, OP.local_get(10), OP.i32_add, OP.local_set(10),
              OP.i32_const(0), OP.local_set(9),
            OP.end,
          OP.end,
        OP.end,

        // res = c0 | (c1<<4) | (c2<<8) | (c3<<12)
        OP.local_get(6),
        OP.local_get(7), OP.i32_const(4), OP.i32_shl, OP.i32_or,
        OP.local_get(8), OP.i32_const(8), OP.i32_shl, OP.i32_or,
        OP.local_get(9), OP.i32_const(12), OP.i32_shl, OP.i32_or,
        OP.local_set(11),

        // revRes = (c0<<12) | (c1<<8) | (c2<<4) | c3
        OP.local_get(6), OP.i32_const(12), OP.i32_shl,
        OP.local_get(7), OP.i32_const(8), OP.i32_shl, OP.i32_or,
        OP.local_get(8), OP.i32_const(4), OP.i32_shl, OP.i32_or,
        OP.local_get(9), OP.i32_or, OP.local_set(12),

        // rowLeft[row] = res (u16)
        OP.local_get(0), OP.i32_const(1), OP.i32_shl,
        OP.local_get(11),
        OP.i32_store16(1, OFF_LEFT),

        // rowRight[revRow] = revRes (u16)
        OP.local_get(5), OP.i32_const(1), OP.i32_shl,
        OP.local_get(12),
        OP.i32_store16(1, OFF_RIGHT),

        // rowScore[row] = score (i32)
        OP.local_get(0), OP.i32_const(2), OP.i32_shl,
        OP.local_get(10),
        OP.i32_store(2, OFF_SCORE),

        // row++ < 65536
        OP.local_get(0), OP.i32_const(1), OP.i32_add, OP.local_tee(0),
        OP.i32_const(65536), OP.i32_lt_s,
        OP.br_if(0),
      OP.end,
    )
  );

  // ---- Func 1: transpose(x: i64) -> i64 ----
  // Standard 64-bit 4x4 nibble transpose:
  // a1 = x & 0xF0F00F0FF0F00F0F
  // a2 = x & 0x0000F0F00000F0F0
  // a3 = x & 0x0F0F00000F0F0000
  // a  = a1 | (a2 << 12) | (a3 >> 12)
  // b1 = a & 0xFF00FF0000FF00FF
  // b2 = a & 0x00FF00FF00000000
  // b3 = a & 0x00000000FF00FF00
  // return b1 | (b2 >> 24) | (b3 << 24)
  // Note: BigInt signed 64-bit constants for sleb:
  const s64 = (u) => (u >= 0x8000000000000000n ? u - 0x10000000000000000n : u);
  const f1 = makeFuncBody(
    [[1, T_I64]], // local 1 = a
    emit(
      OP.local_get(0), OP.i64_const(s64(0xf0f00f0ff0f00f0fn)), OP.i64_and,
      OP.local_get(0), OP.i64_const(s64(0x0000f0f00000f0f0n)), OP.i64_and, OP.i64_const(12n), OP.i64_shl, OP.i64_or,
      OP.local_get(0), OP.i64_const(s64(0x0f0f00000f0f0000n)), OP.i64_and, OP.i64_const(12n), OP.i64_shr_u, OP.i64_or,
      OP.local_tee(1),
      OP.i64_const(s64(0xff00ff0000ff00ffn)), OP.i64_and,
      OP.local_get(1), OP.i64_const(s64(0x00ff00ff00000000n)), OP.i64_and, OP.i64_const(24n), OP.i64_shr_u, OP.i64_or,
      OP.local_get(1), OP.i64_const(s64(0x00000000ff00ff00n)), OP.i64_and, OP.i64_const(24n), OP.i64_shl, OP.i64_or,
    )
  );

  // Helper to emit 4-row table lookup (for move_left / move_right)
  function emitRowLookupMove(tableOff) {
    return emit(
      // row0
      OP.local_get(0), OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(1), OP.i32_shl,
      OP.i32_load16_u(1, tableOff), OP.i64_extend_i32_u,
      // row1
      OP.local_get(0), OP.i64_const(16n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(1), OP.i32_shl,
      OP.i32_load16_u(1, tableOff), OP.i64_extend_i32_u, OP.i64_const(16n), OP.i64_shl, OP.i64_or,
      // row2
      OP.local_get(0), OP.i64_const(32n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(1), OP.i32_shl,
      OP.i32_load16_u(1, tableOff), OP.i64_extend_i32_u, OP.i64_const(32n), OP.i64_shl, OP.i64_or,
      // row3
      OP.local_get(0), OP.i64_const(48n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(1), OP.i32_shl,
      OP.i32_load16_u(1, tableOff), OP.i64_extend_i32_u, OP.i64_const(48n), OP.i64_shl, OP.i64_or,
    );
  }

  // ---- Func 2: move_left(board: i64) -> i64 ----
  const f2 = makeFuncBody([], emitRowLookupMove(OFF_LEFT));
  // ---- Func 3: move_right(board: i64) -> i64 ----
  const f3 = makeFuncBody([], emitRowLookupMove(OFF_RIGHT));
  // ---- Func 4: move_up(board: i64) -> i64 ----
  const f4 = makeFuncBody([], emit(OP.local_get(0), OP.call(F_TRANSPOSE), OP.call(F_MLEFT), OP.call(F_TRANSPOSE)));
  // ---- Func 5: move_down(board: i64) -> i64 ----
  const f5 = makeFuncBody([], emit(OP.local_get(0), OP.call(F_TRANSPOSE), OP.call(F_MRIGHT), OP.call(F_TRANSPOSE)));

  // ---- Func 6: move_board(board: i64, dir: i32) -> i64 ----
  const f6 = makeFuncBody([], emit(
    OP.local_get(1), OP.i32_const(0), OP.i32_eq,
    OP.if(T_I64), OP.local_get(0), OP.call(F_MUP),
    OP.else,
      OP.local_get(1), OP.i32_const(1), OP.i32_eq,
      OP.if(T_I64), OP.local_get(0), OP.call(F_MDOWN),
      OP.else,
        OP.local_get(1), OP.i32_const(2), OP.i32_eq,
        OP.if(T_I64), OP.local_get(0), OP.call(F_MLEFT),
        OP.else, OP.local_get(0), OP.call(F_MRIGHT),
        OP.end,
      OP.end,
    OP.end,
  ));

  // ---- Func 7: move_score(board: i64, dir: i32) -> i32 ----
  // For dir 0/1 transpose first, then sum rowScore[row_i] (Note: reverse of row has identical merge score in standard 2048?
  // Wait: [2,2,2,0] left merges (0,1)->4, right merges (1,2)->4 — SAME score!
  // Wait: [2,2,4,4] left->4+8=12, right->8+4=12 — SAME score!
  // Wait: every 4-tile 1D line has identical merge score left vs right because runs of identical values are symmetric!
  // Proof: for a run of k equal values: k=2->1 merge, k=3->1 merge (either end), k=4->2 merges. So score(left)==score(right) ALWAYS!)
  const f7 = makeFuncBody(
    [[1, T_I64]], // local 2 = b
    emit(
      OP.local_get(1), OP.i32_const(2), OP.i32_lt_s,
      OP.if(T_I64), OP.local_get(0), OP.call(F_TRANSPOSE),
      OP.else, OP.local_get(0),
      OP.end,
      OP.local_tee(2),
      OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.i32_load(2, OFF_SCORE),
      OP.local_get(2), OP.i64_const(16n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.i32_load(2, OFF_SCORE), OP.i32_add,
      OP.local_get(2), OP.i64_const(32n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.i32_load(2, OFF_SCORE), OP.i32_add,
      OP.local_get(2), OP.i64_const(48n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.i32_load(2, OFF_SCORE), OP.i32_add,
    )
  );

  // ---- Func 8: eval_board(board: i64) -> f64 ----
  const f8 = makeFuncBody(
    [[1, T_I64]], // local 1 = t (transposed)
    emit(
      // Increment node counter
      OP.global_get(0), OP.i64_const(1n), OP.i64_add, OP.global_set(0),
      OP.local_get(0), OP.call(F_TRANSPOSE), OP.local_set(1),
      // 4 rows
      OP.local_get(0), OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.f32_load(2, OFF_HEUR), OP.f64_promote_f32,
      OP.local_get(0), OP.i64_const(16n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.f32_load(2, OFF_HEUR), OP.f64_promote_f32, OP.f64_add,
      OP.local_get(0), OP.i64_const(32n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.f32_load(2, OFF_HEUR), OP.f64_promote_f32, OP.f64_add,
      OP.local_get(0), OP.i64_const(48n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.f32_load(2, OFF_HEUR), OP.f64_promote_f32, OP.f64_add,
      // 4 cols
      OP.local_get(1), OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.f32_load(2, OFF_HEUR), OP.f64_promote_f32, OP.f64_add,
      OP.local_get(1), OP.i64_const(16n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.f32_load(2, OFF_HEUR), OP.f64_promote_f32, OP.f64_add,
      OP.local_get(1), OP.i64_const(32n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.f32_load(2, OFF_HEUR), OP.f64_promote_f32, OP.f64_add,
      OP.local_get(1), OP.i64_const(48n), OP.i64_shr_u, OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(2), OP.i32_shl, OP.f32_load(2, OFF_HEUR), OP.f64_promote_f32, OP.f64_add,
    )
  );

  // ---- Func 9: clear_tt() ----
  // Zeros TT meta word (+12) for all 65536 slots
  const f9 = makeFuncBody(
    [[1, T_I32]],
    emit(
      OP.i32_const(0), OP.local_set(0),
      OP.loop(),
        OP.local_get(0), OP.i32_const(0), OP.i32_store(2, OFF_TT + 12),
        OP.local_get(0), OP.i32_const(16), OP.i32_add, OP.local_tee(0),
        OP.i32_const(65536 * 16), OP.i32_lt_s,
        OP.br_if(0),
      OP.end,
    )
  );

  // ---- Func 10: reset_nodes() ----
  const f10 = makeFuncBody([], emit(OP.i64_const(0n), OP.global_set(0)));
  // ---- Func 11: get_nodes() -> i64 ----
  const f11 = makeFuncBody([], emit(OP.global_get(0)));

  // ---- Func 12: expectimax_chance(board: i64, depth: i32, prob: f64) -> f64 ----
  // Params: 0=board(i64), 1=depth(i32), 2=prob(f64)
  // Locals (i32): 3=ttOff, 4=meta, 5=shift, 6=empties
  // Locals (i64): 7=tmp, 8=tile2, 9=tile4
  // Locals (f64): 10=res, 11=subProb
  const f12 = makeFuncBody(
    [[4, T_I32], [3, T_I64], [2, T_F64]],
    emit(
      // Base case: depth <= 0 || prob < 0.002 || $nodes >= $nodeLimit
      OP.local_get(1), OP.i32_const(0), OP.i32_le_s,
      OP.local_get(2), OP.f64_const(0.002), OP.f64_lt,
      OP.i32_or,
      OP.global_get(0), OP.global_get(1), OP.i64_ge_s,
      OP.i32_or,
      OP.if(),
        OP.local_get(0), OP.call(F_EVAL), OP.return,
      OP.end,

      // TT lookup: slot = ((board ^ (board >> 33)) * 0xff51afd7ed558ccd) & 0xFFFF; ttOff = slot << 4
      OP.local_get(0), OP.local_get(0), OP.i64_const(33n), OP.i64_shr_u, OP.i64_xor,
      OP.i64_const(s64(0xff51afd7ed558ccdn)), OP.i64_mul,
      OP.i32_wrap_i64, OP.i32_const(0xffff), OP.i32_and, OP.i32_const(4), OP.i32_shl,
      OP.local_tee(3),
      OP.i32_load(2, OFF_TT + 12), OP.local_tee(4),
      // valid if (meta & 1) && (meta >> 1) >= depth && key == board
      OP.i32_const(1), OP.i32_and,
      OP.local_get(4), OP.i32_const(1), OP.i32_shr_u, OP.local_get(1), OP.i32_ge_s, OP.i32_and,
      OP.local_get(3), OP.i64_load(3, OFF_TT), OP.local_get(0), OP.i64_eq, OP.i32_and,
      OP.if(),
        OP.local_get(3), OP.f32_load(2, OFF_TT + 8), OP.f64_promote_f32, OP.return,
      OP.end,

      // Count empty cells (0..15)
      OP.i32_const(0), OP.local_set(6),
      OP.local_get(0), OP.local_set(7),
      OP.i32_const(0), OP.local_set(5),
      OP.loop(),
        OP.local_get(7), OP.i64_const(15n), OP.i64_and, OP.i64_eqz,
        OP.if(),
          OP.local_get(6), OP.i32_const(1), OP.i32_add, OP.local_set(6),
        OP.end,
        OP.local_get(7), OP.i64_const(4n), OP.i64_shr_u, OP.local_set(7),
        OP.local_get(5), OP.i32_const(1), OP.i32_add, OP.local_tee(5),
        OP.i32_const(16), OP.i32_lt_s, OP.br_if(0),
      OP.end,

      // If empties == 0 -> eval directly
      OP.local_get(6), OP.i32_eqz,
      OP.if(),
        OP.local_get(0), OP.call(F_EVAL), OP.return,
      OP.end,

      // subProb = prob / empties
      OP.local_get(2), OP.local_get(6), OP.f64_convert_i32_s, OP.f64_div, OP.local_set(11),

      // Loop over all 16 cells, sum 0.9 * max(board | (1<<4i)) + 0.1 * max(board | (2<<4i))
      OP.f64_const(0.0), OP.local_set(10),
      OP.local_get(0), OP.local_set(7),
      OP.i64_const(1n), OP.local_set(8), // tile2 mask
      OP.i64_const(2n), OP.local_set(9), // tile4 mask
      OP.i32_const(0), OP.local_set(5),
      OP.loop(),
        OP.local_get(7), OP.i64_const(15n), OP.i64_and, OP.i64_eqz,
        OP.if(),
          OP.local_get(10),
          // 0.9 * expectimax_max(board | tile2, depth - 1, subProb * 0.9)
          OP.local_get(0), OP.local_get(8), OP.i64_or,
          OP.local_get(1), OP.i32_const(1), OP.i32_sub,
          OP.local_get(11), OP.f64_const(0.9), OP.f64_mul,
          OP.call(F_EMAX), OP.f64_const(0.9), OP.f64_mul, OP.f64_add,
          // 0.1 * expectimax_max(board | tile4, depth - 1, subProb * 0.1)
          OP.local_get(0), OP.local_get(9), OP.i64_or,
          OP.local_get(1), OP.i32_const(1), OP.i32_sub,
          OP.local_get(11), OP.f64_const(0.1), OP.f64_mul,
          OP.call(F_EMAX), OP.f64_const(0.1), OP.f64_mul, OP.f64_add,
          OP.local_set(10),
        OP.end,
        OP.local_get(7), OP.i64_const(4n), OP.i64_shr_u, OP.local_set(7),
        OP.local_get(8), OP.i64_const(4n), OP.i64_shl, OP.local_set(8),
        OP.local_get(9), OP.i64_const(4n), OP.i64_shl, OP.local_set(9),
        OP.local_get(5), OP.i32_const(1), OP.i32_add, OP.local_tee(5),
        OP.i32_const(16), OP.i32_lt_s, OP.br_if(0),
      OP.end,

      // res = res / empties
      OP.local_get(10), OP.local_get(6), OP.f64_convert_i32_s, OP.f64_div, OP.local_set(10),

      // Store in TT
      OP.local_get(3), OP.local_get(0), OP.i64_store(3, OFF_TT),
      OP.local_get(3), OP.local_get(10), OP.f32_demote_f64, OP.f32_store(2, OFF_TT + 8),
      OP.local_get(3), OP.local_get(1), OP.i32_const(1), OP.i32_shl, OP.i32_const(1), OP.i32_or, OP.i32_store(2, OFF_TT + 12),

      OP.local_get(10),
    )
  );

  // ---- Func 13: expectimax_max(board: i64, depth: i32, prob: f64) -> f64 ----
  // Params: 0=board(i64), 1=depth(i32), 2=prob(f64)
  // Locals (i32): 3=d, 4=anyMoved
  // Locals (i64): 5=nb
  // Locals (f64): 6=best, 7=val
  const f13 = makeFuncBody(
    [[2, T_I32], [1, T_I64], [2, T_F64]],
    emit(
      OP.f64_const(0.0), OP.local_set(6),
      OP.i32_const(0), OP.local_set(4),
      OP.i32_const(0), OP.local_set(3),
      OP.loop(),
        OP.local_get(0), OP.local_get(3), OP.call(F_MBOARD), OP.local_tee(5),
        OP.local_get(0), OP.i64_ne,
        OP.if(),
          OP.i32_const(1), OP.local_set(4),
          OP.local_get(5), OP.local_get(1), OP.local_get(2), OP.call(F_ECHANCE),
          OP.local_tee(7),
          OP.local_get(6), OP.f64_gt,
          OP.if(),
            OP.local_get(7), OP.local_set(6),
          OP.end,
        OP.end,
        OP.local_get(3), OP.i32_const(1), OP.i32_add, OP.local_tee(3),
        OP.i32_const(4), OP.i32_lt_s, OP.br_if(0),
      OP.end,
      // If no legal move -> 0.0 (terminal loss penalty), else best
      OP.local_get(4),
      OP.if(T_F64), OP.local_get(6),
      OP.else, OP.f64_const(0.0),
      OP.end,
    )
  );

  // ---- Func 14: find_best_move(board: i64, depth: i32) -> i32 ----
  // Params: 0=board(i64), 1=depth(i32)
  // Locals (i32): 2=d, 3=bestDir
  // Locals (i64): 4=nb
  // Locals (f64): 5=bestVal, 6=val
  const f14 = makeFuncBody(
    [[2, T_I32], [1, T_I64], [2, T_F64]],
    emit(
      OP.call(F_RESET_NODES),
      OP.call(F_CLEAR_TT),
      OP.i32_const(-1), OP.local_set(3),
      OP.f64_const(-1e18), OP.local_set(5),
      OP.i32_const(0), OP.local_set(2),
      OP.loop(),
        // Default dir score = -1e18 (illegal)
        OP.local_get(2), OP.i32_const(3), OP.i32_shl, OP.f64_const(-1e18), OP.f64_store(3, OFF_DIR_SCORES),
        OP.local_get(0), OP.local_get(2), OP.call(F_MBOARD), OP.local_tee(4),
        OP.local_get(0), OP.i64_ne,
        OP.if(),
          OP.local_get(4), OP.local_get(1), OP.f64_const(1.0), OP.call(F_ECHANCE),
          OP.local_tee(6),
          // store dir score
          OP.local_get(2), OP.i32_const(3), OP.i32_shl, OP.local_get(6), OP.f64_store(3, OFF_DIR_SCORES),
          OP.local_get(5), OP.f64_gt,
          OP.if(),
            OP.local_get(6), OP.local_set(5),
            OP.local_get(2), OP.local_set(3),
          OP.end,
        OP.end,
        OP.local_get(2), OP.i32_const(1), OP.i32_add, OP.local_tee(2),
        OP.i32_const(4), OP.i32_lt_s, OP.br_if(0),
      OP.end,
      OP.local_get(3),
    )
  );

  // ---- Func 15: get_dir_score(dir: i32) -> f64 ----
  const f15 = makeFuncBody([], emit(
    OP.local_get(0), OP.i32_const(3), OP.i32_and, OP.i32_const(3), OP.i32_shl, OP.f64_load(3, OFF_DIR_SCORES)
  ));

  // ---- Func 16: bench_moves(board: i64, iters: i32) -> i64 ----
  const f16 = makeFuncBody(
    [[1, T_I32], [1, T_I64]], // local 2=i, local 3=b
    emit(
      OP.local_get(0), OP.local_set(3),
      OP.i32_const(0), OP.local_set(2),
      OP.loop(),
        OP.local_get(3), OP.local_get(2), OP.i32_const(3), OP.i32_and, OP.call(F_MBOARD), OP.local_set(3),
        OP.local_get(2), OP.i32_const(1), OP.i32_add, OP.local_tee(2),
        OP.local_get(1), OP.i32_lt_s, OP.br_if(0),
      OP.end,
      OP.local_get(3),
    )
  );

  // ---- Func 17: set_node_limit(limit: i64) ----
  const f17 = makeFuncBody([], emit(OP.local_get(0), OP.global_set(1)));

  const exports = [
    ["memory", 2, 0],
    ["init_tables", 0, F_INIT],
    ["transpose", 0, F_TRANSPOSE],
    ["move_left", 0, F_MLEFT],
    ["move_right", 0, F_MRIGHT],
    ["move_up", 0, F_MUP],
    ["move_down", 0, F_MDOWN],
    ["move_board", 0, F_MBOARD],
    ["move_score", 0, F_MSCORE],
    ["eval_board", 0, F_EVAL],
    ["clear_tt", 0, F_CLEAR_TT],
    ["reset_nodes", 0, F_RESET_NODES],
    ["get_nodes", 0, F_GET_NODES],
    ["expectimax_chance", 0, F_ECHANCE],
    ["expectimax_max", 0, F_EMAX],
    ["find_best_move", 0, F_BEST],
    ["get_dir_score", 0, F_DIRSCORE],
    ["bench_moves", 0, F_BENCH],
    ["set_node_limit", 0, F_SET_LIMIT],
  ];

  const bytes = new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    // Type section (1)
    ...section(1, vec(types)),
    // Function section (3)
    ...section(3, vec(funcTypeIndices.map((t) => uleb(t)))),
    // Memory section (5): min 32 pages (2 MB)
    ...section(5, vec([[0x00, ...uleb(32)]])),
    // Global section (6): global 0 = mut i64 = 0 ($nodes), global 1 = mut i64 = 50000 ($nodeLimit)
    ...section(6, vec([
      [T_I64, 0x01, ...OP.i64_const(0n), ...OP.end],
      [T_I64, 0x01, ...OP.i64_const(50000n), ...OP.end],
    ])),
    // Export section (7)
    ...section(7, vec(exports.map(([name, kind, idx]) => [...strBytes(name), kind, ...uleb(idx)]))),
    // Code section (10)
    ...section(10, vec([f0, f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11, f12, f13, f14, f15, f16, f17])),
  ]);
  return bytes;
}

// =========================================================================
// MODULE 2: wasm/arena_simd.wasm (Real 128-bit WebAssembly SIMD v128 / f32x4)
// =========================================================================
function buildArenaSimdWasm() {
  // Linear memory: 1 page (64 KB)
  // 0x0000: float32[N] vector A (up to 4096 floats)
  // 0x4000: float32[N] vector B (up to 4096 floats)
  // Function 0: simd_dot_f32(len4: i32) -> f32
  //   Computes sum_{i=0..len4-1} dot4(A[4i..4i+3], B[4i..4i+3]) using true v128 f32x4.mul + f32x4.add!
  const types = [
    [0x60, 1, T_I32, 1, T_F32], // (len4: i32) -> f32
  ];
  // Locals: param 0 = len4 (number of 16-byte v128 chunks)
  //         local 1 = byteOff (i32), local 2 = limitBytes (i32), local 3 = acc (v128)
  const f0 = makeFuncBody(
    [[2, T_I32], [1, T_V128]],
    emit(
      // limitBytes = len4 << 4
      OP.local_get(0), OP.i32_const(4), OP.i32_shl, OP.local_set(2),
      OP.i32_const(0), OP.local_set(1),
      // acc = zero (local default is zero v128!)
      OP.local_get(2), OP.i32_const(0), OP.i32_gt_s,
      OP.if(),
        OP.loop(),
          OP.local_get(3),
          OP.local_get(1), OP.v128_load(4, 0x0000),
          OP.local_get(1), OP.v128_load(4, 0x4000),
          OP.f32x4_mul,
          OP.f32x4_add,
          OP.local_set(3),
          OP.local_get(1), OP.i32_const(16), OP.i32_add, OP.local_tee(1),
          OP.local_get(2), OP.i32_lt_s,
          OP.br_if(0),
        OP.end,
      OP.end,
      // Horizontal sum of 4 f32 lanes
      OP.local_get(3), OP.f32x4_extract_lane(0),
      OP.local_get(3), OP.f32x4_extract_lane(1), OP.f32_add,
      OP.local_get(3), OP.f32x4_extract_lane(2), OP.f32_add,
      OP.local_get(3), OP.f32x4_extract_lane(3), OP.f32_add,
    )
  );

  const bytes = new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...section(1, vec(types)),
    ...section(3, vec([uleb(0)])),
    ...section(5, vec([[0x00, ...uleb(1)]])),
    ...section(7, vec([
      [...strBytes("memory"), 2, 0],
      [...strBytes("simd_dot_f32"), 0, 0],
    ])),
    ...section(10, vec([f0])),
  ]);
  return bytes;
}

// ---- Build, Validate & Self-Test Both WASM Binaries ----
const engineBytes = buildArenaEngineWasm();
const simdBytes = buildArenaSimdWasm();

if (!WebAssembly.validate(engineBytes)) throw new Error("arena_engine.wasm failed WebAssembly.validate!");
if (!WebAssembly.validate(simdBytes)) throw new Error("arena_simd.wasm failed WebAssembly.validate!");

fs.writeFileSync(path.join(WASM_DIR, "arena_engine.wasm"), engineBytes);
fs.writeFileSync(path.join(WASM_DIR, "arena_simd.wasm"), simdBytes);

const engInst = new WebAssembly.Instance(new WebAssembly.Module(engineBytes)).exports;
const tInit0 = performance.now();
engInst.init_tables();
const initMs = (performance.now() - tInit0).toFixed(2);

// Verify bitboard move parity: row0 = [2, 2, 4, 0] -> nibbles 1,1,2,0 -> 0x0211
const bbTest = 0x0000000000000211n;
const bbLeft = engInst.move_left(bbTest);
if (bbLeft !== 0x0000000000000022n) {
  throw new Error(`WASM move_left mismatch: got 0x${bbLeft.toString(16)}, expected 0x22`);
}
const scLeft = engInst.move_score(bbTest, 2);
if (scLeft !== 4) throw new Error(`WASM move_score mismatch: got ${scLeft}, expected 4`);

// Verify transpose involution
const sampleBB = 0x123456789abcdef0n;
const sampleSigned = sampleBB >= 0x8000000000000000n ? sampleBB - 0x10000000000000000n : sampleBB;
if (engInst.transpose(engInst.transpose(sampleSigned)) !== sampleSigned) {
  throw new Error("WASM transpose is not an involution!");
}

// Verify SIMD v128 dot product: [1,2,3,4, 5,6,7,8] . [2,2,2,2, 1,1,1,1] = 20 + 26 = 46
const simdInst = new WebAssembly.Instance(new WebAssembly.Module(simdBytes)).exports;
const f32A = new Float32Array(simdInst.memory.buffer, 0x0000, 8);
const f32B = new Float32Array(simdInst.memory.buffer, 0x4000, 8);
f32A.set([1, 2, 3, 4, 5, 6, 7, 8]);
f32B.set([2, 2, 2, 2, 1, 1, 1, 1]);
const dotVal = simdInst.simd_dot_f32(2);
if (Math.abs(dotVal - 46) > 1e-4) throw new Error(`WASM SIMD dot mismatch: got ${dotVal}, expected 46`);

// Micro-benchmark 1,000,000 WASM bitboard moves
const tB0 = performance.now();
engInst.bench_moves(0x1234012300120001n, 1000000);
const benchMs = (performance.now() - tB0).toFixed(2);

console.log(JSON.stringify({
  ok: true,
  engineWasmBytes: engineBytes.length,
  simdWasmBytes: simdBytes.length,
  initTablesMs: Number(initMs),
  simdDotCheck: dotVal,
  oneMillionWasmMovesMs: Number(benchMs),
  movesPerSec: Math.round(1000000 / (Number(benchMs) / 1000)),
}, null, 2));
