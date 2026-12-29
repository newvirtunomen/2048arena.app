# 2048 Arena v2.0.0 — Technical Architecture

## 1. Design Philosophy
2048 Arena v2.0.0 (`Arena Evolution`) preserves a **zero-heavy-framework, lightweight modular architecture** across Web, PWA, Android (Capacitor API 36), Chrome Extension (MV3), and Embeddable Widget, backed by a single-process Python 3.12 stdlib `ThreadingHTTPServer` + SQLite WAL database.

## 2. Single Source of Truth Versioning
- Manifest: [version.json](../version.json) (`version: "2.0.0"`, `build: 200`, `assetRev: 200`, `ruleSchemaVersion: "2.0"`).
- Synchronizer: [scripts/sync_version.mjs](../scripts/sync_version.mjs) updates `package.json`, `android/app/build.gradle`, `chrome-extension/manifest.json`, `sw.js`, `index.html`, `embed.html`, and `js/ai_worker.js`; `server.py` reads `version.json` at runtime; CI enforces `--check`.

## 3. Frontend Modular Layering (`js/` + `wasm/` + `models/`)

```mermaid
flowchart TD
  UI["index.html + css/app.css (6-Module Shell)"]
  EVO["js/evolution.js (Home/Play/Arena/Academy/Lab/Workshop + Account Center)"]
  ECO["js/ecosystem.js (AI Lab Panels, Social, Clubs, Themes, Seeds)"]
  REG["js/modes_registry.js (33 Modes · 7 Categories)"]
  ENG["js/engine.js + js/core.js (RuleSet v2, RunDescriptor, 7 Topologies)"]
  REP["js/replay_studio.js (0.25x-8x, Curve, AI Diff, Share)"]
  CAMP["js/campaign.js + js/training.js + js/modes_ext.js"]
  AI["js/ai.js + js/wasm_ai.js + js/ntuple.js + js/coach.js + js/ai_worker.js"]
  WASM["wasm/arena_engine.wasm + wasm/arena_simd.wasm"]
  STOR["js/storage_idb.js (IndexedDB v2) + js/offline_sync.js"]
  CHART["js/analytics_charts.js (Pure SVG + Formula Metrics)"]
  I18N["js/i18n.js (825 Keys x 6 Languages)"]

  UI --> EVO & ECO & I18N
  EVO --> REG & CAMP & REP & CHART & STOR & AI
  AI --> WASM & ENG
  REP --> ENG & AI
  STOR --> ENG
```

### Module Inventory
| Layer | Modules | Responsibility |
|---|---|---|
| **Core Deterministic Engine** | `js/core.js`, `js/engine.js` | Mulberry32 PRNG, 256-step `SEQ-`/`SEQR-`, RuleSet Schema v2.0, 9-stage pipeline, compatibility matrix, 7 strategic topologies, `RunDescriptor v1`, FNV-1a board hash, RNG snapshot/restore |
| **AI & RL Stack** | `js/wasm_ai.js`, `wasm/arena_engine.wasm`, `wasm/arena_simd.wasm`, `js/ai.js`, `js/ntuple.js`, `js/ntuple_pretrained.js`, `models/ntuple_pro5_120k.ntbin.gz`, `js/coach.js`, `js/ai_worker.js` | 64-bit WASM Expectimax (32.6M NPS), 128-bit `v128` SIMD dot-product, 4 performance profiles (`Eco/Balanced/Performance/Research`), live & post-game AI Coach, 120k-episode N-Tuple RL (100% 2048 / up to 97% 4096 / 40% 8192 lossless), fair budgeted Web Worker benchmarks & AI DNA 2.0 |
| **Learning & Modes** | `js/modes_registry.js`, `js/campaign.js`, `js/training.js`, `js/modes_ext.js`, `js/quests.js` | 33-mode 7-category Play Hub, 5-Chapter 20-Stage Campaign, 20 verified endgames (16 stochastic + 4 BFS optimal), 12 lessons, 12 drills, Roguelike 2.0, Tactical Items, WCAG 2.1 + Deuteranopia theme verifier |
| **Replay, Storage & Analytics** | `js/replay_studio.js`, `js/storage_idb.js`, `js/offline_sync.js`, `js/analytics_charts.js` | 6-speed event replay, IndexedDB v2 (`10` object stores), offline mutation queue with `Idempotency-Key`, side-by-side cloud conflict diff, pure SVG charts & formula-based ability metrics |
| **Presentation & i18n** | `css/app.css`, `js/art.js`, `js/avatar.js`, `js/sound.js`, `js/i18n.js`, `js/ecosystem.js`, `js/evolution.js` | Design tokens, geometric procedural 16384+ art, 3D CSS Orbit Cube, 6-module IA, 825×6 localization |

## 4. Backend & Database Architecture (`server.py` + `db.py`)
- **SQLite WAL** (`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON`) with explicit `schema_migrations` (`v1`–`v6`):
  - `v1`: Core auth identities, sessions, telemetry, errors, cloud saves, workshop, moderation, issue inbox.
  - `v2`: Seasons, tournaments, clubs, follows, ratings, bookmarks, AI experiments.
  - `v3`: `glicko_ratings`, `verified_replays`, `anomaly_audits`, `series_matches`, `idempotency_keys`.
  - `v4`: `community_items`, `seed_leaderboard`, `club_applications`, `club_announcements`, JSON→SQLite mirror tables.
  - `v5`: `glicko_history`, `async_challenges`, `cup_configs`, `match_tokens`, `appeals`, `puzzle_rush_scores`.
  - `v6`: `notifications`, `user_privacy`, `feature_flags`, `auth_sessions.device_label`, `telemetry_events.is_bot`.
- **Cross-Language Determinism**: `db.py` implements an exact Python Mulberry32 PRNG + 2048 step engine matching `js/engine.js` bit-for-bit (pick empty cell first, draw 2/4 value second) for server-authoritative `POST /api/replay/verify`.

## 5. Cross-Platform Packaging
- **Web / PWA**: Served by `server.py` behind Cloudflare Tunnel (`2048arena.app`), offline precache managed by `sw.js` (`game2048-static-v2.0.0-b200`).
- **Android (Capacitor API 36)**: `scripts/build_android_assets.mjs` bundles all static web/JS/CSS/WASM/model assets into `dist/`, with strict channel separation (`direct` APK vs `playStore` AAB stripping external tipping & APK self-updater).
- **Chrome Extension (MV3)** & **Embed (`/embed`)**: Share `core.js`, `wasm_ai.js`, and `ai.js` with strict CSP framing rules.
