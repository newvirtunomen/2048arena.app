# 2048 Arena v4.0.0 — Arena Rule Language (ARL 4.0) Specification

> **Implementation**: `js/arl.js` · **Server Validation**: `POST /api/v4/arl/publish` (`server.py` + `db.py` `arl_rules_v4`)  
> **Security Guarantee**: Strictly declarative JSON/DAG rule engine — **zero arbitrary JavaScript execution**.

---

## 1. Security Sandbox & Resource Limits

Every ARL document (both client-side `validateARL()` and server-side `/api/v4/arl/publish`) is enforced against hard safety limits:

- **Max Payload Size**: `24 KB` (`24,576` bytes).
- **18 Forbidden Executable & Prototype Tokens**: Rejects any string/key containing `eval(`, `Function(`, `new Function`, `setTimeout`, `setInterval`, `import(`, `require(`, `window.`, `document.`, `globalThis`, `process.`, `__proto__`, `constructor`, `prototype`, `<script`, `javascript:`, `fetch(`, `XMLHttpRequest`.
- **Zero Recursion / DAG Verification**: Visual node graphs (`compileGraphToARL`) are topologically sorted with **Kahn's algorithm**; any cyclic dependency graph is rejected (`CYCLE_DETECTED`) before compilation.
- **Deterministic Execution Caps**:
  - Max `48` rule evaluation steps per turn (`MAX_EXEC_STEPS = 48`).
  - Max `25 ms` wall-clock timeout per turn (`MAX_EXEC_MS = 25`).
  - Strictly bounded numeric mutation ranges (e.g., energy deltas, spawn multipliers, max board `6×6`).

---

## 2. Declarative Schema & Visual Node Graph (`compileGraphToARL`)

ARL 4.0 supports 6 strongly typed node categories in the visual editor:

| Node Type | Purpose | Supported Config Keys |
| :--- | :--- | :--- |
| `event` | Trigger hook | `on_move`, `on_merge`, `on_turn_end`, `on_tile_tier` |
| `condition` | Pure numeric predicate | `metric` (`merges`, `score`, `empty`, `turn`, `energy`), `op` (`gt`, `gte`, `lt`, `lte`, `eq`), `value` |
| `effect` | Bounded state mutation | `gain_energy`, `bonus_score`, `add_moves`, `spawn_four_bias` |
| `resource` | Custom pool declaration | `name`, `initial`, `max` |
| `goal` | Victory condition | `tile` (`64..8192`), `score`, `survive_turns` |
| `state` | Scoped counter/flag | `key`, `initialValue` |

---

## 3. Step Debugger & Automated Playability Evaluator

- **Step-by-Step Debugger (`debugARLTurn`)**: Executes one turn against a sample board and emits a full trace of every evaluated condition, triggered effect, resource delta, and remaining step budget.
- **Automated Playability Evaluation (`evaluateARLPlayability`)**: Runs deterministic AI trial games and reports:
  - `runnable` (zero exceptions, legal initial state)
  - `loopFree` (zero step/time cap aborts)
  - `resourceBalanced` (no unbounded energy/score explosion)
  - `avgScore`, `avgMoves`, `winRate`
  - **Mandatory Epistemic Disclaimer (`humanFunDisclaimer`)**: Explicitly clarifies that automated verification checks technical runnability, loop freedom, and resource bounds only — **it does NOT prove human fun or aesthetic quality**.
