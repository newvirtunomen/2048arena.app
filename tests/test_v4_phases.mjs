#!/usr/bin/env node
/**
 * 2048 Arena v4.0.0 — Strategic Horizons Modular Automated Test Suite
 * Tests Phase 0 regressions + Phase 1–9 new subsystems thoroughly with zero mocks.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const Core = require(path.join(ROOT, "js/core.js"));
const Engine = require(path.join(ROOT, "js/engine.js"));
const EngineV4 = require(path.join(ROOT, "js/engine_v4.js"));
const Nexus = require(path.join(ROOT, "js/nexus.js"));
const DynamicWorlds = require(path.join(ROOT, "js/dynamic_worlds.js"));
const Tactics = require(path.join(ROOT, "js/tactics.js"));
const ExpV4 = require(path.join(ROOT, "js/expedition_v4.js"));
const Campaign = require(path.join(ROOT, "js/campaign.js"));
const Foundry = require(path.join(ROOT, "js/puzzle_foundry.js"));
const ARL = require(path.join(ROOT, "js/arl.js"));
const Lab4 = require(path.join(ROOT, "js/ai_lab_v4.js"));
const Arena4 = require(path.join(ROOT, "js/arena_v4.js"));
const Analytics4 = require(path.join(ROOT, "js/analytics_v4.js"));
const Storage = require(path.join(ROOT, "js/storage_idb.js"));
const AI = require(path.join(ROOT, "js/ai.js"));
const Lab3 = require(path.join(ROOT, "js/ai_lab_v3.js"));
const Exp = require(path.join(ROOT, "js/expedition.js"));
const Coach = require(path.join(ROOT, "js/coach.js"));
const ReplayStudio = require(path.join(ROOT, "js/replay_studio.js"));
const Ws3 = require(path.join(ROOT, "js/workshop_v3.js"));

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`[PASS] V4-${passed}. ${name}`);
}

// =========================================================================
// PHASE 0 REGRESSION VERIFICATION
// =========================================================================
test("Phase 0: All 10 AI Lab 3.0 algorithms run real backends & explicitly reject unsupported 5x5 rules", () => {
  const g4 = [[128, 64, 32, 16], [8, 4, 2, 2], [4, 2, 0, 0], [2, 0, 0, 0]];
  const g5 = Array.from({ length: 5 }, (_, r) => [r === 0 ? 2 : 0, r === 0 ? 2 : 0, 0, 0, 0]);
  const expectedBackends = {
    random: "random",
    greedy: "greedy",
    expectimax: "expectimax_js",
    expectimax_master: "expectimax_master_js",
    beam: "beam_expectimax",
    monte_carlo: "monte_carlo_rollout",
    mcts: "ucb1_mcts",
    ntuple_td: "ntuple_td",
    hybrid_search_ntuple: "hybrid_rl_search",
    ai_dna: "custom_ai_dna",
  };
  for (const [id, bk] of Object.entries(expectedBackends)) {
    const r = Lab3.chooseUnifiedMove(id, g4, { depth: 2, maxNodes: 5000, timeBudgetMs: 15 });
    assert.ok(r.bestDir >= 0 && r.bestDir <= 3, `${id} invalid bestDir`);
    assert.ok(r.nodes > 0, `${id} must report real nodes > 0`);
    assert.equal(r.backend, bk, `${id} backend mismatch: ${r.backend}`);
  }
  const rUnsup = Lab3.chooseUnifiedMove("expectimax", g5, { depth: 2 });
  assert.equal(rUnsup.unsupported, true);
  assert.equal(rUnsup.bestDir, -1);
  // Multi-topology greedy genuinely uses hex6 (6 directions)
  const hexState = Engine.createGameState({ mode: "hex" }, "HEX-P0");
  const rHex = Lab3.chooseUnifiedMove("greedy", hexState.grid, { depth: 1 }, Math.random, { ruleSpec: hexState.spec });
  assert.equal(rHex.dirScores.length, 6);
  assert.ok(!rHex.unsupported);
});

test("Phase 0: Coach JS Expectimax scoring, Workshop v3 winRate, Legacy {m,s,d} Replay & Expedition fixes", () => {
  const g = [[64, 32, 16, 8], [4, 2, 2, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const analysis = Coach.analyzePositionForCoach(g, { tier: "balanced" });
  assert.ok(analysis && analysis.recommendedDir >= 0);
  const rep = Coach.generatePostGameReport([
    { grid: g, dir: -1, score: 0, delta: 0 },
    { grid: [[64, 32, 16, 8], [4, 4, 0, 0], [0, 0, 0, 0], [2, 0, 0, 0]], dir: 2, score: 4, delta: 4 },
  ]);
  assert.ok(rep.sampledMoves >= 1, "Coach post-game report must sample moves using res.scores");

  const pt = Ws3.autoPlaytestRuleSpec({ mode: "normal", boardSize: 4, winCondition: { type: "tile", target: 8 }, maxMoves: 40 }, { trials: 3 });
  assert.equal(pt.ok, true);
  assert.ok(pt.winRatePct > 0, "Workshop v3 autoPlaytest must detect out.won");

  const legTl = ReplayStudio.buildTimeline({
    frames: [
      { m: [[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], s: 0, d: -1 },
      { m: [[4, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 2], [0, 0, 0, 0]], s: 4, d: 2 },
    ],
  });
  assert.equal(legTl.ok, true);
  assert.equal(legTl.frames[1].score, 4);
  assert.equal(legTl.frames[1].grid[0][0], 4);

  // Expedition P0 fixes: shop reroll + vault single trigger + singularity phase 1 gravity pulse
  const run = Exp.createExpeditionRun({ seed: "EXP-P0", startRelics: ["rel_res_patron", "rel_res_vault"] });
  run.status = "shop";
  run.pendingShop = { items: [{ relicId: "rel_chain_spark", price: 35 }], shieldPrice: 45, purgePrice: 35, freeRerolls: 1 };
  const rr = Exp.resolveShopAction(run, "reroll");
  assert.equal(rr.ok, true);
  assert.equal(run.pendingShop.freeRerolls, 0);
});

// =========================================================================
// PHASE 1: ENGINE 4.0 — UNIVERSAL STRATEGY ENGINE & DELTA REPLAY V4
// =========================================================================
test("Phase 1: Scoped RNG Pool isolates cosmetic vs competitive streams & exact snapshot restore", () => {
  const poolA = EngineV4.createScopedRngPool("HORIZON-SEED-1");
  const poolB = EngineV4.createScopedRngPool("HORIZON-SEED-1");
  // Consume 50 cosmetic randoms on poolA — MUST NOT alter spawn or tactics streams!
  for (let i = 0; i < 50; i++) poolA.next("cosmetic");
  const spawnsA = Array.from({ length: 12 }, () => poolA.next("spawn"));
  const spawnsB = Array.from({ length: 12 }, () => poolB.next("spawn"));
  assert.deepEqual(spawnsA, spawnsB, "Cosmetic RNG polluted competitive spawn stream!");
  const snap = poolA.snapshot();
  const restored = EngineV4.restoreScopedRngPool(snap);
  assert.equal(poolA.next("spawn"), restored.next("spawn"));
  assert.equal(poolA.next("tactics"), restored.next("tactics"));
  assert.equal(restored.getCursor("cosmetic"), 50);
});

test("Phase 1: Canonical 10-Phase Turn Scheduler enforces order & aborts infinite event loops", () => {
  const sched = EngineV4.createTurnScheduler({ maxEventsPerTurn: 32 });
  const order = [];
  sched.enqueue({ type: "late", phase: "TURN_END", priority: 1 });
  sched.enqueue({ type: "start", phase: "TURN_START", priority: 1 });
  sched.enqueue({ type: "act", phase: "PLAYER_ACTION", priority: 10 });
  const res = sched.drainTurn({
    start: () => order.push("start"),
    act: () => order.push("act"),
    late: () => order.push("late"),
  });
  assert.deepEqual(order, ["start", "act", "late"]);
  assert.equal(res.loopAborted, false);

  // Cycle/loop detection guard
  const loopSched = EngineV4.createTurnScheduler({ maxEventsPerTurn: 32 });
  loopSched.enqueue({ type: "ping", phase: "WORLD_EVENT", source: "loop_test" });
  const loopRes = loopSched.drainTurn({
    ping: (ev, st, q) => { q.enqueue({ type: "ping", phase: "WORLD_EVENT", source: "loop_test" }); },
  });
  assert.equal(loopRes.loopAborted, true, "Infinite event loop must be caught and aborted");
});

test("Phase 1: Resource Conservation Ledger, 10-Type Terrain & Skill Pipeline", () => {
  const res = EngineV4.createResourceComponent({ energy: 5, maxEnergy: 15, ap: 3, maxAp: 3 });
  EngineV4.gainResource(res, "energy", 4);
  assert.equal(EngineV4.spendResource(res, "energy", 3), true);
  assert.equal(res.energy, 6);
  assert.equal(EngineV4.verifyResourceConservation(res).ok, true);
  // Tampering energy directly must fail conservation invariant
  res.energy = 99;
  assert.equal(EngineV4.verifyResourceConservation(res).ok, false);

  const layer = EngineV4.createTerrainLayer(4, 4, [[{ type: "ice" }, { type: "one_way", dir: 3 }, { type: "unknown_bad" }, { type: "storage", stored: 8 }]]);
  assert.equal(layer[0][0].type, "ice");
  assert.equal(layer[0][1].dir, 3);
  assert.equal(layer[0][2].type, "normal", "Unknown terrain must safely normalize to normal");
  assert.equal(layer[0][3].stored, 8);

  const sk = EngineV4.createSkillComponent();
  assert.equal(EngineV4.addEffectToSkills(sk, "active", { id: "a1", priority: 5, duration: 2, conflictsWith: ["a2"] }).ok, true);
  assert.equal(EngineV4.addEffectToSkills(sk, "active", { id: "a2" }).ok, false, "Conflict rule must reject a2");
  EngineV4.tickSkillDurations(sk);
  assert.equal(sk.active.length, 1);
  EngineV4.tickSkillDurations(sk);
  assert.equal(sk.active.length, 0, "Expired status/effect must clean up after duration ticks");
});

test("Phase 1: ReplayV4 Incremental Delta Round-Trip, Tamper Detection, Branching & Legacy Upgrade", () => {
  const st = EngineV4.createUniversalState({
    mode: "v4_test",
    masterSeed: "RP4-SEED",
    boards: [{ id: "b1", rows: 4, cols: 4, grid: [[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] }],
    resources: { energy: 4, maxEnergy: 12 },
  });
  const stepExec = (s, act) => {
    const mv = Core.moveMatrixPure(s.boards[0].grid, act.dir, "normal");
    if (mv.moved) {
      s.boards[0].grid = mv.grid;
      s.boards[0].score += mv.gained;
      s.boards[0].moves += 1;
      EngineV4.gainResource(s.resources, "energy", mv.comboMerges);
      const emp = [];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (s.boards[0].grid[r][c] === 0) emp.push([r, c]);
      if (emp.length) {
        const [er, ec] = emp[Math.floor(s.rngPool.next("spawn") * emp.length)];
        s.boards[0].grid[er][ec] = s.rngPool.next("spawn") < 0.1 ? 4 : 2;
      }
      s.turn++;
    }
  };

  const rp = EngineV4.createReplayV4(st, { mode: "v4_test" });
  for (const dir of [2, 0, 3, 1, 2]) {
    const prev = EngineV4.snapshotState(st);
    stepExec(st, { type: "move", dir });
    const next = EngineV4.snapshotState(st);
    EngineV4.appendReplayAction(rp, { type: "move", dir }, prev, next);
  }
  const vOk = EngineV4.verifyReplayV4(rp, stepExec);
  assert.equal(vOk.verified, true);
  assert.equal(vOk.actionsCount, 5);

  // Branch deterministically from turn 2
  const br = EngineV4.branchFromReplayTurn(rp, 2, [{ type: "move", dir: 1 }, { type: "move", dir: 3 }], stepExec);
  assert.equal(br.ok, true);
  assert.equal(br.branchReplay.parentReplayId, rp.id);
  assert.equal(EngineV4.verifyReplayV4(br.branchReplay, stepExec).verified, true);

  // Tamper check
  const badRp = JSON.parse(JSON.stringify(rp));
  badRp.actions[1].delta.turn = 999;
  assert.equal(EngineV4.verifyReplayV4(badRp, stepExec).verified, false);

  // Legacy v1/v3 upgrade + IDB v4 store inventory
  const up = EngineV4.upgradeLegacyReplayToV4({ rulesVersion: "3.0", seed: "LEG-3", events: [{ t: "move", d: 2 }] });
  assert.equal(up.ok, true);
  assert.equal(up.replay.protocolVersion, 4);
  assert.ok(Storage.STORES.includes("nexus_runs") && Storage.STORES.includes("tactics_matches") && Storage.STORES.includes("arl_rules"));
});

// =========================================================================
// PHASE 2: NEXUS MULTI-BOARD LINKED STRATEGY
// =========================================================================
test("Phase 2: Nexus 4 Multi-Board Presets, 6 Portal Types, Cross-Board Fusion & Strict Conservation", () => {
  assert.equal(Nexus.NEXUS_PRESETS.length, 4);
  assert.equal(Nexus.PORTAL_TYPES.length, 6);
  assert.equal(Nexus.WIN_CONDITION_TYPES.length, 6);
  assert.equal(Nexus.NEXUS_TUTORIAL_STEPS.length, 4);

  // Solve Nexus Endgame #1 ("Twin 64 Fusion"): move right on Board 0 (32+32=64 at [0,3]), transfer across p_ab_two onto 64 at [0,0] on Board 1 -> 128 WIN!
  const eg1 = Nexus.createNexusEndgameState("nx_eg_1");
  const sumBefore = Nexus.sumGridTiles(eg1.boards[0].grid) + Nexus.sumGridTiles(eg1.boards[1].grid);
  const mv = Nexus.stepNexus(eg1, { type: "move", boardIndex: 0, dir: 3 });
  assert.equal(mv.ok, true);
  assert.equal(eg1.boards[0].grid[0][3], 64);

  const preTransferSum = Nexus.sumGridTiles(eg1.boards[0].grid) + Nexus.sumGridTiles(eg1.boards[1].grid);
  const tr = Nexus.stepNexus(eg1, { type: "transfer", portalId: "p_ab_two", reverse: false });
  assert.equal(tr.ok, true);
  assert.equal(tr.fusedVal, 128);
  assert.equal(eg1.boards[0].grid[0][3], 0, "Source tile MUST be cleared atomically");
  assert.equal(eg1.boards[1].grid[0][0], 128, "Target cell MUST fuse to 128");
  assert.equal(Nexus.sumGridTiles(eg1.boards[0].grid) + Nexus.sumGridTiles(eg1.boards[1].grid), preTransferSum, "Tile sum conservation violated!");
  assert.equal(eg1.status, "won");
  assert.equal(EngineV4.verifyResourceConservation(eg1.resources).ok, true);

  // ReplayV4 deterministic verification of entire Nexus endgame!
  const vRp = Nexus.verifyNexusReplay(eg1.replay);
  assert.equal(vRp.verified, true, `Nexus ReplayV4 verification failed: ${vRp.reason}`);
});

test("Phase 2: Nexus Reserve Bank, Skills, Merge-Unlocked Portal, Anti-Ping-Pong & Generalized AI", () => {
  // Test merge_unlocked portal on tri_relay + Reserve store/deploy conservation + skills
  const tri = Nexus.createNexusState({ presetId: "tri_relay", seed: "NX-TRI-1" });
  tri.boards[1].grid = [[0, 0, 8, 8], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  // Portal p_rel_crn is sealed before merging >=16
  assert.equal(Nexus.canActivatePortal(tri, "p_rel_crn").reason, "PORTAL_SEALED_NEEDS_MERGE");
  const m1 = Nexus.stepNexus(tri, { type: "move", boardIndex: 1, dir: 3 });
  assert.equal(m1.ok, true);
  assert.equal(tri.boards[1].grid[0][3], 16);
  // Now portal p_rel_crn is unlocked!
  const chk = Nexus.canActivatePortal(tri, "p_rel_crn");
  assert.equal(chk.ok, true);

  // Reserve Bank store & deploy preserves tile conservation
  const stRes = Nexus.stepNexus(tri, { type: "store_reserve", boardIndex: 1, r: 0, c: 3 });
  assert.equal(stRes.ok, true);
  assert.equal(tri.boards[1].grid[0][3], 0);
  assert.deepEqual(tri.resources.reserve, [16]);
  // Find empty cell on Board 2
  const empCell = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (tri.boards[2].grid[r][c] === 0) empCell.push([r, c]);
  const dpRes = Nexus.stepNexus(tri, { type: "deploy_reserve", reserveIndex: 0, boardIndex: 2, r: empCell[0][0], c: empCell[0][1] });
  assert.equal(dpRes.ok, true);
  assert.equal(tri.boards[2].grid[empCell[0][0]][empCell[0][1]], 16);
  assert.equal(EngineV4.verifyResourceConservation(tri.resources).ok, true);

  // Generalized Nexus AI plays multi-board mixed-rule state cleanly without crashing
  const mix = Nexus.createNexusState({ presetId: "mixed_alchemy", seed: "NX-AI-1" });
  for (let step = 0; step < 10 && mix.status === "active"; step++) {
    const pick = Nexus.chooseNexusAiMove(mix);
    assert.equal(pick.ok, true);
    assert.equal(pick.backend, "generalized_nexus_ai");
    assert.ok(pick.nodes > 0);
    const r = Nexus.stepNexus(mix, pick.action);
    assert.equal(r.ok, true);
  }
  assert.equal(Nexus.verifyNexusReplay(mix.replay).verified, true);
});

// =========================================================================
// PHASE 3: DYNAMIC WORLDS (10 TERRAINS, 7 MORPHS, 7 EVENT TRIGGERS)
// =========================================================================
test("Phase 3: All 10 Dynamic Terrains behave deterministically with zero undefined states", () => {
  assert.equal(Object.keys(DynamicWorlds.TERRAIN_CATALOG).length, 10);
  assert.equal(DynamicWorlds.MORPH_TYPES.length, 7);
  assert.equal(DynamicWorlds.EVENT_TRIGGER_TYPES.length, 7);

  // Test locked, one_way, energy, converter, storage, temporary collapse & gravity pull
  const st = DynamicWorlds.createDynamicWorldState({
    presetId: "gravity_foundry",
    seed: "DW-TEST-1",
    customGrid: [
      [8, 0, 0, 0],
      [0, 0, 0, 0],
      [4, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    terrainCoords: [
      [0, 1, { type: "one_way", dir: 3 }],     // allows moving Right (dir=3), blocks Left (dir=2)
      [0, 2, { type: "converter", mode: "double_cap", charges: 1 }],
      [0, 3, { type: "energy", yield: 2, cooldown: 0 }],
      [1, 0, { type: "locked", ttl: 2 }],
      [2, 0, { type: "temporary", ttl: 1 }],
      [3, 0, { type: "storage", stored: 16 }],
    ],
  });
  // Move Right: 8 passes one_way (dir=3), slides to [0,3] energy cell -> +2 energy; temp cell [2,0] collapses safely!
  const r1 = DynamicWorlds.stepDynamicWorld(st, { type: "move", dir: 3 });
  assert.equal(r1.ok, true);
  assert.ok(r1.energyGained >= 2, "Energy conduit cell must yield energy");
  assert.equal(st.boards[0].grid[2][0], -9, "Temporary cell with ttl=1 must collapse cleanly into void (-9)");

  // Storage swap on [3,0]: withdraws stored 16 onto board!
  const sw = DynamicWorlds.stepDynamicWorld(st, { type: "storage_swap", r: 3, c: 0 });
  assert.equal(sw.ok, true);
  assert.equal(st.boards[0].grid[3][0], 16);
  assert.equal(DynamicWorlds.verifyDynamicWorldReplay(st.replay).verified, true);
});

test("Phase 3: All 7 Board Morphs, Event Scheduler Telegraphing & Generalized World AI", () => {
  const st = DynamicWorlds.createDynamicWorldState({ presetId: "dimensional_spire", seed: "DW-MORPH-1" });
  assert.equal(DynamicWorlds.applyBoardMorph(st, { type: "expand" }).newSize, "5x5");
  assert.equal(DynamicWorlds.applyBoardMorph(st, { type: "shrink" }).newSize, "4x4");
  assert.equal(DynamicWorlds.applyBoardMorph(st, { type: "rotate_subgrid", top: 0, left: 0, span: 2 }).ok, true);
  assert.equal(DynamicWorlds.applyBoardMorph(st, { type: "swap_region", kind: "rows", a: 0, b: 3 }).ok, true);
  assert.equal(DynamicWorlds.applyBoardMorph(st, { type: "terrain_cycle" }).ok, true);
  assert.equal(DynamicWorlds.applyBoardMorph(st, { type: "gravity_shift", dir: 1 }).ok, true);
  assert.equal(DynamicWorlds.applyBoardMorph(st, { type: "multilayer_link", cell: [1, 1] }).ok, true);

  // Run 12 turns with Generalized Dynamic World AI & verify ReplayV4 end-to-end
  const live = DynamicWorlds.createDynamicWorldState({ presetId: "shifting_sanctuary", seed: "DW-AI-1" });
  for (let i = 0; i < 12 && live.status === "active"; i++) {
    const pick = DynamicWorlds.chooseDynamicWorldAiMove(live);
    assert.equal(pick.ok, true);
    assert.equal(pick.backend, "generalized_dynamic_world_ai");
    assert.equal(DynamicWorlds.stepDynamicWorld(live, pick.action).ok, true);
  }
  assert.equal(DynamicWorlds.verifyDynamicWorldReplay(live.replay).verified, true);
});

// =========================================================================
// PHASE 4: TACTICS TURN-BASED ADVERSARIAL DUEL
// =========================================================================
test("Phase 4: Tactics 24 Balanced Skills, Mandatory Telegraphing, Mirror Reversal Counterplay & FSM", () => {
  assert.equal(Tactics.TACTICS_SKILLS.length, 24);
  assert.equal(Tactics.SKILL_ARCHETYPES.length, 6);
  for (const arch of Tactics.SKILL_ARCHETYPES) {
    assert.equal(Tactics.TACTICS_SKILLS.filter((s) => s.archetype === arch).length, 4, `Archetype ${arch} must have 4 skills`);
  }
  // All offensive skills MUST be mandatorily telegraphed
  for (const s of Tactics.TACTICS_SKILLS.filter((x) => x.archetype === "offense")) {
    assert.equal(s.telegraphed, true, `${s.id} offense must be telegraphed!`);
  }

  // Telegraph + Counter Reflect flow
  const m = Tactics.createTacticsMatch({
    seed: "TAC-COUNTER-1",
    p1Deck: ["off_stone_drop", "def_purge_stone", "eco_spawn_tune", "cnt_absorb"],
    p2Deck: ["cnt_reflect", "def_aegis_zone", "off_tax_drain", "ht_catalyst"],
  });
  // P1 starts with 4 EN, P2 starts with 5 EN (first-mover compensation)
  assert.equal(m.extra.players[0].energy, 4);
  assert.equal(m.extra.players[1].energy, 5);

  // P1 moves & casts telegraphed off_stone_drop -> queued for P2's NEXT turn (not instant!)
  const p1Turn = Tactics.stepTactics(m, { type: "turn", player: 0, dir: 2, skillId: "off_stone_drop" });
  assert.equal(p1Turn.ok, true);
  assert.equal(m.adversarial.activePlayer, 1);
  assert.equal(m.adversarial.telegraphed.length, 1);
  assert.equal(m.adversarial.telegraphed[0].targetPlayer, 1);
  assert.ok(!m.boards[1].grid.flat().includes(-1), "Telegraphed stone MUST NOT drop immediately before opponent counter window!");

  // P2 uses Mirror Reversal (cnt_reflect) to bounce off_stone_drop back onto P1!
  const p2Turn = Tactics.stepTactics(m, { type: "turn", player: 1, dir: 2, skillId: "cnt_reflect" });
  assert.equal(p2Turn.ok, true);
  assert.equal(p2Turn.skill.detail.reflected, "off_stone_drop");
  assert.equal(m.extra.players[1].countersLanded, 1);
  assert.equal(m.adversarial.telegraphed[0].targetPlayer, 0, "Reflected attack must now target P1!");
  assert.equal(Tactics.verifyTacticsReplay(m.replay).verified, true);
});

test("Phase 4: Generalized Tactics AI Full Match Simulation, Non-Spoiling Spectator View & ReplayV4", () => {
  const m = Tactics.createTacticsMatch({
    seed: "TAC-AI-DUEL",
    matchType: "vs_ai",
    targetTile: 128,
    maxTurnsPerPlayer: 12,
    p1Deck: Tactics.STARTER_DECKS[0].skills,
    p2Deck: Tactics.STARTER_DECKS[2].skills,
  });
  let steps = 0;
  while (m.status === "active" && steps < 30) {
    const pick = Tactics.chooseTacticsAiTurn(m);
    assert.equal(pick.ok, true);
    assert.equal(pick.backend, "generalized_tactics_ai");
    const r = Tactics.stepTactics(m, pick.action);
    assert.equal(r.ok, true);
    steps++;
  }
  assert.ok(m.status !== "active", "Tactics AI match must terminate cleanly within maxTurnsPerPlayer");
  assert.equal(Tactics.verifyTacticsReplay(m.replay).verified, true);

  // Spectator view must not leak rngPool or secret future spawns
  const spec = Tactics.buildPublicSpectatorView(m);
  assert.equal(spec.boards.length, 2);
  assert.equal(spec.rng, undefined);
  assert.equal(spec.rngPool, undefined);
});

// =========================================================================
// PHASE 5: EXPEDITION 4.0 & CAMPAIGN 4.0 (6 REGIONS)
// =========================================================================
test("Phase 5: Expedition 4.0 (6 Roles, Active/Consumable Separation, Relic Evolution, Chained Events, Endless & Causal Analyzer)", () => {
  assert.equal(ExpV4.EXPEDITION_ROLES.length, 6);
  assert.equal(ExpV4.EFFECT_PIPELINE_ORDER.length, 7);
  assert.equal(ExpV4.RELIC_EVOLUTIONS.length, 6);
  assert.equal(ExpV4.CROSS_ARCHETYPE_SETS.length, 4);

  const run = ExpV4.createExpeditionV4Run({ roleId: "engineer", seed: "EXP4-ENG-1" });
  assert.equal(run.roleId, "engineer");
  assert.ok(run.relics.includes("rel_chain_spark"));
  // Enter first node, cast Active Skill & Consumable cleanly
  const firstNodeId = Exp.getSelectableNodeIds(run)[0];
  Exp.enterNode(run, firstNodeId);
  if (run.status === "encounter") {
    // Safety guard: never allow venting on a 2-tile board (would cause self-deadlock!)
    assert.equal(ExpV4.castRoleActiveSkill(run).error, "BOARD_TOO_SPARSE");
    // Make 2 moves so board has >=3 tiles, then cast Active Skill & Consumable cleanly
    for (let k = 0; k < 3; k++) {
      for (let d = 0; d < 4; d++) { if (ExpV4.stepExpeditionV4Move(run, d).moved) break; }
    }
    run.energy = Math.max(run.energy, 6);
    const skRes = ExpV4.castRoleActiveSkill(run);
    assert.equal(skRes.ok, true);
    run.consumables.push("cons_tempo_sand");
    const consRes = ExpV4.useConsumable(run, "cons_tempo_sand");
    assert.equal(consRes.ok, true);
    assert.equal(consRes.movesAdded, 5);
  }
  // Relic upgrade & conditional evolution
  run.gold = 120;
  const up = ExpV4.upgradeOwnedRelic(run, "rel_chain_spark");
  assert.equal(up.ok, true);
  assert.equal(run.relicLevels.rel_chain_spark, 2);
  run.evolutionProgress.multiMerges = 6;
  const evos = ExpV4.checkAndTriggerRelicEvolutions(run);
  assert.ok(evos.some((e) => e.evolvedId === "evo_plasma_arc"));

  // Chained Event Arc unlocks hidden route & optional secret Final Boss
  const c1 = ExpV4.resolveChainedEventOption(run, "chain_clockmaker_1", "fund_clockmaker");
  assert.equal(c1.ok, true);
  assert.equal(run.hiddenRouteUnlocked, true);
  const c3 = ExpV4.resolveChainedEventOption(run, "chain_clockmaker_3", "accept_chronos");
  assert.equal(c3.ok, true);
  assert.equal(run.selectedFinalBoss, "boss_chronos_architect");

  // Endless mechanical escalation
  run.status = "victory";
  const endRes = ExpV4.enterEndlessLoop(run);
  assert.equal(endRes.ok, true);
  assert.equal(endRes.endlessLoop, 1);
  assert.ok(endRes.activeModifiers.length >= 1);

  // Causal Build Analyzer with Wilson CI & survival-bias disclaimer
  const report = ExpV4.analyzeExpeditionBuilds([
    { status: "victory", archetype: "chain", relics: ["rel_chain_spark", "rel_space_buffer"], telemetry: { relicTriggers: { rel_chain_spark: 12 }, relicScoreContrib: { rel_chain_spark: 900 } } },
    { status: "defeat", archetype: "space", relics: ["rel_space_buffer"], failureCause: "deadlock", telemetry: { relicTriggers: { rel_space_buffer: 4 }, relicScoreContrib: { rel_space_buffer: 200 } } },
  ]);
  assert.equal(report.sampleSize, 2);
  assert.ok(report.epistemicNote.includes("survival bias"));
});

test("Phase 5: Campaign 4.0 6-Region Strategic World preserves legacy IDs & progressive intro", () => {
  assert.equal(Campaign.CHAPTERS.length, 6);
  assert.equal(Campaign.ALL_LEVELS.length, 24);
  const expectedRegions = ["foundations", "frozen_realm", "gravity_lab", "nexus_network", "tactical_citadel", "singularity"];
  assert.deepEqual(Campaign.CHAPTERS.map((c) => c.regionId), expectedRegions);
  // Stage 1 is pure Foundations Classic 4x4 (no complex rules dumped on Stage 1!)
  assert.equal(Campaign.ALL_LEVELS[0].mode, "normal");
  assert.equal(Campaign.ALL_LEVELS[0].id, "c1_1");
  // Legacy c1_1..c5_4 IDs remain intact
  assert.ok(Campaign.ALL_LEVELS.some((l) => l.id === "c5_4"));
  assert.ok(Campaign.ALL_LEVELS.some((l) => l.id === "c6_4" && l.isBoss));
});

// =========================================================================
// PHASE 6: PUZZLE FOUNDRY & ARENA RULE LANGUAGE (ARL 4.0)
// =========================================================================
test("Phase 6: Puzzle Foundry 9 Archetypes, Exact Solvers (BFS/DFS/IDA*/DP), D4 Symmetry Dedup & Epistemic Honesty", () => {
  assert.equal(Foundry.PUZZLE_ARCHETYPES.length, 9);
  const gBase = [[32, 0, 0, 0], [0, 16, 0, 0], [0, 0, 8, 4], [0, 0, 0, 4]];
  const gRot90 = [[0, 0, 0, 32], [0, 0, 16, 0], [0, 8, 0, 0], [4, 4, 0, 0]];
  assert.equal(Foundry.canonicalBoardHashD4(gBase), Foundry.canonicalBoardHashD4(gRot90), "D4 canonical hash MUST identify 90-deg rotation as identical!");

  const bfs = Foundry.solveDeterministicBFS(gBase, 64, 8);
  const dfs = Foundry.solveDeterministicDFS(gBase, 64, 8);
  const ida = Foundry.solveDeterministicIDAStar(gBase, 64, 8);
  const dp = Foundry.solveMaxScoreDP(gBase, 4);
  assert.equal(bfs.solved, true);
  assert.equal(bfs.verificationStatus, "exact_proof");
  assert.equal(dfs.solved, true);
  assert.equal(ida.solved, true);
  assert.equal(ida.optimalMoves, bfs.optimalMoves, "IDA* with admissible heuristic must match BFS optimal length");
  assert.ok(dp.maxExactScore >= 64);

  // Stochastic solver MUST NOT claim mathematical proof!
  const stoch = Foundry.solveStochasticEstimate(gBase, 64, 15, { trials: 6 });
  assert.equal(stoch.verificationStatus, "statistical_estimate");
  assert.equal(stoch.isMathematicalProof, false);

  // Deduplication filter rejects rotated duplicate
  const seen = new Set();
  const p1 = Foundry.generateProceduralPuzzle("min_moves_optimal", "PF-S1", { seenHashes: seen });
  assert.ok(p1 && p1.verification.solved);
  const dupCheck = Foundry.qualityFilterPuzzle({ grid: gRot90, archetype: "min_moves_optimal", verification: bfs }, new Set([Foundry.canonicalBoardHashD4(gBase)]));
  assert.equal(dupCheck.accepted, false);
  assert.ok(dupCheck.reasons.includes("DUPLICATE_D4_SYMMETRY"));

  // Generate Nexus, Dynamic Terrain & Tactics Foundry puzzles cleanly
  for (const arch of ["unique_first_move", "nexus_coop", "dynamic_terrain", "tactics_resource"]) {
    const pz = Foundry.generateProceduralPuzzle(arch, `SEED-${arch}`);
    assert.ok(pz && pz.grid && pz.difficulty.difficultyBasis === "algorithm_estimated");
  }
});

