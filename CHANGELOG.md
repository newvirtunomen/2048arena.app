# Changelog — 2048 Arena

All notable changes follow the single-source version manifest (`version.json`):
`v<Major>.<Minor>.<Patch> (Build <MonotonicVersionCode>)`

## v5.0.0 — Arena Ascension (Build 500) — 2026-12-30
**Beyond 2048. Play, Compete, Create, Research.**

### Unified Engine 5.0 & Competitive Integrity
- Added UI-free deterministic [js/engine_v5.js](js/engine_v5.js) (`RuleSetV5`, canonical Mulberry32 + 64-bit Dual-FNV1a state hash, competitive assist hard-lock forbidding undo/hints/AI/customStart, lossless serialize/deserialize with tamper detection, 500-game randomized fuzz & exact replay verification).
- Hardened server replay verifier (`db.py:verify_replay_descriptor`), Tactics turn-0 instant-win guard, and Glicko-2 explainable rating delta fields (`expectedScore`, `opponentRating`, `opponentRd`, `rdDelta`, per-ruleset `glicko_history`).
- Added automated Tactics & Expedition balance simulator (`scripts/balance_sim_v5.mjs`) with real large-sample Wilson 95% CI reporting (`docs/v5/BALANCE_SIM_V5.json`).

### Play 5.0, Create 5.0 & AI Lab 5.0 + Developer SDK
- **Play 5.0**: Fixed Expedition 4.0/5.0 post-encounter soft-lock (`reward`/`shop`/`rest`/`event`/`defeat` full interactive loop in `play.html`), activated all 6 role passives, Lv.2 relic upgrades, 6 relic evolutions, 4 cross-archetype sets, real corner swap (`act_blueprint_swap`) & causal telemetry; fixed Academy Lessons/Endgames empty binding (`STRATEGY_CURRICULUM`/`TIERED_ENDGAMES`) with direct launch; upgraded Puzzle Foundry with multi-seed procedural variation & real simulation checks.
- **Create 5.0**: Rebuilt `workshop.html` with Visual **Level Studio 5.0** (board size, tile/obstacle/blackhole brush, undo/redo, live `EngineV5` test-play, draft save, JSON export), fixed **ARL 5.0 Rule Studio** (`debugARLTurn`, `place_terrain`, `on_turn_end`, `on_tile_forged`, `avgMoves`) and Community Workshop search & remix.
- **AI Lab 5.0 & Cross-Language Developer SDK**: Added `js/ai_agent_v5.js` unifying **11 real algorithms** (adding true **Alpha-Beta Minimax** for adversarial spawner & Tactics duel), fixed all 5 `ai_lab_v4↔ntuple` training/validation bugs, fixed `lab.html` & `horizons_ui.js` IndexedDB analytics query (`queryRunHistory`), removed dead hot-loop work in `js/ai.js`, loaded pretrained weights in `js/ai_worker.js`, and shipped **JS/TS SDK (`sdk/js`) + Python Gymnasium Environment (`sdk/python/arena2048_env`)** verified with 100-game bit-exact parity (`tests/test_sdk_parity.py`).

### Design System, 4-Pillar UI/UX & WCAG 2.2 AA
- Created unified `css/design_system.css` (typography, spacing, elevation, z-index, motion, semantic colors, light/dark/system/high-contrast themes, `:focus-visible`, `.skip-link`, `prefers-reduced-motion`).
- Unified Global Navigation to 4 core pillars (**Play · Arena · Create · AI Lab** + Home brand link) while preserving backward-compatible subdomains (`/create`, `create.2048arena.app`, `/academy`).
- Removed WCAG-blocking `user-scalable=no` (`index.html`, `embed.html`) and `setSupportZoom(false)` (`MainActivity.java`).

