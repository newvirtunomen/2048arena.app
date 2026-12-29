/* 2048 Arena v4.0.0 — Engine 4.0: Universal Deterministic Strategy Engine (Sec 13)
 * Backward-compatible composable engine shared across Browser UI, Web Worker, Replay Studio & Node.js.
 * Preserves Classic 4x4 fast path in js/core.js & js/engine.js with ZERO overhead.
 *
 * Core Subsystems:
 *  1. Scoped Deterministic RNG Pool (domain-isolated streams: spawn/world_event/tactics/nexus/expedition/puzzle/cosmetic)
 *  2. Canonical Turn Scheduler & Cycle-Guarded Event Queue (10 ordered phases, max 64 events/turn)
 *  3. Composable State Components (Multi-Board, 10-Type Terrain Layer, Resource Conservation Ledger, Skill/Status Pipeline, Adversarial State Machine)
 *  4. Versioned Serialization, 64-bit Dual-FNV State Hash, Incremental Delta Replay v4 & Deterministic Branching
 */
(function (root) {
  "use strict";

  const ENGINE_V4_VERSION = "4.0.0";
  const RULE_SCHEMA_V4 = "4.0";
  const REPLAY_PROTOCOL_V4 = 4;
  const MAX_EVENTS_PER_TURN = 64;

  const CoreRef = () => root.Game2048Core || (typeof require === "function" ? require("./core.js") : null);
  const EngineRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);

  const CANONICAL_TURN_PHASES = Object.freeze([
    "TURN_START",
    "RESOLVE_TELEGRAPHED",
    "PLAYER_ACTION",
    "MERGE_AND_RESOURCE",
    "TERRAIN_AND_TRANSFER",
    "TACTICAL_ACTION",
    "COUNTER_AND_DEFENSE",
    "WORLD_EVENT",
    "TURN_END",
    "OUTCOME_CHECK",
  ]);

  const TERRAIN_TYPES = Object.freeze([
    "normal",
    "ice",
    "locked",
    "portal",
    "one_way",
    "energy",
    "gravity",
    "temporary",
    "converter",
    "storage",
  ]);
  const TERRAIN_SET = new Set(TERRAIN_TYPES);

  const SKILL_CATEGORIES = Object.freeze([
    "active",
    "passive",
    "consumable",
    "relic",
    "curse",
    "status",
    "env_effect",
  ]);

  // =========================================================================
  // 1. DETERMINISTIC HASHING & CANONICAL SERIALIZATION
  // =========================================================================
  function canonicalSerialize(value) {
    if (value === null || value === undefined) return "null";
    const t = typeof value;
    if (t === "number") return Number.isFinite(value) ? String(value) : "0";
    if (t === "boolean") return value ? "true" : "false";
    if (t === "string") return JSON.stringify(value);
    if (Array.isArray(value)) {
      return "[" + value.map((v) => canonicalSerialize(v)).join(",") + "]";
    }
    if (t === "object") {
      const keys = Object.keys(value).filter((k) => value[k] !== undefined && typeof value[k] !== "function").sort();
      return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalSerialize(value[k])).join(",") + "}";
    }
    return "null";
  }

  function hashString64(str) {
    let h1 = 0x811c9dc5 >>> 0;
    let h2 = 0x01000193 >>> 0;
    const s = String(str || "");
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 ^= c;
      h1 = Math.imul(h1, 0x01000193) >>> 0;
      h2 ^= (c + (i & 0xff));
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    return h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0");
  }

  function deepClone(obj) {
    return obj === undefined ? undefined : JSON.parse(JSON.stringify(obj));
  }

  // =========================================================================
  // 2. SCOPED DETERMINISTIC RNG POOL (ZERO CROSS-STREAM CONTAMINATION)
  // =========================================================================
  function createMulberryStream(seedStr, skip = 0) {
    const Core = CoreRef();
    let rawFn = null;
    if (Core && typeof Core.createSeededRng === "function") {
      rawFn = Core.createSeededRng(seedStr);
    } else {
      let h = 2166136261 >>> 0;
      const s = String(seedStr || "V4");
      for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
      }
      let a = h >>> 0;
      rawFn = () => {
        a |= 0;
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    let calls = 0;
    const nSkip = Math.max(0, Math.min(200000, Math.floor(Number(skip || 0))));
    for (let i = 0; i < nSkip; i++) {
      rawFn();
      calls++;
    }
    return {
      next() { calls++; return rawFn(); },
      getCalls() { return calls; },
    };
  }

  function createScopedRngPool(masterSeed = "ARENA-V4", initialCursors = {}) {
    const cleanSeed = String(masterSeed || "ARENA-V4").trim().slice(0, 128) || "ARENA-V4";
    const streams = new Map();
    const initObj = initialCursors && typeof initialCursors === "object" ? initialCursors : {};

    function getStream(scope) {
      const key = String(scope || "spawn").trim().toLowerCase() || "spawn";
      if (!streams.has(key)) {
        const skip = Math.max(0, Math.floor(Number(initObj[key] || 0)));
        streams.set(key, createMulberryStream(`${cleanSeed}::scope::${key}`, skip));
      }
      return streams.get(key);
    }

    // Pre-hydrate any explicitly restored scopes
    for (const k of Object.keys(initObj)) getStream(k);

    return {
      masterSeed: cleanSeed,
      next(scope = "spawn") {
        return getStream(scope).next();
      },
      nextInt(scope, min, max) {
        const lo = Math.floor(Number(min || 0));
        const hi = Math.floor(Number(max || lo));
        if (hi <= lo) return lo;
        return lo + Math.floor(getStream(scope).next() * (hi - lo + 1));
      },
      pick(scope, arr) {
        if (!Array.isArray(arr) || !arr.length) return undefined;
        return arr[Math.floor(getStream(scope).next() * arr.length)];
      },
      shuffle(scope, arr) {
        const out = Array.isArray(arr) ? arr.slice() : [];
        for (let i = out.length - 1; i > 0; i--) {
          const j = Math.floor(getStream(scope).next() * (i + 1));
          const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
        }
        return out;
      },
      getCursor(scope = "spawn") {
        const key = String(scope || "spawn").trim().toLowerCase();
        return streams.has(key) ? streams.get(key).getCalls() : Number(initObj[key] || 0);
      },
      snapshot() {
        const cursors = {};
        for (const [k, st] of streams.entries()) cursors[k] = st.getCalls();
        return { masterSeed: cleanSeed, cursors };
      },
    };
  }

  function restoreScopedRngPool(snap) {
    if (!snap || typeof snap !== "object") return createScopedRngPool("ARENA-V4");
    return createScopedRngPool(snap.masterSeed || "ARENA-V4", snap.cursors || {});
  }

  // =========================================================================
  // 3. DETERMINISTIC TURN SCHEDULER & CYCLE-GUARDED EVENT QUEUE
  // =========================================================================
  function createTurnScheduler(opts = {}) {
    const maxEvents = Math.max(8, Math.min(256, Number(opts.maxEventsPerTurn || MAX_EVENTS_PER_TURN)));
    const queue = [];
    let seqCounter = 0;

    return {
      enqueue(event) {
        if (!event || !event.type) return false;
        const phase = CANONICAL_TURN_PHASES.includes(event.phase) ? event.phase : "WORLD_EVENT";
        queue.push({
          id: event.id || `ev_${++seqCounter}`,
          type: String(event.type),
          phase,
          priority: Number(event.priority || 0),
          payload: event.payload !== undefined ? deepClone(event.payload) : {},
          source: String(event.source || "system"),
          seq: ++seqCounter,
        });
        return true;
      },
      peekAll() {
        return queue.slice();
      },
      clear() {
        queue.length = 0;
      },
      drainTurn(handlers = {}, state = null) {
        const executed = [];
        const seenSignatures = new Map();
        let loopAborted = false;
        let totalProcessed = 0;

        for (const phase of CANONICAL_TURN_PHASES) {
          let safety = 0;
          while (safety < maxEvents) {
            // Pull highest priority (lowest seq tie-breaker) event in current phase
            let pickIdx = -1;
            for (let i = 0; i < queue.length; i++) {
              if (queue[i].phase !== phase) continue;
              if (pickIdx < 0) {
                pickIdx = i;
              } else {
                const a = queue[i], b = queue[pickIdx];
                if (a.priority > b.priority || (a.priority === b.priority && a.seq < b.seq)) {
                  pickIdx = i;
                }
              }
            }
            if (pickIdx < 0) break;
            if (totalProcessed >= maxEvents) {
              loopAborted = true;
              queue.length = 0;
              break;
            }
            const ev = queue.splice(pickIdx, 1)[0];
            const sig = `${ev.phase}|${ev.type}|${ev.source}|${canonicalSerialize(ev.payload)}`;
            const count = (seenSignatures.get(sig) || 0) + 1;
            seenSignatures.set(sig, count);
            if (count > 4) {
              loopAborted = true;
              executed.push({ id: ev.id, phase, type: ev.type, abortedLoop: true });
              continue;
            }
            totalProcessed++;
            safety++;
            let result = null;
            const fn = handlers[ev.type] || handlers[phase] || handlers["*"];
            if (typeof fn === "function") {
              result = fn(ev, state, this);
            }
            executed.push({ id: ev.id, phase, type: ev.type, source: ev.source, result });
          }
          if (loopAborted) break;
        }
        return { executed, totalProcessed, loopAborted, remaining: queue.length };
      },
    };
  }

  // =========================================================================
  // 4. COMPOSABLE STATE COMPONENTS
  // =========================================================================
  function normalizeTerrainCell(raw) {
    if (!raw || typeof raw !== "object") return { type: "normal" };
    const type = TERRAIN_SET.has(raw.type) ? raw.type : "normal";
    const cell = { type };
    if (type === "one_way" || type === "gravity") {
      cell.dir = Number.isInteger(raw.dir) && raw.dir >= 0 && raw.dir <= 3 ? raw.dir : 1;
    }
    if (type === "locked" || type === "temporary" || type === "ice") {
      cell.ttl = Math.max(0, Math.min(99, Math.floor(Number(raw.ttl ?? (type === "temporary" ? 5 : (type === "locked" ? 3 : 2))))));
    }
    if (type === "portal" && Array.isArray(raw.target) && raw.target.length === 2) {
      cell.target = [Math.floor(Number(raw.target[0])), Math.floor(Number(raw.target[1]))];
    }
    if (type === "energy") {
      cell.yield = Math.max(1, Math.min(5, Math.floor(Number(raw.yield || 2))));
      cell.cooldown = Math.max(0, Math.floor(Number(raw.cooldown || 0)));
    }
    if (type === "converter") {
      cell.mode = ["double_cap", "align_even", "halve_gain_energy"].includes(raw.mode) ? raw.mode : "double_cap";
      cell.charges = Math.max(0, Math.min(10, Math.floor(Number(raw.charges ?? 2))));
    }
    if (type === "storage") {
      cell.stored = Math.max(0, Math.floor(Number(raw.stored || 0)));
    }
    return cell;
  }

  function createTerrainLayer(rows = 4, cols = 4, cells = null) {
    const R = Math.max(2, Math.min(8, Math.floor(Number(rows || 4))));
    const C = Math.max(2, Math.min(8, Math.floor(Number(cols || 4))));
    const layer = [];
    for (let r = 0; r < R; r++) {
      const row = [];
      for (let c = 0; c < C; c++) {
        const src = Array.isArray(cells) && Array.isArray(cells[r]) ? cells[r][c] : null;
        row.push(normalizeTerrainCell(src));
      }
      layer.push(row);
    }
    return layer;
  }

  function createBoardComponent(cfg = {}) {
    const rows = Math.max(2, Math.min(8, Math.floor(Number(cfg.rows || cfg.size || 4))));
    const cols = Math.max(2, Math.min(8, Math.floor(Number(cfg.cols || cfg.size || rows))));
    let grid;
    if (Array.isArray(cfg.grid) && cfg.grid.length === rows && cfg.grid.every((r) => Array.isArray(r) && r.length === cols)) {
      grid = cfg.grid.map((r) => r.map((v) => Number(v || 0)));
    } else {
      grid = Array.from({ length: rows }, () => Array(cols).fill(0));
    }
    const Eng = EngineRef();
    const ruleSpec = Eng && typeof Eng.defaultRuleSpec === "function"
      ? Eng.defaultRuleSpec(Object.assign({ boardSize: Math.max(3, Math.min(6, Math.max(rows, cols))) }, cfg.ruleSpec || {}))
      : Object.assign({ mode: "normal", mergeRule: "standard", spawnProb4: 0.1 }, cfg.ruleSpec || {});

    return {
      id: String(cfg.id || "main"),
      label: String(cfg.label || cfg.id || "Board"),
      role: String(cfg.role || "primary"), // primary | peripheral | core | player1 | player2
      rows,
      cols,
      grid,
      terrain: createTerrainLayer(rows, cols, cfg.terrain),
      ruleSpec,
      goalTile: Math.max(4, Math.floor(Number(cfg.goalTile || 2048))),
      score: Math.max(0, Math.floor(Number(cfg.score || 0))),
      moves: Math.max(0, Math.floor(Number(cfg.moves || 0))),
      status: String(cfg.status || "active"), // active | cleared | deadlocked | frozen
      metadata: cfg.metadata && typeof cfg.metadata === "object" ? deepClone(cfg.metadata) : {},
    };
  }

  function createResourceComponent(init = {}) {
    const maxEnergy = Math.max(1, Math.min(999, Math.floor(Number(init.maxEnergy ?? 20))));
    const maxAp = Math.max(0, Math.min(99, Math.floor(Number(init.maxAp ?? 3))));
    const maxReserve = Math.max(0, Math.min(6, Math.floor(Number(init.maxReserve ?? 2))));
    const energy = Math.max(0, Math.min(maxEnergy, Math.floor(Number(init.energy ?? 4))));
    return {
      energy,
      maxEnergy,
      ap: Math.max(0, Math.min(maxAp, Math.floor(Number(init.ap ?? maxAp)))),
      maxAp,
      gold: Math.max(0, Math.floor(Number(init.gold ?? 0))),
      shields: Math.max(0, Math.min(10, Math.floor(Number(init.shields ?? 0)))),
      reserve: Array.isArray(init.reserve) ? init.reserve.slice(0, maxReserve).map((v) => Math.max(2, Math.floor(Number(v)))) : [],
      maxReserve,
      cooldowns: init.cooldowns && typeof init.cooldowns === "object" ? deepClone(init.cooldowns) : {},
      counters: init.counters && typeof init.counters === "object" ? deepClone(init.counters) : {},
      // Strict resource conservation ledger (detects illegal duplication)
      ledger: {
        energyMinted: energy,
        energySpent: 0,
        transfersOut: 0,
        transfersIn: 0,
        reserveStored: Array.isArray(init.reserve) ? init.reserve.length : 0,
        reserveDeployed: 0,
      },
    };
  }

  function gainResource(res, key, amount) {
    const amt = Math.max(0, Math.floor(Number(amount || 0)));
    if (!res || amt <= 0) return 0;
    if (key === "energy") {
      const prev = res.energy;
      res.energy = Math.min(res.maxEnergy, res.energy + amt);
      const actual = res.energy - prev;
      res.ledger.energyMinted += actual;
      return actual;
    }
    if (key === "ap") {
      const prev = res.ap;
      res.ap = Math.min(res.maxAp, res.ap + amt);
      return res.ap - prev;
    }
    if (key === "gold" || key === "shields") {
      res[key] = Math.max(0, Number(res[key] || 0) + amt);
      return amt;
    }
    res.counters[key] = Math.max(0, Number(res.counters[key] || 0) + amt);
    return amt;
  }

  function spendResource(res, key, amount) {
    const amt = Math.max(0, Math.floor(Number(amount || 0)));
    if (!res || amt < 0) return false;
    if (amt === 0) return true;
    if (key === "energy") {
      if (res.energy < amt) return false;
      res.energy -= amt;
      res.ledger.energySpent += amt;
      return true;
    }
    if (key === "ap" || key === "gold" || key === "shields") {
      if ((res[key] || 0) < amt) return false;
      res[key] -= amt;
      return true;
    }
    if ((res.counters[key] || 0) < amt) return false;
    res.counters[key] -= amt;
    return true;
  }

  function tickCooldowns(res) {
    if (!res || !res.cooldowns) return;
    for (const k of Object.keys(res.cooldowns)) {
      if (res.cooldowns[k] > 0) res.cooldowns[k]--;
      if (res.cooldowns[k] <= 0) delete res.cooldowns[k];
    }
  }

  function verifyResourceConservation(res) {
    if (!res || !res.ledger) return { ok: false, reason: "MISSING_LEDGER" };
    const expectedEnergy = res.ledger.energyMinted - res.ledger.energySpent;
    if (res.energy !== expectedEnergy) {
      return { ok: false, reason: `ENERGY_CONSERVATION_VIOLATION:${res.energy}!=${expectedEnergy}` };
    }
    if (res.ledger.transfersIn > res.ledger.transfersOut) {
      return { ok: false, reason: `TILE_DUPLICATION_DETECTED:in=${res.ledger.transfersIn}>out=${res.ledger.transfersOut}` };
    }
    if (res.reserve.length !== (res.ledger.reserveStored - res.ledger.reserveDeployed)) {
      return { ok: false, reason: "RESERVE_CONSERVATION_VIOLATION" };
    }
    return { ok: true };
  }

  function createSkillComponent(init = {}) {
    return {
      active: Array.isArray(init.active) ? deepClone(init.active) : [],
      passive: Array.isArray(init.passive) ? deepClone(init.passive) : [],
      consumable: Array.isArray(init.consumable) ? deepClone(init.consumable) : [],
      relic: Array.isArray(init.relic) ? deepClone(init.relic) : [],
      curse: Array.isArray(init.curse) ? deepClone(init.curse) : [],
      status: Array.isArray(init.status) ? deepClone(init.status) : [],
      env_effect: Array.isArray(init.env_effect) ? deepClone(init.env_effect) : [],
    };
  }

  function addEffectToSkills(skills, category, effect) {
    if (!skills || !SKILL_CATEGORIES.includes(category) || !effect || !effect.id) return { ok: false, reason: "INVALID_EFFECT" };
    const list = skills[category];
    const maxStacks = Math.max(1, Math.floor(Number(effect.maxStacks || 1)));
    const conflicts = Array.isArray(effect.conflictsWith) ? effect.conflictsWith : [];
    for (const cat of SKILL_CATEGORIES) {
      for (const existing of skills[cat]) {
        if (conflicts.includes(existing.id) || (Array.isArray(existing.conflictsWith) && existing.conflictsWith.includes(effect.id))) {
          return { ok: false, reason: `CONFLICT:${existing.id}` };
        }
      }
    }
    const cur = list.find((x) => x.id === effect.id);
    if (cur) {
      if ((cur.stacks || 1) >= maxStacks) return { ok: false, reason: "MAX_STACKS_REACHED" };
      cur.stacks = (cur.stacks || 1) + 1;
      if (effect.duration) cur.remainingTurns = Math.max(cur.remainingTurns || 0, effect.duration);
      return { ok: true, stacked: true, stacks: cur.stacks };
    }
    list.push({
      id: String(effect.id),
      name: String(effect.name || effect.id),
      category,
      priority: Number(effect.priority || 0),
      trigger: String(effect.trigger || "manual"),
      stacks: 1,
      maxStacks,
      remainingTurns: effect.duration ? Math.max(1, Math.floor(Number(effect.duration))) : -1,
      cooldown: Math.max(0, Math.floor(Number(effect.cooldown || 0))),
      currentCooldown: 0,
      energyCost: Math.max(0, Math.floor(Number(effect.energyCost || 0))),
      conflictsWith: conflicts.slice(),
      params: effect.params ? deepClone(effect.params) : {},
    });
    list.sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
    return { ok: true, stacked: false, stacks: 1 };
  }

  function tickSkillDurations(skills) {
    if (!skills) return;
    for (const cat of SKILL_CATEGORIES) {
      const list = skills[cat];
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].currentCooldown > 0) list[i].currentCooldown--;
        if (list[i].remainingTurns > 0) {
          list[i].remainingTurns--;
          if (list[i].remainingTurns === 0) list.splice(i, 1);
        }
      }
    }
  }

  function createAdversarialComponent(p1 = "P1", p2 = "P2") {
    return {
      players: [String(p1), String(p2)],
      activePlayer: 0, // 0 or 1
      turnNumber: 1,
      phase: "TURN_START",
      telegraphed: [], // [{ id, fromPlayer, targetPlayer, skillId, resolvesOnTurn, params, countered }]
      winner: -1, // -1 ongoing, 0 p1, 1 p2, 2 draw
      winReason: "",
    };
  }

  // =========================================================================
  // 5. UNIVERSAL STATE + VERSIONED SERIALIZATION + DELTA REPLAY + BRANCHING
  // =========================================================================
  function createUniversalState(config = {}) {
    const masterSeed = String(config.masterSeed || config.seed || "ARENA-V4");
    const rngPool = createScopedRngPool(masterSeed, config.rngCursors || {});
    const boards = Array.isArray(config.boards) && config.boards.length
      ? config.boards.map((b) => createBoardComponent(b))
      : [createBoardComponent({ id: "main", rows: 4, cols: 4 })];
    const state = {
      engineVersion: ENGINE_V4_VERSION,
      ruleSchemaVersion: RULE_SCHEMA_V4,
      mode: String(config.mode || "universal"),
      masterSeed,
      turn: Math.max(0, Math.floor(Number(config.turn || 0))),
      status: String(config.status || "active"), // active | won | lost | draw
      outcomeReason: "",
      boards,
      resources: createResourceComponent(config.resources || {}),
      skills: createSkillComponent(config.skills || {}),
      adversarial: config.adversarial ? createAdversarialComponent(config.adversarial.p1, config.adversarial.p2) : null,
      worldEvents: Array.isArray(config.worldEvents) ? deepClone(config.worldEvents) : [],
      extra: config.extra && typeof config.extra === "object" ? deepClone(config.extra) : {},
      rngPool,
    };
    return state;
  }

  function snapshotState(state) {
    if (!state) return null;
    return {
      engineVersion: state.engineVersion || ENGINE_V4_VERSION,
      ruleSchemaVersion: state.ruleSchemaVersion || RULE_SCHEMA_V4,
      mode: state.mode,
      masterSeed: state.masterSeed,
      turn: state.turn,
      status: state.status,
      outcomeReason: state.outcomeReason || "",
      boards: state.boards.map((b) => ({
        id: b.id,
        label: b.label,
        role: b.role,
        rows: b.rows,
        cols: b.cols,
        grid: b.grid.map((r) => r.slice()),
        terrain: deepClone(b.terrain),
        ruleSpec: deepClone(b.ruleSpec),
        goalTile: b.goalTile,
        score: b.score,
        moves: b.moves,
        status: b.status,
        metadata: deepClone(b.metadata || {}),
      })),
      resources: deepClone(state.resources),
      skills: deepClone(state.skills),
      adversarial: state.adversarial ? deepClone(state.adversarial) : null,
      worldEvents: deepClone(state.worldEvents || []),
      extra: deepClone(state.extra || {}),
      rng: state.rngPool ? state.rngPool.snapshot() : { masterSeed: state.masterSeed, cursors: {} },
    };
  }

  function restoreStateFromSnapshot(snap) {
    if (!snap || typeof snap !== "object") return null;
    const st = createUniversalState({
      mode: snap.mode,
      masterSeed: snap.masterSeed || snap.rng?.masterSeed || "ARENA-V4",
      rngCursors: snap.rng?.cursors || {},
      turn: snap.turn || 0,
      status: snap.status || "active",
      boards: snap.boards || [],
      resources: snap.resources || {},
      skills: snap.skills || {},
      worldEvents: snap.worldEvents || [],
      extra: snap.extra || {},
    });
    st.outcomeReason = snap.outcomeReason || "";
    if (snap.adversarial) st.adversarial = deepClone(snap.adversarial);
    return st;
  }

  function hashStateV4(stateOrSnap) {
    const snap = stateOrSnap && stateOrSnap.rngPool ? snapshotState(stateOrSnap) : stateOrSnap;
    return hashString64(canonicalSerialize(snap));
  }

  /**
   * Compact structural delta between two universal state snapshots.
   * Only records top-level keys & individual board cell diffs that actually changed.
   */
  function computeStateDelta(prevSnap, nextSnap) {
    if (!prevSnap || !nextSnap) return { full: deepClone(nextSnap) };
    const delta = {};
    const topKeys = ["turn", "status", "outcomeReason", "resources", "skills", "adversarial", "worldEvents", "extra", "rng"];
    for (const k of topKeys) {
      if (canonicalSerialize(prevSnap[k]) !== canonicalSerialize(nextSnap[k])) {
        delta[k] = deepClone(nextSnap[k]);
      }
    }
    const boardDiffs = [];
    const maxB = Math.max(prevSnap.boards.length, nextSnap.boards.length);
    for (let bi = 0; bi < maxB; bi++) {
      const pb = prevSnap.boards[bi], nb = nextSnap.boards[bi];
      if (!pb || !nb || pb.rows !== nb.rows || pb.cols !== nb.cols) {
        boardDiffs.push({ bi, replace: nb ? deepClone(nb) : null });
        continue;
      }
      const cellChanges = [];
      for (let r = 0; r < nb.rows; r++) {
        for (let c = 0; c < nb.cols; c++) {
          if (pb.grid[r][c] !== nb.grid[r][c]) cellChanges.push([r, c, nb.grid[r][c]]);
        }
      }
      const terrainChanged = canonicalSerialize(pb.terrain) !== canonicalSerialize(nb.terrain);
      const metaChanged = pb.score !== nb.score || pb.moves !== nb.moves || pb.status !== nb.status || canonicalSerialize(pb.metadata) !== canonicalSerialize(nb.metadata);
      if (cellChanges.length || terrainChanged || metaChanged) {
        const bd = { bi };
        if (cellChanges.length) bd.cells = cellChanges;
        if (terrainChanged) bd.terrain = deepClone(nb.terrain);
        if (pb.score !== nb.score) bd.score = nb.score;
        if (pb.moves !== nb.moves) bd.moves = nb.moves;
        if (pb.status !== nb.status) bd.status = nb.status;
        if (canonicalSerialize(pb.metadata) !== canonicalSerialize(nb.metadata)) bd.metadata = deepClone(nb.metadata);
        boardDiffs.push(bd);
      }
    }
    if (boardDiffs.length) delta.boards = boardDiffs;
    return delta;
  }

  function applyStateDelta(prevSnap, delta) {
    if (!delta) return deepClone(prevSnap);
    if (delta.full) return deepClone(delta.full);
    const next = deepClone(prevSnap);
    const topKeys = ["turn", "status", "outcomeReason", "resources", "skills", "adversarial", "worldEvents", "extra", "rng"];
    for (const k of topKeys) {
      if (Object.prototype.hasOwnProperty.call(delta, k)) next[k] = deepClone(delta[k]);
    }
    if (Array.isArray(delta.boards)) {
      for (const bd of delta.boards) {
        if (Object.prototype.hasOwnProperty.call(bd, "replace")) {
          if (bd.replace === null) next.boards.splice(bd.bi, 1);
          else next.boards[bd.bi] = deepClone(bd.replace);
          continue;
        }
        const b = next.boards[bd.bi];
        if (!b) continue;
        if (Array.isArray(bd.cells)) {
          for (const [r, c, v] of bd.cells) b.grid[r][c] = v;
        }
        if (bd.terrain) b.terrain = deepClone(bd.terrain);
        if (bd.score !== undefined) b.score = bd.score;
        if (bd.moves !== undefined) b.moves = bd.moves;
        if (bd.status !== undefined) b.status = bd.status;
        if (bd.metadata !== undefined) b.metadata = deepClone(bd.metadata);
      }
    }
    return next;
  }

  function createReplayV4(initialState, meta = {}) {
    const initSnap = initialState && initialState.rngPool ? snapshotState(initialState) : deepClone(initialState);
    const initHash = hashStateV4(initSnap);
    return {
      protocolVersion: REPLAY_PROTOCOL_V4,
      engineVersion: ENGINE_V4_VERSION,
      ruleSchemaVersion: RULE_SCHEMA_V4,
      id: String(meta.id || `rp4_${Date.now().toString(36)}_${initHash.slice(0, 6)}`),
      mode: String(meta.mode || initSnap.mode || "universal"),
      masterSeed: String(initSnap.masterSeed || meta.masterSeed || "ARENA-V4"),
      createdAt: Number(meta.createdAt || Date.now()),
      parentReplayId: String(meta.parentReplayId || ""),
      branchTurn: Number(meta.branchTurn || 0),
      initialSnapshot: initSnap,
      initialHash: initHash,
      terminalHash: initHash,
      actions: [], // [{ idx, action, delta, stateHash, tsOffsetMs }]
    };
  }

  function appendReplayAction(replay, action, prevSnap, nextSnap, tsOffsetMs = 0) {
    if (!replay || !Array.isArray(replay.actions)) return false;
    const pSnap = prevSnap && prevSnap.rngPool ? snapshotState(prevSnap) : prevSnap;
    const nSnap = nextSnap && nextSnap.rngPool ? snapshotState(nextSnap) : nextSnap;
    const delta = computeStateDelta(pSnap, nSnap);
    const stateHash = hashStateV4(nSnap);
    replay.actions.push({
      idx: replay.actions.length + 1,
      action: deepClone(action),
      delta,
      stateHash,
      tsOffsetMs: Math.max(0, Math.floor(Number(tsOffsetMs || 0))),
    });
    replay.terminalHash = stateHash;
    return true;
  }

  function reconstructReplayFrame(replay, targetIndex = -1) {
    if (!replay || !replay.initialSnapshot) return { ok: false, error: "INVALID_REPLAY_V4" };
    const total = Array.isArray(replay.actions) ? replay.actions.length : 0;
    const idx = targetIndex < 0 ? total : Math.max(0, Math.min(total, Math.floor(Number(targetIndex))));
    let snap = deepClone(replay.initialSnapshot);
    for (let i = 0; i < idx; i++) {
      snap = applyStateDelta(snap, replay.actions[i].delta);
    }
    const computedHash = hashStateV4(snap);
    const expectedHash = idx === 0 ? replay.initialHash : replay.actions[idx - 1].stateHash;
    return {
      ok: true,
      index: idx,
      totalActions: total,
      snapshot: snap,
      stateHash: computedHash,
      hashMatches: computedHash === expectedHash,
    };
  }

  function verifyReplayV4(replay, stepExecutor = null) {
    if (!replay || replay.protocolVersion !== REPLAY_PROTOCOL_V4 || !replay.initialSnapshot) {
      return { ok: false, verified: false, reason: "INVALID_PROTOCOL_OR_SNAPSHOT" };
    }
    // 1. Verify delta chain integrity
    let deltaSnap = deepClone(replay.initialSnapshot);
    if (hashStateV4(deltaSnap) !== replay.initialHash) {
      return { ok: false, verified: false, reason: "INITIAL_HASH_MISMATCH" };
    }
    for (let i = 0; i < replay.actions.length; i++) {
      const entry = replay.actions[i];
      deltaSnap = applyStateDelta(deltaSnap, entry.delta);
      const dh = hashStateV4(deltaSnap);
      if (dh !== entry.stateHash) {
        return { ok: false, verified: false, reason: `DELTA_HASH_MISMATCH_AT_${i + 1}` };
      }
      const resCheck = verifyResourceConservation(deltaSnap.resources);
      if (!resCheck.ok) {
        return { ok: false, verified: false, reason: `RESOURCE_AT_${i + 1}:${resCheck.reason}` };
      }
    }
    if (hashStateV4(deltaSnap) !== replay.terminalHash) {
      return { ok: false, verified: false, reason: "TERMINAL_HASH_MISMATCH" };
    }

    // 2. If deterministic stepExecutor is supplied, re-simulate every action from scratch!
    if (typeof stepExecutor === "function") {
      const simState = restoreStateFromSnapshot(replay.initialSnapshot);
      for (let i = 0; i < replay.actions.length; i++) {
        stepExecutor(simState, replay.actions[i].action);
        const simHash = hashStateV4(simState);
        if (simHash !== replay.actions[i].stateHash) {
          return { ok: false, verified: false, reason: `SIMULATION_DIVERGED_AT_${i + 1}` };
        }
      }
    }
    return {
      ok: true,
      verified: true,
      actionsCount: replay.actions.length,
      terminalHash: replay.terminalHash,
      finalSnapshot: deltaSnap,
    };
  }

  function branchFromReplayTurn(replay, fromIndex, altActions = [], stepExecutor) {
    if (typeof stepExecutor !== "function") return { ok: false, error: "MISSING_STEP_EXECUTOR" };
    const frame = reconstructReplayFrame(replay, fromIndex);
    if (!frame.ok || !frame.hashMatches) return { ok: false, error: frame.error || "BASE_FRAME_CORRUPT" };
    const state = restoreStateFromSnapshot(frame.snapshot);
    const branched = createReplayV4(state, {
      mode: replay.mode,
      masterSeed: replay.masterSeed,
      parentReplayId: replay.id,
      branchTurn: frame.index,
    });
    for (const act of altActions) {
      const prevSnap = snapshotState(state);
      stepExecutor(state, act);
      const nextSnap = snapshotState(state);
      appendReplayAction(branched, act, prevSnap, nextSnap);
    }
    return { ok: true, baseIndex: frame.index, branchReplay: branched, finalState: snapshotState(state) };
  }

  /**
   * Backward-compatible upgrader: wraps legacy v1/v2/v3 RunDescriptor into ReplayV4 envelope
   * without losing original metadata or breaking legacy playback.
   */
  function upgradeLegacyReplayToV4(legacyDesc) {
    const Eng = EngineRef();
    if (!legacyDesc || typeof legacyDesc !== "object") return { ok: false, error: "INVALID_LEGACY_REPLAY" };
    if (legacyDesc.protocolVersion === REPLAY_PROTOCOL_V4) return { ok: true, upgraded: false, replay: legacyDesc };
    const compat = Eng && typeof Eng.isLegacyReplayCompatible === "function"
      ? Eng.isLegacyReplayCompatible(legacyDesc)
      : { compatible: Boolean(legacyDesc.events || legacyDesc.frames), legacyVersion: "1.0" };
    if (!compat.compatible) return { ok: false, error: compat.notice || "INCOMPATIBLE_LEGACY_FORMAT" };

    const initGrid = Array.isArray(legacyDesc.initialGrid)
      ? legacyDesc.initialGrid
      : (Array.isArray(legacyDesc.frames) && legacyDesc.frames[0]?.grid ? legacyDesc.frames[0].grid : [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
    const initState = createUniversalState({
      mode: legacyDesc.mode || "normal",
      masterSeed: legacyDesc.seed || "LEGACY",
      boards: [{ id: "main", rows: initGrid.length, cols: initGrid[0].length, grid: initGrid, ruleSpec: legacyDesc.ruleSpec || {} }],
      extra: { migratedFromVersion: compat.legacyVersion },
    });
    const rp4 = createReplayV4(initState, { mode: initState.mode, masterSeed: initState.masterSeed });
    rp4.legacySource = deepClone(legacyDesc);
    return { ok: true, upgraded: true, fromVersion: compat.legacyVersion, replay: rp4 };
  }

  const api = {
    ENGINE_V4_VERSION,
    RULE_SCHEMA_V4,
    REPLAY_PROTOCOL_V4,
    MAX_EVENTS_PER_TURN,
    CANONICAL_TURN_PHASES,
    TERRAIN_TYPES,
    SKILL_CATEGORIES,
    canonicalSerialize,
    hashString64,
    deepClone,
    createScopedRngPool,
    restoreScopedRngPool,
    createTurnScheduler,
    normalizeTerrainCell,
    createTerrainLayer,
    createBoardComponent,
    createResourceComponent,
    gainResource,
    spendResource,
    tickCooldowns,
    verifyResourceConservation,
    createSkillComponent,
    addEffectToSkills,
    tickSkillDurations,
    createAdversarialComponent,
    createUniversalState,
    snapshotState,
    restoreStateFromSnapshot,
    hashStateV4,
    computeStateDelta,
    applyStateDelta,
    createReplayV4,
    appendReplayAction,
    reconstructReplayFrame,
    verifyReplayV4,
    branchFromReplayTurn,
    upgradeLegacyReplayToV4,
  };

  root.Game2048EngineV4 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