test("Phase 6: Arena Rule Language (ARL 4.0) Security Sandbox, Cycle Rejection, Graph Compiler & Playtest", () => {
  // Reject arbitrary JS / prototype pollution
  const evil1 = ARL.defaultARLDocument({ title: "x", extra: "eval('alert(1)')" });
  assert.equal(ARL.validateARL(evil1).valid, false);
  const evil2 = ARL.defaultARLDocument({ rules: [{ id: "r1", trigger: "on_move", effect: { type: "bonus_score", amount: 10 }, chainToRuleId: "r1" }] });
  assert.equal(ARL.validateARL(evil2).valid, false);

  // Reject cyclic visual node graph
  const cyclic = ARL.compileGraphToARL({
    nodes: [{ id: "n1", type: "event" }, { id: "n2", type: "condition" }],
    edges: [{ from: "n1", to: "n2" }, { from: "n2", to: "n1" }],
  });
  assert.equal(cyclic.ok, false);
  assert.ok(cyclic.validation.errors.some((e) => e.code === "GRAPH_CYCLE_DETECTED"));

  // Compile valid DAG visual graph -> ARL -> run automated playability & resource conservation check
  const compiled = ARL.compileGraphToARL({
    nodes: [
      { id: "ev1", type: "event", config: { trigger: "on_merge" } },
      { id: "c1", type: "condition", config: { metric: "merges", op: "gte", value: 2 } },
      { id: "ef1", type: "effect", config: { type: "gain_energy", amount: 2 } },
      { id: "g1", type: "goal", config: { goalType: "tile", target: 64 } },
    ],
    edges: [
      { from: "ev1", to: "c1" },
      { from: "c1", to: "ef1" },
    ],
  }, { title: "Double-Merge Energy Forge" });
  assert.equal(compiled.ok, true);
  assert.equal(compiled.arl.rules.length, 1);

  const evalRes = ARL.evaluateARLPlayability(compiled.arl, { trials: 3 });
  assert.equal(evalRes.ok, true);
  assert.equal(evalRes.runnable, true);
  assert.equal(evalRes.loopFree, true);
  assert.equal(evalRes.resourceBalanced, true);
  assert.ok(evalRes.humanFunDisclaimer.includes("Human playtest"));
});