### Security, Privacy, GDPR & Transactional Database Reliability
- **SEC-P0-1**: Replaced static denylist + `SimpleHTTPRequestHandler` fallback in `server.py` with a strict allowlist static server (`unquote` + `posixpath.normpath` + `os.path.realpath` containment), closing `/%2eenv`, `/.ENV`, `/SERVER.PY`, `/./backups/*` arbitrary file read vectors.
- **SEC-P0-5/6**: Rejected `Origin: null` and `Sec-Fetch-Site: cross-site` CSRF; gated `http://localhost` CORS strictly to dev/local hosts; enforced strict ownership/RBAC across tournaments, model registry, ARL updates, spectator broadcast, club challenges, and BO3/BO5 series.
- **SEC-P1**: Raised PBKDF2-SHA256 to 600,000 iterations; routed `/api/profile/recovery_code` through lockout-protected auth; removed admin `?token=` query param & redacted log secrets; fixed GDPR account deletion (`target_key` + 15+ tables + `Max-Age=0` cookie clear) and atomic SQLite rename migration; fixed end-to-end `analytics_opt_out`, `DNT:1`, bot UA detection, honest `season_archives`, and `GET /api/v5/admin/ops_overview` with `insufficient_data` gating.
- Added transactional `scripts/migrate_v5.py` (`PRAGMA user_version`, SHA-256 checksums, pre-migration backup, verified `--rollback`) and strict SHA-256 + `PRAGMA integrity_check` in `scripts/backup_data.py`.

### Open-Source Governance & CI/CD
- Added `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `THIRD_PARTY_LICENSES.md`, `docs/API.md`, `docs/BENCHMARKS.md`, `.github/ISSUE_TEMPLATE/`, `.github/PULL_REQUEST_TEMPLATE.md`, updated `README.md`, `sitemap.xml`, `sw.js` (fault-tolerant install), and expanded `.github/workflows/ci.yml` to run all 7 automated verification suites.

## v4.1.0 — Multi-Domain Portal Architecture (Build 410) — 2026-12-30
- **5 Dedicated Subdomains + Standalone Zero-Scroll Pages**:
  - `https://play.2048arena.app` (`/play` → `play.html`): Full-screen Nexus Multi-Board, Tactics 24-Skill Duel, Dynamic Worlds, Expedition 4.0 & 38-Mode Play Hub with keyboard arrow/WASD support.
  - `https://arena.2048arena.app` (`/arena` → `arena.html`): Full-screen 8-Format Tournament Engine, Global/Nexus Leaderboards & Sample-Gated Fairness Research.
  - `https://academy.2048arena.app` (`/academy` → `academy.html`): Full-screen Playable Puzzle Foundry 4.0 (Exact Solvers + D4 Dedup), 6-Region Campaign 4.0, 12 Strategy Lessons & 20 Endgames.
  - `https://lab.2048arena.app` (`/lab` → `lab.html`): Full-screen N-Tuple RL Training Studio, Safe Model Registry, Held-Out Evolution Lab, Generalized AI Matrix & Analytics 4.0 Workbench.
  - `https://workshop.2048arena.app` (`/workshop` → `workshop.html`): Full-screen ARL 4.0 Visual Node Graph Sandbox, Step Debugger & Community Rules Browser.
- **Cross-Subdomain Auth & Preference Sync (`server.py`, `js/portal_nav.js`, `css/portal.css`)**:
  - Host-header routing + clean sub-path fallback for localhost, offline PWA (`sw.js`) & Android Capacitor.
  - Shared `Domain=.2048arena.app` `HttpOnly` `arena_session` cookie + `/api/auth/whoami`, shared language & theme cookies, `*.2048arena.app` CORS/CSP/CSRF trust, and Cloudflare proxied CNAME + Tunnel ingress rules.

## v4.0.1 — Single-Viewport Zero-Scroll Layout Update (Build 401) — 2026-12-30
- **Desktop & Mobile Zero-Scroll (`100dvh`) Redesign (`css/app.css`, `js/evolution.js`, `js/horizons_ui.js`, `js/mastery_ui.js`)**:
  - Desktop (`>= 960px`): Expanded container (`1240px`), single-row horizontal Hero + inline 4 shortcuts, and balanced 2-column × 3-row Home Bento Grid fitting 100% inside `1280×720` and `1280×800` with `0px` vertical/horizontal scrolling.
  - Mobile (`< 960px`): Single-row non-wrapping account bar, compact 2-row Hero (`38×38` crisp emblem), symmetrical 3+2 Strategic Horizons 4.0 grid, 3-column Expedition 3.0 & Recommendations strip, collapsible Quick Guide, and auto-collapsed Hero on sub-tabs (`Play/Arena/Academy/Lab/Workshop`) — fitting `390×844` and `375×667` (iPhone SE) on one single screen with `0px` scrolling.
  - Active Gameplay (`#gameView`): Dynamic viewport-aware `--board-size` keeping the full board, scores, HUD density bar, and controls inside one screen (`0px` page scroll) on both Desktop and Mobile.
  - Verified across 5 real Chrome viewports (`1280×720`, `1280×800`, `768×1024`, `390×844`, `375×667`) + full v4 E2E + all automated tests (`58/58` engine + `21/21` v4).

