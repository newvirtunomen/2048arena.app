# 2048 Arena `v3.0.0 — Mastery & Competition` · Technical Architecture

## 1. Architectural Principles (Lightweight & Zero-Framework Bloat)
- **Zero heavy frontend frameworks or external databases**: Vanilla modular JavaScript (UMD browser + Node.js testable), WebAssembly (`arena_engine.wasm` + `arena_simd.wasm`), Web Workers (`js/ai_worker.js`), Python 3 `ThreadingHTTPServer`, and SQLite WAL.
- **Strict Separation of Logic and UI**: Every v3.0.0 domain engine runs headlessly in Node.js for deterministic property, balance, and regression testing.

## 2. Frontend Modular Architecture (`js/`)
| Layer | Modules | Responsibilities |
|---|---|---|
| **Core Engine & Infra** | `core.js`, `engine.js`, `storage_idb.js`, `offline_sync.js`, `sound.js`, `i18n.js`, `art.js`, `avatar.js` | Deterministic Mulberry32/SEQ rules, 9-stage pipeline, `EventBus`, `InputBuffer`, 11-metric HUD telemetry + Ranked Assist Lock, Impossible-State validator, IndexedDB v3 (14 stores), Offline Mutation Queue |
| **Expedition & Gameplay** | `expedition.js`, `campaign.js`, `modes_ext.js`, `modes_registry.js`, `quests.js` | 3-Act branching DAG Expedition (8 nodes, 44 relics, 6 archetypes, 6 telegraphed bosses, balance sim), 20-stage Campaign, 33-mode Play Hub, Roguelike/Item utilities |
| **AI & Analysis** | `ai.js`, `wasm_ai.js`, `ntuple.js`, `ntuple_pretrained.js`, `ai_worker.js`, `coach.js`, `ai_lab_v3.js`, `replay_studio.js` | 10-algorithm unified AI registry, WASM 32.63M NPS + SIMD `v128`, 120k TC N-Tuple models, Benchmark Studio 3.0, Multi-Algo Explainability 3.0, AI Tournament 3.0, Replay Studio 3.0 (6-tier quality + What-If) |
| **Learning, Workshop & Growth** | `training.js`, `academy_v3.js`, `workshop_v3.js`, `growth_v3.js` | 8-dim explainable skill model, mistake-extracted training plans, 5-mode Puzzle Rush 3.0, declarative rule validator & AI auto-playtest, strictly separated XP/Glicko/Skills/Mastery |
| **UI Orchestration** | `ecosystem.js`, `evolution.js`, `mastery_ui.js`, `analytics_charts.js` | 6-Module IA (`Home / Play / Arena / Academy / Lab / Workshop`), Account Center, In-Game 3-Tier HUD Density, accessible SVG charts |

## 3. Backend & Persistence Architecture
- **`server.py`**: Multithreaded HTTP/1.1 API & static server with Gzip, strict CSP (`'wasm-unsafe-eval'`), CSRF Origin/Referer guard, per-route rate limiting, sensitive file 403 allowlist, and dynamic `version.json` loading.
- **`db.py`**: Thread-safe SQLite WAL persistence (`schema_migrations` `v1`–`v8`), multi-ruleset Glicko-2 with inactivity RD decay & idempotent `settled_matches` (`409` duplicate guard), impossible-state validation, declarative-only Workshop v3 rule storage, and real D1/D7/D30 retention analytics excluding bots/dev traffic.
- **`bots.py`**: Transparent 24/7 `AI BOT` exhibition arena (strictly isolated from human leaderboards and telemetry).
