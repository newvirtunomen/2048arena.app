/* 2048 Arena v5.0.0 — Unified Deterministic Game Engine 5.0 (UI-Free, Cross-Platform) */
(function (root) {
  "use strict";

  const ENGINE_VERSION = "6.0.0";
  const RULES_VERSION = "6.0";

  // Canonical Fibonacci sequence (30 terms — unified single source of truth)
  const FIB_SEQ = Object.freeze([
    1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597,
    2584, 4181, 6765, 10946, 17711, 28657, 46368, 75025, 121393, 196418,
    317811, 514229, 832040, 1346269
  ]);
  const FIB_INDEX = new Map(FIB_SEQ.map((v, i) => [v, i]));

  // Canonical mode alias normalizer (eliminates cross-module drift)
  const MODE_ALIASES = Object.freeze({
    classic: "normal",
    classic_4x4: "normal",
    masked_cross: "cross_mask",
    finite_seq: "finite_deck",
    dynamic_world: "dynamic_worlds",
    puzzle_foundry: "foundry",
  });

  function normalizeModeId(id) {
    const raw = String(id || "normal").trim().toLowerCase();
    return MODE_ALIASES[raw] || raw || "normal";
  }

  // =========================================================================
  // 1. CANONICAL DETERMINISTIC PRNG (Exact Bit-for-Bit Parity with Python SDK)
  // =========================================================================
  function hashSeed32(seed) {
    if (typeof seed === "number" && Number.isFinite(seed)) {
      return (seed >>> 0) || 0x9e3779b9;
    }
    const str = String(seed == null ? "2048-arena-v5" : seed);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 0x9e3779b9;
  }

  // Stateless pure Mulberry32 step: given u32 state -> { state: nextU32, value: float in [0, 1) }
  function mulberry32Step(stateU32) {
    const next = (stateU32 + 0x6d2b79f5) >>> 0;
    let t = next;
    t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;
    t = (t ^ (t + Math.imul(t ^ (t >>> 7), t | 61))) >>> 0;
    const out = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return { state: next, value: out };
  }

  // Canonical 64-bit Dual-FNV1a string hash (identical in JS & Python SDK)
  function hashString64(str) {
    const s = String(str);
    let h1 = 0x811c9dc5 >>> 0;
    let h2 = 0x811c9dc5 >>> 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s.charCodeAt(i);
      h1 ^= ch;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (ch ^ ((i * 31) & 0xff));
      h2 = Math.imul(h2, 0x01000193) >>> 0;
    }
    return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
  }

  function cloneGrid(grid) {
    return grid.map((r) => r.slice());
  }

  function getMaxTile(grid) {
    let mx = 0;
    for (let r = 0; r < grid.length; r++) {
      const row = grid[r];
      for (let c = 0; c < row.length; c++) {
        if (row[c] > mx) mx = row[c];
      }
    }
    return mx;
  }

  function countEmpty(grid) {
    let n = 0;
    for (let r = 0; r < grid.length; r++) {
      const row = grid[r];
      for (let c = 0; c < row.length; c++) {
        if (row[c] === 0) n++;
      }
    }
    return n;
  }

  // =========================================================================
  // 2. UNIFIED STATISTICS HELPERS (Single Source of Truth)
  // =========================================================================
  function wilson95(wins, n) {
    if (!n || n <= 0) return { p: 0, lo: 0, hi: 0, n: 0 };
    const z = 1.959963984540054;
    const z2 = z * z;
    const p = wins / n;
    const denom = 1 + z2 / n;
    const center = (p + z2 / (2 * n)) / denom;
    const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
    return {
      p: Number(p.toFixed(4)),
      lo: Number(Math.max(0, center - margin).toFixed(4)),
      hi: Number(Math.min(1, center + margin).toFixed(4)),
      n,
    };
  }

  function computeQuantiles(values) {
    const arr = (values || []).filter((x) => Number.isFinite(x)).slice().sort((a, b) => a - b);
    const n = arr.length;
    if (!n) return { n: 0, min: 0, p25: 0, median: 0, mean: 0, p75: 0, p90: 0, p95: 0, max: 0, std: 0 };
    const q = (p) => {
      const idx = Math.max(0, Math.min(n - 1, Math.floor((n - 1) * p)));
      return arr[idx];
    };
    const sum = arr.reduce((a, b) => a + b, 0);
    const mean = sum / n;
    const variance = arr.reduce((acc, v) => acc + (v - mean) ** 2, 0) / n;
    return {
      n,
      min: arr[0],
      p25: q(0.25),
      median: n % 2 ? arr[(n - 1) / 2] : (arr[n / 2 - 1] + arr[n / 2]) / 2,
      mean: Number(mean.toFixed(2)),
      p75: q(0.75),
      p90: q(0.90),
      p95: q(0.95),
      max: arr[n - 1],
      std: Number(Math.sqrt(variance).toFixed(2)),
    };
  }

  // =========================================================================
  // 3. CANONICAL RULESET V5 SCHEMA & COMPETITIVE LOCK
  // =========================================================================
  function createRuleSetV5(overrides = {}) {
    const modeId = normalizeModeId(overrides.modeId || overrides.mode || "normal");
    const competitive = Boolean(overrides.competitive);
    const rows = Math.max(2, Math.min(8, Math.floor(Number(overrides.rows || overrides.boardSize || (modeId === "3x3" ? 3 : modeId === "5x5" ? 5 : modeId === "6x6" ? 6 : 4)))));
    const cols = Math.max(2, Math.min(8, Math.floor(Number(overrides.cols || overrides.boardSize || rows))));
    const mergeRule = overrides.mergeRule || (modeId === "fibonacci" ? "fibonacci" : modeId === "threes" ? "threes" : "standard");
    const topology = overrides.topology || (modeId === "toroidal" ? "toroidal" : modeId === "hex6" ? "hex6" : modeId === "portal" ? "portal" : "rect");
    const spawnProb4 = Math.max(0, Math.min(1, Number(overrides.spawnProb4 ?? (mergeRule === "fibonacci" ? 0.15 : 0.1))));
    const goalTile = Math.max(0, Math.floor(Number(overrides.goalTile ?? (mergeRule === "fibonacci" ? 2584 : mergeRule === "threes" ? 1536 : 2048))));
    const moveLimit = Math.max(0, Math.floor(Number(overrides.moveLimit || (modeId === "move_limit" ? 150 : 0))));
    const timeLimitSec = Math.max(0, Math.floor(Number(overrides.timeLimitSec || (modeId === "blitz" ? 60 : 0))));
    const endlessAfterGoal = overrides.endlessAfterGoal !== false;
    const conveyorRow = overrides.conveyorRow != null ? Number(overrides.conveyorRow) : (modeId === "conveyor" ? Math.min(1, rows - 1) : -1);
    const fogEnabled = Boolean(overrides.fogEnabled || modeId === "fog");
    const bombInterval = Math.max(0, Math.floor(Number(overrides.bombInterval ?? (modeId === "bomb" ? 10 : 0))));

    // Hard competitive lock: competitive sessions NEVER allow undo, hints, or AI assist
    const allowUndo = competitive ? false : (overrides.allowUndo !== false);
    const allowHints = competitive ? false : (overrides.allowHints !== false);
    const allowAiAssist = competitive ? false : (overrides.allowAiAssist !== false);

    return {
      ruleVersion: RULES_VERSION,
      modeId,
      topology,
      rows,
      cols,
      mergeRule,
      spawnProb4,
      spawnValues: Array.isArray(overrides.spawnValues) ? overrides.spawnValues.slice() : null,
      goalTile,
      moveLimit,
      timeLimitSec,
      endlessAfterGoal,
      competitive,
      allowUndo,
      allowHints,
      allowAiAssist,
      conveyorRow,
      fogEnabled,
      bombInterval,
      obstacles: Array.isArray(overrides.obstacles) ? overrides.obstacles.map((p) => [p[0], p[1]]) : [],
      blackholes: Array.isArray(overrides.blackholes) ? overrides.blackholes.map((p) => [p[0], p[1]]) : [],
      portals: Array.isArray(overrides.portals) ? overrides.portals.map((p) => Object.assign({}, p)) : [],
      terrains: overrides.terrains ? JSON.parse(JSON.stringify(overrides.terrains)) : null,
      customArl: overrides.customArl ? JSON.parse(JSON.stringify(overrides.customArl)) : null,
      finiteDeck: Array.isArray(overrides.finiteDeck) ? overrides.finiteDeck.slice() : null,
    };
  }

  // =========================================================================
  // 4. CANONICAL MERGE & SLIDE KERNEL (Consistent across Standard/Fib/Threes/Blackhole/Toroidal)
  // =========================================================================
  function canPairMerge(a, b, mergeRule) {
    if (a <= 0 || b <= 0) return false;
    if (mergeRule === "fibonacci") {
      if (a === 1 && b === 1) return true;
      const ia = FIB_INDEX.get(a);
      const ib = FIB_INDEX.get(b);
      return ia !== undefined && ib !== undefined && Math.abs(ia - ib) === 1;
    }
    if (mergeRule === "threes") {
      if ((a === 1 && b === 2) || (a === 2 && b === 1)) return true;
      return a >= 3 && a === b;
    }
    return a === b;
  }

  function mergePairValue(a, b, mergeRule) {
    if (mergeRule === "fibonacci" || mergeRule === "threes") return a + b;
    return a + b;
  }

  // Slide a 1D line toward index 0, handling obstacles (-1), holes (-9), and blackholes (-2) consistently.
  // Unified Blackhole rule: absorbs tiles < 64 for 0 score; tiles >= 64 bounce safely off the blackhole.
  function slideLine(line, mergeRule) {
    const n = line.length;
    const out = line.slice();
    let gained = 0;
    let merges = 0;
    let absorbed = 0;
    let changed = false;

    let segStart = 0;
    while (segStart < n) {
      while (segStart < n && (out[segStart] === -1 || out[segStart] === -9 || out[segStart] === -2)) {
        segStart++;
      }
      if (segStart >= n) break;
      let segEnd = segStart;
      while (segEnd < n && out[segEnd] !== -1 && out[segEnd] !== -9 && out[segEnd] !== -2) {
        segEnd++;
      }
      const hasLeadingBlackhole = segStart > 0 && out[segStart - 1] === -2;
      const vals = [];
      for (let i = segStart; i < segEnd; i++) {
        if (out[i] > 0) vals.push(out[i]);
      }

      // If segment leads directly into a blackhole at segStart - 1, first tile < 64 is absorbed
      let startIdx = 0;
      if (hasLeadingBlackhole && vals.length > 0 && vals[0] < 64) {
        absorbed++;
        startIdx = 1;
      }

      const merged = [];
      for (let i = startIdx; i < vals.length; i++) {
        if (i + 1 < vals.length && canPairMerge(vals[i], vals[i + 1], mergeRule)) {
          const mv = mergePairValue(vals[i], vals[i + 1], mergeRule);
          merged.push(mv);
          gained += mv;
          merges++;
          i++;
        } else {
          merged.push(vals[i]);
        }
      }

      for (let i = segStart; i < segEnd; i++) {
        const nextVal = merged[i - segStart] || 0;
        if (out[i] !== nextVal) changed = true;
        out[i] = nextVal;
      }
      segStart = segEnd;
    }

    return { line: out, gained, merges, absorbed, changed };
  }

  // Toroidal slide (wraps around across edges, strictly 1 merge per tile, zero double-merge & zero infinite loop)
  function slideLineToroidal(line, mergeRule) {
    const n = line.length;
    if (line.some((v) => v < 0)) return slideLine(line, mergeRule);
    const nonZero = [];
    for (let i = 0; i < n; i++) if (line[i] > 0) nonZero.push(line[i]);
    if (nonZero.length === 0) return { line: line.slice(), gained: 0, merges: 0, absorbed: 0, changed: false };
    let gained = 0, merges = 0;
    const merged = [];
    let startIdx = 0;
    let endIdx = nonZero.length;
    // Wrap-around merge between boundary tiles (first & last non-zero in the ring) — locked so it never double-merges!
    if (nonZero.length >= 2 && canPairMerge(nonZero[0], nonZero[nonZero.length - 1], mergeRule)) {
      const mv = mergePairValue(nonZero[0], nonZero[nonZero.length - 1], mergeRule);
      merged.push(mv);
      gained += mv;
      merges++;
      startIdx = 1;
      endIdx = nonZero.length - 1;
    }
    for (let i = startIdx; i < endIdx; i++) {
      if (i + 1 < endIdx && canPairMerge(nonZero[i], nonZero[i + 1], mergeRule)) {
        const mv = mergePairValue(nonZero[i], nonZero[i + 1], mergeRule);
        merged.push(mv);
        gained += mv;
        merges++;
        i++;
      } else {
        merged.push(nonZero[i]);
      }
    }
    const out = new Array(n).fill(0);
    for (let i = 0; i < merged.length; i++) out[i] = merged[i];
    let changed = false;
    for (let i = 0; i < n; i++) if (out[i] !== line[i]) changed = true;
    return { line: out, gained, merges, absorbed: 0, changed };
  }

  // Canonical directions: 0=Up, 1=Down, 2=Left, 3=Right (exact match with js/core.js & js/engine.js)
  function applyBoardMove(grid, dir, rules) {
    const R = grid.length;
    const C = grid[0].length;
    const mergeRule = rules.mergeRule || "standard";
    const slideFn = rules.topology === "toroidal" ? slideLineToroidal : slideLine;
    const next = cloneGrid(grid);
    let gained = 0;
    let merges = 0;
    let absorbed = 0;
    let changed = false;

    if (dir === 2 || dir === 3) {
      for (let r = 0; r < R; r++) {
        const line = dir === 2 ? next[r].slice() : next[r].slice().reverse();
        const res = slideFn(line, mergeRule);
        const finalLine = dir === 2 ? res.line : res.line.reverse();
        next[r] = finalLine;
        gained += res.gained;
        merges += res.merges;
        absorbed += res.absorbed;
        if (res.changed) changed = true;
      }
    } else if (dir === 0 || dir === 1) {
      for (let c = 0; c < C; c++) {
        const col = [];
        for (let r = 0; r < R; r++) col.push(next[r][c]);
        const line = dir === 0 ? col : col.reverse();
        const res = slideFn(line, mergeRule);
        const finalCol = dir === 0 ? res.line : res.line.reverse();
        for (let r = 0; r < R; r++) next[r][c] = finalCol[r];
        gained += res.gained;
        merges += res.merges;
        absorbed += res.absorbed;
        if (res.changed) changed = true;
      }
    } else {
      return { grid: next, gained: 0, merges: 0, absorbed: 0, changed: false };
    }

    // Optional Portal pair transfer: if a portal entrance receives a tile and exit is empty, teleport it
    if (changed && rules.portals && rules.portals.length) {
      for (const p of rules.portals) {
        if (!p.from || !p.to) continue;
        const [fr, fc] = p.from;
        const [tr, tc] = p.to;
        if (fr >= 0 && fr < R && fc >= 0 && fc < C && tr >= 0 && tr < R && tc >= 0 && tc < C) {
          if (next[fr][fc] > 0 && next[tr][tc] === 0) {
            next[tr][tc] = next[fr][fc];
            next[fr][fc] = 0;
          }
        }
      }
    }

    return { grid: next, gained, merges, absorbed, changed };
  }

  function spawnDeterministicTile(grid, rngState, rules, deckCursor) {
    const empties = [];
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (grid[r][c] === 0) empties.push([r, c]);
      }
    }
    if (!empties.length) {
      return { spawned: false, rngState, deckCursor, cell: null, value: 0 };
    }

    const stepPos = mulberry32Step(rngState);
    let curRng = stepPos.state;
    const pickIdx = Math.floor(stepPos.value * empties.length);
    const [r, c] = empties[pickIdx];

    let val = 2;
    let nextDeckCursor = deckCursor || 0;
    if (rules.finiteDeck && rules.finiteDeck.length) {
      if (nextDeckCursor >= rules.finiteDeck.length) {
        return { spawned: false, rngState: curRng, deckCursor: nextDeckCursor, cell: null, value: 0, deckExhausted: true };
      }
      val = Number(rules.finiteDeck[nextDeckCursor]) || 2;
      nextDeckCursor++;
    } else if (rules.mergeRule === "fibonacci") {
      const stepVal = mulberry32Step(curRng);
      curRng = stepVal.state;
      val = stepVal.value < rules.spawnProb4 ? 2 : 1;
    } else if (rules.mergeRule === "threes") {
      const stepVal = mulberry32Step(curRng);
      curRng = stepVal.state;
      val = stepVal.value < 0.34 ? 1 : (stepVal.value < 0.68 ? 2 : 3);
    } else {
      const stepVal = mulberry32Step(curRng);
      curRng = stepVal.state;
      val = stepVal.value < rules.spawnProb4 ? 4 : 2;
    }

    grid[r][c] = val;
    return { spawned: true, rngState: curRng, deckCursor: nextDeckCursor, cell: [r, c], value: val };
  }

  // =========================================================================
  // 5. CANONICAL SESSION V5 LIFECYCLE, HASHING, UNDO & REPLAY VERIFICATION
  // =========================================================================
  function computeStateHash(session) {
    const payload = JSON.stringify({
      rv: session.rules.ruleVersion,
      m: session.rules.modeId,
      g: session.grid,
      s: session.score,
      mv: session.moves,
      r: session.rngState >>> 0,
      st: session.status,
    });
    return hashString64(payload);
  }

  function getLegalDirectionsForGrid(grid, rules) {
    const dirs = [];
    for (let d = 0; d < 4; d++) {
      if (applyBoardMove(grid, d, rules).changed) dirs.push(d);
    }
    return dirs;
  }

  function createSession(config = {}) {
    const rules = createRuleSetV5(config.rules || config);
    const seed = config.seed != null && String(config.seed).length ? String(config.seed) : `V5-${Date.now().toString(36)}`;
    let rngState = hashSeed32(seed);
    let deckCursor = 0;

    // Competitive sessions ALWAYS derive initial grid strictly from seed (forbids customStart forgery)
    const allowCustomInitial = !rules.competitive && Array.isArray(config.initialGrid) && config.initialGrid.length === rules.rows;
    let grid;
    if (allowCustomInitial) {
      grid = cloneGrid(config.initialGrid);
    } else {
      grid = Array.from({ length: rules.rows }, () => new Array(rules.cols).fill(0));
      for (const [or, oc] of rules.obstacles) {
        if (or >= 0 && or < rules.rows && oc >= 0 && oc < rules.cols) grid[or][oc] = -1;
      }
      for (const [br, bc] of rules.blackholes) {
        if (br >= 0 && br < rules.rows && bc >= 0 && bc < rules.cols) grid[br][bc] = -2;
      }
      const initialSpawns = Math.max(1, Math.min(4, Number(config.initialSpawns || 2)));
      for (let i = 0; i < initialSpawns; i++) {
        const sp = spawnDeterministicTile(grid, rngState, rules, deckCursor);
        rngState = sp.rngState;
        deckCursor = sp.deckCursor;
      }
    }

    const session = {
      engineVersion: ENGINE_VERSION,
      sessionId: config.sessionId || `sess5_${hashString64(`${seed}:${Date.now()}`).slice(0, 12)}`,
      seed,
      rules,
      customStart: allowCustomInitial,
      initialGrid: cloneGrid(grid),
      initialRngState: rngState >>> 0,
      grid,
      rngState: rngState >>> 0,
      deckCursor,
      score: 0,
      maxTile: getMaxTile(grid),
      goalReached: false,
      moves: 0,
      turn: 0,
      status: "active",
      endReason: null,
      undoStack: [],
      actions: [],
      events: [{ turn: 0, type: "session_created", seed, modeId: rules.modeId, competitive: rules.competitive }],
      stateHash: "",
      metadata: Object.assign({ createdAt: Date.now() }, config.metadata || {}),
    };
    if (!getLegalDirectionsForGrid(session.grid, rules).length) {
      session.status = "lost";
      session.endReason = "no_legal_moves";
    }
    session.stateHash = computeStateHash(session);
    return session;
  }

  function getLegalActions(session) {
    if (!session || session.status !== "active") return [];
    const dirs = getLegalDirectionsForGrid(session.grid, session.rules);
    return dirs.map((dir) => ({ type: "move", dir }));
  }

  function applyAction(session, action) {
    if (!session || session.status !== "active") {
      return { ok: false, error: "SESSION_NOT_ACTIVE", session };
    }
    if (!action || action.type !== "move" || !Number.isInteger(action.dir) || action.dir < 0 || action.dir > 3) {
      return { ok: false, error: "INVALID_ACTION", session };
    }

    const prevSnapshot = (!session.rules.competitive && session.rules.allowUndo)
      ? {
          grid: cloneGrid(session.grid),
          score: session.score,
          maxTile: session.maxTile,
          moves: session.moves,
          turn: session.turn,
          rngState: session.rngState >>> 0,
          deckCursor: session.deckCursor,
          goalReached: session.goalReached,
          status: session.status,
          endReason: session.endReason,
        }
      : null;

    const mv = applyBoardMove(session.grid, action.dir, session.rules);
    if (!mv.changed) {
      return { ok: false, error: "ILLEGAL_MOVE_NO_CHANGE", session };
    }

    if (prevSnapshot) {
      session.undoStack.push(prevSnapshot);
      if (session.undoStack.length > 50) session.undoStack.shift();
    }

    session.grid = mv.grid;
    session.score += mv.gained;
    session.moves += 1;
    session.turn += 1;

    // Optional ARL 5.0 custom trigger hook (strictly sandboxed)
    let arlTrace = null;
    if (session.rules.customArl && root.Game2048ARL && root.Game2048EngineV4) {
      const rt = root.Game2048EngineV4.createUniversalState({
        mode: "arl_v5",
        masterSeed: session.seed,
        boards: [{ id: "main", rows: session.rules.rows, cols: session.rules.cols, grid: session.grid }],
        extra: { flags: {}, skipNextSpawn: false },
      });
      rt.boards[0].score = session.score;
      const metrics = {
        turn: session.turn,
        score: session.score,
        maxTile: getMaxTile(session.grid),
        merges: mv.merges,
        empties: countEmpty(session.grid),
        gained: mv.gained,
      };
      const t1 = root.Game2048ARL.executeARLTrigger(session.rules.customArl, "on_move", rt, metrics);
      const t2 = mv.merges > 0 ? root.Game2048ARL.executeARLTrigger(session.rules.customArl, "on_merge", rt, metrics) : { debugTrace: [] };
      session.score = rt.boards[0].score;
      session.grid = rt.boards[0].grid;
      arlTrace = [...t1.debugTrace, ...t2.debugTrace];
      if (!rt.extra.skipNextSpawn) {
        const sp = spawnDeterministicTile(session.grid, session.rngState, session.rules, session.deckCursor);
        session.rngState = sp.rngState;
        session.deckCursor = sp.deckCursor;
      }
    } else {
      const sp = spawnDeterministicTile(session.grid, session.rngState, session.rules, session.deckCursor);
      session.rngState = sp.rngState;
      session.deckCursor = sp.deckCursor;
      session.lastSpawnCell = sp.cell;
    }

    // Engine 6.0 Strategic Mutators: Conveyor Belt, Timed Bomb & Fog Visibility
    if (session.rules.conveyorRow >= 0 && session.rules.conveyorRow < session.rules.rows) {
      const cr = session.rules.conveyorRow;
      const row = session.grid[cr];
      const movableCols = [];
      for (let c = 0; c < row.length; c++) if (row[c] >= 0) movableCols.push(c);
      if (movableCols.length >= 2) {
        const lastVal = row[movableCols[movableCols.length - 1]];
        for (let i = movableCols.length - 1; i > 0; i--) row[movableCols[i]] = row[movableCols[i - 1]];
        row[movableCols[0]] = lastVal;
      }
    }
    if (session.rules.bombInterval > 0) {
      // Tick expired bomb-lock cells
      if (session.bombLock && session.bombLock.turnsLeft > 0) {
        session.bombLock.turnsLeft--;
        if (session.bombLock.turnsLeft === 0 && session.grid[session.bombLock.r][session.bombLock.c] === -1) {
          session.grid[session.bombLock.r][session.bombLock.c] = 0;
          session.bombLock = null;
        }
      }
      if (session.activeBomb) {
        const b = session.activeBomb;
        if (session.grid[b.r][b.c] === 0 || session.grid[b.r][b.c] > b.val) {
          // Defused by moving/merging!
          session.score += 128;
          session.events.push({ turn: session.turn, type: "bomb_defused", bonus: 128 });
          session.activeBomb = null;
        } else {
          b.turnsLeft--;
          if (b.turnsLeft <= 0) {
            session.grid[b.r][b.c] = -1;
            session.bombLock = { r: b.r, c: b.c, turnsLeft: 4 };
            session.events.push({ turn: session.turn, type: "bomb_detonated", cell: [b.r, b.c] });
            session.activeBomb = null;
          }
        }
      }
      if (!session.activeBomb && session.moves > 0 && session.moves % session.rules.bombInterval === 0) {
        const cands = [];
        for (let r = 0; r < session.rules.rows; r++) {
          for (let c = 0; c < session.rules.cols; c++) {
            if (session.grid[r][c] > 0 && session.grid[r][c] <= 16) cands.push([r, c, session.grid[r][c]]);
          }
        }
        if (cands.length) {
          const [br, bc, bv] = cands[session.moves % cands.length];
          session.activeBomb = { r: br, c: bc, val: bv, turnsLeft: 6 };
          session.events.push({ turn: session.turn, type: "bomb_armed", cell: [br, bc], turnsLeft: 6 });
        }
      }
    }

    session.maxTile = getMaxTile(session.grid);
    session.actions.push({ t: session.turn, d: action.dir });

    const ev = {
      turn: session.turn,
      type: "move",
      dir: action.dir,
      gained: mv.gained,
      merges: mv.merges,
      score: session.score,
      maxTile: session.maxTile,
    };
    if (arlTrace && arlTrace.length) ev.arlTrace = arlTrace;
    session.events.push(ev);
    if (session.events.length > 500) session.events.splice(1, session.events.length - 500);

    // Win / Loss evaluation
    if (session.rules.goalTile > 0 && session.maxTile >= session.rules.goalTile && !session.goalReached) {
      session.goalReached = true;
      session.events.push({ turn: session.turn, type: "goal_reached", goalTile: session.rules.goalTile });
      if (!session.rules.endlessAfterGoal) {
        session.status = "won";
        session.endReason = "goal_reached";
      }
    }
    if (session.status === "active" && session.rules.moveLimit > 0 && session.moves >= session.rules.moveLimit) {
      session.status = session.goalReached ? "won" : "lost";
      session.endReason = "move_limit_reached";
    }
    if (session.status === "active" && !getLegalDirectionsForGrid(session.grid, session.rules).length) {
      session.status = session.goalReached ? "won" : "lost";
      session.endReason = "no_legal_moves";
    }

    session.stateHash = computeStateHash(session);
    return {
      ok: true,
      gained: mv.gained,
      merges: mv.merges,
      status: session.status,
      stateHash: session.stateHash,
      session,
    };
  }

  function undo(session) {
    if (!session) return { ok: false, error: "NO_SESSION" };
    if (session.rules.competitive || !session.rules.allowUndo) {
      return { ok: false, error: "COMPETITIVE_ASSIST_FORBIDDEN" };
    }
    if (!session.undoStack.length) {
      return { ok: false, error: "UNDO_STACK_EMPTY" };
    }
    const prev = session.undoStack.pop();
    session.grid = prev.grid;
    session.score = prev.score;
    session.maxTile = prev.maxTile;
    session.moves = prev.moves;
    session.turn = prev.turn;
    session.rngState = prev.rngState >>> 0;
    session.deckCursor = prev.deckCursor;
    session.goalReached = prev.goalReached;
    session.status = prev.status;
    session.endReason = prev.endReason;
    session.actions.pop();
    session.events.push({ turn: session.turn, type: "undo" });
    session.stateHash = computeStateHash(session);
    return { ok: true, session };
  }

  function requestAssist(session, assistKind = "hint") {
    if (!session) return { ok: false, error: "NO_SESSION" };
    if (session.rules.competitive) {
      return { ok: false, error: "COMPETITIVE_ASSIST_FORBIDDEN", assistKind };
    }
    if (assistKind === "hint" && !session.rules.allowHints) {
      return { ok: false, error: "HINTS_DISABLED" };
    }
    if (assistKind === "ai" && !session.rules.allowAiAssist) {
      return { ok: false, error: "AI_ASSIST_DISABLED" };
    }
    return { ok: true, assistKind };
  }

  function serializeState(session) {
    return JSON.stringify({
      protocolVersion: 5,
      engineVersion: session.engineVersion,
      sessionId: session.sessionId,
      seed: session.seed,
      rules: session.rules,
      customStart: Boolean(session.customStart),
      initialGrid: session.initialGrid,
      initialRngState: session.initialRngState >>> 0,
      grid: session.grid,
      rngState: session.rngState >>> 0,
      deckCursor: session.deckCursor,
      score: session.score,
      maxTile: session.maxTile,
      goalReached: session.goalReached,
      moves: session.moves,
      turn: session.turn,
      status: session.status,
      endReason: session.endReason,
      actions: session.actions,
      stateHash: session.stateHash,
      metadata: session.metadata,
    });
  }

  function deserializeState(input) {
    const data = typeof input === "string" ? JSON.parse(input) : input;
    if (!data || typeof data !== "object" || !Array.isArray(data.grid)) {
      throw new Error("INVALID_SESSION_PAYLOAD");
    }
    const rules = createRuleSetV5(data.rules || {});
    const session = {
      engineVersion: data.engineVersion || ENGINE_VERSION,
      sessionId: String(data.sessionId || "restored"),
      seed: String(data.seed || ""),
      rules,
      customStart: Boolean(data.customStart) && !rules.competitive,
      initialGrid: Array.isArray(data.initialGrid) ? cloneGrid(data.initialGrid) : cloneGrid(data.grid),
      initialRngState: (Number(data.initialRngState) >>> 0),
      grid: cloneGrid(data.grid),
      rngState: (Number(data.rngState) >>> 0),
      deckCursor: Number(data.deckCursor || 0),
      score: Number(data.score || 0),
      maxTile: Number(data.maxTile || getMaxTile(data.grid)),
      goalReached: Boolean(data.goalReached),
      moves: Number(data.moves || 0),
      turn: Number(data.turn || data.moves || 0),
      status: String(data.status || "active"),
      endReason: data.endReason || null,
      undoStack: [],
      actions: Array.isArray(data.actions) ? data.actions.map((a) => ({ t: Number(a.t || 0), d: Number(a.d) })) : [],
      events: [{ turn: Number(data.turn || 0), type: "session_deserialized" }],
      stateHash: "",
      metadata: data.metadata || {},
    };
    const computed = computeStateHash(session);
    session.stateHash = computed;
    if (data.stateHash && data.stateHash !== computed) {
      return { ok: false, error: "STATE_HASH_MISMATCH", expectedHash: data.stateHash, computedHash: computed, session };
    }
    return { ok: true, session };
  }

  function exportReplayEnvelope(session) {
    return {
      protocolVersion: 5,
      engineVersion: session.engineVersion,
      ruleVersion: session.rules.ruleVersion,
      seed: session.seed,
      rules: session.rules,
      customStart: Boolean(session.customStart),
      initialGrid: session.customStart ? cloneGrid(session.initialGrid) : undefined,
      actions: session.actions.map((a) => a.d),
      claimedScore: session.score,
      claimedMaxTile: session.maxTile,
      claimedMoves: session.moves,
      claimedStatus: session.status,
      claimedTerminalHash: session.stateHash,
    };
  }

  function replayAndVerify(envelope) {
    if (!envelope || typeof envelope !== "object" || !Array.isArray(envelope.actions)) {
      return { verified: false, error: "MALFORMED_REPLAY" };
    }
    const rules = createRuleSetV5(envelope.rules || {});
    // Competitive security gate: competitive replays CANNOT use customStart or empty seed
    if (rules.competitive && (envelope.customStart || !envelope.seed)) {
      return { verified: false, error: "COMPETITIVE_CUSTOM_START_FORBIDDEN" };
    }
    const sim = createSession({
      seed: envelope.seed,
      rules,
      initialGrid: (!rules.competitive && envelope.customStart) ? envelope.initialGrid : undefined,
    });
    for (let i = 0; i < envelope.actions.length; i++) {
      const rawA = envelope.actions[i];
      const dir = typeof rawA === "number" ? rawA : Number(rawA?.d ?? rawA?.dir);
      const res = applyAction(sim, { type: "move", dir });
      if (!res.ok) {
        return {
          verified: false,
          error: res.error,
          mismatchAt: i,
          score: sim.score,
          maxTile: sim.maxTile,
          moves: sim.moves,
          terminalHash: sim.stateHash,
        };
      }
    }
    const hashMatches = !envelope.claimedTerminalHash || envelope.claimedTerminalHash === sim.stateHash;
    const scoreMatches = envelope.claimedScore === undefined || Number(envelope.claimedScore) === sim.score;
    const tileMatches = envelope.claimedMaxTile === undefined || Number(envelope.claimedMaxTile) === sim.maxTile;
    return {
      verified: hashMatches && scoreMatches && tileMatches,
      hashMatches,
      scoreMatches,
      tileMatches,
      score: sim.score,
      maxTile: sim.maxTile,
      moves: sim.moves,
      status: sim.status,
      terminalHash: sim.stateHash,
      expectedHash: envelope.claimedTerminalHash || null,
      finalGrid: sim.grid,
    };
  }

  // Standardized Agent Observation Schema (shared with AIAgentV5, JS SDK & Python Gymnasium SDK)
  function createAgentObservation(session) {
    const legalActions = getLegalActions(session).map((a) => a.dir);
    return {
      engineVersion: session.engineVersion,
      ruleVersion: session.rules.ruleVersion,
      modeId: session.rules.modeId,
      topology: session.rules.topology,
      mergeRule: session.rules.mergeRule,
      rows: session.rules.rows,
      cols: session.rules.cols,
      grid: cloneGrid(session.grid),
      score: session.score,
      maxTile: session.maxTile,
      emptyCount: countEmpty(session.grid),
      moves: session.moves,
      status: session.status,
      legalDirections: legalActions,
      actionMask: [0, 1, 2, 3].map((d) => legalActions.includes(d) ? 1 : 0),
      stateHash: session.stateHash,
    };
  }

  function getFogVisibilityMask(session) {
    const rows = session.rules.rows, cols = session.rules.cols;
    const mask = Array.from({ length: rows }, () => new Array(cols).fill(!session.rules.fogEnabled));
    if (!session.rules.fogEnabled) return mask;
    const sp = session.lastSpawnCell;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (session.grid[r][c] >= 16 || session.grid[r][c] < 0) {
          mask[r][c] = true;
          if (r > 0) mask[r - 1][c] = true;
          if (r + 1 < rows) mask[r + 1][c] = true;
          if (c > 0) mask[r][c - 1] = true;
          if (c + 1 < cols) mask[r][c + 1] = true;
        }
      }
    }
    if (sp) {
      const [sr, sc] = sp;
      if (sr >= 0 && sr < rows && sc >= 0 && sc < cols) mask[sr][sc] = true;
    }
    return mask;
  }

  function branchSessionAtMove(session, moveIndex) {
    if (!session || !session.rules) return null;
    const targetMoves = Math.max(0, Math.min(Number(moveIndex || 0), (session.actions || []).length));
    const branch = createSession({
      rules: Object.assign({}, session.rules, { competitive: false }),
      seed: session.seed,
      initialGrid: session.customStart ? session.initialGrid : undefined,
      metadata: Object.assign({}, session.metadata, { branchedFrom: session.sessionId, branchMove: targetMoves }),
    });
    for (let i = 0; i < targetMoves; i++) {
      const act = session.actions[i];
      if (!act) break;
      applyAction(branch, { type: "move", dir: act.d });
    }
    return branch;
  }

  const api = {
    ENGINE_VERSION,
    RULES_VERSION,
    FIB_SEQ,
    normalizeModeId,
    hashSeed32,
    mulberry32Step,
    hashString64,
    cloneGrid,
    getMaxTile,
    countEmpty,
    wilson95,
    computeQuantiles,
    createRuleSetV5,
    canPairMerge,
    applyBoardMove,
    spawnDeterministicTile,
    computeStateHash,
    getLegalDirectionsForGrid,
    createSession,
    getLegalActions,
    applyAction,
    undo,
    requestAssist,
    serializeState,
    deserializeState,
    exportReplayEnvelope,
    replayAndVerify,
    createAgentObservation,
    getFogVisibilityMask,
    branchSessionAtMove,
  };

  root.Game2048EngineV5 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