## v4.0.0 — Strategic Horizons (Build 400) — 2026-12-29
**Multi-Board Linked Strategy, Dynamic Terrains, Turn-Based 24-Skill Tactics, Expedition 4.0 Roles/Evolutions/Endless, Procedural Puzzle Foundry, Sandboxed ARL 4.0, AI Lab 4.0, 8-Format Tournaments & Research Analytics**

### Phase 0 — Full v3.0 Audit & P0/P1 Remediation
- Repaired `js/ai_lab_v3.js` wrong function bindings (`runBeamSearchMove`, `runMctsMove`, `runCustomDnaMove`), WASM `>= 32768` JS fallback, explicit `checkAgentCapability()`, and multi-topology `random`/`greedy`.
- Auto-merged `X-Session-Token` in `ArenaBridge.apiFetch` (fixing 14+ authenticated v2/v3 calls), fixed Ranked Tactical Hint Lock, re-homed `#modPaneMe` into Account Center, fixed `js/coach.js` (`res.scores`), `js/workshop_v3.js` (`out.won/over`), `js/replay_studio.js` legacy `{m,s,d}` compatibility, and Expedition `boss_singularity` / shop reroll / vault single-trigger.
- Hardened `db.py` & `server.py`: seeded `ev["sp"]` PRNG parity, excluded `__seed_benchmark__` AI ghost from human Glicko-2, full GDPR delete cascade, `list_directory` `403`, `Idempotency-Key` support, and rate limits across all v3/v4 POST routes.

### Engine 4.0, Nexus, Dynamic Worlds & Tactics (`js/engine_v4.js`, `js/nexus.js`, `js/dynamic_worlds.js`, `js/tactics.js`)
- Built Engine 4.0 (`RuleSchema 4.0`): Scoped 7-stream RNG Pool, 10-phase loop-guarded Turn Scheduler, Resource Conservation Ledger, 64-bit Dual-FNV state hash, Incremental Delta `ReplayV4` with branching & legacy upgrader, and IndexedDB v4 (24 stores).
- Built **Nexus**: 4 multi-board presets, 6 constrained portal types, shared Energy/AP/Reserve/3 skills, atomic tile conservation (`0` violations), 4-step tutorial, 4 Nexus Endgames, Generalized Nexus AI.
- Built **Dynamic Worlds**: 10 dynamic terrains (non-color-only badges/borders), 7 board morphs, 7 telegraphed event trigger classes, 4 world presets, Generalized World AI.
- Built **Tactics**: 24 equally unlocked skills across 6 archetypes, 4-card deck builder, 8-phase deterministic FSM, mandatory 1-turn advance telegraphing + counterplay, balanced opening energy (`P1: 4 EN / P2: 5 EN` → `44.4%` P1 win rate, 95% CI `29.5%–60.4%`), Generalized Tactics AI, and REST async rooms (`HTTP 409` turn concurrency).

### Expedition 4.0, Campaign 4.0, Puzzle Foundry & ARL 4.0 (`js/expedition_v4.js`, `js/campaign.js`, `js/puzzle_foundry.js`, `js/arl.js`)
- Built **Expedition 4.0**: 6 distinct roles & active skills (with `BOARD_TOO_SPARSE` anti-wipe guard, `roleDominanceRatio = 1.29` across 36 paired-seed runs), 7-tier separated effect pipeline, consumables, relic Lv.2 upgrades, 6 conditional evolutions, 4 bounded cross-archetype sets, chained multi-act events unlocking hidden route & secret Final Boss (`boss_chronos_architect`), mechanical Endless loops, and Causal Build Analyzer with Wilson 95% CI & survival-bias warning.
- Expanded **Campaign 4.0** to 6 Regions / 24 Stages preserving legacy `c1_1..c5_4` IDs.
- Built **Puzzle Foundry**: 9 procedural archetypes, exact solvers (`BFS/DFS/IDA*/DP` → `exact_proof`) vs stochastic solvers (`Expectimax/MC` → `statistical_estimate`), D4 8-symmetry canonical hash dedup (`HTTP 409`), and replay-frame puzzle extraction.
- Built **ARL 4.0**: Sandboxed visual DAG rule language (`24 KB` cap, 18 forbidden tokens, Kahn cycle rejection, `48-step / 25 ms` caps, step debugger, automated playability evaluator with human-fun disclaimer).

