import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const core = require("../js/core.js");
const ai = require("../js/ai.js");
const soundMod = require("../js/sound.js");
const i18nMod = require("../js/i18n.js");
const avatarMod = require("../js/avatar.js");
const questsMod = require("../js/quests.js");

const htmlPath = path.resolve("C:/Users/sheny/.gemini/antigravity/scratch/2048-ai-spectator/index.html");
const cssPath = path.resolve("C:/Users/sheny/.gemini/antigravity/scratch/2048-ai-spectator/css/app.css");
const html = fs.readFileSync(htmlPath, "utf8");
const appCss = fs.readFileSync(cssPath, "utf8");
const combined = html + "\n" + appCss;
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(scriptMatch, "index.html must contain main <script>");
assert.ok(/<link rel="stylesheet" href="\/css\/app\.css(\?v=\d+)?"/.test(html), "index.html must link external /css/app.css");

// 1. JS Syntax Validation
new Function(scriptMatch[1]);
assert.ok(/<script src="\/js\/core\.js(\?v=\d+)?"><\/script>/.test(html), "index.html must load shared /js/core.js");
assert.ok(/<script src="\/js\/ai\.js(\?v=\d+)?"><\/script>/.test(html), "index.html must load shared /js/ai.js");
assert.ok(/<script src="\/js\/sound\.js(\?v=\d+)?"><\/script>/.test(html), "index.html must load shared /js/sound.js");
assert.ok(/<script src="\/js\/i18n\.js(\?v=\d+)?"><\/script>/.test(html), "index.html must load shared /js/i18n.js");
console.log("[PASS] 1. index.html JavaScript syntax & 4 modular /js/*.js links");

// 2. Core 2048 Merge Rules & Double-Merge Prevention (directly testing production js/core.js!)
{
  const r = core.moveMatrixPure([[2, 2, 2, 2], [2, 2, 4, 0], [0, 2, 0, 2], [4, 2, 2, 0]], 2, "normal");
  assert.deepEqual(r.grid[0], [4, 4, 0, 0]);
  assert.deepEqual(r.grid[1], [4, 4, 0, 0]);
  assert.deepEqual(r.grid[2], [4, 0, 0, 0]);
  assert.deepEqual(r.grid[3], [4, 4, 0, 0]);
  assert.equal(r.gained, 20);
  console.log("[PASS] 2. Production js/core.js merge & double-merge prevention");
}

