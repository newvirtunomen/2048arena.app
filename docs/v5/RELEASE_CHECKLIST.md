# 2048 Arena v5.0.0 — Release Readiness Checklist

> Version `v5.0.0 (Build 500)` may ONLY be tagged once every P0 & P1 gate below is verified with real command/test output.

## P0 Release Blockers
- [ ] **SEC-P0-1**: Strict allowlist static file server verified (`/%2eenv`, `/.ENV`, `/SERVER.PY`, `/./backups/` all blocked)
- [ ] **SEC-P0-2**: Arbitrary client rating forgery closed (`/api/glicko/match`, `/api/glicko/ruleset_match`, unauth Elo/Glicko mutations)
- [ ] **SEC-P0-3**: Server-authoritative Tactics v4/v5 step validation & win computation verified
- [ ] **SEC-P0-4**: Replay verifier blocks `customStart:true`, arbitrary `initialBoard`, cross-user replay reuse; quarantines unverified extremes
- [ ] **SEC-P0-5**: CSRF rejects `Origin: null`; prod CORS + credentials locked to trusted prod origins only
- [ ] **SEC-P0-6**: All 6 IDOR endpoints enforce strict ownership / RBAC
- [ ] **ENG-P0**: Unified Engine 5.0 passes unit, property, 500-game fuzz, serialization & deterministic replay tests
- [ ] **DB-P0**: Transactional DB migration (`scripts/migrate_v5.py`) tested forward + rollback with `PRAGMA integrity_check`
- [ ] **GDPR-P0**: Account deletion removes all user tables + clears cookie; rename migrates all SQLite tables atomically

## P1 v5.0 Core Deliverables
- [ ] **Play 5.0**: Classic, Categorized Variants, Nexus, fixed Expedition 5.0 loop (6 roles/evolutions/sets/boss), fixed Academy lessons/endgames, true procedural Puzzle Foundry
- [ ] **Arena 5.0**: Consolidated explainable Glicko-2, honest `season_archives`, automated `balance_sim_v5.mjs` with Wilson 95% CI
- [ ] **AI Lab 5.0**: Unified `AIAgentV5` (11 real algos incl. Minimax Alpha-Beta), fixed Training Studio & persistent Model Registry, Worker offload, Strategy Explorer with epistemic limits
- [ ] **Create 5.0**: Visual Level Studio + fixed ARL 5.0 Rule Studio (`debugARLTurn`, `place_terrain`, static validator) + Community Workshop search/play/remix
- [ ] **Design System & 4-Pillar UI/UX**: `css/design_system.css`, 4-pillar nav (`Play | Arena | Create | AI Lab`), WCAG 2.2 AA (`user-scalable` restored, `:focus-visible`), ZH/EN parity
- [ ] **Analytics & Ops 5.0**: End-to-end `analytics_opt_out`, server `env`, bot detection, real funnel/D1/D7/D30 ops endpoint with `insufficient_data` gating
- [ ] **Cross-Platform Builds**: Web/PWA, Android APK + Play Store AAB, itch.io Web ZIP, Chrome Extension ZIP verified + `sync_version.mjs --check`

## P2 Ecosystem & Open Source
- [ ] **Developer SDK**: JS/TS SDK (`sdk/js`) + Python Gymnasium Env (`sdk/python`) passing 100-game bit-exact parity test
- [ ] **Open-Source Docs & SEO**: `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `THIRD_PARTY_LICENSES.md`, `docs/API.md`, `docs/BENCHMARKS.md`, GitHub templates, `sitemap.xml`, `CHANGELOG.md`
- [ ] **CI/CD**: `.github/workflows/ci.yml` executes all suites (version, engine, v4, v5, SDK parity, server API, security)

## Phase 13 — Three Independent Verification Rounds
- [ ] **Round 1**: Functional & Logic Audit (all pages, buttons, states, edge cases)
- [ ] **Round 2**: UX, Visual (Chrome screenshots desktop + mobile), Performance (LCP/INP/CLS/heap), A11y & i18n Audit
- [ ] **Round 3**: Security, DB Migration/Rollback, Cross-Platform Build & Release Audit