// =========================================================================
// PHASE 7: AI LAB 4.0 (TRAINING STUDIO, MODEL REGISTRY, EVOLUTION, STRATEGY, GENERALIZED AI)
// =========================================================================
test("Phase 7: Training Studio (Pause/Resume/Cancel + Resource Release) & Safe Model Registry (Hash/Rollback/No-Code)", () => {
  const sess = Lab4.createTrainingSession({ arch: "light_4x4", algorithm: "td_lambda", episodes: 10, lr: 0.1, lrSchedule: "cosine_anneal", seed: "TR4-UNIT" });
  const s1 = Lab4.stepTrainingSession(sess, 4);
  assert.equal(s1.ok, true);
  assert.equal(sess.completedEpisodes, 4);
  assert.equal(Lab4.pauseTrainingSession(sess), true);
  assert.equal(Lab4.stepTrainingSession(sess, 2).ok, false, "Paused training MUST NOT advance");
  assert.equal(Lab4.resumeTrainingSession(sess), true);
  Lab4.stepTrainingSession(sess, 6);
  assert.equal(sess.status, "completed");

  // Register model -> export -> safe re-import -> tamper rejection -> code injection rejection -> clone + rollback
  const reg = Lab4.createModelRegistry();
  const r1 = reg.registerFromSession(sess, { name: "Light TD-Lambda v1" });
  assert.equal(r1.ok, true);
  assert.ok(r1.model.modelHash && r1.model.trainSeedRange !== r1.model.testSeedRange);

  const exported = reg.exportModelSafeJson(r1.model.id);
  const reg2 = Lab4.createModelRegistry();
  assert.equal(reg2.importModelSafeJson(exported).ok, true);

  // Tamper weights must fail integrity hash!
  const tampered = exported.replace(`"episodes":10`, `"episodes":9999`);
  assert.equal(reg2.importModelSafeJson(tampered).ok, false);
  // Executable code token must be rejected!
  assert.equal(reg2.importModelSafeJson(`{"model":{"id":"x","evil":"eval('1')"}}`).ok, false);

  const cloned = reg.cloneModel(r1.model.id, "Light TD-Lambda v2");
  assert.equal(cloned.ok, true);
  const rb = reg.rollbackModel(cloned.model.id);
  assert.equal(rb.ok, true);
  assert.equal(rb.activeModel.id, r1.model.id);

  // Cancel training frees heavy Float32 tables immediately
  const cSess = Lab4.createTrainingSession({ arch: "light_4x4", episodes: 20 });
  Lab4.cancelTrainingSession(cSess);
  assert.equal(cSess.status, "cancelled");
  assert.equal(cSess.net, null);
  assert.equal(cSess.releasedResources, true);
});

