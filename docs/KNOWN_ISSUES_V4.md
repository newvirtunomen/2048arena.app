# 2048 Arena v4.0.0 — Known Limitations, Unverified Items & Epistemic Boundaries

This document explicitly records what is **not** guaranteed or **not yet verified on external hardware**, in strict accordance with engineering honesty standards.

---

## 1. Explicitly Unverified Items (Honest Status)

| Item | Status | Reason / Next Step |
| :--- | :--- | :--- |
| **Physical Android Device Smoke Test (`v4.0.0 b400`)** | **Unverified on physical phone** | Signed `2048-Arena-v4.0.0-b400-direct-release.apk` and `playStore-release.aab` built and cryptographically verified via `apksigner` / `jarsigner` with 0 native `.so` (16 KB compliant); requires sideload/emulator install on a physical Android device before Google Play production promotion. |
| **Production VPS Deployment (`https://2048arena.app`)** | **Not deployed (awaiting explicit approval)** | Per release safety constraints, production server, database, GitHub remote, and Google Play Console were intentionally untouched. |
| **Human-Calibrated Puzzle Foundry Difficulty** | **Algorithm-estimated (`algorithm_estimated`)** | New procedural Foundry puzzles have `0` real human solves initially and are explicitly labeled `algorithm_estimated` until sufficient human completion telemetry accumulates (`human_calibrated`). |
| **Global Competitive Fairness Conclusions (`n >= 30`)** | **Sample-gated (`insufficient_sample` on fresh DB)** | `GET /api/v4/fairness/report` withholds global P1/P2 or mobile/desktop conclusions until `>= 30` real matches exist in `fairness_telemetry_v4`. (Local offline paired-seed Tactics balance sim of 40 duels passed within 95% CI.) |

---

## 2. Architectural & Epistemic Boundaries

1. **Turn-Based Online Tactics Transport**: The backend uses Python stdlib `RobustThreadingHTTPServer` + SQLite WAL REST with optimistic `turn_seq` concurrency (`HTTP 409 Conflict`), rather than persistent WebSockets. Async / turn-based Tactics rooms are authoritative and recoverable without pretending to run sub-50ms lockstep WebSocket streaming.
2. **Replay Integrity ≠ External AI Prevention**: Deterministic `ReplayV4` verification proves mathematical legality of every action, RNG stream, and terminal score, **not** the absence of a human reading an external solver on a second device.
3. **ARL Automated Playtest ≠ Fun Proof**: `evaluateARLPlayability()` proves technical runnability, loop freedom, and resource boundedness only; it does not certify subjective fun or long-term meta depth.
4. **Statistical vs Exact Solvers**: In Puzzle Foundry, deterministic puzzles verified by BFS/DFS/IDA*/DP are tagged `exact_proof`; stochastic puzzles tested by Expectimax/Monte Carlo are strictly tagged `statistical_estimate` (`isMathematicalProof: false`).
5. **Expedition Build Analyzer Survival Bias**: Observational win-rate lift of late-act relics correlates with survival bias; causal strength is attributed via `directScore`, `avgTriggers`, and paired-seed counterfactual simulations (`scripts/balance_sim_v4.mjs`).
6. **Classic 4×4 Bitboard AI Scope**: Classic 4×4 bitboard Expectimax / WASM / N-Tuple agents are explicitly blocked from running on incompatible multi-board Nexus, Dynamic Worlds, or Tactics states; those modes route exclusively to their dedicated generalized strategy AIs.
