/* 2048 Arena v3.0.0 — Workshop 3.0: Declarative Visual Rule Creator,
 * Strict Security Validator (Zero Arbitrary JS), AI Auto-Playtest & Version History (Sec 8).
 */
(function (root) {
  "use strict";

  const EngineRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const AIRef = () => root.Game2048AI || (typeof require === "function" ? require("./ai.js") : null);

  const FORBIDDEN_PATTERNS = ["<script", "javascript:", "eval(", "new function", "__proto__", "constructor", "import(", "require("];

  /**
   * Strict declarative rule safety & compatibility check.
   */
  function validateDeclarativeRule(rawSpec = {}) {
    const Eng = EngineRef();
    const errors = [];
    if (!rawSpec || typeof rawSpec !== "object" || Array.isArray(rawSpec)) {
      return { valid: false, errors: [{ code: "NOT_OBJECT", message: "Rule spec must be a plain declarative object." }], warnings: [] };
    }
    const serialized = JSON.stringify(rawSpec);
    if (serialized.length > 16384) {
      errors.push({ code: "SPEC_TOO_LARGE", message: "Declarative rule JSON exceeds 16 KB limit." });
    }
    const low = serialized.toLowerCase();
    for (const pat of FORBIDDEN_PATTERNS) {
      if (low.includes(pat)) {
        errors.push({ code: "UNSAFE_PATTERN", message: `Executable or unsafe token rejected: ${pat}` });
      }
    }
    if (errors.length) return { valid: false, errors, warnings: [] };
    if (Eng && typeof Eng.validateRuleSpec === "function") {
      const res = Eng.validateRuleSpec(rawSpec);
      return Object.assign({ valid: Boolean(res.ok ?? res.valid) }, res);
    }
    return { ok: true, valid: true, errors: [], warnings: [], spec: rawSpec };
  }

  /**
   * AI Auto-Playtest: runs fast deterministic seeded trials on any valid custom rule spec
   * to estimate solvability, average score, max tile reached, deadlock rate & difficulty tier.
   */
  function autoPlaytestRuleSpec(rawSpec = {}, opts = {}) {
    const Eng = EngineRef();
    const AI = AIRef();
    const check = validateDeclarativeRule(rawSpec);
    if (!check.valid) return { ok: false, playable: false, errors: check.errors };
    const spec = check.spec || Eng.defaultRuleSpec(rawSpec);
    const trials = Math.max(1, Math.min(8, Number(opts.trials || 3)));
    const maxMoves = Math.min(180, Number(spec.maxMoves || 120) || 120);
    const solver = AI ? new AI.SolverEngine() : null;

    let totalScore = 0, totalMoves = 0, wins = 0, deadlocks = 0, bestTile = 2;
    for (let t = 0; t < trials; t++) {
      const st = Eng.createGameState(spec, `WS3-PT-${t}`, Array.isArray(rawSpec.initialGrid) ? rawSpec.initialGrid.map((r) => r.slice()) : null);
      const dirCnt = Eng.getDirCount(spec);
      let step = 0;
      while (step < maxMoves) {
        const legals = Eng.getLegalDirections(st.grid, spec);
        if (!legals.length) { deadlocks++; break; }
        let chosen = legals[0];
        if (AI && spec.boardSize === 4 && spec.topology === "rect" && spec.mergeRule === "standard" && solver) {
          const r = AI.evaluateDirectionsExpectimax(st.grid, 1, solver);
          if (r && legals.includes(r.bestDir)) chosen = r.bestDir;
        } else {
          let bestG = -1;
          for (const d of legals) {
            const mv = Eng.applyMove(st.grid, d, spec);
            if (mv.gained > bestG) { bestG = mv.gained; chosen = d; }
          }
        }
        Eng.stepGameState(st, chosen);
        step++;
        const out = Eng.evaluateOutcome(st, spec);
        if (out.won || out.status === "won") { wins++; break; }
        if (out.over || out.status === "lost") { deadlocks++; break; }
      }
      totalScore += st.score;
      totalMoves += st.moves;
      const mx = Eng.getGridMaxTile(st.grid);
      if (mx > bestTile) bestTile = mx;
    }

    const avgScore = Math.round(totalScore / trials);
    const avgMoves = Math.round(totalMoves / trials);
    const winRatePct = Math.round((wins / trials) * 100);
    const deadlockRatePct = Math.round((deadlocks / trials) * 100);
    const estimatedDifficulty = winRatePct >= 66 ? "Accessible" : (deadlockRatePct >= 66 ? "Hard" : "Balanced");

    return {
      ok: true,
      playable: avgMoves >= 3,
      trials,
      avgScore,
      avgMoves,
      bestTileReached: bestTile,
      winRatePct,
      deadlockRatePct,
      estimatedDifficulty,
      note: "Estimated via fast deterministic AI trials (not an exact proof of solvability).",
    };
  }

  function createRemixDraft(parentRule, authorName = "You") {
    return {
      id: "",
      parentId: String(parentRule?.id || ""),
      parentAuthor: String(parentRule?.author || ""),
      title: `${String(parentRule?.title || "Custom Rule").slice(0, 42)} (Remix)`,
      summary: `Remixed from ${parentRule?.author || "Community"} · ${parentRule?.summary || ""}`.slice(0, 180),
      author: authorName,
      version: 1,
      ruleSpec: JSON.parse(JSON.stringify(parentRule?.ruleSpec || {})),
      tags: Array.isArray(parentRule?.tags) ? parentRule.tags.slice(0, 6) : ["remix"],
    };
  }

  const api = {
    FORBIDDEN_PATTERNS,
    validateDeclarativeRule,
    autoPlaytestRuleSpec,
    createRemixDraft,
  };

  root.Game2048WorkshopV3 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
