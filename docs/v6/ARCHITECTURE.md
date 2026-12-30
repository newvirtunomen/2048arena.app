# 2048 Arena v6.0.0 — System Architecture

## 1. Modular Monolith & Multi-Portal Topology
- **10 Dedicated Zero-Scroll Web Portals** unified by `js/portal_nav.js` (cross-subdomain cookies `.2048arena.app`, shared SVG icon registry, `Ctrl+K` Command Palette, 6-language shell, OLED/System/Board themes, Offline bar, `aria-live` announcer):
  - `2048arena.app` (`index.html`) — Minimal Guest-First Lobby & Classic 2048
  - `play.2048arena.app` (`play.html`) — Nexus, Tactics, Dynamic Worlds & 40-Mode Catalog
  - `expedition.2048arena.app` (`expedition.html`) — Spire of Numerals Roguelike (6 Roles, 44 Relics, 7 Bosses)
  - `puzzles.2048arena.app` (`puzzles.html`) — Puzzle Foundry & 20 Verified Endgames
  - `arena.2048arena.app` (`arena.html`) — 8-Format Tournaments, Leaderboards & Fairness Research
  - `academy.2048arena.app` (`academy.html`) — 6-Region Campaign & Interactive Lessons
  - `workshop.2048arena.app` (`workshop.html`) — Visual Level Studio, Sandboxed ARL 5.0 & Community Remix
  - `lab.2048arena.app` (`lab.html`) — 11-Algo Benchmark Studio, N-Tuple RL Training, Interactive Playground & Persistent Model Registry
  - `profile.2048arena.app` (`profile.html`) — Data Center, Growth Milestones & Replay Studio
  - `developer.2048arena.app` (`developer.html`) — JS/Python SDKs, Live REST API Explorer & Zero-Code Specs
- **Core Deterministic Engine (`js/engine_v5.js` + `sdk/python/arena2048_env`)**:
  - Bit-exact Mulberry32 PRNG + Dual-FNV1a 64-bit `stateHash` across JS & Python (verified 100 games / 8 rulesets).
  - Engine 6.0 adds `conveyor`, `fog`, `bomb` strategic mutators and `branchSessionAtMove()`.
- **Backend Modular Services (`backend/` + `server.py` + `db.py`)**:
  - `backend/security.py`: `AuthLockoutStore` (SQLite WAL), `ReplayConsumptionStore` (atomic single-use), `evaluate_pbkdf2_upgrade()` (120k → 600k).
  - `backend/replay_verifier.py`: Bridges `arena2048_env` for server-side Engine 5.0/6.0 replay verification.
  - `server.py`: Strict static allowlist, global POST rate limiting, single-use `matchToken` enforcement on Glicko-2 match endpoints, CSRF/CORS/CSP headers.