### AI Lab 4.0, Arena 4.0, Analytics 4.0, UI 4.0 & Backend v9–v11
- Built **AI Lab 4.0** (`js/ai_lab_v4.js`): Pause/Resume/Cancel N-Tuple Training Studio with instant RAM release, hash-verified zero-code Model Registry, Held-Out Evolution Lab (`GA / Random / Grid / Bayesian UCB`), Strategy Discovery, Generalized Multi-Mode AI Router, and reproducible Research Report exporter.
- Built **Arena 4.0 & Analytics 4.0** (`js/arena_v4.js`, `js/analytics_v4.js`): 8-format recoverable Tournament Engine + audit digest, Delayed Non-Spoiling Spectator, Sample-Gated Fairness Research (`minSample = 30`), Personal Research Workbench (`CSV / JSON` export), SQLite migrations `v9–v11`, and 19 `/api/v4/*` endpoints.
- Integrated via `js/horizons_ui.js` cleanly inside the canonical 6-tab IA with Adaptive Density (`Novice / Standard / Expert`), Play Hub hide-mode toggle, complete 6-language i18n (**868 × 6 = 5,208 strings, 0 missing**), verified across **58/58** engine tests, **21/21** v4 tests, **75/75** API tests, `120`-concurrency stress (`354–729 req/s`), Headless Chrome 3-viewport E2E (`0` errors, `0px` overflow), itch.io ZIP, and signed Android APK + Play AAB (Build 400).

## v3.0.0 — Mastery & Competition (Build 300) — 2026-12-29
**Full Strategic Mastery & Competitive Platform: Classic 3.0, Flagship Expedition 3.0, Multi-Ruleset Arena 3.0, AI Lab 3.0, Replay 3.0, Academy 3.0, Workshop 3.0 & Growth 3.0**

### Classic 3.0 Engine & Storage Infrastructure
- Upgraded `js/engine.js` (`ENGINE_VERSION = 3.0.0`, `RULES_VERSION = 3.0`) with decoupled `EventBus`, FIFO animation-decoupled `InputBuffer`, dynamic device render scaling, 11-metric live telemetry, **3 In-Game HUD Densities (`Minimal / Standard / Advanced`)**, strict **Ranked Tactical Hint Lock**, mathematical impossible-state validation, and legacy replay compatibility adapter.
- Upgraded `js/storage_idb.js` non-destructively to **IndexedDB v3** (`+4` stores: `expedition_runs`, `training_history`, `ai_tournaments`, `skill_snapshots`).

### Expedition 3.0 Flagship Roguelike (`js/expedition.js`)
- Procedural seeded 3-Act branching DAG map with all **8 node types** (`standard`, `elite`, `boss`, `shop`, `event`, `rest`, `treasure`, `risk_trade`).
- **44 balanced relics** across 5 rarities (`common`/`rare`/`epic`/`legendary`/`curse`) and 6 non-dominant archetypes (`chain`, `space`, `high_tile`, `resource`, `risk_reward`, `rule_bend`) with explicit stacking caps and conflict exclusions.
- **6 predictable telegraphed Bosses**, Ascension 0–5, Daily/Weekly seeded Expeditions, Relic & Boss Compendium, failure analysis, and paired-seed balance verification (`dominanceRatio = 1.71` across 176 Ascension 0 encounters, `2.64` across 94 Ascension 3 encounters, `0` infinite loops).

### Arena 3.0 Backend & Verification (`db.py` v7–v8, `server.py`)
- Additive SQLite migrations `v7` & `v8` adding `glicko_ruleset_ratings`, `settled_matches` (HTTP `409` duplicate-settlement guard), `expedition_runs`, `workshop_rules_v3`, `workshop_ratings_v3`, `workshop_subscriptions_v3`, `ai_tournament_records`, `player_growth_v3`, and `user_privacy.analytics_opt_out`.
- Added per-ruleset Glicko-2 (`classic_4x4`, `daily_seed`, `timed_60s`, `fixed_moves`, `puzzle_rush`, `expedition_daily`) with inactivity RD decay, extreme-value clamping, peak/opponent-avg/percentile analytics, zero-online random async matchmaking, and server impossible-state math validation.

