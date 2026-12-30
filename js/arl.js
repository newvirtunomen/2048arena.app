/* 2048 Arena v4.0.0 — Workshop 4.0: Arena Rule Language (ARL) v4.0 (Sec 9)
 * Strict, sandboxed, zero-code-execution declarative rule language & visual node graph compiler:
 *  - Expresses topology, dimensions, tiles, terrains, move/merge/spawn/scoring, resources, skills,
 *    conditional event rules, multi-stage goals, multi-board links & adversarial config.
 *  - Hard Security Sandbox: strict schema, max 24KB JSON, max 64 nodes, max 48 exec steps/turn,
 *    ZERO recursion, cycle/loop detection, 25ms exec cap, ZERO eval/Function/JS/Python/network.
 *  - Dual Authoring Modes: Beginner Form <-> Visual Logic Node Graph (condition/event/effect/resource/goal/state).
 *  - Step-by-step Debugger + Automated Playability/Loop/Balance Evaluator (with honest human-fun caveat).
 */
(function (root) {
  "use strict";

  const EngRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const V4Ref = () => root.Game2048EngineV4 || (typeof require === "function" ? require("./engine_v4.js") : null);

  const ARL_VERSION = "4.0";
  const MAX_ARL_BYTES = 24576;
  const MAX_NODES = 64;
  const MAX_RULES = 32;
  const MAX_STEPS_PER_TURN = 48;
  const MAX_EXEC_MS = 25;

  const NODE_TYPES = Object.freeze(["condition", "event", "trigger", "effect", "resource", "goal", "state"]);
  const ALLOWED_OPS = Object.freeze(["eq", "neq", "gt", "gte", "lt", "lte", "mod_eq"]);
  const ALLOWED_EFFECTS = Object.freeze([
    "gain_energy",
    "spend_energy",
    "bonus_score",
    "spawn_override_prob4",
    "skip_next_spawn",
    "place_terrain",
    "clear_smallest_tile",
    "set_flag",
  ]);

  const FORBIDDEN_SECURITY_TOKENS = Object.freeze([
    "<script",
    "javascript:",
    "eval(",
    "new function",
    "function(",
    "=>",
    "__proto__",
    "constructor",
    "prototype",
    "import(",
    "require(",
    "process.",
    "child_process",
    "fetch(",
    "xmlhttprequest",
    "document.",
    "window.",
    "globalthis",
  ]);

  function defaultARLDocument(overrides = {}) {
    return Object.assign({
      arlVersion: ARL_VERSION,
      id: "arl_custom_1",
      title: "Custom Strategic Rule",
      version: 1,
      parentId: "",
      author: "You",
      board: {
        topology: "rect",
        rows: 4,
        cols: 4,
        mergeRule: "standard",
        moveRule: "slide",
        spawnMode: "prng",
        spawnProb4: 0.1,
      },
      terrains: [], // [{ r, c, type, dir?, ttl?, yield? }]
      resources: { energy: 4, maxEnergy: 20, maxMoves: 0, timeLimitSec: 0 },
      scoring: { rule: "merge_sum", multiplier: 1.0 },
      goals: [{ type: "tile", target: 2048 }],
      multiBoardLinks: [],
      adversarial: { enabled: false, telegraphedOnly: true },
      rules: [], // [{ id, trigger, condition: { metric, op, value }, effect: { type, amount?, terrain?, flag? }, maxTriggersPerTurn? }]
      graph: { nodes: [], edges: [] },
    }, overrides || {});
  }

  // =========================================================================
  // 1. STRICT SCHEMA, SECURITY SANDBOX & CYCLE VALIDATION
  // =========================================================================
  function validateARL(doc) {
    const errors = [];
    const warnings = [];
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
      return { valid: false, errors: [{ nodeId: "root", code: "NOT_OBJECT", message: "ARL document must be a plain JSON object." }], warnings };
    }
    let raw = "";
    try {
      raw = JSON.stringify(doc);
    } catch {
      return { valid: false, errors: [{ nodeId: "root", code: "CIRCULAR_JSON", message: "Circular JSON reference rejected." }], warnings };
    }
    if (raw.length > MAX_ARL_BYTES) {
      errors.push({ nodeId: "root", code: "SIZE_EXCEEDED", message: `ARL JSON exceeds ${MAX_ARL_BYTES} byte sandbox limit.` });
    }
    const low = raw.toLowerCase();
    for (const tok of FORBIDDEN_SECURITY_TOKENS) {
      if (low.includes(tok)) {
        errors.push({ nodeId: "security", code: "FORBIDDEN_EXECUTABLE_TOKEN", message: `Arbitrary code or prototype token rejected: '${tok}'` });
      }
    }

    const b = doc.board || {};
    const rows = Number(b.rows ?? 4), cols = Number(b.cols ?? 4);
    if (!Number.isInteger(rows) || rows < 3 || rows > 6 || !Number.isInteger(cols) || cols < 3 || cols > 6) {
      errors.push({ nodeId: "board", code: "INVALID_BOARD_DIMS", message: "Board rows and cols must be integers in [3, 6]." });
    }
    if (b.spawnProb4 !== undefined && (!Number.isFinite(Number(b.spawnProb4)) || Number(b.spawnProb4) < 0 || Number(b.spawnProb4) > 0.5)) {
      errors.push({ nodeId: "board", code: "INVALID_SPAWN_PROB", message: "spawnProb4 must be within [0, 0.5]." });
    }

    // Validate rules array (strictly bounded, zero recursion, no self-triggering loops)
    const rules = Array.isArray(doc.rules) ? doc.rules : [];
    if (rules.length > MAX_RULES) {
      errors.push({ nodeId: "rules", code: "TOO_MANY_RULES", message: `At most ${MAX_RULES} declarative rules permitted.` });
    }
    const validMetrics = new Set(["turn", "score", "maxTile", "merges", "empties", "energy", "gained"]);
    const validTriggers = new Set(["on_move", "on_merge", "on_turn_end", "on_tile_forged"]);
    for (let i = 0; i < rules.length; i++) {
      const r = rules[i];
      const rid = String(r?.id || `rule_${i}`);
      if (!r || typeof r !== "object") { errors.push({ nodeId: rid, code: "MALFORMED_RULE", message: "Rule entry must be an object." }); continue; }
      if (!validTriggers.has(r.trigger)) errors.push({ nodeId: rid, code: "INVALID_TRIGGER", message: `Unsupported trigger '${r.trigger}'.` });
      if (r.condition) {
        if (!validMetrics.has(r.condition.metric)) errors.push({ nodeId: rid, code: "INVALID_METRIC", message: `Unsupported metric '${r.condition.metric}'.` });
        if (!ALLOWED_OPS.includes(r.condition.op)) errors.push({ nodeId: rid, code: "INVALID_OP", message: `Unsupported operator '${r.condition.op}'.` });
        if (!Number.isFinite(Number(r.condition.value))) errors.push({ nodeId: rid, code: "INVALID_COND_VAL", message: "Condition value must be finite number." });
      }
      if (!r.effect || !ALLOWED_EFFECTS.includes(r.effect.type)) {
        errors.push({ nodeId: rid, code: "INVALID_EFFECT", message: `Unsupported effect '${r.effect?.type}'.` });
      }
      if (r.effect?.amount !== undefined && Math.abs(Number(r.effect.amount)) > 10000) {
        errors.push({ nodeId: rid, code: "UNBOUNDED_AMOUNT", message: "Effect amount exceeds safe ceiling (10000)." });
      }
      if (r.chainToRuleId) {
        errors.push({ nodeId: rid, code: "RECURSION_FORBIDDEN", message: "Rule-to-rule recursion/chaining is prohibited in sandbox." });
      }
    }

    // Validate optional visual node graph (DAG cycle check + node count cap)
    if (doc.graph && Array.isArray(doc.graph.nodes)) {
      if (doc.graph.nodes.length > MAX_NODES) {
        errors.push({ nodeId: "graph", code: "TOO_MANY_NODES", message: `Graph exceeds ${MAX_NODES} nodes.` });
      }
      const idSet = new Set();
      for (const nd of doc.graph.nodes) {
        if (!nd || !nd.id || !NODE_TYPES.includes(nd.type)) {
          errors.push({ nodeId: String(nd?.id || "node"), code: "INVALID_NODE_TYPE", message: `Invalid graph node type '${nd?.type}'.` });
        } else {
          idSet.add(nd.id);
        }
      }
      // Kahn's algorithm DAG cycle detection
      const adj = new Map();
      const indeg = new Map();
      for (const id of idSet) { adj.set(id, []); indeg.set(id, 0); }
      for (const e of Array.isArray(doc.graph.edges) ? doc.graph.edges : []) {
        if (!idSet.has(e.from) || !idSet.has(e.to)) {
          errors.push({ nodeId: `${e.from}->${e.to}`, code: "DANGLING_EDGE", message: "Graph edge references unknown node." });
          continue;
        }
        adj.get(e.from).push(e.to);
        indeg.set(e.to, (indeg.get(e.to) || 0) + 1);
      }
      const q = [];
      for (const [id, deg] of indeg.entries()) if (deg === 0) q.push(id);
      let visited = 0;
      while (q.length) {
        const u = q.shift();
        visited++;
        for (const v of adj.get(u) || []) {
          indeg.set(v, indeg.get(v) - 1);
          if (indeg.get(v) === 0) q.push(v);
        }
      }
      if (visited < idSet.size) {
        errors.push({ nodeId: "graph", code: "GRAPH_CYCLE_DETECTED", message: "Visual logic graph contains a cycle (infinite loop risk rejected)." });
      }
    }

    if (doc.adversarial?.enabled && !doc.adversarial?.telegraphedOnly) {
      warnings.push({ nodeId: "adversarial", code: "UNTEL_ADVERSARIAL", message: "Adversarial effects should remain telegraphedOnly=true for competitive fairness." });
    }

    return { valid: errors.length === 0, errors, warnings };
  }

  // =========================================================================
  // 2. VISUAL LOGIC NODE GRAPH <-> DECLARATIVE ARL COMPILER
  // =========================================================================
  function compileGraphToARL(graphOrNodes, edgesOrMeta = {}, optMeta = {}) {
    const isArrayCall = Array.isArray(graphOrNodes);
    const graph = isArrayCall
      ? { nodes: graphOrNodes, edges: Array.isArray(edgesOrMeta) ? edgesOrMeta : [] }
      : (graphOrNodes || {});
    const baseMeta = isArrayCall ? (optMeta?.meta || optMeta || {}) : (edgesOrMeta || {});
    const doc = defaultARLDocument(baseMeta);
    doc.graph = {
      nodes: Array.isArray(graph?.nodes) ? JSON.parse(JSON.stringify(graph.nodes)) : [],
      edges: Array.isArray(graph?.edges) ? JSON.parse(JSON.stringify(graph.edges)) : [],
    };
    const byId = new Map(doc.graph.nodes.map((n) => [n.id, n]));
    const outEdges = new Map();
    for (const e of doc.graph.edges) {
      if (!outEdges.has(e.from)) outEdges.set(e.from, []);
      outEdges.get(e.from).push(e.to);
    }

    const compiledRules = [];
    for (const nd of doc.graph.nodes) {
      if (nd.type === "goal" && nd.config) {
        doc.goals = [{ type: nd.config.goalType || "tile", target: Number(nd.config.target || 2048) }];
      } else if (nd.type === "resource" && nd.config) {
        doc.resources = Object.assign(doc.resources, nd.config);
      } else if (nd.type === "event" || nd.type === "trigger") {
        // Walk event -> (optional condition) -> effect
        const nextIds = outEdges.get(nd.id) || [];
        for (const nid of nextIds) {
          const mid = byId.get(nid);
          if (!mid) continue;
          if (mid.type === "condition") {
            const effIds = outEdges.get(mid.id) || [];
            for (const eid of effIds) {
              const eff = byId.get(eid);
              if (eff && eff.type === "effect") {
                compiledRules.push({
                  id: `r_${nd.id}_${eff.id}`,
                  trigger: nd.config?.trigger || "on_merge",
                  condition: mid.config || { metric: "merges", op: "gte", value: 1 },
                  effect: eff.config || { type: "gain_energy", amount: 1 },
                });
              }
            }
          } else if (mid.type === "effect") {
            compiledRules.push({
              id: `r_${nd.id}_${mid.id}`,
              trigger: nd.config?.trigger || "on_move",
              condition: null,
              effect: mid.config || { type: "bonus_score", amount: 10 },
            });
          }
        }
      }
    }
    doc.rules = compiledRules;
    const validation = validateARL(doc);
    return { ok: validation.valid, arl: doc, validation };
  }

  // =========================================================================
  // 3. SANDBOXED STEP-BY-STEP RULE INTERPRETER & DEBUGGER
  // =========================================================================
  function evalCondition(cond, metrics) {
    if (!cond) return true;
    const lhs = Number(metrics[cond.metric] ?? 0);
    const rhs = Number(cond.value ?? 0);
    if (cond.op === "eq") return lhs === rhs;
    if (cond.op === "neq") return lhs !== rhs;
    if (cond.op === "gt") return lhs > rhs;
    if (cond.op === "gte") return lhs >= rhs;
    if (cond.op === "lt") return lhs < rhs;
    if (cond.op === "lte") return lhs <= rhs;
    if (cond.op === "mod_eq") return rhs > 0 && (lhs % rhs === 0);
    return false;
  }

  function executeARLTrigger(doc, triggerName, runtimeState, stepMetrics = {}) {
    const V4 = V4Ref();
    const t0 = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    const debugTrace = [];
    let steps = 0;

    for (const rule of doc.rules || []) {
      if (steps >= MAX_STEPS_PER_TURN) {
        debugTrace.push({ ruleId: rule.id, aborted: "MAX_STEPS_PER_TURN" });
        break;
      }
      const now = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
      if (now - t0 > MAX_EXEC_MS) {
        debugTrace.push({ ruleId: rule.id, aborted: "MAX_EXEC_MS" });
        break;
      }
      if (rule.trigger !== triggerName) continue;
      steps++;
      const matched = evalCondition(rule.condition, stepMetrics);
      if (!matched) {
        debugTrace.push({ ruleId: rule.id, matched: false });
        continue;
      }
      const ef = rule.effect;
      let outcome = {};
      if (ef.type === "gain_energy") {
        const added = V4.gainResource(runtimeState.resources, "energy", Math.min(5, Math.max(0, Number(ef.amount || 1))));
        outcome = { energyAdded: added };
      } else if (ef.type === "spend_energy") {
        const spent = V4.spendResource(runtimeState.resources, "energy", Math.max(0, Number(ef.amount || 1)));
        outcome = { energySpent: spent };
      } else if (ef.type === "bonus_score") {
        const add = Math.min(2000, Math.max(0, Math.floor(Number(ef.amount || 0))));
        runtimeState.boards[0].score += add;
        outcome = { bonusScore: add };
      } else if (ef.type === "skip_next_spawn") {
        runtimeState.extra.skipNextSpawn = true;
        outcome = { skipNextSpawn: true };
      } else if (ef.type === "spawn_override_prob4") {
        runtimeState.extra.tempProb4 = Math.max(0, Math.min(0.5, Number(ef.amount ?? 0.25)));
        outcome = { tempProb4: runtimeState.extra.tempProb4 };
      } else if (ef.type === "clear_smallest_tile") {
        const g = runtimeState.boards[0].grid;
        let pick = null, minV = Infinity;
        for (let r = 0; r < g.length; r++) for (let c = 0; c < g[r].length; c++) {
          if (g[r][c] > 0 && g[r][c] < minV) { minV = g[r][c]; pick = [r, c]; }
        }
        if (pick) { g[pick[0]][pick[1]] = 0; outcome = { clearedAt: pick, val: minV }; }
      } else if (ef.type === "set_flag") {
        runtimeState.extra.flags[String(ef.flag || "custom").slice(0, 24)] = true;
        outcome = { flag: ef.flag };
      } else if (ef.type === "place_terrain") {
        const b = runtimeState.boards[0];
        if (!b.terrain) {
          b.terrain = Array.from({ length: b.rows }, () => Array.from({ length: b.cols }, () => ({ type: "normal" })));
        }
        const tType = String(ef.terrain || "energy").slice(0, 20);
        const empties = [];
        for (let r = 0; r < b.rows; r++) for (let c = 0; c < b.cols; c++) {
          if (b.terrain[r][c].type === "normal") empties.push([r, c]);
        }
        if (empties.length) {
          const idx = Math.floor(runtimeState.rngPool.next("event") * empties.length);
          const [tr, tc] = empties[idx];
          b.terrain[tr][tc] = { type: tType };
          outcome = { placedTerrain: tType, at: [tr, tc] };
        }
      }
      debugTrace.push({ ruleId: rule.id, matched: true, effect: ef.type, outcome });
    }
    return { steps, debugTrace };
  }

  function debugARLTurn(doc, stepMetrics = {}) {
    const V4 = V4Ref();
    const check = validateARL(doc);
    if (!check.valid) return { ok: false, errors: check.errors, trace: [] };
    const rt = V4.createUniversalState({
      mode: "arl_debug",
      masterSeed: "ARL-DEBUG-STEP",
      boards: [{ id: "main", rows: doc.board?.rows || 4, cols: doc.board?.cols || 4, grid: Array.from({ length: doc.board?.rows || 4 }, () => new Array(doc.board?.cols || 4).fill(0)) }],
      resources: doc.resources || {},
      extra: { flags: {}, skipNextSpawn: false },
    });
    rt.boards[0].grid[0][0] = 2;
    rt.boards[0].grid[0][1] = 4;
    const metrics = Object.assign({ turn: 1, score: 120, maxTile: 64, merges: 2, empties: 8, energy: rt.resources.energy, gained: 32 }, stepMetrics);
    const triggers = ["on_move", "on_merge", "on_turn_end", "on_tile_forged"];
    const trace = [];
    for (const trig of triggers) {
      const r = executeARLTrigger(doc, trig, rt, metrics);
      for (const entry of r.debugTrace) trace.push(Object.assign({ trigger: trig }, entry));
    }
    return {
      ok: true,
      trace,
      finalScore: rt.boards[0].score,
      finalEnergy: rt.resources.energy,
      flags: rt.extra.flags,
    };
  }

  // =========================================================================
  // 4. AUTOMATED PLAYABILITY, LOOP, REACHABILITY & BALANCE EVALUATOR (Sec 9.4)
  // =========================================================================
  function evaluateARLPlayability(doc, opts = {}) {
    const Eng = EngRef();
    const V4 = V4Ref();
    const check = validateARL(doc);
    if (!check.valid) {
      return {
        ok: false,
        runnable: false,
        loopFree: !check.errors.some((e) => e.code === "GRAPH_CYCLE_DETECTED" || e.code === "RECURSION_FORBIDDEN"),
        errors: check.errors,
        humanFunDisclaimer: "Validation failed.",
      };
    }

    const trials = Math.max(2, Math.min(10, Number(opts.trials || 4)));
    const maxMoves = Math.min(120, Number(doc.resources?.maxMoves || 80) || 80);
    const goalTarget = Number(doc.goals?.[0]?.target || 256);
    const spec = Eng.defaultRuleSpec({
      mode: doc.board.topology === "rect" ? "normal" : doc.board.topology,
      topology: doc.board.topology || "rect",
      boardSize: Math.max(doc.board.rows || 4, doc.board.cols || 4),
      mergeRule: doc.board.mergeRule || "standard",
      moveRule: doc.board.moveRule || "slide",
      spawnProb4: Number(doc.board.spawnProb4 ?? 0.1),
    });

    const scores = [];
    const moveCounts = [];
    let reachableStates = 0, wins = 0, conservationViolations = 0, totalDebugSteps = 0;

    for (let t = 0; t < trials; t++) {
      const baseSt = Eng.createGameState(spec, `ARL-EVAL-${t}`);
      const rt = V4.createUniversalState({
        mode: "arl_eval",
        masterSeed: `ARL-EVAL-${t}`,
        boards: [{ id: "main", rows: baseSt.grid.length, cols: baseSt.grid[0].length, grid: baseSt.grid, ruleSpec: spec }],
        resources: doc.resources || {},
        extra: { flags: {}, skipNextSpawn: false },
      });

      for (let m = 0; m < maxMoves; m++) {
        const legals = Eng.getLegalDirections(rt.boards[0].grid, spec);
        if (!legals.length) break;
        reachableStates += legals.length;
        // Pick greedy legal move for fast playtest
        let bestD = legals[0], bestG = -1;
        for (const d of legals) {
          const mv = Eng.applyMove(rt.boards[0].grid, d, spec);
          if (mv.gained > bestG) { bestG = mv.gained; bestD = d; }
        }
        const mv = Eng.applyMove(rt.boards[0].grid, bestD, spec);
        rt.boards[0].grid = mv.grid;
        rt.boards[0].score += Math.round(mv.gained * Number(doc.scoring?.multiplier || 1.0));
        rt.turn++;

        const mx = Eng.getGridMaxTile(rt.boards[0].grid);
        const emp = rt.boards[0].grid.flat().filter((v) => v === 0).length;
        const metrics = { turn: rt.turn, score: rt.boards[0].score, maxTile: mx, merges: mv.merges, empties: emp, energy: rt.resources.energy, gained: mv.gained };
        totalDebugSteps += executeARLTrigger(doc, "on_move", rt, metrics).steps;
        if (mv.merges > 0) totalDebugSteps += executeARLTrigger(doc, "on_merge", rt, metrics).steps;
        if (mx >= 64 && mv.gained >= 64) totalDebugSteps += executeARLTrigger(doc, "on_tile_forged", rt, metrics).steps;
        totalDebugSteps += executeARLTrigger(doc, "on_turn_end", rt, metrics).steps;

        if (!rt.extra.skipNextSpawn) {
          const empties = [];
          for (let r = 0; r < rt.boards[0].rows; r++) for (let c = 0; c < rt.boards[0].cols; c++) if (rt.boards[0].grid[r][c] === 0) empties.push([r, c]);
          if (empties.length) {
            const [sr, sc] = empties[Math.floor(rt.rngPool.next("spawn") * empties.length)];
            const p4 = rt.extra.tempProb4 ?? spec.spawnProb4;
            rt.boards[0].grid[sr][sc] = rt.rngPool.next("spawn") < p4 ? 4 : 2;
          }
        }
        rt.extra.skipNextSpawn = false;
        rt.extra.tempProb4 = undefined;

        if (!V4.verifyResourceConservation(rt.resources).ok) conservationViolations++;
        if (mx >= goalTarget) { wins++; break; }
      }
      scores.push(rt.boards[0].score);
      moveCounts.push(rt.turn);
    }

    const avgScore = Math.round(scores.reduce((a, b) => a + b, 0) / trials);
    const avgMoves = Math.round(moveCounts.reduce((a, b) => a + b, 0) / trials);
    const variance = scores.reduce((acc, s) => acc + (s - avgScore) ** 2, 0) / Math.max(1, trials);
    const cv = avgScore > 0 ? Number((Math.sqrt(variance) / avgScore).toFixed(2)) : 0;

    return {
      ok: true,
      runnable: reachableStates > 0,
      loopFree: true,
      resourceBalanced: conservationViolations === 0,
      trials,
      avgScore,
      avgMoves,
      winRatePct: Math.round((wins / trials) * 100),
      randomnessCV: cv,
      reachableBranchSamples: reachableStates,
      totalRuleExecSteps: totalDebugSteps,
      estimatedDifficulty: wins / trials >= 0.65 ? "Accessible" : (wins === 0 ? "Hard" : "Balanced"),
      humanFunDisclaimer: "AI playtest verifies mechanical runnability, loop safety & resource conservation only — NOT subjective fun. Human playtest review is required.",
    };
  }

  const api = {
    ARL_VERSION,
    MAX_ARL_BYTES,
    MAX_NODES,
    MAX_RULES,
    MAX_STEPS_PER_TURN,
    NODE_TYPES,
    ALLOWED_OPS,
    ALLOWED_EFFECTS,
    FORBIDDEN_SECURITY_TOKENS,
    defaultARLDocument,
    validateARL,
    compileGraphToARL,
    executeARLTrigger,
    debugARLTurn,
    evaluateARLPlayability,
  };

  root.Game2048ARL = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
