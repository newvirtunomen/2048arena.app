/* 2048 Arena v4.0.0 — Expedition 4.0: Roles, Active/Passive Pipeline, Relic Evolutions,
 * Chained Events, Hidden Routes, Mechanical Endless Scaling & Causal Build Analyzer (Sec 5).
 * Builds cleanly atop js/expedition.js (preserving all 44 v3 relics, 6 bosses & Ascension 0-5).
 */
(function (root) {
  "use strict";

  const Exp3Ref = () => root.Game2048Expedition || (typeof require === "function" ? require("./expedition.js") : null);
  const V4Ref = () => root.Game2048EngineV4 || (typeof require === "function" ? require("./engine_v4.js") : null);
  const EngRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);

  // Canonical effect priority & separation pipeline (Sec 5.2)
  const EFFECT_PIPELINE_ORDER = Object.freeze([
    "env_effect",
    "curse",
    "passive",
    "relic",
    "status",
    "active",
    "consumable",
  ]);

  // 6 Distinct Starting Roles (Sec 5.1) — Different mechanics & tradeoffs, ZERO strict power creep
  const EXPEDITION_ROLES = Object.freeze([
    {
      id: "architect",
      nameEn: "Architect",
      nameZh: "建筑师",
      archetypeFocus: "space",
      startGoldDelta: 0,
      startShieldDelta: 0,
      startEnergy: 3,
      startRelic: "rel_space_buffer",
      passiveEn: "Blueprint Anchor: First corner drift per encounter is forgiven (+2 moves).",
      passiveZh: "蓝图锚定：每场挑战首次最大块离角额外补偿 +2 步。",
      activeSkill: {
        id: "act_blueprint_swap",
        nameEn: "Spatial Shift",
        nameZh: "空间换位",
        energyCost: 4,
        cooldown: 4,
        descEn: "Swaps your highest tile into the nearest open corner or clears 1 smallest clutter tile.",
        descZh: "将最大方块移向最优角位或清除 1 枚最小障碍杂块。",
      },
    },
    {
      id: "alchemist",
      nameEn: "Alchemist",
      nameZh: "炼金术士",
      archetypeFocus: "high_tile",
      startGoldDelta: 5,
      startShieldDelta: 0,
      startEnergy: 3,
      startRelic: "rel_high_mint",
      passiveEn: "Transmute Yield: Forging >=64 grants +1 Energy (max 3/encounter).",
      passiveZh: "炼金提纯：合成 ≥64 额外获得 +1 能量（每战上限 +3）。",
      activeSkill: {
        id: "act_transmute",
        nameEn: "Crucible Transmute",
        nameZh: "坩埚升阶",
        energyCost: 5,
        cooldown: 5,
        descEn: "Spend 15 Gold + 5 Energy to upgrade one 4..16 tile up a rank.",
        descZh: "消耗 15 金币与 5 能量，将 1 枚 4~16 方块升阶翻倍。",
      },
    },
    {
      id: "strategist",
      nameEn: "Strategist",
      nameZh: "战略家",
      archetypeFocus: "chain",
      startGoldDelta: 0,
      startShieldDelta: 0,
      startEnergy: 4,
      startRelic: "rel_space_tidy",
      passiveEn: "Foresight: Previews the next 3 deterministic spawn values before moving.",
      passiveZh: "先手预判：实时透视接下来 3 步确定性出块序列。",
      activeSkill: {
        id: "act_foresight_skip",
        nameEn: "Calculated Pause",
        nameZh: "精密控块",
        energyCost: 4,
        cooldown: 4,
        descEn: "Delays Boss telegraph by +2 moves and restores +2 remaining encounter moves.",
        descZh: "延缓 Boss 预告 2 回合，并恢复 +2 剩余步数。",
      },
    },
    {
      id: "engineer",
      nameEn: "Engineer",
      nameZh: "工程师",
      archetypeFocus: "rule_bend",
      startGoldDelta: 0,
      startShieldDelta: 0,
      startEnergy: 4,
      startRelic: "rel_chain_spark",
      passiveEn: "Clockwork Dynamo: Every 5 moves generates +1 Energy automatically.",
      passiveZh: "发条动力炉：每移动 5 步自动产出 +1 能量。",
      activeSkill: {
        id: "act_overclock_vent",
        nameEn: "Dynamo Vent",
        nameZh: "动力泄压",
        energyCost: 4,
        cooldown: 4,
        descEn: "Removes up to 2 tiles of value 2 (never emptying board) and grants +2 encounter moves.",
        descZh: "清除棋盘上最多 2 枚数字 2 方块（至少保留 2 块）并回复 +2 步数。",
      },
    },
    {
      id: "merchant",
      nameEn: "Merchant",
      nameZh: "商旅家",
      archetypeFocus: "resource",
      startGoldDelta: 35,
      startShieldDelta: -1, // Deliberate risk-reward tradeoff: richer start, 1 fewer shield!
      startEnergy: 2,
      startRelic: "rel_res_coupon",
      passiveEn: "Guild Credit: Starts with +35 Gold (-1 Shield); skipping drafts grants +15 bonus Gold.",
      passiveZh: "商会信用：开局 +35 金币（初始护盾 -1）；跳过遗物选秀额外 +15 金币。",
      activeSkill: {
        id: "act_liquidate",
        nameEn: "Bribe Tempo",
        nameZh: "金币买步",
        energyCost: 2,
        cooldown: 4,
        descEn: "Spend 25 Gold + 2 Energy to gain +4 encounter moves and +3 Energy.",
        descZh: "花费 25 金币与 2 能量换取 +4 步数上限与 +3 能量。",
      },
    },
    {
      id: "wanderer",
      nameEn: "Wanderer",
      nameZh: "漫游者",
      archetypeFocus: "risk_reward",
      startGoldDelta: 10,
      startShieldDelta: 0,
      startEnergy: 3,
      startRelic: "rel_chain_domino",
      passiveEn: "Hybrid Instinct: Cross-archetype Set Bonuses require 1 fewer relic from secondary branch.",
      passiveZh: "混搭直觉：更易触发跨流派套装协同，并在第 2/3 幕免费刷新 1 次选秀。",
      activeSkill: {
        id: "act_adaptive_pivot",
        nameEn: "Adaptive Pivot",
        nameZh: "临场变阵",
        energyCost: 3,
        cooldown: 3,
        descEn: "Boosts next move score +35% and grants +1 Energy if board has <=6 empties.",
        descZh: "下次移动得分 +35%，若当前空位 ≤6 则额外返还 +1 能量。",
      },
    },
  ]);

  const EXPEDITION_CONSUMABLES = Object.freeze([
    { id: "cons_clear_vial", nameEn: "Clearance Vial", nameZh: "清障合剂", cost: 25, descEn: "Single-use: clears 2 smallest clutter tiles immediately.", descZh: "消耗品：立即清除 2 枚最小杂块。" },
    { id: "cons_flux_flask", nameEn: "Flux Flask", nameZh: "充能药瓶", cost: 20, descEn: "Single-use: restores +5 Energy and resets Active Skill cooldown.", descZh: "消耗品：立即回复 +5 能量并重置主动技能冷却。" },
    { id: "cons_tempo_sand", nameEn: "Hourglass Sand", nameZh: "时之沙漏", cost: 28, descEn: "Single-use: grants +5 moves in the current encounter.", descZh: "消耗品：当前挑战立即 +5 剩余步数。" },
    { id: "cons_double_scroll", nameEn: "Double Scroll", nameZh: "翻倍卷轴", cost: 32, descEn: "Fused Tactical Item: upgrades one 4..32 tile ×2 immediately.", descZh: "融合道具：将场上 1 枚 4~32 方块直接翻倍升阶。" },
    { id: "cons_shuffle_orb", nameEn: "Chaos Shuffle", nameZh: "混沌洗牌", cost: 22, descEn: "Fused Tactical Item: rearranges tiles to escape deadlocks.", descZh: "融合道具：重新洗牌排列方块，瞬间化解死局。" },
    { id: "cons_magnet_pulse", nameEn: "Magnet Pulse", nameZh: "磁力吸附", cost: 26, descEn: "Fused Tactical Item: pulls and merges one matching pair on board.", descZh: "融合道具：自动吸合并消除场上一对同值方块。" },
  ]);

  // 8 Real Gameplay-Fused Encounter Mutators (Uniting Conveyor, Magnet, Wildcard, Bomb, BlackHole, Gravity, Quantum & Blitz!)
  const EXPEDITION_FUSION_MUTATORS = Object.freeze([
    { id: "mut_conveyor", icon: "⏩", nameZh: "传送带流水线", nameEn: "Conveyor Belt", descZh: "每 3 步第 2 行自动循环右移 1 格，顺势触发跨列合并。", descEn: "Every 3 moves, row 2 shifts right cyclically by 1 cell." },
    { id: "mut_magnet", icon: "🧲", nameZh: "磁力聚合潮", nameEn: "Magnet Surge", descZh: "每 5 步触发磁力脉冲，自动吸合一对同值方块并 +1 能量。", descEn: "Every 5 moves, auto-merges one equal pair and grants +1 Energy." },
    { id: "mut_wildcard", icon: "✨", nameZh: "百搭棱镜祝福", nameEn: "Wildcard Prism", descZh: "每 6 步赐福将场上 1 枚 2 或 4 方块自动升阶翻倍。", descEn: "Every 6 moves, upgrades one 2 or 4 tile up a rank." },
    { id: "mut_bomb", icon: "💣", nameZh: "定时拆弹赏金", nameEn: "Bomb Bounty", descZh: "每 4 步内合并 ≥16 即完成拆弹，额外奖 +80 分与 +1 能量。", descEn: "Every 4th move with a >=16 merge awards +80 bonus score & +1 Energy." },
    { id: "mut_blackhole", icon: "🕳️", nameZh: "引力黑洞清障", nameEn: "Gravity Black Hole", descZh: "每 6 步当空位 ≤6 时，黑洞自动吞噬 1 枚数字 2 杂块腾出空间。", descEn: "Every 6 moves with <=6 empties, absorbs one stray 2-tile." },
    { id: "mut_gravity", icon: "🧭", nameZh: "动态重力牵引", nameEn: "Shifting Gravity", descZh: "每 5 步施加 1 次顺时针轮转方向奖励分（+25% 合并加成）。", descEn: "Every 5 moves, rotating gravity tailwind grants +25% merge bonus." },
    { id: "mut_quantum", icon: "⚛️", nameZh: "量子跃迁换位", nameEn: "Quantum Leap", descZh: "每 7 步自动把场上最大块向角位方向跃迁一格（若未在角）。", descEn: "Every 7 moves, phase-shifts your highest tile closer to corner [0,0]." },
    { id: "mut_blitz", icon: "⚡", nameZh: "极速连击狂潮", nameEn: "Blitz Overdrive", descZh: "每次有效合并叠加连击层数，单步额外提供 +15% 极速加分。", descEn: "Merge streaks grant +15% Blitz speed-combo bonus score." },
  ]);

  function assignEncounterFusionMutator(run, enc) {
    if (!run || !enc) return null;
    if (run.fusionMode === "pure") { enc.fusionMutator = null; return null; }
    if (enc.fusionMutator) return enc.fusionMutator;
    const hStr = `${run.seed || "EXP"}::${enc.nodeId || enc.type || "n"}::${run.act || 1}`;
    let h = 2166136261;
    for (let i = 0; i < hStr.length; i++) { h ^= hStr.charCodeAt(i); h = Math.imul(h, 16777619); }
    const pick = EXPEDITION_FUSION_MUTATORS[Math.abs(h) % EXPEDITION_FUSION_MUTATORS.length];
    enc.fusionMutator = pick;
    return pick;
  }

  // 6 Conditional Relic Evolutions (Sec 5.3)
  const RELIC_EVOLUTIONS = Object.freeze([
    { fromId: "rel_chain_spark", evolvedId: "evo_plasma_arc", nameEn: "Plasma Arc (Evolved)", nameZh: "等离子电弧（进化）", condition: { metric: "multiMerges", threshold: 6 }, bonusDescEn: "+1 extra Energy on 2+ merges & +32% score.", bonusDescZh: "双消额外 +1 能量且得分倍率升至 +32%。" },
    { fromId: "rel_space_corner_oath", evolvedId: "evo_obsidian_bastion", nameEn: "Obsidian Bastion (Evolved)", nameZh: "黑曜角堡（进化）", condition: { metric: "cornerMoves", threshold: 16 }, bonusDescEn: "Every 6 corner moves grants +2 Energy & +8 Gold.", bonusDescZh: "每连守角落 6 步即获 +2 能量与 +8 金币。" },
    { fromId: "rel_high_mint", evolvedId: "evo_sovereign_press", nameEn: "Sovereign Press (Evolved)", nameZh: "君王铸币机（进化）", condition: { metric: "forged128Count", threshold: 2 }, bonusDescEn: "Doubles milestone Gold payouts & +2 moves at 128.", bonusDescZh: "高阶铸印金币收益翻倍，合成 128 额外 +2 步。" },
    { fromId: "rel_res_vault", evolvedId: "evo_astral_treasury", nameEn: "Astral Treasury (Evolved)", nameZh: "星界金库（进化）", condition: { metric: "peakGold", threshold: 140 }, bonusDescEn: "Interest cap raised from +25 to +35 Gold.", bonusDescZh: "复利利息上限从 +25 提升至 +35 金币。" },
    { fromId: "rel_risk_adrenaline", evolvedId: "evo_phoenix_pulse", nameEn: "Phoenix Pulse (Evolved)", nameZh: "涅槃脉冲（进化）", condition: { metric: "lowSpaceMerges", threshold: 5 }, bonusDescEn: "At <=4 empties, merges grant +48% score and +1 Energy.", bonusDescZh: "空位 ≤4 时合并得分 +48% 且额外 +1 能量。" },
    { fromId: "rel_rule_west_wind", evolvedId: "evo_monsoon_vector", nameEn: "Monsoon Vector (Evolved)", nameZh: "季风矢量（进化）", condition: { metric: "westMerges", threshold: 10 }, bonusDescEn: "Left moves gain +30% score & skip 1 spawn every 6th left merge.", bonusDescZh: "向左移动得分 +30%，每 6 次左向合并跳过 1 次出块。" },
  ]);

  // 4 Cross-Archetype Set Bonuses (bounded additive/mechanical, NO infinite multiplier stacking)
  const CROSS_ARCHETYPE_SETS = Object.freeze([
    { id: "set_harmonic_flow", nameEn: "Harmonic Flow (Chain + Space)", nameZh: "谐振流转（连锁+空间）", req: ["chain", "space"], bonusEn: "2+ merges with >=5 empties grant +1 Energy (max 3/encounter).", bonusZh: "空位 ≥5 时触发双消额外 +1 能量（每战上限 3 次）。" },
    { id: "set_gilded_forge", nameEn: "Gilded Forge (High-Tile + Resource)", nameZh: "鎏金锻炉（高阶+经济）", req: ["high_tile", "resource"], bonusEn: "+12% score on >=64 merges and +1 free shop reroll.", bonusZh: "合成 ≥64 额外 +12% 得分且商店额外 +1 免费刷新。" },
    { id: "set_chaos_tactician", nameEn: "Chaos Tactician (Risk + Rule-Bend)", nameZh: "混沌策士（风险+规则）", req: ["risk_reward", "rule_bend"], bonusEn: "Gain +3 starting moves in Elite and Boss encounters.", bonusZh: "精英与 Boss 战开局额外 +3 步数上限。" },
    { id: "set_monolith_anchor", nameEn: "Monolith Anchor (Space + High-Tile)", nameZh: "方尖稳固（空间+高阶）", req: ["space", "high_tile"], bonusEn: "Unique corner max tile grants +15% score bonus.", bonusZh: "角落唯一最大块额外提供 +15% 得分加成。" },
  ]);

  // Chained Multi-Act Narrative Events (early choices alter later routes & optional Final Boss!)
  const EVENT_CHAINS = Object.freeze([
    {
      id: "chain_clockmaker_1",
      act: 1,
      titleEn: "The Broken Chronometer",
      titleZh: "残损的时计",
      descEn: "A veiled Clockmaker asks for 20 Gold to repair a dimensional compass. This choice echoes in Act 3.",
      descZh: "一位蒙面钟表匠请求资助 20 金币修复次元罗盘，你的抉择将在第 3 幕产生深远影响。",
      options: [
        { id: "fund_clockmaker", labelEn: "Fund Repair (-20 Gold · Unlocks Hidden Act 3 Route & Secret Boss)", labelZh: "资助修复（-20 金币 · 解锁第 3 幕隐藏路线与可选终极 Boss）", flagSet: "helped_clockmaker", goldDelta: -20, energyDelta: 2 },
        { id: "salvage_gears", labelEn: "Salvage Gears (+30 Gold · Standard Route)", labelZh: "拆解齿轮（+30 金币 · 常规路线）", flagSet: "salvaged_gears", goldDelta: 30, energyDelta: 0 },
      ],
    },
    {
      id: "chain_clockmaker_3",
      act: 3,
      requiresFlag: "helped_clockmaker",
      titleEn: "Chronometer Sanctuary (Hidden Payoff)",
      titleZh: "时计圣所（隐藏路线回报）",
      descEn: "The repaired compass reveals a hidden Vault! Upgrade 1 relic for free and optionally challenge Boss: Chronos Architect.",
      descZh: "修复的罗盘开启隐藏圣所！免费升级 1 件遗物，并可选择挑战隐藏 Boss「时序建筑师」。",
      options: [
        { id: "accept_chronos", labelEn: "Upgrade Relic Free + Unlock Secret Boss: Chronos Architect", labelZh: "免费升级遗物 + 挑战隐藏终极 Boss：时序建筑师", flagSet: "secret_boss_chronos", freeUpgrade: true },
        { id: "take_sanctuary_boon", labelEn: "Claim +1 Shield & +40 Gold (Standard Final Boss)", labelZh: "领取 +1 护盾与 +40 金币（常规最终 Boss）", goldDelta: 40, shieldDelta: 1 },
      ],
    },
  ]);

  const SECRET_FINAL_BOSS = Object.freeze({
    id: "boss_chronos_architect",
    act: 3,
    nameEn: "Chronos Architect (Optional Final Boss)",
    nameZh: "时序建筑师（可选终极 Boss）",
    descEn: "Every 5 moves telegraphs a 2×2 center rotation; defeating it awards Grand Architect Crown.",
    descZh: "每 5 步提前预告中心 2×2 区域顺时针旋转，击败后解锁大建筑师荣耀徽章。",
    targetTile: 512,
    targetScore: 4400,
    maxMoves: 108,
  });

  function createExpeditionV4Run(opts = {}) {
    const Exp3 = Exp3Ref();
    const role = EXPEDITION_ROLES.find((r) => r.id === opts.roleId) || EXPEDITION_ROLES[0];
    const startRelics = Array.isArray(opts.startRelics) ? opts.startRelics.slice() : [role.startRelic];
    const run = Exp3.createExpeditionRun(Object.assign({}, opts, { startRelics }));
    for (const rid of startRelics) {
      if (rid && !run.relics.includes(rid) && Exp3.RELIC_BY_ID[rid]) run.relics.push(rid);
    }

    run.version = "4.0";
    run.roleId = role.id;
    run.role = role;
    run.gold = Math.max(0, run.gold + role.startGoldDelta);
    run.shields = Math.max(0, Math.min(run.maxShields, run.shields + role.startShieldDelta));
    run.energy = role.startEnergy;
    run.skillCooldown = 0;
    run.consumables = ["cons_clear_vial"];
    run.relicLevels = {}; // relicId -> 1 | 2
    for (const rid of run.relics) run.relicLevels[rid] = 1;
    run.evolvedRelics = [];
    run.wandererRerollUsedActs = {};
    run.storyFlags = {};
    run.hiddenRouteUnlocked = false;
    run.selectedFinalBoss = "boss_singularity";
    run.endlessLoop = 0;
    run.endlessModifiers = [];
    run.fusionMode = opts.fusionMode || "fused"; // "fused" (all-mode fusion) | "pure"
    run.envRegion = "glacier_zone"; // Act 1 glacier, Act 2 foundry, Act 3 singularity
    run.evolutionProgress = { multiMerges: 0, cornerMoves: 0, forged128Count: 0, peakGold: run.gold, lowSpaceMerges: 0, westMerges: 0 };
    // Detailed Causal Build Analyzer Telemetry (Sec 5.6)
    run.telemetry = {
      relicTriggers: {},
      relicScoreContrib: {},
      relicEnergyContrib: {},
      relicGoldContrib: {},
      energySources: { merges: 0, relics: 0, skills: 0, consumables: 0 },
      energySinks: { activeSkills: 0, purgeCoil: 0, wastedOvercap: 0 },
      routeDecisions: [],
      activeSkillsUsed: 0,
      consumablesUsed: 0,
    };
    return run;
  }

  function getActiveCrossArchetypeSets(run) {
    const Exp3 = Exp3Ref();
    const archCounts = {};
    for (const rid of run.relics || []) {
      const r = Exp3.RELIC_BY_ID[rid];
      if (r && r.archetype && r.archetype !== "curse") {
        archCounts[r.archetype] = (archCounts[r.archetype] || 0) + 1;
      }
    }
    const distinctArchs = Object.keys(archCounts).length;
    return CROSS_ARCHETYPE_SETS.filter((s) => {
      if ((archCounts[s.req[0]] || 0) >= 1 && (archCounts[s.req[1]] || 0) >= 1) return true;
      // Wanderer passive: any 2 distinct archetypes unlock the first set containing either archetype
      return run.roleId === "wanderer" && distinctArchs >= 2 && ((archCounts[s.req[0]] || 0) >= 1 || (archCounts[s.req[1]] || 0) >= 1);
    });
  }

  function upgradeOwnedRelic(run, relicId, opts = {}) {
    if (!run || !run.relics.includes(relicId)) return { ok: false, error: "RELIC_NOT_OWNED" };
    const curLv = Number(run.relicLevels[relicId] || 1);
    if (curLv >= 2) return { ok: false, error: "ALREADY_MAX_LEVEL" };
    const cost = opts.free ? 0 : 45;
    if (run.gold < cost) return { ok: false, error: "NOT_ENOUGH_GOLD" };
    run.gold -= cost;
    run.relicLevels[relicId] = 2;
    return { ok: true, relicId, level: 2, goldLeft: run.gold };
  }

  function checkAndTriggerRelicEvolutions(run) {
    const newlyEvolved = [];
    run.evolutionProgress.peakGold = Math.max(run.evolutionProgress.peakGold || 0, run.gold);
    for (const evo of RELIC_EVOLUTIONS) {
      if (!run.relics.includes(evo.fromId)) continue;
      if (run.evolvedRelics.includes(evo.evolvedId)) continue;
      const cur = Number(run.evolutionProgress[evo.condition.metric] || 0);
      if (cur >= evo.condition.threshold) {
        run.evolvedRelics.push(evo.evolvedId);
        newlyEvolved.push(evo);
      }
    }
    return newlyEvolved;
  }

  function castRoleActiveSkill(run) {
    if (!run || run.status !== "encounter" || !run.activeEncounter) return { ok: false, error: "NOT_IN_ENCOUNTER" };
    const sk = run.role?.activeSkill;
    if (!sk) return { ok: false, error: "NO_ACTIVE_SKILL" };
    if (run.skillCooldown > 0) return { ok: false, error: `COOLDOWN:${run.skillCooldown}` };
    if (run.energy < sk.energyCost) return { ok: false, error: `NEED_ENERGY:${sk.energyCost}` };
    const enc = run.activeEncounter;
    const totalTiles = enc.grid.flat().filter((v) => v > 0).length;
    if (sk.id === "act_blueprint_swap") {
      if (totalTiles <= 2) return { ok: false, error: "BOARD_TOO_SPARSE" };
      const hasSmall = enc.grid.flat().some((v) => v > 0 && v <= 4);
      if (!hasSmall) return { ok: false, error: "NO_CLUTTER_TILE" };
    }
    if (sk.id === "act_transmute") {
      if (run.gold < 15) return { ok: false, error: "NEED_GOLD:15" };
      const hasTarget = enc.grid.flat().some((v) => v >= 4 && v <= 16);
      if (!hasTarget) return { ok: false, error: "NO_TRANSMUTE_TARGET" };
    }
    if (sk.id === "act_overclock_vent") {
      if (totalTiles <= 2) return { ok: false, error: "BOARD_TOO_SPARSE" };
      const hasTwo = enc.grid.flat().some((v) => v === 2);
      if (!hasTwo) return { ok: false, error: "NO_TWO_TILE" };
    }
    if (sk.id === "act_liquidate" && run.gold < 25) return { ok: false, error: "NEED_GOLD:25" };

    run.energy -= sk.energyCost;
    run.telemetry.energySinks.activeSkills += sk.energyCost;
    run.skillCooldown = sk.cooldown;
    run.telemetry.activeSkillsUsed++;

    let effect = {};
    if (sk.id === "act_blueprint_swap") {
      // Swap highest tile into corner [0][0] if displaced; otherwise clear smallest clutter tile <=4
      let maxV = 0, maxPos = null;
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        if (enc.grid[r][c] > maxV) { maxV = enc.grid[r][c]; maxPos = [r, c]; }
      }
      if (maxPos && (maxPos[0] !== 0 || maxPos[1] !== 0)) {
        const tmp = enc.grid[0][0];
        enc.grid[0][0] = enc.grid[maxPos[0]][maxPos[1]];
        enc.grid[maxPos[0]][maxPos[1]] = tmp;
        effect = { swappedToCorner: [0, 0], from: maxPos, val: maxV };
      } else {
        let pick = null, minV = 5;
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
          if (enc.grid[r][c] > 0 && enc.grid[r][c] < minV) { minV = enc.grid[r][c]; pick = [r, c]; }
        }
        if (pick) { enc.grid[pick[0]][pick[1]] = 0; effect = { cleared: pick, val: minV }; }
      }
    } else if (sk.id === "act_transmute") {
      run.gold -= 15;
      let pick = null, minV = 17;
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        if (enc.grid[r][c] >= 4 && enc.grid[r][c] < minV) { minV = enc.grid[r][c]; pick = [r, c]; }
      }
      if (pick) { enc.grid[pick[0]][pick[1]] = minV * 2; effect = { transmutedTo: minV * 2 }; }
    } else if (sk.id === "act_foresight_skip") {
      enc.maxMoves += 2;
      if (enc.bossState) enc.bossState.delayTurns = (enc.bossState.delayTurns || 0) + 2;
      effect = { bonusMoves: 2, bossDelayed: Boolean(enc.bossState) };
    } else if (sk.id === "act_overclock_vent") {
      const maxRemovable = Math.min(2, Math.max(0, totalTiles - 2));
      let cleared = 0;
      for (let r = 0; r < 4 && cleared < maxRemovable; r++) for (let c = 0; c < 4 && cleared < maxRemovable; c++) {
        if (enc.grid[r][c] === 2) { enc.grid[r][c] = 0; cleared++; }
      }
      enc.maxMoves += 2;
      effect = { clearedTwos: cleared, bonusMoves: 2 };
    } else if (sk.id === "act_liquidate") {
      run.gold -= 25;
      enc.maxMoves += 4;
      run.energy += 3;
      run.telemetry.energySources.skills += 3;
      effect = { bonusMoves: 4, energyRestored: 3 };
    } else if (sk.id === "act_adaptive_pivot") {
      enc.v4NextScoreBoost = 0.35;
      const emp = enc.grid.flat().filter((v) => v === 0).length;
      if (emp <= 6) { run.energy += 1; run.telemetry.energySources.skills += 1; }
      effect = { nextScoreBoost: 0.35 };
    }
    return { ok: true, skillId: sk.id, effect, energyLeft: run.energy };
  }

  function useConsumable(run, consumableId) {
    if (!run || run.status !== "encounter" || !run.activeEncounter) return { ok: false, error: "NOT_IN_ENCOUNTER" };
    const idx = (run.consumables || []).indexOf(consumableId);
    if (idx < 0) return { ok: false, error: "CONSUMABLE_NOT_OWNED" };
    const enc = run.activeEncounter;
    run.consumables.splice(idx, 1);
    run.telemetry.consumablesUsed++;

    if (consumableId === "cons_clear_vial") {
      const cells = [];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (enc.grid[r][c] > 0) cells.push([enc.grid[r][c], r, c]);
      cells.sort((a, b) => a[0] - b[0]);
      for (let i = 0; i < Math.min(2, cells.length - 1); i++) enc.grid[cells[i][1]][cells[i][2]] = 0;
      return { ok: true, consumableId, cleared: Math.min(2, Math.max(0, cells.length - 1)) };
    }
    if (consumableId === "cons_flux_flask") {
      run.energy += 5;
      run.skillCooldown = 0;
      run.telemetry.energySources.consumables += 5;
      return { ok: true, consumableId, energyAdded: 5 };
    }
    if (consumableId === "cons_tempo_sand") {
      enc.maxMoves += 5;
      return { ok: true, consumableId, movesAdded: 5 };
    }
    if (consumableId === "cons_double_scroll") {
      let pick = null, bestV = 0;
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        const v = enc.grid[r][c];
        if (v >= 4 && v <= 32 && v > bestV) { bestV = v; pick = [r, c]; }
      }
      if (!pick) {
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (enc.grid[r][c] === 2) { pick = [r, c]; bestV = 2; break; }
      }
      if (pick) { enc.grid[pick[0]][pick[1]] = bestV * 2; enc.score += bestV * 2; run.totalScore += bestV * 2; }
      return { ok: true, consumableId, upgradedTo: pick ? bestV * 2 : 0 };
    }
    if (consumableId === "cons_shuffle_orb") {
      const vals = enc.grid.flat().filter((v) => v > 0);
      vals.sort((a, b) => b - a); // Sort neatly descending into snake order as tactical rescue
      const next = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      const order = [[0,0],[0,1],[0,2],[0,3],[1,3],[1,2],[1,1],[1,0],[2,0],[2,1],[2,2],[2,3],[3,3],[3,2],[3,1],[3,0]];
      for (let i = 0; i < vals.length && i < order.length; i++) next[order[i][0]][order[i][1]] = vals[i];
      enc.grid = next;
      return { ok: true, consumableId, shuffled: vals.length };
    }
    if (consumableId === "cons_magnet_pulse") {
      const byVal = new Map();
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        const v = enc.grid[r][c];
        if (v > 0) {
          if (!byVal.has(v)) byVal.set(v, []);
          byVal.get(v).push([r, c]);
        }
      }
      let mergedVal = 0;
      for (const [v, pos] of [...byVal.entries()].sort((a, b) => b[0] - a[0])) {
        if (pos.length >= 2) {
          const [r1, c1] = pos[0], [r2, c2] = pos[1];
          enc.grid[r1][c1] = v * 2;
          enc.grid[r2][c2] = 0;
          enc.score += v * 2;
          run.totalScore += v * 2;
          mergedVal = v * 2;
          break;
        }
      }
      return { ok: true, consumableId, mergedVal };
    }
    return { ok: false, error: "UNKNOWN_CONSUMABLE" };
  }

  function resolveChainedEventOption(run, chainId, optionId) {
    const ev = EVENT_CHAINS.find((c) => c.id === chainId);
    if (!ev) return { ok: false, error: "CHAIN_NOT_FOUND" };
    if (ev.requiresFlag && !run.storyFlags[ev.requiresFlag]) return { ok: false, error: "MISSING_PREREQUISITE_FLAG" };
    const opt = ev.options.find((o) => o.id === optionId);
    if (!opt) return { ok: false, error: "OPTION_NOT_FOUND" };
    if (opt.goldDelta && opt.goldDelta < 0 && run.gold < Math.abs(opt.goldDelta)) return { ok: false, error: "NOT_ENOUGH_GOLD" };

    if (opt.goldDelta) run.gold = Math.max(0, run.gold + opt.goldDelta);
    if (opt.energyDelta) run.energy += opt.energyDelta;
    if (opt.shieldDelta) run.shields = Math.min(run.maxShields, run.shields + opt.shieldDelta);
    if (opt.flagSet) run.storyFlags[opt.flagSet] = true;
    if (opt.flagSet === "helped_clockmaker") run.hiddenRouteUnlocked = true;
    if (opt.flagSet === "secret_boss_chronos") run.selectedFinalBoss = "boss_chronos_architect";
    if (opt.freeUpgrade && run.relics.length) {
      const targetRel = run.relics.find((rid) => (run.relicLevels[rid] || 1) < 2) || run.relics[0];
      upgradeOwnedRelic(run, targetRel, { free: true });
    }
    run.telemetry.routeDecisions.push({ act: run.act, chainId, optionId });
    return { ok: true, flags: run.storyFlags, hiddenRouteUnlocked: run.hiddenRouteUnlocked, selectedFinalBoss: run.selectedFinalBoss };
  }

  function rerollPendingDraft(run) {
    const Exp3 = Exp3Ref();
    if (!run || run.status !== "reward" || !Array.isArray(run.pendingDraft)) return { ok: false, error: "NO_PENDING_DRAFT" };
    if (run.roleId !== "wanderer" || run.act < 2) return { ok: false, error: "WANDERER_ACT2_ONLY" };
    if (!run.wandererRerollUsedActs) run.wandererRerollUsedActs = {};
    if (run.wandererRerollUsedActs[run.act]) return { ok: false, error: "ACT_REROLL_USED" };
    run.wandererRerollUsedActs[run.act] = true;
    const Core = root.Game2048Core;
    const rng = Core && typeof Core.createSeededRng === "function"
      ? Core.createSeededRng(`${run.seed}::w_rr::a${run.act}::${run.nodesCleared}`)
      : Math.random;
    run.pendingDraft = Exp3.draftRelicChoices(run.relics, rng, { count: 3 });
    return { ok: true, choices: run.pendingDraft };
  }

  function stepExpeditionV4Move(run, dir) {
    const Exp3 = Exp3Ref();
    const Eng = EngRef();
    if (!run || !run.activeEncounter) return { moved: false, reason: "NO_ACTIVE_ENCOUNTER" };
    const enc = run.activeEncounter;
    const preScore = enc.score;
    const preGold = run.gold;
    const preEnergy = run.energy;
    const preEmpties = enc.grid.flat().filter((v) => v === 0).length;
    const preMaxT = Eng.getGridMaxTile(enc.grid);
    const preMaxInCorner = enc.grid[0][0] === preMaxT || enc.grid[0][3] === preMaxT || enc.grid[3][0] === preMaxT || enc.grid[3][3] === preMaxT;

    const res = Exp3.stepExpeditionMove(run, dir);
    if (!res.moved) return res;

    // Tick active skill cooldown & apply ALL 6 role passives (bounded, deterministic)
    if (run.skillCooldown > 0) run.skillCooldown--;
    const sets = getActiveCrossArchetypeSets(run);
    const deltaScore = Math.max(0, enc.score - preScore);
    const maxT = Eng.getGridMaxTile(enc.grid);
    const maxInCorner = enc.grid[0][0] === maxT || enc.grid[0][3] === maxT || enc.grid[3][0] === maxT || enc.grid[3][3] === maxT;
    let roleBonus = 0;
    let setBonus = 0;
    let evoBonus = 0;
    let lv2Bonus = 0;

    if (run.roleId === "engineer" && enc.moves > 0 && enc.moves % 5 === 0) {
      run.energy = Math.min(20, run.energy + 1);
      run.telemetry.energySources.relics += 1;
    } else if (run.roleId === "architect") {
      if (preMaxT >= 16 && preMaxInCorner && !maxInCorner && !enc.v4ArchDriftForgiven) {
        enc.v4ArchDriftForgiven = true;
        enc.maxMoves += 2;
      }
      if (preEmpties >= 6 && deltaScore > 0) roleBonus = Math.round(deltaScore * 0.1);
    } else if (run.roleId === "alchemist" && deltaScore > 0) {
      if (maxT >= 64 && deltaScore >= 64 && (enc.v4AlchEnergy || 0) < 3) {
        enc.v4AlchEnergy = (enc.v4AlchEnergy || 0) + 1;
        run.energy = Math.min(20, run.energy + 1);
        run.telemetry.energySources.relics += 1;
      }
      enc.v4AlchMerges = (enc.v4AlchMerges || 0) + 1;
      if (enc.v4AlchMerges % 4 === 0) { run.gold += 3; }
    } else if (run.roleId === "strategist" && maxInCorner && deltaScore >= 16 && (enc.v4StratRec || 0) < 2) {
      enc.v4StratRec = (enc.v4StratRec || 0) + 1;
      enc.maxMoves += 1;
    } else if (run.roleId === "merchant" && deltaScore >= 32 && (enc.v4MerchGold || 0) < 12) {
      const addG = Math.min(3, 12 - (enc.v4MerchGold || 0));
      enc.v4MerchGold = (enc.v4MerchGold || 0) + addG;
      run.gold += addG;
    } else if (run.roleId === "wanderer" && sets.length >= 2 && deltaScore > 0) {
      roleBonus = Math.round(deltaScore * 0.12);
    }

    // Apply v4 Adaptive Pivot score boost
    if (enc.v4NextScoreBoost && deltaScore > 0) {
      roleBonus += Math.round(deltaScore * enc.v4NextScoreBoost);
      enc.v4NextScoreBoost = 0;
    }

    // Apply ALL 4 cross-archetype set bonuses (strictly bounded)
    if (sets.some((s) => s.id === "set_harmonic_flow") && preEmpties >= 5 && deltaScore >= 16 && (enc.v4HarmonicCnt || 0) < 3) {
      enc.v4HarmonicCnt = (enc.v4HarmonicCnt || 0) + 1;
      run.energy = Math.min(20, run.energy + 1);
      run.telemetry.energySources.relics += 1;
    }
    if (sets.some((s) => s.id === "set_gilded_forge") && deltaScore >= 64 && (enc.v4GildedCnt || 0) < 3) {
      enc.v4GildedCnt = (enc.v4GildedCnt || 0) + 1;
      run.gold += 5;
      setBonus += Math.round(deltaScore * 0.12);
    }
    if (sets.some((s) => s.id === "set_chaos_tactician") && preEmpties <= 4 && deltaScore > 0) {
      setBonus += Math.round(deltaScore * 0.2);
    }
    if (sets.some((s) => s.id === "set_monolith_anchor") && maxInCorner && deltaScore > 0) {
      setBonus += Math.round(deltaScore * 0.15);
    }

    // Apply Lv.2 upgraded relic multiplier (+8% per Lv.2 relic, hard-capped +24%)
    const lv2Relics = (run.relics || []).filter((rid) => (run.relicLevels[rid] || 1) >= 2);
    if (lv2Relics.length > 0 && deltaScore > 0) {
      const capRate = Math.min(0.24, lv2Relics.length * 0.08);
      lv2Bonus = Math.round(deltaScore * capRate);
      for (const rid of lv2Relics) {
        run.telemetry.relicTriggers[rid] = (run.telemetry.relicTriggers[rid] || 0) + 1;
        run.telemetry.relicScoreContrib[rid] = (run.telemetry.relicScoreContrib[rid] || 0) + Math.round(lv2Bonus / lv2Relics.length);
      }
    }

    // Apply evolved relic bonuses (+10% per evolved relic, hard-capped +30%)
    if (run.evolvedRelics.length > 0 && deltaScore > 0) {
      const evoRate = Math.min(0.30, run.evolvedRelics.length * 0.10);
      evoBonus = Math.round(deltaScore * evoRate);
      for (const eid of run.evolvedRelics) {
        run.telemetry.relicTriggers[eid] = (run.telemetry.relicTriggers[eid] || 0) + 1;
        run.telemetry.relicScoreContrib[eid] = (run.telemetry.relicScoreContrib[eid] || 0) + Math.round(evoBonus / run.evolvedRelics.length);
      }
    }

    const totalExtraScore = roleBonus + setBonus + lv2Bonus + evoBonus;
    if (totalExtraScore > 0) {
      enc.score += totalExtraScore;
      run.totalScore += totalExtraScore;
    }

    // Apply Fused All-Mode Encounter Mutator (real gameplay mechanics united into Expedition!)
    let fusionTriggered = "";
    const mut = assignEncounterFusionMutator(run, enc);
    if (mut && run.status === "encounter" && enc.grid) {
      if (mut.id === "mut_conveyor" && enc.moves > 0 && enc.moves % 3 === 0) {
        const row = enc.grid[1];
        if (row && row.length === 4) {
          enc.grid[1] = [row[3], row[0], row[1], row[2]];
          fusionTriggered = "⏩ 传送带右移第 2 行！";
        }
      } else if (mut.id === "mut_magnet" && enc.moves > 0 && enc.moves % 5 === 0) {
        let done = false;
        for (let r = 0; r < 4 && !done; r++) {
          for (let c = 0; c < 3 && !done; c++) {
            if (enc.grid[r][c] > 0 && enc.grid[r][c] === enc.grid[r][c + 1]) {
              enc.grid[r][c] *= 2; enc.grid[r][c + 1] = 0;
              enc.score += enc.grid[r][c]; run.totalScore += enc.grid[r][c];
              run.energy = Math.min(20, run.energy + 1);
              fusionTriggered = `🧲 磁力吸合出 ${enc.grid[r][c]}（⚡+1）！`;
              done = true;
            }
          }
        }
      } else if (mut.id === "mut_wildcard" && enc.moves > 0 && enc.moves % 6 === 0) {
        for (let r = 0; r < 4; r++) {
          let hit = false;
          for (let c = 0; c < 4; c++) {
            if (enc.grid[r][c] === 2 || enc.grid[r][c] === 4) {
              enc.grid[r][c] *= 2;
              fusionTriggered = `✨ 百搭棱镜将方块升阶至 ${enc.grid[r][c]}！`;
              hit = true; break;
            }
          }
          if (hit) break;
        }
      } else if (mut.id === "mut_bomb" && enc.moves > 0 && enc.moves % 4 === 0 && deltaScore >= 16) {
        enc.score += 80; run.totalScore += 80;
        run.energy = Math.min(20, run.energy + 1);
        fusionTriggered = "💣 拆弹成功！奖励 +80 分 & ⚡+1！";
      } else if (mut.id === "mut_blackhole" && enc.moves > 0 && enc.moves % 6 === 0 && enc.grid.flat().filter((v) => v === 0).length <= 6) {
        for (let r = 0; r < 4; r++) {
          let hit = false;
          for (let c = 0; c < 4; c++) {
            if (enc.grid[r][c] === 2) { enc.grid[r][c] = 0; fusionTriggered = "🕳️ 引力黑洞吞噬 1 枚杂块 2！"; hit = true; break; }
          }
          if (hit) break;
        }
      } else if (mut.id === "mut_gravity" && enc.moves > 0 && enc.moves % 5 === 0 && deltaScore > 0) {
        const gb = Math.round(deltaScore * 0.25);
        enc.score += gb; run.totalScore += gb;
        fusionTriggered = `🧭 动态重力顺风加成 +${gb} 分！`;
      } else if (mut.id === "mut_quantum" && enc.moves > 0 && enc.moves % 7 === 0 && !maxInCorner) {
        let mr = -1, mc = -1, mv = 0;
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (enc.grid[r][c] > mv) { mv = enc.grid[r][c]; mr = r; mc = c; }
        if (mr > 0 || mc > 0) {
          const nr = mr > 0 ? mr - 1 : 0, nc = mc > 0 ? mc - 1 : 0;
          const tmp = enc.grid[nr][nc]; enc.grid[nr][nc] = enc.grid[mr][mc]; enc.grid[mr][mc] = tmp;
          fusionTriggered = `⚛️ 量子跃迁将 ${mv} 拉向角位！`;
        }
      } else if (mut.id === "mut_blitz" && deltaScore > 0) {
        const bb = Math.round(deltaScore * 0.15);
        if (bb > 0) { enc.score += bb; run.totalScore += bb; fusionTriggered = `⚡ 极速连击 +${bb} 分`; }
      }
    }
    if (fusionTriggered) res.fusionTriggered = fusionTriggered;

    // Re-evaluate score victory if V4 bonus pushed score over the threshold (even on the final move!)
    const crownDiscount = (run.relics || []).includes("rel_high_crown") ? 0.85 : 1.0;
    const neededScore = Math.round(enc.targetScore * crownDiscount);
    if (!res.encounterWon && enc.score >= neededScore && typeof Exp3.settleEncounterWin === "function") {
      if (run.status === "defeated" && res.failureCause === "out_of_moves") {
        run.status = "encounter";
        run.failureCause = "";
        run.endedAt = 0;
        run.activeEncounter = enc;
      }
      if (run.status === "encounter") {
        const winRes = Exp3.settleEncounterWin(run);
        Object.assign(res, winRes, { defeated: false, failureCause: "" });
      }
    }

    // Track evolution milestones & causal telemetry (attributing ONLY actual bonus deltas, never fake equal division!)
    if (deltaScore >= 16) run.evolutionProgress.multiMerges++;
    if (dir === 2 && deltaScore > 0) run.evolutionProgress.westMerges++;
    if (preEmpties <= 4 && deltaScore > 0) run.evolutionProgress.lowSpaceMerges++;
    if (maxT >= 128 && !enc.v4Counted128) { enc.v4Counted128 = true; run.evolutionProgress.forged128Count++; }
    if (maxInCorner) run.evolutionProgress.cornerMoves++;
    const enDelta = Math.max(0, run.energy - preEnergy);
    if (enDelta > 0) run.telemetry.energySources.merges += enDelta;
    run.telemetry.causalBreakdown = run.telemetry.causalBreakdown || { roleBonus: 0, setBonus: 0, lv2Bonus: 0, evoBonus: 0 };
    run.telemetry.causalBreakdown.roleBonus += roleBonus;
    run.telemetry.causalBreakdown.setBonus += setBonus;
    run.telemetry.causalBreakdown.lv2Bonus += lv2Bonus;
    run.telemetry.causalBreakdown.evoBonus += evoBonus;
    const gDelta = Math.max(0, run.gold - preGold);
    if (gDelta > 0 && run.relics.length) {
      run.telemetry.relicGoldContrib[run.relics[0]] = (run.telemetry.relicGoldContrib[run.relics[0]] || 0) + gDelta;
    }
    const evolved = checkAndTriggerRelicEvolutions(run);
    res.evolvedRelics = evolved;
    res.activeSets = sets.map((s) => s.id);
    res.v4Bonuses = { roleBonus, setBonus, lv2Bonus, evoBonus };
    return res;
  }

  /**
   * Endless Expedition (Sec 5.5): Mechanical Escalation (NOT just infinite score inflation!)
   * Each loop introduces tighter move budgets, dual Boss mechanics & environmental constraints.
   */
  function enterEndlessLoop(run) {
    const Exp3 = Exp3Ref();
    if (!run || (run.status !== "victory" && run.endlessLoop === 0)) {
      return { ok: false, error: "COMPLETE_ACT3_FIRST" };
    }
    run.endlessLoop = (run.endlessLoop || 0) + 1;
    const modPool = [
      { id: "endless_tight_tempo", nameEn: "Tight Tempo (-6 moves)", nameZh: "紧凑步数（-6 步）", moveDelta: -6 },
      { id: "endless_dual_boss", nameEn: "Dual Boss Telegraph", nameZh: "双 Boss 复合词缀", dualBoss: true },
      { id: "endless_harsh_economy", nameEn: "Scarcity Economy (+25% shop prices)", nameZh: "稀缺经济（商店涨价 25%）", shopMult: 1.25 },
      { id: "endless_frozen_edge", nameEn: "Frost Frontier (1 locked edge)", nameZh: "冰霜边疆（周期锁格）", terrainHazard: "locked" },
    ];
    const nextMod = modPool[(run.endlessLoop - 1) % modPool.length];
    if (!run.endlessModifiers.some((m) => m.id === nextMod.id)) run.endlessModifiers.push(nextMod);
    run.act = 3;
    run.row = -1;
    run.currentNodeId = null;
    run.status = "map";
    run.map = Exp3.generateExpeditionMap ? Exp3.generateExpeditionMap(`${run.seed}::endless::${run.endlessLoop}`, 3) : run.map;
    return { ok: true, endlessLoop: run.endlessLoop, activeModifiers: run.endlessModifiers };
  }

  // =========================================================================
  // CAUSAL vs CORRELATION BUILD ANALYZER (Sec 5.6)
  // =========================================================================
  function wilson95(wins, total) {
    if (total <= 0) return { low: 0, high: 0 };
    const z = 1.96, p = wins / total, d = 1 + (z * z) / total;
    const c = (p + (z * z) / (2 * total)) / d;
    const h = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * total)) / total)) / d;
    return { low: Number(Math.max(0, c - h).toFixed(3)), high: Number(Math.min(1, c + h).toFixed(3)) };
  }

  function analyzeExpeditionBuilds(runs = []) {
    const valid = Array.isArray(runs) ? runs : [];
    const n = valid.length;
    const byArch = {};
    const byRelic = {};
    const bossFails = {};

    for (const r of valid) {
      const arch = r.archetype || r.role?.archetypeFocus || "hybrid";
      if (!byArch[arch]) byArch[arch] = { runs: 0, wins: 0 };
      byArch[arch].runs++;
      const won = r.status === "victory" || Boolean(r.victory);
      if (won) byArch[arch].wins++;
      if (!won && r.failureCause) bossFails[r.failureCause] = (bossFails[r.failureCause] || 0) + 1;

      const uniqueRelics = new Set(r.relics || []);
      for (const rid of uniqueRelics) {
        if (!byRelic[rid]) byRelic[rid] = { withRuns: 0, withWins: 0, triggers: 0, directScore: 0 };
        byRelic[rid].withRuns++;
        if (won) byRelic[rid].withWins++;
        byRelic[rid].triggers += Number(r.telemetry?.relicTriggers?.[rid] || 0);
        byRelic[rid].directScore += Number(r.telemetry?.relicScoreContrib?.[rid] || 0);
      }
    }

    const totalWins = valid.filter((r) => r.status === "victory" || Boolean(r.victory)).length;
    const archetypeStats = Object.entries(byArch).map(([arch, s]) => ({
      archetype: arch,
      runs: s.runs,
      winRate: s.runs ? Number((s.wins / s.runs).toFixed(3)) : 0,
      ci95: wilson95(s.wins, s.runs),
    }));

    const relicAnalysis = Object.entries(byRelic).map(([rid, s]) => {
      const withoutRuns = Math.max(0, n - s.withRuns);
      const withoutWins = Math.max(0, totalWins - s.withWins);
      const wrWith = s.withRuns ? s.withWins / s.withRuns : 0;
      const wrWithout = withoutRuns ? withoutWins / withoutRuns : wrWith;
      return {
        relicId: rid,
        appearances: s.withRuns,
        appearanceRate: n ? Number((s.withRuns / n).toFixed(3)) : 0,
        winRateWith: Number(wrWith.toFixed(3)),
        marginalLift: Number((wrWith - wrWithout).toFixed(3)),
        avgTriggersPerRun: Number((s.triggers / Math.max(1, s.withRuns)).toFixed(1)),
        avgDirectScore: Math.round(s.directScore / Math.max(1, s.withRuns)),
        ci95: wilson95(s.withWins, s.withRuns),
      };
    }).sort((a, b) => b.marginalLift - a.marginalLift);

    return {
      sampleSize: n,
      overallWinRate: n ? Number((totalWins / n).toFixed(3)) : 0,
      overallCi95: wilson95(totalWins, n),
      archetypeStats,
      relicAnalysis,
      bossFailureCauses: bossFails,
      epistemicNote: "Observational lift correlates with late-act survival bias (players reaching Act 3 draft more relics). Use directScore/avgTriggers + paired-seed counterfactual sims for causal attribution, NOT raw appearance frequency.",
    };
  }

  const api = {
    EFFECT_PIPELINE_ORDER,
    EXPEDITION_ROLES,
    EXPEDITION_CONSUMABLES,
    EXPEDITION_FUSION_MUTATORS,
    RELIC_EVOLUTIONS,
    CROSS_ARCHETYPE_SETS,
    EVENT_CHAINS,
    SECRET_FINAL_BOSS,
    createExpeditionV4Run,
    assignEncounterFusionMutator,
    getActiveCrossArchetypeSets,
    upgradeOwnedRelic,
    checkAndTriggerRelicEvolutions,
    castRoleActiveSkill,
    useConsumable,
    resolveChainedEventOption,
    rerollPendingDraft,
    stepExpeditionV4Move,
    enterEndlessLoop,
    analyzeExpeditionBuilds,
  };

  root.Game2048ExpeditionV4 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
