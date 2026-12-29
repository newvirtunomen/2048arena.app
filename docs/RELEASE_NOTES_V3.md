# 2048 Arena `v3.0.0 — Mastery & Competition` (Build 300) · Major Release Record

> **Release Date**: 2026-12-29
> **Tag**: `v3.0.0` · **Build**: `300` · **Codename**: `Mastery & Competition`
> **Repository**: https://github.com/newvirtunomen/2048arena.app · **Web**: https://2048arena.app

---

## Major Milestone Summary

`v3.0.0 — Mastery & Competition` establishes a new long-term platform baseline for **2048 Arena**, transforming it into an open, fair, free, ad-free strategy game, roguelike buildcraft, competitive arena, and AI research platform across Desktop Web, Mobile Web, PWA, Android (Direct APK & Google Play AAB), Chrome Extension MV3, Embed Widget, and itch.io.

### Core Pillar Highlights
1. **Classic 3.0 Engine & HUD (`js/engine.js`, `js/storage_idb.js`)**
   - Decoupled `EventBus` & FIFO `InputBuffer` (zero double-merge or RNG drift on rapid inputs).
   - 11-metric real-time telemetry with **3 In-Game HUD Densities (`Minimal / Standard / Advanced`)**.
   - **Strict Ranked Tactical Hint Lock**: strategic hints automatically stripped during Pure Ranked / PvP runs.
   - Non-destructive **IndexedDB v3** (14 stores) & backward-compatible legacy replay adapter.
2. **Expedition 3.0 Flagship Roguelike (`js/expedition.js`)**
   - Procedural 3-Act branching DAG map with **8 node types** (`standard`, `elite`, `boss`, `shop`, `event`, `rest`, `treasure`, `risk_trade`).
   - **44 balanced relics** across 5 rarities & 6 non-dominant archetypes (`chain`, `space`, `high_tile`, `resource`, `risk_reward`, `rule_bend`) with explicit stacking caps and conflict rules.
   - **6 predictable telegraphed Bosses**, Ascension 0–5, Daily/Weekly seeded Expeditions, Compendium, failure analysis, and paired-seed balance proof (**176 Ascension 0 encounters `dominanceRatio = 1.71`**; **94 Ascension 3 encounters `dominanceRatio = 2.64`**; **0 infinite loops**).
3. **Arena 3.0 Professional Competition (`db.py` v7–v8, `server.py`)**
   - Independent per-ruleset Glicko-2 ratings (`classic_4x4`, `daily_seed`, `timed_60s`, `fixed_moves`, `puzzle_rush`, `expedition_daily`) with inactivity RD decay, peak/opponent-avg/percentile analytics, and **HTTP `409` duplicate-settlement idempotency**.
   - Zero-online-player instant async matchmaking, non-spoiling ghost duels, server impossible-state math validation, honest anti-cheat disclosure, and Appeals.
4. **AI Lab 3.0, Replay Studio 3.0 & Academy 3.0 (`js/ai_lab_v3.js`, `js/replay_studio.js`, `js/academy_v3.js`)**
   - Unified 10-algorithm registry, Benchmark Studio 3.0 (CI95/P95/NPS/pause-resume/CSV), Multi-Algorithm Explainability, isolated AI Tournament League, **WASM+SIMD (32.63M NPS)** & **120k N-Tuple RL (87% 4096 / 23% 8192)**.
   - Replay Studio 3.0: **6-tier move quality** (`Best/Good/Suboptimal/Blunder/HighRisk/Uncertain`), Eval & Risk SVG curves, What-If branching, and Auto Post-Game Reports with 1-click Mistake Training.
   - Academy 3.0: **8-Dimension Explainable Skill Model** (explicit formulas & `insufficient_data` guard for `<3` games), mistake-extracted training plans, and 5-format Puzzle Rush 3.0.
5. **Workshop 3.0, Growth 3.0 & 6-Language Parity (`js/workshop_v3.js`, `js/growth_v3.js`, `js/mastery_ui.js`, `js/i18n.js`)**
   - Declarative visual rule creator (zero executable JS), AI Auto-Playtest, versioned publishing, ratings, subscriptions & Remix.
   - Strictly separated Participation XP/Level ≠ Competitive Glicko-2 ≠ 8-Dim Skills ≠ Achievements/Mastery (zero pay-to-win, zero check-in streaks) + analytics opt-out.
   - Complete `zh`, `zh-TW`, `en`, `ja`, `ko`, `es` localization (**843 × 6 = 5,058 strings, 0 missing**).

---

## Verification & Signed Build Checksums (`v3.0.0 · Build 300`)
- Single-source version check: `node scripts/sync_version.mjs --check` → **PASS**
- Engine / Expedition / AI / Academy / Workshop / i18n tests: **58 / 58 PASS**
- Backend API / DB v1–v8 / Glicko-2 / Security tests: **72 / 72 PASS**
- Security & Load stress: **0 secrets / 0 eval**, **120/120 HTTP 200 @ 331 req/s**, **303/303 @ 669 req/s**
- Real Headless Chrome E2E (390px / 768px / 1280px): **0 JS exceptions, 0 failed requests, 0px overflow**

| Artifact | Size | SHA-256 |
|---|---:|---|
| `2048-Arena-v3.0.0-b300-direct-release.apk` (`apksigner` v1+v2 PASS, 0 `.so`) | `11.43 MB` | `60699f0f52634b74a6351cbba4c662bd1892fe4b964f609cd1bca575387258a5` |
| `2048-Arena-v3.0.0-b300-playStore-release.aab` (`jarsigner` PASS, 0 `.so`, Play-clean) | `11.02 MB` | `431394e62c75645fa003a4722c61e10610bf019c73c9aefd20f69f81bbe907c8` |
| `2048-Arena-3.0.0-itch-web.zip` (offline static relative-path bundle) | `1,013 KB` | `6b00c1eff77236b4f26be02cae658276d5097b5dcad8f4da9e014e7f1fefd24a` |
