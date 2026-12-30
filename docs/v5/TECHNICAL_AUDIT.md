# 2048 Arena — Phase 0 Technical Audit (`v4.1.0` Baseline)

**Audit Date:** 2026-12-30  
**Baseline Commit:** `4a1811d` (`v4.1.0 Build 410`)  
**Baseline Automated Tests:** `sync_version --check` PASS · `test_engine.mjs` 58/58 PASS · `test_v4_phases.mjs` 21/21 PASS · `test_server_api.py` 76/76 PASS (`24.72s` total).  
**Production Check:** `https://2048arena.app/api/health` -> `v4.1.0 (Build 410)`, SQLite `ok`, 5 subdomains live.

## 1. Critical P0 Runtime & Functional Defects Found in Source
1. **`workshop.html:92` Crash**: Calls `ARL.debugARLTurn(...)` (not exported by `js/arl.js`); L86 reads undefined `ev.avgMoves`; L129 reads `x.creatorKey` instead of `author`; `js/arl.js:31` allows `"place_terrain"` effect but `executeARLTrigger` never handles it.
2. **`academy.html:121-122` Empty Lessons/Endgames**: Reads `Tr?.LESSONS` and `Tr?.ENDGAME_PUZZLES` instead of `Tr.STRATEGY_CURRICULUM` and `Tr.TIERED_ENDGAMES`, rendering 0/0 items with no play handlers.
3. **`lab.html:125` & `js/horizons_ui.js:675` Zero Analytics**: Calls non-existent `Store.listRunHistory()` instead of `Store.queryRunHistory({ page: 1, pageSize: 500 })`.
4. **`js/ai_lab_v4.js` ↔ `js/ntuple.js` Broken Training Contract (5 bugs)**: Wrong constructor options (`useTC` vs `algo`), wrong `trainEpisodes` arg #4 (options passed as `onProgress`), undefined `res.avgScore`/`res.maxTile`, wrong validation method name (`evaluateValidationSeeds` vs `evaluateValidation`), 400-weight sparse truncation without IDB persistence.
5. **`play.html:279-301` Expedition 4.0 Soft-Lock**: No UI for `"reward"`, `"shop"`, `"rest"`, or `"event"` states after clearing node 1; plus `horizons:puzzle_foundry` launch typo (`horizons:foundry`) and `m.id !== "classic"` guard typo (`"normal"`).
6. **`js/expedition_v4.js` Dead Mechanics**: 5/6 role passives, Lv.2 relic upgrades, 6 evolutions, 3/4 cross-archetype sets, secret Final Boss, `endlessModifiers`, `act_blueprint_swap` swap logic, and per-relic causal telemetry attribution are never executed in gameplay.
7. **`arena.html:122` & `js/mastery_ui.js:692` Rendering Bugs**: `arena.html` reads `r.playerName` (API returns `name`); `mastery_ui.js` renders object `r.profile.tier` (`[object Object]`) and `r.profile.percentile` (API returns `seasonPercentile`); `server.py:2136` `/api/auth/whoami` reads `prof["avatarId"]` instead of `prof["avatar"]`.
8. **AI Hot-Loop & Worker Gaps**: Zero Minimax/Alpha-Beta adversarial solver; `ai_worker.js` does not load pretrained N-Tuple weights; `ai.js` computes & discards `smoothPenalty` (L353) and 4-row transpose in `compactTtKey` (L407-413), plus beam weight decay bug (L1165); `puzzle_foundry.js` reuses 1 static template per archetype.
9. **WCAG 2.2 AA Blockers**: `user-scalable=no` in `index.html:5` & `embed.html:5`; `setSupportZoom(false)` in `MainActivity.java:134`; `portal.css` has 0 `:focus-visible` rules and `overflow: hidden; 100dvh` zoom trap.

## 2. Structural Technical Debt
- **Engine Fragmentation**: 7 move implementations, 8 spawners, 6 Mulberry32 copies, 4 incompatible replay formats, 2 `InputBuffer` classes, 4 `wilson95` copies, 3 agent registries.
- **SQLite / JSON Split-Brain**: 62 SQLite tables alongside 10 primary JSON files (`profiles.json`, leaderboards, messages) serialized behind global `LOCK`.
- **Non-Transactional Migrations**: `db.py:874-935` runs `ALTER TABLE` swallowing all `OperationalError`s and writes synthetic checksums without `PRAGMA user_version` or rollback scripts.
- **Build & CI Gaps**: `tests/test_v4_phases.mjs` omitted from `package.json` & `.github/workflows/ci.yml`; `build_itch_bundle.mjs` WASM worker path bug; `sw.js` brittle `cache.addAll()`; `sync_version.mjs` misses `engine_v4.js`, `horizons_ui.js`, `README.md`, `server.py:128`.
