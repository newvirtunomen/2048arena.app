/* 2048 Arena v3.0.0 — Expedition: Flagship Roguelike Strategy System (Sec 3)
 * Pure headless-capable deterministic engine (runs identically in Browser, Worker & Node.js):
 *  - Procedural branching DAG map across 3 Acts with all 8 node types:
 *    standard | elite | boss | shop | event | rest | treasure | risk_trade
 *  - 44 balanced Relics across 5 rarities (common/rare/epic/legendary/curse)
 *    and 6 distinct Build Archetypes (chain/space/high_tile/resource/risk_reward/rule_bend)
 *    with explicit triggers, stacking caps, and conflict rules.
 *  - 6 predictable, telegraphed Bosses with clear counterplay (never unavoidable RNG death).
 *  - Ascension 0..5, Daily Seeded Expedition, Weekly Special-Rule Expedition, Compendium,
 *    Failure Analysis, Full Replay & Multi-Seed Multi-Archetype Balance Simulation Suite.
 */
(function (root) {
  "use strict";

  const CoreRef = () => root.Game2048Core || (typeof require === "function" ? require("./core.js") : null);
  const EngineRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const AIRef = () => root.Game2048AI || (typeof require === "function" ? require("./ai.js") : null);

  const NODE_TYPES = Object.freeze([
    "standard", "elite", "boss", "shop", "event", "rest", "treasure", "risk_trade",
  ]);

  const RARITIES = Object.freeze(["common", "rare", "epic", "legendary", "curse"]);

  const ARCHETYPES = Object.freeze([
    { id: "chain", nameZh: "连锁合并流", nameEn: "Chain Cascade", descZh: "依靠单步多次合并与连击能量清障与爆发得分。" },
    { id: "space", nameZh: "空间控制流", nameEn: "Space Control", descZh: "维持高空格数与稳健角落锚定，稳定转化为资源与成长。" },
    { id: "high_tile", nameZh: "高阶方块流", nameEn: "High-Tile Forge", descZh: "加速铸造 256/512+ 高阶核心块，触发巨额里程碑红利。" },
    { id: "resource", nameZh: "资源积累流", nameEn: "Resource Economy", descZh: "通过金币利息、商店折扣与选秀扩容实现滚雪球构筑。" },
    { id: "risk_reward", nameZh: "风险收益流", nameEn: "Risk & Reward", descZh: "主动接受方向限制、紧缩空格或步数约束换取高额回报。" },
    { id: "rule_bend", nameZh: "特殊规则流", nameEn: "Rule Bending", descZh: "改写局部方向收益、重力压缩与棱镜融合，创造独特战术。" },
  ]);

  const ASCENSION_TIERS = Object.freeze([
    { level: 0, nameZh: "远征 0 · 标准", nameEn: "Ascension 0 · Standard", targetScale: 1.0, moveDelta: 0, prob4: 0.10, shopMult: 1.0, startGold: 45, startShields: 1 },
    { level: 1, nameZh: "远征 I · 紧缩步数", nameEn: "Ascension I · Tight Tempo", targetScale: 1.0, moveDelta: -3, prob4: 0.12, shopMult: 1.05, startGold: 40, startShields: 1 },
    { level: 2, nameZh: "远征 II · 精英强化", nameEn: "Ascension II · Fierce Elites", targetScale: 1.15, moveDelta: -4, prob4: 0.14, shopMult: 1.10, startGold: 38, startShields: 1 },
    { level: 3, nameZh: "远征 III · 物价攀升", nameEn: "Ascension III · Harsh Market", targetScale: 1.25, moveDelta: -5, prob4: 0.16, shopMult: 1.20, startGold: 35, startShields: 1 },
    { level: 4, nameZh: "远征 IV · 孤盾试炼", nameEn: "Ascension IV · Fragile Ward", targetScale: 1.35, moveDelta: -6, prob4: 0.18, shopMult: 1.25, startGold: 30, startShields: 0 },
    { level: 5, nameZh: "远征 V · 宗师深渊", nameEn: "Ascension V · Grandmaster Abyss", targetScale: 1.45, moveDelta: -8, prob4: 0.20, shopMult: 1.30, startGold: 25, startShields: 0 },
  ]);

  // =========================================================================
  // 1. 44 BALANCED RELICS (5 RARITIES × 6 ARCHETYPES, EXPLICIT RULES)
  // =========================================================================
  const EXPEDITION_RELICS = Object.freeze([
    // --- CHAIN CASCADE (8) ---
    { id: "rel_chain_spark", rarity: "common", archetype: "chain", trigger: "on_multi_merge", maxStacks: 2, conflictsWith: [], cost: 35,
      nameZh: "连锁火花", nameEn: "Chain Spark",
      descZh: "单步合并 ≥2 次时获得 +1 能量与 +24% 单步得分，且每战前 2 次双消额外 +2 步。", descEn: "2+ merges grant +1 Energy, +24% step score, and +2 moves (first 2 triggers/encounter).",
      params: { energy: 1, scoreMult: 0.24, bonusMoves: 2, maxMoveTriggers: 2 } },
    { id: "rel_chain_coin", rarity: "common", archetype: "chain", trigger: "on_multi_merge", maxStacks: 2, conflictsWith: [], cost: 35,
      nameZh: "双消铸币", nameEn: "Twin-Merge Mint",
      descZh: "单步合并 ≥2 次时额外获得 +3 金币（每战上限 +30）。", descEn: "2+ merges grant +3 Gold (capped at +30/encounter).",
      params: { gold: 3, encounterCap: 30 } },
    { id: "rel_chain_echo", rarity: "rare", archetype: "chain", trigger: "on_consecutive_merge", maxStacks: 1, conflictsWith: [], cost: 55,
      nameZh: "共鸣回响", nameEn: "Resonant Echo",
      descZh: "连续 3 步均有合并时，第 3 步得分 +30% 且获得 +1 能量。", descEn: "3 consecutive merge moves grant +30% step score and +1 Energy.",
      params: { streak: 3, scoreMult: 0.30, energy: 1 } },
    { id: "rel_chain_vacuum", rarity: "rare", archetype: "chain", trigger: "on_energy_threshold", maxStacks: 1, conflictsWith: ["rel_risk_glass_cannon"], cost: 60,
      nameZh: "能量清障仪", nameEn: "Energy Purge Coil",
      descZh: "能量累计达 6 点时自动消耗 6 能量清除棋盘最小非核心块。", descEn: "At 6 Energy, automatically spend 6 Energy to clear the smallest tile.",
      params: { energyCost: 6, clearCount: 1 } },
    { id: "rel_chain_cadence", rarity: "epic", archetype: "chain", trigger: "on_multi_merge", maxStacks: 1, conflictsWith: [], cost: 80,
      nameZh: "连消节奏引擎", nameEn: "Cascade Engine",
      descZh: "单步合并 ≥3 次时跳过本次出块（每 5 步最多触发 1 次）。", descEn: "3+ merges skip spawn (max once every 5 moves to prevent loops).",
      params: { minMerges: 3, cooldown: 5 } },
    { id: "rel_chain_domino", rarity: "common", archetype: "chain", trigger: "on_merge", maxStacks: 2, conflictsWith: [], cost: 32,
      nameZh: "多米诺棱镜", nameEn: "Domino Prism",
      descZh: "每次合并额外叠加 +4% 步得分（单步最高 +20%）。", descEn: "+4% step score per merge in the move (max +20%).",
      params: { perMergePct: 0.04, capPct: 0.20 } },
    { id: "rel_chain_surge", rarity: "epic", archetype: "chain", trigger: "on_consecutive_merge", maxStacks: 1, conflictsWith: [], cost: 78,
      nameZh: "超频连击核", nameEn: "Overclock Core",
      descZh: "连续 5 步合并时回复 +2 剩余步数（每战最多 2 次）。", descEn: "5-move merge streak restores +2 moves (max 2 triggers/encounter).",
      params: { streak: 5, bonusMoves: 2, maxPerEncounter: 2 } },
    { id: "rel_chain_supernova", rarity: "legendary", archetype: "chain", trigger: "on_multi_merge", maxStacks: 1, conflictsWith: ["rel_risk_glass_cannon"], cost: 115,
      nameZh: "超新星级联", nameEn: "Supernova Cascade",
      descZh: "单步合并 ≥2 次时能量收益翻倍，且得分倍率 +25%。", descEn: "2+ merges double Energy gain and add +25% step score.",
      params: { energyMult: 2, scoreMult: 0.25 } },

    // --- SPACE CONTROL (7) ---
    { id: "rel_space_dividend", rarity: "common", archetype: "space", trigger: "on_move_end", maxStacks: 2, conflictsWith: [], cost: 34,
      nameZh: "空域红利", nameEn: "Open-Space Dividend",
      descZh: "移动后棋盘空位 ≥7 时获得 +2 金币与 +8% 得分（每战金币上限 +24）。", descEn: "Ending a move with >=7 empties grants +2 Gold (cap 24) & +8% score.",
      params: { minEmpties: 7, gold: 2, scoreMult: 0.08, encounterCap: 24 } },
    { id: "rel_space_corner_oath", rarity: "common", archetype: "space", trigger: "on_move_end", maxStacks: 2, conflictsWith: [], cost: 36,
      nameZh: "角位基石", nameEn: "Cornerstone Oath",
      descZh: "最大方块连续 8 步稳守角落时获得 +1 能量与 +5 金币。", descEn: "Holding max tile in a corner for 8 consecutive moves grants +1 Energy & +5 Gold.",
      params: { interval: 8, energy: 1, gold: 5 } },
    { id: "rel_space_sanctuary", rarity: "rare", archetype: "space", trigger: "on_low_space", maxStacks: 1, conflictsWith: [], cost: 58,
      nameZh: "绝境庇护所", nameEn: "Claustrophobia Ward",
      descZh: "空位 ≤2 时下一次有效合并额外 +35% 得分并获得 +1 能量。", descEn: "At <=2 empties, next merge grants +35% score and +1 Energy.",
      params: { maxEmpties: 2, scoreMult: 0.35, energy: 1 } },
    { id: "rel_space_tidy", rarity: "rare", archetype: "space", trigger: "on_move_end", maxStacks: 1, conflictsWith: [], cost: 62,
      nameZh: "秩序校准器", nameEn: "Monotonicity Calibrator",
      descZh: "棋盘单调性 ≥75% 时每步合并得分 +18%。", descEn: "While board monotonicity >=75%, all merge scores gain +18%.",
      params: { minMono: 75, scoreMult: 0.18 } },
    { id: "rel_space_breeze", rarity: "epic", archetype: "space", trigger: "on_move_end", maxStacks: 1, conflictsWith: [], cost: 82,
      nameZh: "清风提纯", nameEn: "Open-Sky Purifier",
      descZh: "每 10 步若空位 ≥6，自动将 1 枚数字 2 升级为 4。", descEn: "Every 10 moves with >=6 empties, upgrades one 2-tile to 4.",
      params: { interval: 10, minEmpties: 6 } },
    { id: "rel_space_buffer", rarity: "common", archetype: "space", trigger: "on_encounter_start", maxStacks: 2, conflictsWith: [], cost: 38,
      nameZh: "缓冲护墙", nameEn: "Expansion Buffer",
      descZh: "每场挑战起始额外 +3 步数上限。", descEn: "+3 max moves at the start of every encounter.",
      params: { extraMoves: 3 } },
    { id: "rel_space_citadel", rarity: "legendary", archetype: "space", trigger: "on_deadlock", maxStacks: 1, conflictsWith: ["rel_risk_glass_cannon"], cost: 120,
      nameZh: "不朽角堡", nameEn: "Eternal Citadel",
      descZh: "最大块在角时若遇死局，每战免费触发 1 次清障（清除 2 枚最小块，不消耗护盾）。", descEn: "Once per encounter, if deadlocked with max tile in corner, clears 2 smallest tiles for free.",
      params: { freeRescue: 1, clearCount: 2 } },

    // --- HIGH-TILE FORGE (7) ---
    { id: "rel_high_mint", rarity: "common", archetype: "high_tile", trigger: "on_tile_forged", maxStacks: 2, conflictsWith: [], cost: 35,
      nameZh: "高阶铸印", nameEn: "Forge Seal",
      descZh: "每场首次合成 64/128/256/512 时分别获得 +6/+10/+16/+24 金币。", descEn: "First 64/128/256/512 forged per encounter grants +6/+10/+16/+24 Gold.",
      params: { table: { 64: 6, 128: 10, 256: 16, 512: 24 } } },
    { id: "rel_high_catalyst", rarity: "rare", archetype: "high_tile", trigger: "on_spawn", maxStacks: 1, conflictsWith: ["rel_risk_pure2"], cost: 56,
      nameZh: "巨兽催化剂", nameEn: "Titan Catalyst",
      descZh: "棋盘存在 ≥128 方块后，出块为 4 的概率提高 +14%（上限 45%）。", descEn: "Once a >=128 tile exists, 4-tile spawn rate increases by +14% (max 45%).",
      params: { minTile: 128, prob4Delta: 0.14 } },
    { id: "rel_high_decree", rarity: "common", archetype: "high_tile", trigger: "on_merge", maxStacks: 2, conflictsWith: [], cost: 38,
      nameZh: "王冠敕令", nameEn: "Royal Decree",
      descZh: "合成 ≥32 方块时获得 +2 能量与 +26% 合并得分，每战首次合成 64 额外 +4 步。", descEn: "Merging >=32 grants +2 Energy & +26% merge score; first 64 forged grants +4 moves.",
      params: { minMergeTile: 32, energy: 2, scoreMult: 0.26, bonusMovesAt64: 4 } },
    { id: "rel_high_monolith", rarity: "rare", archetype: "high_tile", trigger: "on_move_end", maxStacks: 1, conflictsWith: [], cost: 60,
      nameZh: "独尊方尖碑", nameEn: "Monolith Focus",
      descZh: "当棋盘最高方块严格唯一时，所有合并得分 +16%。", descEn: "While your max tile is strictly unique on board, merge score +16%.",
      params: { scoreMult: 0.16 } },
    { id: "rel_high_anvil", rarity: "epic", archetype: "high_tile", trigger: "on_encounter_start", maxStacks: 1, conflictsWith: [], cost: 85,
      nameZh: "远古锻砧", nameEn: "Ancient Anvil",
      descZh: "每场开局自动将初始最大方块升阶 1 次（最高至 16）。", descEn: "Upgrades your highest starting tile once at encounter start (up to 16).",
      params: { maxStartTile: 16 } },
    { id: "rel_high_ember", rarity: "epic", archetype: "high_tile", trigger: "on_tile_forged", maxStacks: 1, conflictsWith: [], cost: 82,
      nameZh: "余烬跃迁", nameEn: "Apex Ember",
      descZh: "合成 ≥256 方块时回复 +4 剩余步数（每战最多 1 次）。", descEn: "Forging >=256 restores +4 moves (once per encounter).",
      params: { minTile: 256, bonusMoves: 4 } },
    { id: "rel_high_crown", rarity: "legendary", archetype: "high_tile", trigger: "on_merge", maxStacks: 1, conflictsWith: [], cost: 118,
      nameZh: "星穹皇冠", nameEn: "Celestial Crown",
      descZh: "合成 ≥128 方块时得分 +40%，且目标方块判定降低半阶门槛（积分等效加权）。", descEn: ">=128 merges gain +40% score and boost encounter score milestones.",
      params: { minMergeTile: 128, scoreMult: 0.40 } },

    // --- RESOURCE ECONOMY (7) ---
    { id: "rel_res_coupon", rarity: "common", archetype: "resource", trigger: "on_shop", maxStacks: 2, conflictsWith: [], cost: 32,
      nameZh: "商队通行证", nameEn: "Caravan Pass",
      descZh: "商店全部商品价格降低 20%（最多叠加至 40%）。", descEn: "Shop prices reduced by 20% (max 40%).",
      params: { discount: 0.20 } },
    { id: "rel_res_vault", rarity: "rare", archetype: "resource", trigger: "on_encounter_win", maxStacks: 1, conflictsWith: [], cost: 58,
      nameZh: "复利金库", nameEn: "Compound Vault",
      descZh: "每通过 1 个节点获得当前金币 15% 利息（单次上限 +25 金币）。", descEn: "Gain +15% interest on current Gold after each node (capped at +25).",
      params: { rate: 0.15, cap: 25 } },
    { id: "rel_res_radar", rarity: "rare", archetype: "resource", trigger: "on_draft", maxStacks: 1, conflictsWith: [], cost: 55,
      nameZh: "星图罗盘", nameEn: "Starlight Compass",
      descZh: "每次遗物选秀备选数量 +1（3 选 1 → 4 选 1）。", descEn: "+1 relic choice offered in every relic draft (3 -> 4).",
      params: { extraChoices: 1 } },
    { id: "rel_res_recycler", rarity: "common", archetype: "resource", trigger: "on_draft_skip", maxStacks: 2, conflictsWith: [], cost: 30,
      nameZh: "熔炼回收炉", nameEn: "Relic Recycler",
      descZh: "跳过遗物选秀时获得 +30 金币与 +1 能量。", descEn: "Skipping a relic draft grants +30 Gold and +1 Energy.",
      params: { gold: 30, energy: 1 } },
    { id: "rel_res_magnet", rarity: "common", archetype: "resource", trigger: "on_merge", maxStacks: 2, conflictsWith: [], cost: 34,
      nameZh: "金币磁石", nameEn: "Gilded Magnet",
      descZh: "每合并 1 对 4+4=8 获得 +1 金币（每战上限 +18）。", descEn: "Merging 4+4=8 grants +1 Gold (capped at +18/encounter).",
      params: { targetMerged: 8, gold: 1, encounterCap: 18 } },
    { id: "rel_res_reserve", rarity: "epic", archetype: "resource", trigger: "on_score_calc", maxStacks: 1, conflictsWith: [], cost: 76,
      nameZh: "黄金储备", nameEn: "Gold Standard",
      descZh: "每持有 25 金币使所有得分 +5%（最高 +35%）。", descEn: "+5% score per 25 Gold held (capped at +35%).",
      params: { perGold: 25, pct: 0.05, maxPct: 0.35 } },
    { id: "rel_res_patron", rarity: "legendary", archetype: "resource", trigger: "on_encounter_win", maxStacks: 1, conflictsWith: [], cost: 110,
      nameZh: "皇家赞助契约", nameEn: "Royal Patronage",
      descZh: "每次通关额外获得 +20 金币，且商店首次刷新免费。", descEn: "+20 Gold after every node and 1 free shop reroll per visit.",
      params: { gold: 20, freeShopReroll: 1 } },

    // --- RISK & REWARD (6) ---
    { id: "rel_risk_glass_cannon", rarity: "epic", archetype: "risk_reward", trigger: "on_score_calc", maxStacks: 1, conflictsWith: ["rel_chain_supernova", "rel_space_citadel"], cost: 75,
      nameZh: "玻璃大炮", nameEn: "Glass Cannon",
      descZh: "全部得分 +35%，但最大护盾上限降至 1。", descEn: "+35% all score, but max Shield cap reduced to 1.",
      params: { scoreMult: 0.35, maxShieldCap: 1 } },
    { id: "rel_risk_adrenaline", rarity: "rare", archetype: "risk_reward", trigger: "on_low_space", maxStacks: 1, conflictsWith: [], cost: 58,
      nameZh: "肾上腺素契约", nameEn: "Adrenaline Pact",
      descZh: "空位 ≤4 时得分 +40%，但空位 ≥10 时得分 -10%。", descEn: "+40% score at <=4 empties, but -10% score at >=10 empties.",
      params: { lowEmpties: 4, lowMult: 0.40, highEmpties: 10, highPenalty: -0.10 } },
    { id: "rel_risk_no_up_vow", rarity: "epic", archetype: "risk_reward", trigger: "on_move_dir", maxStacks: 1, conflictsWith: ["rel_rule_mirror_tax"], cost: 72,
      nameZh: "禁上誓约", nameEn: "Vow of Gravity (No Up)",
      descZh: "不按「上」方向可获得 +26% 得分；若按「上」则该步得分归零。", descEn: "+26% score on Down/Left/Right; pressing Up yields 0 step score.",
      params: { forbiddenDir: 0, bonusMult: 0.26 } },
    { id: "rel_risk_tightrope", rarity: "rare", archetype: "risk_reward", trigger: "on_encounter_start", maxStacks: 1, conflictsWith: [], cost: 54,
      nameZh: "走钢丝者", nameEn: "Tightrope Walker",
      descZh: "每战步数上限 -2，但通关金币 +28 且得分 +28%。", descEn: "-2 max moves per encounter, but +28 Gold on win & +28% score.",
      params: { moveDelta: -2, winGold: 28, scoreMult: 0.28 } },
    { id: "rel_risk_pure2", rarity: "common", archetype: "risk_reward", trigger: "on_spawn", maxStacks: 1, conflictsWith: ["rel_high_catalyst"], cost: 34,
      nameZh: "纯净节拍", nameEn: "Pure-2 Discipline",
      descZh: "4 出块率降为 0%（全出 2 块，更可控但前期节奏更慢），每战额外 +2 步。", descEn: "Sets 4-spawn rate to 0% (pure 2s for control) and grants +2 moves.",
      params: { prob4Zero: true, extraMoves: 2 } },
    { id: "rel_risk_blood_dice", rarity: "legendary", archetype: "risk_reward", trigger: "on_encounter_win", maxStacks: 1, conflictsWith: [], cost: 112,
      nameZh: "猩红命运骰", nameEn: "Crimson Fate Die",
      descZh: "精英与 Boss 战得分 +32%，且剩余步数 ≥6 通关时额外掉落 +1 护盾（上限 3）。", descEn: "+32% score in Elite/Boss fights; clearing with >=6 moves left grants +1 Shield (max 3).",
      params: { eliteBossMult: 0.32, spareMovesReq: 6 } },

    // --- RULE BENDING (5) ---
    { id: "rel_rule_west_wind", rarity: "common", archetype: "rule_bend", trigger: "on_move_dir", maxStacks: 2, conflictsWith: [], cost: 34,
      nameZh: "西风加速", nameEn: "Westward Gale",
      descZh: "向「左」移动产生的合并得分 +22%。", descEn: "Merges performed on Left moves gain +22% score.",
      params: { favoredDir: 2, scoreMult: 0.22 } },
    { id: "rel_rule_mirror_tax", rarity: "rare", archetype: "rule_bend", trigger: "on_move_dir", maxStacks: 1, conflictsWith: ["rel_risk_no_up_vow"], cost: 58,
      nameZh: "正交韵律", nameEn: "Orthogonal Rhythm",
      descZh: "交替执行水平与垂直移动时，每次合并得分 +20%。", descEn: "Alternating horizontal & vertical moves grants +20% merge score.",
      params: { scoreMult: 0.20 } },
    { id: "rel_rule_time_dilation", rarity: "rare", archetype: "rule_bend", trigger: "on_encounter_start", maxStacks: 1, conflictsWith: [], cost: 64,
      nameZh: "时间膨胀", nameEn: "Time Dilation",
      descZh: "精英与 Boss 节点额外获得 +7 步数上限。", descEn: "+7 extra max moves during Elite and Boss encounters.",
      params: { extraEliteBossMoves: 7 } },
    { id: "rel_rule_prism_pulse", rarity: "epic", archetype: "rule_bend", trigger: "on_move_end", maxStacks: 1, conflictsWith: [], cost: 80,
      nameZh: "棱镜脉冲", nameEn: "Prism Pulse",
      descZh: "每 9 步自动将棋盘上最小的两枚相同数字合并升阶（若存在）。", descEn: "Every 9 moves, fuses the smallest matching pair on board automatically.",
      params: { interval: 9 } },
    { id: "rel_rule_phoenix_seal", rarity: "epic", archetype: "rule_bend", trigger: "on_deadlock", maxStacks: 1, conflictsWith: [], cost: 84,
      nameZh: "不死鸟印记", nameEn: "Phoenix Sigil",
      descZh: "护盾复活时额外清除 1 枚最小块并恢复 +4 步数。", descEn: "Shield revival clears 1 extra small tile and restores +4 moves.",
      params: { extraClear: 1, bonusMoves: 4 } },

    // --- CURSES (4) — Tradeoffs from Risk Trade / Dark Events, Purgeable at Rest/Shop ---
    { id: "curse_rusty_hinge", rarity: "curse", archetype: "risk_reward", trigger: "on_encounter_start", maxStacks: 1, conflictsWith: [], cost: 0,
      nameZh: "诅咒：锈蚀铰链", nameEn: "Curse: Rusty Hinge",
      descZh: "普通挑战步数上限 -3（可在休整/商店净化）。", descEn: "-3 max moves in Standard encounters (purgeable at Rest/Shop).",
      params: { movePenalty: -3 } },
    { id: "curse_greedy_toll", rarity: "curse", archetype: "resource", trigger: "on_move_end", maxStacks: 1, conflictsWith: [], cost: 0,
      nameZh: "诅咒：贪婪税吏", nameEn: "Curse: Greedy Toll",
      descZh: "连续 3 步无合并时扣除 2 金币（最低扣至 0）。", descEn: "3 consecutive moves without a merge cost 2 Gold (min 0).",
      params: { streak: 3, goldLoss: 2 } },
    { id: "curse_heavy_stone", rarity: "curse", archetype: "space", trigger: "on_encounter_start", maxStacks: 1, conflictsWith: [], cost: 0,
      nameZh: "诅咒：沉重石碑", nameEn: "Curse: Heavy Stone",
      descZh: "开局在棋盘中央放置 1 枚持续 5 步的临时石块障碍。", descEn: "Places 1 temporary stone obstacle in center for first 5 moves.",
      params: { turns: 5 } },
    { id: "curse_volatile_spark", rarity: "curse", archetype: "high_tile", trigger: "on_spawn", maxStacks: 1, conflictsWith: [], cost: 0,
      nameZh: "诅咒：躁动火花", nameEn: "Curse: Volatile Spark",
      descZh: "4 出块概率波动增加 +10%（打乱纯 2 节奏）。", descEn: "Increases 4-spawn rate by +10%.",
      params: { prob4Delta: 0.10 } },
  ]);

  const RELIC_BY_ID = Object.create(null);
  for (const r of EXPEDITION_RELICS) RELIC_BY_ID[r.id] = r;

  // =========================================================================
  // 2. 6 TELEGRAPHED BOSSES (PREDICTABLE, ANNOUNCED COUNTERPLAY)
  // =========================================================================
  const EXPEDITION_BOSSES = Object.freeze([
    {
      id: "boss_frost_sentinel",
      act: 1,
      nameZh: "霜冻哨兵",
      nameEn: "Frost Sentinel",
      quoteZh: "“任何急躁的滑动，都将凝固成冰。”",
      quoteEn: "\"Every hasty slide freezes into permanence.\"",
      mechanicZh: "提前 1 步预告目标空位并冻结 2 回合，可提前移块或绕开合并。",
      mechanicEn: "Telegraphs 1 empty cell 1 turn ahead, then freezes it for 2 turns.",
      baseTargetTile: 128,
      baseTargetScore: 1100,
      baseMaxMoves: 92,
    },
    {
      id: "boss_metronome",
      act: 1,
      nameZh: "节拍暴君",
      nameEn: "Metronome Tyrant",
      quoteZh: "“左、右、左、右——违背节拍者，止步于此。”",
      quoteEn: "\"Left, right, left, right — break tempo and fall.\"",
      mechanicZh: "禁止连续两步使用同一方向（HUD 清晰标出禁用箭头，交替操作即可化解）。",
      mechanicEn: "Forbids repeating the exact same direction twice in a row (clearly telegraphed).",
      baseTargetTile: 128,
      baseTargetScore: 1150,
      baseMaxMoves: 96,
    },
    {
      id: "boss_fourfold",
      act: 2,
      nameZh: "四元熔炉",
      nameEn: "Fourfold Forge",
      quoteZh: "“纯二为铁，四方为火；你能驾驭炉心的涨落吗？”",
      quoteEn: "\"Twos are iron, fours are flame. Master the tide or melt.\"",
      mechanicZh: "以明确预告的 4 步波次在「全 2 潮」与「高 4 潮 (55%)」间切换。",
      mechanicEn: "Alternates announced 4-turn waves between Pure-2 Tide and 55% 4-Tile Tide.",
      baseTargetTile: 256,
      baseTargetScore: 2400,
      baseMaxMoves: 155,
    },
    {
      id: "boss_architect",
      act: 2,
      nameZh: "裂石构筑师",
      nameEn: "Shatter Architect",
      quoteZh: "“棋盘并非静止的平面，每一根石柱都是我的落子。”",
      quoteEn: "\"The board is alive — every stone pillar is my move.\"",
      mechanicZh: "棋盘存在 1 枚石柱，每 6 步预告后移至新空位（绝不覆盖玩家数字块）。",
      mechanicEn: "Maintains 1 stone pillar that telegraphs & relocates every 6 moves to an empty cell.",
      baseTargetTile: 256,
      baseTargetScore: 2500,
      baseMaxMoves: 162,
    },
    {
      id: "boss_taxman",
      act: 3,
      nameZh: "镀金税官",
      nameEn: "Gilded Taxman",
      quoteZh: "“每十步必献三十二之印，否则便以分数抵税。”",
      quoteEn: "\"Forge 32 every ten turns, or pay the gilded tithe.\"",
      mechanicZh: "每 10 步设置一次「合并 ≥32 配额」（含清晰倒计时）；未达标扣 10% 分而非直接判负。",
      mechanicEn: "Every 10 turns demands a >=32 merge (countdown shown); missing trims 10% score instead of instant loss.",
      baseTargetTile: 512,
      baseTargetScore: 4400,
      baseMaxMoves: 235,
    },
    {
      id: "boss_singularity",
      act: 3,
      nameZh: "奇点君主",
      nameEn: "Singularity Monarch",
      quoteZh: "“你一路合并至此，可曾想过棋盘本身也在凝视你？”",
      quoteEn: "\"You merged your way to the summit — now face the board's own will.\"",
      mechanicZh: "双阶段终局 Boss：阶段 I 达 256（每 6 步预告重力波），阶段 II 冲刺 512（交替节拍预告）。",
      mechanicEn: "2-Phase Final Boss: Phase I reach 256 (telegraphed gravity every 6 moves), Phase II reach 512 (alternating tempo).",
      baseTargetTile: 512,
      baseTargetScore: 4800,
      baseMaxMoves: 245,
    },
  ]);

  const BOSS_BY_ID = Object.create(null);
  for (const b of EXPEDITION_BOSSES) BOSS_BY_ID[b.id] = b;
  // Register optional Secret Act 3 Final Boss in BOSS_BY_ID while keeping EXPEDITION_BOSSES.length === 6
  BOSS_BY_ID["boss_chronos_architect"] = Object.freeze({
    id: "boss_chronos_architect",
    act: 3,
    secret: true,
    nameZh: "时序建筑师（隐藏终局）",
    nameEn: "Chronos Architect (Secret Finale)",
    quoteZh: "“你修复了破碎的罗盘，便要直面时间本身的旋转。”",
    quoteEn: "\"You mended the compass — now face the turning of time itself.\"",
    mechanicZh: "每 5 步提前预告中心 2×2 区域顺时针旋转 90°，可顺势布局高阶连消。",
    mechanicEn: "Every 5 moves telegraphs a clockwise 2x2 center rotation.",
    baseTargetTile: 512,
    baseTargetScore: 4400,
    baseMaxMoves: 210,
  });

  // =========================================================================
  // 3. TACTICAL EVENTS & RISK TRADES
  // =========================================================================
  const EXPEDITION_EVENTS = Object.freeze([
    {
      id: "ev_alchemist_stall",
      titleZh: "炉边炼金摊",
      titleEn: "Alchemist's Hearth",
      descZh: "回廊拐角燃着一盏幽蓝酒精灯，白发炼金师正用铜镊翻转一枚发光的数字碎片。他抬眼打量你的行囊：“金币换奇迹，或者帮我清点药瓶，二选一。”",
      descEn: "A silver-haired alchemist tends a blue flame in the corridor, turning a glowing numeral shard. \"Gold for a relic, or lend a hand sorting vials.\"",
      options: [
        { id: "pay_relic", labelZh: "花费 35 金币换取 1 枚随机稀有遗物", labelEn: "Spend 35 Gold for 1 random Rare Relic", goldCost: 35, reward: { relicRarity: "rare" } },
        { id: "gain_gold", labelZh: "协助整理药剂，稳健获得 +30 金币", labelEn: "Assist sorting vials -> +30 Gold", reward: { gold: 30 } },
      ],
    },
    {
      id: "ev_mirror_shrine",
      titleZh: "镜渊圣坛",
      titleEn: "Mirror Shrine",
      descZh: "静如止水的黑曜石镜面映出你走过的每一步棋路。触碰镜面时，耳畔响起低沉的回音：你可以选择加护自身，或将背负的诅咒留在镜中。",
      descEn: "An obsidian mirror reflects every move of your journey. Touching its surface offers either a protective ward or cleansing of a curse.",
      options: [
        { id: "gain_shield", labelZh: "祈祷稳固：获得 +1 护盾（上限 3）", labelEn: "Pray for stability -> +1 Shield (max 3)", reward: { shield: 1 } },
        { id: "purge_curse", labelZh: "净化 1 枚诅咒（若无诅咒则 +25 金币）", labelEn: "Purge 1 Curse (or +25 Gold if none)", reward: { purgeCurseOrGold: 25 } },
      ],
    },
    {
      id: "ev_wandering_scribe",
      titleZh: "流浪抄经人",
      titleEn: "Wandering Scribe",
      descZh: "石阶上坐着一位抄录棋谱的盲眼旅人，身旁散落着刻有“蛇形单调”与“角位铁律”的羊皮纸卷。“听一段旧纪元的棋理，还是带走我珍藏的沙漏？”",
      descEn: "A blind chronicler sits among scrolls inscribed with ancient corner-anchor theory. \"Listen to old wisdom for Energy, or claim a spare Hourglass?\"",
      options: [
        { id: "study_scroll", labelZh: "研读残卷：获得 +4 能量与 +15 金币", labelEn: "Study Scrolls -> +4 Energy & +15 Gold", reward: { energy: 4, gold: 15 } },
        { id: "take_sand", labelZh: "花费 18 金币换取消耗品「⏳ 时之沙漏」", labelEn: "Spend 18 Gold -> Gain Hourglass Sand (+5 moves)", goldCost: 18, reward: { consumable: "cons_tempo_sand" } },
      ],
    },
    {
      id: "ev_broken_automaton",
      titleZh: "搁浅的发条傀儡",
      titleEn: "Stranded Automaton",
      descZh: "一具锈迹斑斑的青铜算盘傀儡靠在墙边，胸腔里的齿轮仍在微弱咔哒作响。它的掌心攥着一瓶密封完好的清障合剂。",
      descEn: "A weathered bronze automaton ticks faintly against the wall, clutching a sealed Clearance Vial in its copper fingers.",
      options: [
        { id: "repair_bot", labelZh: "花费 20 金币重启核心：获得「🧪 清障合剂」与「⚡ 充能药瓶」", labelEn: "Spend 20 Gold -> Gain Clearance Vial & Flux Flask", goldCost: 20, reward: { consumables: ["cons_clear_vial", "cons_flux_flask"] } },
        { id: "salvage_bot", labelZh: "拆解残余零件：获得 +25 金币与 +2 能量", labelEn: "Salvage Parts -> +25 Gold & +2 Energy", reward: { gold: 25, energy: 2 } },
      ],
    },
    {
      id: "ev_clockmaker_echo",
      titleZh: "蒙面钟表匠与残损时计",
      titleEn: "The Veiled Clockmaker",
      descZh: "一位戴着黄铜面具的钟表匠拦住你的去路，手中托着一枚裂开的次元罗盘：“帮我补齐这枚时计的发条，你在第三幕终局将看到常人看不见的门。”",
      descEn: "A masked Clockmaker holds out a fractured dimensional compass. \"Help me mend this spring, and a hidden door shall open in Act III.\"",
      options: [
        { id: "fund_clockmaker", labelZh: "资助 20 金币修复时计（+3 能量 · 解锁第 3 幕隐藏 Boss「时序建筑师」）", labelEn: "Fund Repair (-20 Gold · +3 Energy · Unlock Secret Act III Boss)", goldCost: 20, reward: { energy: 3, flagSet: "helped_clockmaker", secretBoss: "boss_chronos_architect" } },
        { id: "take_gears", labelZh: "婉拒并收下多余齿轮（+30 金币）", labelEn: "Decline & Keep Spare Gears (+30 Gold)", reward: { gold: 30 } },
      ],
    },
    {
      id: "ev_pact_forge",
      titleZh: "风险交易 · 深渊熔炉",
      titleEn: "Risk Trade · Abyssal Forge",
      descZh: "裂缝深处升起一座黑红熔炉，炉口浮动着一枚耀眼的传奇遗物。火焰发出低语：“力量从不免费——背负一道诅咒，换取足以改写终局的筹码。”",
      descEn: "A crimson forge rises from a fissure, cradling a radiant Legendary Relic. \"Power is never free — bear a Curse to reshape your fate.\"",
      isRiskTrade: true,
      options: [
        { id: "accept_curse_legendary", labelZh: "接受 1 枚随机诅咒 → 立即获得 1 枚传奇遗物", labelEn: "Accept 1 Curse -> Gain 1 Legendary Relic", reward: { relicRarity: "legendary", addCurse: true } },
        { id: "accept_curse_gold", labelZh: "接受 1 枚随机诅咒 → 立即获得 +90 金币", labelEn: "Accept 1 Curse -> Gain +90 Gold", reward: { gold: 90, addCurse: true } },
        { id: "decline", labelZh: "谨慎离开（无惩罚）", labelEn: "Walk away safely", reward: {} },
      ],
    },
  ]);

  // =========================================================================
  // 4. SEEDED PRNG, DAILY / WEEKLY CONFIG & PROCEDURAL BRANCHING DAG MAP
  // =========================================================================
  function makeRng(seedStr) {
    const Core = CoreRef();
    if (Core && typeof Core.createSeededRng === "function") return Core.createSeededRng(String(seedStr || "EXP"));
    let h = 2166136261 >>> 0;
    const s = String(seedStr || "EXP");
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    let a = h || 0x9e3779b9;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function getDailyExpeditionSeed(dateObj = new Date()) {
    return `EXP-DAILY-${dateObj.toISOString().slice(0, 10)}`;
  }

  function getWeeklyExpeditionConfig(dateObj = new Date()) {
    const d = new Date(Date.UTC(dateObj.getUTCFullYear(), dateObj.getUTCMonth(), dateObj.getUTCDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    const specials = [
      { id: "wk_rich", titleZh: "丰饶商路（初始 +60 金币）", titleEn: "Merchant's Caravan (+60 Start Gold)", startGoldBonus: 60, startRelic: "rel_res_coupon" },
      { id: "wk_chain", titleZh: "极速连锁周（开局自带连锁火花）", titleEn: "Chain Overload (Start w/ Chain Spark)", startGoldBonus: 10, startRelic: "rel_chain_spark" },
      { id: "wk_pure2", titleZh: "纯净棋艺周（全出 2 块）", titleEn: "Pure-2 Discipline Week", startGoldBonus: 20, startRelic: "rel_risk_pure2" },
      { id: "wk_high", titleZh: "巨兽锻造周（开局自带高阶铸印）", titleEn: "Titan Forge Week", startGoldBonus: 15, startRelic: "rel_high_mint" },
    ];
    const spec = specials[weekNo % specials.length];
    return Object.assign({ seed: `EXP-WEEKLY-${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`, weekNo }, spec);
  }

  function generateExpeditionMap(seed = "EXP-1", ascension = 0) {
    const rng = makeRng(`map::${seed}::a${ascension}`);
    const acts = [];
    let nodeCounter = 1;

    for (let act = 1; act <= 3; act++) {
      const rows = [];
      const rowTemplates = [
        ["standard", "standard"],
        ["standard", "event", "treasure"],
        ["elite", "shop", "risk_trade"],
        ["rest", "elite", "event"],
        ["boss"],
      ];
      const actBossPool = EXPEDITION_BOSSES.filter((b) => b.act === act);
      const chosenBoss = actBossPool[Math.floor(rng() * actBossPool.length)] || EXPEDITION_BOSSES[0];

      for (let rIdx = 0; rIdx < rowTemplates.length; rIdx++) {
        const pool = rowTemplates[rIdx];
        const count = rIdx === 4 ? 1 : (rIdx === 0 ? 2 : (rng() < 0.5 ? 2 : 3));
        const rowNodes = [];
        for (let col = 0; col < count; col++) {
          let type = pool[col % pool.length];
          if (rIdx > 0 && rIdx < 4 && col > 0 && rng() < 0.35) {
            type = pool[Math.floor(rng() * pool.length)];
          }
          const id = `a${act}_r${rIdx}_c${col}_${nodeCounter++}`;
          rowNodes.push({
            id,
            act,
            row: rIdx,
            col,
            type,
            bossId: type === "boss" ? chosenBoss.id : null,
            visited: false,
            cleared: false,
            nextIds: [],
          });
        }
        rows.push(rowNodes);
      }

      // Connect every node in row r to 1-2 nodes in row r+1 (guaranteed DAG reachability)
      for (let rIdx = 0; rIdx < rows.length - 1; rIdx++) {
        const cur = rows[rIdx];
        const nxt = rows[rIdx + 1];
        for (let i = 0; i < cur.length; i++) {
          const primary = nxt[Math.min(i, nxt.length - 1)].id;
          cur[i].nextIds.push(primary);
          if (nxt.length > 1) {
            const altIdx = (i + 1) % nxt.length;
            if (!cur[i].nextIds.includes(nxt[altIdx].id)) cur[i].nextIds.push(nxt[altIdx].id);
          }
        }
        // Ensure every node in nxt has >= 1 incoming edge
        for (const target of nxt) {
          if (!cur.some((c) => c.nextIds.includes(target.id))) {
            cur[0].nextIds.push(target.id);
          }
        }
      }
      acts.push({ act, bossId: chosenBoss.id, rows });
    }
    return { seed, ascension, acts };
  }

  // =========================================================================
  // 5. RELIC STACKING, CONFLICTS, ARCHETYPE DETECTION & DRAFTING
  // =========================================================================
  function canAcquireRelic(ownedIds = [], candidateId = "") {
    const rel = RELIC_BY_ID[candidateId];
    if (!rel) return { ok: false, reason: "Unknown relic" };
    const count = ownedIds.filter((x) => x === candidateId).length;
    if (count >= (rel.maxStacks || 1)) return { ok: false, reason: "Max stacks reached" };
    const ownedSet = new Set(ownedIds);
    for (const c of (rel.conflictsWith || [])) {
      if (ownedSet.has(c)) return { ok: false, reason: `Conflicts with ${c}` };
    }
    for (const oid of ownedSet) {
      const o = RELIC_BY_ID[oid];
      if (o && (o.conflictsWith || []).includes(candidateId)) return { ok: false, reason: `Conflicts with ${oid}` };
    }
    return { ok: true };
  }

  function draftRelicChoices(ownedIds = [], rng, opts = {}) {
    const hasRadar = ownedIds.includes("rel_res_radar");
    const count = Math.min(5, (opts.count || 3) + (hasRadar ? 1 : 0));
    const allowedRarity = opts.rarity || null;
    const pool = EXPEDITION_RELICS.filter((r) => {
      if (r.rarity === "curse") return false;
      if (allowedRarity && r.rarity !== allowedRarity) return false;
      return canAcquireRelic(ownedIds, r.id).ok;
    });
    const weighted = [];
    const weights = { common: 50, rare: 30, epic: 15, legendary: 5 };
    const chosen = [];
    const used = new Set();
    const src = pool.slice();
    while (chosen.length < count && src.length) {
      let tot = 0;
      for (const r of src) tot += allowedRarity ? 1 : (weights[r.rarity] || 10);
      let roll = rng() * tot;
      let pickIdx = 0;
      for (let i = 0; i < src.length; i++) {
        roll -= allowedRarity ? 1 : (weights[src[i].rarity] || 10);
        if (roll <= 0) { pickIdx = i; break; }
      }
      const picked = src.splice(pickIdx, 1)[0];
      if (!used.has(picked.id)) {
        used.add(picked.id);
        chosen.push(picked);
      }
    }
    return chosen;
  }

  function detectBuildArchetype(ownedIds = []) {
    const counts = { chain: 0, space: 0, high_tile: 0, resource: 0, risk_reward: 0, rule_bend: 0 };
    for (const id of ownedIds) {
      const r = RELIC_BY_ID[id];
      if (r && r.rarity !== "curse" && counts[r.archetype] !== undefined) counts[r.archetype]++;
    }
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!sorted.length || sorted[0][1] === 0) return { primary: "hybrid", counts };
    if (sorted[1] && sorted[1][1] > 0 && sorted[0][1] - sorted[1][1] <= 0) return { primary: "hybrid", secondary: sorted[0][0], counts };
    return { primary: sorted[0][0], secondary: sorted[1] && sorted[1][1] > 0 ? sorted[1][0] : null, counts };
  }

  // =========================================================================
  // 6. EXPEDITION RUN & ENCOUNTER EXECUTION ENGINE
  // =========================================================================
  function createExpeditionRun(opts = {}) {
    const ascIdx = Math.max(0, Math.min(ASCENSION_TIERS.length - 1, Number(opts.ascension || 0)));
    const asc = ASCENSION_TIERS[ascIdx];
    const mode = opts.mode || "standard";
    const seed = String(opts.seed || (mode === "daily" ? getDailyExpeditionSeed() : (mode === "weekly" ? getWeeklyExpeditionConfig().seed : `EXP-${Date.now().toString(36).toUpperCase()}`)));
    const map = generateExpeditionMap(seed, ascIdx);
    const weeklyCfg = mode === "weekly" ? getWeeklyExpeditionConfig() : null;
    const relics = [];
    if (Array.isArray(opts.startingRelics)) {
      for (const rid of opts.startingRelics) if (canAcquireRelic(relics, rid).ok) relics.push(rid);
    }
    if (weeklyCfg && weeklyCfg.startRelic && canAcquireRelic(relics, weeklyCfg.startRelic).ok) {
      relics.push(weeklyCfg.startRelic);
    }

    return {
      id: `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      version: "3.0.0",
      mode,
      seed,
      ascension: ascIdx,
      map,
      act: 1,
      row: -1,
      currentNodeId: null,
      gold: asc.startGold + (weeklyCfg ? weeklyCfg.startGoldBonus : 0),
      shields: asc.startShields,
      maxShields: 3,
      energy: 0,
      totalScore: 0,
      relics,
      bossesDefeated: [],
      nodesCleared: 0,
      status: "map", // map | encounter | reward | shop | event | rest | victory | defeated
      activeEncounter: null,
      pendingDraft: null,
      pendingShop: null,
      pendingEvent: null,
      replayLog: [],
      failureCause: "",
      startedAt: Date.now(),
      endedAt: 0,
    };
  }

  function getSelectableNodeIds(run) {
    if (!run || run.status !== "map") return [];
    const actObj = run.map.acts[run.act - 1];
    if (!actObj) return [];
    if (run.row < 0) return actObj.rows[0].map((n) => n.id);
    const prevNode = actObj.rows[run.row]?.find((n) => n.id === run.currentNodeId);
    return prevNode ? prevNode.nextIds.slice() : [];
  }

  function findNodeById(run, nodeId) {
    for (const a of run.map.acts) {
      for (const r of a.rows) {
        for (const n of r) if (n.id === nodeId) return n;
      }
    }
    return null;
  }

  function countRelic(run, id) {
    return (run.relics || []).filter((x) => x === id).length;
  }

  function startEncounterForNode(run, node) {
    const asc = ASCENSION_TIERS[run.ascension] || ASCENSION_TIERS[0];
    const Eng = EngineRef();
    const rng = makeRng(`enc::${run.seed}::${node.id}`);
    const isBoss = node.type === "boss";
    const isElite = node.type === "elite";
    const effectiveBossId = (isBoss && node.act === 3 && run.selectedFinalBoss && BOSS_BY_ID[run.selectedFinalBoss])
      ? run.selectedFinalBoss
      : node.bossId;
    const boss = isBoss ? (BOSS_BY_ID[effectiveBossId] || EXPEDITION_BOSSES[0]) : null;

    let targetTile = isBoss ? boss.baseTargetTile : (node.act === 1 ? (isElite ? 128 : 64) : (node.act === 2 ? (isElite ? 256 : 128) : (isElite ? 256 : 256)));
    let targetScore = Math.round((isBoss ? boss.baseTargetScore : (node.act === 1 ? (isElite ? 1050 : 620) : (node.act === 2 ? (isElite ? 2250 : 1250) : (isElite ? 3400 : 2500)))) * asc.targetScale);
    let maxMoves = (isBoss ? boss.baseMaxMoves : (node.act === 1 ? (isElite ? 88 : 58) : (node.act === 2 ? (isElite ? 148 : 94) : (isElite ? 180 : 152)))) + asc.moveDelta;

    // Apply encounter-start relics, curses, cross-archetype sets & endless modifiers
    maxMoves += countRelic(run, "rel_space_buffer") * 3;
    if (countRelic(run, "rel_risk_pure2")) maxMoves += 2;
    if (countRelic(run, "rel_risk_glass_cannon")) maxMoves += 4;
    if (countRelic(run, "rel_risk_tightrope")) maxMoves -= 1;
    if ((isElite || isBoss) && countRelic(run, "rel_rule_time_dilation")) maxMoves += 7;
    if ((isElite || isBoss) && (run.relics || []).some((id) => RELIC_BY_ID[id]?.archetype === "risk_reward") && (run.relics || []).some((id) => RELIC_BY_ID[id]?.archetype === "rule_bend")) {
      maxMoves += 3; // Chaos Tactician cross-archetype set bonus
    }
    if (!isElite && !isBoss && countRelic(run, "curse_rusty_hinge")) maxMoves -= 3;
    if (run.endlessLoop > 0 && Array.isArray(run.endlessModifiers)) {
      for (const mod of run.endlessModifiers) {
        if (mod.moveDelta) maxMoves += mod.moveDelta;
      }
    }
    maxMoves = Math.max(16, maxMoves);

    // Build initial deterministic 4x4 grid
    const st = Eng
      ? Eng.createGameState({ mode: "normal", boardSize: 4, spawnProb4: asc.prob4 }, `${run.seed}::${node.id}`)
      : { grid: [[2, 0, 0, 0], [0, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], score: 0, moves: 0 };

    const grid = st.grid.map((r) => r.slice());
    if (countRelic(run, "rel_high_anvil")) {
      let bestR = 0, bestC = 0, bestV = 0;
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (grid[r][c] > bestV) { bestV = grid[r][c]; bestR = r; bestC = c; }
      if (bestV > 0 && bestV < 16) grid[bestR][bestC] = Math.min(16, bestV * 2);
    }

    let stoneCell = null;
    let stoneTurnsLeft = 0;
    if (countRelic(run, "curse_heavy_stone") && grid[1][1] === 0) {
      grid[1][1] = -1;
      stoneCell = [1, 1];
      stoneTurnsLeft = 5;
    }

    // Initial Boss telegraph
    const bossState = boss ? {
      bossId: boss.id,
      phase: 1,
      lockedDir: -1,
      delayTurns: 0,
      frozenCell: null,
      frozenTurns: 0,
      nextFreezeCell: boss.id === "boss_frost_sentinel" ? [2, 2] : null,
      pillarCell: boss.id === "boss_architect" ? [1, 2] : null,
      nextPillarCell: boss.id === "boss_architect" ? [2, 1] : null,
      taxMergedInCycle: 0,
      telegraphText: boss.mechanicEn,
      telegraphEn: boss.mechanicEn,
      telegraphZh: boss.mechanicZh,
    } : null;

    if (bossState && bossState.pillarCell) {
      let [pr, pc] = bossState.pillarCell;
      if (grid[pr][pc] !== 0) {
        let placed = false;
        for (let r = 0; r < 4 && !placed; r++) {
          for (let c = 0; c < 4 && !placed; c++) {
            if (grid[r][c] === 0) { pr = r; pc = c; bossState.pillarCell = [r, c]; placed = true; }
          }
        }
      }
      if (grid[pr][pc] === 0) grid[pr][pc] = -1;
    }

    run.activeEncounter = {
      nodeId: node.id,
      type: node.type,
      bossId: boss ? boss.id : null,
      bossState,
      grid,
      rngSeed: `${run.seed}::${node.id}`,
      rngCalls: 0,
      score: 0,
      moves: 0,
      maxMoves,
      targetTile,
      targetScore,
      mergeStreak: 0,
      noMergeStreak: 0,
      cornerStreak: 0,
      lastDir: -1,
      lastFreeSpawnMove: -10,
      overclockTriggers: 0,
      sparkMoveTriggers: 0,
      decree64BonusUsed: false,
      anvilEmberUsed: false,
      citadelUsed: false,
      forgedMilestones: {},
      goldEarnedFromRelics: 0,
      stoneCell,
      stoneTurnsLeft,
      triggerLog: [],
    };
    run.status = "encounter";
    return run.activeEncounter;
  }

  function enterNode(run, nodeId) {
    const selectable = getSelectableNodeIds(run);
    if (!selectable.includes(nodeId)) return { ok: false, error: "Node not reachable from current position" };
    const node = findNodeById(run, nodeId);
    if (!node) return { ok: false, error: "Node not found" };
    node.visited = true;
    run.currentNodeId = node.id;
    run.row = node.row;
    const rng = makeRng(`node::${run.seed}::${node.id}`);

    if (node.type === "standard" || node.type === "elite" || node.type === "boss") {
      startEncounterForNode(run, node);
      return { ok: true, status: run.status, encounter: run.activeEncounter };
    }
    if (node.type === "treasure") {
      const goldGain = 28 + run.act * 10;
      run.gold += goldGain;
      const vaultCnt = countRelic(run, "rel_res_vault");
      if (vaultCnt > 0) run.gold += Math.min(40, Math.floor(run.gold * 0.12 * vaultCnt));
      run.pendingDraft = draftRelicChoices(run.relics, rng, { count: 3 });
      node.cleared = true;
      run.nodesCleared++;
      run.status = "reward";
      return { ok: true, status: "reward", goldGain, choices: run.pendingDraft };
    }
    if (node.type === "shop") {
      const asc = ASCENSION_TIERS[run.ascension] || ASCENSION_TIERS[0];
      const discount = Math.min(0.40, countRelic(run, "rel_res_coupon") * 0.20);
      let endlessShopMult = 1.0;
      if (run.endlessLoop > 0 && Array.isArray(run.endlessModifiers)) {
        for (const mod of run.endlessModifiers) if (mod.shopMult) endlessShopMult *= mod.shopMult;
      }
      const priceFactor = asc.shopMult * endlessShopMult * (1 - discount);
      const hasGildedSet = (run.relics || []).some((id) => RELIC_BY_ID[id]?.archetype === "high_tile") && (run.relics || []).some((id) => RELIC_BY_ID[id]?.archetype === "resource");
      const choices = draftRelicChoices(run.relics, rng, { count: 4 }).map((r) => ({
        relicId: r.id,
        price: Math.max(15, Math.round(r.cost * priceFactor)),
      }));
      run.pendingShop = {
        items: choices,
        shieldPrice: Math.round(45 * priceFactor),
        purgePrice: Math.round(35 * priceFactor),
        freeRerolls: countRelic(run, "rel_res_patron") + (hasGildedSet ? 1 : 0),
      };
      run.status = "shop";
      return { ok: true, status: "shop", shop: run.pendingShop };
    }
    if (node.type === "rest") {
      run.status = "rest";
      return { ok: true, status: "rest" };
    }
    // event or risk_trade
    const pool = node.type === "risk_trade"
      ? EXPEDITION_EVENTS.filter((e) => e.isRiskTrade)
      : EXPEDITION_EVENTS.filter((e) => !e.isRiskTrade);
    run.pendingEvent = pool[Math.floor(rng() * pool.length)] || EXPEDITION_EVENTS[0];
    run.status = "event";
    return { ok: true, status: "event", event: run.pendingEvent };
  }

  function applyRelicAcquireSideEffects(run, relicId) {
    if (relicId === "rel_risk_glass_cannon") {
      run.maxShields = 1;
      run.shields = Math.min(run.shields, 1);
    }
  }

  function advanceAfterNonEncounter(run, opts = {}) {
    const node = findNodeById(run, run.currentNodeId);
    const wasAlreadyCleared = Boolean(node && node.cleared);
    if (node) {
      if (!node.cleared) { node.cleared = true; run.nodesCleared++; }
    }
    if (!opts.skipVaultInterest && !wasAlreadyCleared && countRelic(run, "rel_res_vault")) {
      run.gold += Math.min(25, Math.floor(run.gold * 0.15));
    }
    run.pendingDraft = null;
    run.pendingShop = null;
    run.pendingEvent = null;
    run.status = "map";
    return { ok: true, status: "map" };
  }

  function pickDraftRelic(run, relicId) {
    if (run.status !== "reward") return { ok: false, error: "No pending draft" };
    if (!relicId || relicId === "skip") {
      const recStacks = countRelic(run, "rel_res_recycler");
      if (recStacks > 0) {
        run.gold += recStacks * 30;
        run.energy += recStacks;
      }
      return advanceAfterNonEncounter(run, { skipVaultInterest: true });
    }
    const ok = canAcquireRelic(run.relics, relicId);
    if (!ok.ok) return ok;
    run.relics.push(relicId);
    applyRelicAcquireSideEffects(run, relicId);
    return advanceAfterNonEncounter(run, { skipVaultInterest: true });
  }

  function resolveShopAction(run, action, payload = {}) {
    if (run.status !== "shop" || !run.pendingShop) return { ok: false, error: "Not in shop" };
    if (action === "leave") return advanceAfterNonEncounter(run);
    if (action === "reroll") {
      if (run.pendingShop.freeRerolls <= 0) return { ok: false, error: "No free rerolls left" };
      run.pendingShop.freeRerolls--;
      const rng = makeRng(`${run.seed}::shop_rr::${run.currentNodeId}::${run.pendingShop.freeRerolls}`);
      const asc = ASCENSION_TIERS[run.ascension] || ASCENSION_TIERS[0];
      const discount = Math.min(0.4, countRelic(run, "rel_res_coupon") * 0.2);
      const nextChoices = draftRelicChoices(run.relics, rng, { count: 4 });
      run.pendingShop.items = nextChoices.map((r) => ({
        relicId: r.id,
        price: Math.max(15, Math.round((r.cost || 45) * asc.shopMult * (1 - discount))),
      }));
      return { ok: true, shop: run.pendingShop };
    }
    if (action === "buy_relic") {
      const idx = run.pendingShop.items.findIndex((x) => x.relicId === payload.relicId);
      if (idx < 0) return { ok: false, error: "Relic not in shop" };
      const it = run.pendingShop.items[idx];
      if (run.gold < it.price) return { ok: false, error: "Not enough gold" };
      const chk = canAcquireRelic(run.relics, it.relicId);
      if (!chk.ok) return chk;
      run.gold -= it.price;
      run.relics.push(it.relicId);
      applyRelicAcquireSideEffects(run, it.relicId);
      run.pendingShop.items.splice(idx, 1);
      return { ok: true, gold: run.gold };
    }
    if (action === "buy_shield") {
      if (run.shields >= run.maxShields) return { ok: false, error: "Shields full" };
      if (run.gold < run.pendingShop.shieldPrice) return { ok: false, error: "Not enough gold" };
      run.gold -= run.pendingShop.shieldPrice;
      run.shields++;
      return { ok: true, shields: run.shields, gold: run.gold };
    }
    if (action === "purge_curse") {
      const cIdx = run.relics.findIndex((id) => RELIC_BY_ID[id]?.rarity === "curse");
      if (cIdx < 0) return { ok: false, error: "No curse to purge" };
      if (run.gold < run.pendingShop.purgePrice) return { ok: false, error: "Not enough gold" };
      run.gold -= run.pendingShop.purgePrice;
      run.relics.splice(cIdx, 1);
      return { ok: true, gold: run.gold };
    }
    return { ok: false, error: "Unknown shop action" };
  }

  function resolveRestAction(run, choice) {
    if (run.status !== "rest") return { ok: false, error: "Not at rest node" };
    if (choice === "shield") {
      run.shields = Math.min(run.maxShields, run.shields + 1);
    } else if (choice === "purge") {
      const cIdx = run.relics.findIndex((id) => RELIC_BY_ID[id]?.rarity === "curse");
      if (cIdx >= 0) run.relics.splice(cIdx, 1);
      else run.gold += 25;
    } else {
      run.gold += 30;
    }
    return advanceAfterNonEncounter(run);
  }

  function resolveEventChoice(run, optionId) {
    if (run.status !== "event" || !run.pendingEvent) return { ok: false, error: "No pending event" };
    const opt = run.pendingEvent.options.find((o) => o.id === optionId) || run.pendingEvent.options[run.pendingEvent.options.length - 1];
    const rng = makeRng(`ev::${run.seed}::${run.currentNodeId}::${opt.id}`);
    if (opt.goldCost && run.gold < opt.goldCost) return { ok: false, error: "Not enough gold" };
    if (opt.goldCost) run.gold -= opt.goldCost;
    const rew = opt.reward || {};
    if (rew.gold) run.gold += rew.gold;
    if (rew.energy) run.energy = Math.min(20, (run.energy || 0) + rew.energy);
    if (rew.shield) run.shields = Math.min(run.maxShields, run.shields + rew.shield);
    if (rew.consumable && Array.isArray(run.consumables)) run.consumables.push(rew.consumable);
    if (Array.isArray(rew.consumables) && Array.isArray(run.consumables)) {
      for (const cid of rew.consumables) run.consumables.push(cid);
    }
    if (rew.flagSet) {
      if (!run.storyFlags) run.storyFlags = {};
      run.storyFlags[rew.flagSet] = true;
      if (rew.flagSet === "helped_clockmaker") run.hiddenRouteUnlocked = true;
    }
    if (rew.secretBoss) run.selectedFinalBoss = rew.secretBoss;
    if (rew.purgeCurseOrGold) {
      const cIdx = run.relics.findIndex((id) => RELIC_BY_ID[id]?.rarity === "curse");
      if (cIdx >= 0) run.relics.splice(cIdx, 1);
      else run.gold += rew.purgeCurseOrGold;
    }
    if (rew.addCurse) {
      const curses = EXPEDITION_RELICS.filter((r) => r.rarity === "curse" && !run.relics.includes(r.id));
      if (curses.length) run.relics.push(curses[Math.floor(rng() * curses.length)].id);
    }
    if (rew.relicRarity) {
      const picks = draftRelicChoices(run.relics, rng, { count: 1, rarity: rew.relicRarity });
      if (picks.length) run.relics.push(picks[0].id);
    }
    return advanceAfterNonEncounter(run);
  }

  function clearSmallestPositiveTiles(grid, count = 1) {
    const tiles = [];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (grid[r][c] > 0) tiles.push([r, c, grid[r][c]]);
    tiles.sort((a, b) => a[2] - b[2]);
    let cleared = 0;
    for (let i = 0; i < Math.min(count, tiles.length - 1); i++) {
      grid[tiles[i][0]][tiles[i][1]] = 0;
      cleared++;
    }
    return cleared;
  }

  function stepExpeditionMove(run, dir) {
    if (!run || run.status !== "encounter" || !run.activeEncounter) return { moved: false, reason: "Not in encounter" };
    const enc = run.activeEncounter;
    const Eng = EngineRef();
    const Core = CoreRef();
    if (!Eng || !Core) return { moved: false, reason: "Engine unavailable" };

    // Boss Metronome Tyrant direction lock check
    if (enc.bossState && enc.bossState.lockedDir === dir) {
      return { moved: false, reason: "Direction locked by Boss telegraph" };
    }

    // Apply move (respecting obstacles / frozen tiles coded as -1)
    const preEmpties = enc.grid.flat().filter((v) => v === 0).length;
    const pre4Count = enc.grid.flat().filter((v) => v === 4).length;
    const mv = Eng.applyMove(enc.grid, dir, { mode: "normal", boardSize: 4 });
    if (!mv.moved) return { moved: false, reason: "Illegal direction" };

    enc.grid = mv.grid;
    enc.moves++;
    const merges = Number(mv.merges || 0);
    const maxMerged = Number(mv.maxMerged || 0);
    const post4Count = enc.grid.flat().filter((v) => v === 4).length;
    const forged8From4 = pre4Count - post4Count >= 2 && merges > 0;
    let stepScore = Number(mv.gained || 0);
    let mult = 1.0;
    if (!enc.relicGoldCaps) enc.relicGoldCaps = { coin: 0, dividend: 0, magnet: 0 };

    // 1. Directional & Rule-Bend Relics
    if (countRelic(run, "rel_risk_no_up_vow")) {
      if (dir === 0) stepScore = 0;
      else mult += 0.26;
    }
    if (dir === 2 && countRelic(run, "rel_rule_west_wind")) mult += 0.22 * countRelic(run, "rel_rule_west_wind");
    if (countRelic(run, "rel_rule_mirror_tax") && enc.lastDir >= 0) {
      const prevH = enc.lastDir === 2 || enc.lastDir === 3;
      const curH = dir === 2 || dir === 3;
      if (prevH !== curH) mult += 0.20;
    }
    enc.lastDir = dir;

    // 2. Chain Cascade Relics
    if (merges > 0) {
      enc.mergeStreak++;
      enc.noMergeStreak = 0;
      if (countRelic(run, "rel_chain_domino")) {
        mult += Math.min(0.20, merges * 0.04 * countRelic(run, "rel_chain_domino"));
      }
    } else {
      enc.mergeStreak = 0;
      enc.noMergeStreak++;
      if (countRelic(run, "curse_greedy_toll") && enc.noMergeStreak >= 3) {
        run.gold = Math.max(0, run.gold - 2);
        enc.noMergeStreak = 0;
      }
    }

    let energyGain = 0;
    if (merges >= 2) {
      const sp = countRelic(run, "rel_chain_spark");
      if (sp) {
        energyGain += sp;
        mult += 0.24 * sp;
        if (enc.sparkMoveTriggers < 2) { enc.maxMoves += 2; enc.sparkMoveTriggers++; }
      }
      const cn = countRelic(run, "rel_chain_coin");
      if (cn && enc.relicGoldCaps.coin < 30) {
        const gAdd = Math.min(30 - enc.relicGoldCaps.coin, 3 * cn);
        run.gold += gAdd;
        enc.relicGoldCaps.coin += gAdd;
        enc.goldEarnedFromRelics += gAdd;
      }
    }
    if (countRelic(run, "rel_chain_echo") && enc.mergeStreak > 0 && enc.mergeStreak % 3 === 0) {
      mult += 0.30;
      energyGain += 1;
    }
    if (countRelic(run, "rel_chain_surge") && enc.mergeStreak >= 5 && enc.overclockTriggers < 2) {
      enc.maxMoves += 2;
      enc.overclockTriggers++;
      enc.mergeStreak = 0;
    }

    // 3. Space & High-Tile & Economy & Risk-Reward Relics
    const empties = enc.grid.flat().filter((v) => v === 0).length;
    const maxTile = Eng.getGridMaxTile(enc.grid);
    const inCorner = enc.grid[0][0] === maxTile || enc.grid[0][3] === maxTile || enc.grid[3][0] === maxTile || enc.grid[3][3] === maxTile;
    if (inCorner && maxTile >= 16) enc.cornerStreak++; else enc.cornerStreak = 0;

    if (empties >= 7 && countRelic(run, "rel_space_dividend")) {
      const st = countRelic(run, "rel_space_dividend");
      mult += 0.08 * st;
      if (enc.relicGoldCaps.dividend < 24) {
        const gAdd = Math.min(24 - enc.relicGoldCaps.dividend, 2 * st);
        run.gold += gAdd;
        enc.relicGoldCaps.dividend += gAdd;
        enc.goldEarnedFromRelics += gAdd;
      }
    }
    if (countRelic(run, "rel_space_corner_oath") && enc.cornerStreak > 0 && enc.cornerStreak % 8 === 0) {
      energyGain += countRelic(run, "rel_space_corner_oath");
      run.gold += 5 * countRelic(run, "rel_space_corner_oath");
    }
    if (preEmpties <= 2 && merges > 0 && countRelic(run, "rel_space_sanctuary")) {
      mult += 0.35;
      energyGain += 1;
    }
    if (countRelic(run, "rel_space_tidy")) {
      const tel = Eng.computeLiveHudTelemetry(enc.grid, { score: enc.score });
      if (tel && tel.monotonicityPct >= 75) mult += 0.18;
    }
    if (countRelic(run, "rel_high_monolith")) {
      const mxCount = enc.grid.flat().filter((v) => v === maxTile).length;
      if (mxCount === 1 && maxTile >= 32) mult += 0.16;
    }
    if (countRelic(run, "rel_high_decree") && maxMerged >= 16) {
      const dc = countRelic(run, "rel_high_decree");
      mult += (maxMerged >= 32 ? 0.32 : 0.16) * dc;
      energyGain += (maxMerged >= 32 ? 2 : 1) * dc;
      if (maxTile >= 64 && !enc.decree64BonusUsed) { enc.decree64BonusUsed = true; enc.maxMoves += 5; }
    }
    if (countRelic(run, "rel_high_crown") && maxMerged >= 128) mult += 0.45;
    if (merges >= 2 && countRelic(run, "rel_chain_supernova")) {
      energyGain = Math.max(1, energyGain) * 2;
      mult += 0.25;
    }
    if (countRelic(run, "rel_res_reserve")) mult += Math.min(0.35, Math.floor(run.gold / 25) * 0.05);
    if (countRelic(run, "rel_risk_glass_cannon")) mult += 0.45;
    if (countRelic(run, "rel_risk_tightrope")) {
      mult += 0.34;
      if (maxMerged >= 32 && (enc.tightropeRefills || 0) < 2) { enc.tightropeRefills = (enc.tightropeRefills || 0) + 1; enc.maxMoves += 2; }
    }
    if (countRelic(run, "rel_risk_adrenaline")) {
      if (empties <= 6) mult += 0.40;
      if (empties <= 5 && merges > 0) {
        energyGain += 1;
        if (!enc.adrenalineSurgeUsed && maxTile >= 64) { enc.adrenalineSurgeUsed = true; enc.maxMoves += 3; }
      }
      else if (empties >= 11) mult = Math.max(0.5, mult - 0.10);
    }
    if ((enc.type === "elite" || enc.type === "boss") && countRelic(run, "rel_risk_blood_dice")) mult += 0.32;
    if (countRelic(run, "rel_res_magnet") && forged8From4 && enc.relicGoldCaps.magnet < 18) {
      const mAdd = Math.min(18 - enc.relicGoldCaps.magnet, countRelic(run, "rel_res_magnet"));
      run.gold += mAdd;
      enc.relicGoldCaps.magnet += mAdd;
      enc.goldEarnedFromRelics += mAdd;
    }

    // Milestone forge rewards
    if (countRelic(run, "rel_high_mint")) {
      for (const [tVal, gVal] of [[64, 6], [128, 10], [256, 16], [512, 24]]) {
        if (maxTile >= tVal && !enc.forgedMilestones[tVal]) {
          enc.forgedMilestones[tVal] = true;
          run.gold += gVal * countRelic(run, "rel_high_mint");
        }
      }
    }
    if (countRelic(run, "rel_high_ember") && maxTile >= 256 && !enc.anvilEmberUsed) {
      enc.anvilEmberUsed = true;
      enc.maxMoves += 4;
    }

    // Apply capped multiplier (prevent runaway exponential scaling: hard cap 2.6x)
    mult = Math.min(2.6, mult);
    const gainedFinal = Math.round(stepScore * mult);
    enc.score += gainedFinal;
    run.totalScore += gainedFinal;
    run.energy = Math.min(20, run.energy + energyGain);

    // Auto-clear energy coil
    if (countRelic(run, "rel_chain_vacuum") && run.energy >= 6) {
      run.energy -= 6;
      clearSmallestPositiveTiles(enc.grid, 1);
    }
    // Periodic Space/Rule-Bend triggers
    if (countRelic(run, "rel_space_breeze") && enc.moves % 10 === 0 && empties >= 6) {
      for (let r = 0; r < 4; r++) {
        let done = false;
        for (let c = 0; c < 4; c++) if (enc.grid[r][c] === 2) { enc.grid[r][c] = 4; done = true; break; }
        if (done) break;
      }
    }
    if (countRelic(run, "rel_rule_prism_pulse") && enc.moves % 9 === 0) {
      const countsMap = new Map();
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        const v = enc.grid[r][c];
        if (v > 0 && v <= 64) {
          if (!countsMap.has(v)) countsMap.set(v, []);
          countsMap.get(v).push([r, c]);
        }
      }
      const vals = [...countsMap.keys()].sort((a, b) => a - b);
      for (const v of vals) {
        if (countsMap.get(v).length >= 2) {
          const [[r1, c1], [r2, c2]] = countsMap.get(v);
          enc.grid[r1][c1] = v * 2;
          enc.grid[r2][c2] = 0;
          break;
        }
      }
    }

    // Expire temporary Curse Heavy Stone
    if (enc.stoneCell && enc.stoneTurnsLeft > 0) {
      enc.stoneTurnsLeft--;
      if (enc.stoneTurnsLeft === 0 && enc.grid[enc.stoneCell[0]][enc.stoneCell[1]] === -1) {
        enc.grid[enc.stoneCell[0]][enc.stoneCell[1]] = 0;
        enc.stoneCell = null;
      }
    }

    // 4. Spawn next tile (with Cascade Engine cooldown & Boss Fourfold Forge waves)
    const skipSpawn = countRelic(run, "rel_chain_cadence") && merges >= 3 && (enc.moves - enc.lastFreeSpawnMove >= 5);
    if (skipSpawn) {
      enc.lastFreeSpawnMove = enc.moves;
    } else {
      const asc = ASCENSION_TIERS[run.ascension] || ASCENSION_TIERS[0];
      let prob4 = asc.prob4;
      if (countRelic(run, "rel_risk_pure2")) prob4 = 0;
      else {
        if (countRelic(run, "rel_high_catalyst") && maxTile >= 128) prob4 += 0.14;
        if (countRelic(run, "curse_volatile_spark")) prob4 += 0.10;
      }
      if (enc.bossState && enc.bossState.bossId === "boss_fourfold") {
        const wave = Math.floor(enc.moves / 4) % 2;
        const left = 4 - (enc.moves % 4);
        prob4 = wave === 0 ? 0.0 : 0.55;
        enc.bossState.telegraphEn = wave === 0
          ? `Wave A (Pure 2s) · ${left} moves until 55% 4-Tile Wave`
          : `Wave B (55% 4-Tiles) · ${left} moves until Pure-2 Wave`;
        enc.bossState.telegraphZh = wave === 0
          ? `纯 2 潮汐 · 还有 ${left} 步切换至高 4 潮 (55%)`
          : `高 4 潮汐 (55%) · 还有 ${left} 步切换至纯 2 潮`;
        enc.bossState.telegraphText = enc.bossState.telegraphEn;
      }
      prob4 = Math.max(0, Math.min(0.60, prob4));
      const rng = makeRng(`${enc.rngSeed}::sp::${enc.moves}`);
      const empCells = [];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (enc.grid[r][c] === 0) empCells.push([r, c]);
      if (empCells.length) {
        const [sr, sc] = empCells[Math.floor(rng() * empCells.length)];
        enc.grid[sr][sc] = rng() < prob4 ? 4 : 2;
      }
    }

    // 5. Predictable Telegraphed Boss Post-Move Mechanics
    if (enc.bossState) {
      const bs = enc.bossState;
      const dirArrows = ["↑", "↓", "←", "→"];
      if (bs.delayTurns > 0) {
        bs.delayTurns--;
        bs.lockedDir = -1;
        bs.telegraphEn = `Boss Telegraph Delayed (${bs.delayTurns} moves remaining)`;
        bs.telegraphZh = `Boss 机制已被延缓（剩余 ${bs.delayTurns} 步安全窗口）`;
        bs.telegraphText = bs.telegraphEn;
      } else if (bs.bossId === "boss_metronome") {
        bs.lockedDir = dir;
        bs.telegraphEn = `Locked Direction: ${dirArrows[dir]} (choose another direction next)`;
        bs.telegraphZh = `下步禁用方向：${dirArrows[dir]}（请切换其他方向）`;
        bs.telegraphText = bs.telegraphEn;
      } else if (bs.bossId === "boss_frost_sentinel") {
        if (bs.frozenTurns > 0) {
          bs.frozenTurns--;
          if (bs.frozenTurns === 0 && bs.frozenCell && enc.grid[bs.frozenCell[0]][bs.frozenCell[1]] === -1) {
            enc.grid[bs.frozenCell[0]][bs.frozenCell[1]] = 0;
            bs.frozenCell = null;
          }
        }
        if (enc.moves % 4 === 0 && bs.nextFreezeCell) {
          const [fr, fc] = bs.nextFreezeCell;
          if (enc.grid[fr][fc] === 0) {
            enc.grid[fr][fc] = -1;
            bs.frozenCell = [fr, fc];
            bs.frozenTurns = 2;
          }
          const emp = [];
          for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (enc.grid[r][c] === 0) emp.push([r, c]);
          bs.nextFreezeCell = emp.length ? emp[enc.moves % emp.length] : null;
        }
        const untilFreeze = 4 - (enc.moves % 4);
        bs.telegraphEn = bs.nextFreezeCell ? `Next Freeze Telegraphed: (${bs.nextFreezeCell[0] + 1},${bs.nextFreezeCell[1] + 1}) in ${untilFreeze} moves` : "No empty cell to freeze";
        bs.telegraphZh = bs.nextFreezeCell ? `霜冻预告：${untilFreeze} 步后冻结 (${bs.nextFreezeCell[0] + 1},${bs.nextFreezeCell[1] + 1}) 格` : "暂无空位可冻结";
        bs.telegraphText = bs.telegraphEn;
      } else if (bs.bossId === "boss_architect") {
        if (enc.moves % 6 === 0) {
          if (bs.pillarCell && enc.grid[bs.pillarCell[0]][bs.pillarCell[1]] === -1) enc.grid[bs.pillarCell[0]][bs.pillarCell[1]] = 0;
          if (bs.nextPillarCell && enc.grid[bs.nextPillarCell[0]][bs.nextPillarCell[1]] === 0) {
            enc.grid[bs.nextPillarCell[0]][bs.nextPillarCell[1]] = -1;
            bs.pillarCell = bs.nextPillarCell.slice();
          }
          const emp = [];
          for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (enc.grid[r][c] === 0) emp.push([r, c]);
          bs.nextPillarCell = emp.length ? emp[enc.moves % emp.length] : null;
        }
        const untilShift = 6 - (enc.moves % 6);
        bs.telegraphEn = bs.nextPillarCell ? `Pillar shifts to (${bs.nextPillarCell[0] + 1},${bs.nextPillarCell[1] + 1}) in ${untilShift} moves` : "Pillar dormant";
        bs.telegraphZh = bs.nextPillarCell ? `石柱预告：${untilShift} 步后移至 (${bs.nextPillarCell[0] + 1},${bs.nextPillarCell[1] + 1}) 格` : "石柱休眠中";
        bs.telegraphText = bs.telegraphEn;
      } else if (bs.bossId === "boss_taxman") {
        if (maxMerged >= 32) bs.taxMergedInCycle = 1;
        if (enc.moves % 10 === 0) {
          if (!bs.taxMergedInCycle) {
            const penalty = enc.score - Math.round(enc.score * 0.90);
            enc.score -= penalty;
            run.totalScore = Math.max(0, run.totalScore - penalty);
          }
          bs.taxMergedInCycle = 0;
        }
        const leftTax = 10 - (enc.moves % 10);
        bs.telegraphEn = bs.taxMergedInCycle ? "Cycle >=32 Merge Quota: MET ✓" : `Quota: Merge >=32 within ${leftTax} moves`;
        bs.telegraphZh = bs.taxMergedInCycle ? "本轮 ≥32 合并配额已达标 ✓" : `税官配额：${leftTax} 步内需合成至少 1 次 ≥32`;
        bs.telegraphText = bs.telegraphEn;
      } else if (bs.bossId === "boss_singularity") {
        if (bs.phase === 1 && maxTile >= 256) bs.phase = 2;
        if (bs.phase === 2) {
          bs.lockedDir = enc.moves % 2 === 0 ? dir : -1;
          bs.telegraphEn = `Phase II (Reach 512) · ${bs.lockedDir >= 0 ? "Locked " + dirArrows[bs.lockedDir] : "All dirs open"}`;
          bs.telegraphZh = `阶段 II（冲刺 512）· ${bs.lockedDir >= 0 ? "下步禁用 " + dirArrows[bs.lockedDir] : "全方向开放"}`;
          bs.telegraphText = bs.telegraphEn;
        } else {
          if (enc.moves > 0 && enc.moves % 6 === 0) {
            const gravDir = (Math.floor(enc.moves / 6) % 2 === 0) ? 1 : 2;
            const gMv = Eng.applyMove(enc.grid, gravDir, { mode: "normal", boardSize: 4 });
            if (gMv.moved) {
              enc.grid = gMv.grid;
              enc.score += Number(gMv.gained || 0);
              run.totalScore += Number(gMv.gained || 0);
            }
          }
          const nextGrav = (Math.floor(enc.moves / 6) + 1) % 2 === 0 ? "↓" : "←";
          const leftGrav = 6 - (enc.moves % 6);
          bs.telegraphEn = `Phase I (Reach 256) · Gravity pulse (${nextGrav}) in ${leftGrav} moves`;
          bs.telegraphZh = `阶段 I（达成 256）· ${leftGrav} 步后触发重力脉冲（${nextGrav}）`;
          bs.telegraphText = bs.telegraphEn;
        }
      } else if (bs.bossId === "boss_chronos_architect") {
        if (enc.moves > 0 && enc.moves % 5 === 0) {
          // Rotate center 2x2 clockwise: (1,1)->(1,2)->(2,2)->(2,1)->(1,1)
          const g = enc.grid;
          const tmp = g[1][1];
          g[1][1] = g[2][1];
          g[2][1] = g[2][2];
          g[2][2] = g[1][2];
          g[1][2] = tmp;
        }
        const leftRot = 5 - (enc.moves % 5);
        bs.telegraphEn = `Chronos Rotation: Center 2x2 rotates clockwise in ${leftRot} moves`;
        bs.telegraphZh = `时序旋转预告：${leftRot} 步后中心 2×2 区域顺时针旋转 90°`;
        bs.telegraphText = bs.telegraphEn;
      }
    }

    run.replayLog.push({ nodeId: enc.nodeId, move: enc.moves, dir, gained: gainedFinal, maxTile: Eng.getGridMaxTile(enc.grid) });

    // 6. Check Encounter Victory / Shield Rescue / Defeat
    const finalMax = Eng.getGridMaxTile(enc.grid);
    const crownDiscount = countRelic(run, "rel_high_crown") ? 0.85 : 1.0;
    const won = finalMax >= enc.targetTile || enc.score >= Math.round(enc.targetScore * crownDiscount);
    if (won) {
      return settleEncounterWin(run);
    }

    const legalDirs = [0, 1, 2, 3].filter((d) => (!enc.bossState || enc.bossState.lockedDir !== d) && Eng.applyMove(enc.grid, d, { mode: "normal", boardSize: 4 }).moved);
    if (legalDirs.length === 0) {
      // Eternal Citadel free corner rescue
      if (countRelic(run, "rel_space_citadel") && !enc.citadelUsed && inCorner) {
        enc.citadelUsed = true;
        clearSmallestPositiveTiles(enc.grid, 2);
        return { moved: true, rescued: "citadel", encounter: enc };
      }
      // Shield revival
      if (run.shields > 0) {
        run.shields--;
        const extra = countRelic(run, "rel_rule_phoenix_seal") ? 1 : 0;
        clearSmallestPositiveTiles(enc.grid, 2 + extra);
        if (extra) enc.maxMoves += 4;
        return { moved: true, rescued: "shield", shieldsLeft: run.shields, encounter: enc };
      }
      return settleEncounterDefeat(run, "deadlock");
    }

    if (enc.moves >= enc.maxMoves) {
      if (run.shields > 0) {
        run.shields--;
        const bonusMoves = 12 + (countRelic(run, "rel_rule_phoenix_seal") ? 4 : 0);
        enc.maxMoves += bonusMoves;
        return { moved: true, rescued: "shield_moves", shieldsLeft: run.shields, bonusMoves, encounter: enc };
      }
      return settleEncounterDefeat(run, "out_of_moves");
    }

    return { moved: true, gained: gainedFinal, encounter: enc };
  }

  function settleEncounterWin(run) {
    const enc = run.activeEncounter;
    const node = findNodeById(run, enc.nodeId);
    if (node) { node.cleared = true; run.nodesCleared++; }
    let goldReward = enc.type === "boss" ? 55 : (enc.type === "elite" ? 38 : 24);
    if (countRelic(run, "rel_risk_tightrope")) goldReward += 28;
    if (countRelic(run, "rel_res_patron")) goldReward += 20;
    run.gold += goldReward;
    if (countRelic(run, "rel_res_vault")) run.gold += Math.min(25, Math.floor(run.gold * 0.15));
    if ((enc.type === "elite" || enc.type === "boss") && countRelic(run, "rel_risk_blood_dice") && (enc.maxMoves - enc.moves) >= 6) {
      run.shields = Math.min(run.maxShields, run.shields + 1);
    }

    if (enc.type === "boss") {
      run.bossesDefeated.push(enc.bossId);
      run.activeEncounter = null;
      if (run.act >= 3) {
        run.status = "victory";
        run.endedAt = Date.now();
        return { moved: true, encounterWon: true, runVictory: true, goldReward };
      }
      run.act++;
      run.row = -1;
      run.currentNodeId = null;
      const rng = makeRng(`bossrew::${run.seed}::a${run.act}`);
      run.pendingDraft = draftRelicChoices(run.relics, rng, { count: 3 });
      run.status = "reward";
      return { moved: true, encounterWon: true, actCleared: run.act - 1, goldReward, choices: run.pendingDraft };
    }

    const rng = makeRng(`rew::${run.seed}::${enc.nodeId}`);
    run.pendingDraft = draftRelicChoices(run.relics, rng, { count: 3 });
    run.activeEncounter = null;
    run.status = "reward";
    return { moved: true, encounterWon: true, goldReward, choices: run.pendingDraft };
  }

  function settleEncounterDefeat(run, cause) {
    run.lastEncounterMaxTile = run.activeEncounter ? (EngineRef()?.getGridMaxTile(run.activeEncounter.grid) || 0) : (run.lastEncounterMaxTile || 0);
    run.status = "defeated";
    run.failureCause = cause;
    run.endedAt = Date.now();
    const analysis = analyzeExpeditionFailure(run);
    run.activeEncounter = null;
    return { moved: true, defeated: true, failureCause: cause, analysis };
  }

  function analyzeExpeditionFailure(run) {
    const arch = detectBuildArchetype(run.relics);
    const curses = run.relics.filter((id) => RELIC_BY_ID[id]?.rarity === "curse").length;
    const enc = run.activeEncounter;
    const reasons = [];
    const reasonsZh = [];
    if (run.failureCause === "out_of_moves") {
      reasons.push("Move tempo exhausted before reaching milestone — consider Space/High-Tile relics or faster mid-tile consolidation.");
      reasonsZh.push("步数耗尽仍未达成目标——建议优先选择步数/高阶类遗物，或在营地保留护盾与时之沙漏。");
    } else if (run.failureCause === "deadlock") {
      reasons.push("Board deadlocked with 0 Shields left — prioritize corner anchoring or Rest Camp shield recovery.");
      reasonsZh.push("棋盘死局且护盾已耗尽——建议稳守角位，并在篝火营地及时修补护盾。");
    }
    if (curses >= 2) {
      reasons.push(`Carried ${curses} active curses — visit Rest or Shop nodes to purge curses before Boss acts.`);
      reasonsZh.push(`携带了 ${curses} 枚诅咒——建议在 Boss 战前前往篝火或商店净化诅咒。`);
    }
    if (run.gold >= 90) {
      reasons.push(`Ended with ${run.gold} unspent Gold — spend aggressively at Shop nodes before Act Bosses.`);
      reasonsZh.push(`结束时仍剩余 ${run.gold} 金币——建议在 Boss 前的商队营地积极购入遗物或锻造升级。`);
    }
    const summaryEn = reasons[0] || "Wards shattered before reaching the summit — refine your relic synergy and try again.";
    const summaryZh = reasonsZh[0] || "护盾与步履止步于数穹回廊，调整遗物协同与路线规划即可再破僵局。";
    return {
      failureCause: run.failureCause || "none",
      actReached: run.act,
      nodesCleared: run.nodesCleared,
      archetype: arch.primary,
      activeCurses: curses,
      finalMaxTile: enc ? EngineRef()?.getGridMaxTile(enc.grid) : (run.lastEncounterMaxTile || 0),
      summary: summaryEn,
      summaryEn,
      summaryZh,
      recommendations: reasons,
      recommendationsZh: reasonsZh,
    };
  }

  // =========================================================================
  // 7. MULTI-SEED MULTI-ARCHETYPE BALANCE SIMULATION SUITE (Sec 3.3 & 15)
  // =========================================================================
  function runExpeditionBalanceSuite(opts = {}) {
    const AI = AIRef();
    const Eng = EngineRef();
    const seedsPerArch = Math.max(2, Math.min(8, Number(opts.seedsPerArchetype || 3)));
    const ascension = Number(opts.ascension || 0);
    const solver = AI ? new AI.SolverEngine() : null;

    const starterKits = {
      chain: ["rel_chain_spark", "rel_chain_domino"],
      space: ["rel_space_dividend", "rel_space_buffer"],
      high_tile: ["rel_high_mint", "rel_high_decree"],
      resource: ["rel_res_coupon", "rel_res_reserve"],
      risk_reward: ["rel_risk_adrenaline", "rel_risk_tightrope"],
      rule_bend: ["rel_rule_west_wind", "rel_rule_time_dilation"],
    };

    const byArchetype = {};
    let totalSimulatedEncounters = 0;
    let infiniteLoopDetected = false;

    for (const [archId, kit] of Object.entries(starterKits)) {
      let wins = 0, totalScore = 0, totalBosses = 0, totalNodes = 0;
      for (let s = 0; s < seedsPerArch; s++) {
        // Paired identical seeds across all 6 archetypes for statistically fair balance comparison
        const run = createExpeditionRun({ seed: `BAL-PAIRED-${s}`, ascension, startingRelics: kit });
        let safetySteps = 0;
        while (run.status !== "victory" && run.status !== "defeated" && safetySteps < 60) {
          safetySteps++;
          if (run.status === "map") {
            const optsIds = getSelectableNodeIds(run);
            if (!optsIds.length) break;
            enterNode(run, optsIds[s % optsIds.length]);
          } else if (run.status === "encounter") {
            totalSimulatedEncounters++;
            let encGuard = 0;
            while (run.status === "encounter" && encGuard < 360) {
              encGuard++;
              const enc = run.activeEncounter;
              let bestDir = -1;
              if (AI && solver) {
                const res = AI.evaluateDirectionsExpectimax(enc.grid, 1, solver);
                const sArr = res && (res.scores || res.dirScores);
                if (res && sArr) {
                  let bestSc = -Infinity;
                  for (let d = 0; d < 4; d++) {
                    if (enc.bossState && enc.bossState.lockedDir === d) continue;
                    if (typeof sArr[d] === "number" && Number.isFinite(sArr[d]) && sArr[d] > bestSc && Eng.applyMove(enc.grid, d, { mode: "normal", boardSize: 4 }).moved) {
                      bestSc = sArr[d];
                      bestDir = d;
                    }
                  }
                }
              }
              if (bestDir < 0) {
                for (let d = 0; d < 4; d++) {
                  if (enc.bossState && enc.bossState.lockedDir === d) continue;
                  if (Eng.applyMove(enc.grid, d, { mode: "normal", boardSize: 4 }).moved) { bestDir = d; break; }
                }
              }
              if (bestDir < 0) {
                settleEncounterDefeat(run, "deadlock");
                break;
              }
              stepExpeditionMove(run, bestDir);
            }
            if (encGuard >= 360) infiniteLoopDetected = true;
          } else if (run.status === "reward") {
            const match = (run.pendingDraft || []).find((r) => r.archetype === archId) || (run.pendingDraft || [])[0];
            pickDraftRelic(run, match ? match.id : "skip");
          } else if (run.status === "shop") {
            const buyable = (run.pendingShop?.items || []).find((i) => i.price <= run.gold);
            if (buyable) resolveShopAction(run, "buy_relic", { relicId: buyable.relicId });
            resolveShopAction(run, "leave");
          } else if (run.status === "rest") {
            resolveRestAction(run, run.shields < run.maxShields ? "shield" : "gold");
          } else if (run.status === "event") {
            const safeOpt = run.pendingEvent?.options?.[run.pendingEvent.options.length - 1];
            resolveEventChoice(run, safeOpt ? safeOpt.id : "decline");
          }
        }
        if (run.status === "victory") wins++;
        totalScore += run.totalScore;
        totalBosses += run.bossesDefeated.length;
        totalNodes += run.nodesCleared;
      }
      byArchetype[archId] = {
        trials: seedsPerArch,
        winRatePct: Math.round((wins / seedsPerArch) * 100),
        avgScore: Math.round(totalScore / seedsPerArch),
        avgBossesDefeated: Number((totalBosses / seedsPerArch).toFixed(2)),
        avgNodesCleared: Number((totalNodes / seedsPerArch).toFixed(1)),
      };
    }

    const avgScores = Object.values(byArchetype).map((x) => x.avgScore);
    const maxScore = Math.max(...avgScores);
    const minScore = Math.max(1, Math.min(...avgScores));
    const dominanceRatio = Number((maxScore / minScore).toFixed(2));

    return {
      ok: !infiniteLoopDetected && dominanceRatio <= 3.0,
      ascension,
      seedsPerArchetype: seedsPerArch,
      totalSimulatedEncounters,
      infiniteLoopDetected,
      dominanceRatio,
      relicCount: EXPEDITION_RELICS.length,
      bossCount: EXPEDITION_BOSSES.length,
      archetypeCount: ARCHETYPES.length,
      byArchetype,
    };
  }

  const api = {
    NODE_TYPES,
    RARITIES,
    ARCHETYPES,
    ASCENSION_TIERS,
    EXPEDITION_RELICS,
    RELICS: EXPEDITION_RELICS,
    RELIC_BY_ID,
    EXPEDITION_BOSSES,
    BOSS_BY_ID,
    EXPEDITION_EVENTS,
    getDailyExpeditionSeed,
    getWeeklyExpeditionConfig,
    generateExpeditionMap,
    canAcquireRelic,
    draftRelicChoices,
    detectBuildArchetype,
    createExpeditionRun,
    getSelectableNodeIds,
    findNodeById,
    enterNode,
    pickDraftRelic,
    resolveShopAction,
    resolveRestAction,
    resolveEventChoice,
    stepExpeditionMove,
    settleEncounterWin,
    analyzeExpeditionFailure,
    runExpeditionBalanceSuite,
  };

  root.Game2048Expedition = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
