# 2048 Arena v4.0.0 — Known Limitations, Unverified Items & Epistemic Boundaries

This document explicitly records what is **not** guaranteed or **not yet verified on external hardware**, in strict accordance with engineering honesty standards.

---

## 1. Explicitly Unverified Items (Honest Status)

| Item | Status | Reason / Next Step |
| :--- | :--- | :--- |
| **Android Emulator Smoke Test (`v4.0.0 b400`)** | **Verified (`medium_phone`, API 36)** | Signed `2048-Arena-v4.0.0-b400-direct-release.apk` installed (`versionCode=400`, `versionName=4.0.0`), cold launched with `0` `AndroidRuntime`/`Capacitor/Console` errors, and visually confirmed rendering `2048 Arena v4.0.0 · b400` edge-to-edge UI. Physical phone hardware testing remains recommended prior to Google Play production promotion. |
| **Production VPS Deployment (`https://2048arena.app`)** | **Deployed & Verified (`v4.0.0 Build 400`)** | Pre-deploy SQLite snapshot `2048-backup-20261230T013422Z-pre-v400-deploy.zip` verified via `--dry-run`; live HTTPS health, 18 v4 assets, v4 APIs, `403` dir listing guard, and in-app APK manifest all verified HTTP 200. Google Play AAB remains local/private until Play Console upload. |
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