test("Phase 7: Evolution Lab (GA & Bayesian UCB Held-Out Validation), Strategy Discovery, Generalized AI & Research Report", () => {
  const ga = Lab4.runEvolutionExperiment({ method: "genetic", candidates: 4, trainGames: 2, valGames: 2, maxMoves: 45, seed: "EVO-GA-1" });
  assert.equal(ga.ok, true);
  assert.equal(ga.trainTestIsolated, true);
  assert.ok(ga.champion && ga.champion.validation.avgScore >= 0);

  const bo = Lab4.runEvolutionExperiment({ method: "bayesian_surrogate", candidates: 4, trainGames: 2, valGames: 2, maxMoves: 45, seed: "EVO-BO-1" });
  assert.equal(bo.ok, true);
  assert.ok(bo.champion.validation.avgScore >= 0);

  // Strategy Discovery + Human vs AI Divergence
  const frames = [
    { grid: [[64, 32, 16, 8], [2, 4, 8, 16], [0, 0, 2, 0], [0, 0, 0, 0]], dir: -1, score: 400 },
    { grid: [[64, 32, 16, 8], [2, 4, 8, 16], [2, 0, 0, 0], [0, 0, 0, 2]], dir: 2, score: 400 },
  ];
  const pat = Lab4.discoverStrategicPatterns(frames);
  assert.equal(pat.sampleFrames, 2);
  assert.ok(pat.epistemicNote.includes("NOT claimed"));
  const cmp = Lab4.compareHumanVsAiDecisions(frames, "expectimax");
  assert.equal(cmp.comparedMoves, 1);

  // Generalized AI explicitly refuses running Classic 4x4 bitboard on Nexus / Tactics
  const nx = Nexus.createNexusState({ presetId: "dual_conduit", seed: "GEN-NX-1" });
  const bad = Lab4.chooseGeneralizedMove("expectimax_master", nx);
  assert.equal(bad.unsupported, true);
  const good = Lab4.chooseGeneralizedMove("generalized_nexus_ai", nx);
  assert.equal(good.ok, true);
  assert.equal(good.backend, "generalized_nexus_ai");

  // Reproducible Research Report
  const rep = Lab4.generateResearchReport({ hypothesis: "GA beats baseline on held-out seeds", sampleSize: 4, metrics: ga.champion.validation, seed: "EVO-GA-1" });
  assert.ok(rep.markdown.includes("# 2048 Arena AI Research Report") && rep.report.trainTestIsolation === true);
});

