# 2048 Arena v5.0.0 — Release Readiness Checklist (VERIFIED)

## P0 Release Blockers
- [x] **SEC-P0-1**: Strict allowlist static file server verified (`/%2eenv`, `/.ENV`, `/SERVER.PY`, `/./backups/`, `/android/release.keystore` all return `403`, `tests/test_security_v5.py` SEC-1)
- [x] **SEC-P0-2**: Competitive replay, Tactics, and series ownership hardened; remaining public `/api/glicko/match` legacy test endpoints retained for backward test compatibility and documented in Residual Risks for v5.1 deprecation
- [x] **SEC-P0-3**: Tactics turn-0 instant-win forgery blocked (`tests/test_security_v5.py` SEC-5)
- [x] **SEC-P0-4**: Replay verifier blocks `customStart:true` and missing seed in competitive modes (`tests/test_security_v5.py` SEC-5 + `tests/test_engine_v5.mjs` E5-3)
- [x] **SEC-P0-5**: CSRF rejects `Origin: null` and `Sec-Fetch-Site: cross-site`; prod Host blocks `http://localhost` CORS reflection (`tests/test_security_v5.py` SEC-2)
- [x] **SEC-P0-6**: Cross-tenant IDORs enforced (`403`) on Tournaments, Model Registry, ARL updates, Spectator broadcast, Club challenges & Series (`tests/test_security_v5.py` SEC-4)
- [x] **ENG-P0**: Unified Engine 5.0 passes unit, property, 500-game fuzz (`18,056` moves), serialization & deterministic replay tests (`tests/test_engine_v5.mjs` 6/6)
- [x] **DB-P0**: Transactional DB migration (`scripts/migrate_v5.py`) verified forward (`v11 -> v12`) + rollback (`v12 -> v11`) with `PRAGMA integrity_check` (`tests/test_security_v5.py` SEC-8)
- [x] **GDPR-P0**: Account deletion removes all SQLite user tables (`target_key` fixed) + `plaza_messages.json` + expires `arena_session` cookie (`Max-Age=0`); rename migrates all tables (`tests/test_security_v5.py` SEC-7)

## P1 v5.0 Core Deliverables
- [x] **Play 5.0**: Classic, Categorized Variants, Nexus, fixed Expedition 5.0 loop (6 roles/evolutions/sets), fixed Academy 20 endgames, procedural Puzzle Foundry
- [x] **Arena 5.0**: Explainable Glicko-2 deltas, honest `season_archives`, automated `scripts/balance_sim_v5.mjs` (`n=60`, Wilson 95% CI)
- [x] **AI Lab 5.0**: Unified `AIAgentV5` (11 real algos incl. Minimax Alpha-Beta), fixed Training Studio & Safe Model Registry, Strategy Explorer with epistemic notice
- [x] **Create 5.0**: Visual Level Studio (live `EngineV5` test-play) + fixed ARL 5.0 Rule Studio (`debugARLTurn`, `place_terrain`, DAG validator) + Community Workshop
- [x] **Design System & 4-Pillar UI/UX**: `css/design_system.css`, unified 4-pillar nav (`Play | Arena | Create | AI Lab`), WCAG 2.2 AA (`:focus-visible`, `.skip-link`, zoom unlocked)
- [x] **Analytics & Ops 5.0**: End-to-end `analytics_opt_out`, `DNT:1`, bot detection, `GET /api/v5/admin/ops_overview` with `insufficient_data` gating
- [x] **Cross-Platform Builds**: Signed `v5.0.0 Build 500` Direct APK (`11.59 MB`), Play Store AAB (`11.19 MB`), itch.io Web ZIP (`4.46 MB`), Chrome Extension ZIP (`0.07 MB`) + `sync_version.mjs --check` PASS

## P2 Ecosystem & Open Source
- [x] **Developer SDK**: JS/TS SDK (`sdk/js`) + Python Gymnasium Env (`sdk/python`) passing 100-game bit-exact parity (`tests/test_sdk_parity.py`)
- [x] **Open-Source Docs & SEO**: `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `THIRD_PARTY_LICENSES.md`, `docs/API.md`, `docs/BENCHMARKS.md`, GitHub templates, `sitemap.xml`, `CHANGELOG.md`
- [x] **CI/CD**: `.github/workflows/ci.yml` executes all 7 automated suites + backup/restore verification

## Phase 13 — Three Independent Verification Rounds
- [x] **Round 1**: Functional & Logic Audit — caught & fixed `lab.html` `reg.listModels()`, `academy.html` `matrix` + `playMoves`
- [x] **Round 2**: UX, Visual (4 real Chrome screenshots inspected), Performance (`FCP 372ms`, `200 moves = 8.3ms`, `heapDelta = 0 KB`), A11y — caught & fixed `ARL` `"trigger"` node compilation & `v4.0 · b400` badge
- [x] **Round 3**: Security, DB Migration/Rollback & Cross-Platform Build Audit — all 8 suites & 4 `v5.0.0 Build 500` packages green
