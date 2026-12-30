# 2048 Arena `v4.0.0 — Strategic Horizons` (Build 400) · Major Release Record

> **Release Date**: 2026-12-29  
> **Tag**: `v4.0.0` · **Build**: `400` · **Codename**: `Strategic Horizons`  
> **Repository**: https://github.com/newvirtunomen/2048arena.app · **Live Web**: https://2048arena.app

---

## Major Milestone Summary

`v4.0.0 — Strategic Horizons` advances **2048 Arena** beyond single-board tile merging into multi-board resource networking, dynamic evolving terrains, turn-based tactical counterplay, procedural exact-verified puzzles, sandboxed visual rule authoring, and in-browser reinforcement learning research — while preserving Classic 4×4 fast-path performance and keeping the platform **100% free, ad-free, Guest-First, and zero pay-to-win**.

### Core Pillar Highlights
1. **Engine 4.0 & IndexedDB v4 (`js/engine_v4.js`, `js/storage_idb.js`)**
   - 7-stream isolated **Scoped RNG Pool** (`spawn/world_event/tactics/nexus/expedition/puzzle/cosmetic`).
   - Canonical 10-phase loop-guarded **Turn Scheduler**, strict **Resource Conservation Ledger**, 64-bit Dual-FNV state hash, **Incremental Delta `ReplayV4`** (branching, tamper rejection, legacy v1/v3 upgrader), and non-destructive **IndexedDB v4** (24 stores).
2. **Nexus Multi-Board Linked Strategy (`js/nexus.js`)**
   - 4 linked multi-board presets (`dual_conduit`, `tri_relay`, `core_periphery`, `mixed_alchemy`), all **6 constrained portal types**, shared Energy/AP/Reserve Bank/3 skills, atomic tile conservation (`0` violations across 40 sim runs), 4-step tutorial, 4 Nexus Endgames, and Generalized Nexus AI.
3. **Dynamic Worlds (`js/dynamic_worlds.js`)**
   - All **10 dynamic terrains** with non-color-only visual badges/borders, **7 board morphs**, **7 telegraphed event trigger classes**, 4 world presets, and Generalized World AI (`0` undefined terrains across 40 sim runs).
4. **Tactics Turn-Based Adversarial Duel (`js/tactics.js`)**
   - **24 equally unlocked skills** across 6 archetypes (zero pay-to-win), 4-skill deck builder, 8-phase deterministic FSM, mandatory 1-turn advance telegraphing + counterplay windows, balanced opening energy (`P1: 4 EN / P2: 5 EN` → `44.4%` P1 win rate, 95% Wilson CI `29.5%–60.4%`, `102` counters across 40 paired-seed duels), Generalized Tactics AI, and REST async rooms with HTTP `409` turn concurrency.
5. **Expedition 4.0 & Campaign 4.0 (`js/expedition_v4.js`, `js/campaign.js`)**
   - **6 starting roles** & active skills (`roleDominanceRatio = 1.29` across 36 paired-seed runs), 7-tier separated effect pipeline, consumables, relic Lv.2 upgrades, 6 conditional evolutions, 4 bounded cross-archetype sets, chained multi-act events unlocking hidden route & secret Final Boss (`boss_chronos_architect`), mechanical Endless loops, Causal Build Analyzer with Wilson CI & survival-bias disclaimer, and **6-Region 24-Stage Campaign 4.0**.
6. **Puzzle Foundry 4.0 & Sandboxed ARL 4.0 (`js/puzzle_foundry.js`, `js/arl.js`)**
   - 9 procedural puzzle archetypes, exact solvers (`BFS/DFS/IDA*/DP` → `exact_proof`) strictly separated from stochastic solvers (`Expectimax/MC` → `statistical_estimate`), D4 8-symmetry canonical hash deduplication (`HTTP 409`).
   - Declarative visual DAG **Arena Rule Language (`ARL 4.0`)**: `24 KB` cap, 18 forbidden tokens, Kahn DAG cycle rejection, `48-step / 25 ms` caps, step debugger, automated playability evaluator with human-fun disclaimer, zero arbitrary JS execution.
7. **AI Lab 4.0, Arena 4.0, Analytics 4.0 & SQLite v9–v11 (`js/ai_lab_v4.js`, `js/arena_v4.js`, `js/analytics_v4.js`, `db.py`, `server.py`)**
   - Pause/Resume/Cancel N-Tuple Training Studio (instant RAM release), hash-verified zero-code Model Registry, Held-Out Evolution Lab (`GA / Random / Grid / Bayesian UCB`), Strategy Discovery, Generalized Multi-Mode AI Router.
   - **8-format recoverable Tournament Engine** + audit digest, Delayed Non-Spoiling Spectator, Sample-Gated Fairness Research (`minSample = 30`), Analytics 4.0 Workbench (`CSV / JSON` export), additive SQLite migrations `v9–v11`, and 19 new `/api/v4/*` endpoints.
8. **Adaptive UI 4.0 & 6-Language Parity (`js/horizons_ui.js`, `js/i18n.js`)**
   - Clean integration inside the canonical 6-tab IA with `Novice / Standard / Expert` density switcher, Play Hub hide-mode toggle, and full `en`, `zh`, `zh-TW`, `ja`, `ko`, `es` parity (**868 × 6 = 5,208 strings, 0 missing**).

---

## Verification & Signed Build Checksums (`v4.0.0 · Build 400`)
- Single-source version guard: `node scripts/sync_version.mjs --check` → **PASS**
- Automated suites: `test_engine.mjs` **58 / 58 PASS** · `test_v4_phases.mjs` **21 / 21 PASS** · `test_server_api.py` **75 / 75 PASS**
- Independent balance simulation (`scripts/balance_sim_v4.mjs`): **PASS** (`0` violations/loops/replay failures)
- Security & Load stress: **0 secrets / 0 eval**, **120/120 HTTP 200 @ 354 req/s**, **303/303 @ 729 req/s**, Classic 4×4 30-game heap `-0.2 MB`
- Real Headless Chrome E2E (`390px / 768px / 1280px`): **0 JS exceptions, 0 failed requests, 0px overflow**, 11 v4 flows + 6-language live switch verified
- Android Emulator (`medium_phone`, API 36) Smoke Test: **`2048-Arena-v4.0.0-b400-direct-release.apk` installed (`versionCode=400`), cold launched with `0` crash/console errors, edge-to-edge `v4.0.0 · b400` UI visually verified**
- Live production (`https://2048arena.app`): backed up pre-deploy, zero-downtime upgraded & verified HTTP `200` on health, all 18 v4 assets, v4 APIs, `403` dir listing guard, and in-app APK update manifest

| Artifact | Size | SHA-256 |
|---|---:|---|
| `2048-Arena-v4.0.0-b400-direct-release.apk` (`apksigner` v1+v2 PASS, 0 `.so`) | `11.53 MB` | `47f7d97d7bc934fb408fa45b95677742c972ce2211f866180d302554bd064b93` |
| `2048-Arena-v4.0.0-b400-playStore-release.aab` (`jarsigner` PASS, 0 `.so`, Play-clean, private local) | `11.13 MB` | `a5f0b9441523ce532f988e4fccea52528bcee44cc35691165bc0946090724180` |
| `2048-Arena-4.0.0-itch-web.zip` (offline static relative-path bundle) | `4.40 MB` | `8836fd0353cf97dfb670d3534a2798d3607484f6582f25eca63a76f7648090df` |
