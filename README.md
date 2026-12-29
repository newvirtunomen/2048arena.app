# 2048 Arena `v4.0.0 — Strategic Horizons` (Build 400)

> **Free · Ad-Free · Guest-First · Cross-Platform Strategy, Multi-Board, Adversarial Tactics, Roguelike & AI Research Platform**  
> Live Web & PWA: https://2048arena.app · Developer: https://newvirtunom.com

## Highlights of `v4.0.0 — Strategic Horizons`
- **Engine 4.0 & Delta Replay v4 (`js/engine_v4.js`, `js/storage_idb.js`)**: Scoped 7-stream deterministic RNG Pool, canonical 10-phase loop-guarded Turn Scheduler, strict Resource Conservation Ledger, 64-bit Dual-FNV state hashes, Incremental Delta `ReplayV4` with branching & legacy upgrade, and IndexedDB v4 (24 stores) — preserving Classic 4×4 fast-path performance (`10k applyMove = 207.6 ms`, zero memory leak).
- **Nexus Multi-Board Linked Strategy (`js/nexus.js`)**: 4 linked multi-board presets (`dual_conduit`, `tri_relay`, `core_periphery`, `mixed_alchemy`), all **6 constrained portal types**, shared Energy/AP/Reserve Bank & 3 skills, atomic tile conservation (`0` violations across 40 sim runs), 4-step tutorial, 4 Nexus Endgames, and Generalized Nexus AI.
- **Dynamic Worlds (`js/dynamic_worlds.js`)**: All **10 dynamic terrain types** (`normal`, `ice`, `locked`, `portal`, `one_way`, `energy`, `gravity`, `temporary`, `converter`, `storage`) with non-color-only visual badges/borders, **7 board morphs**, **7 telegraphed event trigger classes**, 4 world presets, and Generalized World AI.
- **Tactics Turn-Based Adversarial Duel (`js/tactics.js`)**: **24 equally unlocked skills** across 6 archetypes (zero pay-to-win), 4-skill deck builder, deterministic 8-phase FSM, mandatory 1-turn advance telegraphing + counterplay windows (`Mirror Reversal`, `Absorb`, `Cleanse`), balanced opening energy (`P1: 4 EN / P2: 5 EN` → `44.4%` P1 win rate, 95% CI `29.5%–60.4%` over 40 paired-seed duels), Generalized Tactics AI, and REST async rooms with HTTP `409` concurrency protection.
- **Expedition 4.0 & Campaign 4.0 (`js/expedition_v4.js`, `js/campaign.js`)**: **6 distinct starting roles** with active skills, separated 7-tier effect pipeline, consumables, relic Lv.2 upgrades & 6 conditional evolutions, 4 bounded cross-archetype sets, chained multi-act event arcs unlocking hidden routes & optional secret Final Boss (`boss_chronos_architect`), mechanical Endless loops, Causal Build Analyzer with survival-bias disclaimer (`roleDominanceRatio = 1.29` across 36 paired-seed runs), and **6-Region 24-Stage Campaign 4.0**.
- **Puzzle Foundry 4.0 & Arena Rule Language (`js/puzzle_foundry.js`, `js/arl.js`)**: 9 procedural puzzle archetypes, exact solvers (`BFS/DFS/IDA*/DP` → `exact_proof`) strictly separated from stochastic solvers (`Expectimax/Monte Carlo` → `statistical_estimate`), D4 8-symmetry canonical hash deduplication (`HTTP 409`), and sandboxed visual DAG **ARL 4.0** (`24 KB` cap, 18 forbidden tokens, Kahn cycle rejection, zero JS execution).
- **AI Lab 4.0, Arena 4.0 & Analytics 4.0 (`js/ai_lab_v4.js`, `js/arena_v4.js`, `js/analytics_v4.js`)**: Pause/Resume/Cancel N-Tuple Training Studio with instant RAM release, hash-verified zero-code Model Registry, Held-Out Evolution Lab (`GA / Random / Grid / Bayesian UCB`), Strategy Discovery, Generalized Multi-Mode AI Router, **8-format recoverable Tournament Engine**, Delayed Non-Spoiling Spectator, Sample-Gated Fairness Research (`minSample = 30`), and Personal Strategy Research Workbench (`CSV / JSON` export).
- **6 Languages & Cross-Platform**: Complete `en`, `zh`, `zh-TW`, `ja`, `ko`, `es` parity (**868 × 6 = 5,208 strings, 0 missing**), Adaptive Interface Density (`Novice / Standard / Expert`), Play Hub hide-mode controls; Web, PWA (`IndexedDB v4`), Signed Android Direct APK, Google Play AAB (API 36), Chrome MV3 Extension, Embed Widget & itch.io offline bundle.

## Quick Start & Verification
```bash
# Run local server (http://127.0.0.1:8248)
python server.py 8248 127.0.0.1

# Verify single-source version parity + full automated test suites
node scripts/sync_version.mjs --check
node tests/test_engine.mjs            # 58 / 58 PASS
node tests/test_v4_phases.mjs         # 21 / 21 PASS
python tests/test_server_api.py       # 75 / 75 PASS
node scripts/balance_sim_v4.mjs       # Independent paired-seed balance sims
```

## Documentation Suite
- [Technical Architecture](docs/ARCHITECTURE.md) · [Strategic Horizons Design v4](docs/STRATEGIC_HORIZONS_DESIGN_V4.md) · [ARL 4.0 Specification](docs/ARL_SPEC_V4.md)
- [Balance Experiment Report v4](docs/EXPEDITION_BALANCE_REPORT_V4.md) · [AI Training & Models v4](docs/AI_TRAINING_MODELS_V4.md) · [Tournament & Fairness Protocol v4](docs/TOURNAMENT_PROTOCOL_V4.md)
- [Database Migrations v9–v11](docs/DB_MIGRATIONS_V4.md) · [Security & Perf Report v4](docs/SECURITY_PERF_REPORT_V4.md) · [Cross-Platform Report v4](docs/CROSS_PLATFORM_REPORT_V4.md)
- [Known Issues & Epistemic Boundaries v4](docs/KNOWN_ISSUES_V4.md) · [Operations & Rollback](docs/OPERATIONS_AND_ROLLBACK.md) · [Changelog](CHANGELOG.md)