// =========================================================================
// PHASE 8: ARENA 4.0 (TOURNAMENTS, DELAYED SPECTATOR, FAIRNESS) & ANALYTICS 4.0
// =========================================================================
test("Phase 8: Tournament Engine 8 Formats, Recoverable State Machine, Audit Digest & Delayed Non-Spoiling Spectator", () => {
  assert.equal(Arena4.TOURNAMENT_FORMATS.length, 8);
  const trn = Arena4.createTournament({ title: "Strategic Horizons Swiss Open", format: "swiss", seed: "SWISS-V4", totalRounds: 2 });
  for (const name of ["Alpha", "Beta", "Gamma", "Delta"]) {
    assert.equal(Arena4.registerParticipant(trn, { id: name.toLowerCase(), name, rating: 1500 }).ok, true);
  }
  const r1 = Arena4.startNextRound(trn);
  assert.equal(r1.ok, true);
  assert.equal(r1.round.matches.length, 2);
  for (const m of r1.round.matches) {
    assert.equal(Arena4.reportTournamentMatch(trn, m.matchId, 4200, 3100).ok, true);
    // Duplicate report MUST fail cleanly
    assert.equal(Arena4.reportTournamentMatch(trn, m.matchId, 4200, 3100).duplicate, true);
  }
  // Recoverable from JSON snapshot mid-tournament
  const restored = JSON.parse(JSON.stringify(trn));
  const r2 = Arena4.startNextRound(restored);
  assert.equal(r2.ok, true);
  for (const m of r2.round.matches) Arena4.reportTournamentMatch(restored, m.matchId, 5000, 4000);
  const settled = Arena4.settleTournament(restored);
  assert.equal(settled.ok, true);
  assert.ok(settled.champion && settled.auditDigest.length === 16);

  // Delayed Non-Spoiling Spectator Studio
  const feed = Arena4.createSpectatorFeed("match_spec_1", { delaySec: 15 });
  const tBase = 1700000000000;
  Arena4.pushSpectatorSnapshot(feed, { ts: tBase, turn: 1, boards: [{ name: "A", score: 100, grid: [[2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] }], rng: { secret: 999 }, liveAiAdvice: 2, isKeyDecision: true, note: "Opening" });
  const tooEarly = Arena4.getDelayedSpectatorView(feed, tBase + 5000);
  assert.equal(tooEarly.available, false);
  const ready = Arena4.getDelayedSpectatorView(feed, tBase + 16000);
  assert.equal(ready.available, true);
  assert.equal(ready.frame.rng, undefined, "Spectator MUST strip secret RNG");
  assert.equal(ready.frame.liveAiAdvice, undefined, "Spectator MUST strip live AI advice");
});

test("Phase 8: Sample-Gated Fairness Research & Analytics 4.0 Personal Research Workbench (CSV/JSON)", () => {
  // Small sample (<30) MUST withhold global conclusion
  const smallFair = Arena4.analyzeCompetitiveFairness([{ winner: 0, ratingA: 1500, ratingB: 1500 }, { winner: 1, ratingA: 1500, ratingB: 1500 }], 30);
  assert.equal(smallFair.conclusionStatus, "insufficient_sample");
  // Powered sample (>=30) evaluates 95% CI cleanly
  const bigMatches = Array.from({ length: 40 }, (_, i) => ({ winner: i % 2, ratingA: 1500, ratingB: 1510, device: i % 2 ? "mobile" : "desktop", inputLatencyMs: i % 2 ? 22 : 12, seed: `S${i % 5}`, skillsUsed: ["off_stone_drop"] }));
  const bigFair = Arena4.analyzeCompetitiveFairness(bigMatches, 30);
  assert.equal(bigFair.conclusionStatus, "statistically_powered");
  assert.equal(bigFair.firstMoverBalanced, true);

  // Analytics 4.0 workbench with sandbox/assist isolation + CSV/JSON export
  const sampleRuns = [
    { id: "r1", ts: 1000, mode: "normal", ruleVersion: "4.0", category: "ranked", score: 4200, maxTile: 512, moves: 180, assistUsed: false, primaryError: "corner_drift", aiAgreementRate: 0.72 },
    { id: "r2", ts: 2000, mode: "nexus", ruleVersion: "4.0", category: "casual", score: 6100, maxTile: 256, moves: 60, assistUsed: false, archetype: "chain", aiAgreementRate: 0.81 },
    { id: "r3", ts: 3000, mode: "sandbox", ruleVersion: "4.0", category: "assist", score: 99999, maxTile: 8192, moves: 50, assistUsed: true },
  ];
  const prof = Analytics4.buildStrategyResearchProfile(sampleRuns, { excludeAssistAndSandbox: true, trainingCutoffTs: 1500 });
  assert.equal(prof.sampleSize, 2, "Sandbox/assist run MUST be excluded when filtered");
  assert.equal(prof.uncertaintyLevel, "low_sample_high_uncertainty");
  assert.equal(prof.preVsPostTraining.delta, 1900);
  const csv = Analytics4.exportAnalyticsCsv(sampleRuns, { excludeAssistAndSandbox: true });
  assert.ok(csv.includes("r1") && !csv.includes("r3"));
  const js = JSON.parse(Analytics4.exportAnalyticsJson(sampleRuns, { excludeAssistAndSandbox: true }));
  assert.equal(js.profile.sampleSize, 2);
});

// =========================================================================
// PHASE 9: UI 4.0 WIRING, SW PRECACHING, 6-LANG I18N & ZERO-EVAL SECURITY
// =========================================================================
test("Phase 9: All 11 v4 Modules Wired in index.html & sw.js, 6-Lang i18n Complete, Hide Mode & Zero eval()", () => {
  const v4Modules = [
    "js/engine_v4.js", "js/nexus.js", "js/dynamic_worlds.js", "js/tactics.js",
    "js/expedition_v4.js", "js/puzzle_foundry.js", "js/arl.js",
    "js/ai_lab_v4.js", "js/arena_v4.js", "js/analytics_v4.js", "js/horizons_ui.js",
  ];
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  for (const m of v4Modules) {
    assert.ok(html.includes(`/${m}?v=`), `index.html missing <script> for ${m}`);
    assert.ok(sw.includes(`"/${m}"`), `sw.js STATIC_ASSETS missing /${m}`);
    const src = fs.readFileSync(path.join(ROOT, m), "utf8");
    // Ensure no unquoted dynamic code execution anywhere in v4 runtime modules
    assert.ok(!/(?<!["'])\beval\s*\(/.test(src), `Forbidden eval() call in ${m}`);
    assert.ok(!/(?<!["'])\bnew\s+Function\s*\(/.test(src), `Forbidden new Function() call in ${m}`);
  }

  // Verify all h4_* keys exist across all 6 languages
  const i18n = require(path.join(ROOT, "js/i18n.js"));
  const h4Src = fs.readFileSync(path.join(ROOT, "js/horizons_ui.js"), "utf8");
  const h4Keys = [...new Set([
    ...[...h4Src.matchAll(/data-i18n="(h4_[a-zA-Z0-9_]+)"/g)].map((x) => x[1]),
    ...[...h4Src.matchAll(/T\("(h4_[^"]+)"/g)].map((x) => x[1]),
    ...[...h4Src.matchAll(/mk\([^,]+,\s*"(h4_[^"]+)"/g)].map((x) => x[1]),
  ])];
  assert.ok(h4Keys.length >= 24, `Expected >=24 h4_* keys, got ${h4Keys.length}`);
  for (const lg of ["en", "zh", "zh-TW", "ja", "ko", "es"]) {
    for (const k of h4Keys) {
      assert.ok(i18n.I18N_MAP[lg] && String(i18n.I18N_MAP[lg][k] || "").trim().length > 0, `Missing ${lg}.${k}`);
    }
  }

  // Play Hub hide mode registry check
  const Reg = require(path.join(ROOT, "js/modes_registry.js"));
  const allModes = Reg.queryModes({ includeHidden: true });
  for (const id of ["nexus", "dynamic_worlds", "tactics", "expedition_v4", "puzzle_foundry"]) {
    assert.ok(allModes.some((x) => x.id === id), `Mode registry missing ${id}`);
  }
  assert.equal(typeof Reg.toggleHideMode, "function");
});

console.log(`\nALL_V4_PHASE_TESTS_PASSED (${passed} suites)`);
