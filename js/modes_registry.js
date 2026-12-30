/* 2048 Arena v2.0.0 — Unified Mode Registry & Play Hub Engine (Sec 2.1, 2.2)
 * Categorizes all 30+ playable modes into the 7 canonical Play categories:
 *   classic | speed | strategy | adventure | puzzle | custom | multiplayer
 * Provides favorites, recently played, search, category filter, side-by-side comparison,
 * and local privacy-preserving behavior-based recommendations.
 */
(function (root) {
  "use strict";

  const FAV_KEY = "arena2048_fav_modes_v2";
  const RECENT_KEY = "arena2048_recent_modes_v2";
  const HIDDEN_KEY = "arena2048_hidden_modes_v4";

  const CATEGORIES = [
    { id: "all", i18nKey: "play_cat_all", en: "All Modes", zh: "全部玩法" },
    { id: "classic", i18nKey: "play_cat_classic", en: "Classic", zh: "经典" },
    { id: "speed", i18nKey: "play_cat_speed", en: "Speed", zh: "极速" },
    { id: "strategy", i18nKey: "play_cat_strategy", en: "Strategy", zh: "策略变体" },
    { id: "adventure", i18nKey: "play_cat_adventure", en: "Adventure", zh: "冒险肉鸽" },
    { id: "puzzle", i18nKey: "play_cat_puzzle", en: "Puzzle", zh: "残局战役" },
    { id: "custom", i18nKey: "play_cat_custom", en: "Custom", zh: "自定义/沙盒" },
    { id: "multiplayer", i18nKey: "play_cat_multi", en: "Multiplayer", zh: "多人竞技" },
  ];

  /** @type {Array<{id:string,category:string,titleEn:string,titleZh:string,descEn:string,descZh:string,rulesEn:string,rulesZh:string,difficulty:number,estMin:number,ranked:boolean,seedable:boolean,aiSupported:boolean,launch:string}>} */
  const MODES = [
    // Classic
    { id: "normal", category: "classic", titleEn: "Classic 4×4", titleZh: "经典 4×4", descEn: "Pure standard 2048 rules with Ranked or Assist choice.", descZh: "标准 4×4 规则，可选纯手打冲榜或自由辅助。", rulesEn: "Merge equal tiles (90% 2 / 10% 4) on 4×4 grid. Unlimited ceiling.", rulesZh: "相同数字合并（90%出2/10%出4），合成不设上限。", difficulty: 2, estMin: 8, ranked: true, seedable: true, aiSupported: true, launch: "builtin:normal" },
    { id: "zen_classic", category: "classic", titleEn: "Pure Classic Zen", titleZh: "纯粹经典·沉浸", descEn: "Zero-distraction fullscreen classic board.", descZh: "隐藏非必要 HUD 的沉浸式纯粹经典。", rulesEn: "Standard 4×4 Classic with minimal interface and zero popups.", rulesZh: "标准经典规则，极简沉浸无干扰。", difficulty: 2, estMin: 10, ranked: true, seedable: true, aiSupported: false, launch: "zen" },
    { id: "daily", category: "classic", titleEn: "Daily Seed Challenge", titleZh: "每日同种子挑战", descEn: "Every player gets the exact same daily spawn stream.", descZh: "全球玩家同一起始盘面与出块序列比拼。", rulesEn: "Fixed UTC daily Mulberry32 seed, zero-assist ranked leaderboard.", rulesZh: "每日固定 Mulberry32 种子，纯手打公平冲榜。", difficulty: 3, estMin: 8, ranked: true, seedable: true, aiSupported: false, launch: "builtin:daily" },
    { id: "master3", category: "classic", titleEn: "Mini 3×3 Sprint", titleZh: "极简 3×3", descEn: "Ultra-tight 9-cell tactical board.", descZh: "仅 9 格的极限空间微操挑战。", rulesEn: "Standard merges on 3×3 grid. Target 256 / 512.", rulesZh: "3×3 棋盘标准合并，目标 256/512。", difficulty: 4, estMin: 3, ranked: false, seedable: true, aiSupported: true, launch: "builtin:master3" },
    { id: "master5", category: "classic", titleEn: "Master 5×5", titleZh: "大师 5×5", descEn: "Expanded 25-cell canvas for mega-tile chains.", descZh: "25 格大棋盘冲击 65536+ 超大块。", rulesEn: "Standard merges on 5×5 grid.", rulesZh: "5×5 棋盘标准合并。", difficulty: 2, estMin: 15, ranked: false, seedable: true, aiSupported: true, launch: "builtin:master5" },
    { id: "master6", category: "classic", titleEn: "Grand 6×6", titleZh: "宏大 6×6", descEn: "36-cell marathon board.", descZh: "36 格马拉松高分棋盘。", rulesEn: "Standard merges on 6×6 grid.", rulesZh: "6×6 棋盘标准合并。", difficulty: 2, estMin: 20, ranked: false, seedable: true, aiSupported: true, launch: "builtin:master6" },

    // Speed
    { id: "blitz", category: "speed", titleEn: "60s Blitz Sprint", titleZh: "60秒极速冲刺", descEn: "Score as high as possible in 60 seconds.", descZh: "60 秒倒计时内拼手速刷出最高分。", rulesEn: "60-second clock; fastest clean merges win.", rulesZh: "限时 60 秒，倒计时结束结算分数。", difficulty: 3, estMin: 1, ranked: true, seedable: true, aiSupported: false, launch: "builtin:blitz" },
    { id: "speeddeath", category: "speed", titleEn: "Speed-Death (Anti-2048)", titleZh: "极速死局", descEn: "Reach deadlock in the fewest possible moves!", descZh: "反其道而行之：用最少步数把棋盘填死！", rulesEn: "Fill all 16 cells with zero legal moves in minimal moves.", rulesZh: "零合法方向填满棋盘，步数越少排名越高。", difficulty: 4, estMin: 2, ranked: true, seedable: true, aiSupported: true, launch: "builtin:speeddeath" },
    { id: "puzzlerush", category: "speed", titleEn: "Puzzle Rush", titleZh: "残局连闯 Rush", descEn: "Timed 3-minute / 3-life escalating endgame streak!", descZh: "限时 3 分钟 / 3 条命连续攻克递增难度残局！", rulesEn: "Solve back-to-back verified endgames before timer or 3 lives run out.", rulesZh: "在倒计时或 3 次失误前尽可能多地解开递增残局。", difficulty: 4, estMin: 3, ranked: true, seedable: false, aiSupported: false, launch: "puzzlerush" },

    // Strategy
    { id: "nexus", category: "strategy", titleEn: "Nexus (Multi-Board Linked)", titleZh: "Nexus · 多棋盘联动", descEn: "2–3 linked boards with 6 portal types, shared Energy, AP & cross-board fusions.", descZh: "多棋盘导管传送、共享能量/行动点/储备槽与跨盘融合。", rulesEn: "Transfer tiles across portals with energy & cooldown tradeoffs; strict tile conservation.", rulesZh: "通过 6 类受限传送门在多棋盘间调配并跨盘融合方块。", difficulty: 4, estMin: 10, ranked: true, seedable: true, aiSupported: true, launch: "horizons:nexus" },
    { id: "dynamic_worlds", category: "strategy", titleEn: "Dynamic Worlds (10 Terrains)", titleZh: "动态世界 · 10 地形与变形", descEn: "Ice, locks, one-way valves, converters, storage vaults & telegraphed board morphs.", descZh: "10 种动态地形格、7 种棋盘变形与 7 类可预告环境事件。", rulesEn: "Every terrain & morph follows explicit deterministic rules recorded in ReplayV4.", rulesZh: "全部地形、扩张收缩与旋转均提前预告并纳入确定性回放。", difficulty: 4, estMin: 10, ranked: false, seedable: true, aiSupported: true, launch: "horizons:dynamic_worlds" },
    { id: "fibonacci", category: "strategy", titleEn: "Fibonacci Sequence", titleZh: "斐波那契合并", descEn: "Adjacent Fibonacci numbers merge (1+1=2, 2+3=5, 3+5=8).", descZh: "相邻斐波那契数合并，彻底改写排列逻辑。", rulesEn: "1+1=2 and consecutive Fib pairs merge.", rulesZh: "1+1=2 及相邻斐波那契数相加合并。", difficulty: 4, estMin: 10, ranked: false, seedable: true, aiSupported: true, launch: "builtin:fibonacci" },
    { id: "threes", category: "strategy", titleEn: "Threes! Asymmetric", titleZh: "Threes! 非对称 1+2=3", descEn: "1+2=3 merges, 1-cell step shifts & 3^rank scoring.", descZh: "1+2=3 非对称合并、每步位移 1 格、3^k 计分。", rulesEn: "Tiles shift 1 cell per move; 1+2=3 and ≥3 equal tiles merge.", rulesZh: "每步最多位移 1 格；1 与 2 合并为 3，≥3 同值合并。", difficulty: 4, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "strategic:threes" },
    { id: "hex", category: "strategy", titleEn: "Hexagonal 6-Dir Hive", titleZh: "六边形 6 方向蜂巢", descEn: "19-cell hexagonal grid with 6 axial slide directions.", descZh: "19 格六边形蜂巢棋盘，支持 6 轴向滑动合并。", rulesEn: "Axial 6-direction movement on 19 playable cells.", rulesZh: "19 可玩格，上下左右与东北/西南斜向合并。", difficulty: 4, estMin: 10, ranked: false, seedable: true, aiSupported: true, launch: "strategic:hex" },
    { id: "toroidal", category: "strategy", titleEn: "Toroidal Wrap-Around", titleZh: "环形无边界", descEn: "Edges wrap cyclically across boundaries!", descZh: "上下左右首尾相通的拓扑环形棋盘。", rulesEn: "Tiles wrap around edges without infinite loops.", rulesZh: "边界首尾相连，跨界直接合并。", difficulty: 4, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "strategic:toroidal" },
    { id: "portal", category: "strategy", titleEn: "Wormhole Portals", titleZh: "虫洞传送棋盘", descEn: "Linked portal cells teleport sliding tiles across the board.", descZh: "配对虫洞将滑动方块瞬移至棋盘另一端。", rulesEn: "Passing through a portal teleports once per move.", rulesZh: "方块滑入虫洞后瞬移至配对出口并继续滑动。", difficulty: 4, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "strategic:portal" },
    { id: "cube3d", category: "strategy", titleEn: "3D Cube (3×3×3 Orbit)", titleZh: "3D 立体旋转棋盘", descEn: "Interactive 360° draggable 3×3×3 cube with Z-layer merges!", descZh: "支持 360° 自由拖拽旋转视角的三层立体 2048！", rulesEn: "Arrows/WASD move inside layers; Q/E merge across Z-layers.", rulesZh: "方向键层内滑动，Q/E 跨 3 层 Z 轴合并。", difficulty: 5, estMin: 10, ranked: false, seedable: true, aiSupported: true, launch: "builtin:cube3d" },
    { id: "dual", category: "strategy", titleEn: "Dual Sync Boards", titleZh: "双棋盘同步操控", descEn: "One swipe controls two linked boards simultaneously.", descZh: "一次操作同时驱动左右两盘同步移动。", rulesEn: "Both boards must survive; single swipe drives both.", rulesZh: "单次输入双盘响应，任一死局即结束。", difficulty: 5, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "builtin:dual" },
    { id: "cross_mask", category: "strategy", titleEn: "Cross Non-Rect Mask", titleZh: "十字异形棋盘", descEn: "5×5 board with 4 locked corners forming a cross.", descZh: "屏蔽四角的十字形非矩形战略棋盘。", rulesEn: "21 playable cross cells; corners act as walls.", rulesZh: "21 格十字通道，四角为永久墙体。", difficulty: 3, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "strategic:cross_mask" },
    { id: "finite_deck", category: "strategy", titleEn: "Finite Deck (40 Tiles)", titleZh: "有限牌库 40 块", descEn: "Zero spawns once the 40-tile deck runs dry.", descZh: "40 块固定牌库耗尽后进入纯收官阶段。", rulesEn: "Fixed 40-tile spawn deck; maximize score before empty.", rulesZh: "共 40 次出块，合理规划每一步合并。", difficulty: 3, estMin: 5, ranked: false, seedable: true, aiSupported: true, launch: "strategic:finite_deck" },
    { id: "multi_stage", category: "strategy", titleEn: "Multi-Stage Escalation", titleZh: "多阶段晋升", descEn: "Clear 256→512→1024→2048 sequential milestones.", descZh: "依次突破 256→512→1024→2048 四阶段目标。", rulesEn: "Sequential stage objectives with milestone tracking.", rulesZh: "分阶段达成目标方块晋级。", difficulty: 3, estMin: 10, ranked: false, seedable: true, aiSupported: true, launch: "strategic:multi_stage" },

    // Adventure (Expedition, Roguelike & Special Mechanics)
    { id: "expedition_v4", category: "adventure", titleEn: "Expedition (6 Roles & Endless)", titleZh: "远征 · 六大角色与遗物进化", descEn: "6 distinct characters, active/passive skills, relic evolutions, chained events & Endless.", descZh: "6 位机制各异的角色、主动技能与消耗品、遗物进化、事件链与无尽远征。", rulesEn: "Clear 3 Acts + optional secret Final Boss, then enter mechanical Endless loops.", rulesZh: "通关三幕与隐藏终极 Boss，并挑战机制递进的无尽远征。", difficulty: 4, estMin: 14, ranked: true, seedable: true, aiSupported: true, launch: "horizons:expedition_v4" },
    { id: "roguelike", category: "adventure", titleEn: "Roguelike (24 Relics & Boss Map)", titleZh: "肉鸽 · 分支地图与 24 遗物", descEn: "Branching map, elites, boss modifiers, relic synergies & daily seed.", descZh: "多阶段分支路线、精英/Boss 词缀、遗物协同与每日冒险种子。", rulesEn: "Choose paths, trigger synergies, survive Boss boards across 3 ascensions.", rulesZh: "推进分支地图、组合遗物协同、击败 Boss 棋盘。", difficulty: 4, estMin: 12, ranked: false, seedable: true, aiSupported: true, launch: "roguelike2" },
    { id: "items", category: "adventure", titleEn: "Tactical Items (12 Tools)", titleZh: "12 大战术道具赛", descEn: "Strategic item charges, previews & item combos.", descZh: "12 种战术道具、作用预览与道具联动组合。", rulesEn: "Earn capped tactical items; combine Freeze+Shuffle or Swap+Double.", rulesZh: "合理分配道具充能，触发高阶道具联动。", difficulty: 3, estMin: 10, ranked: false, seedable: true, aiSupported: true, launch: "builtin:items" },
    { id: "wildcard", category: "adventure", titleEn: "Wildcard Prism", titleZh: "万能百搭", descEn: "Special ★ prism tile merges with any neighbor.", descZh: "万能 ★ 方块可与任意数字合并翻倍。", rulesEn: "Periodic wildcard tiles double whichever tile they collide with.", rulesZh: "百搭块与任意数字碰撞即触发翻倍升级。", difficulty: 2, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "builtin:wildcard" },
    { id: "blackhole", category: "adventure", titleEn: "Gravity Black Hole", titleZh: "引力黑洞", descEn: "Moving singularity absorbs stray low tiles.", descZh: "棋盘黑洞吞噬弱小杂块，考验走位控场。", rulesEn: "Black hole cell consumes colliding low tiles.", rulesZh: "撞入黑洞的方块会被吞噬消除。", difficulty: 4, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "builtin:blackhole" },
    { id: "quantum", category: "adventure", titleEn: "Quantum Leap", titleZh: "量子跃迁", descEn: "Quantum tiles phase-swap across the grid.", descZh: "量子态方块周期性跃迁换位。", rulesEn: "Periodic quantum phase shifts create tactical opportunities.", rulesZh: "触发量子跃迁打通被封死的大块。", difficulty: 4, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "builtin:quantum" },
    { id: "magnet", category: "adventure", titleEn: "Magnet Pull", titleZh: "磁力聚合", descEn: "Magnetic waves pull matching pairs together.", descZh: "磁力脉冲主动吸合同值方块。", rulesEn: "Periodic magnetic pulse draws equal tiles adjacent.", rulesZh: "磁力充能触发同值吸附。", difficulty: 3, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "builtin:magnet" },
    { id: "fog", category: "adventure", titleEn: "Fog of War", titleZh: "迷雾盲棋", descEn: "Unmerged tiles fade into fog — test your memory.", descZh: "低阶方块隐入迷雾，考验空间记忆力。", rulesEn: "Partial board visibility; merges briefly reveal neighbors.", rulesZh: "棋盘部分区域被迷雾遮蔽。", difficulty: 5, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "builtin:fog" },
    { id: "conveyor", category: "adventure", titleEn: "Conveyor Belt", titleZh: "传送带流水线", descEn: "Row 2 automatically shifts right after every move.", descZh: "第 2 行作为自动传送带，每步结束后循环右移一格。", rulesEn: "Plan merges around the deterministic belt shift each turn.", rulesZh: "利用传送带周期位移规划跨列合并。", difficulty: 4, estMin: 7, ranked: false, seedable: true, aiSupported: true, launch: "builtin:conveyor" },
    { id: "bomb", category: "adventure", titleEn: "Timed Bomb", titleZh: "定时拆弹", descEn: "Every 10 moves arms a 6-turn bomb tile; defuse by merging for +128 bonus.", descZh: "每 10 步激活 6 回合定时炸弹块，合并拆弹奖 +128 分，超时则封锁格子 4 回合。", rulesEn: "Balance long-term corner anchoring with urgent bomb defusal.", rulesZh: "在角位布局与紧急拆弹间做出战术取舍。", difficulty: 4, estMin: 7, ranked: false, seedable: true, aiSupported: true, launch: "builtin:bomb" },
    { id: "gravity", category: "adventure", titleEn: "Shifting Gravity", titleZh: "动态重力", descEn: "Gravity pulls every N moves in rotating directions.", descZh: "重力方向周期切换自动牵引棋盘。", rulesEn: "Automatic gravity shift every few turns.", rulesZh: "周期性自动施加额外重力方向滑动。", difficulty: 4, estMin: 8, ranked: false, seedable: true, aiSupported: true, launch: "builtin:gravity" },

    // Puzzle (Campaign, Puzzle Foundry & Endgames)
    { id: "puzzle_foundry", category: "puzzle", titleEn: "Puzzle Foundry (Auto-Verified)", titleZh: "残局工坊 · 程序化生成与求解", descEn: "9 puzzle archetypes solved by BFS/DFS/IDA*/DP with D4 symmetry deduplication.", descZh: "9 类残局自动生成，BFS/DFS/IDA*/DP 精确验证与 D4 对称去重。", rulesEn: "Explicitly distinguishes exact deterministic proofs from statistical estimates.", rulesZh: "严格区分确定性精确证明与随机统计估计。", difficulty: 4, estMin: 5, ranked: false, seedable: true, aiSupported: true, launch: "horizons:foundry" },
    { id: "campaign", category: "puzzle", titleEn: "Campaign (6 Regions · 24 Stages)", titleZh: "策略世界战役 · 6 区域 24 关", descEn: "Foundations, Frozen Realm, Gravity Lab, Nexus, Tactical Citadel & Singularity.", descZh: "六大主题策略区域渐进解锁机制，含区域 Boss 与 3 星挑战。", rulesEn: "Clear each region's progressive stages & optional bonus for 3 stars.", rulesZh: "循序攻克六大区域并达成额外目标拿满 3 星。", difficulty: 3, estMin: 6, ranked: false, seedable: true, aiSupported: true, launch: "campaign" },
    { id: "endgames", category: "puzzle", titleEn: "Verified Endgame Library (20+)", titleZh: "残局题库（20 关全验证）", descEn: "Beginner to Grandmaster & BFS-proven pure-logic puzzles.", descZh: "入门到宗师 16 关随机残局 + 4 关 BFS 最优解纯逻辑残局。", rulesEn: "Reach target tile within max moves; beat par for 3 stars.", rulesZh: "限定步数内合成目标块，低于标准步数获 3 星。", difficulty: 4, estMin: 4, ranked: false, seedable: true, aiSupported: true, launch: "academy:endgames" },

    // Custom & Sandbox
    { id: "sandbox", category: "custom", titleEn: "Advanced Sandbox", titleZh: "高级自由沙盒", descEn: "Edit any cell, tune spawn odds, rules, items & AI freely (unranked).", descZh: "自由摆块、调节出块率/规则/道具与 AI（严格隔离正式榜单）。", rulesEn: "Zero restrictions; sandbox runs never enter competitive leaderboards.", rulesZh: "完全自由实验环境，成绩绝不计入正式竞技榜。", difficulty: 1, estMin: 5, ranked: false, seedable: true, aiSupported: true, launch: "sandbox" },
    { id: "workshop_rules", category: "custom", titleEn: "Custom Rule Workshop", titleZh: "可视化规则工坊", descEn: "Build, validate & publish no-code declarative rulesets.", descZh: "无代码组合规则、自动冲突校验与社区发布。", rulesEn: "Declarative RuleSet Schema v2 — zero untrusted user JS.", rulesZh: "声明式安全规则配置，禁止任意脚本执行。", difficulty: 2, estMin: 5, ranked: false, seedable: true, aiSupported: true, launch: "workshop" },

    // Multiplayer
    { id: "tactics", category: "multiplayer", titleEn: "Tactics (Turn-Based 24-Skill Duel)", titleZh: "Tactics · 回合制战术对抗", descEn: "24 equally unlocked skills, Energy economy, telegraphed attacks & counterplay.", descZh: "24 种公平开放战术技能、能量博弈、强制提前预告与镜像反制。", rulesEn: "Play vs Tactics AI, Local Hotseat, or Async REST rooms with independent Glicko-2.", rulesZh: "支持人机、本地双人与异步在线回合制对抗，独立战术排位。", difficulty: 4, estMin: 8, ranked: true, seedable: true, aiSupported: true, launch: "horizons:tactics" },
    { id: "pvp", category: "multiplayer", titleEn: "1v1 Real-Time PvP", titleZh: "1v1 真人实时对战", descEn: "Private rooms, invite codes, obstacle attacks & live spectate.", descZh: "私人房间、邀请码、障碍物攻击与实时观战。", rulesEn: "Server-authoritative 1v1 match; AI strictly disabled.", rulesZh: "服务端权威判定，严禁使用 AI 辅助。", difficulty: 4, estMin: 5, ranked: true, seedable: true, aiSupported: false, launch: "arena:pvp" },
    { id: "async_challenge", category: "multiplayer", titleEn: "Async Ghost Challenge", titleZh: "异步同种子幽灵对决", descEn: "Challenge friends anytime with non-spoiling ghost progress!", descZh: "随时发起同种子链接挑战，实时对比幽灵进度条且零剧透！", rulesEn: "Same seed & rules; ghost shows score/maxTile without revealing future spawns.", rulesZh: "同种子同规则，幽灵仅展示对手历史进度绝不泄露未来出块。", difficulty: 3, estMin: 6, ranked: true, seedable: true, aiSupported: false, launch: "arena:async" },
  ];

  function loadArr(key) {
    try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
  }
  function saveArr(key, arr) {
    try { localStorage.setItem(key, JSON.stringify(arr)); } catch {}
  }

  function getFavorites() { return loadArr(FAV_KEY); }
  function toggleFavorite(modeId) {
    const favs = new Set(getFavorites());
    if (favs.has(modeId)) favs.delete(modeId);
    else favs.add(modeId);
    const arr = [...favs];
    saveArr(FAV_KEY, arr);
    return arr;
  }

  function getRecentModes() { return loadArr(RECENT_KEY); }
  function recordRecentMode(modeId) {
    if (!modeId) return;
    const arr = [modeId, ...getRecentModes().filter((x) => x !== modeId)].slice(0, 8);
    saveArr(RECENT_KEY, arr);
    return arr;
  }

  function getHiddenModes() { return loadArr(HIDDEN_KEY); }
  function toggleHideMode(modeId) {
    const h = new Set(getHiddenModes());
    if (h.has(modeId)) h.delete(modeId);
    else h.add(modeId);
    const arr = [...h];
    saveArr(HIDDEN_KEY, arr);
    return arr;
  }

  function queryModes({ category = "all", query = "", favoritesOnly = false, includeHidden = false } = {}) {
    const q = String(query || "").trim().toLowerCase();
    const favSet = new Set(getFavorites());
    const hideSet = includeHidden ? new Set() : new Set(getHiddenModes());
    return MODES.filter((m) => {
      if (hideSet.has(m.id)) return false;
      if (category && category !== "all" && m.category !== category) return false;
      if (favoritesOnly && !favSet.has(m.id)) return false;
      if (q) {
        const hay = `${m.id} ${m.titleEn} ${m.titleZh} ${m.descEn} ${m.descZh} ${m.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getModeById(id) {
    return MODES.find((m) => m.id === id) || null;
  }

  function compareModes(idA, idB) {
    const a = getModeById(idA), b = getModeById(idB);
    if (!a || !b) return null;
    return {
      a,
      b,
      rows: [
        { metric: "Category", a: a.category, b: b.category },
        { metric: "Difficulty", a: `${"★".repeat(a.difficulty)}${"☆".repeat(5 - a.difficulty)}`, b: `${"★".repeat(b.difficulty)}${"☆".repeat(5 - b.difficulty)}` },
        { metric: "Est. Time", a: `~${a.estMin} min`, b: `~${b.estMin} min` },
        { metric: "Ranked", a: a.ranked ? "Yes" : "No", b: b.ranked ? "Yes" : "No" },
        { metric: "Deterministic Seed", a: a.seedable ? "Yes" : "No", b: b.seedable ? "Yes" : "No" },
        { metric: "AI Solver Support", a: a.aiSupported ? "Supported" : "Human Only", b: b.aiSupported ? "Supported" : "Human Only" },
      ],
    };
  }

  /**
   * Privacy-preserving local recommendation engine based strictly on the player's own IndexedDB history.
   */
  function recommendModesForPlayer(runHistory = [], recentIds = []) {
    const recs = [];
    const seen = new Set(recentIds.slice(0, 2));
    const totalGames = Array.isArray(runHistory) ? runHistory.length : 0;
    const bestTile = totalGames ? Math.max(...runHistory.map((r) => Number(r.maxTile || 2))) : 2;
    const avgCorner = totalGames ? runHistory.reduce((a, r) => a + Number(r.cornerPct || 0), 0) / totalGames : 0;

    if (totalGames === 0) {
      recs.push({ mode: getModeById("normal"), reasonEn: "Start your first classic 4×4 run", reasonZh: "开启你的第一局经典 4×4 对局" });
      recs.push({ mode: getModeById("campaign"), reasonEn: "Learn core tactics step-by-step in Chapter 1", reasonZh: "从单人战役第 1 章循序渐进上手" });
      recs.push({ mode: getModeById("daily"), reasonEn: "Compare on today's global seed", reasonZh: "体验今日全球同种子挑战" });
      return recs.filter((r) => r.mode);
    }
    if (bestTile < 1024 || (avgCorner > 0 && avgCorner < 75)) {
      recs.push({ mode: getModeById("endgames"), reasonEn: "Targeted endgames will rapidly boost your 1024/2048 reach rate", reasonZh: "针对性残局练习能快速提高你的 1024/2048 达成率" });
    }
    if (bestTile >= 2048) {
      recs.push({ mode: getModeById("async_challenge"), reasonEn: "You've reached 2048+ — test your skill in Async Ghost Duels", reasonZh: "已具备 2048 实力，推荐挑战异步同种子幽灵对决" });
      recs.push({ mode: getModeById("threes"), reasonEn: "Master a fresh asymmetric merge ruleset", reasonZh: "挑战高策略深度的 Threes! 非对称规则" });
    }
    if (!seen.has("puzzlerush")) {
      recs.push({ mode: getModeById("puzzlerush"), reasonEn: "Fast 3-minute tactical endgame streak", reasonZh: "3 分钟高节奏残局连闯热身" });
    }
    if (!seen.has("roguelike")) {
      recs.push({ mode: getModeById("roguelike"), reasonEn: "Explore Roguelike branching boss map", reasonZh: "体验肉鸽 多分支 Boss 冒险地图" });
    }
    return recs.filter((r) => r.mode).slice(0, 3);
  }

  const api = {
    CATEGORIES,
    MODES,
    MODES_CATALOG: MODES.map((m) => Object.assign({}, m, { nameEn: m.titleEn, nameZh: m.titleZh, boardSize: 4 })),
    getFavorites,
    toggleFavorite,
    getHiddenModes,
    toggleHideMode,
    getRecentModes,
    recordRecentMode,
    queryModes,
    getModeById,
    compareModes,
    recommendModesForPlayer,
  };

  root.Game2048ModesRegistry = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
