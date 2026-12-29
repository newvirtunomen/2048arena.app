/* 2048 Arena v4.0.0 — Campaign 4.0: 6-Region Strategic World (Sec 10)
 * Backward-compatible upgrade of the 5-chapter v2/v3 Campaign into 6 themed regions (24 handcrafted stages):
 *   1. Foundations      (c1_1..c1_4) — Classic merging, corner anchoring, 3×3 spatial discipline
 *   2. Frozen Realm     (c2_1..c2_4) — Obstacles, Ice Slide & Locked-Cell thaw puzzles
 *   3. Gravity Lab      (c3_1..c3_4) — Gravity Wells, One-Way Valves, Subgrid Rotation & Asymmetric Alchemies
 *   4. Nexus Network    (c4_1..c4_4) — Multi-Board Conduit Transfers, Cross-Board Fusions & Wormholes
 *   5. Tactical Citadel (c5_1..c5_4) — Energy Economy, Telegraph Counterplay & High-Rank Endgame Rescues
 *   6. Singularity      (c6_1..c6_4) — Complex Multi-Rule Synthesis & Grandmaster 2048 Crown Boss
 * Progressive mechanic introduction (never dumps complex rules on Stage 1); preserves legacy c1_1..c5_4 progress!
 */
(function (root) {
  "use strict";

  const LS_KEY = "arena2048_campaign_v2";

  const CHAPTERS = [
    {
      id: "ch1",
      regionId: "foundations",
      num: 1,
      titleEn: "Region 1: Foundations",
      titleZh: "区域一：基石之域 (Foundations)",
      descEn: "Master classic merging, corner anchoring, and opening spatial discipline.",
      descZh: "循序掌握经典合并、角落固定与高效开局空间管理。",
      mechanicsIntroEn: "Classic 4×4 & 3×3 · Zero extra rules on Stage 1.",
      mechanicsIntroZh: "纯粹经典规则入门，第一关无额外复杂机制。",
      levels: [
        { id: "c1_1", chapter: 1, regionId: "foundations", index: 1, isBoss: false, stageKind: "tutorial", titleEn: "First Forge (64)", titleZh: "初试锋芒 (64)", mode: "normal", size: 4, seed: "CAMP-1-1", goalTile: 64, maxMoves: 48, parMoves: 30, bonusDescEn: "Finish with ≥6 empty cells", bonusDescZh: "通关时剩余 ≥6 空格", bonusCheck: (st) => st.empties >= 6 },
        { id: "c1_2", chapter: 1, regionId: "foundations", index: 2, isBoss: false, stageKind: "challenge", titleEn: "Snake Ladder (128)", titleZh: "蛇形阶梯 (128)", mode: "normal", size: 4, seed: "CAMP-1-2", goalTile: 128, maxMoves: 85, parMoves: 58, bonusDescEn: "Keep max tile in corner", bonusDescZh: "通关时最大块位于角落", bonusCheck: (st) => st.inCorner },
        { id: "c1_3", chapter: 1, regionId: "foundations", index: 3, isBoss: false, stageKind: "endgame", titleEn: "Compact 3×3 Trial (64)", titleZh: "3×3 空间试炼 (64)", mode: "master3", size: 3, seed: "CAMP-1-3", goalTile: 64, maxMoves: 60, parMoves: 38, bonusDescEn: "Finish in ≤38 moves", bonusDescZh: "38 步内通关", bonusCheck: (st) => st.moves <= 38 },
        { id: "c1_4", chapter: 1, regionId: "foundations", index: 4, isBoss: true, stageKind: "boss", titleEn: "Boss: The 256 Citadel", titleZh: "区域 Boss：256 堡垒", mode: "normal", size: 4, seed: "CAMP-1-BOSS", goalTile: 256, maxMoves: 150, parMoves: 105, initialGrid: [[64, 32, 16, 8], [0, 0, 8, 4], [0, 4, 2, 0], [2, 0, 0, 0]], bonusDescEn: "Score ≥ 2,200", bonusDescZh: "通关分数 ≥ 2,200", bonusCheck: (st) => st.score >= 2200 },
      ],
    },
    {
      id: "ch2",
      regionId: "frozen_realm",
      num: 2,
      titleEn: "Region 2: Frozen Realm",
      titleZh: "区域二：极寒冰境 (Frozen Realm)",
      descEn: "Introduce static stones, Ice Slide lanes, Locked cells, and Storage Vaults one mechanic at a time.",
      descZh: "逐步引入障碍石柱、冰面滑行、锁定格与储存槽地形策略。",
      mechanicsIntroEn: "Dynamic Terrain: Obstacles → Ice → Locked Cells → Frost Boss.",
      mechanicsIntroZh: "动态地形渐进教学：障碍 → 冰面 → 锁定格 → 极寒 Boss。",
      levels: [
        { id: "c2_1", chapter: 2, regionId: "frozen_realm", index: 1, isBoss: false, stageKind: "tutorial", titleEn: "Center Pillar (128)", titleZh: "中央冰柱 (128)", mode: "obstacle", size: 4, seed: "CAMP-2-1", goalTile: 128, maxMoves: 95, parMoves: 65, initialGrid: [[16, 8, 4, 0], [0, -1, 4, 0], [2, 0, 2, 0], [0, 0, 0, 0]], bonusDescEn: "Finish with ≥4 empty cells", bonusDescZh: "通关时剩余 ≥4 空格", bonusCheck: (st) => st.empties >= 4 },
        { id: "c2_2", chapter: 2, regionId: "frozen_realm", index: 2, isBoss: false, stageKind: "challenge", titleEn: "Glacier Ice Lanes (128)", titleZh: "冰面滑道 (128)", mode: "dynamic_world", worldPreset: "frost_glacier", size: 4, seed: "CAMP-2-2", goalTile: 128, maxMoves: 100, parMoves: 72, initialGrid: [[32, 16, 0, 0], [0, 0, 0, 4], [4, 0, 0, 0], [2, 0, 0, 2]], bonusDescEn: "Finish in ≤72 moves", bonusDescZh: "72 步内通关", bonusCheck: (st) => st.moves <= 72 },
        { id: "c2_3", chapter: 2, regionId: "frozen_realm", index: 3, isBoss: false, stageKind: "endgame", titleEn: "Cross Sanctuary (256)", titleZh: "霜纹十字殿 (256)", mode: "cross_mask", size: 5, seed: "CAMP-2-3", goalTile: 256, maxMoves: 140, parMoves: 95, bonusDescEn: "Score ≥ 2,000", bonusDescZh: "分数 ≥ 2,000", bonusCheck: (st) => st.score >= 2000 },
        { id: "c2_4", chapter: 2, regionId: "frozen_realm", index: 4, isBoss: true, stageKind: "boss", titleEn: "Boss: Frost Sentinel Labyrinth", titleZh: "区域 Boss：寒霜哨兵迷宫", mode: "obstacle", size: 5, seed: "CAMP-2-BOSS", goalTile: 512, maxMoves: 240, parMoves: 170, initialGrid: [[128, 64, 32, 0, 0], [0, -1, 16, -1, 0], [8, 0, 8, 0, 4], [0, -1, 4, 0, 0], [2, 0, 0, 2, 0]], bonusDescEn: "Keep max tile in corner", bonusDescZh: "最大块稳守角落", bonusCheck: (st) => st.inCorner },
      ],
    },
    {
      id: "ch3",
      regionId: "gravity_lab",
      num: 3,
      titleEn: "Region 3: Gravity Lab",
      titleZh: "区域三：重力实验室 (Gravity Lab)",
      descEn: "Master Gravity Wells, One-Way Valves, Subgrid Rotations & Asymmetric Alchemies.",
      descZh: "驾驭重力牵引、单向阀、局部旋转与非对称合并规则。",
      mechanicsIntroEn: "Gravity Shifts → One-Way Valves → Converters → Dynamic Morph Boss.",
      mechanicsIntroZh: "动态重力 → 单向阀 → 转换格 → 变形实验室 Boss。",
      levels: [
        { id: "c3_1", chapter: 3, regionId: "gravity_lab", index: 1, isBoss: false, stageKind: "tutorial", titleEn: "Golden Spiral (55)", titleZh: "黄金螺旋 (55)", mode: "fibonacci", size: 4, seed: "CAMP-3-1", goalTile: 55, maxMoves: 65, parMoves: 42, bonusDescEn: "Finish in ≤42 moves", bonusDescZh: "42 步内通关", bonusCheck: (st) => st.moves <= 42 },
        { id: "c3_2", chapter: 3, regionId: "gravity_lab", index: 2, isBoss: false, stageKind: "challenge", titleEn: "Foundry Valves (128)", titleZh: "重力锻造阀 (128)", mode: "dynamic_world", worldPreset: "gravity_foundry", size: 4, seed: "CAMP-3-2", goalTile: 128, maxMoves: 85, parMoves: 56, bonusDescEn: "Finish with ≥4 empties", bonusDescZh: "剩余 ≥4 空格", bonusCheck: (st) => st.empties >= 4 },
        { id: "c3_3", chapter: 3, regionId: "gravity_lab", index: 3, isBoss: false, stageKind: "endgame", titleEn: "Threes Catalyst (48)", titleZh: "Threes 催化 (48)", mode: "threes", size: 4, seed: "CAMP-3-3", goalTile: 48, maxMoves: 70, parMoves: 46, bonusDescEn: "Score ≥ 600", bonusDescZh: "分数 ≥ 600", bonusCheck: (st) => st.score >= 600 },
        { id: "c3_4", chapter: 3, regionId: "gravity_lab", index: 4, isBoss: true, stageKind: "boss", titleEn: "Boss: Gravity Spire (144 Fib)", titleZh: "区域 Boss：重力斐波那契塔 (144)", mode: "fibonacci", size: 4, seed: "CAMP-3-BOSS", goalTile: 144, maxMoves: 130, parMoves: 90, initialGrid: [[34, 21, 13, 8], [5, 3, 2, 1], [1, 2, 0, 0], [0, 0, 0, 0]], bonusDescEn: "Finish with ≥3 empties", bonusDescZh: "剩余 ≥3 空格", bonusCheck: (st) => st.empties >= 3 },
      ],
    },
    {
      id: "ch4",
      regionId: "nexus_network",
      num: 4,
      titleEn: "Region 4: Nexus Network",
      titleZh: "区域四：联棋枢纽 (Nexus Network)",
      descEn: "Link multi-board portals, shared Energy conduits, Toroidal warps, and Cross-Board Fusions.",
      descZh: "打通多棋盘传送导管、共享能量调度、跨盘融合与虫洞跃迁。",
      mechanicsIntroEn: "Wormholes → Dual Conduit → Core & Periphery → Tri-Board Relay Boss.",
      mechanicsIntroZh: "虫洞入门 → 双盘导管 → 核心外围联动 → 三盘中继 Boss。",
      levels: [
        { id: "c4_1", chapter: 4, regionId: "nexus_network", index: 1, isBoss: false, stageKind: "tutorial", titleEn: "Twin 64 Nexus Fusion", titleZh: "双盘 64 跨界合体", mode: "nexus", nexusEndgameId: "nx_eg_1", size: 4, seed: "CAMP-4-1", goalTile: 128, maxMoves: 8, parMoves: 4, bonusDescEn: "Solve in ≤4 turns", bonusDescZh: "4 回合内跨盘通关", bonusCheck: (st) => st.moves <= 4 },
        { id: "c4_2", chapter: 4, regionId: "nexus_network", index: 2, isBoss: false, stageKind: "challenge", titleEn: "Wormhole Express (128)", titleZh: "虫洞快线 (128)", mode: "portal", size: 4, seed: "CAMP-4-2", goalTile: 128, maxMoves: 85, parMoves: 58, bonusDescEn: "Score ≥ 1,000", bonusDescZh: "分数 ≥ 1,000", bonusCheck: (st) => st.score >= 1000 },
        { id: "c4_3", chapter: 4, regionId: "nexus_network", index: 3, isBoss: false, stageKind: "endgame", titleEn: "Core Feeder Convergence", titleZh: "双翼供核 256", mode: "nexus", nexusEndgameId: "nx_eg_3", size: 4, seed: "CAMP-4-3", goalTile: 256, maxMoves: 14, parMoves: 8, bonusDescEn: "Solve in ≤8 turns", bonusDescZh: "8 回合内供核通关", bonusCheck: (st) => st.moves <= 8 },
        { id: "c4_4", chapter: 4, regionId: "nexus_network", index: 4, isBoss: true, stageKind: "boss", titleEn: "Boss: Torus Nexus Singularity (512)", titleZh: "区域 Boss：环形枢纽奇点 (512)", mode: "toroidal", size: 4, seed: "CAMP-4-BOSS", goalTile: 512, maxMoves: 220, parMoves: 155, initialGrid: [[128, 64, 32, 16], [8, 4, 2, 0], [0, 0, 4, 2], [0, 0, 0, 0]], bonusDescEn: "Score ≥ 4,500", bonusDescZh: "分数 ≥ 4,500", bonusCheck: (st) => st.score >= 4500 },
      ],
    },
    {
      id: "ch5",
      regionId: "tactical_citadel",
      num: 5,
      titleEn: "Region 5: Tactical Citadel",
      titleZh: "区域五：战术要塞 (Tactical Citadel)",
      descEn: "Master Energy economy, telegraphed disruption counterplay, and high-rank endgame rescues.",
      descZh: "演练战术能量管理、预告干扰反制与高阶残局翻盘。",
      mechanicsIntroEn: "Energy Timing → Counterplay Duel → High-Rank Rescues → Tactical Warden Boss.",
      mechanicsIntroZh: "能量节奏 → 预告反制对决 → 高阶失角救援 → 战术典狱长 Boss。",
      levels: [
        { id: "c5_1", chapter: 5, regionId: "tactical_citadel", index: 1, isBoss: false, stageKind: "tutorial", titleEn: "512 Cascade Drill", titleZh: "512 阶梯收割", mode: "normal", size: 4, seed: "CAMP-5-1", goalTile: 512, maxMoves: 45, parMoves: 24, initialGrid: [[256, 128, 64, 32], [16, 8, 4, 4], [2, 0, 0, 2], [0, 0, 0, 0]], bonusDescEn: "Finish in ≤24 moves", bonusDescZh: "24 步内通关", bonusCheck: (st) => st.moves <= 24 },
        { id: "c5_2", chapter: 5, regionId: "tactical_citadel", index: 2, isBoss: false, stageKind: "challenge", titleEn: "Tactics Skirmish (vs Vanguard AI)", titleZh: "战术演习（对抗先锋 AI）", mode: "tactics", tacticsPreset: "deck_balanced", size: 4, seed: "CAMP-5-2", goalTile: 256, maxMoves: 60, parMoves: 40, bonusDescEn: "Land ≥1 counter or reach 256", bonusDescZh: "反制 ≥1 次或率先合成 256", bonusCheck: (st) => st.maxTile >= 256 },
        { id: "c5_3", chapter: 5, regionId: "tactical_citadel", index: 3, isBoss: false, stageKind: "endgame", titleEn: "1024 Corner Recovery", titleZh: "1024 失角救援", mode: "normal", size: 4, seed: "CAMP-5-3", goalTile: 1024, maxMoves: 55, parMoves: 30, initialGrid: [[512, 256, 128, 64], [32, 16, 16, 8], [4, 2, 0, 0], [0, 0, 2, 0]], bonusDescEn: "Keep 1024 in corner", bonusDescZh: "1024 稳落角落", bonusCheck: (st) => st.inCorner },
        { id: "c5_4", chapter: 5, regionId: "tactical_citadel", index: 4, isBoss: true, stageKind: "boss", titleEn: "Boss: Tactical Warden (Siege AI)", titleZh: "区域 Boss：战术典狱长", mode: "tactics", tacticsPreset: "deck_pressure", size: 4, seed: "CAMP-5-BOSS", goalTile: 512, maxMoves: 70, parMoves: 50, bonusDescEn: "Win without deadlock", bonusDescZh: "零死局击败典狱长", bonusCheck: (st) => st.moves <= 50 },
      ],
    },
    {
      id: "ch6",
      regionId: "singularity",
      num: 6,
      titleEn: "Region 6: Singularity",
      titleZh: "区域六：奇点视界 (Singularity)",
      descEn: "Synthesize Hex, Pure Logic, Multi-Layer Dynamic Worlds, and claim the ultimate 2048 Crown.",
      descZh: "融合六边形蜂巢、纯逻辑解谜、双层动态世界，登顶终极 2048 皇冠。",
      mechanicsIntroEn: "Pure Logic → Six-Way Hive → Dimensional Spire → 2048 Singularity Crown.",
      mechanicsIntroZh: "零出块纯逻辑 → 六向蜂巢 → 双层次元塔 → 终极 2048 皇冠。",
      levels: [
        { id: "c6_1", chapter: 6, regionId: "singularity", index: 1, isBoss: false, stageKind: "endgame", titleEn: "Pure Logic Perfection (64)", titleZh: "零出块纯逻辑 (64)", mode: "pure_logic", size: 4, seed: "CAMP-6-1", goalTile: 64, maxMoves: 10, parMoves: 6, initialGrid: [[32, 0, 0, 0], [0, 16, 0, 0], [0, 0, 8, 4], [0, 0, 0, 4]], bonusDescEn: "Optimal ≤6 moves", bonusDescZh: "最优 6 步内完成", bonusCheck: (st) => st.moves <= 6 },
        { id: "c6_2", chapter: 6, regionId: "singularity", index: 2, isBoss: false, stageKind: "challenge", titleEn: "Six-Way Singularity Hive (128)", titleZh: "六向奇点蜂巢 (128)", mode: "hex", size: 5, seed: "CAMP-6-2", goalTile: 128, maxMoves: 85, parMoves: 56, bonusDescEn: "Finish with ≥6 empties", bonusDescZh: "剩余 ≥6 空格", bonusCheck: (st) => st.empties >= 6 },
        { id: "c6_3", chapter: 6, regionId: "singularity", index: 3, isBoss: false, stageKind: "challenge", titleEn: "Dimensional Spire Synthesis (256)", titleZh: "次元双层高塔 (256)", mode: "dynamic_world", worldPreset: "dimensional_spire", size: 4, seed: "CAMP-6-3", goalTile: 256, maxMoves: 130, parMoves: 92, bonusDescEn: "Score ≥ 2,400", bonusDescZh: "分数 ≥ 2,400", bonusCheck: (st) => st.score >= 2400 },
        { id: "c6_4", chapter: 6, regionId: "singularity", index: 4, isBoss: true, stageKind: "boss", titleEn: "Final Boss: The 2048 Singularity Crown", titleZh: "终极 Boss：2048 奇点皇冠", mode: "normal", size: 4, seed: "CAMP-6-BOSS", goalTile: 2048, maxMoves: 90, parMoves: 50, initialGrid: [[1024, 512, 256, 128], [64, 32, 16, 8], [4, 4, 2, 0], [0, 0, 0, 2]], bonusDescEn: "Crown in corner + ≤50 moves", bonusDescZh: "50 步内角落登顶 2048", bonusCheck: (st) => st.inCorner && st.moves <= 50 },
      ],
    },
  ];

  const ALL_LEVELS = CHAPTERS.flatMap((c) => c.levels);

  function loadProgress() {
    try {
      const raw = JSON.parse(localStorage.getItem(LS_KEY) || "{}");
      return raw && typeof raw === "object" ? raw : {};
    } catch { return {}; }
  }

  function saveProgress(prog) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(prog)); } catch {}
    if (root.Game2048Storage && typeof root.Game2048Storage.idbPut === "function") {
      root.Game2048Storage.idbPut("campaign_progress", { id: "main", data: prog, updatedAt: Date.now() }).catch(() => {});
    }
  }

  function isLevelUnlocked(levelId, prog = null) {
    const p = prog || loadProgress();
    const idx = ALL_LEVELS.findIndex((l) => l.id === levelId);
    if (idx <= 0) return true;
    // Allow first stage of Region 1 always, and unlock sequentially (plus free exploration of Region 1-6 tutorials if previous chapter boss or level cleared)
    const prev = ALL_LEVELS[idx - 1];
    return Boolean(p[prev.id] && p[prev.id].stars >= 1);
  }

  function evaluateLevelClear(level, stats) {
    if (!level || !stats) return { cleared: false, stars: 0, bonusHit: false };
    const cleared = Number(stats.maxTile || 0) >= level.goalTile && Number(stats.moves || 0) <= level.maxMoves;
    if (!cleared) return { cleared: false, stars: 0, bonusHit: false };
    let stars = 1;
    if (Number(stats.moves || 9999) <= level.parMoves) stars = 2;
    const bonusHit = typeof level.bonusCheck === "function" ? Boolean(level.bonusCheck(stats)) : false;
    if (stars >= 2 && bonusHit) stars = 3;
    else if (bonusHit && stars === 1) stars = 2;
    return { cleared: true, stars, bonusHit };
  }

  function recordLevelResult(levelId, stats) {
    const level = ALL_LEVELS.find((l) => l.id === levelId);
    if (!level) return null;
    const ev = evaluateLevelClear(level, stats);
    if (!ev.cleared) return ev;
    const prog = loadProgress();
    const prev = prog[levelId] || { stars: 0, bestMoves: 9999, bestScore: 0 };
    prog[levelId] = {
      stars: Math.max(prev.stars, ev.stars),
      bestMoves: Math.min(prev.bestMoves, Number(stats.moves || 9999)),
      bestScore: Math.max(prev.bestScore, Number(stats.score || 0)),
      bonusHit: Boolean(prev.bonusHit || ev.bonusHit),
      clearedAt: Date.now(),
    };
    saveProgress(prog);
    return Object.assign({}, ev, { totalStars: getTotalStars(prog), maxStars: ALL_LEVELS.length * 3 });
  }

  function getTotalStars(prog = null) {
    const p = prog || loadProgress();
    return Object.values(p).reduce((acc, r) => acc + Number(r && r.stars ? r.stars : 0), 0);
  }

  const api = {
    CHAPTERS,
    ALL_LEVELS,
    loadProgress,
    saveProgress,
    isLevelUnlocked,
    evaluateLevelClear,
    recordLevelResult,
    getTotalStars,
  };

  root.Game2048Campaign = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
