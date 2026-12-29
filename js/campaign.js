/* 2048 Arena v2.0.0 — Data-Driven Campaign Mode (Sec 8.2)
 * 5 Chapters × 4 Levels = 20 handcrafted data-driven stages:
 *   - Progressive rule unlocks (Classic -> Obstacles -> Fibonacci -> Strategic Topologies -> Grand Bosses)
 *   - Explicit win targets, move limits, 1-3 star thresholds & optional bonus challenges
 *   - Chapter final bosses with custom board layouts
 *   - Persistent progress in IndexedDB (`campaign_progress`) + localStorage mirror
 */
(function (root) {
  "use strict";

  const LS_KEY = "arena2048_campaign_v2";

  const CHAPTERS = [
    {
      id: "ch1",
      num: 1,
      titleEn: "Chapter 1: Foundations of the Corner",
      titleZh: "第一章：角落基石",
      descEn: "Master corner anchoring, clean merges, and opening efficiency.",
      descZh: "掌握角落固定、高效合并与基础开局节奏。",
      levels: [
        { id: "c1_1", chapter: 1, index: 1, isBoss: false, titleEn: "First Forge (64)", titleZh: "初试锋芒 (64)", mode: "normal", size: 4, seed: "CAMP-1-1", goalTile: 64, maxMoves: 48, parMoves: 30, bonusDescEn: "Finish with ≥6 empty cells", bonusDescZh: "通关时剩余 ≥6 空格", bonusCheck: (st) => st.empties >= 6 },
        { id: "c1_2", chapter: 1, index: 2, isBoss: false, titleEn: "Snake Ladder (128)", titleZh: "蛇形阶梯 (128)", mode: "normal", size: 4, seed: "CAMP-1-2", goalTile: 128, maxMoves: 85, parMoves: 58, bonusDescEn: "Keep max tile in corner", bonusDescZh: "通关时最大块位于角落", bonusCheck: (st) => st.inCorner },
        { id: "c1_3", chapter: 1, index: 3, isBoss: false, titleEn: "Compact 3×3 Trial (64)", titleZh: "3×3 空间试炼 (64)", mode: "master3", size: 3, seed: "CAMP-1-3", goalTile: 64, maxMoves: 60, parMoves: 38, bonusDescEn: "Finish in ≤38 moves", bonusDescZh: "38 步内通关", bonusCheck: (st) => st.moves <= 38 },
        { id: "c1_4", chapter: 1, index: 4, isBoss: true, titleEn: "Boss: The 256 Citadel", titleZh: "章节 Boss：256 堡垒", mode: "normal", size: 4, seed: "CAMP-1-BOSS", goalTile: 256, maxMoves: 150, parMoves: 105, initialGrid: [[64, 32, 16, 8], [0, 0, 8, 4], [0, 4, 2, 0], [2, 0, 0, 0]], bonusDescEn: "Score ≥ 2,200", bonusDescZh: "通关分数 ≥ 2,200", bonusCheck: (st) => st.score >= 2200 },
      ],
    },
    {
      id: "ch2",
      num: 2,
      titleEn: "Chapter 2: Shattered Geometry",
      titleZh: "第二章：残壁与异形",
      descEn: "Navigate obstacles, cross masks, and narrow corridors.",
      descZh: "在障碍物、十字异形盘与狭窄通道中开辟合并路线。",
      levels: [
        { id: "c2_1", chapter: 2, index: 1, isBoss: false, titleEn: "Center Pillar (128)", titleZh: "中央石柱 (128)", mode: "obstacle", size: 4, seed: "CAMP-2-1", goalTile: 128, maxMoves: 95, parMoves: 65, initialGrid: [[16, 8, 4, 0], [0, -1, 4, 0], [2, 0, 2, 0], [0, 0, 0, 0]], bonusDescEn: "Finish with ≥4 empty cells", bonusDescZh: "通关时剩余 ≥4 空格", bonusCheck: (st) => st.empties >= 4 },
        { id: "c2_2", chapter: 2, index: 2, isBoss: false, titleEn: "Twin Pillars (128)", titleZh: "双柱夹道 (128)", mode: "obstacle", size: 4, seed: "CAMP-2-2", goalTile: 128, maxMoves: 100, parMoves: 72, initialGrid: [[32, 16, 0, 0], [0, -1, 0, 4], [4, 0, -1, 0], [2, 0, 0, 2]], bonusDescEn: "Finish in ≤72 moves", bonusDescZh: "72 步内通关", bonusCheck: (st) => st.moves <= 72 },
        { id: "c2_3", chapter: 2, index: 3, isBoss: false, titleEn: "Cross Sanctuary (256)", titleZh: "十字圣殿 (256)", mode: "cross_mask", size: 5, seed: "CAMP-2-3", goalTile: 256, maxMoves: 140, parMoves: 95, bonusDescEn: "Score ≥ 2,000", bonusDescZh: "分数 ≥ 2,000", bonusCheck: (st) => st.score >= 2000 },
        { id: "c2_4", chapter: 2, index: 4, isBoss: true, titleEn: "Boss: Obsidian Labyrinth", titleZh: "章节 Boss：黑曜迷宫", mode: "obstacle", size: 5, seed: "CAMP-2-BOSS", goalTile: 512, maxMoves: 240, parMoves: 170, initialGrid: [[128, 64, 32, 0, 0], [0, -1, 16, -1, 0], [8, 0, 8, 0, 4], [0, -1, 4, 0, 0], [2, 0, 0, 2, 0]], bonusDescEn: "Keep max tile on outer edge", bonusDescZh: "最大块位于外沿", bonusCheck: (st) => st.inCorner },
      ],
    },
    {
      id: "ch3",
      num: 3,
      titleEn: "Chapter 3: Asymmetric Alchemies",
      titleZh: "第三章：非对称炼金",
      descEn: "Master Fibonacci ratios, Threes 1+2=3 rules, and Finite Decks.",
      descZh: "攻克斐波那契数列、Threes! 非对称法则与有限牌库。",
      levels: [
        { id: "c3_1", chapter: 3, index: 1, isBoss: false, titleEn: "Golden Spiral (55)", titleZh: "黄金螺旋 (55)", mode: "fibonacci", size: 4, seed: "CAMP-3-1", goalTile: 55, maxMoves: 65, parMoves: 42, bonusDescEn: "Finish in ≤42 moves", bonusDescZh: "42 步内通关", bonusCheck: (st) => st.moves <= 42 },
        { id: "c3_2", chapter: 3, index: 2, isBoss: false, titleEn: "Threes Catalyst (48)", titleZh: "Threes 催化 (48)", mode: "threes", size: 4, seed: "CAMP-3-2", goalTile: 48, maxMoves: 70, parMoves: 46, bonusDescEn: "Finish with ≥4 empties", bonusDescZh: "剩余 ≥4 空格", bonusCheck: (st) => st.empties >= 4 },
        { id: "c3_3", chapter: 3, index: 3, isBoss: false, titleEn: "Finite 40-Tile Deck (128)", titleZh: "40 块有限牌库 (128)", mode: "finite_deck", size: 4, seed: "CAMP-3-3", goalTile: 128, maxMoves: 75, parMoves: 52, bonusDescEn: "Score ≥ 900", bonusDescZh: "分数 ≥ 900", bonusCheck: (st) => st.score >= 900 },
        { id: "c3_4", chapter: 3, index: 4, isBoss: true, titleEn: "Boss: Fibonacci 144 Spire", titleZh: "章节 Boss：斐波那契 144 尖塔", mode: "fibonacci", size: 4, seed: "CAMP-3-BOSS", goalTile: 144, maxMoves: 130, parMoves: 90, initialGrid: [[34, 21, 13, 8], [5, 3, 2, 1], [1, 2, 0, 0], [0, 0, 0, 0]], bonusDescEn: "Finish with ≥3 empties", bonusDescZh: "剩余 ≥3 空格", bonusCheck: (st) => st.empties >= 3 },
      ],
    },
    {
      id: "ch4",
      num: 4,
      titleEn: "Chapter 4: Topological Warps",
      titleZh: "第四章：拓扑跃迁",
      descEn: "Bend space across Toroidal rings, Wormhole Portals, and Hexagonal Hives.",
      descZh: "跨越环形无界、虫洞传送与六边形蜂巢空间。",
      levels: [
        { id: "c4_1", chapter: 4, index: 1, isBoss: false, titleEn: "Ring Horizon (128)", titleZh: "环形视界 (128)", mode: "toroidal", size: 4, seed: "CAMP-4-1", goalTile: 128, maxMoves: 80, parMoves: 55, bonusDescEn: "Finish in ≤55 moves", bonusDescZh: "55 步内通关", bonusCheck: (st) => st.moves <= 55 },
        { id: "c4_2", chapter: 4, index: 2, isBoss: false, titleEn: "Wormhole Express (128)", titleZh: "虫洞快线 (128)", mode: "portal", size: 4, seed: "CAMP-4-2", goalTile: 128, maxMoves: 85, parMoves: 58, bonusDescEn: "Score ≥ 1,000", bonusDescZh: "分数 ≥ 1,000", bonusCheck: (st) => st.score >= 1000 },
        { id: "c4_3", chapter: 4, index: 3, isBoss: false, titleEn: "Six-Way Hive (128)", titleZh: "六向蜂巢 (128)", mode: "hex", size: 5, seed: "CAMP-4-3", goalTile: 128, maxMoves: 85, parMoves: 56, bonusDescEn: "Finish with ≥6 empties", bonusDescZh: "剩余 ≥6 空格", bonusCheck: (st) => st.empties >= 6 },
        { id: "c4_4", chapter: 4, index: 4, isBoss: true, titleEn: "Boss: Torus Singularity (512)", titleZh: "章节 Boss：环形奇点 (512)", mode: "toroidal", size: 4, seed: "CAMP-4-BOSS", goalTile: 512, maxMoves: 220, parMoves: 155, initialGrid: [[128, 64, 32, 16], [8, 4, 2, 0], [0, 0, 4, 2], [0, 0, 0, 0]], bonusDescEn: "Score ≥ 4,500", bonusDescZh: "分数 ≥ 4,500", bonusCheck: (st) => st.score >= 4500 },
      ],
    },
    {
      id: "ch5",
      num: 5,
      titleEn: "Chapter 5: Arena Grandmaster",
      titleZh: "第五章：竞技宗师之路",
      descEn: "High-rank endgames, rescue drills, and the ultimate 2048 Boss Crown.",
      descZh: "高阶残局收官、绝境翻盘与终极 2048 皇冠之战。",
      levels: [
        { id: "c5_1", chapter: 5, index: 1, isBoss: false, titleEn: "512 Cascade", titleZh: "512 阶梯收割", mode: "normal", size: 4, seed: "CAMP-5-1", goalTile: 512, maxMoves: 45, parMoves: 24, initialGrid: [[256, 128, 64, 32], [16, 8, 4, 4], [2, 0, 0, 2], [0, 0, 0, 0]], bonusDescEn: "Finish in ≤24 moves", bonusDescZh: "24 步内通关", bonusCheck: (st) => st.moves <= 24 },
        { id: "c5_2", chapter: 5, index: 2, isBoss: false, titleEn: "1024 Recovery", titleZh: "1024 失角救援", mode: "normal", size: 4, seed: "CAMP-5-2", goalTile: 1024, maxMoves: 55, parMoves: 30, initialGrid: [[512, 256, 128, 64], [32, 16, 16, 8], [4, 2, 0, 0], [0, 0, 2, 0]], bonusDescEn: "Keep 1024 in corner", bonusDescZh: "1024 落入角落", bonusCheck: (st) => st.inCorner },
        { id: "c5_3", chapter: 5, index: 3, isBoss: false, titleEn: "Pure Logic Perfection (64)", titleZh: "零出块纯逻辑 (64)", mode: "pure_logic", size: 4, seed: "CAMP-5-3", goalTile: 64, maxMoves: 10, parMoves: 6, initialGrid: [[32, 0, 0, 0], [0, 16, 0, 0], [0, 0, 8, 4], [0, 0, 0, 4]], bonusDescEn: "Optimal ≤6 moves", bonusDescZh: "最优 6 步内完成", bonusCheck: (st) => st.moves <= 6 },
        { id: "c5_4", chapter: 5, index: 4, isBoss: true, titleEn: "Final Boss: The 2048 Crown", titleZh: "终极 Boss：2048 皇冠", mode: "normal", size: 4, seed: "CAMP-5-BOSS", goalTile: 2048, maxMoves: 90, parMoves: 50, initialGrid: [[1024, 512, 256, 128], [64, 32, 16, 8], [4, 4, 2, 0], [0, 0, 0, 2]], bonusDescEn: "Crown in corner + ≤50 moves", bonusDescZh: "50 步内角落登顶 2048", bonusCheck: (st) => st.inCorner && st.moves <= 50 },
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
