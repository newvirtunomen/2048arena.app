/* 2048 Arena v2.0 — Verified Endgame Academy (20 Levels), 12-Lesson Interactive Curriculum,
 * 12 Specialized Skill Drills (with Pass/Fail/Scoring), Adaptive Error-Driven Recommender,
 * Real-Time Move Grader & Fact-Checked 2048 Strategy/AI Wiki.
 */
(function (root) {
  "use strict";

  const CoreRef = () => root.Game2048Core || (typeof require === "function" ? (() => { try { return require("./core.js"); } catch { return null; } })() : null);
  const AIRef = () => root.Game2048AI || (typeof require === "function" ? (() => { try { return require("./ai.js"); } catch { return null; } })() : null);
  const EngineRef = () => root.Game2048Engine || (typeof require === "function" ? (() => { try { return require("./engine.js"); } catch { return null; } })() : null);

  // =========================================================================
  // 1. 20 VERIFIED TIERED ENDGAMES (incl. fixed eg_a2 + 4 Deterministic Logic Puzzles)
  // =========================================================================
  const TIERED_ENDGAMES = [
    // Tier 1: Beginner (入门)
    { id: "eg_b1", tier: "beginner", tierZh: "入门", tierEn: "Beginner", goal: 128, parMoves: 6, maxMoves: 16, size: 4, kind: "stochastic",
      titleZh: "初识角落链 · 合成 128", titleEn: "First Corner Chain · Build 128",
      tipZh: "保持最大块 64 在左上角，沿顶行依次合并 16 → 32 → 64 → 128。", tipEn: "Anchor 64 in top-left and collapse 16 -> 32 -> 64 -> 128 along row 1.",
      matrix: [[64,32,16,8],[4,4,8,2],[2,0,0,0],[0,0,0,0]] },
    { id: "eg_b2", tier: "beginner", tierZh: "入门", tierEn: "Beginner", goal: 256, parMoves: 7, maxMoves: 18, size: 4, kind: "stochastic",
      titleZh: "双方向锁边 · 合成 256", titleEn: "2-Direction Lock · Build 256",
      tipZh: "优先使用「上、左」两个方向收拢，避免误按向右把最大块拉出角落。", tipEn: "Favor Up and Left; avoid pulling 128 away from the corner.",
      matrix: [[128,64,32,16],[2,4,8,16],[0,2,0,0],[0,0,0,0]] },
    { id: "eg_b3", tier: "beginner", tierZh: "入门", tierEn: "Beginner", goal: 256, parMoves: 10, maxMoves: 22, size: 4, kind: "stochastic",
      titleZh: "解救孤立小块", titleEn: "Rescue the Trapped 2",
      tipZh: "先清出外围通道，让被夹在中间的 2 与 4 顺利配对，随后推进至 256。", tipEn: "Open a lane to merge the trapped 2 and 4 cleanly, then finish 256.",
      matrix: [[128,64,32,4],[16,2,16,4],[8,2,8,2],[0,0,0,0]] },
    { id: "eg_b4", tier: "beginner", tierZh: "入门", tierEn: "Beginner", goal: 512, parMoves: 8, maxMoves: 20, size: 4, kind: "stochastic",
      titleZh: "蛇形回折初体验 · 512", titleEn: "Intro Snake Fold · 512",
      tipZh: "第一行左→右递减，第二行右→左递减，分步顺序合并 32→64→128→256→512。", tipEn: "Order row 1 left-to-right and row 2 right-to-left, then merge step-by-step to 512.",
      matrix: [[256,128,64,32],[4,8,16,32],[2,0,0,0],[0,0,0,0]] },

    // Tier 2: Intermediate (进阶)
    { id: "eg_i1", tier: "intermediate", tierZh: "进阶", tierEn: "Intermediate", goal: 1024, parMoves: 10, maxMoves: 24, size: 4, kind: "stochastic",
      titleZh: "链式顺序收官 · 1024", titleEn: "Sequential Chain Finish · 1024",
      tipZh: "先在第二行合出 64，再分多步依次收割 64→128→256→512→1024。", tipEn: "Build 64 on row 2, then harvest 64->128->256->512->1024 over sequential moves.",
      matrix: [[512,256,128,64],[8,16,16,32],[4,2,4,2],[0,0,0,0]] },
    { id: "eg_i2", tier: "intermediate", tierZh: "进阶", tierEn: "Intermediate", goal: 512, parMoves: 16, maxMoves: 32, size: 4, kind: "stochastic", verifiedSolveRate: 50,
      titleZh: "错位角落抢救战", titleEn: "Unanchored Corner Recovery",
      tipZh: "最大块 256 跑到了中间！先合并 64+64=128 与 128+128=256，顺势推回左上角合成 512。", tipEn: "256 drifted off-corner! Merge the 64s and 128s cleanly and anchor 512.",
      matrix: [[32,256,64,16],[16,128,64,8],[4,8,32,4],[2,0,0,2]] },
    { id: "eg_i3", tier: "intermediate", tierZh: "进阶", tierEn: "Intermediate", goal: 512, parMoves: 12, maxMoves: 28, size: 4, kind: "stochastic",
      titleZh: "满行防锁死 · 空格管理", titleEn: "Full-Row Anti-Lock Discipline",
      tipZh: "顶行已满且无横向合并，谨慎操作下移，利用二三行腾出空间并推进至 512。", tipEn: "Row 1 is locked; create room in rows 2-3 before collapsing to 512.",
      matrix: [[256,128,64,32],[16,32,16,16],[8,4,8,8],[4,2,4,0]] },
    { id: "eg_i4", tier: "intermediate", tierZh: "进阶", tierEn: "Intermediate", goal: 256, parMoves: 7, maxMoves: 18, size: 3, kind: "stochastic",
      titleZh: "迷你 3×3 极限生存 · 256", titleEn: "Mini 3x3 Survival · 256",
      tipZh: "3×3 仅有 9 格，每一步都要维持严格蛇形并尽量留出至少 2 个空格。", tipEn: "Only 9 cells! Keep strict snake order and >= 2 empty cells.",
      matrix: [[128,64,32],[8,16,16],[2,4,0]] },

    // Tier 3: Advanced (高级) — FIXED eg_a2!
    { id: "eg_a1", tier: "advanced", tierZh: "高级", tierEn: "Advanced", goal: 2048, parMoves: 9, maxMoves: 24, size: 4, kind: "stochastic",
      titleZh: "冲刺 2048 · 终局收官", titleEn: "2048 Finishing Sequence",
      tipZh: "稳住 1024-512-256-128 顶行，在第二行把 64+64=128 推至顶行完成终极收割！", tipEn: "Hold row 1 (1024-512-256-128) and fuse 64+64=128 on row 2 to finish 2048.",
      matrix: [[1024,512,256,128],[16,32,64,64],[4,8,16,8],[2,0,2,0]] },
    { id: "eg_a2", tier: "advanced", tierZh: "高级", tierEn: "Advanced", goal: 1024, parMoves: 11, maxMoves: 28, size: 4, kind: "stochastic",
      titleZh: "奇偶陷阱大逃杀（已修复验证）", titleEn: "Checkerboard Parity Escape",
      tipZh: "棋盘陷入交错僵局，利用右列 64+64 破局打开空格，再顺序收割至 1024。", tipEn: "Break the alternating checkerboard trap via the right-column 64+64 merge to reach 1024.",
      matrix: [[512,256,128,64],[32,64,32,64],[16,32,16,8],[4,8,4,0]] },
    { id: "eg_a3", tier: "advanced", tierZh: "高级", tierEn: "Advanced", goal: 2048, parMoves: 12, maxMoves: 30, size: 4, kind: "stochastic",
      spawn4Prob: 0.3,
      titleZh: "高 4 出块率控盘 · 2048", titleEn: "High 4-Spawn Control · 2048",
      tipZh: "本关出 4 概率高达 30%，务必在角落外侧预留 4 的落点缓冲。", tipEn: "30% 4-spawn rate! Leave buffer slots for unexpected 4s.",
      matrix: [[1024,512,256,64],[8,16,64,128],[4,8,16,32],[0,2,4,0]] },
    { id: "eg_a4", tier: "advanced", tierZh: "高级", tierEn: "Advanced", goal: 1024, parMoves: 11, maxMoves: 28, size: 4, kind: "stochastic",
      titleZh: "双障碍突围 · 1024", titleEn: "Twin-Stone Obstacle · 1024",
      tipZh: "两块磐石封锁了中央走廊，沿右侧与顶行外圈完成 64→128→256→512→1024 会师。", tipEn: "Two stones block the center; route merges around the outer ring to reach 1024.",
      matrix: [[512,256,128,64],[32,-1,-1,64],[16,32,64,32],[4,8,16,0]] },

    // Tier 4: Grandmaster (宗师)
    { id: "eg_g1", tier: "grandmaster", tierZh: "宗师", tierEn: "Grandmaster", goal: 4096, parMoves: 9, maxMoves: 24, size: 4, kind: "stochastic",
      titleZh: "宗师终局 · 4096 封神", titleEn: "Grandmaster 4096 Ascension",
      tipZh: "经典 2048-1024-512-256 蛇形全链，在第二行合成 256 后分步向上与向左收割。", tipEn: "Full 2048-to-256 snake chain; forge 256 on row 2 then collapse cleanly to 4096.",
      matrix: [[2048,1024,512,256],[32,64,128,128],[16,16,8,4],[2,0,0,2]] },
    { id: "eg_g2", tier: "grandmaster", tierZh: "宗师", tierEn: "Grandmaster", goal: 2048, parMoves: 24, maxMoves: 44, size: 4, kind: "stochastic", verifiedSolveRate: 33,
      titleZh: "失角绝境逆转 · 2048", titleEn: "Lost-Corner Miracle · 2048",
      tipZh: "1024 旁塞进了一个致命的 2！利用第二行 256 与 128 链条反折合成 2048。", tipEn: "A 2 intruded into top-left! Route row 2's 256+128 chain to forge 2048.",
      matrix: [[2,1024,512,256],[4,128,256,128],[8,32,64,64],[2,8,16,0]] },
    { id: "eg_g3", tier: "grandmaster", tierZh: "宗师", tierEn: "Grandmaster", goal: 4096, parMoves: 10, maxMoves: 26, size: 4, kind: "stochastic",
      titleZh: "双格残血极限合成 4096", titleEn: "2-Empty-Cell 4096 Tightrope",
      tipZh: "全盘只剩 2 个空格，精准计算每一步后的空格净变化并完成 4096 收割！", tipEn: "Only 2 empty cells left — calculate exact net empty-cell delta every move!",
      matrix: [[2048,1024,512,256],[32,64,128,128],[16,32,32,64],[4,8,0,0]] },
    { id: "eg_g4", tier: "grandmaster", tierZh: "宗师", tierEn: "Grandmaster", goal: 8192, parMoves: 9, maxMoves: 24, size: 4, kind: "stochastic",
      titleZh: "殿堂挑战 · 冲刺 8192", titleEn: "Hall of Fame · Reach 8192",
      tipZh: "稳步兑现 256+256→512→1024→2048→4096→8192 的 6 步经典终局。", tipEn: "Execute the 6-step 256+256->512->1024->2048->4096->8192 master collapse.",
      matrix: [[4096,2048,1024,512],[64,128,256,256],[32,32,16,8],[4,2,0,0]] },

    // Tier 5: Pure-Logic Zero-Spawn Deterministic Endgames (with Exact Reference Solutions!)
    { id: "eg_p1", tier: "logic", tierZh: "纯逻辑", tierEn: "Pure Logic", goal: 64, parMoves: 5, maxMoves: 8, size: 4, kind: "deterministic", spawnMode: "none", referenceSolution: [3, 0, 3, 0, 2],
      titleZh: "零随机逻辑谜题 I · 精确 64", titleEn: "Zero-Spawn Logic I · Exact 64",
      tipZh: "本关不产生任何随机新块！用最少步数把盘面所有小块精准聚合成 64。", tipEn: "Zero random spawns! Combine all tiles on the board into 64 in minimum moves.",
      matrix: [[32,0,0,16],[0,0,0,0],[8,0,0,4],[0,0,2,2]] },
    { id: "eg_p2", tier: "logic", tierZh: "纯逻辑", tierEn: "Pure Logic", goal: 128, parMoves: 5, maxMoves: 9, size: 4, kind: "deterministic", spawnMode: "none", referenceSolution: [3, 1, 3, 0, 0],
      titleZh: "零随机逻辑谜题 II · 绕石合 128", titleEn: "Zero-Spawn Logic II · Stone Maze 128",
      tipZh: "无随机出块！利用两块磐石作为支点借位停靠，精准拼出 128。", tipEn: "Zero spawns! Use the two stone obstacles as bumpers to align and forge 128.",
      matrix: [[64,0,-1,32],[0,0,0,0],[16,-1,8,0],[0,0,4,4]] },
    { id: "eg_p3", tier: "logic", tierZh: "纯逻辑", tierEn: "Pure Logic", goal: 256, parMoves: 5, maxMoves: 9, size: 4, kind: "deterministic", spawnMode: "none", referenceSolution: [2, 0, 1, 2, 0],
      titleZh: "零随机逻辑谜题 III · 四角归心 256", titleEn: "Zero-Spawn Logic III · Four-Corner 256",
      tipZh: "四个角落分别驻守关键数字，选错第一步方向就会彻底卡死！", tipEn: "Key tiles wait in all four corners — one wrong direction locks the puzzle!",
      matrix: [[128,0,0,64],[0,8,8,0],[0,16,0,0],[32,0,0,0]] },
    { id: "eg_p4", tier: "logic", tierZh: "纯逻辑", tierEn: "Pure Logic", goal: 512, parMoves: 5, maxMoves: 9, size: 4, kind: "deterministic", spawnMode: "none", referenceSolution: [3, 0, 2, 2, 2],
      titleZh: "零随机逻辑谜题 IV · 完美蛇形 512", titleEn: "Zero-Spawn Logic IV · Perfect 512",
      tipZh: "纯逻辑终极考验：零随机干扰，用最短步数完成 16→32→64→128→256→512。", tipEn: "Pure logic finale: zero RNG, collapse 16->32->64->128->256->512 optimally.",
      matrix: [[256,128,64,32],[0,0,16,16],[0,0,0,0],[0,0,0,0]] },
  ];

  // =========================================================================
  // 2. AUTOMATED ENDGAME SOLVABILITY & REACHABILITY VERIFIER (Sec 10.1)
  // =========================================================================
  function solveDeterministicEndgameBFS(matrix, goalTile, maxDepth = 12) {
    const Core = CoreRef();
    if (!Core) return { solved: false, solution: null, explored: 0 };
    const keyOf = (m) => m.map((r) => r.join(",")).join(";");
    const startKey = keyOf(matrix);
    const visited = new Set([startKey]);
    const queue = [{ grid: matrix, path: [] }];
    let head = 0;
    let explored = 0;

    while (head < queue.length && explored < 18000) {
      const cur = queue[head++];
      explored++;
      if (cur.path.length >= maxDepth) continue;
      for (let d = 0; d < 4; d++) {
        const res = Core.moveMatrixPure(cur.grid, d, "normal");
        if (!res.moved) continue;
        const nextPath = cur.path.concat(d);
        let mx = 0;
        for (let r = 0; r < res.grid.length; r++) {
          for (let c = 0; c < res.grid[r].length; c++) {
            if (res.grid[r][c] > mx) mx = res.grid[r][c];
          }
        }
        if (mx >= goalTile) {
          return { solved: true, solution: nextPath, explored };
        }
        const k = keyOf(res.grid);
        if (!visited.has(k)) {
          visited.add(k);
          queue.push({ grid: res.grid, path: nextPath });
        }
      }
    }
    return { solved: false, solution: null, explored };
  }

  function verifyEndgame(eg, opts = {}) {
    const Core = CoreRef();
    const AI = AIRef();
    if (!Core) return { id: eg.id, ok: false, status: "unverified", error: "Core module unavailable" };
    const N = eg.matrix.length;
    if (N !== eg.size || eg.matrix.some((r) => r.length !== N)) {
      return { id: eg.id, ok: false, status: "invalid", error: "Dimension mismatch" };
    }
    const maxNow = Math.max(...eg.matrix.flat());
    if (maxNow >= eg.goal) {
      return { id: eg.id, ok: false, status: "invalid", error: `Already >= goal (${maxNow} >= ${eg.goal})` };
    }
    const legalDirs = [0, 1, 2, 3].filter((d) => Core.moveMatrixPure(eg.matrix, d, "normal").moved);
    if (!legalDirs.length) {
      return { id: eg.id, ok: false, status: "deadlocked", error: "Zero legal moves at start" };
    }

    if (eg.kind === "deterministic" || eg.spawnMode === "none") {
      const bfs = solveDeterministicEndgameBFS(eg.matrix, eg.goal, eg.maxMoves || 12);
      return {
        id: eg.id,
        ok: bfs.solved,
        status: bfs.solved ? "verified_deterministic" : "unsolvable",
        legalDirs,
        referenceSolution: bfs.solution,
        optimalMoves: bfs.solution ? bfs.solution.length : null,
        exploredStates: bfs.explored,
      };
    }

    // Stochastic endgame Monte Carlo verification with Expectimax / SmartGeneral AI
    const trials = Math.max(4, Math.min(30, Number(opts.trials || 10)));
    const prob4 = Number(eg.spawn4Prob ?? 0.1);
    const hasObstacle = eg.matrix.flat().some((v) => v < 0);
    const solver = AI ? new AI.SolverEngine() : null;
    let wins = 0;
    const winMoves = [];

    for (let t = 0; t < trials; t++) {
      const rng = Core.createSeededRng(`verify::${eg.id}::${t}`);
      let g = eg.matrix.map((r) => r.slice());
      let moves = 0;
      const limit = Math.max(eg.maxMoves * 2, 60);
      while (moves < limit) {
        let dir = -1;
        if (AI && N === 4 && !hasObstacle) {
          dir = AI.evaluateDirectionsExpectimax(g, 2, solver).bestDir;
        } else if (AI) {
          dir = AI.findBestMoveSmartGeneral(g).bestDir;
        } else {
          const ld = [0, 1, 2, 3].filter((d) => Core.moveMatrixPure(g, d, "normal").moved);
          dir = ld.length ? ld[0] : -1;
        }
        if (dir < 0) break;
        const mv = Core.moveMatrixPure(g, dir, "normal");
        if (!mv.moved) break;
        g = mv.grid;
        moves++;
        if (Math.max(...g.flat()) >= eg.goal) {
          wins++;
          winMoves.push(moves);
          break;
        }
        const emp = [];
        for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (g[r][c] === 0) emp.push([r, c]);
        if (emp.length) {
          const [rr, cc] = emp[Math.floor(rng() * emp.length)];
          g[rr][cc] = rng() < prob4 ? 4 : 2;
        }
      }
    }

    winMoves.sort((a, b) => a - b);
    const solveRate = Math.round((wins / trials) * 100);
    const medianWinMoves = winMoves.length ? winMoves[Math.floor(winMoves.length / 2)] : null;
    const ci = AI && AI.computeWilsonCI ? AI.computeWilsonCI(wins, trials) : { rate: solveRate, low: 0, high: 100 };
    return {
      id: eg.id,
      ok: wins > 0,
      status: wins > 0 ? "verified_stochastic" : "unverified",
      legalDirs,
      trials,
      wins,
      solveRate,
      ci,
      medianWinMoves,
      parMoves: eg.parMoves,
      maxMoves: eg.maxMoves,
    };
  }

  function verifyAllEndgames(opts = {}) {
    return TIERED_ENDGAMES.map((eg) => verifyEndgame(eg, opts));
  }

  // =========================================================================
  // 3. 12-LESSON INTERACTIVE STRATEGY CURRICULUM (Beginner -> Master, Sec 10.2)
  // =========================================================================
  const STRATEGY_CURRICULUM = [
    {
      id: "les_01", order: 1, level: "beginner",
      titleZh: "第 1 课：基础滑动与单步单次合并法则", titleEn: "Lesson 1: Sliding & Single-Merge-Per-Turn Rule",
      summaryZh: "理解每步滑动所有方块同向移动，且单个数字每步最多只合并一次（[2,2,2,2]→[4,4,0,0]）。",
      summaryEn: "All tiles slide together; each tile merges at most once per turn ([2,2,2,2] -> [4,4,0,0]).",
      expectedFirstDirs: [2, 3], goalTile: 16,
      exampleMatrix: [[2,2,2,2],[4,0,0,4],[0,0,0,0],[0,0,0,0]],
    },
    {
      id: "les_02", order: 2, level: "beginner",
      titleZh: "第 2 课：角落固定（Corner Anchoring）", titleEn: "Lesson 2: Corner Anchoring",
      summaryZh: "把最大数字固定在左上角，其余方向围绕左上角收拢，减少中心散乱。",
      summaryEn: "Pin your highest tile in top-left and feed smaller tiles toward it.",
      expectedFirstDirs: [0, 2], goalTile: 128,
      exampleMatrix: [[64,32,16,8],[0,0,8,8],[0,0,0,0],[0,0,0,0]],
    },
    {
      id: "les_03", order: 3, level: "beginner",
      titleZh: "第 3 课：蛇形排列（Snake Architecture）", titleEn: "Lesson 3: Snake Chain Ordering",
      summaryZh: "第一行左→右递减，第二行右→左递减，让第二行末端正好对接第一行最右端。",
      summaryEn: "Descend Row 1 left-to-right and Row 2 right-to-left so merges feed cleanly up Row 1.",
      expectedFirstDirs: [0, 3], goalTile: 512,
      exampleMatrix: [[256,128,64,32],[4,8,16,32],[0,0,0,0],[0,0,0,0]],
    },
    {
      id: "les_04", order: 4, level: "beginner",
      titleZh: "第 4 课：空格生命线管理", titleEn: "Lesson 4: Empty-Cell Lifeline Management",
      summaryZh: "始终优先保持 ≥ 4 个空格；每次无合并的纯滑动都会净减少 1 个空格。",
      summaryEn: "Maintain >= 4 empty cells; every non-merging move nets -1 empty cell after spawning.",
      expectedFirstDirs: [0, 2, 3], goalTile: 128,
      exampleMatrix: [[64,32,16,8],[16,8,4,4],[8,4,2,2],[2,0,0,0]],
    },
    {
      id: "les_05", order: 5, level: "intermediate",
      titleZh: "第 5 课：合并顺序与缓冲预留", titleEn: "Lesson 5: Merge Sequencing & Staging",
      summaryZh: "合并前先看清顺序：不要过早破坏顶行 4 格满编状态，先在第二行凑齐目标值再上提。",
      summaryEn: "Keep Row 1 filled with 4 distinct tiles while staging matching values on Row 2.",
      expectedFirstDirs: [2, 3], goalTile: 512,
      exampleMatrix: [[256,128,64,32],[8,8,16,16],[4,2,0,0],[0,0,0,0]],
    },
    {
      id: "les_06", order: 6, level: "intermediate",
      titleZh: "第 6 课：单调性梯度与平滑度", titleEn: "Lesson 6: Monotonicity & Smoothness",
      summaryZh: "避免出现「大-小-大」夹心山谷（如 128-4-64），相邻数字阶差越小越容易连续合并。",
      summaryEn: "Avoid large-small-large valleys (e.g. 128-4-64); smooth gradients unlock rapid merges.",
      expectedFirstDirs: [2, 0], goalTile: 256,
      exampleMatrix: [[128,16,64,32],[32,16,32,8],[8,4,4,2],[0,0,0,0]],
    },
    {
      id: "les_07", order: 7, level: "intermediate",
      titleZh: "第 7 课：高阶方块空间规划（1024→2048）", titleEn: "Lesson 7: High-Tile Space Management",
      summaryZh: "当 1024 与 512 同时在场，有效活动格仅剩 10~12 格，小块必须集中在底两行加工。",
      summaryEn: "With 1024 & 512 on board, confine low-tile assembly strictly to rows 3 and 4.",
      expectedFirstDirs: [2, 3], goalTile: 2048,
      exampleMatrix: [[1024,512,256,128],[16,32,64,64],[4,8,16,4],[0,2,0,0]],
    },
    {
      id: "les_08", order: 8, level: "advanced",
      titleZh: "第 8 课：失角抢救（Corner Recovery）", titleEn: "Lesson 8: Lost-Corner Recovery",
      summaryZh: "被迫下移导致角落漏入 2 时切忌硬顶：先通过局部合并升级或侧移清出角位，再顺势归位。",
      summaryEn: "When a 2 slips into the corner, upgrade or clear the lane before pulling the anchor back.",
      expectedFirstDirs: [0, 2, 3], goalTile: 1024,
      exampleMatrix: [[2,512,256,128],[2,64,128,64],[4,16,32,32],[0,4,8,0]],
    },
    {
      id: "les_09", order: 9, level: "advanced",
      titleZh: "第 9 课：死局与棋盘奇偶锁预防", titleEn: "Lesson 9: Deadlock & Parity Prevention",
      summaryZh: "提前 2 步察觉交错排列风险，在空格降到 2 格前主动制造同值相邻对。",
      summaryEn: "Spot alternating parity locks 2 moves ahead and pair tiles before empties drop below 2.",
      expectedFirstDirs: [0, 3], goalTile: 512,
      exampleMatrix: [[256,128,64,32],[16,32,16,32],[8,16,8,4],[2,4,2,0]],
    },
    {
      id: "les_10", order: 10, level: "advanced",
      titleZh: "第 10 课：随机出块（90% 2 / 10% 4）风险管理", titleEn: "Lesson 10: Stochastic 4-Spawn Risk Control",
      summaryZh: "当高阶链仅剩 1 空格时，10% 出 4 概率可能直接破坏配对！保留至少 2 个缓冲位应对 4。",
      summaryEn: "A 10% 4-spawn can break a tight 1-empty setup; keep 2 buffer cells whenever possible.",
      expectedFirstDirs: [2, 3], goalTile: 1024,
      exampleMatrix: [[512,256,128,64],[16,32,32,16],[4,8,16,4],[0,2,0,0]],
    },
    {
      id: "les_11", order: 11, level: "master",
      titleZh: "第 11 课：复杂残局多步求解（3×3 / 障碍 / 逆转）", titleEn: "Lesson 11: Complex Endgame Solving",
      summaryZh: "在受限拓扑下评估每一合法方向的净空格变化与后继可合并度。",
      summaryEn: "Evaluate net empty delta and 2-ply mergeability under constrained topologies.",
      expectedFirstDirs: [0, 1, 2, 3], goalTile: 512,
      exampleMatrix: [[256,128,64,32],[16,-1,-1,32],[8,16,32,16],[2,4,8,0]],
    },
    {
      id: "les_12", order: 12, level: "master",
      titleZh: "第 12 课：4096 / 8192 宗师高分策略与战术换角", titleEn: "Lesson 12: 4096/8192 Mastery & Tactical Corner Shift",
      summaryZh: "顶级高手不死守教条——当 2048 与 1024 必须借道翻转时，有计划地切换相邻角反而更安全。",
      summaryEn: "Masters don't follow rigid dogma: planned adjacent-corner shifts can save 4096/8192 runs.",
      expectedFirstDirs: [0, 2, 3], goalTile: 4096,
      exampleMatrix: [[2048,1024,512,256],[32,64,128,128],[16,16,8,4],[2,0,0,2]],
    },
  ];

  // =========================================================================
  // 4. 12 SPECIALIZED SKILL DRILLS WITH PASS / FAIL / SCORING (Sec 10.3)
  // =========================================================================
  const SKILL_DRILLS = [
    {
      id: "drill_corner", focus: "corner",
      titleZh: "🎯 角落固定专项训练", titleEn: "🎯 Corner Anchor Discipline",
      descZh: "合成 256 且全程锁角率 ≥ 85%（最多允许 2 次临时离角）。",
      descEn: "Reach 256 with >= 85% corner-anchor retention (max 2 temporary drifts).",
      matrix: [[128,64,32,16],[8,16,8,4],[4,2,4,2],[0,0,0,0]],
      goalTile: 256, maxMoves: 30, minCornerPct: 85,
    },
    {
      id: "drill_mono", focus: "monotonicity",
      titleZh: "📐 单调性梯度专项训练", titleEn: "📐 Monotonicity Gradient Drill",
      descZh: "消除「大-小-大」夹心谷底，合成 512 时保持平均单调性 ≥ 72%。",
      descEn: "Eliminate valleys and reach 512 while maintaining >= 72% average monotonicity.",
      matrix: [[256,64,128,16],[32,16,32,8],[8,4,8,2],[0,2,0,0]],
      goalTile: 512, maxMoves: 35, minMonoAvg: 72,
    },
    {
      id: "drill_empty", focus: "empty",
      titleZh: "🫧 空格生命线管理训练", titleEn: "🫧 Empty-Cell Lifeline Drill",
      descZh: "从仅有 3 个空格的危机盘面出发，在 15 步内将空格恢复至 ≥ 6 格或合成 512。",
      descEn: "Recover from 3 empty cells back to >= 6 empty cells or forge 512 within 15 moves.",
      matrix: [[256,128,64,32],[16,32,16,16],[8,8,4,4],[2,0,0,0]],
      goalTile: 512, targetEmpties: 6, maxMoves: 15,
    },
    {
      id: "drill_snake", focus: "snake",
      titleZh: "🐍 蛇形排列整理训练", titleEn: "🐍 Snake-Chain Ordering Drill",
      descZh: "把凌乱中盘整理为 S 型递减链，在 28 步内顺利合成 1024。",
      descEn: "Reorganize a messy midgame into an S-chain and reach 1024 within 28 moves.",
      matrix: [[512,128,256,32],[16,64,32,64],[8,16,8,4],[2,0,0,0]],
      goalTile: 1024, maxMoves: 28,
    },
    {
      id: "drill_multi_step", focus: "planning",
      titleZh: "🧭 多步规划（零随机 3 步连消）", titleEn: "🧭 Multi-Step Planning (Zero-Spawn)",
      descZh: "无随机出块！提前规划 5 步走法，在 ≤ 8 步内合出 256。",
      descEn: "Zero random spawns! Plan ahead and forge 256 within <= 8 moves.",
      matrix: [[128,0,0,64],[0,0,32,0],[0,16,0,0],[8,0,0,8]],
      goalTile: 256, maxMoves: 8, spawnMode: "none",
    },
    {
      id: "drill_efficiency", focus: "efficiency",
      titleZh: "⚙️ 合并效率训练（步均分 ≥ 35）", titleEn: "⚙️ Merge Efficiency (>= 35 pts/move)",
      descZh: "20 步内达到 512 且步均得分 ≥ 35 分，杜绝无意义空滑。",
      descEn: "Reach 512 within 20 moves with >= 35 score/move efficiency.",
      matrix: [[256,128,64,32],[16,16,32,8],[8,4,4,2],[2,0,0,0]],
      goalTile: 512, maxMoves: 20, minScorePerMove: 35,
    },
    {
      id: "drill_crisis", focus: "recovery",
      titleZh: "🚑 高风险单格残血恢复", titleEn: "🚑 1-Empty Crisis Recovery",
      descZh: "开局仅剩 1 个空格！准确找到逃生路径并在 22 步内合出 1024。",
      descEn: "Start with 1 empty cell! Escape deadlock and reach 1024 within 22 moves.",
      matrix: [[512,256,128,64],[32,64,32,64],[16,32,16,8],[4,8,4,0]],
      goalTile: 1024, maxMoves: 22,
    },
    {
      id: "drill_move_limit", focus: "move_limit",
      titleZh: "⏳ 极速限步冲刺（≤ 12 步）", titleEn: "⏳ Finite-Move Sprint (<= 12 Moves)",
      descZh: "严格限制 12 步内完成 1024 收官，超步即判失败。",
      descEn: "Complete the 1024 finish strictly within 12 moves; exceeding fails.",
      matrix: [[512,256,128,64],[8,16,32,32],[4,4,8,4],[0,0,2,0]],
      goalTile: 1024, maxMoves: 12,
    },
    {
      id: "drill_timed", focus: "timed",
      titleZh: "⚡ 限时快棋决策（45 秒）", titleEn: "⚡ Timed Decision Drill (45s)",
      descZh: "在 45 秒高压倒计时内合成 512，同时保持低失误率。",
      descEn: "Reach 512 under a 45-second clock while keeping blunders low.",
      matrix: [[256,128,64,16],[8,16,32,16],[4,8,4,2],[0,0,0,0]],
      goalTile: 512, timeLimitSec: 45, maxMoves: 40,
    },
    {
      id: "drill_blind", focus: "memory",
      titleZh: "🕶️ 盲棋记忆训练", titleEn: "🕶️ Blind Memory Drill",
      descZh: "记住 3 秒展示的盘面后隐藏数字，凭空间记忆在 12 步内完成 128 合成！",
      descEn: "Memorize the board during a 3s preview, then reach 128 blindfolded within 12 moves!",
      matrix: [[64,32,16,8],[0,0,8,8],[0,0,0,0],[0,0,0,0]],
      goalTile: 128, maxMoves: 12, blindAfterMs: 3000,
    },
    {
      id: "drill_fib", focus: "special_rules",
      titleZh: "🌀 特殊规则：斐波那契相邻合并", titleEn: "🌀 Special Rules: Fibonacci Adjacency",
      descZh: "按 1+1=2、1+2=3、2+3=5、3+5=8 相邻规律在 20 步内合成 89。",
      descEn: "Merge adjacent Fibonacci numbers (1+2=3, 2+3=5...) to reach 89 within 20 moves.",
      matrix: [[55,21,13,8],[5,3,2,1],[1,0,0,0],[0,0,0,0]],
      goalTile: 89, maxMoves: 20, mode: "fibonacci",
    },
    {
      id: "drill_3x3", focus: "board_size",
      titleZh: "📦 3×3 窄空间极限训练", titleEn: "📦 3x3 Tight-Board Mastery",
      descZh: "9 格极窄棋盘，在 18 步内精密控格合成 256。",
      descEn: "Only 9 cells — manage space tightly to reach 256 within 18 moves.",
      matrix: [[128,64,32],[8,16,16],[2,4,0]],
      goalTile: 256, maxMoves: 18, size: 3,
    },
  ];

  // Unified Drill Settlement Evaluator (Pass / Fail / 0-100 Score / Grade S/A/B/C)
  function evaluateDrillResult(drill, stats) {
    if (!drill || !stats) return { settled: false, passed: false, failed: false, score: 0, grade: "C", reasonEn: "", reasonZh: "" };
    const moves = Number(stats.moves || 0);
    const maxTile = Number(stats.maxTile || 2);
    const empties = Number(stats.empties || 0);
    const scoreVal = Number(stats.score || 0);
    const cornerPct = Number(stats.cornerPct ?? 100);
    const monoAvg = Number(stats.monoAvg ?? 80);
    const blunders = Number(stats.blunders || 0);
    const elapsedSec = Number(stats.elapsedSec || 0);
    const gameOver = Boolean(stats.gameOver);

    const hitGoal = (drill.goalTile && maxTile >= drill.goalTile) || (drill.targetEmpties && empties >= drill.targetEmpties);
    const exceededMoves = drill.maxMoves && moves >= drill.maxMoves && !hitGoal;
    const exceededTime = drill.timeLimitSec && elapsedSec > drill.timeLimitSec && !hitGoal;

    if (!hitGoal && !gameOver && !exceededMoves && !exceededTime) {
      return { settled: false, passed: false, failed: false, score: 0, grade: "", reasonEn: "", reasonZh: "" };
    }

    const fails = [];
    if (!hitGoal) {
      if (exceededTime) fails.push({ zh: `超时（超过 ${drill.timeLimitSec} 秒）`, en: `Time limit exceeded (${drill.timeLimitSec}s)` });
      else if (exceededMoves) fails.push({ zh: `超出步数上限（${drill.maxMoves} 步）`, en: `Exceeded ${drill.maxMoves}-move cap` });
      else fails.push({ zh: "未达目标前进入死局", en: "Deadlocked before reaching target" });
    }
    if (hitGoal && drill.minCornerPct && cornerPct < drill.minCornerPct) {
      fails.push({ zh: `锁角率 ${cornerPct}% 低于要求 ${drill.minCornerPct}%`, en: `Corner retention ${cornerPct}% < required ${drill.minCornerPct}%` });
    }
    if (hitGoal && drill.minMonoAvg && monoAvg < drill.minMonoAvg) {
      fails.push({ zh: `平均单调性 ${monoAvg}% 低于要求 ${drill.minMonoAvg}%`, en: `Avg monotonicity ${monoAvg}% < required ${drill.minMonoAvg}%` });
    }
    if (hitGoal && drill.minScorePerMove && moves > 0 && (scoreVal / moves) < drill.minScorePerMove) {
      fails.push({ zh: `步均分 ${(scoreVal / moves).toFixed(1)} 低于要求 ${drill.minScorePerMove}`, en: `Score/move ${(scoreVal / moves).toFixed(1)} < required ${drill.minScorePerMove}` });
    }

    const passed = fails.length === 0;
    const moveEfficiency = drill.maxMoves ? Math.max(0, 1 - moves / (drill.maxMoves * 1.25)) : 0.5;
    const rawScore = passed
      ? Math.max(60, Math.min(100, Math.round(72 + moveEfficiency * 28 - blunders * 6)))
      : Math.max(10, Math.min(55, Math.round(30 + (maxTile / Math.max(1, drill.goalTile || 256)) * 25 - blunders * 5)));
    const grade = rawScore >= 92 ? "S" : rawScore >= 82 ? "A" : rawScore >= 70 ? "B" : "C";
    return {
      settled: true,
      passed,
      failed: !passed,
      score: rawScore,
      grade,
      reasonZh: passed ? `通过训练！评分 ${rawScore}（${grade} 级 · ${moves} 步 · ${blunders} 次失误）` : `未通过：${fails.map((f) => f.zh).join("；")}`,
      reasonEn: passed ? `Drill Passed! Score ${rawScore} (Grade ${grade} · ${moves} moves · ${blunders} blunders)` : `Failed: ${fails.map((f) => f.en).join("; ")}`,
    };
  }

  // =========================================================================
  // 5. ADAPTIVE ERROR-DRIVEN TRAINING RECOMMENDER (Sec 10.4)
  // =========================================================================
  function recommendAdaptiveTraining(runHistory = [], moveGrades = []) {
    const recs = [];
    const runs = Array.isArray(runHistory) ? runHistory : [];
    const grades = Array.isArray(moveGrades) ? moveGrades : [];

    const cornerRuns = runs.filter((r) => r.cornerPct > 0);
    const avgCorner = cornerRuns.length ? cornerRuns.reduce((a, r) => a + r.cornerPct, 0) / cornerRuns.length : 100;
    const monoRuns = runs.filter((r) => r.monoAvg > 0);
    const avgMono = monoRuns.length ? monoRuns.reduce((a, r) => a + r.monoAvg, 0) / monoRuns.length : 100;
    const cornerFails = runs.filter((r) => r.failureCause === "corner_unanchored").length;
    const trapFails = runs.filter((r) => r.failureCause === "trapped_small_tiles").length;
    const blunderRate = grades.length ? grades.filter((g) => g.grade === "blunder").length / grades.length : 0;
    const bestTile = runs.reduce((m, r) => Math.max(m, Number(r.maxTile || 2)), 2);

    if (avgCorner < 75 || cornerFails >= 2) {
      recs.push({
        priority: 1,
        weaknessCode: "corner_drift",
        zh: `检测到锁角偏弱（平均锁角 ${Math.round(avgCorner)}%），建议优先强化角落锚定与失角抢救。`,
        en: `Corner drift detected (avg ${Math.round(avgCorner)}%). Prioritize corner anchoring & recovery.`,
        lessonId: "les_08",
        drillId: "drill_corner",
        endgameId: "eg_i2",
      });
    }
    if (avgMono < 68 || trapFails >= 2) {
      recs.push({
        priority: 2,
        weaknessCode: "monotonicity_traps",
        zh: `棋盘单调性偏低或常出现小块夹死（均值 ${Math.round(avgMono)}%），建议进行单调梯度与蛇形训练。`,
        en: `Low monotonicity or trapped small tiles (avg ${Math.round(avgMono)}%). Practice gradient & snake drills.`,
        lessonId: "les_06",
        drillId: "drill_mono",
        endgameId: "eg_b3",
      });
    }
    if (blunderRate >= 0.15) {
      recs.push({
        priority: 3,
        weaknessCode: "tactical_blunders",
        zh: `近期对局关键失误率 ${Math.round(blunderRate * 100)}%，建议用零随机多步规划训练提升前瞻力。`,
        en: `Recent blunder rate is ${Math.round(blunderRate * 100)}%. Sharpen lookahead with zero-spawn planning.`,
        lessonId: "les_05",
        drillId: "drill_multi_step",
        endgameId: "eg_p1",
      });
    }
    if (bestTile < 1024) {
      recs.push({
        priority: 4,
        weaknessCode: "beginner_foundation",
        zh: "当前最高块尚未稳定突破 1024，推荐按入门路径完成第 1~4 课与初级残局。",
        en: "Build consistent 1024 foundations with Lessons 1-4 and Beginner Endgames.",
        lessonId: "les_03",
        drillId: "drill_snake",
        endgameId: "eg_b4",
      });
    } else if (bestTile >= 2048) {
      recs.push({
        priority: 5,
        weaknessCode: "master_endgame",
        zh: "你已掌握 2048 核心体系！推荐攻克残血危机恢复、4096 宗师收官与高 4 率控盘。",
        en: "You've mastered 2048! Challenge 1-empty crisis recovery, 4096 endgames & high 4-spawn control.",
        lessonId: "les_12",
        drillId: "drill_crisis",
        endgameId: "eg_g1",
      });
    }
    if (!recs.length) {
      recs.push({
        priority: 5,
        weaknessCode: "general_growth",
        zh: "完成更多对局后系统将自动识别你的薄弱结构；当前建议先体验空格管理与 2048 终局练习。",
        en: "Play a few runs so adaptive diagnostics can tailor your plan; start with Empty-Cell & 2048 endgames.",
        lessonId: "les_04",
        drillId: "drill_empty",
        endgameId: "eg_a1",
      });
    }
    return recs;
  }

  // =========================================================================
  // 6. FACT-CHECKED STRATEGY, RULE & AI WIKI (Sec 10.4 — corrected accuracy!)
  // =========================================================================
  const STRATEGY_WIKI = [
    {
      cat: "strategy",
      titleZh: "1. 角落锚定与双方向启发原则（非教条）",
      titleEn: "1. Corner Anchor & 2-Direction Heuristic (Not Dogma)",
      summaryZh: "选定角落锚定最大块能大幅降低棋盘熵值；但并非绝对禁令——高分局在顶行满编或规划换角时可安全使用第三方向。",
      summaryEn: "Pinning the max tile in a corner lowers board entropy dramatically, though masters do execute deliberate corner shifts when needed.",
      bodyZh: "新手常因四方向随机滑动导致大块落入中央。将最大块稳在左上角并优先使用「上、左」，当**顶行被 4 个互不相同的数字填满**时，向右滑不会拖出最大块。注意：在 4096→8192 等极端局面中，有计划地切换相邻角比死守单角导致死局更优。",
      bodyEn: "Random 4-way swipes scatter high tiles into the center. Pinning your max tile top-left and favoring Up/Left keeps Row 1 stable—and when Row 1 holds 4 distinct tiles, swiping Right cannot dislodge the corner. At 4096–8192+, planned adjacent-corner shifts sometimes outperform rigid anchoring.",
      exampleMatrix: [[512,256,128,64],[8,16,32,32],[4,2,0,0],[0,0,0,0]],
    },
    {
      cat: "strategy",
      titleZh: "2. 蛇形递减链与多步顺序收割（单步不级联）",
      titleEn: "2. Snake Chain & Multi-Move Sequential Collapse (No Single-Move Cascade)",
      summaryZh: "2048 规则规定每个方块每步最多合并一次！蛇形排列的威力在于用连续 4~5 步低风险依次折叠，而非一步瞬合。",
      summaryEn: "Standard 2048 allows at most ONE merge per tile per move! Snake ordering enables a safe 4–5 move sequential collapse, not a single-move cascade.",
      bodyZh: "重要规则澄清：2048 绝不会在单次按键内发生 128→256→512→1024 级联合并（例如 [128,128,256,512] 向左一步后变为 [256,256,512,0]，需要后续几步继续合并）。蛇形排列的价值在于每步都只产生 1 个可预测的新空格，使多步顺序折叠几乎不受随机出块打断。",
      bodyEn: "Important rule clarification: 2048 NEVER cascades multiple merges on the same tile in a single move ([128,128,256,512] left becomes [256,256,512,0], requiring subsequent moves). Snake chains work because each sequential merge opens predictable space cleanly.",
      exampleMatrix: [[1024,512,256,128],[8,16,32,64],[4,4,2,0],[0,0,0,0]],
    },
    {
      cat: "strategy",
      titleZh: "3. 失角抢救与奇偶锁破局",
      titleEn: "3. Corner Recovery & Breaking Parity Locks",
      summaryZh: "被迫离开角落漏进 2 时，优先在局部将 2 升至 4→8→16 或腾空整行再推回，切忌盲目连按造成死锁。",
      summaryEn: "When a 2 slips into your corner, upgrade it locally (2->4->8->16) or clear the lane instead of panicking.",
      bodyZh: "棋盘出现相邻数字交错（奇偶错位）且空格 ≤ 2 时极易瞬间死局。判断标准是计算每一步后的**空格净变化**（合并数 - 1）：优先选择能净增加空格或创造相邻同值对的走法。",
      bodyEn: "Alternating parity with <= 2 empty cells quickly deadlocks. Always count net empty-cell change (merges minus 1 spawn) and favor moves that preserve adjacent merge pairs.",
      exampleMatrix: [[2,512,256,128],[2,64,128,64],[4,16,32,32],[0,4,8,0]],
    },
    {
      cat: "ai",
      titleZh: "4. Expectimax、置换表与算法能力边界",
      titleEn: "4. Expectimax, Transposition Tables & Solver Scope",
      summaryZh: "16 位行查表 Expectimax 仅适用于经典 4×4 无障碍规则；非 4×4、斐波那契、Threes、六边形等必须由专用或规则感知求解器评估。",
      summaryEn: "16-bit row-LUT Expectimax applies strictly to obstacle-free 4x4 classic rules; other topologies/rules require dedicated rule-aware solvers.",
      bodyZh: "在经典 4×4 中，每行可压缩为 16 位整数并预计算 65,536 种行转移，结合置换表（Transposition Table）与概率剪枝评估 Max/Chance 期望值。注意：启发式搜索输出的是**带搜索深度的估值估计**，而非穷尽博弈树后的数学必胜证明；实际胜率应通过独立随机种子批量评测与 95% 置信区间衡量。",
      bodyEn: "On classic 4x4, each row packs into 16 bits for O(1) 65,536-entry LUT transitions + TT caching + probability pruning. Search values are heuristic estimates—true performance must be verified via multi-seed benchmarks with 95% confidence intervals.",
      exampleMatrix: [[2048,1024,512,128],[16,32,64,128],[4,8,16,32],[2,0,0,0]],
    },
    {
      cat: "ai",
      titleZh: "5. N-Tuple 强化学习（TD(0) / TD(λ) / Temporal Coherence）",
      titleEn: "5. N-Tuple RL: TD(0), TD(λ) & Temporal Coherence Learning",
      summaryZh: "通过二面体 8 重对称共享的 N-Tuple 查找表与自对弈后状态（Afterstate）更新自动学习局面价值；权重规模与训练局数决定真实棋力上限。",
      summaryEn: "Learns afterstate values purely from self-play via D4-symmetric N-Tuple LUTs; strength scales directly with tuple size, TC learning & training episodes.",
      bodyZh: "2048 Arena 支持 Light (4×4-tuple)、Standard (6×4-tuple, 可选 2-Stage) 与 Pro (5-tuple) 网络，内置 TD(0)、精确后向 TD(λ) 与 Temporal Coherence 自适应学习率，并可通过 IndexedDB 无损保存完整 Float32 权重。请始终以「独立验证种子（未参与训练）」上的均分与达成率作为客观棋力基准。",
      bodyEn: "2048 Arena supports Light (4x4-tuple), Standard (6x4-tuple, optional 2-stage) & Pro (5-tuple) architectures with TD(0), exact backward TD(λ) & Temporal Coherence learning, plus lossless IndexedDB Float32 storage. Always measure strength on held-out validation seeds.",
      exampleMatrix: [[512,256,128,64],[32,64,32,16],[8,16,8,4],[2,0,0,0]],
    },
    {
      cat: "modes",
      titleZh: "6. 理论极限与多拓扑玩法百科",
      titleEn: "6. Theoretical Limits & Multi-Topology Mode Guide",
      summaryZh: "经典 4×4 含 4 出块时理论最大块为 131,072（仅出 2 时为 65,536）；实际高阶对局还会涉及大数精度与非经典规则差异。",
      summaryEn: "Classic 4x4 theoretical max tile is 131,072 (with 4-spawns; 65,536 with 2-only). Platform modes span Threes, Hex, Toroidal, Portal & Pure Logic.",
      bodyZh: "• **经典 4×4 排位**：纯手打无撤销无提示，支持 Mulberry32 同种子复现与服务端确定性回放校验。\n• **新策略拓扑**：Threes（1+2=3 且单步 1 格位移）、六边形 6 方向、环形穿墙边界、传送门、零随机纯逻辑谜题、有限序列与多阶段目标。\n• **概念区分**：随机种子（PRNG）、固定数值序列（SEQ）、落点位置规则与完整初盘事件流属于不同层级的可复现机制。",
      bodyEn: "• Classic 4x4 Ranked: Pure manual play with deterministic Mulberry32 seeds & server replay verification.\n• New Strategic Topologies: Threes (1+2=3 & 1-step shift), 6-dir Hex, Toroidal wrap, Portals, Zero-Spawn Logic, Finite Sequence & Multi-Stage.\n• Reproducibility Clarity: PRNG seed, value sequence (SEQ), spawn-position rule, and full initial-state event log are explicitly distinct.",
      exampleMatrix: [[4096,2048,1024,512],[32,64,128,256],[16,8,4,2],[0,0,0,0]],
    },
  ];

  // Real-time move grader (clearly tagged as heuristic/search estimate, never claiming absolute truth!)
  function gradePlayerMove(prevGrid, chosenDir, aiMod, isEn = false) {
    const AI = aiMod || AIRef();
    if (!AI || !Array.isArray(prevGrid) || prevGrid.length !== 4) return null;
    const ev = AI.evaluateDirectionsExpectimax(prevGrid, 2);
    if (!ev || ev.bestDir < 0) return null;
    const dirs = isEn ? ["Up ↑", "Down ↓", "Left ←", "Right →"] : ["上 ↑", "下 ↓", "左 ←", "右 →"];
    const bestVal = ev.scores[ev.bestDir];
    const chosenVal = ev.scores[chosenDir];
    if (chosenVal === null || chosenVal === undefined || !Number.isFinite(chosenVal)) return null;
    const valid = ev.scores.filter((s) => s !== null && Number.isFinite(s));
    const span = Math.max(1, Math.max(...valid) - Math.min(...valid));
    const loss = Math.max(0, bestVal - chosenVal);
    const lossRatio = loss / span;

    let grade = "optimal";
    let badge = isEn ? "⭐ Optimal (Est.)" : "⭐ 推荐最优（搜索估计）";
    let color = "#10b981";
    if (chosenDir !== ev.bestDir) {
      if (lossRatio < 0.08) {
        grade = "good";
        badge = isEn ? "✓ Good" : "✓ 良好";
        color = "#3b82f6";
      } else if (lossRatio < 0.25) {
        grade = "inaccuracy";
        badge = isEn ? `⚠ Inaccuracy (Alt: ${dirs[ev.bestDir]})` : `⚠ 略有偏离（可参考 ${dirs[ev.bestDir]}）`;
        color = "#f59e0b";
      } else {
        grade = "blunder";
        badge = isEn ? `❌ Key Mistake! Alt: ${dirs[ev.bestDir]}` : `❌ 潜在失误！更优参考：${dirs[ev.bestDir]}`;
        color = "#ef4444";
      }
    }
    const exp = AI.explainMoveStrategy ? AI.explainMoveStrategy(prevGrid, ev.bestDir) : null;
    return {
      grade,
      badge,
      color,
      chosenDir,
      bestDir: ev.bestDir,
      loss: Math.round(loss),
      lossPct: Math.round(lossRatio * 100),
      epistemic: "search_estimate",
      reason: exp ? (isEn ? exp.summaryEn : exp.summaryZh) : "",
    };
  }

  const api = {
    TIERED_ENDGAMES,
    STRATEGY_CURRICULUM,
    SKILL_DRILLS,
    STRATEGY_WIKI,
    solveDeterministicEndgameBFS,
    verifyEndgame,
    verifyAllEndgames,
    evaluateDrillResult,
    recommendAdaptiveTraining,
    gradePlayerMove,
  };
  root.Game2048Training = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof self !== "undefined" ? self : globalThis));
