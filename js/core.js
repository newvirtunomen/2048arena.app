/* Decoupled pure 2048 Rule Engine, Seeded PRNG (Mulberry32), and Board URL Codec.
 * Shared single source of truth between browser UI (index.html) and Node.js automated tests.
 */
(function (root) {
  "use strict";

  const FIB_SEQ = [
    1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610,
    987, 1597, 2584, 4181, 6765, 10946, 17711, 28657, 46368,
    75025, 121393, 196418, 317811, 514229
  ];
  const FIB_POW_MAP = [2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192];

  function getMergeResult(a, b, mode) {
    if (a === 0 || b === 0 || a === -1 || b === -1 || a === -2 || b === -2) return 0;
    if (a === -3 || b === -3) {
      if (a === -3 && b === -3) return 64;
      // Wildcard ★ fuses with tiles up to 512 (max output 1024); 1024+ must be forged cleanly!
      return a === -3 ? (b > 0 && b <= 512 ? b * 2 : 0) : (a > 0 && a <= 512 ? a * 2 : 0);
    }
    if (a < 0 || b < 0) return 0;
    if (mode === "fibonacci") {
      if (a === 1 && b === 1) return 2;
      const ia = FIB_SEQ.indexOf(a);
      const ib = FIB_SEQ.indexOf(b);
      if (ia >= 0 && ib >= 0 && Math.abs(ia - ib) === 1) return a + b;
      return 0;
    }
    return a === b ? a * 2 : 0;
  }

  function mapColorKeyVal(val, mode) {
    if (mode === "fibonacci" && val > 0) {
      const idx = FIB_SEQ.indexOf(val);
      if (idx >= 0) return idx < FIB_POW_MAP.length ? FIB_POW_MAP[idx] : 16384;
    }
    return val;
  }

  function createSeededRng(seedStr) {
    let h = 2166136261 >>> 0;
    const s = String(seedStr || "2048");
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    let a = h >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const SEED_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

  function generateRunSeed() {
    let a = "", b = "";
    for (let i = 0; i < 4; i++) {
      a += SEED_ALPHABET[Math.floor(Math.random() * SEED_ALPHABET.length)];
      b += SEED_ALPHABET[Math.floor(Math.random() * SEED_ALPHABET.length)];
    }
    return `${a}-${b}`;
  }

  function parseSequenceSeed(seedStr) {
    const s = String(seedStr || "").trim().toUpperCase();
    // Support up to 256 values (1/2/3/4) plus optional repeat flag (R) and salt
    const m = s.match(/^SEQ(R?)-([1234]{1,256})(?:-([A-Z0-9]{1,12}))?$/);
    if (!m) return null;
    const repeat = m[1] === "R";
    const digits = m[2];
    const salt = m[3] || "SEQ";
    const values = [];
    for (let i = 0; i < digits.length; i++) values.push(Number(digits[i]));
    return { values, salt, digits, repeat, raw: `SEQ${repeat ? "R" : ""}-${digits}-${salt}` };
  }

  function encodeSequenceSeed(valuesArr, salt = "", opts = {}) {
    const digits = [];
    const maxLen = Math.max(2, Math.min(256, Number(opts.maxLen || 256)));
    if (Array.isArray(valuesArr)) {
      for (const raw of valuesArr) {
        const v = Number(raw);
        if (v === 1 || v === 2 || v === 3 || v === 4) digits.push(String(v));
        if (digits.length >= maxLen) break;
      }
    }
    if (!digits.length) digits.push("2", "2");
    let cleanSalt = String(salt || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
    if (!cleanSalt) {
      for (let i = 0; i < 4; i++) cleanSalt += SEED_ALPHABET[Math.floor(Math.random() * SEED_ALPHABET.length)];
    }
    const prefix = opts && opts.repeat ? "SEQR" : "SEQ";
    return `${prefix}-${digits.join("")}-${cleanSalt}`;
  }

  function combineSequenceSeeds(seedA, seedB, salt = "") {
    const a = parseSequenceSeed(seedA);
    const b = parseSequenceSeed(seedB);
    const merged = []
      .concat(a ? a.values : [2, 2])
      .concat(b ? b.values : [2, 4])
      .slice(0, 256);
    return encodeSequenceSeed(merged, salt || (a ? a.salt : "COMB"));
  }

  function repeatSequencePattern(valuesArr, times = 2, salt = "") {
    const base = Array.isArray(valuesArr) ? valuesArr.filter((v) => v === 1 || v === 2 || v === 3 || v === 4) : [2, 4];
    const out = [];
    const reps = Math.max(1, Math.min(128, Math.floor(Number(times || 2))));
    for (let i = 0; i < reps && out.length < 256; i++) {
      for (const v of base) {
        if (out.length >= 256) break;
        out.push(v);
      }
    }
    return encodeSequenceSeed(out, salt);
  }

  function createTrackedSeededRng(seedStr, initialCalls = 0) {
    const cleanSeed = String(seedStr || "2048").trim().slice(0, 280) || "2048";
    const seqInfo = parseSequenceSeed(cleanSeed);
    const baseRng = createSeededRng(seqInfo ? seqInfo.raw : cleanSeed);
    let calls = 0;
    const skip = Math.max(0, Math.min(50000, Math.floor(Number(initialCalls || 0) || 0)));
    for (let i = 0; i < skip; i++) {
      baseRng();
      calls++;
    }
    const fn = function () {
      calls++;
      return baseRng();
    };
    fn.getCalls = () => calls;
    fn.getSeed = () => (seqInfo ? seqInfo.raw : cleanSeed);
    fn.getSeqInfo = () => seqInfo;
    fn.nextSpawnValue = (spawnIdx = 0, prob4 = 0.1, isFib = false, minFloor = 2) => {
      const r = fn();
      const idx = Math.max(0, Math.floor(Number(spawnIdx || 0)));
      if (seqInfo && (idx < seqInfo.values.length || seqInfo.repeat)) {
        const sv = seqInfo.values[idx % seqInfo.values.length];
        if (minFloor >= 4) return sv >= 4 ? minFloor * 2 : minFloor;
        if (isFib) return sv === 1 ? 1 : 2;
        return sv === 4 ? 4 : (sv === 3 ? 3 : 2);
      }
      if (isFib) return r < 0.85 ? 1 : 2;
      if (minFloor >= 4) return r < 0.85 ? minFloor : minFloor * 2;
      const p4 = Math.max(0, Math.min(0.5, Number(prob4 ?? 0.1)));
      return r < p4 ? 4 : 2;
    };
    return fn;
  }

  function getTodayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  function moveMatrixPure(mat, dir, mode) {
    const N = mat.length;
    const g = mat.map(r => r.slice());
    const vecs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    const [dr, dc] = vecs[dir];
    const rOrd = dr === 1 ? Array.from({ length: N }, (_, i) => N - 1 - i) : Array.from({ length: N }, (_, i) => i);
    const cOrd = dc === 1 ? Array.from({ length: N }, (_, i) => N - 1 - i) : Array.from({ length: N }, (_, i) => i);
    const merged = Array.from({ length: N }, () => Array(N).fill(false));
    let moved = false, gained = 0, maxMerged = 0, comboMerges = 0;

    for (const r of rOrd) {
      for (const c of cOrd) {
        const v = g[r][c];
        if (v === 0 || v === -1 || v === -2 || (v < 0 && v !== -3)) continue;
        let nr = r, nc = c;
        while (true) {
          const tr = nr + dr, tc = nc + dc;
          if (tr < 0 || tr >= N || tc < 0 || tc >= N || g[tr][tc] !== 0) break;
          nr = tr; nc = tc;
        }
        const xr = nr + dr, xc = nc + dc;
        const mv = (xr >= 0 && xr < N && xc >= 0 && xc < N && !merged[xr][xc])
          ? getMergeResult(v, g[xr][xc], mode)
          : 0;
        if (mv > 0) {
          g[r][c] = 0;
          g[xr][xc] = mv;
          merged[xr][xc] = true;
          gained += mv;
          comboMerges++;
          if (mv > maxMerged) maxMerged = mv;
          moved = true;
        } else if (nr !== r || nc !== c) {
          g[r][c] = 0;
          g[nr][nc] = v;
          moved = true;
        }
      }
    }
    return { grid: g, moved, gained, maxMerged, comboMerges };
  }

  function encodeBoardPayload(payload) {
    const json = JSON.stringify(payload);
    if (typeof Buffer !== "undefined") {
      return Buffer.from(json, "utf8").toString("base64url");
    }
    return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function decodeBoardPayload(raw) {
    if (!raw) return null;
    try {
      if (typeof Buffer !== "undefined") {
        return JSON.parse(Buffer.from(String(raw), "base64url").toString("utf8"));
      }
      const b64 = String(raw).replace(/-/g, "+").replace(/_/g, "/");
      const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
      return JSON.parse(decodeURIComponent(escape(atob(b64 + pad))));
    } catch {
      return null;
    }
  }

  const api = {
    FIB_SEQ,
    FIB_POW_MAP,
    getMergeResult,
    mapColorKeyVal,
    createSeededRng,
    createTrackedSeededRng,
    generateRunSeed,
    parseSequenceSeed,
    encodeSequenceSeed,
    combineSequenceSeeds,
    repeatSequencePattern,
    getTodayKey,
    moveMatrixPure,
    encodeBoardPayload,
    decodeBoardPayload
  };

  root.Game2048Core = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
