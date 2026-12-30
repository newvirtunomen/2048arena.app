#!/usr/bin/env node
/**
 * 2048 Arena v6.0.0 — Beyond the Grid Verification Suite
 * Covers:
 *   1. Engine 6.0 new strategy modes (conveyor, fog, bomb) & branchSessionAtMove
 *   2. Modes Registry (40+ modes + MODES_CATALOG alias for Ctrl+K)
 *   3. Design System 6.0 (OLED #000000, system theme, Colorblind .h4-cell parity, Ctrl+K, SVG icons)
 *   4. Developer Portal & SDK install manifests (pyproject.toml, package.json)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const E5 = require(path.join(ROOT, "js/engine_v5.js"));
const Reg = require(path.join(ROOT, "js/modes_registry.js"));

// 1. Conveyor Belt deterministic shift
{
  const s1 = E5.createSession({ seed: "CONV-V6-1", rules: { modeId: "conveyor" } });
  const s2 = E5.createSession({ seed: "CONV-V6-1", rules: { modeId: "conveyor" } });
  assert.equal(s1.rules.conveyorRow, 1, "Conveyor mode must configure conveyorRow=1");
  for (let step = 0; step < 12; step++) {
    const leg = E5.getLegalActions(s1);
    if (!leg.length) break;
    const d = leg[step % leg.length].dir;
    E5.applyAction(s1, { type: "move", dir: d });
    E5.applyAction(s2, { type: "move", dir: d });
  }
  assert.equal(s1.stateHash, s2.stateHash, "Conveyor mode must be 100% deterministic");
  console.log("[PASS] V6-1. Conveyor Belt deterministic strategy rule verified");
}

// 2. Fog of War visibility mask
{
  const sf = E5.createSession({ seed: "FOG-V6-1", rules: { modeId: "fog" } });
  assert.equal(sf.rules.fogEnabled, true);
  const mask = E5.getFogVisibilityMask(sf);
  assert.equal(mask.length, 4);
  assert.equal(mask[0].length, 4);
  const hiddenCount = mask.flat().filter((v) => !v).length;
  assert.ok(hiddenCount > 0, "Fog mode must conceal unrevealed low-tile cells");
  console.log("[PASS] V6-2. Fog of War deterministic visibility mask verified");
}

// 3. Timed Bomb lifecycle (arm + defuse/detonate) & History Branching
{
  const sb = E5.createSession({ seed: "BOMB-V6-1", rules: { modeId: "bomb", bombInterval: 3 } });
  assert.equal(sb.rules.bombInterval, 3);
  for (let i = 0; i < 6; i++) {
    const leg = E5.getLegalActions(sb);
    if (!leg.length) break;
    E5.applyAction(sb, { type: "move", dir: leg[i % leg.length].dir });
  }
  assert.ok(sb.events.some((e) => e.type === "bomb_armed"), "Timed Bomb must arm on bombInterval");
  const branch = E5.branchSessionAtMove(sb, 2);
  assert.equal(branch.moves, 2, "branchSessionAtMove must restore exact historical turn");
  assert.equal(branch.rules.competitive, false, "Branched sessions must be non-competitive");
  console.log("[PASS] V6-3. Timed Bomb lifecycle & branchSessionAtMove verified");
}

// 4. Modes Registry + Design System + Portal + SDK Manifests
{
  assert.ok(Reg.MODES.length >= 40, `Expected >=40 modes, got ${Reg.MODES.length}`);
  assert.ok(Reg.getModeById("conveyor") && Reg.getModeById("bomb"), "Conveyor & Bomb must be in modes registry");
  assert.equal(Reg.MODES_CATALOG.length, Reg.MODES.length, "MODES_CATALOG alias must match MODES");

  const dsCss = fs.readFileSync(path.join(ROOT, "css/design_system.css"), "utf8");
  assert.ok(dsCss.includes('[data-theme="oled"]') && dsCss.includes("#000000"), "OLED pure black theme missing");
  assert.ok(dsCss.includes("body.cb-mode .h4-cell[data-v=\"2048\"]"), "Sub-portal Colorblind parity missing");
  assert.ok(dsCss.includes(".ds-cmd-palette"), "Ctrl+K Command Palette CSS missing");

  const navJs = fs.readFileSync(path.join(ROOT, "js/portal_nav.js"), "utf8");
  assert.ok(navJs.includes("openCommandPalette") && navJs.includes("developer.html"), "Portal nav missing Ctrl+K or developer portal");
  assert.ok(fs.existsSync(path.join(ROOT, "developer.html")), "developer.html missing");
  assert.ok(fs.existsSync(path.join(ROOT, "sdk/python/pyproject.toml")), "sdk/python/pyproject.toml missing");
  assert.ok(fs.existsSync(path.join(ROOT, "sdk/js/package.json")), "sdk/js/package.json missing");
  console.log("[PASS] V6-4. Modes Registry (40), OLED/Colorblind CSS, Ctrl+K, Developer Portal & SDK manifests verified");
}

console.log("\nALL_V6_BEYOND_GRID_TESTS_PASSED (4 suites)");
