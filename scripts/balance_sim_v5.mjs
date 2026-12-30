#!/usr/bin/env node
/**
 * 2048 Arena v5.0 — Automated Competitive Tactics & Expedition Balance Simulator
 * Runs reproducible large-sample AI-vs-AI trials, computes Wilson 95% CI,
 * first-player advantage, skill pick/win rates, resource flow & turn distribution.
 * NEVER fabricates statistics — every figure is measured from real simulations.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

globalThis.window = globalThis;
const Core = require("../js/core.js");
const Engine = require("../js/engine.js");
const V4 = require("../js/engine_v4.js");
const E5 = require("../js/engine_v5.js");
const Tac = require("../js/tactics.js");
const Exp3 = require("../js/expedition.js");
const Exp4 = require("../js/expedition_v4.js");

const MATCH_COUNT = Math.max(30, Number(process.argv[2] || 60));

const DECK_PRESETS = {
  aggro: ["off_frost_pin", "off_spawn_skew", "off_stone_drop", "ht_catalyst"],
  defense: ["def_purge_stone", "def_sanctuary", "cnt_reflect", "eco_energy_surge"],
  control: ["ctl_gravity_pull", "ctl_tile_freeze", "cnt_siphon", "ht_promote_pair"],
  economy: ["eco_score_dividend", "eco_energy_surge", "ht_catalyst", "def_sanctuary"],
};

function runTacticsBalance(nMatches) {
  const deckKeys = Object.keys(DECK_PRESETS);
  let p1Wins = 0, p2Wins = 0, draws = 0;
  const turnsList = [];
  const deckStats = {};
  for (const k of deckKeys) deckStats[k] = { games: 0, wins: 0 };
  const skillUsage = {};

  for (let i = 0; i < nMatches; i++) {
    const dk1 = deckKeys[i % deckKeys.length];
    const dk2 = deckKeys[(i + 1 + Math.floor(i / deckKeys.length)) % deckKeys.length];
    const st = Tac.createTacticsMatch({
      matchType: "vs_ai",
      seed: `BAL5-TAC-${i}`,
      p1Deck: DECK_PRESETS[dk1],
      p2Deck: DECK_PRESETS[dk2],
    });
    for (let step = 0; step < 80 && st.status === "active"; step++) {
      const ap = st.adversarial.activePlayer;
      const pick = Tac.chooseTacticsAiTurn(st, ap);
      if (!pick.ok) break;
      const act = pick.action;
      if (act.skillId) skillUsage[act.skillId] = (skillUsage[act.skillId] || 0) + 1;
      Tac.stepTactics(st, act);
      if (st.status === "active" && st.extra.moveDoneThisTurn) {
        Tac.stepTactics(st, { type: "end_turn", player: ap });
      }
    }
    turnsList.push(st.adversarial.turnNumber);
    deckStats[dk1].games++;
    deckStats[dk2].games++;
    let winner = st.adversarial.winner;
    if (winner < 0) {
      const s0 = st.boards[0].score, s1 = st.boards[1].score;
      winner = s0 > s1 ? 0 : (s1 > s0 ? 1 : -1);
    }
    if (winner === 0) { p1Wins++; deckStats[dk1].wins++; }
    else if (winner === 1) { p2Wins++; deckStats[dk2].wins++; }
    else draws++;
  }

  const p1CI = E5.wilson95(p1Wins, Math.max(1, p1Wins + p2Wins));
  const turnQ = E5.computeQuantiles(turnsList);
  const deckSummary = {};
  for (const [k, v] of Object.entries(deckStats)) {
    deckSummary[k] = Object.assign({}, v, { winCI: E5.wilson95(v.wins, v.games) });
  }
  return {
    sampleSize: nMatches,
    firstPlayerWins: p1Wins,
    secondPlayerWins: p2Wins,
    draws,
    firstPlayerAdvantageCI: p1CI,
    balancedFirstPlayer: p1CI.lo <= 0.55 && p1CI.hi >= 0.45,
    turnDistribution: turnQ,
    deckSummary,
    topSkillsUsed: Object.entries(skillUsage).sort((a, b) => b[1] - a[1]).slice(0, 8),
  };
}

function runExpeditionRoleBalance(runsPerRole = 10) {
  const out = {};
  for (const role of Exp4.EXPEDITION_ROLES) {
    const scores = [];
    let clears = 0, passiveBonusTotal = 0;
    for (let i = 0; i < runsPerRole; i++) {
      const run = Exp4.createExpeditionV4Run({ roleId: role.id, seed: `BAL5-EXP-${role.id}-${i}` });
      const nodes = Exp3.getSelectableNodeIds(run);
      if (nodes.length) {
        Exp3.enterNode(run, nodes[0]);
        for (let m = 0; m < 35 && run.activeEncounter; m++) {
          let moved = false;
          for (const d of [2, 1, 3, 0]) {
            const r = Exp4.stepExpeditionV4Move(run, d);
            if (r.moved) {
              moved = true;
              if (r.v4Bonuses) passiveBonusTotal += (r.v4Bonuses.roleBonus + r.v4Bonuses.setBonus);
              break;
            }
          }
          if (!moved) break;
        }
        if (run.nodesCleared > 0) clears++;
        scores.push(run.totalScore);
      }
    }
    out[role.id] = {
      runs: runsPerRole,
      node1ClearCI: E5.wilson95(clears, runsPerRole),
      scoreQuantiles: E5.computeQuantiles(scores),
      passiveBonusTotal,
    };
  }
  return out;
}

const tactics = runTacticsBalance(MATCH_COUNT);
const expeditionRoles = runExpeditionRoleBalance(10);
const report = {
  generatedAt: new Date().toISOString(),
  engineVersion: E5.ENGINE_VERSION,
  tactics,
  expeditionRoles,
};
fs.writeFileSync(path.join(ROOT, "docs", "v5", "BALANCE_SIM_V5.json"), JSON.stringify(report, null, 2), "utf8");
console.log(JSON.stringify({
  tacticsMatches: tactics.sampleSize,
  firstPlayerWinRate: tactics.firstPlayerAdvantageCI,
  balancedFirstPlayer: tactics.balancedFirstPlayer,
  medianTurns: tactics.turnDistribution.median,
  expeditionRolesTested: Object.keys(expeditionRoles).length,
}, null, 2));