// 3. Obstacle (-1) blocking
{
  const r = core.moveMatrixPure([[2, -1, 2, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 2, "normal");
  assert.deepEqual(r.grid[0], [2, -1, 4, 0]);
  console.log("[PASS] 3. Production js/core.js obstacle (-1) blocking");
}

// 4. Fibonacci merge rules
{
  const r = core.moveMatrixPure([[1, 1, 2, 3], [2, 2, 3, 5], [1, 2, 5, 8], [3, 8, 0, 0]], 2, "fibonacci");
  assert.deepEqual(r.grid[0], [2, 5, 0, 0]);
  assert.deepEqual(r.grid[1], [2, 5, 5, 0]);
  assert.deepEqual(r.grid[2], [3, 13, 0, 0]);
  assert.deepEqual(r.grid[3], [3, 8, 0, 0]);
  console.log("[PASS] 4. Production js/core.js Fibonacci adjacent-sequence merge rules");
}

// 5. Multi-size 3x3, 5x5, 6x6
for (const N of [3, 5, 6]) {
  const mat = Array.from({ length: N }, () => Array(N).fill(0));
  mat[0][N - 1] = 8;
  mat[0][N - 2] = 8;
  const r = core.moveMatrixPure(mat, 2, "normal");
  assert.equal(r.grid[0][0], 16);
}
console.log("[PASS] 5. Production js/core.js dynamic board sizes (3x3, 5x5, 6x6)");

// 6. Seeded PRNG reproducibility
{
  const r1 = core.createSeededRng("daily-2026-12-16");
  const r2 = core.createSeededRng("daily-2026-12-16");
  const r3 = core.createSeededRng("daily-2026-12-17");
  const seq1 = Array.from({ length: 50 }, () => r1());
  const seq2 = Array.from({ length: 50 }, () => r2());
  const seq3 = Array.from({ length: 50 }, () => r3());
  assert.deepEqual(seq1, seq2);
  assert.notDeepEqual(seq1, seq3);
  console.log("[PASS] 6. Production js/core.js Mulberry32 seeded PRNG reproducibility");
}

// 7. Share URL encode/decode round-trip (5x5 with obstacles)
{
  const sample = {
    z: 5, p: 25, m: "custom", sc: 4096, mv: 77,
    g: [512, 256, -1, 0, 2, 0, 4, 8, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 16, 0, 0, 0, 0, 0, 32]
  };
  const b64 = core.encodeBoardPayload(sample);
  const decoded = core.decodeBoardPayload(b64);
  assert.deepEqual(decoded, sample);
  console.log("[PASS] 7. Production js/core.js shareable board URL codec round-trip");
}

// 8. PWA, SEO, Accessibility & Secret-Leak static checks
assert.ok(html.includes('rel="manifest"'), "Missing PWA manifest link");
assert.ok(html.includes('name="description"'), "Missing SEO description");
assert.ok(html.includes("serviceWorker"), "Missing Service Worker registration");
assert.ok(combined.includes("focus-visible"), "Missing keyboard focus-visible accessibility styles");
assert.ok(!html.includes("ADMIN_TOKEN"), "Client HTML must never contain ADMIN_TOKEN");
assert.ok(!html.includes("GLM_API_KEY"), "Client HTML must never contain GLM_API_KEY");
assert.ok(!html.includes("TELEGRAM_BOT_TOKEN"), "Client HTML must never contain TELEGRAM_BOT_TOKEN");
console.log("[PASS] 8. PWA, SEO, Accessibility & Secret-Leak static checks");

// 9. Production js/ai.js Expectimax, MCTS, Greedy, Random & General solvers
{
  const board = [
    [1024, 512, 256, 128],
    [16, 32, 64, 128],
    [8, 4, 2, 0],
    [2, 0, 0, 0]
  ];
  const solver = new ai.SolverEngine();
  const rExp = solver.findBestMove(board);
  assert.ok(rExp.bestDir >= 0 && rExp.bestDir <= 3, "Expectimax must pick a legal move");
  assert.ok(rExp.nodes > 0, "Expectimax must expand search nodes");

  const rMcts = ai.runMctsMove(board, 6, 10);
  assert.ok(rMcts.bestDir >= 0 && rMcts.bestDir <= 3, "MCTS must pick a legal move");

  const rGreedy = ai.runGreedyMove(board, solver);
  assert.ok(rGreedy.bestDir >= 0 && rGreedy.bestDir <= 3, "Greedy must pick a legal move");

  const rRand = ai.runRandomMove(board);
  assert.ok(rRand.bestDir >= 0 && rRand.bestDir <= 3, "Random must pick a legal move");

  // Terminal dead board must return -1
  const dead = [
    [2, 4, 8, 16],
    [32, 64, 128, 256],
    [512, 1024, 2048, 4096],
    [8, 16, 32, 64]
  ];
  assert.equal(solver.findBestMove(dead).bestDir, -1);

  // 5x5 obstacle board uses general solver
  const obs5 = Array.from({ length: 5 }, () => Array(5).fill(0));
  obs5[0][0] = 64; obs5[0][1] = 64; obs5[2][2] = -1;
  const rGen = ai.runSelectedAlgo(obs5, "expectimax", false, solver);
  assert.ok(rGen.bestDir >= 0 && rGen.bestDir <= 3);
  console.log("[PASS] 9. Production js/ai.js Expectimax, MCTS, Greedy, Random & 5x5 obstacle solvers");
}

// 10. Production js/ai.js 4-Dimension Board Metrics Evaluator
{
  const neat = [
    [2048, 1024, 512, 256],
    [16, 32, 64, 128],
    [8, 4, 2, 0],
    [0, 0, 0, 0]
  ];
  const m = ai.analyzeBoardMetrics(neat);
  assert.equal(m.N, 4);
  assert.equal(m.empties, 5);
  assert.equal(m.maxVal, 2048);
  assert.equal(m.inCorner, true);
  assert.ok(m.monotonicity >= 75 && m.monotonicity <= 100);
  assert.ok(m.smoothness >= 50 && m.smoothness <= 100);
  console.log("[PASS] 10. Production js/ai.js 4-dimension board evaluator");
}

// 11. Production js/i18n.js ZH/EN key parity & completeness
{
  const zhKeys = Object.keys(i18nMod.I18N_MAP.zh).sort();
  const enKeys = Object.keys(i18nMod.I18N_MAP.en).sort();
  assert.deepEqual(zhKeys, enKeys, "ZH and EN i18n dictionaries must have identical keys");
  assert.ok(zhKeys.length >= 25, "Bilingual dictionary should cover core UI + modals");
  for (const [, key] of i18nMod.ID_BINDINGS) {
    assert.ok(key in i18nMod.I18N_MAP.zh, `Missing ZH key for binding: ${key}`);
    assert.ok(key in i18nMod.I18N_MAP.en, `Missing EN key for binding: ${key}`);
  }
  console.log("[PASS] 11. Production js/i18n.js ZH/EN key parity & binding coverage");
}

// 12. Production js/sound.js headless safety & sw.js precache manifest
{
  const s = new soundMod.SoundEngine();
  assert.equal(s.muted, false);
  // Must safely no-op in headless/non-AudioContext environments without throwing
  s.unlock();
  s.playSlide();
  s.playMerge(2048);
  s.playCelebration(true);
  const swPath = path.resolve("C:/Users/sheny/.gemini/antigravity/scratch/2048-ai-spectator/sw.js");
  const swTxt = fs.readFileSync(swPath, "utf8");
  for (const asset of ["/js/core.js", "/js/ai.js", "/js/sound.js", "/js/i18n.js", "/js/avatar.js"]) {
    assert.ok(swTxt.includes(asset), `sw.js must precache ${asset}`);
  }
  console.log("[PASS] 12. Production js/sound.js headless safety & sw.js modular precache");
}

// 13. Production js/avatar.js presets & XSS protection
{
  assert.equal(avatarMod.AVATAR_PRESETS.length, 12);
  assert.equal(avatarMod.isValidAvatar("panda"), true);
  assert.equal(avatarMod.isValidAvatar("data:image/png;base64,iVBORw0KGgo="), true);
  assert.equal(avatarMod.isValidAvatar("data:image/svg+xml;base64,PHN2Zz4="), false, "Must reject SVG data URIs (XSS)");
  assert.equal(avatarMod.isValidAvatar("javascript:alert(1)"), false, "Must reject javascript: URIs");
  const safeHtml = avatarMod.renderAvatarHtml("javascript:alert(1)", 28);
  assert.ok(!safeHtml.includes("javascript:"), "Fallback avatar must never echo unsafe URI");
  console.log("[PASS] 13. Production js/avatar.js 12 presets & strict XSS protection");
}

// 14. Accessibility aria-live region & Haptic feedback controls
{
  assert.ok(html.includes('id="a11yLiveRegion"') && html.includes('aria-live="polite"'), "Missing ARIA live region");
  assert.ok(html.includes('id="homeHapticBtn"') && html.includes("navigator.vibrate"), "Missing haptic feedback toggle");
  assert.ok(html.includes('id="shortcutsModal"') && html.includes('id="profileCardModal"'), "Missing shortcuts & profile card modals");
  console.log("[PASS] 14. Accessibility aria-live, haptic feedback & shortcuts/profile modals");
}

// 15. Production js/quests.js deterministic daily quests & reward claiming
{
  const q1 = questsMod.getDailyQuestsForDay("2026-12-21");
  const q2 = questsMod.getDailyQuestsForDay("2026-12-21");
  assert.equal(q1.length, 3);
  assert.deepEqual(q1.map(q => q.id), q2.map(q => q.id), "Daily quests must be deterministic for same date");
  let st = questsMod.createEmptyQuestState("2026-12-21");
  const r = questsMod.recordQuestProgress(st, "2026-12-21", { addMoves: 500, addMerges: 100, maxTile: 2048, score: 15000, addDailyPlays: 1, addArcadePlays: 1 });
  assert.equal(r.newlyCompleted.length, 3, "All 3 daily quests must complete when targets are reached");
  assert.ok(r.state.stars > 0, "Star points must be awarded on completion");
  // Repeat progress on same day must NOT double-award rewards
  const r2 = questsMod.recordQuestProgress(r.state, "2026-12-21", { addMoves: 50 });
  assert.equal(r2.newlyCompleted.length, 0);
  assert.equal(r2.state.stars, r.state.stars);
  console.log("[PASS] 15. Production js/quests.js deterministic daily quests & non-duplicate rewards");
}

// 16. Production js/quests.js title catalog & sw.js precache check
{
  assert.equal(questsMod.TITLE_CATALOG.length, 12);
  assert.ok(/<script src="\/js\/quests\.js(\?v=\d+)?"><\/script>/.test(html));
  const swTxt = fs.readFileSync(path.resolve("C:/Users/sheny/.gemini/antigravity/scratch/2048-ai-spectator/sw.js"), "utf8");
  assert.ok(swTxt.includes("/js/quests.js"), "sw.js must precache /js/quests.js");
  console.log("[PASS] 16. Production js/quests.js 8 titles & sw.js precache");
}

// 17. Production js/ai.js Fibonacci 2-ply solver & Battle/Goal 2-ply solver
{
  const fibBoard = [
    [1, 2, 3, 5],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ];
  const rFib = ai.findBestMoveFibonacci(fibBoard);
  assert.ok(rFib.bestDir >= 0 && rFib.bestDir <= 3, "Fibonacci AI must pick a legal move");
  assert.equal(rFib.depth, 2);

  // Battle attack bonus should prefer merging 64+64=128 over a plain slide
  const battleBoard = [
    [64, 64, 0, 0],
    [2, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ];
  const rBat = ai.findBestMoveSmartGeneral(battleBoard, { battleAttack: true });
  assert.ok(rBat.bestDir === 2 || rBat.bestDir === 3, "Battle AI should prioritize 64+64 attack merge");
  console.log("[PASS] 17. Production js/ai.js Fibonacci 2-ply & Battle attack solvers");
}

// 18. Production js/ai.js Dual-Board, 3D Cube 6-direction & Anti-2048 SpeedDeath solvers
{
  const matA = [[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const matB = [[4, 0, 0, 0], [4, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const rDual = ai.findBestMoveDual(matA, matB);
  assert.ok(rDual.bestDir >= 0 && rDual.bestDir <= 3, "Dual-board AI must pick a legal move");

  // 3D Cube with vertical Z-axis merge only (2 on layer 0 and 2 on layer 1 at same (0,0), rest full non-mergeable)
  const cube = [
    [[2, 4, 8], [16, 32, 64], [128, 256, 512]],
    [[2, 8, 16], [32, 64, 128], [256, 512, 1024]],
    [[4, 16, 32], [64, 128, 256], [512, 1024, 2048]]
  ];
  const rCube = ai.findBestMoveCube3D(cube);
  assert.ok(rCube.bestDir === 4 || rCube.bestDir === 5, `3D Cube AI must choose Z-axis merge (4 or 5), got ${rCube.bestDir}`);

  // SpeedDeath anti-2048 AI should avoid merging [2,2] horizontally when vertical slide has 0 merges
  const sdBoard = [
    [2, 2, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ];
  const rSd = ai.findBestMoveSpeedDeath(sdBoard);
  assert.equal(rSd.bestDir, 1, "SpeedDeath AI should slide down (0 merges) instead of merging 2+2");
  console.log("[PASS] 18. Production js/ai.js Dual-Board, 3D Cube 6-dir & Anti-2048 SpeedDeath solvers");
}

// 19. Competitive leaderboard & PvP AI restriction static check
{
  assert.ok(html.includes('if (state.gameMode === "daily" || state.gameMode === "pvp") return false;'));
  assert.ok(html.includes('if (state.gameMode === "blitz" && state.blitzDurationSec === 60) return false;'));
  console.log("[PASS] 19. Competitive leaderboard (daily/blitz-60s) & 1v1 PvP AI restriction verified");
}

// 20. v5.9 Fun-mode AI anti-stall, dual dead-board survival & cache-bust check
{
  const deadA = [
    [2, 4, 8, 16],
    [32, 64, 128, 256],
    [512, 1024, 2, 4],
    [8, 16, 32, 64]
  ];
  const aliveB = [
    [2, 2, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ];
  const rDual = ai.findBestMoveDual(deadA, aliveB, true, false);
  assert.ok(rDual.bestDir >= 0 && rDual.bestDir <= 3, "Dual AI must keep playing alive board when one board is dead");
  assert.ok(/\/js\/ai\.js\?v=\d+/.test(html), "index.html must cache-bust /js/ai.js");
  assert.ok(html.includes('function getAiValueMatrix()'), "items frozen-tile AI matrix helper must exist");
  assert.ok(html.includes('id="playerSearchInput"'), "v6.0 global player search input must exist");
  assert.ok(html.includes('id="dailyTrendBars"'), "v6.0 7-day daily challenge trend chart must exist");
  assert.ok(html.includes('COMBO ×'), "v6.0 combo floating badge must exist");
  assert.ok(html.includes('id: "phoenix_shield"') && html.includes('id: "combo_frenzy"'), "v6.1 new roguelike relics must exist");
  assert.ok(html.includes('function maybeAutoUseAiItem(') && html.includes('data-arm="${k}"') && html.includes('"bomb"') && html.includes('"upgrade_all"'), "v6.1+ multi-item HUD & AI auto-item engine must exist");
  assert.ok(html.includes('id="lbTabWeekly"') && html.includes('id="copyDuelLinkBtn"') && html.includes('id="zenModeBtn"'), "v6.2 weekly leaderboard tab, duel seed button & zen mode must exist");
  console.log("[PASS] 20. v5.9-v6.2 Fun-mode AI, 15 relics, 8 items + AI auto-item, weekly board, duel seed & zen mode verified");
}

// 21. v6.3 Simulation-driven Smart Items AI (deadlock rescue, corner-lock freeze, no early waste)
{
  // (a) Deadlocked board -> must pick rescue item
  const deadMat = [
    [2, 4, 8, 16],
    [32, 64, 128, 256],
    [512, 1024, 2, 4],
    [8, 16, 32, 64]
  ];
  const rescue = ai.planBestItemAction(deadMat, { clear: 1, swap: 0, freeze: 0, double: 0, bomb: 0, shuffle: 0, purge: 0, upgrade_all: 0 }, { forceRescue: true });
  assert.ok(rescue && rescue.kind === "clear", "Smart Items AI must use clear to rescue a deadlocked board");

  // (b) Corner-lock freeze: 256 at (0,0), only Down/Right moves are legal and both pull 256 out of (0,0)
  const cornerDanger = [
    [256, 64, 32, 16],
    [128, 32, 16, 8],
    [64, 16, 8, 4],
    [0, 0, 0, 0]
  ];
  const frz = ai.planBestItemAction(cornerDanger, { clear: 0, swap: 0, freeze: 1, double: 0, bomb: 0, shuffle: 0, purge: 0, upgrade_all: 0 }, { cooldown: 0 });
  assert.ok(frz && frz.kind === "freeze" && frz.r === 0 && frz.c === 0, "Smart Items AI must freeze corner maxTile when forced to move out of (0,0)");

  // (c) Clean early board -> should NOT waste items
  const earlyMat = [
    [16, 8, 4, 2],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0]
  ];
  const earlyAct = ai.planBestItemAction(earlyMat, { clear: 3, swap: 3, freeze: 2, double: 2, bomb: 2, shuffle: 2, purge: 2, upgrade_all: 2 }, { cooldown: 0 });
  assert.equal(earlyAct, null, "Smart Items AI must conserve items on clean early board");
  console.log("[PASS] 21. v6.3 Simulation-driven Smart Items AI (deadlock rescue, corner-lock freeze & conservation)");
}

// 22. v6.4 AI Replay Mistake Finder, 12 Honor Titles & Tactile/Accessibility Controls
{
  assert.ok(html.includes('id="replayAnalyzeBtn"') && html.includes('id="replayAnalysisBox"'), "v6.4 replay AI analyzer must exist");
  assert.ok(html.includes('id="swipeSensSelect"') && html.includes('id="animSpeedSelect"') && html.includes('id="hcModeToggle"'), "v6.4 tactile & HC controls must exist");
  assert.ok(questsMod.TITLE_MAP.weekly_star && questsMod.TITLE_MAP.rogue_master && questsMod.TITLE_MAP.item_tactician && questsMod.TITLE_MAP.duel_victor, "4 new honor titles must exist");
  assert.ok(html.includes('data-arcade-mode="fog"') && html.includes('data-arcade-mode="fever"') && html.includes('id="plazaModal"'), "v6.5 Fog, Fever & Plaza modal must exist");
  assert.ok(html.includes('data-arcade-mode="mirror"') && html.includes('data-arcade-mode="icemelt"') && html.includes('id="soundPackSelect"'), "v6.6 Mirror, IceMelt & Sound Pack selector must exist");
  assert.ok(html.includes('id="homeQuickModes"') && html.includes('id="arcadeFilterTabs"'), "v6.7 Home quick modes strip & Arcade category tabs must exist");
  assert.ok(html.includes('id="homeChampionBar"') && html.includes('id="milestoneProgBar"') && html.includes('STORAGE_ARCADE_BESTS'), "v6.8 champion bar, milestone progress bar & arcade bests must exist");
  assert.ok(combined.includes('data-theme="ocean"') && combined.includes('data-theme="matcha"') && combined.includes('data-theme="amber"') && html.includes('function computePlayerTier') && html.includes('id="copyTextReportBtn"'), "v6.9 3 new themes, 6-tier rank & emoji text report must exist");
  const se = new soundMod.SoundEngine();
  assert.equal(se.setPack("arcade"), "arcade");
  assert.equal(se.setPack("lofi"), "lofi");
  assert.equal(Object.keys(soundMod.SOUND_PACKS).length, 5);
  console.log("[PASS] 22. v6.4-v6.9 Replay Analyzer, 12 Titles, 12 Arcade Modes, 12 Themes, 6-Tier Rank, Emoji Report & Sound Packs verified");
}

// 23. v7.0 7-Day Consecutive Check-In Engine (streak, non-duplicate same-day & Day-7 jackpot)
{
  let st = questsMod.createEmptyQuestState("2026-12-01");
  const d1 = questsMod.claimDailyCheckIn(st, "2026-12-01");
  assert.equal(d1.ok, true);
  assert.equal(d1.streak, 1);
  assert.equal(d1.reward, 15);
  // Same-day duplicate must be rejected
  const dup = questsMod.claimDailyCheckIn(d1.state, "2026-12-01");
  assert.equal(dup.ok, false);
  assert.equal(dup.reward, 0);
  // Consecutive days 2..7 should hit Day 7 jackpot (+100)
  st = d1.state;
  for (let day = 2; day <= 7; day++) {
    const res = questsMod.claimDailyCheckIn(st, `2026-12-0${day}`);
    assert.equal(res.ok, true);
    assert.equal(res.streak, day);
    if (day === 7) assert.equal(res.reward, 100);
    st = res.state;
  }
  assert.equal(st.stars, 15 + 20 + 25 + 30 + 40 + 50 + 100);
  assert.ok(html.includes('id="checkInBox"'), "v7.0 check-in box must exist");
  assert.ok(html.includes('id="lbSearchInput"') && html.includes('id="shortcutsModeRuleBox"') && html.includes('lastKeyMoveAt'), "v7.2 lb search, dynamic mode rule card & key-repeat throttle must exist");
  assert.equal(i18nMod.t("m_blitz", "en"), "Time Blitz");
  assert.equal(i18nMod.t("ac_icemelt_t", "en"), "Ice Melt");
  assert.ok(Object.keys(i18nMod.I18N_MAP.en).length >= 160, "v7.3 i18n dictionary must have 160+ keys");
  const i18nAttrs = [...html.matchAll(/data-i18n(?:|-placeholder|-title)="([^"]+)"/g)].map(m => m[1]);
  const missingI18n = i18nAttrs.filter(k => !i18nMod.I18N_MAP.en[k] || !i18nMod.I18N_MAP.zh[k]);
  assert.equal(missingI18n.length, 0, `All data-i18n* attributes must exist in EN & ZH: ${missingI18n.join(",")}`);
  assert.ok(i18nAttrs.length >= 100, `Expected 100+ data-i18n* bindings in index.html, got ${i18nAttrs.length}`);
  assert.ok(html.includes('data-i18n-placeholder="lbSearchPh"') && html.includes('MODE_RULE_TIPS_EN') && html.includes('id="homeShuffleThemeBtn"') && html.includes('function refreshHomeDailyDesc()') && html.includes('id="runTimerPill"') && html.includes('id="overInsightsRow"') && html.includes('tile-king') && html.includes('board-danger') && html.includes('id="overlayLbBtn"') && html.includes('MIRROR INVERTED') && html.includes('id="swipeDirPill"') && html.includes('Organic Skill & Exploration Mastery') && html.includes('data-i18n="sc_theme"') && html.includes('data-i18n="authModalTitle"') && html.includes('data-arcade-mode="blackhole"') && html.includes('v-blackhole') && html.includes('data-arcade-mode="chainsurge"') && html.includes('surgePulseCharge') && html.includes('data-arcade-mode="goldenrush"') && combined.includes('data-theme="lavender"') && combined.includes('data-theme="nord"') && combined.includes('data-theme="espresso"') && html.includes('data-arcade-mode="quantum"') && html.includes('id="arcadeSearchInput"') && html.includes('id="arcadeRandomBtn"') && html.includes('id="arcadeExplorerLine"') && html.includes('STORAGE_FAV_ARCADE') && html.includes('value="lofi"') && combined.includes('prefers-reduced-motion') && html.includes('function syncRunTimerPill()') && html.includes('function requestSafeRestart()') && html.includes('data-i18n="stSecHistory"'), "v7.3-v8.6 features must exist");
  assert.ok(html.includes('elBoardStage.classList.remove("mirror-active", "board-danger", "fever-active")') && html.includes('frozenTurns: 0, fogRevealTurns: 2, goldenTurns: 0') && html.includes('if (typeof stopBattleLoop === "function") stopBattleLoop();') && html.includes('validRestoreModes') && html.includes('assistEnabledForRun: Boolean(state.assistEnabledForRun)') && html.includes('cls += " filled v-blackhole";') && html.includes('Step ${replayIndex} / ${total}') && html.includes('Weekly Season Rules:') && html.includes('v === -2 ? "🕳️"') && html.includes('"blackhole", "chainsurge", "goldenrush", "quantum"') && html.includes('Mythic Star') && html.includes('My Rank: #') && html.includes('id="profileCardDuelBtn"') && html.includes("Play Today's Seed") && html.includes('2048 Conqueror') && html.includes('data-friend-profile') && html.includes('id="achFilterBar"') && html.includes('function refreshHomeQuestsBtn()') && html.includes('STORAGE_PUZZLE_CLEARS') && html.includes('function renderOfficialPuzzlesTab()') && html.includes('Ranked Classic · Pure Manual Run') && html.includes('hasInvalidOrSpecialTile') && html.includes('data-i18n="plazaPostBtn"') && html.includes('function formatHomeSpectateText(') && html.includes('AI LIVE') && html.includes('BATTLE_BOT_PRESETS') && html.includes('id="pvpPlayBotBtn"') && html.includes('id="workshopGoalSelect"') && html.includes('data-i18n="sc_watch"') && !html.includes('竞技刷榜模式和经典模式有什么区别') && html.includes('function closeModalElement(modalEl)') && html.includes('modalEl.id === "roguelikeModal"') && html.includes('if (state.armedItem) { armItem(state.armedItem); return; }') && html.includes('if (state.gameOver || state.gameMode !== "items") return;') && html.includes('sanitizeSharedTile') && html.includes('else if (state.duelSeed && seedEligibleMode)') && html.includes('↑ Merge Up Z (Q)') && html.includes('id="dualAgainBtn"') && html.includes('Mirror Space Active!') && html.includes('if (smallest.value > state.maxTile) state.maxTile = smallest.value;') && html.includes('rawConfirm.toUpperCase() !== "DELETE"') && html.includes('file.size > 4 * 1024 * 1024') && html.includes('Auto-posted to Daily Board') && html.includes('res.status === 400 || res.status === 403 || res.status === 409 || res.status === 429') && html.includes('file.size > 10 * 1024 * 1024') && html.includes('file.size > 5 * 1024 * 1024') && html.includes('openModal.id === "replayModal"') && html.includes('id="specCloneBoardBtn"') && html.includes('function cloneWatchedBoardAndPlay()') && html.includes('NON_SAVABLE_MODES') && html.includes('function cancelAiLabTasks()') && html.includes('solverBoardFingerprint') && html.includes('id="editorRotateBtn"') && html.includes('id="editorMirrorBtn"') && html.includes('id="editorRandomBtn"') && html.includes('id="editorBoardHealth"') && html.includes('function getShareDisplayMatrix()') && html.includes('rm.winner === "draw"') && !html.includes('showGameOver();') && html.includes('ALL_TRACKED_MODES') && html.includes('id="arcadeBestsGrid"') && html.includes('id="copyCareerBtn"') && html.includes('resetStatsArmed') && html.includes('DM_STICKER_EN') && !html.includes('closeModal("lbModal")') && html.includes('id="cubeAgainBtn"') && html.includes('function getRelicTitle(r)') && !html.includes('loadOfficialPuzzleClears') && html.includes('id="specSparBotBtn"') && html.includes('id="specBotMetaLine"') && html.includes('data-arcade-mode="magnet"') && html.includes('magnetCountdown') && html.includes('function sanitizeImportedSkin(parsed)') && html.includes('id="previewSoundPackBtn"') && html.includes('id="authTabLogin"') && html.includes('id="authTabManage"') && html.includes('id="authPinToggleBtn"') && html.includes('scheduleIdleHomeTasks') && html.includes('id="loginView"') && html.includes('id="gateLoginBtn"') && html.includes('id="gateGuestBtn"') && html.includes('id="gateEnterLobbyBtn"') && html.includes('id="homeBackLoginBtn"') && html.includes('function refreshLoginGateUI(') && html.includes('scheduleHomeLobbyNetRefresh') && html.includes('data-arcade-mode="wildcard"') && html.includes('id="gateStatusRow"') && html.includes('v-wildcard') && html.includes('function captureTileMetaMatrix()') && html.includes('function captureModeState()') && html.includes('function restoreModeState(ms)') && html.includes('const PALETTE_VALS = [0, -1, -2, -3,'), "v8.7-v12.4 bug-fix guards must exist");
  // v12.2 TDZ guard: currentLang MUST be declared before any function/call referencing it
  const idxLangDecl = html.indexOf("let currentLang =");
  const idxDailyDesc = html.indexOf("function refreshHomeDailyDesc()");
  assert.ok(idxLangDecl > 0 && idxDailyDesc > idxLangDecl, "v12.2 currentLang must be declared before refreshHomeDailyDesc to prevent startup TDZ crash");
  // v12.3/v13.1 Wildcard Prism (-3) core rules (capped at <=512 -> 1024) & smart AI solver verification
  assert.equal(core.getMergeResult(-3, 512, "wildcard"), 1024, "Wildcard (-3) must double positive tiles <= 512");
  assert.equal(core.getMergeResult(256, -3, "wildcard"), 512, "Positive tile <= 512 colliding into Wildcard (-3) must double");
  assert.equal(core.getMergeResult(-3, 1024, "wildcard"), 0, "v13.1 Wildcard (-3) must NOT cheat-double 1024+ tiles");
  assert.equal(core.getMergeResult(2048, -3, "wildcard"), 0, "v13.1 Wildcard (-3) must NOT cheat-double 2048+ tiles");
  assert.equal(core.getMergeResult(-3, -3, "wildcard"), 64, "Twin Wildcards (-3 + -3) must fuse into 64");
  assert.equal(core.getMergeResult(-3, -1, "wildcard"), 0, "Wildcard (-3) must NOT merge with stone obstacle (-1)");
  const wildMat = [[512, -3, 0, 0], [2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const wildMove = core.moveMatrixPure(wildMat, 2, "wildcard");
  assert.equal(wildMove.moved, true);
  assert.equal(wildMove.grid[0][0], 1024, "Pure moveMatrixPure must fuse Wildcard (-3) into 512 -> 1024");
  const wildCapMat = [[1024, -3, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const wildCapMove = core.moveMatrixPure(wildCapMat, 2, "wildcard");
  assert.equal(wildCapMove.grid[0][0], 1024, "Pure moveMatrixPure must NOT fuse Wildcard (-3) into 1024");
  assert.equal(wildCapMove.grid[0][1], -3, "Wildcard (-3) must stop beside 1024 without merging");
  const wildAi = ai.findBestMoveWildcard([[512, -3, 2, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  assert.equal(wildAi.bestDir, 2, "Wildcard AI must slide Left (dir 2) to fuse ★ with 512 instead of 2");
  // v12.0/v14.0 Zero-Lag GPU guard: ensure no backdrop-filter blur or fixed body background causes compositor jank
  assert.ok(!appCss.includes("backdrop-filter:"), "CSS must not use expensive backdrop-filter blur on landing/modals");
  assert.ok(!appCss.includes("background-attachment: fixed"), "CSS must not use expensive background-attachment: fixed");
  // v11.8-v11.9 core/ai/avatar/sound regression guards
  assert.equal(core.getMergeResult(46368, 75025, "fibonacci"), 121393, "Extended Fibonacci merge beyond 46368 must work");
  assert.equal(core.decodeBoardPayload("!!!not-valid-base64!!!"), null, "Malformed board payload must safely return null");
  const fibHighMat = [[46368, 75025, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  assert.ok(ai.findBestMoveFibonacci(fibHighMat).bestDir >= 0, "ai.js extended Fibonacci must merge 46368+75025");
  assert.ok(avatarMod.AVATAR_PRESETS.every(p => p.labelEn), "All 12 avatar presets must have EN labelEn");
  const seMag = new soundMod.SoundEngine();
  seMag.playMagnet();
  // Static HTML hygiene guard: zero duplicate IDs and zero broken data-close targets
  const htmlMarkupOnly = html.slice(0, html.lastIndexOf("<script>"));
  const htmlIds = [...htmlMarkupOnly.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(htmlIds).size, htmlIds.length, "index.html must have zero duplicate static IDs");
  const staticIdSet = new Set(htmlIds);
  const brokenClose = [...htmlMarkupOnly.matchAll(/data-close="([^"]+)"/g)].map(m => m[1]).filter(id => !staticIdSet.has(id));
  assert.equal(brokenClose.length, 0, `Broken data-close targets: ${brokenClose.join(",")}`);
  assert.ok(questsMod.QUEST_POOL.length >= 12 && questsMod.QUEST_POOL.every(q => q.titleEn && q.descEn), "All 12 quests must have EN titleEn & descEn");
  assert.ok(questsMod.TITLE_CATALOG.every(t => t.nameEn), "All 12 titles must have EN nameEn");
  assert.equal(questsMod.getTitleName(questsMod.TITLE_MAP.legend_2048, "en"), "2048 Eternal");
  assert.ok(avatarMod.renderAvatarHtml("panda", 28, "en").includes('title="Panda"'), "v13.0 avatar tooltip must support EN");
  // v13.0 SoundEngine master volume & new synths + 3D Cube 2-ply + Wildcard twin-bonus bugfix verification
  const seV13 = new soundMod.SoundEngine();
  assert.equal(seV13.setVolume(0.4), 0.4);
  assert.equal(seV13.getVolume(), 0.4);
  seV13.playUndo();
  seV13.playShield();
  const c3Res = ai.findBestMoveCube3D([
    [[2, 4, 8], [16, 32, 64], [128, 256, 512]],
    [[2, 8, 16], [32, 64, 128], [256, 512, 1024]],
    [[4, 16, 32], [64, 128, 256], [512, 1024, 2048]]
  ]);
  assert.equal(c3Res.depth, 2, "v13.0 3D Cube AI must use 2-ply lookahead");
  const w32vs256 = ai.findBestMoveWildcard([[256, -3, 32, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  assert.equal(w32vs256.bestDir, 2, "v13.0 Wildcard AI must fuse ★ into 256 (Left) instead of falsely valuing ★+32 as twin-star");
  assert.ok(Object.keys(i18nMod.I18N_MAP.en).length >= 439, "v12.3 i18n dictionary must have 439+ keys");
  // v12.5-v13.1 24 Roguelike Relics, 12 Items, Anti-Snowball Balance Caps, Master Volume, Universal Wildcard AI & 12 Quests verification
  const relicIds = [...html.matchAll(/\{\s*id:\s*"([^"]+)",\s*title:/g)].map(m => m[1]);
  assert.ok(relicIds.length >= 24, `Expected 24+ Roguelike relics, got ${relicIds.length}`);
  assert.ok(html.includes('id="rogueUseShieldBtn"') && html.includes('id="rogueBagToggleBtn"') && html.includes('id="rogueRerollBtn"') && html.includes('function getSafeNextRogueMinSpawn(') && html.includes('function ascendRogueMinSpawn(') && html.includes('id: "fate_dice"') && html.includes('id: "phoenix_ember"') && html.includes('const ITEM_MAX_STACK = 2') && html.includes('const ITEM_MAX_TOTAL = 6') && html.includes('const ITEM_GLOBAL_COOLDOWN = 3') && html.includes('const ROGUE_MAX_SHIELDS = 3') && html.includes('function grantSmartItemSupply(') && html.includes('isProtectedKing') && html.includes('function checkPostMoveLockout(') && html.includes('function hasRescueItemsAvailable(') && html.includes('id="itemsGiveUpBtn"') && html.includes('STORAGE_BATTLE_RECORD') && html.includes('data-i18n="sc_skill"') && html.includes('id="replayBranchPlayBtn"') && html.includes('function branchPlayFromReplayFrame(') && html.includes('const canAbsorb = !(cur.value >= 64 && cur.value >= state.maxTile)') && !html.includes('["Up ↑", "Right →", "Down ↓", "Left ←"]') && html.includes('id: "rogue_lv5"') && html.includes('id: "items_escape"') && html.includes('id: "battle_win"') && html.includes('id: "arcade_explorer"') && html.includes('id="soundVolRange"') && html.includes('mat.flat().includes(-3)'), "v12.7-v13.1 guards must exist");
  assert.ok(html.includes('ALL_ITEM_KEYS = ["clear", "swap", "freeze", "double", "bomb", "clone", "halve", "shuffle", "purge", "upgrade_all", "wild_drop", "warp_merge"]') && html.includes('function pushItemUndoSnapshot()') && html.includes('function syncBestTileAfterItem()') && html.includes('id="cancelArmItemBtn"'), "v12.5 12-item engine, undo support & cancel button must exist");
  // Verify js/ai.js planBestItemAction plans new items (warp_merge, clone, halve, wild_drop) cleanly & respects v13.1 <=256 / <=512 caps
  const warpPlan = ai.planBestItemAction([[128, 2, 4, 8], [16, 32, 64, 16], [8, 4, 2, 128], [2, 8, 16, 4]], { warp_merge: 1 }, { cooldown: 0 });
  assert.equal(warpPlan && warpPlan.kind, "warp_merge", "AI item planner must trigger warp_merge on separated 128 pair");
  const warpCappedPlan = ai.planBestItemAction([[1024, 2, 4, 8], [16, 32, 64, 128], [256, 512, 2048, 1024], [4096, 8192, 0, 0]], { warp_merge: 1 }, { cooldown: 0 });
  assert.equal(warpCappedPlan, null, "v13.1 AI item planner must NOT warp_merge a 1024 pair (>512 cap)");
  const doubleCappedPlan = ai.planBestItemAction([[512, 1024, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], { double: 1 }, { cooldown: 0 });
  assert.equal(doubleCappedPlan, null, "v13.1 AI item planner must NOT double tiles > 256");
  const cloneCappedPlan = ai.planBestItemAction([[512, 0, 1024, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], { clone: 1 }, { cooldown: 0 });
  assert.equal(cloneCappedPlan, null, "v13.1 AI item planner must NOT clone tiles > 256");
  const wildDropPlan = ai.planBestItemAction([[256, 0, 2, 4], [8, 16, 32, 64], [4, 2, 8, 16], [2, 4, 2, 8]], { wild_drop: 1 }, { cooldown: 0 });
  assert.equal(wildDropPlan && wildDropPlan.kind, "wild_drop", "AI item planner must trigger wild_drop for eligible <=512 tile");
  const clonePlan = ai.planBestItemAction([[256, 0, 2, 4], [8, 16, 32, 64], [4, 2, 8, 16], [2, 4, 2, 8]], { clone: 1 }, { cooldown: 0 });
  assert.equal(clonePlan && clonePlan.kind, "clone", "AI item planner must trigger clone next to 256");
  const halvePlan = ai.planBestItemAction([[128, 64, 32, 16], [8, 4, 2, 8], [4, 2, 8, 4], [2, 4, 2, 8]], { halve: 1 }, { cooldown: 0, forceRescue: true });
  assert.equal(halvePlan && halvePlan.kind, "halve", "AI item planner must trigger halve to rescue deadlock");
  assert.ok(html.includes('function spawnEnergyBeam(') && html.includes('function spawnTilePopup(') && html.includes('function spawnTileBurst(') && html.includes('id="fxLevelSelect"') && combined.includes('tileLusterSweep') && combined.includes('background-color: var(--t2-bg)'), "v12.6 Canvas VFX beams/popups/bursts, FX level selector & 3D tile specular craft must exist");
  assert.ok(html.includes('isItemAction: true') && html.includes('!prev.isItemAction') && html.includes('if (!hasAnyMoves()) checkPostMoveLockout(false);') && html.includes('const itemHotkeyMap') && html.includes('function checkPersonalBestBreakthrough(') && html.includes('合块率') && html.includes('data-i18n="sc_items"') && html.includes('isExtraUndo: true') && html.includes('id: "pz_blackhole_sweep"') && html.includes('id: "pz_wildcard_finale"') && html.includes('function renderMiniSaveThumbHtml(') && html.includes('function formatSaveTimeLabel(') && html.includes('id="wsSearchInput"') && html.includes('const canWild =') && html.includes('const cloneMode = rm.mode === "fibonacci"'), "v13.2-v13.4 feature & bug-fix guards must exist");
  const puzzleIds = [...html.matchAll(/id:\s*"pz_([^"]+)"/g)].map(m => m[1]);
  assert.ok(puzzleIds.length >= 8, `Expected 8+ official endgame puzzles, got ${puzzleIds.length}`);
  // 24-Language Internationalization (6 inline base + 18 lazy offline packs) + Capacitor Android Native App Bridge guards
  const expectedLangs = ["zh", "zh-TW", "en", "ja", "ko", "es"];
  const actualLangCodes = i18nMod.SUPPORTED_LANGS.map(x => x.code);
  assert.equal(actualLangCodes.length, 24, "SUPPORTED_LANGS must list all 24 languages");
  for (const lg of expectedLangs) {
    assert.ok(actualLangCodes.includes(lg), `SUPPORTED_LANGS missing base language: ${lg}`);
  }
  const baseKeys = Object.keys(i18nMod.I18N_MAP.en);
  assert.ok(baseKeys.length >= 472, "v13.9 i18n dictionary must have 472+ keys");
  for (const lg of expectedLangs) {
    const dict = i18nMod.I18N_MAP[lg];
    assert.ok(dict, `Missing i18n dictionary for ${lg}`);
    const missingFromDict = baseKeys.filter(k => !(k in dict));
    assert.equal(missingFromDict.length, 0, `Language ${lg} missing keys: ${missingFromDict.slice(0, 8).join(",")}`);
    const missingDom = i18nAttrs.filter(k => !(k in dict));
    assert.equal(missingDom.length, 0, `Language ${lg} missing DOM data-i18n keys: ${missingDom.slice(0, 8).join(",")}`);
  }
  assert.equal(i18nMod.normalizeLang("zh-Hant-TW"), "zh-TW");
  assert.equal(i18nMod.normalizeLang("zh-HK"), "zh-TW");
  assert.equal(i18nMod.normalizeLang("ja-JP"), "ja");
  assert.equal(i18nMod.normalizeLang("ko-KR"), "ko");
  assert.equal(i18nMod.normalizeLang("es-MX"), "es");
  assert.equal(i18nMod.isEnglishLike("ja"), true);
  assert.equal(i18nMod.isEnglishLike("ko"), true);
  assert.equal(i18nMod.isEnglishLike("es"), true);
  assert.equal(i18nMod.isEnglishLike("zh-TW"), false);
  assert.equal(questsMod.getTitleName(questsMod.TITLE_MAP.legend_2048, "ja"), "2048 Eternal");
  assert.ok(avatarMod.renderAvatarHtml("panda", 28, "ko").includes('title="Panda"'), "Non-ZH avatar tooltip must fall back to EN");
  const verManifest = JSON.parse(fs.readFileSync(new URL("../version.json", import.meta.url), "utf8"));
  assert.ok(html.includes('IS_CAPACITOR_APP') && html.includes(`NATIVE_APP_VERSION_CODE = ${verManifest.build}`) && html.includes('function resolveApiUrl(') && html.includes('function resolveDownloadUrl(') && html.includes('async function checkForAppUpdate(') && html.includes('id="appUpdateBanner"') && html.includes('id="homeAppUpdateBtn"') && html.includes('id="homeTipBtn"') && html.includes('id="tipModal"') && html.includes('id="tipTabWechat"') && html.includes('id="tipTabKofi"') && html.includes('id="tipTabPaypal"') && html.includes('/wechat-tip.jpg') && html.includes('https://ko-fi.com/newvirtunom') && html.includes('https://paypal.me/newvirtunom') && html.includes('resolveApiUrl("/api/live/push")') && html.includes('resolveApiUrl("/api/telemetry/event")') && html.includes('function isEnUi()') && !html.includes('currentLang === "en"'), "v13.5-v2.0.0 Capacitor bridge, in-app update checker, WeChat+Ko-fi+PayPal tip modal & 6-lang isEnUi() guards must exist");
  const projDir = path.dirname(htmlPath);
  assert.ok(fs.existsSync(path.join(projDir, "icon-192.png")) && fs.existsSync(path.join(projDir, "icon-512.png")) && fs.existsSync(path.join(projDir, "wechat-tip.jpg")) && fs.existsSync(path.join(projDir, "capacitor.config.json")), "v13.9 PNG app icons, WeChat tip QR & capacitor.config.json must exist");
  console.log(`[PASS] 23. v7.0-v13.9 Bug-Fix & Feature Guards + 6-Language i18n (${expectedLangs.join("/")} × ${baseKeys.length} keys, ${i18nAttrs.length} DOM bindings, 0 missing) + In-App Update & WeChat/Ko-fi/PayPal Tip`);

  // 24. v14.0 Release Readiness: 5-Module Guest-First IA, Web Worker AI Lab, Seeded UCB1-MCTS, Wilson CI, A11y, Pause, Security & Legal
  assert.ok(baseKeys.length >= 494, `Expected 494+ v14.0 i18n keys, got ${baseKeys.length}`);
  assert.ok(html.includes('<title>2048 Arena</title>'), "v14.0 brand title must be 2048 Arena");
  assert.ok(html.includes('<section class="view-section active" id="homeView">'), "v14.0 homeView must be guest-first default active view");
  assert.ok(html.includes('id="homeModuleNav"') && html.includes('id="modPanePlay"') && html.includes('id="modPaneCompete"') && html.includes('id="modPaneLab"') && html.includes('id="modPaneCommunity"') && html.includes('id="modPaneMe"'), "v14.0 5-module Home Lobby IA must exist");
  assert.ok(html.includes('id="pauseOverlay"') && html.includes('id="pauseGameBtn"') && html.includes('id="cbModeToggle"') && html.includes('value="0" data-i18n="animNone"') && html.includes('window.__handleAndroidBack') && html.includes('IS_PLAY_STORE_BUILD') && html.includes('STORAGE_SESSION_TOKEN') && html.includes('id="exportCloudDataBtn"') && html.includes('submitUgcReport') && html.includes('blockUserByName') && /new Worker\("\/js\/ai_worker\.js\?v=\d+"\)/.test(html) && html.includes('id="arenaChartWrap"') && html.includes('id="arenaExportCsvBtn"'), "v14.0-v1.1.0 UI, a11y, pause, auth, UGC & Web Worker AI Lab hooks must exist");
  // Seeded UCB1-MCTS reproducibility + Wilson CI correctness
  const sampleBoard = [[512, 256, 128, 64], [8, 16, 32, 64], [4, 2, 0, 0], [0, 0, 0, 0]];
  const m1 = ai.runMctsMove(sampleBoard, 10, 12, core.createSeededRng("ucb1-seed-42"));
  const m2 = ai.runMctsMove(sampleBoard, 10, 12, core.createSeededRng("ucb1-seed-42"));
  assert.equal(m1.bestDir, m2.bestDir, "Seeded UCB1-MCTS must be 100% deterministic for identical seed");
  const ci = ai.computeWilsonCI(30, 40);
  assert.equal(ci.rate, 75);
  assert.ok(ci.low >= 58 && ci.low <= 62 && ci.high >= 85 && ci.high <= 88, `Unexpected Wilson CI: ${JSON.stringify(ci)}`);
  const workerSrc = fs.readFileSync(path.join(projDir, "js", "ai_worker.js"), "utf8");
  new Function(workerSrc);
  for (const rel of ["css/app.css", "js/ai_worker.js", "privacy.html", "terms.html", "LICENSE", "scripts/backup_data.py", "docs/GOOGLE_PLAY_CHECKLIST.md", "docs/OPERATIONS_AND_ROLLBACK.md"]) {
    assert.ok(fs.existsSync(path.join(projDir, rel)), `Missing v14.0 deliverable file: ${rel}`);
  }
  console.log("[PASS] 24. v14.0 5-Module IA, External CSS, Seeded UCB1-MCTS, Wilson CI, Web Worker, A11y, Pause, UGC & Legal verified");

  // 25. v14.1 Explainable AI Move Strategy, Worker Replay Analysis, Change Passphrase UI, PvP Casual/Ranked Elo & Multi-Platform Scripts
  assert.ok(baseKeys.length >= 511, `Expected 511+ v14.1 i18n keys, got ${baseKeys.length}`);
  const expMove = ai.explainMoveStrategy([[512, 256, 128, 64], [16, 16, 32, 64], [4, 2, 0, 0], [0, 0, 0, 0]], 2);
  assert.ok(expMove && expMove.keepsCorner === true && expMove.gained >= 32 && expMove.summaryZh.includes("角落") && expMove.summaryEn.includes("corner"), "explainMoveStrategy must articulate corner anchor & merge gain");
  assert.ok(workerSrc.includes("runReplayAnalyzeTask") && workerSrc.includes('msg.type === "replay_analyze"'), "js/ai_worker.js must handle off-main-thread replay_analyze");
  assert.ok(html.includes('id="profileChangePinBox"') && html.includes('id="changePinSubmitBtn"') && html.includes('id="pvpRankedToggle"') && html.includes('id="pvpEloRankList"') && html.includes('function renderReplayAnalysisResult(') && html.includes('explainMoveStrategy('), "v14.1 change-pin UI, PvP Elo board, replay sparkline & explainable hints must exist");
  const adminHtml = fs.readFileSync(path.join(projDir, "admin.html"), "utf8");
  assert.ok(adminHtml.includes('id="envSelect"') && adminHtml.includes("envBreakdown"), "admin.html must expose prod/dev telemetry filter");
  for (const rel of ["scripts/build_itch_bundle.mjs", "scripts/generate_store_assets.mjs"]) {
    assert.ok(fs.existsSync(path.join(projDir, rel)), `Missing v14.1 build/store script: ${rel}`);
  }
  console.log("[PASS] 25. v14.1 Explainable AI Hints, Worker Replay Post-Mortem, Change Passphrase, PvP Elo, Admin Env Filter & Store/itch.io Scripts verified");

  // 26. v15.0 Modern Geometric Art System: Procedural Infinite Tiles (16384+), 24 Relics, 12 Items, 18 Mode Emblems & Rank Crests
  const artMod = require("../js/art.js");
  assert.ok(baseKeys.length >= 531, `Expected 531+ v15.0 i18n keys (incl. AI Lab), got ${baseKeys.length}`);
  assert.equal(artMod.computeProceduralTileStyle(2).tier, 1);
  assert.equal(artMod.computeProceduralTileStyle(64).tier, 2);
  assert.equal(artMod.computeProceduralTileStyle(512).tier, 3);
  assert.equal(artMod.computeProceduralTileStyle(2048).tier, 4);
  const p16k = artMod.computeProceduralTileStyle(16384);
  const p32k = artMod.computeProceduralTileStyle(32768);
  const p65k = artMod.computeProceduralTileStyle(65536);
  const p131k = artMod.computeProceduralTileStyle(131072);
  assert.equal(p16k.tier, 5);
  assert.equal(p16k.isProcedural, true);
  assert.notEqual(p16k.bg1, p32k.bg1, "16384 and 32768 must generate distinct procedural palettes");
  assert.notEqual(p32k.bg1, p65k.bg1, "32768 and 65536 must generate distinct procedural palettes");
  assert.notEqual(p65k.pattern, p131k.pattern, "65536 and 131072 must generate distinct geometric patterns");
  for (const st of [p16k, p32k, p65k, p131k]) {
    assert.ok(st.contrast >= 7.0, `Procedural tile contrast must meet WCAG AAA (>=7.0), got ${st.contrast}`);
  }
  assert.equal(Object.keys(artMod.ROGUELIKE_RELIC_ART).length, 24, "All 24 Roguelike relics must have original SVG icons & rarity");
  assert.equal(Object.keys(artMod.ITEM_ART).length, 12, "All 12 tactical items must have original SVG icons");
  assert.ok(Object.keys(artMod.MODE_ART).length >= 24, "All 18 creative + core modes must have original emblems");
  assert.equal(artMod.RANK_CRESTS.length, 6, "All 6 player rank tiers must have geometric crests");
  assert.ok(artMod.getPodiumMedalSvg(1).includes("<svg") && artMod.getRankCrestSvg(5).includes("<svg"));
  assert.ok(/\/js\/art\.js\?v=\d+/.test(html) && combined.includes('--proc-svg') && combined.includes('rarity-mythic') && combined.includes('data-board-mode'));
  assert.ok(!combined.includes('backdrop-filter:'), "v15.0 CSS must preserve zero backdrop-filter rule");
  assert.ok(!combined.includes('background-attachment: fixed'), "v15.0 CSS must preserve zero background-attachment: fixed rule");
  console.log("[PASS] 26. v15.0 Modern Geometric Art System (Infinite 16384+ WCAG AAA Procedural Tiles, 24 Relics, 12 Items, 18 Mode Emblems, 6 Rank Crests & AI Lab 6-Lang i18n) verified");

  // 27. v16.0 Dedicated Ranked Hub, Rebalanced Roguelike, Explicit AI Assist Button + Master AI (TT) & Upgraded Auth Split/Recovery
  assert.ok(baseKeys.length >= 555, `Expected 555+ v16.0 i18n keys, got ${baseKeys.length}`);
  const masterSolver = new ai.SolverEngine();
  const masterRes = masterSolver.findBestMoveMaster([[512, 256, 128, 64], [16, 32, 64, 128], [8, 4, 2, 0], [2, 0, 0, 0]]);
  assert.ok(masterRes.bestDir >= 0 && masterRes.bestDir <= 3 && masterRes.depth >= 3 && Array.isArray(masterRes.dirScores), "Expectimax Master (TT) must return depth >= 3 & dirScores");
  const masterSel = ai.runSelectedAlgo([[256, 128, 64, 32], [8, 16, 32, 0], [4, 2, 0, 0], [0, 0, 0, 0]], "expectimax_master");
  assert.ok(masterSel.bestDir >= 0 && masterSel.depth >= 3, "runSelectedAlgo must dispatch expectimax_master");
  assert.ok(/\/js\/ai\.js\?v=\d+/.test(workerSrc) && workerSrc.includes('expectimax_master'), "js/ai_worker.js must import versioned scripts & support expectimax_master");
  assert.ok(html.includes('id="rankedView"') && html.includes('id="openRankedHubBtn"') && html.includes('id="rkStartClassicBtn"') && html.includes('id="rkStartDailyBtn"') && html.includes('id="rkStartBlitz60Btn"') && html.includes('id="rkStartSpeedBtn"') && html.includes('id="rkStartPvpBtn"') && html.includes('id="aiAssistBtn"') && html.includes('id="aiStopTargetSelect"') && html.includes('id="aiLiveDirBars"') && !html.includes('id="stealthDot1"') && html.includes('const ROGUE_MAX_MULT = 2.5') && html.includes('const ROGUE_MIN_MOVES_GAP = 15') && html.includes('roguePendingDraft') && html.includes('id="gateAuthModeSwitch"') && html.includes('id="modalAuthModeSwitch"') && html.includes('id="genRecoveryCodeBtn"') && html.includes('id="logoutAllDevicesBtn"') && html.includes('/api/profile/recover_pin'), "v16.0 Ranked Hub, AI button, Roguelike rebalance & Auth recovery hooks must exist");
  console.log("[PASS] 27. v16.0 Ranked Arena Hub, Rebalanced Roguelike (Raw Progress + 15-Move Gap), Explicit AI Button + TT Master Engine & Auth Split/Recovery verified");

  // 28. v16.1 Launch Hardening: DM/Profile Report+Block, Blocked Users Manager, Diagnostic Feedback, Like Persistence & SEO
  assert.ok(baseKeys.length >= 569, `Expected 569+ v16.1 i18n keys, got ${baseKeys.length}`);
  assert.ok(html.includes('id="dmReportBtn"') && html.includes('id="dmBlockBtn"') && html.includes('id="profileBlockedBox"') && html.includes('loadBlockedUsersManager') && html.includes('id="humanAttachDiag"') && html.includes('STORAGE_PLAZA_LIKED') && html.includes('property="og:image"') && html.includes('rel="canonical"'), "v16.1 community safety, unblock manager, diagnostic feedback & SEO meta must exist");
  assert.ok(fs.existsSync(path.join(projDir, "robots.txt")) && fs.existsSync(path.join(projDir, "sitemap.xml")), "robots.txt and sitemap.xml must exist");
  console.log("[PASS] 28. v16.1 Launch Hardening (DM/Profile Moderation, Blocked Users Unblock, Diagnostic Feedback, Like Anti-Spam & SEO) verified");

  // 29. Player Innovation Suite: Workshop Rule Mutators + Remix, Beam-Expectimax & Custom AI DNA + Evolution, Rich Seed Studio
  assert.ok(baseKeys.length >= 638, `Expected 638+ i18n keys with Innovation Suite, got ${baseKeys.length}`);
  const beamBoard = [[256, 128, 64, 32], [16, 16, 8, 4], [2, 0, 4, 2], [0, 0, 0, 0]];
  const beamRes = ai.runBeamSearchMove(beamBoard, 6, 4);
  assert.ok(beamRes && beamRes.bestDir >= 0 && beamRes.bestDir <= 3 && Array.isArray(beamRes.dirScores) && beamRes.nodes > 0, "runBeamSearchMove must return legal bestDir, dirScores & nodes");
  const beamSel = ai.runSelectedAlgo(beamBoard, "beam_search");
  assert.ok(beamSel.bestDir >= 0 && beamSel.bestDir <= 3, "runSelectedAlgo must dispatch beam_search");
  const dnaObj = { wEmpty: 145, wMono: 160, wSmooth: 85, wCorner: 180, wMerge: 115 };
  const dnaCode = ai.encodeAiDna(dnaObj);
  assert.equal(dnaCode, "DNA-145-160-85-180-115", "encodeAiDna must produce canonical code");
  assert.deepEqual(ai.decodeAiDna(dnaCode), dnaObj, "decodeAiDna must round-trip cleanly");
  assert.equal(ai.decodeAiDna("INVALID-DNA"), null, "decodeAiDna must reject malformed strings");
  const dnaRes = ai.runCustomDnaMove(beamBoard, dnaObj, 2);
  assert.ok(dnaRes && dnaRes.bestDir >= 0 && dnaRes.bestDir <= 3 && Array.isArray(dnaRes.dirScores), "runCustomDnaMove must return legal move & dirScores");
  const dnaSel = ai.runSelectedAlgo(beamBoard, "custom_dna", false, undefined, Math.random, dnaObj);
  assert.ok(dnaSel.bestDir >= 0 && dnaSel.bestDir <= 3, "runSelectedAlgo must dispatch custom_dna");
  assert.ok(workerSrc.includes("runEvolveDnaTask") && workerSrc.includes("runSeedAiTask") && workerSrc.includes('msg.type === "evolve_dna"') && workerSrc.includes('msg.type === "seed_ai"'), "js/ai_worker.js must handle evolve_dna & seed_ai tasks");
  assert.ok(html.includes('id="editorMutatorPanel"') && html.includes('id="edMutComboFree"') && html.includes('id="edMutRandomBtn"') && html.includes('data-ws-remix') && html.includes('id="labTabDna"') && html.includes('id="labPaneDna"') && html.includes('id="dnaEvolveBtn"') && html.includes('id="arenaChkBeam"') && html.includes('id="arenaChkCustomDna"') && html.includes('id="seedStudioModal"') && html.includes('id="openSeedStudioBtn"') && html.includes('id="seedPreviewBoard"') && html.includes('id="seedRunAiBtn"'), "All Workshop Mutator, AI DNA & Seed Studio UI hooks must exist");
  console.log("[PASS] 29. Player Innovation Suite (Workshop Rule Mutators + Remix, Beam-Expectimax + Custom AI DNA + Worker Evolution, Rich Seed Studio) verified");

  // 30. v17.0 Save Center Pro: 6 Manual Slots, Auto-Save Live Card, Lock Protection, Rename Notes, Seed/Mutator Fidelity, Cloud Sync & JSON I/O
  assert.ok(baseKeys.length >= 643, `Expected 643+ v17.0 i18n keys, got ${baseKeys.length}`);
  assert.ok(html.includes('const SAVE_SLOT_COUNT = 6') && html.includes('id="saveAutoCard"') && html.includes('id="saveQuickBtn"') && html.includes('id="saveCloudPushBtn"') && html.includes('id="saveCloudPullBtn"') && html.includes('id="saveExportAllBtn"') && html.includes('id="saveImportJsonBtn"') && html.includes('function sanitizeSaveSnapshotClient(') && html.includes('/api/saves/cloud') && html.includes('data-slot-lock') && html.includes('data-slot-rename') && html.includes('data-slot-export'), "v17.0 Save Center Pro hooks must exist");
  console.log("[PASS] 30. v17.0 Save Center Pro (6 Slots, Auto-Save Live Card, Lock, Rename, Cloud Sync & JSON I/O) verified");

  // 31. Universal Seed-Backed Spawning & SEQ- Spawn-Order Composer
  assert.ok(baseKeys.length >= 651, `Expected 651+ i18n keys with Universal Spawn Seeding, got ${baseKeys.length}`);
  const randSeed = core.generateRunSeed();
  assert.ok(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/.test(randSeed), `generateRunSeed format mismatch: ${randSeed}`);
  const encodedSeq = core.encodeSequenceSeed([4, 4, 2, 4, 2, 1], "DECK");
  assert.equal(encodedSeq, "SEQ-442421-DECK", "encodeSequenceSeed must preserve valid 1/2/4 digits & salt");
  const parsedSeq = core.parseSequenceSeed(encodedSeq);
  assert.ok(parsedSeq && parsedSeq.salt === "DECK" && JSON.stringify(parsedSeq.values) === JSON.stringify([4, 4, 2, 4, 2, 1]), "parseSequenceSeed must round-trip cleanly");
  assert.equal(core.parseSequenceSeed("GOLD-2048"), null, "parseSequenceSeed must return null for non-SEQ seeds");
  assert.equal(core.parseSequenceSeed("SEQ-999-BAD"), null, "parseSequenceSeed must reject invalid digits");
  const tracked1 = core.createTrackedSeededRng("SEQ-44242-DECK", 0);
  const seqOut = [0, 1, 2, 3, 4].map((idx) => tracked1.nextSpawnValue(idx, 0.1, false, 2));
  assert.deepEqual(seqOut, [4, 4, 2, 4, 2], "createTrackedSeededRng must obey SEQ- arranged spawn values exactly");
  assert.equal(tracked1.getCalls(), 5, "tracked RNG must count exact PRNG calls");
  const tracked2 = core.createTrackedSeededRng("SEQ-44242-DECK", tracked1.getCalls());
  assert.equal(tracked1(), tracked2(), "Restoring tracked RNG from initialCalls must resume exact same stream");
  const trackedFib = core.createTrackedSeededRng("SEQ-1211-FIB", 0);
  assert.deepEqual([0, 1, 2, 3].map((i) => trackedFib.nextSpawnValue(i, 0.1, true, 2)), [1, 2, 1, 1], "SEQ- seed must honor Fibonacci 1/2 spawn values");
  assert.ok(workerSrc.includes("createTrackedSeededRng") && workerSrc.includes("nextSpawnValue"), "js/ai_worker.js must use createTrackedSeededRng + nextSpawnValue for SEQ- parity");
  assert.ok(html.includes('id="runSeedPill"') && html.includes('id="pauseReplaySeedBtn"') && html.includes('id="overlayReplaySeedBtn"') && html.includes('id="seedSeqComposer"') && html.includes('id="seedLiveLogCard"') && html.includes('id="seqPackCurrentBtn"') && html.includes('function replayCurrentSeed('), "Universal Seed UI hooks (inline pill, Same-Seed Replay, Live Log, Sequence Composer) must exist");
  console.log("[PASS] 31. Universal Seed-Backed Spawning & SEQ- Spawn-Order Composer (PRNG Cursor Restore, SEQ Codec, Worker Parity & 651x6 i18n) verified");

  // 32. Google Play 2026 Production Readiness (API 36, Edge-to-Edge, Back Bridge, Offline Legal Docs, Monochrome Adaptive Icon & Policy Gates)
  const varsGradle = fs.readFileSync(path.join(projDir, "android", "variables.gradle"), "utf8");
  const manifestXml = fs.readFileSync(path.join(projDir, "android", "app", "src", "main", "AndroidManifest.xml"), "utf8");
  const mainActJava = fs.readFileSync(path.join(projDir, "android", "app", "src", "main", "java", "com", "newvirtunom", "arena2048", "MainActivity.java"), "utf8");
  const privHtml = fs.readFileSync(path.join(projDir, "privacy.html"), "utf8");
  const licHtml = fs.readFileSync(path.join(projDir, "license.html"), "utf8");
  const appGradle = fs.readFileSync(path.join(projDir, "android", "app", "build.gradle"), "utf8");
  assert.ok(varsGradle.includes("compileSdkVersion = 36") && varsGradle.includes("targetSdkVersion = 36"), "Android build MUST target API 36 (Android 16) for 2026 Google Play compliance");
  assert.ok(manifestXml.includes('android:allowBackup="false"') && manifestXml.includes('android:networkSecurityConfig="@xml/network_security_config"') && manifestXml.includes('android:enableOnBackInvokedCallback="true"') && manifestXml.includes('android:resizeableActivity="true"'), "AndroidManifest must enforce HTTPS-only networkSecurityConfig, allowBackup=false, predictive back & tablet resizability");
  const permMatches = manifestXml.match(/<uses-permission\b[^>]*>/g) || [];
  assert.equal(permMatches.length, 1, `AndroidManifest must declare ONLY 1 permission (INTERNET), found: ${permMatches.join(", ")}`);
  assert.ok(permMatches[0].includes("android.permission.INTERNET"), "Only permission must be INTERNET");
  assert.ok(fs.existsSync(path.join(projDir, "android", "app", "src", "main", "res", "xml", "network_security_config.xml")), "network_security_config.xml must exist");
  assert.ok(fs.existsSync(path.join(projDir, "android", "app", "src", "main", "res", "drawable", "ic_launcher_monochrome.xml")), "Android 13+ monochrome adaptive icon must exist");
  assert.ok(mainActJava.includes("SplashScreen.installSplashScreen") && mainActJava.includes("WindowCompat.setDecorFitsSystemWindows") && mainActJava.includes("MIXED_CONTENT_NEVER_ALLOW"), "MainActivity must configure SplashScreen, Edge-to-Edge WindowInsets & hardened WebView");
  assert.ok(appGradle.includes("enableSplit = false"), "AAB bundle must keep all 6 in-app languages unsplit");
  assert.ok(privHtml.includes('id="deletion"') && privHtml.includes("cloud_saves") && licHtml.includes("Gabriele Cirulli"), "Privacy Policy must expose #deletion anchor + cloud_saves disclosure and license.html must exist");
  assert.ok(html.includes('id="legalDocModal"') && html.includes('return "handled";') && html.includes('return "exit";') && html.includes("if (IS_PLAY_STORE_BUILD) return;"), "index.html must include offline legal reader modal, string-returning Back bridge & strict IS_PLAY_STORE_BUILD guards");
  console.log("[PASS] 32. Google Play 2026 Launch Readiness (API 36, Edge-to-Edge, Back Bridge, Offline Legal Reader, #deletion Policy & Monochrome Icon) verified");

  // 33. v1.1.0 Stable RC: 500-Board Property-Based Engine Invariants, Official Domain 2048arena.app, Permanent Package, Lifecycle Hooks & CI/Docs
  const propRng = core.createTrackedSeededRng("PROP-INVARIANT-110", 0);
  for (let trial = 0; trial < 500; trial++) {
    const N = trial % 3 === 0 ? 5 : 4;
    const mat = Array.from({ length: N }, () => Array.from({ length: N }, () => {
      const r = propRng();
      return r < 0.35 ? 0 : (1 << (1 + Math.floor(propRng() * 6)));
    }));
    const sumBefore = mat.flat().reduce((a, b) => a + b, 0);
    const countBefore = mat.flat().filter(v => v > 0).length;
    const dir = trial % 4;
    const res = core.moveMatrixPure(mat, dir, "normal");
    const sumAfter = res.grid.flat().reduce((a, b) => a + b, 0);
    const countAfter = res.grid.flat().filter(v => v > 0).length;
    assert.equal(sumAfter, sumBefore, `Tile sum conservation violated on trial ${trial}: ${sumBefore} -> ${sumAfter}`);
    assert.equal(countAfter, countBefore - res.comboMerges, `Tile count vs merge count invariant violated on trial ${trial}`);
    if (!res.moved) {
      assert.equal(res.gained, 0, "Unmoved board must gain 0 score");
      assert.deepEqual(res.grid, mat, "Unmoved board must remain identical");
    }
  }
  const capCfg = JSON.parse(fs.readFileSync(path.join(projDir, "capacitor.config.json"), "utf8"));
  const pkgJson = JSON.parse(fs.readFileSync(path.join(projDir, "package.json"), "utf8"));
  assert.equal(capCfg.appId, "com.newvirtunom.arena2048", "Capacitor appId must match permanent package com.newvirtunom.arena2048");
  assert.equal(pkgJson.version, verManifest.version, "package.json version must match version.json");
  assert.ok(appGradle.includes(`applicationId "${verManifest.packageId}"`) && appGradle.includes(`versionCode ${verManifest.build}`) && appGradle.includes(`versionName "${verManifest.version}"`), "build.gradle must match version.json");
  assert.ok(mainActJava.includes("window.__onAndroidPause") && mainActJava.includes("setSupportZoom(true)") && mainActJava.includes("setDisplayZoomControls(false)"), "MainActivity must hook onPause auto-save & enable WCAG 2.2 AA zoom without ugly overlay controls");
  assert.ok(html.includes('const NATIVE_API_ORIGIN = "https://2048arena.app"') && html.includes('window.__onAndroidPause') && html.includes('id="offlineStatusPill"') && html.includes('expectedUpdatedAt'), "index.html must wire 2048arena.app, lifecycle auto-pause, offline pill & cloud-save optimistic locking");
  assert.ok(baseKeys.length >= 670, `Expected 670+ 6-language i18n keys, got ${baseKeys.length}`);
  assert.ok(fs.existsSync(path.join(projDir, ".github", "workflows", "ci.yml")) && fs.existsSync(path.join(projDir, "CHANGELOG.md")) && fs.existsSync(path.join(projDir, "docs", "ARCHITECTURE.md")) && fs.existsSync(path.join(projDir, "docs", "SECURITY_AND_PRIVACY.md")) && fs.existsSync(path.join(projDir, "docs", "CLOSED_TESTING_PLAN.md")), "CI/CD workflow, CHANGELOG & full engineering docs must exist");
  console.log("[PASS] 33. v1.1.0 Stable RC (500-Board Property Invariants, 2048arena.app, com.newvirtunom.arena2048, Lifecycle/Offline/409 & CI/Docs) verified");

  // 34. Unified AI Support + Feedback Bot + Telegram Community Group (no live Human Support tab/polling)
  assert.ok(html.includes('id="commTgGroupLink"') && html.includes('id="unifiedFeedbackBox"') && html.includes('id="fbSubmitBtn"') && html.includes('/api/community/config'), "Unified support modal must include Telegram group banner, Bot feedback box & /api/community/config hydration");
  assert.ok(!html.includes('id="chatTabHuman"') && !html.includes('id="chatPaneHuman"') && !html.includes('id="feedbackModal"') && !html.includes('stopHumanSupportPolling'), "Legacy Human Support tab/polling and orphan #feedbackModal must be removed");
  assert.ok(baseKeys.length >= 676, `Expected 676+ 6-language i18n keys after community/bot merge, got ${baseKeys.length}`);
  assert.ok(fs.existsSync(path.join(projDir, "scripts", "pull_issues.py")), "scripts/pull_issues.py must exist");
  console.log("[PASS] 34. Unified AI Support + Telegram Community Group & Feedback Bot (0 Human Support polling, 676x6 i18n) verified");

  // 35. Friends/Account Unblock Audit & 7 Upgraded Arcade Modes (Gravity Flip, Mirror x1.6+Anchor, Fever Overdrive, Goal Sweep, BlackHole Supernova, Fog Torchlight, Gold Chain)
  assert.ok(html.includes('id="friendsTabBlocked"') && html.includes('id="friendsBlockedListWrap"') && html.includes('function syncDmBlockBtnUI()') && html.includes('function syncAuthModalAccountState()') && html.includes('clearAccountScopedCaches'), "Friends Blocked tab, live Block/Unblock toggle & account state cleanup must exist");
  assert.ok(!html.includes('fetch("/api/auth/logout"'), "Logout must use apiFetch (never raw fetch) so Capacitor Android revokes server sessions");
  assert.ok(html.includes('function triggerGravityManualFlip()') && html.includes('function triggerMirrorAnchor()') && html.includes('state.feverTier') && html.includes('state.goalStreak') && html.includes('state.bhMass') && html.includes('state.goldStreak') && html.includes('wasBlindFog'), "All 7 upgraded arcade mode active mechanics must exist");
  assert.ok(baseKeys.length >= 679, `Expected 679+ 6-language i18n keys, got ${baseKeys.length}`);
  console.log("[PASS] 35. Friends/Account Block-Unblock Audit & 7 Upgraded Arcade Modes (679x6 i18n, 0 missing) verified");

  // 36. Multi-Provider Auth (Email Password, 6-Digit Email OTP, Google Sign-In Web+Android Credential Manager & Identity Linking)
  assert.ok(html.includes('id="authChanEmailBtn"') && html.includes('id="authEmailPanel"') && html.includes('id="authGoogleBtn"') && html.includes('id="profileLinkedAuthBox"') && html.includes('window.__onNativeGoogleAuthResult') && html.includes('/api/auth/providers') && html.includes('/api/auth/google'), "Multi-provider auth UI & handlers must exist in index.html");
  assert.ok(mainActJava.includes("ArenaNativeAuth") && mainActJava.includes("CredentialManager") && mainActJava.includes("GetGoogleIdOption"), "MainActivity must bridge Android Credential Manager Google Sign-In");
  assert.ok(appGradle.includes("androidx.credentials:credentials") && appGradle.includes("googleid"), "build.gradle must declare AndroidX Credential Manager + Google ID");
  assert.ok(privHtml.includes("auth_identities"), "privacy.html must disclose linked email/Google identity deletion");
  assert.ok(baseKeys.length >= 697, `Expected 697+ 6-language i18n keys after multi-provider auth, got ${baseKeys.length}`);
  console.log("[PASS] 36. Multi-Provider Auth (Email Password/OTP, Google Web+Android Credential Manager, Account Linking & 697x6 i18n) verified");

  // 37. Full Ecosystem Upgrade: TD(0) N-Tuple Network, Search Tree/Heatmap, 16 Endgames, 4 Drills, 6 Wiki Chapters, Embed Widget & Chrome MV3 Extension
  const ntMod = require("../js/ntuple.js");
  const trMod = require("../js/training.js");
  const ecoJs = fs.readFileSync(path.join(projDir, "js", "ecosystem.js"), "utf8");
  const net = new ntMod.NTupleTDNetwork();
  const trainRes = net.trainEpisodes(35, 0.1, "unit-nt-seed");
  assert.equal(trainRes.episodes, 35, "N-Tuple TD must train 35 episodes cleanly");
  assert.ok(trainRes.bestTrainScore > 0 && trainRes.bestTrainTile >= 16, "N-Tuple TD must play real games and score");
  const ntMove = net.findBestMove([[512, 256, 128, 64], [8, 16, 32, 32], [4, 2, 0, 0], [0, 0, 0, 0]], true);
  assert.ok(ntMove.bestDir >= 0 && ntMove.bestDir <= 3, "N-Tuple 2-ply findBestMove must return a legal direction");
  const sparse = net.exportSparseWeights(400);
  const net2 = new ntMod.NTupleTDNetwork();
  assert.equal(net2.importSparseWeights(sparse), true, "N-Tuple sparse weights export/import round-trip must succeed");
  assert.equal(net2.episodes, 35);
  const treeExp = ntMod.buildSearchTreeExplanation([[512, 256, 128, 64], [8, 16, 32, 32], [4, 2, 0, 0], [0, 0, 0, 0]], ai);
  assert.ok(treeExp && treeExp.branches.length === 4 && treeExp.heatmap.cornerAnchored === true, "Search Tree & Structural Heatmap must evaluate board");
  const failDiag = ntMod.diagnoseFailureCauses([[2, 512, 4, 8], [16, 32, 64, 128], [8, 4, 2, 16], [32, 64, 128, 256]]);
  assert.ok(failDiag.causes.some(c => c.code === "corner_unanchored"), "Failure diagnostics must detect unanchored max tile");
  assert.ok(trMod.TIERED_ENDGAMES.length >= 20, "Must have 20+ verified tiered endgame challenges");
  assert.ok(trMod.SKILL_DRILLS.length >= 12, "Must have 12+ interactive skill drills");
  assert.equal(trMod.STRATEGY_WIKI.length, 6, "Must have 6 knowledge wiki chapters with playable boards");
  const grade = trMod.gradePlayerMove([[512, 256, 128, 64], [8, 16, 32, 32], [4, 2, 0, 0], [0, 0, 0, 0]], 2, ai, false);
  assert.ok(grade && ["optimal", "good", "inaccuracy", "blunder"].includes(grade.grade), "Drill move grader must return structured grade");
  assert.ok(ecoJs.includes("labTabNTuple") && ecoJs.includes("pvpSubTabTourn") && ecoJs.includes("friendsTabClubs") && ecoJs.includes("ecoRuleBuilderBox") && ecoJs.includes("academyModal"), "js/ecosystem.js must wire all unified hubs");
  assert.ok(fs.existsSync(path.join(projDir, "embed.html")), "embed.html widget must exist");
  const extMan = JSON.parse(fs.readFileSync(path.join(projDir, "chrome-extension", "manifest.json"), "utf8"));
  assert.equal(extMan.manifest_version, 3, "Chrome extension must be Manifest V3");
  assert.ok(fs.existsSync(path.join(projDir, "chrome-extension", "popup.html")) && fs.existsSync(path.join(projDir, "chrome-extension", "core.js")), "Chrome extension bundle must be complete");
  const swJs = fs.readFileSync(path.join(projDir, "sw.js"), "utf8");
  assert.ok(swJs.includes("/js/ntuple.js") && swJs.includes("/js/training.js") && swJs.includes("/js/ecosystem.js") && swJs.includes("/embed"), "sw.js must precache new ecosystem modules & embed widget");
  console.log("[PASS] 37. Full Ecosystem Upgrade (TD N-Tuple Learning AI, Tree/Heatmap, 20 Endgames, 12 Drills, Wiki, Embed & Chrome MV3 Extension) verified");

  // 38. Platform v2 Unified Composable Rule Engine, Compatibility Matrix & 7 Strategic Topologies
  const eng = require("../js/engine.js");
  assert.equal(eng.validateRuleSpec({ topology: "hex", moveRule: "slide" }).ok, false, "Hex + slide must be rejected");
  assert.equal(eng.validateRuleSpec({ topology: "toroidal", portalPairs: [[[0,0],[3,3]]] }).ok, false, "Toroidal + portal conflict must be rejected");
  assert.equal(eng.validateRuleSpec({ topology: "portal", portalPairs: [[[1,1],[1,1]]] }).ok, false, "Self-portal must be rejected");
  assert.equal(eng.validateRuleSpec({ spawnMode: "none", loseCondition: "speeddeath" }).ok, false, "Zero-spawn + speeddeath must be rejected");
  assert.equal(eng.validateRuleSpec({ spawnMode: "sequence", spawnSequence: [2,4], finiteSequence: true, sequenceRepeat: true }).ok, false, "finite + repeat conflict must be rejected");
  assert.equal(eng.validateRuleSpec({ boardSize: 4, boardMask: [[1,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]] }).ok, false, "Mask with <4 cells must be rejected");
  // Threes asymmetric 1+2=3 & step-1 movement & 3^rank scoring
  const thMove = eng.applyMove([[1, 2, 0, 3], [0, 0, 0, 3], [0, 0, 0, 0], [0, 0, 0, 0]], 2, { mode: "threes" });
  assert.equal(thMove.moved, true);
  assert.deepEqual(thMove.grid[0], [3, 0, 3, 0], "Threes must merge 1+2=3 and shift 3 by only 1 cell");
  assert.equal(eng.computeThreesTileScore(3), 3);
  assert.equal(eng.computeThreesTileScore(6), 9);
  assert.equal(eng.computeThreesTileScore(12), 27);
  // Hex 6-direction grid (19 playable cells on 5x5 rhombus + NE/SW axis merge)
  const hexGrid = eng.createEmptyGridFromSpec({ mode: "hex", boardSize: 5 });
  assert.equal(hexGrid.flat().filter(v => v === 0).length, 19, "5x5 Hex board must have 19 playable cells");
  hexGrid[2][2] = 4; hexGrid[1][3] = 4; // NE neighbor (-1, +1)
  const hexMv = eng.applyMove(hexGrid, 4, { mode: "hex", boardSize: 5 });
  assert.equal(hexMv.moved, true);
  assert.equal(hexMv.maxMerged, 8, "Hex NE (dir 4) must merge diagonal axial neighbors");
  // Toroidal wrap-around without infinite loops on sparse row
  const torEmpty = eng.applyMove([[0, 0, 0, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 3, { mode: "toroidal" });
  assert.equal(torEmpty.moved, true, "Toroidal single tile must wrap cleanly without infinite loop");
  const torMerge = eng.applyMove([[2, 0, 0, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 3, { mode: "toroidal" });
  assert.equal(torMerge.maxMerged, 4, "Toroidal wrap must merge tiles across boundary");
  // Portal wormhole teleport
  const portMv = eng.applyMove([[2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 3, { mode: "portal", portalPairs: [[[0, 3], [3, 0]]] });
  assert.equal(portMv.grid[3][3], 2, "Portal at (0,3)->(3,0) sliding Right must teleport tile to row 3 and continue to (3,3)");
  // Pure logic zero spawn & finite deck exhaustion
  const plSt = eng.createGameState({ mode: "pure_logic" }, "PL-1", [[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
  const plStep = eng.stepGameState(plSt, 2);
  assert.equal(plStep.spawn, null, "Pure-logic mode must spawn 0 tiles");
  assert.equal(plSt.grid.flat().filter(v => v > 0).length, 1);
  console.log("[PASS] 38. Unified Composable Rule Engine, Compatibility Matrix & 7 Strategic Topologies (Threes/Hex/Toroidal/Portal/Masked/PureLogic/Finite) verified");

  // 39. Versioned RunDescriptor v1 Deterministic Replay, Tamper Detection & Legacy Save Migration
  const st39 = eng.createGameState({ mode: "normal", boardSize: 4 }, "DESC-TEST-77");
  const evs39 = [];
  for (let i = 0; i < 30; i++) {
    const ld = eng.getLegalDirections(st39.grid, st39.spec);
    if (!ld.length) break;
    const d = ld[i % ld.length];
    eng.stepGameState(st39, d);
    evs39.push({ t: "move", d });
  }
  const desc39 = eng.finalizeRunDescriptor(eng.createRunDescriptor({ mode: "normal", boardSize: 4, seed: "DESC-TEST-77", events: evs39 }), st39);
  const rpOk = eng.replayRunDescriptor(desc39);
  assert.equal(rpOk.verified, true, "RunDescriptor must deterministically replay identically");
  assert.equal(rpOk.finalScore, st39.score);
  const tampered = Object.assign({}, desc39, { finalScore: desc39.finalScore + 4 });
  assert.equal(eng.replayRunDescriptor(tampered).verified, false, "Tampered RunDescriptor score must fail verification");
  assert.equal(eng.validateSnapshotIntegrity({ matrix: [[2, 99999999999999999, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] }).ok, false, "Corrupted tile value must be rejected");
  const mig = eng.migrateLegacySnapshot({ matrix: [[2, 4, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], score: 12, moves: 3 });
  assert.equal(mig.schemaVersion, 2);
  console.log("[PASS] 39. RunDescriptor v1 Deterministic Replay, Tamper Rejection & Legacy Snapshot Migration verified");

  // 40. IndexedDB Storage Layer (Fallback Mode): Strict Category Analytics, Pagination, Saves & Bookmarks
  const storageMod = require("../js/storage_idb.js");
  (async () => {
    await storageMod.idbClear("run_history");
    await storageMod.idbClear("saves");
    await storageMod.idbClear("seed_bookmarks");
    await storageMod.addRunHistory({ mode: "normal", size: 4, score: 18000, maxTile: 2048, moves: 900, merges: 500, category: "ranked", assistUsed: false, cornerPct: 92, monoAvg: 84 });
    await storageMod.addRunHistory({ mode: "normal", size: 4, score: 50000, maxTile: 4096, moves: 1200, merges: 700, category: "ranked", assistUsed: true }); // Must downgrade to 'assist'!
    await storageMod.addRunHistory({ mode: "normal", size: 4, score: 4200, maxTile: 512, moves: 300, merges: 180, category: "casual", assistUsed: false });
    const rankedOnly = await storageMod.computePersonalAnalytics({ category: "ranked" });
    assert.equal(rankedOnly.totalGames, 1, "Assisted run must NEVER pollute ranked analytics");
    assert.equal(rankedOnly.bestScore, 18000);
    const sav = await storageMod.saveLocalSnapshot({ matrix: [[16, 8, 4, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], score: 100, label: "Midgame Alpha", tags: ["snake"] });
    const dup = await storageMod.duplicateLocalSave(sav.id);
    assert.ok(dup && dup.id !== sav.id && dup.label.includes("Copy"), "Duplicate save must create distinct unlocked copy");
    const foundSaves = await storageMod.listLocalSaves({ query: "snake" });
    assert.ok(foundSaves.length >= 2, "Tag search must find matching saves");
    await storageMod.saveSeedBookmark({ seed: "GOLD-2048", mode: "normal", tags: ["featured"] });
    assert.equal((await storageMod.listSeedBookmarks({ query: "gold" })).length, 1);
    console.log("[PASS] 40. Scalable Storage Layer (Strict Ranked/Assist Isolation, Pagination, Save Search/Duplicate & Seed Bookmarks) verified");
  })();

  // 41. AI Capability Matrix, Multi-Mode Rule Solvers, Budgeted Search & 8-Feature DNA v2
  assert.equal(ai.checkAlgoCompatibility("expectimax_master", "threes", 4, false).supported, false);
  assert.equal(ai.checkAlgoCompatibility("expectimax_master", "threes", 4, false).recommended, "threes_2ply");
  assert.equal(ai.checkAlgoCompatibility("expectimax_master", "hex", 5, false).supported, false);
  assert.equal(ai.checkAlgoCompatibility("expectimax_master", "normal", 5, false).supported, false);
  assert.equal(ai.checkAlgoCompatibility("expectimax_master", "normal", 4, true).supported, false);
  assert.equal(ai.checkAlgoCompatibility("expectimax_master", "normal", 4, false).supported, true);
  assert.ok(ai.findBestMoveThrees([[1, 2, 3, 0], [0, 0, 3, 0], [0, 0, 0, 0], [0, 0, 0, 0]]).bestDir >= 0);
  assert.ok(ai.findBestMoveHex(hexGrid).bestDir >= 0);
  const budgeted = new ai.SolverEngine().findBestMove([[512, 256, 128, 64], [16, 32, 64, 64], [4, 2, 0, 0], [0, 0, 0, 0]], { maxNodes: 250, iterativeDeepening: true });
  assert.ok(budgeted.bestDir >= 0 && budgeted.nodes > 0 && budgeted.nodes <= 300, `Budgeted node cap exceeded: ${budgeted.nodes}`);
  const dnaCode2 = ai.encodeAiDnaV2({ wEmpty: 140, wMono: 120, wSmooth: 90, wCorner: 160, wMerge: 110, wSnake: 150, wEdge: 85, wIsolation: 130, lateEmptyBoost: 150, lateMonoBoost: 140 });
  const dec2 = ai.decodeAiDna(dnaCode2);
  assert.equal(dec2.wSnake, 150);
  assert.equal(dec2.lateEmptyBoost, 150);
  const sens = ai.analyzeDnaSensitivity(dec2, "sens-unit", 30, 80);
  assert.equal(sens.report.length, 8, "Sensitivity analysis must evaluate all 8 DNA features");
  console.log("[PASS] 41. AI Capability Matrix, Threes/Hex/RuleSpec Solvers, Budgeted Search & 8-Feature DNA v2 Sensitivity verified");

  // 42. N-Tuple RL v2 (TD(lambda), TC Learning, 2-Stage, Lossless Checksum Round-Trip & Official Pretrained Checkpoint)
  const netTc = new ntMod.NTupleTDNetwork({ arch: "standard_6x4", algo: "tc", stages: 2 });
  netTc.trainEpisodes(25, 0.2, "unit-tc-2stage");
  const bundle = netTc.exportLosslessBundle("test_tc_id", "Test TC");
  const probeRanks = new Uint8Array([10, 9, 8, 7, 3, 4, 5, 6, 2, 1, 0, 0, 0, 0, 0, 0]);
  const evalBefore = netTc.evaluateRanks(probeRanks);
  const netRestored = new ntMod.NTupleTDNetwork({ arch: "light_4x4", algo: "td0", stages: 1 });
  const impOk = netRestored.importLosslessBundle(bundle);
  assert.equal(impOk.ok, true, "Lossless N-Tuple import must succeed");
  assert.equal(netRestored.evaluateRanks(probeRanks), evalBefore, "Lossless restored N-Tuple must produce bit-identical evaluation");
  const tamperedBundle = Object.assign({}, bundle, { checksum: "deadbeef" });
  assert.equal(netRestored.importLosslessBundle(tamperedBundle).ok, false, "Tampered N-Tuple checksum must be rejected");
  const preData = require("../js/ntuple_pretrained.js");
  const preNet = new ntMod.NTupleTDNetwork({ arch: preData.arch, algo: preData.algo, stages: preData.stages });
  assert.equal(preNet.importSparseWeights(preData), true, "Official pre-trained N-Tuple bundle must load cleanly");
  const quickVal = preNet.evaluateValidation(["unit-val-1", "unit-val-2", "unit-val-3"], true, 2400);
  assert.ok(quickVal.avgScore >= 12000, `Pre-trained N-Tuple 2-ply validation avg too low: ${quickVal.avgScore}`);
  console.log(`[PASS] 42. N-Tuple RL v2 (TC/TD-lambda/2-Stage, Bit-Exact Lossless Checksum & Official Pretrained val avg=${quickVal.avgScore}) verified`);

  // 43. All 20 Endgames Verified Solvable (eg_a2 FIXED!) + 12 Curriculum Lessons + 12 Drills Settlement + Adaptive Plan
  const egAudit = trMod.verifyAllEndgames({ trials: 8 });
  assert.equal(egAudit.length, 20);
  for (const r of egAudit) {
    assert.equal(r.ok, true, `Endgame ${r.id} failed solvability check: ${JSON.stringify(r)}`);
  }
  // Replay reference solutions on all 4 deterministic pure-logic endgames to prove exactness
  for (const eg of trMod.TIERED_ENDGAMES.filter(x => x.kind === "deterministic")) {
    assert.ok(Array.isArray(eg.referenceSolution) && eg.referenceSolution.length > 0, `${eg.id} missing referenceSolution`);
    let g = eg.matrix.map(r => r.slice());
    for (const d of eg.referenceSolution) {
      const m = core.moveMatrixPure(g, d, "normal");
      assert.equal(m.moved, true, `${eg.id} reference move illegal`);
      g = m.grid;
    }
    assert.ok(Math.max(...g.flat()) >= eg.goal, `${eg.id} referenceSolution did not reach goal ${eg.goal}`);
  }
  assert.equal(trMod.STRATEGY_CURRICULUM.length, 12, "Must have 12 structured curriculum lessons");
  const dPass = trMod.evaluateDrillResult(trMod.SKILL_DRILLS[0], { moves: 12, maxTile: 256, cornerPct: 95, monoAvg: 82, blunders: 0 });
  assert.equal(dPass.passed, true);
  const dFail = trMod.evaluateDrillResult(trMod.SKILL_DRILLS[0], { moves: 12, maxTile: 256, cornerPct: 60, monoAvg: 82, blunders: 0 });
  assert.equal(dFail.passed, false, "Corner drill must fail if corner retention < 85%");
  const recs = trMod.recommendAdaptiveTraining([{ cornerPct: 50, monoAvg: 60, maxTile: 512, failureCause: "corner_unanchored" }], [{ grade: "blunder" }]);
  assert.ok(recs.some(r => r.weaknessCode === "corner_drift"), "Adaptive recommender must target corner drift");
  console.log("[PASS] 43. All 20 Endgames Solvability Verified (eg_a2 fixed, 4 deterministic BFS solutions proven), 12 Lessons, 12 Drills & Adaptive Plan verified");

  // 44. Roguelike Synergies/Conflicts/Balance Sim + Tactical Items Preview/Combos + WCAG Contrast/Colorblind Verifier
  const extMod = require("../js/modes_ext.js");
  assert.ok(extMod.evaluateRelicSynergies(["phoenix_shield", "phoenix_ember"]).some(s => s.id === "syn_immortal_flame"));
  assert.equal(extMod.hasRelicConflict(["free_spawn_all"], "infinite_undo"), true);
  for (const diff of ["standard", "ascension1", "ascension2"]) {
    const bal = extMod.simulateRoguelikeBalance(diff, 3, "unit-rogue");
    assert.equal(bal.capsRespected, true, `Roguelike ${diff} exceeded safety caps`);
  }
  assert.equal(extMod.previewItemAction([[512, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], "double", { r: 0, c: 0 }).valid, false, "Double preview must enforce <=256 cap");
  assert.equal(extMod.previewItemAction([[256, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], "double", { r: 0, c: 0 }).valid, true);
  assert.equal(extMod.detectItemCombo(["freeze", "shuffle"]).id, "cmb_lock_sort");
  const wcagBad = extMod.verifyThemeAccessibility({ 64: "#888888", 128: "#8a8880" });
  assert.equal(wcagBad.colorblindSafe, false, "Near-identical Deuteranopia pair must be flagged");
  const wcagBorderline = extMod.verifyThemeAccessibility({ 256: "#d55e00" });
  assert.equal(wcagBorderline.wcagAllPass, false, "Borderline #d55e00 (3.87:1) must be accurately flagged < WCAG AA 4.5:1");
  const wcagGood = extMod.verifyThemeAccessibility({ 64: "#0072b2", 256: "#e69f00", 2048: "#111827" });
  assert.equal(wcagGood.wcagAllPass, true, "High-contrast Okabe-Ito palette (#0072b2/#e69f00/#111827) must pass WCAG AA");
  assert.equal(wcagGood.colorblindSafe, true, "High-contrast Okabe-Ito palette must be Deuteranopia distinguishable");
  console.log("[PASS] 44. Roguelike Synergies/Conflicts/Balance Sim, Item Previews/Combos & WCAG/Colorblind Verifier verified");

  // 45. Extended 256-Step SEQ Repeat/Combine Codec & Full 6-Language i18n Parity (HTML + ecosystem.js)
  const seqRep = core.repeatSequencePattern([2, 4, 2], 40, "REP1");
  const parsedRep = core.parseSequenceSeed(seqRep);
  assert.equal(parsedRep.values.length, 120, "Extended SEQ must support >64 up to 256 spawns");
  const seqComb = core.combineSequenceSeeds("SEQ-2244-A", "SEQ-4222-B", "CMB1");
  assert.deepEqual(core.parseSequenceSeed(seqComb).values, [2, 2, 4, 4, 4, 2, 2, 2]);
  const seqLoopRng = core.createTrackedSeededRng("SEQR-24-LOOP");
  assert.equal(seqLoopRng.nextSpawnValue(0), 2);
  assert.equal(seqLoopRng.nextSpawnValue(1), 4);
  assert.equal(seqLoopRng.nextSpawnValue(2), 2, "SEQR- must repeat cyclically");
  const ecoI18nAttrs = [...ecoJs.matchAll(/data-i18n(?:|-placeholder)="([^"]+)"/g)].map(m => m[1]);
  assert.ok(ecoI18nAttrs.length >= 30, `Expected 30+ data-i18n bindings in ecosystem.js, got ${ecoI18nAttrs.length}`);
  for (const lg of expectedLangs) {
    const dict = i18nMod.I18N_MAP[lg];
    const missEco = ecoI18nAttrs.filter(k => !(k in dict) || !String(dict[k]).trim());
    assert.equal(missEco.length, 0, `Lang ${lg} missing ecosystem.js i18n keys: ${missEco.join(",")}`);
  }
  assert.ok(Object.keys(i18nMod.I18N_MAP.en).length >= 779, `Expected 779+ 6-language i18n keys`);
  console.log(`[PASS] 45. Extended 256-Step SEQ Repeat/Combine & Full 6-Lang i18n (${Object.keys(i18nMod.I18N_MAP.en).length}x6 keys, ${ecoI18nAttrs.length} ecosystem DOM keys, 0 missing) verified`);

  // 46. Cross-Platform Module Hygiene, Zero Stale Cache-Bust & SW Precache Parity
  assert.ok(!html.includes("?v=181"), "index.html must have zero stale ?v=181 asset links");
  for (const modFile of ["js/engine.js", "js/storage_idb.js", "js/wasm_ai.js", "js/ntuple_pretrained.js", "js/modes_ext.js", "js/ecosystem.js", "js/ai_worker.js"]) {
    new Function(fs.readFileSync(path.join(projDir, modFile), "utf8"));
    assert.ok(swJs.includes(`/${modFile}`), `sw.js must precache /${modFile}`);
  }
  assert.ok(swJs.includes("/wasm/arena_engine.wasm") && swJs.includes("/wasm/arena_simd.wasm"), "sw.js must precache WASM binaries");
  console.log("[PASS] 46. Cross-Platform Module Hygiene, Zero Stale Cache-Bust & SW Precache Parity verified");

  // 47. Real WebAssembly Bitboard + SIMD v128 AI Engine Parity & Interactive 3D Orbit Cube Checks
  const wasmAi = require("../js/wasm_ai.js");
  const wInit = wasmAi.initSyncNode();
  assert.equal(wInit.ok, true, "WASM arena_engine.wasm must initialize synchronously in Node");
  assert.equal(wInit.simd, true, "WASM SIMD v128 arena_simd.wasm must validate and instantiate");
  const sampleGrid = [[2, 2, 4, 8], [16, 16, 0, 4], [0, 0, 2, 2], [64, 32, 16, 8]];
  for (let d = 0; d < 4; d++) {
    const wMv = wasmAi.moveGrid(sampleGrid, d);
    const jMv = core.moveMatrixPure(sampleGrid, d, "normal");
    assert.deepEqual(wMv.grid, jMv.grid, `WASM move dir=${d} must match JS moveMatrixPure bit-for-bit`);
    assert.equal(wMv.gained, jMv.gained, `WASM move_score dir=${d} must match JS gained`);
  }
  const wBest = wasmAi.findBestMove(sampleGrid, { master: true, depth: 2 });
  assert.ok(wBest && wBest.bestDir >= 0 && wBest.bestDir <= 3 && wBest.nodes > 0 && wBest.backend === "wasm", "WASM Expectimax must return legal direction & real node count");
  const dot = wasmAi.simdDot([1, 2, 3, 4, 5, 6, 7, 8], [2, 2, 2, 2, 1, 1, 1, 1]);
  assert.ok(Math.abs(dot - 46) < 1e-4, `WASM SIMD v128 dot must equal 46, got ${dot}`);
  assert.ok(html.includes("cube3dOrbitStage") && html.includes("cube3dPivot") && html.includes("cubeSpreadSlider"), "Interactive 3D free-drag perspective cube markup must exist in index.html");
  assert.ok(appCss.includes(".cube3d-orbit-stage") && appCss.includes("preserve-3d"), "3D perspective CSS transforms must exist in css/app.css");
  console.log(`[PASS] 47. WebAssembly Bitboard + SIMD v128 Engine (init=${wInit.initElapsedMs}ms, nodes=${wBest.nodes}) & Interactive 3D Orbit Cube verified`);

  // 48. Single-Source Version Manifest Parity & Engine State Hash + RNG Snapshot Restore
  assert.equal(verManifest.version, eng.ENGINE_VERSION);
  assert.ok(verManifest.build >= 300);
  const extManifest = JSON.parse(fs.readFileSync(path.join(projDir, "chrome-extension", "manifest.json"), "utf8"));
  assert.equal(extManifest.version, verManifest.version, "Chrome extension manifest version must match version.json");
  assert.ok(swJs.includes(`v${verManifest.version}-b${verManifest.build}`), "sw.js cache version must match version.json");
  assert.ok(Array.isArray(eng.RULE_EXECUTION_PIPELINE) && eng.RULE_EXECUTION_PIPELINE.length === 9);
  const st48 = eng.createGameState({ mode: "normal", boardSize: 4 }, "SNAP-48");
  eng.stepGameState(st48, 2);
  const h48a = eng.computeBoardHash(st48.grid, { score: st48.score, moves: st48.moves });
  const rngSnap = eng.exportRngSnapshot(st48);
  const st48b = eng.createGameState({ mode: "normal", boardSize: 4 }, "OTHER");
  eng.restoreRngSnapshot(st48b, rngSnap);
  assert.equal(st48.rng(), st48b.rng(), "Restored RNG snapshot must produce bit-exact identical next draw");
  assert.equal(h48a.length, 8, "Board state hash must be 8-hex FNV-1a");
  console.log(`[PASS] 48. v2.0.0 Single-Source Version Manifest (${verManifest.tag} b${verManifest.build}), Engine Pipeline & RNG Snapshot verified`);

  // 49. Replay Studio 2.0 (0.25x-8x, Score Curve SVG, AI Diff, Share Codec) & Offline Mutation Queue + Conflict Comparator
  const rpStudio = require("../js/replay_studio.js");
  assert.deepEqual(rpStudio.SPEEDS, [0.25, 0.5, 1, 2, 4, 8]);
  const tl49 = rpStudio.buildTimeline(desc39);
  assert.equal(tl49.ok, true);
  assert.equal(tl49.verifiedLocal, true);
  assert.ok(rpStudio.renderScoreCurveSvg(tl49.frames, 2).includes("<polyline"));
  const shareCd = rpStudio.encodeShareCode(desc39);
  const decoded49 = rpStudio.decodeShareCode(shareCd);
  assert.equal(decoded49.seed, desc39.seed);
  assert.equal(decoded49.events.length, desc39.events.length);
  const offSync = require("../js/offline_sync.js");
  const diff49 = offSync.compareSnapshots({ score: 9000, maxTile: 1024, moves: 400, updatedAt: 2000, matrix: sampleGrid }, { score: 4000, maxTile: 512, moves: 200, updatedAt: 1000, matrix: sampleGrid });
  assert.equal(diff49.recommended, "local");
  assert.equal(diff49.scoreDelta, 5000);
  await offSync.enqueueMutation("/api/cloud_saves", { slots: [] }, { kind: "save" });
  const flushRes = await offSync.flushQueue(async () => ({ status: 200 }));
  assert.equal(flushRes.flushed, 1);
  assert.equal(flushRes.remaining, 0);
  console.log("[PASS] 49. Replay Studio 2.0 (0.25x-8x/Curve/Share Codec) & Offline Mutation Queue + Conflict Comparator verified");

  // 50. Play Hub 7-Category Mode Registry (30+ Modes, Search, Compare, Local Recommender) & 5-Chapter 20-Stage Campaign
  const regMod = require("../js/modes_registry.js");
  assert.equal(regMod.CATEGORIES.length, 8, "Must have All + 7 Play categories");
  assert.ok(regMod.MODES.length >= 30, `Expected 30+ registered modes, got ${regMod.MODES.length}`);
  assert.ok(regMod.queryModes({ category: "puzzle" }).some((m) => m.id === "campaign"));
  assert.ok(regMod.compareModes("normal", "threes").rows.length === 6);
  assert.ok(regMod.recommendModesForPlayer([], []).length >= 3);
  const campMod = require("../js/campaign.js");
  assert.ok(campMod.CHAPTERS.length >= 6, "Campaign 4.0 must have 6 themed regions");
  assert.ok(campMod.ALL_LEVELS.length >= 24, "Campaign 4.0 must have 24 handcrafted stages");
  assert.equal(campMod.isLevelUnlocked("c1_1", {}), true);
  assert.equal(campMod.isLevelUnlocked("c1_2", {}), false);
  const c1Clear = campMod.evaluateLevelClear(campMod.ALL_LEVELS[0], { maxTile: 64, moves: 28, score: 500, empties: 7, inCorner: true });
  assert.equal(c1Clear.cleared, true);
  assert.equal(c1Clear.stars, 3, "Under par + bonus must award 3 stars");
  console.log(`[PASS] 50. Play Hub Registry (${regMod.MODES.length} modes) & 6-Region 24-Stage Campaign 4.0 Progression verified`);

  // 51. AI Coach 2.0 (4 Performance Profiles, 4-Dir Analysis, Post-Game Report) & Data Center 2.0 SVG Analytics
  const coachMod = require("../js/coach.js");
  assert.deepEqual(Object.keys(coachMod.PERFORMANCE_PROFILES), ["eco", "balanced", "performance", "research"]);
  const cRep = coachMod.analyzePositionForCoach(sampleGrid, { tier: "balanced" });
  assert.ok(cRep && cRep.recommendedDir >= 0 && cRep.candidates.length === 4 && cRep.epistemicDisclaimer.en.length > 20);
  const pgRep = coachMod.generatePostGameReport(tl49.frames, { cornerPct: 80, monoAvg: 75, maxTile: 128 });
  assert.ok(["S", "A", "B", "C", "D"].includes(pgRep.grade));
  const anMod = require("../js/analytics_charts.js");
  const sampleRuns = [
    { ts: 1000, mode: "normal", category: "ranked", assistUsed: false, score: 12000, maxTile: 1024, moves: 600, merges: 320, durationSec: 300, cornerPct: 90, monoAvg: 82 },
    { ts: 2000, mode: "normal", category: "ranked", assistUsed: false, score: 26000, maxTile: 2048, moves: 1100, merges: 610, durationSec: 520, cornerPct: 94, monoAvg: 86 },
    { ts: 3000, mode: "sandbox", category: "sandbox", assistUsed: true, score: 999999, maxTile: 16384, moves: 50, merges: 25, durationSec: 20 },
  ];
  const manDigest = anMod.computeFullDigest(sampleRuns, { category: "manual" });
  assert.equal(manDigest.totalGames, 2, "Manual digest must strictly exclude sandbox runs");
  assert.equal(manDigest.bestScore, 26000);
  assert.ok(anMod.renderTimeSeriesSvg(manDigest.scoreSeries).includes("<svg") && anMod.renderHistogramSvg(manDigest.histogram).includes("<svg"));
  assert.ok(anMod.exportRunsCsv(sampleRuns).includes("12000"));
  console.log("[PASS] 51. AI Coach 2.0 (4 Perf Tiers/Live+Post-Game) & Data Center 2.0 SVG Charts (Sandbox Isolated) verified");

  // 52. v2.0.0 Full 6-Language i18n Parity (HTML + ecosystem.js + evolution.js) & All 24 SW Precache Modules
  const evoJs = fs.readFileSync(path.join(projDir, "js", "evolution.js"), "utf8");
  const evoI18nAttrs = [...new Set([...evoJs.matchAll(/data-i18n(?:|-placeholder)="([^"]+)"/g)].map((m) => m[1]))];
  assert.ok(evoI18nAttrs.length >= 30, `Expected 30+ evolution.js data-i18n keys, got ${evoI18nAttrs.length}`);
  for (const lg of expectedLangs) {
    const dict = i18nMod.I18N_MAP[lg];
    const missEvo = evoI18nAttrs.filter((k) => !(k in dict) || !String(dict[k]).trim());
    assert.equal(missEvo.length, 0, `Lang ${lg} missing evolution.js i18n keys: ${missEvo.join(",")}`);
  }
  for (const mf of ["js/offline_sync.js", "js/modes_registry.js", "js/coach.js", "js/campaign.js", "js/replay_studio.js", "js/analytics_charts.js", "js/evolution.js"]) {
    new Function(fs.readFileSync(path.join(projDir, mf), "utf8"));
    assert.ok(swJs.includes(`/${mf}`), `sw.js must precache /${mf}`);
  }
  console.log(`[PASS] 52. v2.0.0 Full 6-Lang i18n (${Object.keys(i18nMod.I18N_MAP.en).length}x6 keys, ${evoI18nAttrs.length} evolution DOM keys, 0 missing) & SW Precache verified`);

  // 53. Phase 1 Classic 3.0 Core Engine (EventBus, InputBuffer, 11-Metric HUD, Ranked Assist Lock, Impossible-State, IDB v3)
  const bus53 = eng.createEventBus();
  let busHits = 0;
  const unsub53 = bus53.on("move", () => { busHits++; });
  bus53.once("move", () => { busHits += 10; });
  bus53.emit("move", {});
  bus53.emit("move", {});
  unsub53();
  bus53.emit("move", {});
  assert.equal(busHits, 12, `EventBus hit count mismatch: ${busHits}`);

  const buf53 = eng.createInputBuffer({ maxDepth: 4, minIntervalMs: 0 });
  const stBuf = eng.createGameState({ mode: "normal", boardSize: 4 }, "BUF-STRESS-53");
  for (let i = 0; i < 4; i++) buf53.enqueue(i, i * 20);
  const drained53 = buf53.drainAll((d) => eng.stepGameState(stBuf, d));
  assert.equal(drained53.length, 4, "InputBuffer must execute queued moves in exact FIFO order");
  assert.equal(buf53.pendingCount(), 0);

  const hud53 = eng.computeLiveHudTelemetry(sampleGrid, { score: 8500, bestScore: 10000, lastMergeGain: 64, noMergeStreak: 1, scoreCurve: [1000, 4000, 8500] });
  assert.ok(hud53 && hud53.emptyCount >= 0 && hud53.legalDirs.length > 0 && hud53.pbBreakthroughPct === 85 && hud53.cornerState && hud53.dangerLevel);
  const hudFree = eng.filterHudTelemetryForCompetitive(hud53, { density: "advanced", isRanked: false });
  const hudRanked = eng.filterHudTelemetryForCompetitive(hud53, { density: "advanced", isRanked: true });
  assert.ok(hudFree.legalDirs && hudFree.dangerLevel && hudFree.cornerState, "Free Advanced HUD must show tactical telemetry");
  assert.equal(hudRanked.legalDirs, undefined, "Ranked mode MUST strip legalDirs hint");
  assert.equal(hudRanked.dangerLevel, undefined, "Ranked mode MUST strip dangerLevel hint");
  assert.equal(hudRanked.cornerState, undefined, "Ranked mode MUST strip cornerState hint");
  assert.equal(hudRanked.restrictedTacticalHidden, true);

  assert.equal(eng.validateImpossibleState(sampleGrid, 1500, 80).valid, true);
  assert.equal(eng.validateImpossibleState([[3, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 10, 5).valid, false, "Non-power-of-2 tile must fail impossible-state check");
  assert.equal(eng.validateImpossibleState([[2048, 2048, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 50000, 3).valid, false, "Tile sum exceeding move bound must fail");
  assert.equal(eng.isLegacyReplayCompatible({ version: "1.1", frames: [{ grid: sampleGrid, score: 100 }] }).replayable, true);
  const idb53 = require("../js/storage_idb.js");
  assert.ok(idb53.DB_VERSION >= 3);
  assert.ok(idb53.STORES.includes("expedition_runs") && idb53.STORES.includes("skill_snapshots"));
  console.log("[PASS] 53. Classic 3.0 EventBus, InputBuffer, 11-Metric HUD + Ranked Lock, Impossible-State & IDB v3 verified");

  // 54. Phase 2 Expedition Flagship Roguelike (44 Relics, 6 Bosses, 8 Node Types, 6 Archetypes & Multi-Seed Balance Sim)
  const expMod = require("../js/expedition.js");
  assert.ok(expMod.EXPEDITION_RELICS.length >= 40, `Expected >=40 relics, got ${expMod.EXPEDITION_RELICS.length}`);
  assert.equal(expMod.EXPEDITION_BOSSES.length, 6);
  assert.equal(expMod.NODE_TYPES.length, 8);
  assert.equal(expMod.ARCHETYPES.length, 6);
  assert.equal(expMod.RARITIES.length, 5);
  assert.equal(expMod.canAcquireRelic(["rel_risk_glass_cannon"], "rel_space_citadel").ok, false, "Conflicting relics must be rejected");
  const eRun = expMod.createExpeditionRun({ seed: "EXP-UNIT-54", ascension: 0 });
  assert.equal(eRun.map.acts.length, 3);
  const firstNodes = expMod.getSelectableNodeIds(eRun);
  assert.ok(firstNodes.length >= 2, "Act 1 row 0 must offer branching choices");
  const entered = expMod.enterNode(eRun, firstNodes[0]);
  assert.equal(entered.ok, true);
  assert.equal(eRun.status, "encounter");
  const step54 = expMod.stepExpeditionMove(eRun, 2);
  assert.ok(step54 !== null);
  const bal54 = expMod.runExpeditionBalanceSuite({ seedsPerArchetype: 2, ascension: 0 });
  assert.equal(bal54.infiniteLoopDetected, false, "Zero infinite loops allowed in Expedition");
  assert.ok(bal54.totalSimulatedEncounters >= 12, `Expected >=12 simulated encounters, got ${bal54.totalSimulatedEncounters}`);
  assert.ok(bal54.dominanceRatio <= 3.0, `Dominance ratio too skewed: ${bal54.dominanceRatio}`);
  console.log(`[PASS] 54. Expedition 3.0 (${bal54.relicCount} Relics, ${bal54.bossCount} Bosses, ${bal54.totalSimulatedEncounters} sim encounters, dominanceRatio=${bal54.dominanceRatio}) verified`);

  // 55. Phase 4 AI Lab 3.0 (10-Algo Registry, Benchmark Studio 3.0 Pause/Resume/CI95/NPS, Multi-Algo Explainability, AI Tournament)
  const aiLab3 = require("../js/ai_lab_v3.js");
  assert.equal(aiLab3.AGENT_CATALOG.length, 10);
  const bm55 = aiLab3.createBenchmarkSession({ agents: ["greedy", "expectimax", "ntuple_td"], gamesPerAgent: 2, depth: 1, maxMoves: 80 });
  aiLab3.stepBenchmarkSession(bm55, 2);
  bm55.paused = true;
  const beforePause = bm55.cursor;
  aiLab3.stepBenchmarkSession(bm55, 2);
  assert.equal(bm55.cursor, beforePause, "Paused benchmark session must not advance");
  bm55.paused = false;
  while (bm55.cursor < bm55.queue.length) aiLab3.stepBenchmarkSession(bm55, 4);
  const bmSum = aiLab3.summarizeBenchmarkSession(bm55);
  assert.equal(bmSum.completed, 6);
  assert.ok(bmSum.byAgent.expectimax.meanScore > 0 && bmSum.byAgent.expectimax.ci95.length === 2 && bmSum.byAgent.expectimax.nps > 0);
  assert.ok(aiLab3.exportBenchmarkCsv(bm55).includes("expectimax"));
  const exp55 = aiLab3.explainBoardMultiAlgo(sampleGrid, { depth: 1 });
  assert.ok(exp55 && exp55.directions.length === 4 && exp55.epistemicDistinction.bfs_proven_optimal);
  const trn55 = aiLab3.runAiTournament({ agents: ["greedy", "expectimax", "ntuple_td"], format: "round_robin", seeds: ["T1", "T2"], maxMoves: 70 });
  assert.equal(trn55.humanLeaderboardIsolated, true);
  assert.equal(trn55.standings.length, 3);
  console.log(`[PASS] 55. AI Lab 3.0 (10 Agents, Benchmark Studio CI95/NPS, Explainability & AI League champ=${trn55.champion}) verified`);

  // 56. Phase 4 Replay Studio 3.0 (6-Tier Move Quality, Eval/Risk Curves, What-If, Key Clip) & Academy 3.0 (8-Dim Skill, Puzzle Rush 3.0)
  const st56 = eng.createGameState({ mode: "normal", boardSize: 4 }, "RP3-SEED-56");
  const evs56 = [];
  for (let i = 0; i < 12; i++) {
    const ld = eng.getLegalDirections(st56.grid, st56.spec);
    if (!ld.length) break;
    const d = ld[i % ld.length];
    eng.stepGameState(st56, d);
    evs56.push({ t: "move", d });
  }
  const desc56 = eng.finalizeRunDescriptor(eng.createRunDescriptor({ mode: "normal", boardSize: 4, seed: "RP3-SEED-56", events: evs56 }), st56);
  const tl56 = rpStudio.buildTimeline(desc56);
  const rp3 = rpStudio.analyzeFullReplayV3(tl56, { maxSamples: 12 });
  assert.ok(rp3 && rp3.totalChecked >= 4 && rp3.autoReport && rp3.evalCurve.length >= 2);
  assert.ok(rpStudio.renderEvalAndRiskCurvesSvg(rp3.evalCurve, rp3.riskCurve).includes("<svg"));
  const wi56 = rpStudio.simulateWhatIfBranch(sampleGrid, 2, 5);
  assert.equal(wi56.ok, true);
  assert.ok(rpStudio.encodeKeyClip(tl56, 0, 5).length > 4);

  const acad3 = require("../js/academy_v3.js");
  const skLow = acad3.computeEightDimSkillModel(sampleRuns.slice(0, 1));
  assert.equal(skLow.dimensions.length, 8);
  assert.equal(skLow.measuredCount, 0, "Fewer than 3 samples MUST report insufficient_data (no fake precision!)");
  const richRuns = Array.from({ length: 6 }, (_, i) => ({ ts: Date.now() - i * 86400000, mode: "normal", category: "ranked", assistUsed: false, score: 8000 + i * 2500, maxTile: i >= 3 ? 2048 : 512, moves: 420 + i * 60, merges: 230 + i * 35, durationSec: 210, cornerPct: 86 + i, monoAvg: 78 + i }));
  const skFull = acad3.computeEightDimSkillModel(richRuns, { trainingRecords: [{ kind: "endgame", solved: true }, { kind: "endgame", solved: true }, { kind: "endgame", solved: false }] });
  assert.equal(skFull.measuredCount, 8, "With >=3 real samples, all 8 skill dimensions must compute cleanly");
  const plan56 = acad3.buildPersonalizedTrainingPlan(skFull, rp3.autoReport.trainablePositions, []);
  assert.ok(plan56.recommendations.length >= 1);
  assert.equal(Object.keys(acad3.PUZZLE_RUSH_VARIANTS).length, 5);
  const pr3 = acad3.createPuzzleRushSession("timed_5m", { difficulty: "beginner" });
  assert.equal(pr3.secLeft, 300);
  acad3.stepPuzzleRush(pr3, 2);
  console.log(`[PASS] 56. Replay Studio 3.0 (6-Tier Quality/What-If) & Academy 3.0 (8-Dim Explainable Skill & 5-Mode Puzzle Rush) verified`);

  // 57. Phase 5 Workshop 3.0 (Declarative Safety Guard, AI Auto-Playtest, Remix) & Player Growth 3.0 (Strict Metric Separation)
  const ws3 = require("../js/workshop_v3.js");
  assert.equal(ws3.validateDeclarativeRule({ mode: "normal", x: "<script>alert(1)</script>" }).valid, false, "Unsafe script in rule must be blocked");
  const pt57 = ws3.autoPlaytestRuleSpec({ mode: "toroidal", topology: "toroidal", boardSize: 4, maxMoves: 40 }, { trials: 2 });
  assert.equal(pt57.ok, true);
  assert.equal(pt57.playable, true);
  const rmx57 = ws3.createRemixDraft({ id: "wr3_1", author: "Alice", title: "Wrap 4x4", ruleSpec: { topology: "toroidal" } }, "Bob");
  assert.equal(rmx57.parentId, "wr3_1");

  const gr3 = require("../js/growth_v3.js");
  const prof57 = gr3.buildUnifiedPlayerProfile({ runs: richRuns, expeditionRuns: [{ victory: true }], trainingRecords: [{ solved: true }], skillModel: skFull, achievementsCount: 14 });
  assert.equal(prof57.strictSeparationGuarantee, true);
  assert.ok(prof57.participation.xp > 0 && prof57.participation.level >= 1);
  assert.ok(prof57.modeMastery.length >= 1 && prof57.weeklyReport.gamesPlayed === 6);
  console.log(`[PASS] 57. Workshop 3.0 (Declarative Guard/AI Playtest avg=${pt57.avgScore}) & Growth 3.0 (Lv.${prof57.participation.level}, Strictly Separated) verified`);

  // 58. Phase 6 UI/UX 3.0 (All 6 New Modules Syntax, SW Precache Parity & 6-Language i18n Alignment)
  const m3Js = fs.readFileSync(path.join(projDir, "js", "mastery_ui.js"), "utf8");
  const m3Attrs = [...new Set([
    ...[...m3Js.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]).filter((k) => !k.includes("$")),
    "m3_exp_modal_title", "m3_lab_modal_title", "m3_rp3_modal_title", "m3_pr3_modal_title", "m3_growth_modal_title",
  ])];
  assert.ok(m3Attrs.length >= 12, `Expected >=12 mastery_ui.js data-i18n keys, got ${m3Attrs.length}`);
  for (const lg of expectedLangs) {
    const dict = i18nMod.I18N_MAP[lg];
    const missM3 = m3Attrs.filter((k) => !(k in dict) || !String(dict[k]).trim());
    assert.equal(missM3.length, 0, `Lang ${lg} missing mastery_ui.js i18n keys: ${missM3.join(",")}`);
  }
  assert.equal(i18nMod.I18N_MAP.en.m3_btn_expedition, "Start Expedition");
  assert.equal(i18nMod.I18N_MAP.zh.m3_btn_expedition, "开启远征");
  assert.equal(i18nMod.I18N_MAP.ja.m3_btn_expedition, "遠征を開始");
  assert.equal(i18nMod.I18N_MAP.ko.m3_btn_expedition, "원정 시작");
  assert.equal(i18nMod.I18N_MAP.es.m3_btn_expedition, "Iniciar Expedición");
  for (const mf of ["js/expedition.js", "js/ai_lab_v3.js", "js/academy_v3.js", "js/workshop_v3.js", "js/growth_v3.js", "js/mastery_ui.js"]) {
    new Function(fs.readFileSync(path.join(projDir, mf), "utf8"));
    assert.ok(swJs.includes(`/${mf}`), `sw.js must precache /${mf}`);
    assert.ok(html.includes(`/${mf}?v=${verManifest.assetRev}`), `index.html must load /${mf}?v=${verManifest.assetRev}`);
  }
  console.log(`[PASS] 58. v3.0.0 Full 6-Lang i18n (${Object.keys(i18nMod.I18N_MAP.en).length}x6 keys, ${m3Attrs.length} mastery_ui DOM keys, 0 missing) & SW Precache verified`);
}

console.log("ALL_ENGINE_TESTS_PASSED");
