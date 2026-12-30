# 2048 Arena v5.0.0 — Arena Ascension (Build 500) Master Plan

**Tagline:** *Beyond 2048. Play, Compete, Create, Research.*  
**Development Branch:** `feat/v5.0.0-arena-ascension` (branched from `main` @ `4a1811d`, production baseline `v4.1.0 Build 410`)  
**Target Version:** `v5.0.0` (Build `500`) — tagged `v5.0.0` strictly upon passing all P0/P1 gates in `RELEASE_CHECKLIST.md`.

## 1. Four Core Product Pillars (Information Architecture)
1. **Play** (`play.2048arena.app` / `/play` & Home Quick-Play): Classic 2048 (pure flagship), categorized Variants (with experimental drawer), Nexus Multi-Board, Expedition 4.0/5.0 Roguelike, Verified Campaign, and Puzzle Foundry/Endgames.
2. **Arena** (`arena.2048arena.app` / `/arena`): Same-Seed, Timed, Move-Limited, Async Duel, Live Duel, Authoritative Tactics Turn-Based Duel, Friend Rooms, 8-Format Auditable Tournaments, Consolidated Glicko-2 with Explainable Rating Deltas, and Automated Tactics Balance Verification.
3. **Create** (`workshop.2048arena.app` / `/create` / `/workshop`): Visual Level Studio (board size, tiles, obstacles, all 10 terrains, win/loss/step/time limits, live test-play, undo/redo, JSON import/export), Visual + Advanced ARL 5.0 Rule Studio (syntax/static validation, error location, step debugger, strict zero-eval sandbox), and Community Workshop (publish, drafts, versioning, search/filter, favorites, ratings, remix lineage, moderation).
4. **AI Lab** (`lab.2048arena.app` / `/lab`): Unified `AIAgentV5` Interface (11 real algorithms incl. Alpha-Beta Minimax for Tactics & Worst-Case Spawner), Worker-Backed Benchmark Studio, Fixed N-Tuple Training Studio + Persistent Safe Model Registry, Strategy Explorer with Epistemic Honesty, and Cross-Language Developer SDK (JS/TS + Python Gymnasium `Arena2048Env`).

## 2. Phased Execution Roadmap & Priority Gates
| Phase | Scope | Priority | Acceptance Gate |
| :--- | :--- | :---: | :--- |
| **Phase 0** | Full source audit, baseline tests, branch creation, 8 `docs/v5/` docs | P0 | Baseline 100% green (`58+21+76`), all P0/P1 issues cataloged |
| **Phase 1** | Unified Engine 5.0 (`js/engine_v5.js`) + ReplayV5/V4 parity + Property/Fuzz tests + Server authoritative verifier | P0 | Deterministic 500-game fuzz & property tests pass; competitive assist lock verified |
| **Phase 2** | Play 5.0: Fix Expedition 4.0 soft-lock & 6 roles/evolutions/sets, fix Academy lessons/endgames, true procedural Puzzle Foundry, categorized Variants & Classic polish | P1 | All 6 Play sub-categories playable end-to-end with 0 crashes |
| **Phase 3** | Arena 5.0: Server-authoritative Tactics & Replay verification, remove arbitrary rating endpoints, explainable Glicko-2, honest seasons, automated balance sim (`balance_sim_v5.mjs`) | P0/P1 | 0 rating forgery vectors; real large-sample balance report with Wilson 95% CI |
| **Phase 4** | AI Lab 5.0 + Developer SDK: Unified `AIAgentV5` + Minimax Alpha-Beta, fix `ai_lab_v4↔ntuple` & `ai.js` hot-loop bugs, Worker offloading, JS/TS SDK + Python Gymnasium `Arena2048Env` + cross-language parity test | P1/P2 | 11 real agents verified; JS↔Python bit-exact parity across 100 seeded games |
| **Phase 5** | Create 5.0: Visual Level Studio + fixed ARL 5.0 Rule Studio (`debugARLTurn`, `place_terrain`, DAG validator) + Community Workshop search/remix/moderation | P1 | Visual level & rule creation -> test-play -> publish -> play verified |
| **Phase 6** | Unified Design System (`css/design_system.css`) + 4-Pillar Global Nav + WCAG 2.2 AA fixes + 6-lang i18n parity across all portals | P1 | Remove `user-scalable=no`, `:focus-visible` everywhere, 0 hardcoded broken labels |
| **Phase 7** | Account, Growth & Social: Immutable ownership integrity, complete GDPR account deletion + cookie clear, rename safety, privacy enforcement across all read endpoints | P0/P1 | Account delete removes 100% user tables; privacy `private` enforced everywhere |
| **Phase 8** | Cross-Platform & Performance: Sync Web/PWA/Android/Chrome Ext/itch.io, fix `sw.js` fault-tolerant install & `build_itch_bundle` WASM path, measure real LCP/INP/CLS/FPS/heap | P1 | Real measured Chrome perf baseline & cross-platform build checks pass |
| **Phase 9** | Security & Data Reliability: Allowlist static file server (close `.env`/`db` bypass!), CSRF `Origin: null` fix, prod CORS lock, 6 IDOR fixes, lockout bypass fix, PBKDF2 600k, server ARL/Model/Foundry validators, transactional DB migration + rollback (`scripts/migrate_v5.py`) | P0 | Every P0/P1 security regression test passes (0 bypasses) |
| **Phase 10** | Analytics 5.0 & Ops: Fix `analytics_opt_out` end-to-end, server-derived `env`, bot UA detection, real funnel/D1/D7/D30/error/latency ops endpoint with honest `insufficient_data` gating | P1/P2 | Opt-out respected server+client; zero fabricated stats |
| **Phase 11** | Open-Source & SEO: `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `THIRD_PARTY_LICENSES.md`, `docs/API.md`, `docs/BENCHMARKS.md`, GitHub templates, `sitemap.xml`, canonical/OG tags | P2 | Complete OSS governance & SEO metadata across all portals |
| **Phase 12** | Engineering Quality & CI/CD: Unified test runner (`test_v5_ascension.mjs`, `test_sdk_parity.py`, `test_security_v5.py`, `test_engine.mjs`, `test_v4_phases.mjs`, `test_server_api.py`), hardened `.github/workflows/ci.yml` | P0 | All suites green with zero skipped/weakened assertions |
| **Phase 13** | 3 Independent Audit Rounds (Logic/Functional -> UX/Visual/Perf -> Security/Migration/Build) + Final Delivery Report | P0 | All 3 rounds documented with real evidence & screenshots |
