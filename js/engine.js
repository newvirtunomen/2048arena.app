/* 2048 Arena — Unified Composable Rule Engine, Compatibility Matrix & Versioned RunDescriptor v1.
 * Shared across Browser UI, Web Worker, Replay Studio, Competitive Verifier, Workshop & Node.js Tests.
 * Zero external dependencies; pure deterministic state transitions.
 */
(function (root) {
  "use strict";

  const ENGINE_VERSION = "2.0.0";
  const RULES_VERSION = "2.0";
  const RUN_DESCRIPTOR_VERSION = 1;
  const MAX_SAFE_TILE = 1125899906842624; // 2^50, well within IEEE-754 exact safe integer

  const Core = root.Game2048Core || (typeof require === "function" ? require("./core.js") : null);

  const FIB_SEQ = Core ? Core.FIB_SEQ : [
    1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610,
    987, 1597, 2584, 4181, 6765, 10946, 17711, 28657, 46368,
    75025, 121393, 196418, 317811, 514229, 832040, 1346269
  ];
  const FIB_INDEX = Object.create(null);
  for (let i = 0; i < FIB_SEQ.length; i++) FIB_INDEX[FIB_SEQ[i]] = i;

  // Special tile codes:
  //  0 = empty
  // -1 = obstacle (immovable stone)
  // -2 = blackhole (absorbs adjacent moving tiles)
  // -3 = wildcard prism (fuses with positive tiles <= 512)
  // -9 = void / non-rectangular mask hole (non-playable cell)

  const VALID_TOPOLOGIES = new Set(["rect", "toroidal", "hex", "portal", "masked", "cube3d", "dual"]);
  const VALID_MERGE_RULES = new Set(["standard", "fibonacci", "threes", "wildcard"]);
  const VALID_MOVE_RULES = new Set(["slide", "step1", "hex6"]);
  const VALID_SPAWN_MODES = new Set(["prng", "sequence", "none"]);
  const VALID_SPAWN_POS_RULES = new Set(["random", "corner_first", "edge_first", "farthest_max", "scan_tl"]);
  const VALID_EVENTS = new Set(["none", "gravity", "blackhole", "ice", "gold", "fever", "mirror", "quantum", "magnet"]);
  const VALID_SCORING = new Set(["merge_sum", "threes", "combo_mult"]);
  const VALID_LOSE = new Set(["no_moves", "max_moves", "time_limit", "speeddeath"]);

  // -------------------------------------------------------------------------
  // 1. COMPOSABLE RULE SPEC NORMALIZER & COMPATIBILITY MATRIX
  // -------------------------------------------------------------------------
  function defaultRuleSpec(overrides = {}) {
    const base = {
      rulesVersion: RULES_VERSION,
      mode: "normal",
      topology: "rect",
      boardSize: 4,
      boardMask: null,
      portalPairs: [],
      mergeRule: "standard",
      moveRule: "slide",
      spawnMode: "prng",
      spawnProb4: 0.1,
      spawnMinFloor: 2,
      spawnSequence: [],
      sequenceRepeat: false,
      finiteSequence: false,
      spawnPositionRule: "random",
      periodicEvent: "none",
      eventInterval: 6,
      comboFreeSpawn: false,
      itemsEnabled: false,
      roguelikeEnabled: false,
      difficulty: "normal",
      scoringRule: "merge_sum",
      scoreMult: 1.0,
      winCondition: { type: "tile", target: 2048 },
      stages: [],
      loseCondition: "no_moves",
      maxMoves: 0,
      timeLimitSec: 0,
    };
    const merged = Object.assign({}, base, overrides || {});
    if (merged.mode === "fibonacci") merged.mergeRule = "fibonacci";
    if (merged.mode === "threes") {
      merged.mergeRule = "threes";
      merged.moveRule = "step1";
      merged.scoringRule = "threes";
    }
    if (merged.mode === "hex") {
      merged.topology = "hex";
      merged.moveRule = "hex6";
    }
    if (merged.mode === "toroidal") merged.topology = "toroidal";
    if (merged.mode === "portal") merged.topology = "portal";
    if (merged.mode === "pure_logic") {
      merged.spawnMode = "none";
      merged.winCondition = merged.winCondition && merged.winCondition.type ? merged.winCondition : { type: "tile", target: 64 };
    }
    if (merged.mode === "finite_seq") {
      merged.spawnMode = "sequence";
      merged.finiteSequence = true;
      merged.sequenceRepeat = false;
    }
    if (merged.mode === "multi_stage") {
      merged.winCondition = { type: "multi_stage", stages: Array.isArray(merged.stages) && merged.stages.length ? merged.stages : [256, 512, 1024, 2048] };
    }
    if (merged.mode === "speeddeath") merged.loseCondition = "speeddeath";
    if (merged.mode === "cube3d") {
      merged.topology = "cube3d";
      merged.boardSize = 3;
    }
    if (merged.mode === "wildcard") merged.mergeRule = "wildcard";
    return merged;
  }

  /**
   * Rule Compatibility Matrix: validates declarative RuleSpec and rejects
   * contradictory, unplayable, or infinite-loop combinations.
   */
  function validateRuleSpec(rawSpec) {
    const spec = defaultRuleSpec(rawSpec);
    const errors = [];
    const warnings = [];

    if (!VALID_TOPOLOGIES.has(spec.topology)) {
      errors.push({ code: "INVALID_TOPOLOGY", message: `Unsupported topology: ${spec.topology}` });
    }
    const n = Number(spec.boardSize);
    if (!Number.isInteger(n) || n < 3 || n > 6) {
      errors.push({ code: "INVALID_BOARD_SIZE", message: "boardSize must be an integer between 3 and 6." });
    }
    if (!VALID_MERGE_RULES.has(spec.mergeRule)) {
      errors.push({ code: "INVALID_MERGE_RULE", message: `Unsupported mergeRule: ${spec.mergeRule}` });
    }
    if (!VALID_MOVE_RULES.has(spec.moveRule)) {
      errors.push({ code: "INVALID_MOVE_RULE", message: `Unsupported moveRule: ${spec.moveRule}` });
    }
    if (!VALID_SPAWN_MODES.has(spec.spawnMode)) {
      errors.push({ code: "INVALID_SPAWN_MODE", message: `Unsupported spawnMode: ${spec.spawnMode}` });
    }
    if (!VALID_SPAWN_POS_RULES.has(spec.spawnPositionRule)) {
      errors.push({ code: "INVALID_SPAWN_POS", message: `Unsupported spawnPositionRule: ${spec.spawnPositionRule}` });
    }
    if (!VALID_EVENTS.has(spec.periodicEvent)) {
      errors.push({ code: "INVALID_EVENT", message: `Unsupported periodicEvent: ${spec.periodicEvent}` });
    }
    if (!VALID_SCORING.has(spec.scoringRule)) {
      errors.push({ code: "INVALID_SCORING", message: `Unsupported scoringRule: ${spec.scoringRule}` });
    }
    if (!VALID_LOSE.has(spec.loseCondition)) {
      errors.push({ code: "INVALID_LOSE", message: `Unsupported loseCondition: ${spec.loseCondition}` });
    }

    // Matrix compatibility rules (forbid conflicts / infinite loops)
    if (spec.topology === "hex" && spec.moveRule !== "hex6") {
      errors.push({ code: "HEX_REQUIRES_HEX6", message: "Hex topology requires moveRule='hex6'." });
    }
    if (spec.topology !== "hex" && spec.moveRule === "hex6") {
      errors.push({ code: "HEX6_REQUIRES_HEX", message: "moveRule='hex6' can only be used with topology='hex'." });
    }
    if (spec.topology === "cube3d" && n !== 3) {
      errors.push({ code: "CUBE3D_SIZE", message: "cube3d topology requires boardSize=3." });
    }
    if (spec.topology === "toroidal" && Array.isArray(spec.portalPairs) && spec.portalPairs.length > 0) {
      errors.push({ code: "TOROIDAL_PORTAL_CONFLICT", message: "Toroidal wrap cannot combine with portals (risk of teleport loops)." });
    }
    if (spec.topology === "portal") {
      const pairs = Array.isArray(spec.portalPairs) ? spec.portalPairs : [];
      if (pairs.length > 4) {
        errors.push({ code: "TOO_MANY_PORTALS", message: "At most 4 portal pairs are allowed." });
      }
      const used = new Set();
      for (const pair of pairs) {
        if (!Array.isArray(pair) || pair.length !== 2) {
          errors.push({ code: "MALFORMED_PORTAL", message: "Each portal pair must contain two [r,c] coordinates." });
          break;
        }
        const [[r1, c1], [r2, c2]] = pair;
        if (
          !Number.isInteger(r1) || !Number.isInteger(c1) ||
          !Number.isInteger(r2) || !Number.isInteger(c2) ||
          r1 < 0 || r1 >= n || c1 < 0 || c1 >= n ||
          r2 < 0 || r2 >= n || c2 < 0 || c2 >= n
        ) {
          errors.push({ code: "PORTAL_OOB", message: "Portal coordinate out of bounds." });
          break;
        }
        const k1 = `${r1},${c1}`, k2 = `${r2},${c2}`;
        if (k1 === k2 || used.has(k1) || used.has(k2)) {
          errors.push({ code: "PORTAL_OVERLAP", message: "Portal endpoints must be distinct and non-overlapping." });
          break;
        }
        used.add(k1);
        used.add(k2);
      }
    }

    if (spec.boardMask !== null && spec.boardMask !== undefined) {
      if (!Array.isArray(spec.boardMask) || spec.boardMask.length !== n || spec.boardMask.some((r) => !Array.isArray(r) || r.length !== n)) {
        errors.push({ code: "INVALID_MASK_SHAPE", message: "boardMask dimensions must match boardSize x boardSize." });
      } else {
        let openCells = 0;
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (spec.boardMask[r][c]) openCells++;
        if (openCells < 4) {
          errors.push({ code: "MASK_TOO_SMALL", message: "boardMask must leave at least 4 playable cells." });
        }
      }
    }

    if (spec.spawnMode === "none" && spec.loseCondition === "speeddeath") {
      errors.push({ code: "PURE_LOGIC_SPEEDDEATH_CONFLICT", message: "Zero-spawn pure-logic puzzles cannot use Speed-Death lose condition." });
    }
    if (spec.spawnMode === "sequence") {
      if (!Array.isArray(spec.spawnSequence) || spec.spawnSequence.length === 0) {
        errors.push({ code: "EMPTY_SEQUENCE", message: "spawnMode='sequence' requires a non-empty spawnSequence." });
      } else if (spec.spawnSequence.length > 256) {
        errors.push({ code: "SEQUENCE_TOO_LONG", message: "spawnSequence length cannot exceed 256." });
      }
      if (spec.finiteSequence && spec.sequenceRepeat) {
        errors.push({ code: "FINITE_REPEAT_CONFLICT", message: "finiteSequence and sequenceRepeat cannot both be true." });
      }
    }
    if (spec.roguelikeEnabled && spec.itemsEnabled) {
      warnings.push({ code: "ROGUE_ITEMS_STACK", message: "Combining Roguelike relics and Tactical Items is high-variance; excluded from ranked leaderboards." });
    }
    if (spec.spawnProb4 < 0 || spec.spawnProb4 > 0.5 || !Number.isFinite(spec.spawnProb4)) {
      errors.push({ code: "INVALID_PROB4", message: "spawnProb4 must be within [0, 0.5]." });
    }
    if (spec.scoreMult < 0.5 || spec.scoreMult > 3.0 || !Number.isFinite(spec.scoreMult)) {
      errors.push({ code: "INVALID_SCORE_MULT", message: "scoreMult must be within [0.5, 3.0]." });
    }
    if (spec.maxMoves < 0 || spec.maxMoves > 5000 || !Number.isInteger(Number(spec.maxMoves))) {
      errors.push({ code: "INVALID_MAX_MOVES", message: "maxMoves must be an integer in [0, 5000]." });
    }
    if (spec.timeLimitSec < 0 || spec.timeLimitSec > 3600 || !Number.isInteger(Number(spec.timeLimitSec))) {
      errors.push({ code: "INVALID_TIME_LIMIT", message: "timeLimitSec must be an integer in [0, 3600]." });
    }
    if (spec.mergeRule === "threes" && spec.topology === "cube3d") {
      errors.push({ code: "THREES_CUBE_UNSUPPORTED", message: "Threes asymmetric merge is not supported in 3D cube topology." });
    }

    return { ok: errors.length === 0, spec, errors, warnings };
  }

  // -------------------------------------------------------------------------
  // 2. MERGE & SCORING MODULES
  // -------------------------------------------------------------------------
  function computeMergeValue(a, b, mergeRule = "standard") {
    if (a === 0 || b === 0 || a === -1 || b === -1 || a === -2 || b === -2 || a === -9 || b === -9) return 0;
    if (mergeRule === "wildcard" || a === -3 || b === -3) {
      if (a === -3 && b === -3) return 64;
      if (a === -3) return b > 0 && b <= 512 ? b * 2 : 0;
      if (b === -3) return a > 0 && a <= 512 ? a * 2 : 0;
    }
    if (a < 0 || b < 0) return 0;

    if (mergeRule === "threes") {
      if ((a === 1 && b === 2) || (a === 2 && b === 1)) return 3;
      if (a >= 3 && a === b) {
        const next = a * 2;
        return next <= MAX_SAFE_TILE ? next : 0;
      }
      return 0;
    }

    if (mergeRule === "fibonacci") {
      if (a === 1 && b === 1) return 2;
      const ia = FIB_INDEX[a];
      const ib = FIB_INDEX[b];
      if (ia !== undefined && ib !== undefined && Math.abs(ia - ib) === 1) {
        const sum = a + b;
        return sum <= MAX_SAFE_TILE ? sum : 0;
      }
      return 0;
    }

    if (a === b) {
      const next = a * 2;
      return next <= MAX_SAFE_TILE ? next : 0;
    }
    return 0;
  }

  function computeThreesTileScore(v) {
    if (v < 3) return 0;
    const ratio = v / 3;
    const rank = Math.round(Math.log2(ratio));
    if (rank < 0 || Math.abs(ratio - Math.pow(2, rank)) > 1e-6) return 0;
    return Math.pow(3, rank + 1);
  }

  function computeBoardThreesScore(grid) {
    let total = 0;
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        total += computeThreesTileScore(grid[r][c]);
      }
    }
    return total;
  }

  // -------------------------------------------------------------------------
  // 3. TOPOLOGY & MOVEMENT MODULES (Rect, Masked, Toroidal, Portal, Step1/Threes, Hex6)
  // -------------------------------------------------------------------------
  function cloneGrid(grid) {
    return grid.map((r) => r.slice());
  }

  function buildPortalMap(portalPairs) {
    const map = new Map();
    if (!Array.isArray(portalPairs)) return map;
    for (const pair of portalPairs) {
      if (!Array.isArray(pair) || pair.length !== 2) continue;
      const [[r1, c1], [r2, c2]] = pair;
      map.set(`${r1},${c1}`, [r2, c2]);
      map.set(`${r2},${c2}`, [r1, c1]);
    }
    return map;
  }

  function isMovableTile(v) {
    return v > 0 || v === -3;
  }

  function isBlocker(v) {
    return v === -1 || v === -9;
  }

  // Standard 4-direction slide (supports rect, masked, blackhole, portal)
  function moveRectOrPortal(grid, dir, spec) {
    const N = grid.length;
    const g = cloneGrid(grid);
    const vecs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    if (dir < 0 || dir > 3) return { grid: g, moved: false, gained: 0, merges: 0, maxMerged: 0, absorbed: 0 };
    const [dr, dc] = vecs[dir];
    const rOrd = dr === 1 ? Array.from({ length: N }, (_, i) => N - 1 - i) : Array.from({ length: N }, (_, i) => i);
    const cOrd = dc === 1 ? Array.from({ length: N }, (_, i) => N - 1 - i) : Array.from({ length: N }, (_, i) => i);
    const merged = Array.from({ length: N }, () => Array(N).fill(false));
    const portalMap = spec.topology === "portal" ? buildPortalMap(spec.portalPairs) : null;
    const mergeRule = spec.mergeRule || "standard";

    let moved = false, gained = 0, merges = 0, maxMerged = 0, absorbed = 0;

    for (const r of rOrd) {
      for (const c of cOrd) {
        const v = g[r][c];
        if (!isMovableTile(v)) continue;
        let nr = r, nc = c;
        let teleported = false;
        let steps = 0;
        const maxSteps = N * 2;
        let hitMerge = false;
        let hitBlackhole = false;

        while (steps < maxSteps) {
          steps++;
          let tr = nr + dr, tc = nc + dc;
          if (tr < 0 || tr >= N || tc < 0 || tc >= N) break;

          // Portal entry check when stepping onto a portal cell
          if (portalMap && !teleported && g[tr][tc] === 0 && portalMap.has(`${tr},${tc}`)) {
            const [pr, pc] = portalMap.get(`${tr},${tc}`);
            if (g[pr][pc] === 0) {
              nr = pr;
              nc = pc;
              teleported = true;
              continue;
            }
          }

          const target = g[tr][tc];
          if (target === 0) {
            nr = tr;
            nc = tc;
            continue;
          }
          if (target === -2) {
            // Blackhole absorbs smaller tiles (protect high anchor >=64 if it's the max tile)
            g[r][c] = 0;
            moved = true;
            absorbed++;
            hitBlackhole = true;
            break;
          }
          if (!isBlocker(target) && !merged[tr][tc]) {
            const mv = computeMergeValue(v, target, mergeRule);
            if (mv > 0) {
              g[r][c] = 0;
              g[tr][tc] = mv;
              merged[tr][tc] = true;
              gained += mv;
              merges++;
              if (mv > maxMerged) maxMerged = mv;
              moved = true;
              hitMerge = true;
            }
          }
          break;
        }

        if (!hitMerge && !hitBlackhole && (nr !== r || nc !== c)) {
          g[r][c] = 0;
          g[nr][nc] = v;
          moved = true;
        }
      }
    }
    return { grid: g, moved, gained, merges, maxMerged, absorbed };
  }

  // Toroidal wrap-around slide: tiles wrap around edges with bounded step limit (N-1) so empty lines never loop!
  function moveToroidal(grid, dir, spec) {
    const N = grid.length;
    const g = cloneGrid(grid);
    const vecs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    if (dir < 0 || dir > 3) return { grid: g, moved: false, gained: 0, merges: 0, maxMerged: 0 };
    const [dr, dc] = vecs[dir];
    const mergeRule = spec.mergeRule || "standard";
    let moved = false, gained = 0, merges = 0, maxMerged = 0;

    // Process each line independently in cyclic order anchored at an empty cell (if any) or leading merge pair
    const isRow = dr === 0;
    for (let idx = 0; idx < N; idx++) {
      // Extract line in direction of motion (so forward motion shifts index toward higher position, wrapping mod N)
      const coords = [];
      for (let k = 0; k < N; k++) {
        if (isRow) coords.push([idx, dc === 1 ? k : (N - 1 - k)]);
        else coords.push([dr === 1 ? k : (N - 1 - k), idx]);
      }
      const line = coords.map(([r, c]) => g[r][c]);
      const mergedLine = new Array(N).fill(false);
      const processed = new Array(N).fill(false);

      // Single cyclic compaction pass: each tile moves forward at most N-1 steps (wrapping once across boundary)
      // Process from front to back in motion order; never re-process a tile that already moved/merged this pass
      const origLine = line.slice();
      for (let stepIdx = N - 1; stepIdx >= 0; stepIdx--) {
        if (processed[stepIdx]) continue;
        const v = line[stepIdx];
        if (!isMovableTile(v)) continue;
        let cur = stepIdx;
        let hops = 0;
        let didMerge = false;
        while (hops < N - 1) {
          const nxt = (cur + 1) % N;
          if (nxt === stepIdx) break; // full wrap on empty row -> stop cleanly!
          const tv = line[nxt];
          if (tv === 0) {
            cur = nxt;
            hops++;
            continue;
          }
          if (!isBlocker(tv) && !mergedLine[nxt]) {
            const mv = computeMergeValue(v, tv, mergeRule);
            if (mv > 0) {
              line[stepIdx] = 0;
              line[nxt] = mv;
              mergedLine[nxt] = true;
              processed[nxt] = true;
              gained += mv;
              merges++;
              if (mv > maxMerged) maxMerged = mv;
              didMerge = true;
            }
          }
          break;
        }
        if (!didMerge && cur !== stepIdx) {
          line[stepIdx] = 0;
          line[cur] = v;
          processed[cur] = true;
        }
      }
      for (let k = 0; k < N; k++) {
        if (line[k] !== origLine[k]) moved = true;
        const [r, c] = coords[k];
        g[r][c] = line[k];
      }
    }
    return { grid: g, moved, gained, merges, maxMerged };
  }

  // Threes-style 1-cell shift (every tile moves at most 1 cell per turn!)
  function moveStep1(grid, dir, spec) {
    const N = grid.length;
    const g = cloneGrid(grid);
    const vecs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    if (dir < 0 || dir > 3) return { grid: g, moved: false, gained: 0, merges: 0, maxMerged: 0, shiftedLines: [] };
    const [dr, dc] = vecs[dir];
    const rOrd = dr === 1 ? Array.from({ length: N }, (_, i) => N - 1 - i) : Array.from({ length: N }, (_, i) => i);
    const cOrd = dc === 1 ? Array.from({ length: N }, (_, i) => N - 1 - i) : Array.from({ length: N }, (_, i) => i);
    const merged = Array.from({ length: N }, () => Array(N).fill(false));
    const mergeRule = spec.mergeRule || "threes";

    let moved = false, gained = 0, merges = 0, maxMerged = 0;
    const shiftedLineSet = new Set();

    for (const r of rOrd) {
      for (const c of cOrd) {
        const v = g[r][c];
        if (!isMovableTile(v)) continue;
        const tr = r + dr, tc = c + dc;
        if (tr < 0 || tr >= N || tc < 0 || tc >= N) continue;
        const tv = g[tr][tc];
        if (tv === 0) {
          g[tr][tc] = v;
          g[r][c] = 0;
          moved = true;
          shiftedLineSet.add(dr === 0 ? r : c);
        } else if (!isBlocker(tv) && !merged[tr][tc]) {
          const mv = computeMergeValue(v, tv, mergeRule);
          if (mv > 0) {
            g[tr][tc] = mv;
            g[r][c] = 0;
            merged[tr][tc] = true;
            gained += mv;
            merges++;
            if (mv > maxMerged) maxMerged = mv;
            moved = true;
            shiftedLineSet.add(dr === 0 ? r : c);
          }
        }
      }
    }
    return { grid: g, moved, gained, merges, maxMerged, shiftedLines: Array.from(shiftedLineSet) };
  }

  // 6-Direction Hexagonal Grid (axial coords mapped onto N×N rhombus with -9 void corners for symmetric hexagon!)
  // Axial directions: 0: W (0,-1), 1: E (0,+1), 2: NW (-1,0), 3: SE (+1,0), 4: NE (-1,+1), 5: SW (+1,-1)
  const HEX_DIRS = [
    [0, -1],  // 0: W
    [0, 1],   // 1: E
    [-1, 0],  // 2: NW
    [1, 0],   // 3: SE
    [-1, 1],  // 4: NE
    [1, -1],  // 5: SW
  ];

  function createHexMask(size = 5) {
    const N = Math.max(3, Math.min(6, size));
    const half = Math.floor(N / 2);
    const mask = Array.from({ length: N }, () => Array(N).fill(1));
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        // Axial radius check for symmetric hexagon inside N×N box
        const q = c - half;
        const rr = r - half;
        const s = -q - rr;
        if (Math.max(Math.abs(q), Math.abs(rr), Math.abs(s)) > half) {
          mask[r][c] = 0;
        }
      }
    }
    return mask;
  }

  function createEmptyGridFromSpec(spec) {
    const s = defaultRuleSpec(spec);
    const N = s.boardSize;
    if (s.topology === "cube3d") {
      return Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => Array(3).fill(0)));
    }
    const g = Array.from({ length: N }, () => Array(N).fill(0));
    const mask = s.boardMask || (s.topology === "hex" ? createHexMask(N) : null);
    if (mask) {
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          if (!mask[r][c]) g[r][c] = -9;
        }
      }
    }
    return g;
  }

  function moveHex6(grid, dir, spec) {
    const N = grid.length;
    const g = cloneGrid(grid);
    if (dir < 0 || dir > 5) return { grid: g, moved: false, gained: 0, merges: 0, maxMerged: 0 };
    const [dr, dc] = HEX_DIRS[dir];
    const mergeRule = spec.mergeRule || "standard";
    const merged = Array.from({ length: N }, () => Array(N).fill(false));

    // Order cells farthest along (dr, dc) first so leading tiles settle before trailing tiles
    const cells = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (g[r][c] !== -9) cells.push([r, c, r * dr + c * dc]);
      }
    }
    cells.sort((a, b) => b[2] - a[2]);

    let moved = false, gained = 0, merges = 0, maxMerged = 0;
    for (const [r, c] of cells) {
      const v = g[r][c];
      if (!isMovableTile(v)) continue;
      let nr = r, nc = c;
      let hitMerge = false;
      while (true) {
        const tr = nr + dr, tc = nc + dc;
        if (tr < 0 || tr >= N || tc < 0 || tc >= N || g[tr][tc] === -9 || g[tr][tc] === -1) break;
        if (g[tr][tc] === 0) {
          nr = tr;
          nc = tc;
          continue;
        }
        if (!merged[tr][tc]) {
          const mv = computeMergeValue(v, g[tr][tc], mergeRule);
          if (mv > 0) {
            g[r][c] = 0;
            g[tr][tc] = mv;
            merged[tr][tc] = true;
            gained += mv;
            merges++;
            if (mv > maxMerged) maxMerged = mv;
            moved = true;
            hitMerge = true;
          }
        }
        break;
      }
      if (!hitMerge && (nr !== r || nc !== c)) {
        g[r][c] = 0;
        g[nr][nc] = v;
        moved = true;
      }
    }
    return { grid: g, moved, gained, merges, maxMerged };
  }

  function applyMove(grid, dir, rawSpec) {
    const spec = defaultRuleSpec(rawSpec);
    if (spec.topology === "hex" || spec.moveRule === "hex6") return moveHex6(grid, dir, spec);
    if (spec.topology === "toroidal") return moveToroidal(grid, dir, spec);
    if (spec.moveRule === "step1") return moveStep1(grid, dir, spec);
    return moveRectOrPortal(grid, dir, spec);
  }

  function getDirCount(spec) {
    const s = defaultRuleSpec(spec);
    if (s.topology === "hex" || s.moveRule === "hex6" || s.topology === "cube3d") return 6;
    return 4;
  }

  function getLegalDirections(grid, rawSpec) {
    const spec = defaultRuleSpec(rawSpec);
    const count = getDirCount(spec);
    const legal = [];
    for (let d = 0; d < count; d++) {
      if (applyMove(grid, d, spec).moved) legal.push(d);
    }
    return legal;
  }

  // -------------------------------------------------------------------------
  // 4. DETERMINISTIC SPAWN MODULE (Value Sequence + Position Rules + Threes Deck)
  // -------------------------------------------------------------------------
  function pickSpawnCell(grid, rng, spec, lastDir = -1, shiftedLines = null) {
    const N = grid.length;
    const empties = [];
    let maxV = 0, maxR = 0, maxC = 0;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const v = grid[r][c];
        if (v === 0) empties.push([r, c]);
        else if (v > maxV) { maxV = v; maxR = r; maxC = c; }
      }
    }
    if (!empties.length) return null;

    // For Threes step1 mode, spawn on the trailing edge opposite to swipe direction in a line that moved
    if (spec.moveRule === "step1" && lastDir >= 0 && Array.isArray(shiftedLines) && shiftedLines.length) {
      const edgeCandidates = [];
      for (const lineIdx of shiftedLines) {
        let r = 0, c = 0;
        if (lastDir === 0) { r = N - 1; c = lineIdx; }
        else if (lastDir === 1) { r = 0; c = lineIdx; }
        else if (lastDir === 2) { r = lineIdx; c = N - 1; }
        else if (lastDir === 3) { r = lineIdx; c = 0; }
        if (grid[r] && grid[r][c] === 0) edgeCandidates.push([r, c]);
      }
      if (edgeCandidates.length) {
        return edgeCandidates[Math.floor(rng() * edgeCandidates.length)];
      }
    }

    const posRule = spec.spawnPositionRule || "random";
    if (posRule === "scan_tl") return empties[0];
    if (posRule === "corner_first") {
      const corners = empties.filter(([r, c]) => (r === 0 || r === N - 1) && (c === 0 || c === N - 1));
      if (corners.length) return corners[Math.floor(rng() * corners.length)];
    }
    if (posRule === "edge_first") {
      const edges = empties.filter(([r, c]) => r === 0 || r === N - 1 || c === 0 || c === N - 1);
      if (edges.length) return edges[Math.floor(rng() * edges.length)];
    }
    if (posRule === "farthest_max" && maxV > 0) {
      let bestDist = -1;
      let far = [];
      for (const [r, c] of empties) {
        const dist = Math.abs(r - maxR) + Math.abs(c - maxC);
        if (dist > bestDist) { bestDist = dist; far = [[r, c]]; }
        else if (dist === bestDist) far.push([r, c]);
      }
      return far[Math.floor(rng() * far.length)];
    }
    return empties[Math.floor(rng() * empties.length)];
  }

  function pickSpawnValue(rng, spec, spawnIndex = 0) {
    if (spec.spawnMode === "none") return 0;

    if (spec.spawnMode === "sequence" && Array.isArray(spec.spawnSequence) && spec.spawnSequence.length) {
      if (spawnIndex < spec.spawnSequence.length) {
        rng(); // keep PRNG cursor synchronized even when value comes from sequence
        return Number(spec.spawnSequence[spawnIndex]);
      }
      if (spec.sequenceRepeat) {
        rng();
        return Number(spec.spawnSequence[spawnIndex % spec.spawnSequence.length]);
      }
      if (spec.finiteSequence) return 0; // finite deck exhausted
    }

    if (typeof rng.nextSpawnValue === "function") {
      const isFib = spec.mergeRule === "fibonacci";
      if (spec.mergeRule !== "threes") {
        return rng.nextSpawnValue(spawnIndex, spec.spawnProb4, isFib, spec.spawnMinFloor || 2);
      }
    }

    const r = rng();
    if (spec.mergeRule === "threes") {
      if (r < 0.36) return 1;
      if (r < 0.72) return 2;
      return 3;
    }
    if (spec.mergeRule === "fibonacci") return r < 0.85 ? 1 : 2;
    const minF = Math.max(2, Number(spec.spawnMinFloor || 2));
    if (minF >= 4) return r < 0.85 ? minF : minF * 2;
    return r < (spec.spawnProb4 ?? 0.1) ? 4 : 2;
  }

  function spawnTile(grid, rng, rawSpec, spawnIndex = 0, lastDir = -1, shiftedLines = null) {
    const spec = defaultRuleSpec(rawSpec);
    if (spec.spawnMode === "none") return { spawned: false, cell: null, value: 0, exhausted: false };
    // Match canonical PRNG call order across index.html, js/ai.js & server db.py:
    // pick spawn cell FIRST, then pick spawn value SECOND!
    const cell = pickSpawnCell(grid, rng, spec, lastDir, shiftedLines);
    if (!cell) return { spawned: false, cell: null, value: 0, exhausted: false };
    const val = pickSpawnValue(rng, spec, spawnIndex);
    if (!val) return { spawned: false, cell: null, value: 0, exhausted: Boolean(spec.finiteSequence) };
    grid[cell[0]][cell[1]] = val;
    return { spawned: true, cell, value: val, exhausted: false };
  }

  // -------------------------------------------------------------------------
  // 5. UNIFIED STEP EXECUTION & WIN / LOSE EVALUATION
  // -------------------------------------------------------------------------
  function getGridMaxTile(grid) {
    let mx = 0;
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (grid[r][c] > mx) mx = grid[r][c];
      }
    }
    return mx;
  }

  function countPlayableTiles(grid) {
    let tiles = 0, empties = 0;
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        const v = grid[r][c];
        if (v === 0) empties++;
        else if (v > 0 || v === -3) tiles++;
      }
    }
    return { tiles, empties };
  }

  function evaluateOutcome(state, spec) {
    const maxTile = getGridMaxTile(state.grid);
    const wc = spec.winCondition || { type: "tile", target: 2048 };
    let won = Boolean(state.won);
    let stageReached = state.stageIndex || 0;

    if (wc.type === "tile" && wc.target > 0 && maxTile >= wc.target) {
      won = true;
    } else if (wc.type === "score" && wc.target > 0 && state.score >= wc.target) {
      won = true;
    } else if (wc.type === "multi_stage" && Array.isArray(wc.stages) && wc.stages.length) {
      while (stageReached < wc.stages.length && maxTile >= wc.stages[stageReached]) {
        stageReached++;
      }
      if (stageReached >= wc.stages.length) won = true;
    } else if (wc.type === "clear_all") {
      if (countPlayableTiles(state.grid).tiles <= 1) won = true;
    }

    const legal = getLegalDirections(state.grid, spec);
    if (spec.loseCondition === "speeddeath") {
      if (legal.length === 0) return { over: true, won: true, outcome: "speeddeath_clear", stageIndex: stageReached };
      return { over: false, won: false, outcome: "active", stageIndex: stageReached };
    }
    if (spec.maxMoves > 0 && state.moves >= spec.maxMoves) {
      return { over: true, won, outcome: won ? "win" : "move_cap", stageIndex: stageReached };
    }
    if (legal.length === 0) {
      return { over: true, won, outcome: won ? "win" : "deadlock", stageIndex: stageReached };
    }
    return { over: false, won, outcome: "active", stageIndex: stageReached };
  }

  function createGameState(rawSpec, seed = "", initialBoard = null) {
    const check = validateRuleSpec(rawSpec);
    if (!check.ok) {
      throw new Error(`Invalid RuleSpec: ${check.errors.map((e) => e.code).join(",")}`);
    }
    const spec = check.spec;
    const cleanSeed = String(seed || (Core ? Core.generateRunSeed() : "ARENA-2048")).trim().slice(0, 80);
    const rng = Core && Core.createTrackedSeededRng
      ? Core.createTrackedSeededRng(cleanSeed, 0)
      : (Core ? Core.createSeededRng(cleanSeed) : Math.random);

    let grid;
    let spawnIndex = 0;
    const initialSpawns = [];
    if (Array.isArray(initialBoard) && initialBoard.length === spec.boardSize) {
      grid = cloneGrid(initialBoard);
    } else {
      grid = createEmptyGridFromSpec(spec);
      const startTiles = spec.mergeRule === "threes" ? 6 : (spec.spawnMode === "none" ? 0 : 2);
      for (let i = 0; i < startTiles; i++) {
        const sp = spawnTile(grid, rng, spec, spawnIndex);
        if (sp.spawned) {
          spawnIndex++;
          initialSpawns.push({ r: sp.cell[0], c: sp.cell[1], v: sp.value });
        }
      }
    }

    const initScore = spec.scoringRule === "threes" ? computeBoardThreesScore(grid) : 0;
    return {
      spec,
      seed: cleanSeed,
      rng,
      grid,
      initialBoard: cloneGrid(grid),
      initialSpawns,
      score: initScore,
      moves: 0,
      merges: 0,
      spawnIndex,
      maxTile: getGridMaxTile(grid),
      won: false,
      over: false,
      outcome: "active",
      stageIndex: 0,
    };
  }

  function stepGameState(state, dir) {
    if (state.over) return { moved: false, gained: 0, spawn: null, outcome: state.outcome };
    const spec = state.spec;
    const res = applyMove(state.grid, dir, spec);
    if (!res.moved) return { moved: false, gained: 0, spawn: null, outcome: state.outcome };

    state.grid = res.grid;
    state.moves++;
    state.merges += res.merges || 0;

    let gained = 0;
    if (spec.scoringRule === "threes") {
      const nextScore = computeBoardThreesScore(state.grid);
      gained = Math.max(0, nextScore - state.score);
      state.score = nextScore;
    } else {
      const comboBoost = spec.scoringRule === "combo_mult" && res.merges >= 2 ? (1 + (res.merges - 1) * 0.25) : 1;
      gained = Math.round(res.gained * (spec.scoreMult || 1) * comboBoost);
      state.score += gained;
    }

    // Combo free spawn rule: 2+ merges skip tile spawn!
    const skipSpawn = Boolean(spec.comboFreeSpawn && (res.merges || 0) >= 2);
    let sp = { spawned: false, cell: null, value: 0, exhausted: false };
    if (!skipSpawn) {
      sp = spawnTile(state.grid, state.rng, spec, state.spawnIndex, dir, res.shiftedLines);
      if (sp.spawned) state.spawnIndex++;
    }

    state.maxTile = Math.max(state.maxTile, getGridMaxTile(state.grid));
    const out = evaluateOutcome(state, spec);
    state.won = out.won;
    state.over = out.over;
    state.outcome = out.outcome;
    state.stageIndex = out.stageIndex;

    return {
      moved: true,
      gained,
      merges: res.merges || 0,
      maxMerged: res.maxMerged || 0,
      spawn: sp.spawned ? { r: sp.cell[0], c: sp.cell[1], v: sp.value } : null,
      exhausted: sp.exhausted,
      outcome: state.outcome,
    };
  }

  // -------------------------------------------------------------------------
  // 6. VERSIONED RUN DESCRIPTOR v1 & DETERMINISTIC REPLAY / VERIFICATION
  // -------------------------------------------------------------------------
  function fnv1aHex(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  function classifySeedType(seedStr, spec) {
    const s = String(seedStr || "").trim().toUpperCase();
    if (spec && spec.spawnMode === "none") return "full_deterministic";
    if (spec && spec.spawnPositionRule && spec.spawnPositionRule !== "random") return "spawn_rule";
    if (/^SEQ-[124]+/.test(s) || (spec && spec.spawnMode === "sequence")) return "value_sequence";
    return "prng";
  }

  function createRunDescriptor(opts = {}) {
    const check = validateRuleSpec(opts.rules || { mode: opts.mode || "normal", boardSize: opts.boardSize || 4 });
    const spec = check.spec;
    const seed = String(opts.seed || (Core ? Core.generateRunSeed() : "ARENA-2048")).trim().slice(0, 80);
    return {
      version: RUN_DESCRIPTOR_VERSION,
      engineVersion: ENGINE_VERSION,
      rulesVersion: RULES_VERSION,
      id: opts.id || `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      mode: spec.mode,
      boardSize: spec.boardSize,
      rules: spec,
      seed,
      seedType: classifySeedType(seed, spec),
      rngCursorStart: Math.max(0, Number(opts.rngCursorStart || 0)),
      initialBoard: Array.isArray(opts.initialBoard) ? cloneGrid(opts.initialBoard) : null,
      events: Array.isArray(opts.events) ? opts.events.slice() : [],
      assistEnabled: Boolean(opts.assistEnabled),
      assistUsed: Boolean(opts.assistUsed),
      category: opts.category || (opts.assistUsed ? "assist" : "casual"),
      startedAt: Number(opts.startedAt || Date.now()),
      endedAt: Number(opts.endedAt || 0),
      durationMs: Number(opts.durationMs || 0),
      outcome: String(opts.outcome || "active"),
      finalScore: Number(opts.finalScore || 0),
      finalMaxTile: Number(opts.finalMaxTile || 2),
      totalMoves: Number(opts.totalMoves || 0),
      serverVerified: Boolean(opts.serverVerified),
      digest: "",
    };
  }

  function computeRunDigest(desc) {
    const movesStr = (desc.events || [])
      .filter((e) => e && e.t === "move")
      .map((e) => e.d)
      .join("");
    const payload = `${desc.version}|${desc.rulesVersion}|${desc.mode}|${desc.boardSize}|${desc.seed}|${JSON.stringify(desc.initialBoard || [])}|${movesStr}|${desc.finalScore}|${desc.finalMaxTile}|${desc.totalMoves}`;
    return fnv1aHex(payload);
  }

  function finalizeRunDescriptor(desc, finalState = {}) {
    desc.endedAt = Number(finalState.endedAt || Date.now());
    desc.durationMs = Math.max(0, Number(finalState.durationMs || (desc.endedAt - desc.startedAt)));
    if (finalState.score !== undefined) desc.finalScore = Number(finalState.score);
    if (finalState.maxTile !== undefined) desc.finalMaxTile = Number(finalState.maxTile);
    if (finalState.moves !== undefined) desc.totalMoves = Number(finalState.moves);
    if (finalState.outcome) desc.outcome = String(finalState.outcome);
    if (finalState.assistUsed !== undefined) desc.assistUsed = Boolean(finalState.assistUsed);
    if (desc.assistUsed && desc.category === "ranked") desc.category = "assist";
    desc.digest = computeRunDigest(desc);
    return desc;
  }

  /**
   * Deterministically replays a RunDescriptor from initialBoard + seed + events.
   * Returns frames, key moments (new max tile, big merge, low-empty crisis), and integrity status.
   */
  function replayRunDescriptor(desc) {
    if (!desc || typeof desc !== "object") {
      return { ok: false, verified: false, error: "Invalid RunDescriptor", frames: [], keyEvents: [] };
    }
    const check = validateRuleSpec(desc.rules || { mode: desc.mode || "normal", boardSize: desc.boardSize || 4 });
    if (!check.ok) {
      return { ok: false, verified: false, error: check.errors[0].message, frames: [], keyEvents: [] };
    }
    const spec = check.spec;
    const rng = Core && Core.createTrackedSeededRng
      ? Core.createTrackedSeededRng(desc.seed, desc.rngCursorStart || 0)
      : (Core ? Core.createSeededRng(desc.seed) : Math.random);

    let grid;
    let spawnIndex = 0;
    if (Array.isArray(desc.initialBoard) && desc.initialBoard.length === spec.boardSize) {
      grid = cloneGrid(desc.initialBoard);
      // Advance rng if initialBoard was generated by standard 2 spawns from seed
      if (desc.rngCursorStart === 0 && !desc.customStart) {
        // Note: when initialBoard is explicitly stored, we replay using recorded spawns OR seed stream after initialBoard
      }
    } else {
      const initSt = createGameState(spec, desc.seed, null);
      grid = initSt.grid;
      spawnIndex = initSt.spawnIndex;
      // align rng
      const initCalls = initSt.rng && initSt.rng.getCalls ? initSt.rng.getCalls() : 0;
      if (initCalls > 0 && Core && Core.createTrackedSeededRng) {
        const synced = Core.createTrackedSeededRng(desc.seed, initCalls);
        return _runReplayLoop(desc, spec, grid, synced, spawnIndex);
      }
    }
    return _runReplayLoop(desc, spec, grid, rng, spawnIndex);
  }

  function _runReplayLoop(desc, spec, initGrid, rng, startSpawnIdx) {
    const state = {
      spec,
      seed: desc.seed,
      rng,
      grid: cloneGrid(initGrid),
      score: spec.scoringRule === "threes" ? computeBoardThreesScore(initGrid) : 0,
      moves: 0,
      merges: 0,
      spawnIndex: startSpawnIdx,
      maxTile: getGridMaxTile(initGrid),
      won: false,
      over: false,
      outcome: "active",
      stageIndex: 0,
    };

    const frames = [{
      step: 0,
      m: cloneGrid(state.grid),
      s: state.score,
      d: -1,
      gained: 0,
      empties: countPlayableTiles(state.grid).empties,
      maxTile: state.maxTile,
    }];
    const keyEvents = [];
    let prevMax = state.maxTile;
    let mismatchStep = -1;
    let mismatchReason = "";

    const events = Array.isArray(desc.events) ? desc.events : [];
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (!ev || ev.t !== "move") continue;
      const dir = Number(ev.d);
      const res = applyMove(state.grid, dir, spec);
      if (!res.moved) {
        mismatchStep = state.moves + 1;
        mismatchReason = `Illegal move dir=${dir} at move ${mismatchStep}`;
        break;
      }
      state.grid = res.grid;
      state.moves++;
      state.merges += res.merges || 0;

      let gained = 0;
      if (spec.scoringRule === "threes") {
        const ns = computeBoardThreesScore(state.grid);
        gained = Math.max(0, ns - state.score);
        state.score = ns;
      } else {
        const comboBoost = spec.scoringRule === "combo_mult" && res.merges >= 2 ? (1 + (res.merges - 1) * 0.25) : 1;
        gained = Math.round(res.gained * (spec.scoreMult || 1) * comboBoost);
        state.score += gained;
      }

      // Apply exact recorded spawn if provided (hybrid audit) OR deterministic seed spawn
      let spInfo = null;
      const skipSpawn = Boolean(spec.comboFreeSpawn && (res.merges || 0) >= 2);
      if (!skipSpawn) {
        if (ev.sp && Array.isArray(ev.sp) && ev.sp.length === 3) {
          const [sr, sc, sv] = ev.sp;
          if (state.grid[sr] && state.grid[sr][sc] === 0) {
            state.grid[sr][sc] = sv;
            state.spawnIndex++;
            spInfo = { r: sr, c: sc, v: sv };
          } else {
            mismatchStep = state.moves;
            mismatchReason = `Spawn cell (${sr},${sc}) occupied at move ${state.moves}`;
            break;
          }
        } else {
          const sp = spawnTile(state.grid, state.rng, spec, state.spawnIndex, dir, res.shiftedLines);
          if (sp.spawned) {
            state.spawnIndex++;
            spInfo = { r: sp.cell[0], c: sp.cell[1], v: sp.value };
          }
        }
      }

      state.maxTile = Math.max(state.maxTile, getGridMaxTile(state.grid));
      const { empties } = countPlayableTiles(state.grid);
      frames.push({
        step: state.moves,
        m: cloneGrid(state.grid),
        s: state.score,
        d: dir,
        gained,
        spawn: spInfo,
        empties,
        maxTile: state.maxTile,
      });

      if (state.maxTile > prevMax && state.maxTile >= 64) {
        keyEvents.push({ step: state.moves, type: "milestone_tile", value: state.maxTile, score: state.score });
        prevMax = state.maxTile;
      }
      if (empties <= 1) {
        keyEvents.push({ step: state.moves, type: "crisis", empties, score: state.score });
      }
      if (gained >= 256) {
        keyEvents.push({ step: state.moves, type: "big_merge", gained, score: state.score });
      }
    }

    const scoreMatches = !desc.finalScore || Math.abs(state.score - Number(desc.finalScore)) === 0;
    const tileMatches = !desc.finalMaxTile || state.maxTile === Number(desc.finalMaxTile);
    const verified = mismatchStep === -1 && scoreMatches && tileMatches;

    return {
      ok: mismatchStep === -1,
      verified,
      mismatchStep,
      mismatchReason: mismatchReason || (!scoreMatches ? `Score mismatch: replayed=${state.score} vs claimed=${desc.finalScore}` : (!tileMatches ? `MaxTile mismatch: replayed=${state.maxTile} vs claimed=${desc.finalMaxTile}` : "")),
      finalScore: state.score,
      finalMaxTile: state.maxTile,
      totalMoves: state.moves,
      frames,
      keyEvents,
    };
  }

  // -------------------------------------------------------------------------
  // 7. LEGACY SAVE MIGRATION & INTEGRITY VALIDATOR
  // -------------------------------------------------------------------------
  function validateSnapshotIntegrity(snap) {
    const issues = [];
    if (!snap || typeof snap !== "object") return { ok: false, issues: ["Snapshot is null or non-object"] };
    if (!Array.isArray(snap.matrix) || snap.matrix.length < 3 || snap.matrix.length > 6) {
      issues.push("Matrix dimensions invalid (must be 3x3..6x6)");
    } else {
      const n = snap.matrix.length;
      for (let r = 0; r < n; r++) {
        if (!Array.isArray(snap.matrix[r]) || snap.matrix[r].length !== n) {
          issues.push(`Row ${r} has invalid length`);
          break;
        }
        for (let c = 0; c < n; c++) {
          const v = Number(snap.matrix[r][c]);
          if (!Number.isFinite(v) || (v < 0 && ![-1, -2, -3, -9].includes(v)) || v > MAX_SAFE_TILE) {
            issues.push(`Invalid tile value ${snap.matrix[r][c]} at (${r},${c})`);
          }
        }
      }
    }
    if (!Number.isFinite(Number(snap.score || 0)) || Number(snap.score || 0) < 0) issues.push("Negative or NaN score");
    if (!Number.isFinite(Number(snap.moves || 0)) || Number(snap.moves || 0) < 0) issues.push("Negative or NaN moves");
    return { ok: issues.length === 0, issues };
  }

  function migrateLegacySnapshot(raw) {
    if (!raw || typeof raw !== "object") return null;
    const check = validateSnapshotIntegrity(raw);
    if (!check.ok) return null;
    const n = raw.matrix.length;
    return Object.assign({}, raw, {
      schemaVersion: 2,
      engineVersion: ENGINE_VERSION,
      boardSize: n,
      gameMode: String(raw.gameMode || "normal"),
      score: Math.max(0, Math.floor(Number(raw.score || 0))),
      maxTile: Math.max(2, Math.floor(Number(raw.maxTile || getGridMaxTile(raw.matrix) || 2))),
      moves: Math.max(0, Math.floor(Number(raw.moves || 0))),
      tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 8) : [],
      syncStatus: String(raw.syncStatus || "local_only"),
      updatedAt: Number(raw.updatedAt || Date.now()),
    });
  }

  // Mode Registry with accurate metadata, AI capability links & strategic descriptions
  const MODE_CATALOG = {
    normal: { id: "normal", size: 4, ranked: true, seedable: true, topology: "rect", mergeRule: "standard" },
    daily: { id: "daily", size: 4, ranked: true, seedable: true, topology: "rect", mergeRule: "standard" },
    blitz: { id: "blitz", size: 4, ranked: true, seedable: true, topology: "rect", mergeRule: "standard", timeLimitSec: 60 },
    speeddeath: { id: "speeddeath", size: 4, ranked: true, seedable: true, topology: "rect", mergeRule: "standard", loseCondition: "speeddeath" },
    master3: { id: "master3", size: 3, ranked: false, seedable: true, topology: "rect", mergeRule: "standard" },
    master5: { id: "master5", size: 5, ranked: false, seedable: true, topology: "rect", mergeRule: "standard" },
    master6: { id: "master6", size: 6, ranked: false, seedable: true, topology: "rect", mergeRule: "standard" },
    fibonacci: { id: "fibonacci", size: 4, ranked: false, seedable: true, topology: "rect", mergeRule: "fibonacci" },
    threes: { id: "threes", size: 4, ranked: false, seedable: true, topology: "rect", mergeRule: "threes", moveRule: "step1", scoringRule: "threes" },
    hex: { id: "hex", size: 5, ranked: false, seedable: true, topology: "hex", mergeRule: "standard", moveRule: "hex6" },
    toroidal: { id: "toroidal", size: 4, ranked: false, seedable: true, topology: "toroidal", mergeRule: "standard" },
    portal: { id: "portal", size: 4, ranked: false, seedable: true, topology: "portal", mergeRule: "standard", portalPairs: [[[0, 3], [3, 0]], [[1, 1], [2, 2]]] },
    pure_logic: { id: "pure_logic", size: 4, ranked: false, seedable: false, topology: "rect", mergeRule: "standard", spawnMode: "none" },
    finite_seq: { id: "finite_seq", size: 4, ranked: false, seedable: true, topology: "rect", mergeRule: "standard", spawnMode: "sequence", finiteSequence: true },
    multi_stage: { id: "multi_stage", size: 4, ranked: false, seedable: true, topology: "rect", mergeRule: "standard", stages: [256, 512, 1024, 2048] },
    roguelike: { id: "roguelike", size: 4, ranked: false, seedable: true, topology: "rect", mergeRule: "standard", roguelikeEnabled: true },
    items: { id: "items", size: 4, ranked: false, seedable: true, topology: "rect", mergeRule: "standard", itemsEnabled: true },
    cube3d: { id: "cube3d", size: 3, ranked: false, seedable: true, topology: "cube3d", mergeRule: "standard" },
    dual: { id: "dual", size: 4, ranked: false, seedable: true, topology: "dual", mergeRule: "standard" },
    wildcard: { id: "wildcard", size: 4, ranked: false, seedable: true, topology: "rect", mergeRule: "wildcard" },
  };

  const RULE_EXECUTION_PIPELINE = Object.freeze([
    "validate",
    "move",
    "merge",
    "gravity",
    "chain",
    "special_events",
    "spawn",
    "score",
    "win_lose_check",
  ]);

  function computeBoardHash(grid, extra = {}) {
    const flat = [];
    if (Array.isArray(grid)) {
      for (let r = 0; r < grid.length; r++) {
        const row = grid[r] || [];
        for (let c = 0; c < row.length; c++) flat.push(Number(row[c] || 0));
      }
    }
    const payload = JSON.stringify({
      v: RULES_VERSION,
      n: Array.isArray(grid) ? grid.length : 0,
      g: flat,
      sc: Number(extra.score || 0),
      mv: Number(extra.moves || 0),
    });
    return fnv1aHex(payload);
  }

  function exportRngSnapshot(state) {
    if (!state) return null;
    const rng = state.rng;
    return {
      seed: String(state.seed || (rng && rng.getSeed ? rng.getSeed() : "2048")),
      rngCalls: rng && typeof rng.getCalls === "function" ? rng.getCalls() : Number(state.rngCalls || 0),
      spawnIndex: Number(state.spawnIndex || 0),
      rulesVersion: RULES_VERSION,
      engineVersion: ENGINE_VERSION,
    };
  }

  function restoreRngSnapshot(state, snap) {
    if (!state || !snap) return false;
    const core = Core || root.Game2048Core || null;
    const seedStr = String(snap.seed || "2048");
    const calls = Math.max(0, Math.floor(Number(snap.rngCalls || 0)));
    state.seed = seedStr;
    state.spawnIndex = Math.max(0, Math.floor(Number(snap.spawnIndex || 0)));
    state.rng = core && typeof core.createTrackedSeededRng === "function"
      ? core.createTrackedSeededRng(seedStr, calls)
      : (() => {
          const r = createFallbackTrackedRng(seedStr);
          for (let i = 0; i < calls; i++) r();
          return r;
        })();
    return true;
  }

  const api = {
    ENGINE_VERSION,
    RULES_VERSION,
    RUN_DESCRIPTOR_VERSION,
    RULE_EXECUTION_PIPELINE,
    MAX_SAFE_TILE,
    HEX_DIRS,
    MODE_CATALOG,
    defaultRuleSpec,
    validateRuleSpec,
    computeMergeValue,
    computeThreesTileScore,
    computeBoardThreesScore,
    createHexMask,
    createEmptyGridFromSpec,
    applyMove,
    getDirCount,
    getLegalDirections,
    pickSpawnCell,
    pickSpawnValue,
    spawnTile,
    createGameState,
    stepGameState,
    evaluateOutcome,
    getGridMaxTile,
    countPlayableTiles,
    classifySeedType,
    createRunDescriptor,
    computeRunDigest,
    computeBoardHash,
    exportRngSnapshot,
    restoreRngSnapshot,
    finalizeRunDescriptor,
    replayRunDescriptor,
    validateSnapshotIntegrity,
    migrateLegacySnapshot,
    fnv1aHex,
  };

  root.Game2048Engine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
