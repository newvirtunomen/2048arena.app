# Changelog — 2048 Arena

All notable changes follow the single-source version manifest (`version.json`):
`v<Major>.<Minor>.<Patch> (Build <MonotonicVersionCode>)`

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
