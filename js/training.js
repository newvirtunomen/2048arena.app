/* 2048 Arena — Tiered Endgame Challenge Library, Interactive Strategy Lessons,
 * Real-Time Move Grader (Monotonicity / Empty / Corner / Snake Drills) & 2048 Knowledge Wiki.
 */
(function (root) {
  "use strict";

  const TIERED_ENDGAMES = [
    // Tier 1: Beginner (入门)
    { id: "eg_b1", tier: "beginner", tierZh: "入门", tierEn: "Beginner", goal: 128, parMoves: 10, maxMoves: 20, size: 4,
      titleZh: "初识角落链 · 合成 128", titleEn: "First Corner Chain · Build 128",
      tipZh: "保持最大块 64 在左上角，沿顶行依次合并 32 → 64 → 128。", tipEn: "Anchor 64 in top-left and merge 32 -> 64 -> 128 along row 1.",
      matrix: [[64,32,16,8],[4,4,8,2],[2,0,0,0],[0,0,0,0]] },
    { id: "eg_b2", tier: "beginner", tierZh: "入门", tierEn: "Beginner", goal: 256, parMoves: 12, maxMoves: 24, size: 4,
      titleZh: "双方向锁边 · 合成 256", titleEn: "2-Direction Lock · Build 256",
      tipZh: "尽量只用「上、左」两个方向收拢，避免误按向右把最大块拉出角落。", tipEn: "Favor Up and Left; avoid pulling 128 away from the corner.",
      matrix: [[128,64,32,16],[2,4,8,16],[0,2,0,0],[0,0,0,0]] },
    { id: "eg_b3", tier: "beginner", tierZh: "入门", tierEn: "Beginner", goal: 256, parMoves: 8, maxMoves: 16, size: 4,
      titleZh: "解救孤立小块", titleEn: "Rescue the Trapped 2",
      tipZh: "先清出外围通道，让被夹在中间的 2 与 4 顺利配对。", tipEn: "Open a lane to merge the trapped 2 and 4 cleanly.",
      matrix: [[128,64,32,4],[16,2,16,4],[8,2,8,2],[0,0,0,0]] },
    { id: "eg_b4", tier: "beginner", tierZh: "入门", tierEn: "Beginner", goal: 512, parMoves: 16, maxMoves: 30, size: 4,
      titleZh: "蛇形回折初体验 · 512", titleEn: "Intro Snake Fold · 512",
      tipZh: "第一行从左到右递减，第二行从右到左递减，连成 S 型高速通道。", tipEn: "Order row 1 descending left-to-right and row 2 right-to-left.",
      matrix: [[256,128,64,32],[4,8,16,32],[2,0,0,0],[0,0,0,0]] },

    // Tier 2: Intermediate (进阶)
    { id: "eg_i1", tier: "intermediate", tierZh: "进阶", tierEn: "Intermediate", goal: 1024, parMoves: 14, maxMoves: 28, size: 4,
      titleZh: "链式瀑布 · 一气呵成 1024", titleEn: "Cascade Waterfall · Hit 1024",
      tipZh: "按 16→32→64→128→256→512→1024 顺序触发连环折叠。", tipEn: "Trigger a continuous chain collapse all the way to 1024.",
      matrix: [[512,256,128,64],[8,16,16,32],[4,2,4,2],[0,0,0,0]] },
    { id: "eg_i2", tier: "intermediate", tierZh: "进阶", tierEn: "Intermediate", goal: 512, parMoves: 18, maxMoves: 34, size: 4,
      titleZh: "错位角落抢救战", titleEn: "Unanchored Corner Recovery",
      tipZh: "最大块 256 跑到了中间！先清出顶行并把 256 推回左上角再合并。", tipEn: "256 drifted off-corner! Clear row 1 and re-anchor before merging.",
      matrix: [[32,256,64,16],[16,128,64,8],[4,8,32,4],[2,0,0,2]] },
    { id: "eg_i3", tier: "intermediate", tierZh: "进阶", tierEn: "Intermediate", goal: 512, parMoves: 16, maxMoves: 32, size: 4,
      titleZh: "满行防锁死 · 空格管理", titleEn: "Full-Row Anti-Lock Discipline",
      tipZh: "顶行已满且无横向合并，绝不能轻易按下！利用二三行腾出空间。", tipEn: "Row 1 is locked; never swipe Down without backup! Free space in rows 2-3.",
      matrix: [[256,128,64,32],[16,32,16,8],[8,4,8,4],[4,2,4,0]] },
    { id: "eg_i4", tier: "intermediate", tierZh: "进阶", tierEn: "Intermediate", goal: 256, parMoves: 18, maxMoves: 36, size: 3,
      titleZh: "迷你 3×3 极限生存 · 256", titleEn: "Mini 3x3 Survival · 256",
      tipZh: "3×3 仅有 9 格，每一步都要维持严格蛇形并保留至少 2 个空格。", tipEn: "Only 9 cells! Keep strict snake order and >= 2 empty cells.",
      matrix: [[128,64,32],[8,16,16],[2,4,0]] },

    // Tier 3: Advanced (高级)
    { id: "eg_a1", tier: "advanced", tierZh: "高级", tierEn: "Advanced", goal: 2048, parMoves: 18, maxMoves: 36, size: 4,
      titleZh: "冲刺 2048 · 终局收官", titleEn: "2048 Finishing Sequence",
      tipZh: "稳住 1024-512-256-128 顶行，利用第二行补齐最后一个 128 完成收割！", tipEn: "Hold row 1 (1024-512-256-128) and finish the second 128 on row 2.",
      matrix: [[1024,512,256,128],[16,32,64,64],[4,8,16,8],[2,0,2,0]] },
    { id: "eg_a2", tier: "advanced", tierZh: "高级", tierEn: "Advanced", goal: 1024, parMoves: 22, maxMoves: 42, size: 4,
      titleZh: "奇偶陷阱大逃杀", titleEn: "Checkerboard Parity Escape",
      tipZh: "棋盘出现相邻交错僵局，需精准构造一对合并打破奇偶锁。", tipEn: "Break the alternating checkerboard parity trap with a clean setup merge.",
      matrix: [[512,256,128,64],[32,64,32,16],[16,32,16,8],[4,8,4,2]] },
    { id: "eg_a3", tier: "advanced", tierZh: "高级", tierEn: "Advanced", goal: 2048, parMoves: 24, maxMoves: 45, size: 4,
      titleZh: "高 4 出块率控盘 · 2048", titleEn: "High 4-Spawn Control · 2048",
      spawn4Prob: 0.3,
      tipZh: "本关出 4 概率高达 30%，务必在角落外侧预留 4 的落点缓冲。", tipEn: "30% 4-spawn rate! Leave buffer slots for unexpected 4s.",
      matrix: [[1024,512,256,64],[8,16,64,128],[4,8,16,32],[0,2,4,0]] },
    { id: "eg_a4", tier: "advanced", tierZh: "高级", tierEn: "Advanced", goal: 1024, parMoves: 20, maxMoves: 38, size: 4,
      titleZh: "双障碍突围 · 1024", titleEn: "Twin-Stone Obstacle · 1024",
      tipZh: "两块磐石封锁了中央走廊，绕行外圈完成 512 + 512 会师。", tipEn: "Two stones block the center; route merges around the outer ring.",
      matrix: [[512,256,128,64],[32,-1,-1,64],[16,32,64,32],[4,8,16,0]] },

    // Tier 4: Grandmaster (宗师)
    { id: "eg_g1", tier: "grandmaster", tierZh: "宗师", tierEn: "Grandmaster", goal: 4096, parMoves: 24, maxMoves: 48, size: 4,
      titleZh: "宗师终局 · 4096 封神", titleEn: "Grandmaster 4096 Ascension",
      tipZh: "经典 2048-1024-512-256-128 蛇形全链，任何一次错误滑行都会崩盘！", tipEn: "Full 2048-to-128 snake chain; one wrong swipe collapses the endgame.",
      matrix: [[2048,1024,512,256],[32,64,128,128],[16,16,8,4],[2,0,0,2]] },
    { id: "eg_g2", tier: "grandmaster", tierZh: "宗师", tierEn: "Grandmaster", goal: 2048, parMoves: 26, maxMoves: 50, size: 4,
      titleZh: "失角绝境逆转 · 2048", titleEn: "Lost-Corner Miracle · 2048",
      tipZh: "1024 旁塞进了一个致命的 2！利用 512 链条强行吸回角落或顺势反折。", tipEn: "A lethal 2 slipped into the corner! Re-route the 512 chain to save 2048.",
      matrix: [[2,1024,512,256],[4,128,256,128],[8,32,64,64],[2,8,16,0]] },
    { id: "eg_g3", tier: "grandmaster", tierZh: "宗师", tierEn: "Grandmaster", goal: 4096, parMoves: 28, maxMoves: 55, size: 4,
      titleZh: "双格残血极限合成 4096", titleEn: "2-Empty-Cell 4096 Tightrope",
      tipZh: "全盘只剩 2 个空格，精准计算每一步后的空格净变化！", tipEn: "Only 2 empty cells left — calculate exact net empty-cell delta every turn!",
      matrix: [[2048,1024,512,256],[32,64,128,128],[16,32,32,64],[4,8,0,0]] },
    { id: "eg_g4", tier: "grandmaster", tierZh: "宗师", tierEn: "Grandmaster", goal: 8192, parMoves: 22, maxMoves: 45, size: 4,
      titleZh: "殿堂挑战 · 冲刺 8192", titleEn: "Hall of Fame · Reach 8192",
      tipZh: "向世界级高手致敬：稳步兑现 4096 + 2048 + 1024 + 512 + 256 终极连消。", tipEn: "Execute the world-class 4096-to-256 chain cleanly to unlock 8192.",
      matrix: [[4096,2048,1024,512],[64,128,256,256],[32,32,16,8],[4,2,0,0]] },
  ];

  const SKILL_DRILLS = [
    {
      id: "drill_corner",
      focus: "corner",
      titleZh: "🎯 角落固定专项训练",
      titleEn: "🎯 Corner Anchor Discipline",
      descZh: "在 20 步内全程将最大方块牢牢锁定在角落并至少合成一次 256，不掉角即通过。",
      descEn: "Keep your largest tile locked in a corner for 20 moves while reaching 256.",
      matrix: [[128,64,32,16],[8,16,8,4],[4,2,4,2],[0,0,0,0]],
      goalTile: 256,
    },
    {
      id: "drill_mono",
      focus: "monotonicity",
      titleZh: "📐 单调性梯度专项训练",
      titleEn: "📐 Monotonicity Gradient Drill",
      descZh: "保持每行每列数字严格递减，消除“大-小-大”夹心谷底，维持高单调评分。",
      descEn: "Maintain strictly decreasing rows/cols and eliminate large-small-large valleys.",
      matrix: [[256,64,128,16],[32,16,32,8],[8,4,8,2],[0,2,0,0]],
      goalTile: 512,
    },
    {
      id: "drill_empty",
      focus: "empty",
      titleZh: "🫧 空格生命线管理训练",
      titleEn: "🫧 Empty-Cell Lifeline Drill",
      descZh: "从仅有 3 个空格的危机盘面出发，通过高效连消将空格数恢复到 ≥ 6 格。",
      descEn: "Recover from a 3-empty-cell crisis back to >= 6 empty cells via clean merges.",
      matrix: [[256,128,64,32],[16,32,16,16],[8,8,4,4],[2,0,0,0]],
      goalTile: 512,
    },
    {
      id: "drill_snake",
      focus: "snake",
      titleZh: "🐍 蛇形排列整理训练",
      titleEn: "🐍 Snake-Chain Ordering Drill",
      descZh: "把凌乱的中盘整理为标准 S 型蛇形递减链，让 512 顺利衔接 256→128→64。",
      descEn: "Reorganize a messy midgame into a clean S-shaped 512->256->128->64 snake chain.",
      matrix: [[512,128,256,32],[16,64,32,64],[8,16,8,4],[2,0,0,0]],
      goalTile: 1024,
    },
  ];

  const STRATEGY_WIKI = [
    {
      cat: "strategy",
      titleZh: "1. 角落锚定与双方向法则（Corner & 2-Direction Rule）",
      titleEn: "1. Corner Anchor & 2-Direction Rule",
      summaryZh: "选定一个角落（如左上角）作为最大数字永久基地，80% 以上步数仅使用「上」和「左」，用「右」作为补位、极少使用「下」。",
      summaryEn: "Pin your max tile in one corner (e.g., top-left). Use Up and Left for 80%+ of moves; treat Down as an emergency-only move.",
      bodyZh: "新手最常犯的错误是四个方向随意滑动，导致大数分散在棋盘中央。一旦最大块被固定在角落，只要**顶行填满 4 个互不相同的数字**，向右滑也不会把最大块拖离角落——这就是高手稳过 2048 与 4096 的第一铁律。",
      bodyEn: "Beginners swipe in all 4 directions, scattering high tiles into the center. Once your max tile sits in a corner and Row 1 holds 4 distinct tiles, even swiping Right keeps it locked in place.",
      exampleMatrix: [[512,256,128,64],[8,16,32,32],[4,2,0,0],[0,0,0,0]],
    },
    {
      cat: "strategy",
      titleZh: "2. 蛇形递减链（Snake Chain Architecture）",
      titleEn: "2. Snake Chain Architecture",
      summaryZh: "第一行左→右递减（1024-512-256-128），第二行右→左递减（64-32-16-8），形成连续折叠瀑布。",
      summaryEn: "Order Row 1 descending left-to-right and Row 2 right-to-left so merges cascade continuously.",
      bodyZh: "为什么蛇形比普通同向递减更强？因为当第二行最右侧合成出 128 时，它恰好紧邻第一行最右侧的 128！只需一步向上合并，就能像多米诺骨牌一样连续折叠出 256→512→1024→2048，瞬间释放大量空格。",
      bodyEn: "When Row 2 builds a matching tile on the far right, it sits directly beneath Row 1's smallest tile—triggering a single domino collapse up to 2048 and freeing 4+ empty cells at once.",
      exampleMatrix: [[1024,512,256,128],[8,16,32,64],[4,4,2,0],[0,0,0,0]],
    },
    {
      cat: "strategy",
      titleZh: "3. 失角抢救与奇偶破局（Corner Recovery & Parity）",
      titleEn: "3. Corner Recovery & Parity Control",
      summaryZh: "被迫按下导致顶行漏进小块 2 时，切忌慌乱乱滑，先清空目标角同列或同行的障碍块再推回。",
      summaryEn: "If forced to swipe Down and a 2 slips into your corner, do not panic—merge neighboring tiles to clear the corner lane cleanly.",
      bodyZh: "高分局（4096→8192）往往败在两次连续失误：第一次被迫离开角落，第二次急于拉回反而把 2 卡死在角里。正确做法是评估空格净变化，用 2~3 步局部合并把角落里的 2 升成 4→8→16，顺势与主链汇合。",
      bodyEn: "High-level games rarely end from one forced move—they end from panic. Instead of forcing the corner back immediately, upgrade the intruding 2 into 4->8->16 to absorb it cleanly.",
      exampleMatrix: [[2,512,256,128],[2,64,128,64],[4,16,32,32],[0,4,8,0]],
    },
    {
      cat: "ai",
      titleZh: "4. Expectimax + 置换表 + 16 位行查表（Search AI 原理）",
      titleEn: "4. Expectimax, Transposition Tables & 16-Bit Row LUTs",
      summaryZh: "2048 是典型的随机双人博弈（玩家 Max 节点 vs 系统随机出块 Chance 节点），Expectimax 是最强经典搜索框架。",
      summaryEn: "2048 is a stochastic Max-vs-Chance game. Expectimax with 65,536-entry row lookup tables searches thousands of states per millisecond.",
      bodyZh: "2048 Arena 的 Expectimax Master 将 4×4 棋盘每行编码为 16 位整数（每格 4 bit 存 2 的幂次），预计算 65,536 种行转移与单调/蛇形估值表，再结合置换表（Transposition Table）缓存重复局面与 0.9/0.1 概率剪枝，可在浏览器中稳定冲击 4096~8192。",
      bodyEn: "2048 Arena's Expectimax Master encodes each row as a 16-bit integer, precomputes 65,536 row transitions and monotonicity tables, and uses transposition caching + probability pruning to reach 4096–8192 in-browser.",
      exampleMatrix: [[2048,1024,512,128],[16,32,64,128],[4,8,16,32],[2,0,0,0]],
    },
    {
      cat: "ai",
      titleZh: "5. TD(0) N-Tuple 神经网络学习（学习型 AI 原理）",
      titleEn: "5. TD(0) N-Tuple Network Reinforcement Learning",
      summaryZh: "无需人工写死蛇形规则！通过自对弈时序差分学习（Afterstate TD Learning），从零自动习得 2048 顶级棋感。",
      summaryEn: "Learns 2048 value functions purely from self-play using symmetric 4-tuple lookup tables and afterstate TD(0) updates—no hand-coded snake weights.",
      bodyZh: "受 Szubert & Jaśkowski (2014) 与 Matsuzaki (2016) 论文启发，2048 Arena 内置了 4 组 4-tuple × 8 重二面体对称（共 32 维特征、总计仅 1MB 内存）的真实 TD(0) 网络。你可以在 AI 实验室的「N-Tuple 训练」标签里亲眼看到它从随机瞎走一步步进化出角落蛇形意识，并与其他搜索算法同台竞技！",
      bodyEn: "Inspired by Szubert & Jaskowski (2014), our built-in N-Tuple network maps 4 symmetric 4-tuples across all 8 dihedral board symmetries (1 MB total) and trains live inside the Web Worker via afterstate TD(0).",
      exampleMatrix: [[512,256,128,64],[32,64,32,16],[8,16,8,4],[2,0,0,0]],
    },
    {
      cat: "modes",
      titleZh: "6. 玩法百科与世界纪录基准（经典 / 大师 / 创意 18 模式）",
      titleEn: "6. Mode Encyclopedia & World Record Benchmarks",
      summaryZh: "经典 4×4 理论极限方块为 131,072（需完美 4 出块）；人类常规高手目标为 4096/8192/16384，顶级 AI 可稳定达成 32768。",
      summaryEn: "Theoretical 4x4 maximum tile is 131,072. Strong human players target 4096–16384; top N-Tuple + Expectimax AIs reliably reach 32,768.",
      bodyZh: "• **经典 4×4 排位**：纯手打无撤销无提示，支持同种子复现与全服榜单。\n• **每日挑战 & 异步锦标赛**：全服共享同一 Mulberry32 种子，彻底消除运气差。\n• **创意工坊与自定义规则**：支持斐波那契、引力黑洞（超新星反哺）、镜像×1.6+锚定、肉鸽 24 遗物、12 战术道具及玩家自定义异形棋盘！",
      bodyEn: "• Classic 4x4 Ranked: Pure manual play with deterministic seed tracking.\n• Daily & Async Tournaments: Identical Mulberry32 spawn stream for every competitor.\n• Creative & Visual Rule Editor: Fibonacci, Black Hole Supernova, Mirror Anchor, 24-Relic Roguelike, 12 Items, plus custom board masks!",
      exampleMatrix: [[4096,2048,1024,512],[32,64,128,256],[16,8,4,2],[0,0,0,0]],
    },
  ];

  // Real-time move grader for interactive drills & mistake coaching
  function gradePlayerMove(prevGrid, chosenDir, aiMod, isEn = false) {
    const AI = aiMod || root.Game2048AI;
    if (!AI || !Array.isArray(prevGrid) || prevGrid.length !== 4) return null;
    const ev = AI.evaluateDirectionsExpectimax(prevGrid, 2);
    if (!ev || ev.bestDir < 0) return null;
    const dirs = isEn ? ["Up ↑", "Down ↓", "Left ←", "Right →"] : ["上 ↑", "下 ↓", "左 ←", "右 →"];
    const bestVal = ev.scores[ev.bestDir];
    const chosenVal = ev.scores[chosenDir];
    if (chosenVal === null || chosenVal === undefined || !Number.isFinite(chosenVal)) return null;
    const loss = Math.max(0, bestVal - chosenVal);
    let grade = "optimal";
    let badge = isEn ? "⭐ Optimal" : "⭐ 最优走法";
    let color = "#10b981";
    if (chosenDir !== ev.bestDir) {
      if (loss < 180) {
        grade = "good";
        badge = isEn ? "✓ Good" : "✓ 良好";
        color = "#3b82f6";
      } else if (loss < 900) {
        grade = "inaccuracy";
        badge = isEn ? `⚠ Inaccuracy (Better: ${dirs[ev.bestDir]})` : `⚠ 略有偏离（建议 ${dirs[ev.bestDir]}）`;
        color = "#f59e0b";
      } else {
        grade = "blunder";
        badge = isEn ? `❌ Blunder! Better: ${dirs[ev.bestDir]}` : `❌ 关键失误！更优方向：${dirs[ev.bestDir]}`;
        color = "#ef4444";
      }
    }
    return {
      grade,
      badge,
      color,
      chosenDir,
      bestDir: ev.bestDir,
      loss: Math.round(loss),
      reason: isEn ? (ev.reasonEn || "") : (ev.reasonZh || ""),
    };
  }

  const api = {
    TIERED_ENDGAMES,
    SKILL_DRILLS,
    STRATEGY_WIKI,
    gradePlayerMove,
  };
  root.Game2048Training = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof self !== "undefined" ? self : globalThis));
