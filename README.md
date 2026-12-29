# 2048 Arena `v3.0.0 — Mastery & Competition` (Build 300)

> **Free · Ad-Free · Guest-First · Cross-Platform Strategy, Competitive, Roguelike & AI Research Platform**
> Live Web & PWA: https://2048arena.app · Developer: https://newvirtunom.com

## Highlights of `v3.0.0 — Mastery & Competition`
- **Classic 3.0 Core Engine (`js/engine.js`)**: Decoupled `EventBus` & FIFO `InputBuffer`, dynamic device render scaling, 11-metric live telemetry, **3 In-Game HUD Densities (`Minimal / Standard / Advanced`)**, and **strict Ranked Tactical Hint Lock**.
- **Expedition 3.0 Flagship Roguelike (`js/expedition.js`)**: Procedural 3-Act branching DAG map (**8 node types**), **44 balanced relics** across **5 rarities & 6 build archetypes** (with explicit conflict/stacking caps), **6 predictable telegraphed Bosses**, Ascension `0–5`, Daily & Weekly Expeditions, Compendium, failure analysis, and paired-seed balance verification (`dominanceRatio = 1.71` across 176 encounters, zero infinite loops).
- **Arena 3.0 Professional Competition**: Multi-ruleset Glicko-2 (`classic_4x4`, `daily_seed`, `timed_60s`, `fixed_moves`, `puzzle_rush`, `expedition_daily`) with inactivity RD decay, peak/percentile tracking, `409` duplicate-settlement idempotency, zero-online-player instant async matchmaking, non-spoiling ghost duels, impossible-state math validation, honest anti-cheat disclosure, and Appeals.
- **AI Lab 3.0 (`js/ai_lab_v3.js`)**: Unified **10-algorithm agent registry**, **Benchmark Studio 3.0** (paired seeds, 95% CI, P95 latency, NPS, pause/resume, CSV export), **Multi-Algorithm Explainability 3.0** (disagreement detection + explicit epistemic tags), **AI Tournament 3.0** (Round-Robin/Knockout, strictly isolated from human leaderboards), **WebAssembly + SIMD `v128` (32.63M NPS)**, and **120k-episode N-Tuple RL (`87% 4096 / 23% 8192`)**.
- **Replay Studio 3.0 (`js/replay_studio.js`)**: 6-tier move quality classification (`Best / Good / Suboptimal / Blunder / HighRisk / Uncertain`), Eval & Risk SVG curves, What-If branch simulation, Key Clip share, and structured Auto Post-Game Reports with 1-click **"Train This Blunder"**.
- **Academy 3.0 (`js/academy_v3.js`)**: **8-Dimension Explainable Skill Model** (explicit mathematical formulas, sample size, `insufficient_data` guard for `<3` games), mistake-extracted personalized training plans, **Puzzle Rush 3.0** (5 formats + deterministic/stochastic tags), 10-track curriculum, 20 verified endgames & 20-stage Campaign.
- **Workshop 3.0 (`js/workshop_v3.js`) & Growth 3.0 (`js/growth_v3.js`)**: Declarative visual rule creator (zero arbitrary JS), **AI Auto-Playtest**, versioned publishing/ratings/subscriptions/Remix, and strictly separated Player XP/Level ≠ Glicko-2 Rating ≠ 8-Dim Skills ≠ Mode Mastery (zero pay-to-win, zero check-in streaks).
- **6 Languages & Cross-Platform**: Complete `zh`, `zh-TW`, `en`, `ja`, `ko`, `es` parity (**843 × 6 = 5,058 strings, 0 missing**); Web, PWA (`IndexedDB v3`), Android Direct APK, Google Play AAB (API 36), Chrome MV3 Extension, Embed Widget & itch.io offline bundle.

## Quick Start & Verification
```bash
# Run local server (http://127.0.0.1:8248)
python server.py 8248 127.0.0.1

# Verify single-source version parity + full automated test suites
node scripts/sync_version.mjs --check
node tests/test_engine.mjs            # 58 / 58 PASS
python tests/test_server_api.py       # 72 / 72 PASS
```

## Documentation Suite
- [Technical Architecture](docs/ARCHITECTURE.md) · [Game Design v3](docs/GAME_DESIGN_V3.md) · [Competitive Rules v3](docs/COMPETITIVE_RULES_V3.md)
- [AI Benchmark Report v3](docs/AI_BENCHMARK_REPORT_V3.md) · [Expedition Balance Report v3](docs/EXPEDITION_BALANCE_REPORT_V3.md)
- [REST API v3](docs/API_V3.md) · [Database Migrations v1–v8](docs/DB_MIGRATIONS_V3.md) · [Cross-Platform Report v3](docs/CROSS_PLATFORM_REPORT_V3.md)
- [Operations & Rollback](docs/OPERATIONS_AND_ROLLBACK.md) · [Security & Privacy](docs/SECURITY_AND_PRIVACY.md) · [Changelog](CHANGELOG.md)
