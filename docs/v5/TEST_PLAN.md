# 2048 Arena v5.0.0 — Verification & Test Plan

## 1. Automated Test Suites
| Suite | Command | Coverage |
| :--- | :--- | :--- |
| **Version & Asset Sync** | `node scripts/sync_version.mjs --check` | `version.json`, `package.json`, `build.gradle`, `chrome-extension/`, `sw.js`, all HTML portals, `engine.js`, `engine_v4.js`, `engine_v5.js`, `server.py`, `README.md` |
| **Core & v1–v3 Engine Regression** | `node tests/test_engine.mjs` | 58+ legacy & core engine, AI, i18n, PWA, mastery & storage checks |
| **v4 Strategic Horizons Suite** | `node tests/test_v4_phases.mjs` | 21 suites: Scoped RNG, 10-phase TurnScheduler, Nexus, Tactics, Dynamic Worlds, Expedition 4.0, Campaign, Puzzle Foundry, ARL, Training, Evolution, Tournaments, Fairness |
| **v5 Ascension Engine, AI & Fuzz Suite** | `node tests/test_v5_ascension.mjs` | Unified Engine 5.0 unit/property tests, 500-game randomized stress/fuzz test, deterministic replay/hash parity, competitive assist hard-lock, 11 real AI agents incl. Minimax Alpha-Beta, Expedition 5.0 full role/evolution/set/boss/loop tests, ARL 5.0 `debugARLTurn` + `place_terrain`, Puzzle Foundry procedural diversity, i18n ZH/EN & WCAG static checks |
| **Cross-Language JS ↔ Python SDK Parity** | `python tests/test_sdk_parity.py` | Bit-for-bit identical board, score, maxTile, gameOver & stateHash across 100 seeded games between `sdk/js` (`EngineV5`) and `sdk/python` (`Arena2048Env` Gymnasium interface) |
| **Backend API, Security & DB Migration** | `python tests/test_server_api.py` + `python tests/test_security_v5.py` | 76+ functional API tests + all P0/P1 security regression tests (static allowlist `/%2eenv`/`/.ENV`/`/./backups/` -> 403/404, CSRF `Origin:null` -> 403, 6 IDOR rejections -> 403, Tactics server-authoritative anti-cheat, Replay verifier `customStart`/`initialBoard` rejection, lockout on recovery_code, complete GDPR deletion, rename table propagation, analytics opt-out, honest `insufficient_data` ops endpoint, transactional `migrate_v5.py` forward + rollback!) |
| **Tactics & Competitive Balance Experiment** | `node scripts/balance_sim_v5.mjs` | Real large-sample AI-vs-AI & Tactics balance trials (n >= 100 per matchup) with Wilson 95% CI, first-player advantage, skill pick/win rates, average turns |
| **Browser E2E, Visual & Performance** | `node tests/e2e_v5_browser.mjs` | Real Headless Chrome (Desktop `1280×720` + Mobile `390×844`) across Home, Play, Arena, Create, AI Lab, Academy — functional clicks, 0 console/page errors, screenshots visually inspected, plus real measured LCP, interaction latency (INP proxy), CLS, frame pacing & sustained-play JS heap delta |

## 2. Performance Targets & Honest Measurement Protocol
- **Device / Browser / Network**: Recorded verbatim from actual Chrome CDP run (Windows host, Headless Chrome, local `server.py` loopback).
- **Targets**: LCP <= 2.5s, Interaction latency <= 200ms, CLS <= 0.1, zero unbounded JS heap leak across 200 consecutive moves, Worker offloads heavy AI search without freezing main thread.
- **No Fabrication Rule**: Every number in the final report comes strictly from executed scripts; any target not met is documented transparently with root cause.
