# 2048 Arena `v4.0.0 — Strategic Horizons` · Technical Architecture

## 1. Architectural Principles (Lightweight & Zero-Framework Bloat)
- **Zero heavy frontend frameworks or external databases**: Vanilla modular UMD JavaScript (browser + Node.js headlessly testable), WebAssembly (`arena_engine.wasm` + `arena_simd.wasm`), Web Workers (`js/ai_worker.js`), Python 3 stdlib `RobustThreadingHTTPServer`, and SQLite WAL (`schema_migrations v1–v11`).
- **Strict Separation of Engine, AI, Persistence, and UI**: Every v1–v4 domain engine runs headlessly in Node.js for deterministic property, balance, ReplayV4, and regression verification without DOM dependencies.
- **Classic 4×4 Fast-Path Preservation**: New multi-board, terrain, and adversarial systems live cleanly in additive `Engine 4.0` modules (`js/engine_v4.js` + feature modules) without slowing down Classic `Core.moveMatrixPure` / `Engine.applyMove`.

## 2. Frontend Modular Architecture (`js/`)
| Layer | Modules | Responsibilities |
|---|---|---|
| **Core Engine & Infra** | `core.js`, `engine.js`, `engine_v4.js`, `storage_idb.js`, `offline_sync.js`, `sound.js`, `i18n.js`, `art.js`, `avatar.js` | Deterministic Mulberry32/SEQ rules, Scoped RNG Pool (7 streams), 10-Phase loop-guarded Turn Scheduler, Resource Conservation Ledger, Incremental Delta `ReplayV4` (64-bit Dual-FNV hash + branching), IndexedDB v4 (24 stores), Offline Queue |
| **Strategic Horizons Flagships** | `nexus.js`, `dynamic_worlds.js`, `tactics.js`, `expedition_v4.js`, `puzzle_foundry.js`, `arl.js` | Nexus multi-board linked strategy (6 portals, shared energy/AP/reserve), Dynamic Worlds (10 terrains, 7 morphs, 7 triggers), Tactics (24 equal-access skills, mandatory telegraphs/counters, 8-phase FSM), Expedition 4.0 (6 roles, evolutions, chains, endless, causal analyzer), Puzzle Foundry (9 archetypes, exact/stochastic solvers, D4 dedup), Sandboxed ARL 4.0 |
| **Classic, Campaign & Modes** | `expedition.js`, `campaign.js`, `modes_ext.js`, `modes_registry.js`, `quests.js` | 3-Act Expedition 3.0 (44 relics, 6 bosses), 6-Region 24-Stage Campaign 4.0, 38-mode Play Hub with favorites & hide-mode toggles |
| **AI & Research** | `ai.js`, `wasm_ai.js`, `ntuple.js`, `ntuple_pretrained.js`, `ai_worker.js`, `coach.js`, `ai_lab_v3.js`, `ai_lab_v4.js`, `replay_studio.js` | 10-algorithm registry, WASM 32.63M NPS + SIMD `v128`, 120k TC N-Tuple models, Training Studio (pause/resume/cancel RAM release), Safe Model Registry, Evolution Lab (held-out validation), Strategy Discovery, Generalized Multi-Mode AI Router |
| **Arena, Learning & Analytics** | `training.js`, `academy_v3.js`, `workshop_v3.js`, `growth_v3.js`, `arena_v4.js`, `analytics_v4.js`, `analytics_charts.js` | 8-format recoverable Tournament Engine, Delayed Non-Spoiling Spectator, Sample-Gated Fairness Research (`n >= 30`), Analytics 4.0 Workbench (CSV/JSON), 8-Dim Skill Model, 5-mode Puzzle Rush |
| **UI Orchestration** | `ecosystem.js`, `evolution.js`, `mastery_ui.js`, `horizons_ui.js` | Canonical 6-Module IA (`Home / Play / Arena / Academy / Lab / Workshop`), Account Center, Adaptive Density (`Novice / Standard / Expert`), non-color-only terrain indicators, 6-language live i18n (`868 × 6 = 5,208` strings) |

## 3. Backend & Persistence Architecture
- **`server.py`**: Multithreaded HTTP/1.1 REST & static server with Gzip, strict CSP (`'wasm-unsafe-eval'`), CSRF Origin/Referer guard, per-route rate limiting, sensitive file + directory-listing `403` guards, optimistic turn-sequence concurrency (`409` on `/api/v4/tactics/move`), and dynamic `version.json` loading.
- **`db.py`**: Thread-safe SQLite WAL persistence (`schema_migrations v1–v11`), multi-ruleset Glicko-2 (9 rulesets including `tactics_duel`, `nexus_ranked`, `dynamic_worlds`), D4-deduplicated Puzzle Foundry, sandboxed ARL & Safe Model storage, recoverable Tournaments, Delayed Spectator feeds, Fairness Telemetry, and GDPR cascade deletion.
- **`bots.py`**: Transparent 24/7 `AI BOT` exhibition arena (strictly isolated from human leaderboards, Glicko-2 ratings, and retention telemetry).
