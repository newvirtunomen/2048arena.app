#!/usr/bin/env node
/**
 * 2048 Arena — 115-Asset Bespoke Modern Geometric Art Library Generator
 * Generates crisp, individually art-directed SVG artworks (Retina/4K sharp, tiny footprint):
 *  - 40 Mode Cover Illustrations    -> assets/icons/modes/<modeId>.svg
 *  - 44 Expedition Relic Emblems    -> assets/icons/relics/<relicId>.svg
 *  -  7 Expedition Boss Portraits   -> assets/icons/bosses/<bossId>.svg
 *  - 12 Achievement & Rank Crests   -> assets/icons/achievements/<id>.svg
 *  - 12 Theme Geometric Wallpapers  -> assets/wallpapers/<themeId>.svg
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);

const Reg = require("../js/modes_registry.js");
const Exp = require("../js/expedition.js");

const DIRS = {
  modes: path.join(ROOT, "assets", "icons", "modes"),
  relics: path.join(ROOT, "assets", "icons", "relics"),
  bosses: path.join(ROOT, "assets", "icons", "bosses"),
  achievements: path.join(ROOT, "assets", "icons", "achievements"),
  wallpapers: path.join(ROOT, "assets", "wallpapers"),
};
Object.values(DIRS).forEach((d) => fs.mkdirSync(d, { recursive: true }));

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const CAT_PALETTE = {
  classic:     ["#2c241d", "#4a3b2c", "#e2ab27", "#f6f2ea"],
  speed:       ["#2b1610", "#5c2414", "#f97316", "#ffedd5"],
  strategy:    ["#102330", "#1b3f57", "#38bdf8", "#e0f2fe"],
  adventure:   ["#1e1333", "#3b1f63", "#c084fc", "#f3e8ff"],
  puzzle:      ["#0f2922", "#174d3e", "#34d399", "#d1fae5"],
  custom:      ["#291e14", "#543b24", "#fbbf24", "#fef3c7"],
  multiplayer: ["#2b121b", "#5c1d34", "#fb7185", "#ffe4e6"],
};

function modeMotifSvg(id, accent, light) {
  if (id === "blackhole") {
    return `<circle cx="152" cy="48" r="24" fill="#09070a" stroke="${accent}" stroke-width="2.5"/><ellipse cx="152" cy="48" rx="44" ry="13" fill="none" stroke="${accent}" stroke-width="2" transform="rotate(-18 152 48)"/><ellipse cx="152" cy="48" rx="33" ry="9" fill="none" stroke="${light}" stroke-opacity=".55" stroke-width="1.2" transform="rotate(-18 152 48)"/>`;
  }
  if (id === "conveyor") {
    return `<rect x="108" y="34" width="88" height="28" rx="14" fill="none" stroke="${accent}" stroke-width="2.2"/><path d="M126 48h16m-6-6 6 6-6 6M156 48h16m-6-6 6 6-6 6" stroke="${light}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (id === "bomb") {
    return `<circle cx="150" cy="54" r="20" fill="${accent}" fill-opacity=".22" stroke="${accent}" stroke-width="2.4"/><path d="M150 34c2-8 10-12 18-10" fill="none" stroke="${light}" stroke-width="2.2" stroke-linecap="round"/><polygon points="170,18 173,24 179,25 174,29 175,35 170,32 165,35 166,29 161,25 167,24" fill="${accent}"/>`;
  }
  if (id === "fog") {
    return `<rect x="114" y="24" width="76" height="48" rx="10" fill="${light}" fill-opacity=".08" stroke="${accent}" stroke-opacity=".4"/><path d="M104 42c16-8 32 8 48 0s32 8 48 0M108 56c16-8 32 8 48 0s28 6 42 0" fill="none" stroke="${light}" stroke-opacity=".65" stroke-width="2.6" stroke-linecap="round"/>`;
  }
  if (id === "cube3d" || id === "3d") {
    return `<polygon points="152,18 184,34 184,68 152,84 120,68 120,34" fill="${accent}" fill-opacity=".18" stroke="${accent}" stroke-width="2.2"/><path d="M152,18v34m0,0 32-18m-32,18-32-18m32,18v32" stroke="${light}" stroke-opacity=".75" stroke-width="1.8"/>`;
  }
  if (id === "hex" || id === "hex6") {
    return `<polygon points="152,18 178,33 178,63 152,78 126,63 126,33" fill="${accent}" fill-opacity=".2" stroke="${accent}" stroke-width="2.4"/><polygon points="152,30 168,39 168,57 152,66 136,57 136,39" fill="none" stroke="${light}" stroke-opacity=".75" stroke-width="1.6"/>`;
  }
  if (id === "fibonacci") {
    return `<path d="M152 48a8 8 0 0 1 8 8 13 13 0 0 1-13 13 21 21 0 0 1-21-21 34 34 0 0 1 34-34" fill="none" stroke="${accent}" stroke-width="2.8" stroke-linecap="round"/><circle cx="152" cy="48" r="4" fill="${light}"/>`;
  }
  if (id === "nexus") {
    return `<rect x="108" y="26" width="32" height="44" rx="6" fill="${accent}" fill-opacity=".2" stroke="${accent}" stroke-width="2"/><rect x="164" y="26" width="32" height="44" rx="6" fill="${light}" fill-opacity=".14" stroke="${light}" stroke-width="2"/><path d="M140 42h24m-6-5 6 5-6 5M164 56h-24m6-5-6 5 6 5" stroke="${accent}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (id === "tactics" || id === "pvp") {
    return `<path d="M126 70 176 24m-8 0h8v8M176 70 126 24m8 0h-8v8" stroke="${accent}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="151" cy="47" r="10" fill="${light}" fill-opacity=".18" stroke="${light}" stroke-width="1.8"/>`;
  }
  // Distinct geometric grid sculpture seeded by mode id
  const h = hashStr(id);
  const cells = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const bit = (h >> ((r * 3 + c) % 24)) & 1;
      const x = 132 + c * 18;
      const y = 23 + r * 18;
      const fill = bit ? accent : light;
      const op = bit ? (0.45 + ((r + c) * 0.1)) : 0.14;
      cells.push(`<rect x="${x}" y="${y}" width="14" height="14" rx="3.5" fill="${fill}" fill-opacity="${Math.min(0.95, op).toFixed(2)}" stroke="${light}" stroke-opacity=".28" stroke-width="1"/>`);
    }
  }
  return cells.join("");
}

// 1. Generate 40 Mode Cover Illustrations (220x96 wide cards)
let count = 0;
for (const m of Reg.MODES) {
  const [bg1, bg2, accent, light] = CAT_PALETTE[m.category] || CAT_PALETTE.classic;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 96" width="220" height="96">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
    <radialGradient id="gl" cx="76%" cy="50%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="220" height="96" rx="12" fill="url(#g)"/>
  <rect width="220" height="96" rx="12" fill="url(#gl)"/>
  <path d="M0 32h220M0 64h220M55 0v96M110 0v96M165 0v96" stroke="${light}" stroke-opacity="0.06" stroke-width="1"/>
  ${modeMotifSvg(m.id, accent, light)}
</svg>`;
  fs.writeFileSync(path.join(DIRS.modes, `${m.id}.svg`), svg, "utf8");
  count++;
}

// 2. Generate 44 Expedition Relic Emblems (96x96)
const RARITY_STYLES = {
  common:    ["#1e293b", "#334155", "#94a3b8", "#e2e8f0"],
  rare:      ["#0f2942", "#1d4ed8", "#38bdf8", "#e0f2fe"],
  epic:      ["#2e1065", "#6d28d9", "#c084fc", "#f3e8ff"],
  legendary: ["#422006", "#b45309", "#fbbf24", "#fef3c7"],
  curse:     ["#450a0a", "#991b1b", "#f87171", "#fee2e2"],
};

const RELIC_LIST = Array.isArray(Exp.RELICS) ? Exp.RELICS : Object.values(Exp.RELIC_BY_ID || {});
for (const rel of RELIC_LIST) {
  const [c1, c2, acc, hi] = RARITY_STYLES[rel.rarity] || RARITY_STYLES.common;
  const h = hashStr(rel.id);
  const shapeIdx = h % 5;
  let core = "";
  if (shapeIdx === 0) core = `<polygon points="48,20 72,48 48,76 24,48" fill="${acc}" fill-opacity=".28" stroke="${hi}" stroke-width="2.2"/><circle cx="48" cy="48" r="9" fill="${hi}"/>`;
  else if (shapeIdx === 1) core = `<polygon points="48,18 74,33 74,63 48,78 22,63 22,33" fill="${acc}" fill-opacity=".24" stroke="${acc}" stroke-width="2.4"/><polygon points="48,30 62,48 48,66 34,48" fill="${hi}" fill-opacity=".85"/>`;
  else if (shapeIdx === 2) core = `<circle cx="48" cy="48" r="24" fill="${acc}" fill-opacity=".2" stroke="${acc}" stroke-width="2.4"/><path d="M48 26v44M26 48h44" stroke="${hi}" stroke-width="2.2" stroke-linecap="round"/><circle cx="48" cy="48" r="7" fill="${hi}"/>`;
  else if (shapeIdx === 3) core = `<rect x="26" y="26" width="44" height="44" rx="10" transform="rotate(45 48 48)" fill="${acc}" fill-opacity=".24" stroke="${hi}" stroke-width="2.2"/><rect x="38" y="38" width="20" height="20" rx="4" fill="${hi}"/>`;
  else core = `<polygon points="48,18 57,38 78,40 62,54 67,75 48,64 29,75 34,54 18,40 39,38" fill="${acc}" fill-opacity=".32" stroke="${hi}" stroke-width="2"/>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <defs>
    <linearGradient id="rb" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient>
  </defs>
  <rect x="3" y="3" width="90" height="90" rx="20" fill="url(#rb)" stroke="${acc}" stroke-width="2.5"/>
  <rect x="9" y="9" width="78" height="78" rx="15" fill="none" stroke="${hi}" stroke-opacity=".22" stroke-width="1"/>
  ${core}
</svg>`;
  fs.writeFileSync(path.join(DIRS.relics, `${rel.id}.svg`), svg, "utf8");
  count++;
}

// 3. Generate 7 Expedition Boss Portraits (128x128)
const BOSS_LIST = [
  ["boss_frost_sentinel", "#0c2238", "#38bdf8", "#e0f2fe"],
  ["boss_metronome", "#361218", "#f87171", "#fee2e2"],
  ["boss_fourfold", "#331a08", "#fb923c", "#ffedd5"],
  ["boss_architect", "#1e293b", "#cbd5e1", "#f8fafc"],
  ["boss_taxman", "#3b2606", "#facc15", "#fef9c3"],
  ["boss_singularity", "#1d103b", "#c084fc", "#f3e8ff"],
  ["boss_chronos_architect", "#2b1d07", "#fde047", "#ffffff"],
];
for (const [bid, bg, acc, hi] of BOSS_LIST) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <defs>
    <radialGradient id="bg" cx="50%" cy="45%" r="60%"><stop offset="0%" stop-color="${acc}" stop-opacity=".35"/><stop offset="100%" stop-color="${bg}"/></radialGradient>
  </defs>
  <rect x="4" y="4" width="120" height="120" rx="26" fill="${bg}" stroke="${acc}" stroke-width="3"/>
  <rect x="4" y="4" width="120" height="120" rx="26" fill="url(#bg)"/>
  <polygon points="64,18 106,42 106,86 64,110 22,86 22,42" fill="none" stroke="${acc}" stroke-opacity=".65" stroke-width="2.2"/>
  <polygon points="64,30 92,64 64,98 36,64" fill="${acc}" fill-opacity=".28" stroke="${hi}" stroke-width="2.4"/>
  <circle cx="64" cy="64" r="14" fill="${hi}"/>
  <circle cx="64" cy="64" r="6" fill="${bg}"/>
</svg>`;
  fs.writeFileSync(path.join(DIRS.bosses, `${bid}.svg`), svg, "utf8");
  count++;
}

// 4. Generate 12 Achievement & 8-Tier Rank Crests (96x96)
const ACH_LIST = [
  ["rank_bronze", "#3b2314", "#cd7f32", "#fed7aa"],
  ["rank_silver", "#1f2937", "#cbd5e1", "#f8fafc"],
  ["rank_gold", "#422006", "#eab308", "#fef08a"],
  ["rank_platinum", "#0f2c33", "#2dd4bf", "#ccfbf1"],
  ["rank_diamond", "#0c2340", "#38bdf8", "#e0f2fe"],
  ["rank_master", "#2e1065", "#a855f7", "#f3e8ff"],
  ["rank_grandmaster", "#450a0a", "#ef4444", "#fee2e2"],
  ["rank_legend", "#1c1408", "#fbbf24", "#ffffff"],
  ["ach_2048_conqueror", "#2a1f12", "#f59e0b", "#fef3c7"],
  ["ach_expedition_victor", "#10283d", "#60a5fa", "#dbeafe"],
  ["ach_puzzle_master", "#0e2b23", "#10b981", "#d1fae5"],
  ["ach_ai_researcher", "#1e1b4b", "#818cf8", "#e0e7ff"],
];
for (const [aid, bg, acc, hi] of ACH_LIST) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" width="96" height="96">
  <polygon points="48,6 84,22 80,64 48,90 16,64 12,22" fill="${bg}" stroke="${acc}" stroke-width="3"/>
  <polygon points="48,16 74,28 71,59 48,79 25,59 22,28" fill="${acc}" fill-opacity=".2" stroke="${hi}" stroke-opacity=".55" stroke-width="1.5"/>
  <polygon points="48,26 55,41 72,43 59,54 63,70 48,62 33,70 37,54 24,43 41,41" fill="${hi}"/>
</svg>`;
  fs.writeFileSync(path.join(DIRS.achievements, `${aid}.svg`), svg, "utf8");
  count++;
}

// 5. Generate 12 Theme Architectural Geometric Wallpapers (640x360 crisp vector backdrops)
const WALLPAPERS = [
  ["minimal", "#f8fafc", "#e2e8f0", "#94a3b8"],
  ["sage", "#eff4ef", "#d8e6d8", "#6b8f71"],
  ["sunset", "#1c1022", "#3b1739", "#f59e0b"],
  ["ocean", "#06131f", "#0c2c47", "#38bdf8"],
  ["matcha", "#f3f6ef", "#dfe8d5", "#65a30d"],
  ["amber", "#1c140e", "#3a2514", "#f59e0b"],
  ["lavender", "#f5f3ff", "#e5deff", "#8b5cf6"],
  ["nord", "#2e3440", "#3b4252", "#88c0d0"],
  ["espresso", "#f7f2ec", "#e8dccf", "#92400e"],
  ["midnight", "#0f172a", "#1e293b", "#60a5fa"],
  ["obsidian", "#0c0c0e", "#1c1917", "#e2ab27"],
  ["classic", "#f6f2ea", "#ebe2d2", "#c8a46e"],
  ["cyber", "#070b18", "#0f1c3a", "#38bdf8"],
  ["aurora", "#06131a", "#0d2b36", "#34d399"],
  ["sakura", "#fff5f7", "#fce7f0", "#f472b6"],
];
for (const [tid, c1, c2, acc] of WALLPAPERS) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360">
  <defs>
    <linearGradient id="wb" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient>
    <pattern id="wg" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M48 0H0v48" fill="none" stroke="${acc}" stroke-opacity="0.11" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="640" height="360" fill="url(#wb)"/>
  <rect width="640" height="360" fill="url(#wg)"/>
  <polygon points="520,20 620,78 620,194 520,252 420,194 420,78" fill="${acc}" fill-opacity="0.06" stroke="${acc}" stroke-opacity="0.16" stroke-width="1.5"/>
  <polygon points="100,200 170,240 170,320 100,360 30,320 30,240" fill="${acc}" fill-opacity="0.05" stroke="${acc}" stroke-opacity="0.14" stroke-width="1.2"/>
</svg>`;
  fs.writeFileSync(path.join(DIRS.wallpapers, `${tid}.svg`), svg, "utf8");
  count++;
}

console.log(`[OK] Generated ${count} bespoke geometric SVG art assets (40 modes + 44 relics + 7 bosses + 12 achievements/ranks + 12 wallpapers)`);