### AI Lab 3.0, Replay Studio 3.0, Academy 3.0, Workshop 3.0 & Growth 3.0
- Added `js/ai_lab_v3.js`: unified 10-algorithm agent registry, Benchmark Studio 3.0 (CI95/P95/NPS/pause-resume/CSV), multi-algorithm disagreement Explainability, and isolated AI Tournament League (Round-Robin & Knockout).
- Upgraded `js/replay_studio.js` to Replay Studio 3.0: 6-tier move quality (`Best/Good/Suboptimal/Blunder/HighRisk/Uncertain`), dual Eval & Risk SVG curves, What-If branch simulation, Key Clip share, and Auto Post-Game Reports with 1-click Mistake Training.
- Added `js/academy_v3.js`: 8-Dimension Explainable Skill Model (explicit formulas & `insufficient_data` guard for `<3` games), mistake-extracted training plans, and 5-format Puzzle Rush 3.0 with deterministic vs stochastic tags.
- Added `js/workshop_v3.js` & `js/growth_v3.js`: declarative visual rule creator (zero executable JS), AI Auto-Playtest, ratings/subscriptions/Remix, strictly separated XP/Level vs Glicko-2 vs 8-Dim Skills vs Mode Mastery, Weekly/Monthly reports, and analytics opt-out.
- Integrated via `js/mastery_ui.js` with complete 6-language i18n (**843 × 6 = 5,058 strings, 0 missing**), verified across **58/58** engine tests, **72/72** server API tests, security/120-concurrency stress, Headless Chrome 3-viewport E2E (`0px` overflow), itch.io ZIP, and signed Android Direct APK + Google Play AAB (Build 300).

## v2.0.0 — Arena Evolution (Build 200) — 2026-12-29
**Full Platform Evolution: 6-Module IA, Engine 2.0, WASM+SIMD AI, 120k N-Tuple 4096/8192, Campaign, Puzzle Rush, Async Ghost Duels & Data Center 2.0**

### Architecture, Versioning & Engine 2.0
- Added Single Source of Truth `version.json` (`2.0.0 / Build 200`) + `scripts/sync_version.mjs` (`--check` integrated into GitHub Actions CI & unit tests) synchronizing Web, PWA, Server, Android Gradle, and Chrome Extension manifests automatically.
- Built modular Unified Composable Rule Engine (`js/engine.js`): `RuleSet Schema v2.0`, 9-stage `RULE_EXECUTION_PIPELINE`, compatibility conflict matrix, cross-platform FNV-1a `computeBoardHash`, `exportRngSnapshot` / `restoreRngSnapshot`, versioned `RunDescriptor v1`, and 7 distinct strategic topologies (`Threes!`, `Hex 6-Dir`, `Toroidal`, `Portal`, `Cross Mask`, `Finite Deck`, `Multi-Stage`, `Pure Logic`).
- Built Full-Featured Replay Studio 2.0 (`js/replay_studio.js`): `0.25×`–`8×` speeds, scrub bar, key moment markers, SVG score curve, direction stats, AI per-frame recommendation comparison, branch practice ("Practice From Here"), URL share codec, JSON export/import, and server verification badge.
- Upgraded `js/storage_idb.js` to IndexedDB v2 + added `js/offline_sync.js`: persistent `offline_queue` with `Idempotency-Key` auto-flush on reconnect and side-by-side Local vs Cloud conflict diff comparator.

### 6-Module Product IA & Gameplay Depth
- Reorganized top-level navigation into the 6 canonical Evolution modules: **Home / Play / Arena / Academy / Lab / Workshop** + Unified **Account Center** (`js/evolution.js`, `js/modes_registry.js`).
- **Play Hub**: Categorized 33+ modes across 7 categories (`Classic`, `Speed`, `Strategy`, `Adventure`, `Puzzle`, `Custom`, `Multiplayer`) with favorites, recent modes, search, side-by-side comparator, and privacy-preserving local mode recommender.
- **Campaign Mode** (`js/campaign.js`): 5 Chapters × 4 Stages = 20 data-driven levels with progressive unlocks, 1–3 star ratings, bonus challenges, and chapter bosses.
- **Puzzle Rush**: 3-minute Timed & 3-Life Survival continuous escalating endgame streak with dedicated SQLite leaderboard (`/api/puzzlerush/*`).
- **Roguelike 2.0**: Branching multi-stage Boss Map, risk/reward events, 24 relic synergies/conflict guards, 3 ascension difficulties, daily seeded adventure, and balance simulator.
- **Advanced Unranked Sandbox**: Click-to-edit tiles/obstacles/blackholes/wildcards, spawn probability slider, live AI Coach hints, strictly rejected from competitive leaderboards (HTTP 400).
- **3D Cube Orbit**: Upgraded `cube3d` to GPU-composited interactive 360° free-drag CSS 3D perspective cube with Z-layer spread slider & multi-angle camera presets.

