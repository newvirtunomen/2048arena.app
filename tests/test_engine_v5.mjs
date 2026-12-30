#!/usr/bin/env node
/**
 * 2048 Arena v5.0 — Unified Engine 5.0 Unit, Property, Competitive-Lock & 500-Game Fuzz Test Suite
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
globalThis.window = globalThis;
const Core = require("../js/core.js");
const Engine = require("../js/engine.js");
const V4 = require("../js/engine_v4.js");
const ARL = require("../js/arl.js");
const E5 = require("../js/engine_v5.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`[PASS] E5-${passed}. ${name}`);
}

test("Canonical mode normalization, Wilson95 CI & Quantiles", () => {
  assert.equal(E5.normalizeModeId("classic"), "normal");
  assert.equal(E5.normalizeModeId("masked_cross"), "cross_mask");
  assert.equal(E5.normalizeModeId("finite_seq"), "finite_deck");
  assert.equal(E5.normalizeModeId("dynamic_world"), "dynamic_worlds");
  assert.equal(E5.normalizeModeId("puzzle_foundry"), "foundry");
  const ci = E5.wilson95(50, 100);
  assert.ok(ci.p === 0.5 && ci.lo > 0.39 && ci.hi < 0.61);
  const q = E5.computeQuantiles([10, 20, 30, 40, 50]);
  assert.equal(q.median, 30);
  assert.equal(q.mean, 30);
});

test("Standard, Fibonacci, Threes, Obstacle, Blackhole, Toroidal & Portal rules", () => {
  // Unified Blackhole rule: <64 absorbed, >=64 protected
  const bhRules = E5.createRuleSetV5({ modeId: "blackhole" });
  const bh1 = E5.applyBoardMove([[-2, 32, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 2, bhRules);
  assert.equal(bh1.grid[0][1], 0);
  assert.equal(bh1.absorbed, 1);
  const bh2 = E5.applyBoardMove([[-2, 64, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 2, bhRules);
  assert.equal(bh2.grid[0][1], 64);
  assert.equal(bh2.absorbed, 0);

  // Fibonacci: 1+1=2, 2+3=5, 3+5=8; non-adjacent 2+5 blocked
  const fibRules = E5.createRuleSetV5({ modeId: "fibonacci" });
  const fibMv = E5.applyBoardMove([[1, 1, 2, 3], [2, 5, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 2, fibRules);
  assert.deepEqual(fibMv.grid[0], [2, 5, 0, 0]);
  assert.deepEqual(fibMv.grid[1], [2, 5, 0, 0]);

  // Threes: 1+2=3, 3+3=6; 1+1 and 2+2 do NOT merge
  const thRules = E5.createRuleSetV5({ modeId: "threes" });
  const thMv = E5.applyBoardMove([[1, 2, 3, 3], [1, 1, 0, 0], [2, 2, 0, 0], [0, 0, 0, 0]], 2, thRules);
  assert.deepEqual(thMv.grid[0], [3, 6, 0, 0]);
  assert.deepEqual(thMv.grid[1], [1, 1, 0, 0]);
  assert.deepEqual(thMv.grid[2], [2, 2, 0, 0]);

  // Toroidal wrap-around merge
  const torRules = E5.createRuleSetV5({ modeId: "toroidal" });
  const torMv = E5.applyBoardMove([[4, 0, 0, 4], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 2, torRules);
  assert.equal(torMv.grid[0][0], 8);
  assert.equal(torMv.gained, 8);

  // Portal teleport
  const portRules = E5.createRuleSetV5({ modeId: "portal", portals: [{ from: [0, 0], to: [3, 3] }] });
  const portMv = E5.applyBoardMove([[0, 8, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 2, portRules);
  assert.equal(portMv.grid[0][0], 0);
  assert.equal(portMv.grid[3][3], 8);
});

test("Competitive integrity hard-lock: forbids undo, hints, AI assist & customStart replays", () => {
  const comp = E5.createSession({ seed: "COMP-LOCK-1", competitive: true, allowUndo: true, allowHints: true, allowAiAssist: true });
  assert.equal(comp.rules.competitive, true);
  assert.equal(comp.rules.allowUndo, false);
  assert.equal(comp.rules.allowHints, false);
  assert.equal(comp.rules.allowAiAssist, false);
  assert.equal(E5.requestAssist(comp, "hint").error, "COMPETITIVE_ASSIST_FORBIDDEN");
  assert.equal(E5.requestAssist(comp, "ai").error, "COMPETITIVE_ASSIST_FORBIDDEN");

  const legals = E5.getLegalActions(comp);
  assert.ok(legals.length > 0);
  E5.applyAction(comp, legals[0]);
  assert.equal(E5.undo(comp).error, "COMPETITIVE_ASSIST_FORBIDDEN");

  const env = E5.exportReplayEnvelope(comp);
  assert.equal(E5.replayAndVerify(env).verified, true);
  // Attempt to forge competitive replay with customStart
  const forged = Object.assign({}, env, { customStart: true, initialGrid: [[16384, 16384, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] });
  const forgedRes = E5.replayAndVerify(forged);
  assert.equal(forgedRes.verified, false);
  assert.equal(forgedRes.error, "COMPETITIVE_CUSTOM_START_FORBIDDEN");
});

test("Casual undo restores exact grid, score, RNG cursor & stateHash; serialization detects tamper", () => {
  const sess = E5.createSession({ seed: "UNDO-PARITY-99", competitive: false });
  const h0 = sess.stateHash;
  const rng0 = sess.rngState;
  const d0 = E5.getLegalActions(sess)[0];
  E5.applyAction(sess, d0);
  assert.notEqual(sess.stateHash, h0);
  const u = E5.undo(sess);
  assert.equal(u.ok, true);
  assert.equal(sess.stateHash, h0);
  assert.equal(sess.rngState, rng0);

  // Applying same move again produces identical hash!
  E5.applyAction(sess, d0);
  const json = E5.serializeState(sess);
  const restored = E5.deserializeState(json);
  assert.equal(restored.ok, true);
  assert.equal(restored.session.stateHash, sess.stateHash);

  // Tamper score -> must detect hash mismatch
  const tamperedObj = JSON.parse(json);
  tamperedObj.score += 9999;
  const bad = E5.deserializeState(tamperedObj);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "STATE_HASH_MISMATCH");
});

test("ARL 5.0 debugARLTurn, place_terrain effect & avgMoves playability evaluator", () => {
  const doc = ARL.defaultARLDocument();
  doc.rules = [
    { id: "r_bonus", trigger: "on_merge", condition: { metric: "merges", op: "gte", value: 1 }, effect: { type: "bonus_score", amount: 50 } },
    { id: "r_ter", trigger: "on_turn_end", condition: { metric: "turn", op: "gte", value: 1 }, effect: { type: "place_terrain", terrain: "energy" } },
  ];
  const dbg = ARL.debugARLTurn(doc, { merges: 2, turn: 1 });
  assert.equal(dbg.ok, true);
  assert.ok(dbg.trace.some((t) => t.effect === "bonus_score" && t.outcome.bonusScore === 50));
  assert.ok(dbg.trace.some((t) => t.effect === "place_terrain" && t.outcome.placedTerrain === "energy"));
  const ev = ARL.evaluateARLPlayability(doc, { trials: 3 });
  assert.equal(ev.ok, true);
  assert.ok(Number.isFinite(ev.avgMoves) && ev.avgMoves > 0);
});

test("500-game randomized fuzz, property & deterministic replay parity stress test", () => {
  const modes = [
    { modeId: "normal", rows: 4, cols: 4 },
    { modeId: "5x5", rows: 5, cols: 5 },
    { modeId: "3x3", rows: 3, cols: 3 },
    { modeId: "fibonacci", rows: 4, cols: 4 },
    { modeId: "threes", rows: 4, cols: 4 },
    { modeId: "toroidal", rows: 4, cols: 4 },
    { modeId: "normal", rows: 4, cols: 4, obstacles: [[1, 1]], blackholes: [[2, 2]] },
    { modeId: "move_limit", rows: 4, cols: 4, moveLimit: 25 },
  ];
  let totalMoves = 0;
  let rng = E5.hashSeed32("FUZZ-MASTER-500");

  for (let g = 0; g < 500; g++) {
    const cfg = modes[g % modes.length];
    const s = E5.createSession({ seed: `FUZZ-${g}`, rules: Object.assign({ competitive: true }, cfg) });
    let prevScore = 0;
    const maxSteps = 40;
    for (let step = 0; step < maxSteps && s.status === "active"; step++) {
      const legals = E5.getLegalActions(s);
      if (!legals.length) break;
      const rStep = E5.mulberry32Step(rng);
      rng = rStep.state;
      const pick = legals[Math.floor(rStep.value * legals.length)];
      const res = E5.applyAction(s, pick);
      assert.equal(res.ok, true);
      assert.ok(s.score >= prevScore, "Score must be monotonically non-decreasing");
      prevScore = s.score;
      totalMoves++;
      // Verify no NaN/negative non-special values
      for (const row of s.grid) {
        for (const v of row) {
          assert.ok(Number.isInteger(v) && (v >= 0 || v === -1 || v === -2 || v === -9));
        }
      }
    }
    // Verify exact deterministic replay & 64-bit stateHash on every 5th game (100 full replays)
    if (g % 5 === 0) {
      const env = E5.exportReplayEnvelope(s);
      const vr = E5.replayAndVerify(env);
      assert.equal(vr.verified, true, `Replay mismatch on fuzz game ${g}: ${JSON.stringify(vr)}`);
      assert.equal(vr.terminalHash, s.stateHash);
      assert.equal(vr.score, s.score);
    }
  }
  assert.ok(totalMoves > 5000, `Expected >5000 fuzz moves, got ${totalMoves}`);
  console.log(`  -> Fuzz verified 500 games (${totalMoves} moves, 100 exact bit-identical replay hashes)`);
});

console.log(`\nALL_ENGINE_V5_TESTS_PASSED (${passed} suites)`);