### Arena 2.0, Social, Account & Admin Ops
- Upgraded SQLite schema with non-destructive migrations `v1–v6` (`db.py`) and `/api/v1/` compatibility routing (`server.py`):
  - **8-Tier Glicko-2 Ladder** (`Bronze`→`Silver`→`Gold`→`Platinum`→`Diamond`→`Master`→`Grandmaster`→`Legend`), rating history (`/api/glicko/history`), and seasonal soft reset (`/api/admin/season/soft_reset`).
  - **Async Same-Seed Ghost Challenges** (`/api/challenges/*`): shareable challenge codes, TTL expiry, non-spoiling milestone ghost timelines, automatic Glicko-2 settlement, notifications, and rematch.
  - **Configurable Cups** (`/api/cups/*`): data-driven Daily Cup, Weekly Championship, Monthly Tournament & Community Cups with auto-champion settlement.
  - **Competitive Integrity & Appeals**: server-authoritative deterministic replay verifier (`POST /api/replay/verify`, JS↔Python PRNG parity), short-lived Match Tokens (`/api/match/token`), non-auto-ban anomaly audit queue, and player appeals (`/api/appeals/submit`, `/api/admin/appeals/resolve`) with transparent anti-cheat scope disclosure.
  - **Account & Social**: Notifications Center, Privacy Visibility (`public/friends/private`), Active Device Sessions list/revoke, Guest Data Migration, Club Governance RBAC, and Unified Community Content Hub (128KB guard).
  - **Admin Ops 2.0 (`admin.html`)**: Real D1/D7/D30 retention & first/second-game funnel (strictly excluding bots & dev events), Live Feature Flags (`/api/feature-flags`), and Appeals review queue.

### AI Lab 2.0, WASM+SIMD & 120k N-Tuple Models
- Built zero-dependency spec-compliant WebAssembly + SIMD compiler (`scripts/build_wasm_engine.mjs`) producing `wasm/arena_engine.wasm` (2.67 KB, **32.63M nodes/sec** Expectimax with 1 MB TT) and `wasm/arena_simd.wasm` (143 B, real `v128` `f32x4` vector ops), bridged by `js/wasm_ai.js` with CSP `'wasm-unsafe-eval'` & `application/wasm` MIME.
- Built 12-core `SharedArrayBuffer` Temporal Coherence trainer (`scripts/train_ntuple_100k.mjs`) training 240,000 total episodes:
  - Compact browser checkpoint `js/ntuple_pretrained.js` (359.8 KB, `Standard-6x4-TC-120k`): 30-seed held-out 2-ply avg **57,332** (**100% 2048 / 70% 4096**; lossless 1.5 MB reaches **96,717 / 97% 4096 / 40% 8192**).
  - Lossless high-tier checkpoint `models/ntuple_pro5_120k.ntbin.gz` (3.32 MB gzip, checksum `#74c376e2`): 30-seed held-out 2-ply avg **82,915** (max **147,420**, **100% 2048 / 87% 4096 / 23% 8192**).
- Added **AI Coach 2.0** (`js/coach.js`): 4 device-aware Performance Profiles (`Eco / Balanced / Performance / Research`), live 4-direction structural analysis, short-term vs long-term divergence notes, epistemic disclaimer, and post-game blunder report.
- Fixed `eg_a2` deadlock bug; verified all 20 endgames (16 stochastic + 4 BFS deterministic shortest solutions), expanded to 12 interactive lessons, 12 drills, and fact-checked Wiki.
- Added **Player Data Center 2.0** (`js/analytics_charts.js`): pure accessible SVG trend/histogram charts, tile attainment bars, formula-based explainable strategy metrics, strict category isolation, and CSV export.
- Completed **6-language localization (825 keys × 6 languages = 4,950 strings, 0 missing)** and expanded automated tests to **52 engine tests + 67 server API tests + 120-concurrency stress test + headless Chrome E2E**.

## v1.1.0 Stable (Build 180) — 2026-12-29
- Official custom domain `https://2048arena.app/`, permanent package `com.newvirtunom.arena2048`, Android 16 (API 36), universal deterministic `SEQ-` spawn seeds, cloud saves optimistic locking (`409 Conflict`), Telegram unified issue inbox, and multi-provider auth (Email/OTP + Google).

## v1.0.17 (Build 171) — 2026-12-27
- Player Innovation Suite (Workshop Rule Mutators, Beam-Expectimax, Custom AI DNA, Seed Studio) and Save Center Pro.
