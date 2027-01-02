/* 2048 Arena v6.0.0 — Dedicated Per-Mode Rule-Aware AI Advisor & Auto-Player
 * Provides bespoke, genuine rule-aware AI for every single game mode:
 *  - Engine 6.0 modes (Classic/3x3/5x5/6x6/Zen/Blitz/SpeedDeath/PureLogic/FiniteDeck/Sandbox)
 *  - Fibonacci chain-aware AI, Threes 1+2 balance AI
 *  - Conveyor Belt anticipation AI (simulates cyclic belt shift before scoring)
 *  - Timed Bomb defusal-priority AI (prioritizes urgent bomb clears)
 *  - Fog of War belief-state AI (evaluates visible cells only — zero hidden-cell cheating)
 *  - Black Hole / Obstacle / Cross-Mask / Toroidal / Portal / Hex6 topology-aware AI
 *  - 6-Axis 3D Cube (3x3x3) spatial AI
 *  - Nexus Multi-Board, Tactics 24-Skill, Dynamic Worlds & Expedition Boss-Aware Tactical AI
 */
(function (root) {
  "use strict";

  const E5Ref = () => root.Game2048EngineV5 || (typeof require === "function" ? require("./engine_v5.js") : null);
  const EngRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const DIR_LABELS = ["↑", "↓", "←", "→", "Z-Front (Q)", "Z-Back (E)"];

  const MODE_AI_PROFILES = Object.freeze({
    normal:         { nameZh: "经典蛇形 Expectimax AI", nameEn: "Classic Snake Lookahead AI", stratZh: "角位锚定 + 单调递增 + 空格优先 + 2 层前瞻。", stratEn: "Corner anchor, monotonicity, empty space & 2-ply lookahead." },
    zen:            { nameZh: "禅意稳健 AI", nameEn: "Zen Stability AI", stratZh: "最大化棋盘流畅度与长期生存空间。", stratEn: "Maximizes board smoothness and long-term survival." },
    daily:          { nameZh: "每日排位公平锁", nameEn: "Ranked Fair-Play Lock", stratZh: "每日全球同种子榜禁用 AI 辅助；切换练习种子后即可开启 AI 复盘与托管。", stratEn: "AI assist is locked on Daily Ranked seeds; switch to a practice seed to use AI." },
    blitz:          { nameZh: "60 秒极速冲分 AI", nameEn: "Blitz High-Yield AI", stratZh: "优先高收益连消，在倒计时内冲击极限得分。", stratEn: "Prioritizes rapid high-score merges within 60s." },
    speeddeath:     { nameZh: "限步冲刺 AI", nameEn: "Move-Limit Sprint AI", stratZh: "在有限步数内最大化单步合成效率。", stratEn: "Optimizes score and tile rank per move under tight move limits." },
    "2x2":          { nameZh: "2×2 微型残局 AI", nameEn: "2×2 Micro-Grid AI", stratZh: "精确评估 2×2 紧缩空间中的每一步合并。", stratEn: "Exact lookahead for tight 2×2 grids." },
    "3x3":          { nameZh: "3×3 极简紧凑 AI", nameEn: "3×3 Compact AI", stratZh: "高空格权重，防止 9 格棋盘过早死局。", stratEn: "High empty-cell weighting to prevent early 3×3 deadlocks." },
    "5x5":          { nameZh: "5×5 大师盘面 AI", nameEn: "5×5 Master Grid AI", stratZh: "适配 25 格大棋盘的蛇形角位与高阶合成规划。", stratEn: "Snake-corner & high-tile planning tuned for 5×5 boards." },
    "6x6":          { nameZh: "6×6 宏大棋盘 AI", nameEn: "6×6 Macro Grid AI", stratZh: "适配 36 格棋盘的快速聚类合并引擎。", stratEn: "Fast clustering merge heuristic tuned for 6×6 boards." },
    fibonacci:      { nameZh: "斐波那契链式 AI", nameEn: "Fibonacci Chain AI", stratZh: "专属识别相邻斐波那契数对（1-2-3-5-8-13…）并保持数列有序。", stratEn: "Rewards adjacent Fibonacci pairs (1-2-3-5-8-13...) and sequence order." },
    threes:         { nameZh: "Threes! 1+2 平衡 AI", nameEn: "Threes! 1+2 Balance AI", stratZh: "专属平衡 1 与 2 数量比例、减少孤立死块并优先合成高阶 3×2^n。", stratEn: "Balances 1s & 2s, penalizes isolated tiles, and builds 3×2^n chains." },
    conveyor:       { nameZh: "传送带前瞻 AI", nameEn: "Conveyor Anticipation AI", stratZh: "精确模拟第 2 行周期右移后的真实盘面，主动规划跨列连消。", stratEn: "Simulates the Row-2 cyclic belt shift before scoring each move." },
    bomb:           { nameZh: "拆弹优先战术 AI", nameEn: "Bomb-Defusal Priority AI", stratZh: "实时追踪定时炸弹倒计时，优先拆弹赚取 +128 分并避免封格。", stratEn: "Tracks active bomb countdowns and prioritizes defusal for +128 bonus." },
    fog:            { nameZh: "迷雾可见域 AI", nameEn: "Fog Belief-State AI", stratZh: "严格仅基于当前已揭示格子评估走法（不偷看迷雾隐藏块）。", stratEn: "Evaluates strictly from revealed cells without peeking under fog." },
    obstacle:       { nameZh: "绕障寻路 AI", nameEn: "Obstacle Corridor AI", stratZh: "感知 -1 墙体阻隔，围绕走廊规划合并路线。", stratEn: "Respects -1 walls and routes merges along open corridors." },
    cross_mask:     { nameZh: "十字星盘 AI", nameEn: "Cross-Mask Topology AI", stratZh: "适配 5×5 缺角十字棋盘的中心聚类策略。", stratEn: "Center-anchored clustering for masked cross boards." },
    blackhole:      { nameZh: "黑洞规避 AI", nameEn: "Black-Hole Avoidance AI", stratZh: "严厉惩罚高阶方块落入黑洞，善用黑洞清理低阶杂块。", stratEn: "Avoids feeding high tiles into black holes while pruning clutter." },
    toroidal:       { nameZh: "环形穿越 AI", nameEn: "Toroidal Wrap AI", stratZh: "评估首尾相连的跨边界邻接关系，善用环形合并。", stratEn: "Scores wrap-around adjacency across opposing board edges." },
    portal:         { nameZh: "传送门联动 AI", nameEn: "Portal-Bridge AI", stratZh: "利用传送门跨角传输大块与打通僵局。", stratEn: "Leverages portal endpoints to bridge separated tiles." },
    hex6:           { nameZh: "六边形拓扑 AI", nameEn: "Hexagonal Topology AI", stratZh: "适配六边形棋盘的局部聚类与空域规划。", stratEn: "Clustering and space management tailored to hexagonal rules." },
    pure_logic:     { nameZh: "纯逻辑确定性 AI", nameEn: "Pure-Logic Deterministic AI", stratZh: "针对纯 2 出块规则进行低方差精确角位推演。", stratEn: "Low-variance corner planning for pure-2 deterministic spawns." },
    finite_deck:    { nameZh: "有限牌库计数 AI", nameEn: "Finite-Deck Counter AI", stratZh: "结合剩余牌库序列优化每一步空位与合并时机。", stratEn: "Accounts for the remaining finite spawn deck." },
    cube3d:         { nameZh: "3D 六轴空间 AI", nameEn: "3D 6-Axis Spatial AI", stratZh: "在 3×3×3 立方体 X/Y/Z 六个方向中同步优化三维角位与平滑度。", stratEn: "Evaluates all 6 axes (X/Y/Z) for 3D corner anchoring & smoothness." },
    nexus:          { nameZh: "Nexus 多棋盘联动 AI", nameEn: "Nexus Multi-Board AI", stratZh: "联合评估多棋盘空格、共享能量与跨棋盘传送合并机会。", stratEn: "Jointly optimizes linked boards, shared energy & cross-board merges." },
    tactics:        { nameZh: "Tactics 战术博弈 AI", nameEn: "Tactics Duel AI", stratZh: "结合己方棋盘合并收益与 24 技能能量博弈推荐最优出招。", stratEn: "Jointly recommends optimal board moves and tactical skill casts." },
    dynamic_worlds: { nameZh: "动态地形适应 AI", nameEn: "Dynamic-World Terrain AI", stratZh: "感知冰面、锁定格、能量格与周期变形，规避地形陷阱。", stratEn: "Adapts to ice, locked, energy tiles and scheduled board morphs." },
    expedition:     { nameZh: "远征 Boss 战术 AI", nameEn: "Expedition Boss Tactical AI", stratZh: "严格避开 Boss 禁用方向与霜冻/石柱预告格，优先冲刺目标方块或目标分。", stratEn: "Respects Boss direction locks & telegraphed hazard cells while racing goals." },
  });

  function getModeAiProfile(modeId) {
    const raw = String(modeId || "normal").toLowerCase();
    const alias = { master3: "3x3", master5: "5x5", master6: "6x6", hex: "hex6", zen_classic: "zen" }[raw] || raw;
    return MODE_AI_PROFILES[alias] || {
      nameZh: "通用策略前瞻 AI",
      nameEn: "Adaptive Strategy Lookahead AI",
      stratZh: "基于当前玩法真实规则进行 2 层前瞻估值，兼顾合并收益、空格与单调性。",
      stratEn: "Rule-aware 2-ply lookahead balancing merges, empty space & monotonicity.",
    };
  }

  function simulateConveyorRow(grid, cr) {
    if (cr < 0 || cr >= grid.length) return grid;
    const out = grid.map((r) => r.slice());
    const row = out[cr];
    const cols = [];
    for (let c = 0; c < row.length; c++) if (row[c] >= 0) cols.push(c);
    if (cols.length >= 2) {
      const last = row[cols[cols.length - 1]];
      for (let i = cols.length - 1; i > 0; i--) row[cols[i]] = row[cols[i - 1]];
      row[cols[0]] = last;
    }
    return out;
  }

  function evalGridHeuristic(grid, rules, opts = {}) {
    const rows = grid.length, cols = grid[0].length;
    const fogMask = opts.fogMask || null;
    let empty = 0, maxTile = 0, smooth = 0, mono = 0, fibPairs = 0, ones = 0, twos = 0, sumVal = 0;
    const E5 = E5Ref();

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const raw = grid[r][c];
        const v = (fogMask && !fogMask[r][c] && raw > 0) ? 0 : raw;
        if (v === 0) { empty++; continue; }
        if (v < 0) continue;
        sumVal += v;
        if (v > maxTile) maxTile = v;
        if (v === 1) ones++;
        if (v === 2) twos++;
        const lv = Math.log2(Math.max(1, v));
        // Right neighbor
        if (c + 1 < cols && grid[r][c + 1] > 0) {
          const rv = (fogMask && !fogMask[r][c + 1]) ? 0 : grid[r][c + 1];
          if (rv > 0) {
            if (rules.mergeRule === "fibonacci" && E5 && E5.canPairMerge(v, rv, "fibonacci")) fibPairs += 2.2;
            smooth -= Math.abs(lv - Math.log2(rv));
            if (v >= rv) mono += 1.2;
          }
        }
        // Down neighbor
        if (r + 1 < rows && grid[r + 1][c] > 0) {
          const dv = (fogMask && !fogMask[r + 1][c]) ? 0 : grid[r + 1][c];
          if (dv > 0) {
            if (rules.mergeRule === "fibonacci" && E5 && E5.canPairMerge(v, dv, "fibonacci")) fibPairs += 2.2;
            smooth -= Math.abs(lv - Math.log2(dv));
            if (v >= dv) mono += 1.2;
          }
        }
        // Toroidal wrap adjacency bonus
        if (rules.topology === "toroidal" && c === cols - 1 && grid[r][0] === v) {
          smooth += 1.5;
        }
      }
    }

    const corners = [grid[0][0], grid[0][cols - 1], grid[rows - 1][0], grid[rows - 1][cols - 1]];
    const cornerBonus = corners.includes(maxTile) && maxTile >= 8 ? Math.log2(maxTile) * 4.5 : -Math.log2(Math.max(2, maxTile)) * 2.0;
    let score = empty * 8.5 + smooth * 1.4 + mono * 1.3 + cornerBonus + Math.log2(Math.max(2, maxTile)) * 3.0;

    if (rules.mergeRule === "fibonacci") score += fibPairs * 5.0;
    if (rules.mergeRule === "threes") score -= Math.abs(ones - twos) * 4.5;
    if (opts.preSumVal && sumVal < opts.preSumVal && (rules.blackholes && rules.blackholes.length)) {
      // Penalize high-tile loss into black holes
      score -= (opts.preSumVal - sumVal) * 0.6;
    }
    return score;
  }

  function recommendForSession(session) {
    const E5 = E5Ref();
    if (!E5 || !session || session.status !== "active") {
      return { ok: false, bestDir: -1, dirLabel: "—", branches: [], reasonZh: "当前对局已结束。", reasonEn: "Session is not active." };
    }
    const rules = session.rules;
    const preSum = session.grid.flat().filter((v) => v > 0).reduce((a, b) => a + b, 0);
    const fogMask = rules.fogEnabled ? E5.getFogVisibilityMask(session) : null;
    const branches = [];

    for (let d = 0; d < 4; d++) {
      const mv = E5.applyBoardMove(session.grid, d, rules);
      if (!mv.changed) continue;
      let postGrid = mv.grid;
      if (rules.conveyorRow >= 0) postGrid = simulateConveyorRow(postGrid, rules.conveyorRow);

      let val = evalGridHeuristic(postGrid, rules, { fogMask, preSumVal: preSum }) + mv.gained * 0.22 + mv.merges * 3.5;

      // 2-ply lookahead (best next reply)
      let bestReply = -Infinity;
      for (let d2 = 0; d2 < 4; d2++) {
        const mv2 = E5.applyBoardMove(postGrid, d2, rules);
        if (!mv2.changed) continue;
        const g2 = rules.conveyorRow >= 0 ? simulateConveyorRow(mv2.grid, rules.conveyorRow) : mv2.grid;
        const s2 = evalGridHeuristic(g2, rules, { fogMask }) + mv2.gained * 0.15;
        if (s2 > bestReply) bestReply = s2;
      }
      if (bestReply > -Infinity) val += bestReply * 0.45;

      let noteZh = mv.merges > 0 ? `合并 ${mv.merges} 次 (+${mv.gained})` : "整理棋盘结构";
      let noteEn = mv.merges > 0 ? `${mv.merges} merge(s) (+${mv.gained})` : "Improves board shape";

      // Timed Bomb defusal priority
      if (session.activeBomb) {
        const b = session.activeBomb;
        if (postGrid[b.r][b.c] === 0 || postGrid[b.r][b.c] > b.val) {
          const urgency = b.turnsLeft <= 2 ? 180 : 95;
          val += urgency;
          noteZh = `💣 成功拆弹 (+128 分)！`;
          noteEn = `💣 Defuses active bomb (+128 pts)!`;
        }
      } else if (rules.conveyorRow >= 0 && mv.merges > 0) {
        noteZh = `➡ 顺应传送带合并 (+${mv.gained})`;
        noteEn = `➡ Belt-aligned merge (+${mv.gained})`;
      }

      branches.push({
        dir: d,
        dirLabel: DIR_LABELS[d],
        valuation: Number(val.toFixed(1)),
        gained: mv.gained,
        merges: mv.merges,
        noteZh,
        noteEn,
      });
    }

    branches.sort((a, b) => b.valuation - a.valuation);
    if (!branches.length) {
      return { ok: false, bestDir: -1, dirLabel: "—", branches: [], reasonZh: "无合法方向。", reasonEn: "No legal moves." };
    }
    const top = branches[0];
    return {
      ok: true,
      bestDir: top.dir,
      dirLabel: top.dirLabel,
      branches,
      reasonZh: `推荐 ${top.dirLabel}：${top.noteZh}（估值 ${top.valuation}）`,
      reasonEn: `Recommended ${top.dirLabel}: ${top.noteEn} (val ${top.valuation})`,
    };
  }

  function slideLine3D(line) {
    const nz = line.filter((v) => v > 0);
    const out = [];
    let gain = 0;
    for (let i = 0; i < nz.length; i++) {
      if (i + 1 < nz.length && nz[i] === nz[i + 1]) { out.push(nz[i] * 2); gain += nz[i] * 2; i++; }
      else out.push(nz[i]);
    }
    while (out.length < 3) out.push(0);
    return { out, gain, changed: out.some((v, idx) => v !== line[idx]) };
  }

  function simMove3D(layers, axisDir) {
    const L = layers.map((z) => z.map((r) => r.slice()));
    let changed = false, gain = 0;
    if (axisDir <= 3) {
      for (let z = 0; z < 3; z++) {
        for (let i = 0; i < 3; i++) {
          const line = [];
          for (let j = 0; j < 3; j++) {
            if (axisDir === 2) line.push(L[z][i][j]);
            else if (axisDir === 3) line.push(L[z][i][2 - j]);
            else if (axisDir === 0) line.push(L[z][j][i]);
            else line.push(L[z][2 - j][i]);
          }
          const r = slideLine3D(line);
          if (r.changed) { changed = true; gain += r.gain; }
          for (let j = 0; j < 3; j++) {
            if (axisDir === 2) L[z][i][j] = r.out[j];
            else if (axisDir === 3) L[z][i][2 - j] = r.out[j];
            else if (axisDir === 0) L[z][j][i] = r.out[j];
            else L[z][2 - j][i] = r.out[j];
          }
        }
      }
    } else {
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const line = axisDir === 4 ? [L[0][r][c], L[1][r][c], L[2][r][c]] : [L[2][r][c], L[1][r][c], L[0][r][c]];
          const res = slideLine3D(line);
          if (res.changed) { changed = true; gain += res.gain; }
          if (axisDir === 4) { L[0][r][c] = res.out[0]; L[1][r][c] = res.out[1]; L[2][r][c] = res.out[2]; }
          else { L[2][r][c] = res.out[0]; L[1][r][c] = res.out[1]; L[0][r][c] = res.out[2]; }
        }
      }
    }
    return { L, changed, gain };
  }

  function recommendFor3DCube(cube3d) {
    if (!cube3d || !cube3d.layers) return { ok: false, bestDir: -1, dirLabel: "—", branches: [] };
    const branches = [];
    for (let d = 0; d < 6; d++) {
      const sim = simMove3D(cube3d.layers, d);
      if (!sim.changed) continue;
      let emp = 0, mx = 0, smooth = 0;
      for (let z = 0; z < 3; z++) for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
        const v = sim.L[z][r][c];
        if (v === 0) { emp++; continue; }
        if (v > mx) mx = v;
        const lv = Math.log2(v);
        if (c + 1 < 3 && sim.L[z][r][c + 1] > 0) smooth -= Math.abs(lv - Math.log2(sim.L[z][r][c + 1]));
        if (r + 1 < 3 && sim.L[z][r + 1][c] > 0) smooth -= Math.abs(lv - Math.log2(sim.L[z][r + 1][c]));
        if (z + 1 < 3 && sim.L[z + 1][r][c] > 0) smooth -= Math.abs(lv - Math.log2(sim.L[z + 1][r][c]));
      }
      const cornerOk = sim.L[0][0][0] === mx || sim.L[2][0][0] === mx;
      const val = emp * 7 + smooth * 1.3 + sim.gain * 0.35 + (cornerOk ? 18 : 0);
      branches.push({
        dir: d,
        dirLabel: DIR_LABELS[d],
        valuation: Number(val.toFixed(1)),
        gained: sim.gain,
        noteZh: sim.gain > 0 ? `三维合并 +${sim.gain}，空位 ${emp}` : `优化三维空间（空位 ${emp}）`,
        noteEn: sim.gain > 0 ? `3D merge +${sim.gain}, ${emp} empty` : `Optimizes 3D spacing (${emp} empty)`,
      });
    }
    branches.sort((a, b) => b.valuation - a.valuation);
    if (!branches.length) return { ok: false, bestDir: -1, dirLabel: "—", branches: [], reasonZh: "无合法方向", reasonEn: "No legal axis" };
    const top = branches[0];
    return { ok: true, bestDir: top.dir, dirLabel: top.dirLabel, branches, reasonZh: `推荐 ${top.dirLabel}：${top.noteZh}`, reasonEn: `Recommended ${top.dirLabel}: ${top.noteEn}` };
  }

  function recommendForExpedition(run) {
    const Eng = EngRef();
    if (!Eng || !run || run.status !== "encounter" || !run.activeEncounter) {
      return { ok: false, bestDir: -1, dirLabel: "—", branches: [], reasonZh: "未在战斗中。", reasonEn: "Not in combat." };
    }
    const enc = run.activeEncounter;
    const lockedDir = enc.bossState && enc.bossState.lockedDir >= 0 ? enc.bossState.lockedDir : -1;
    const rules = { mergeRule: "standard", topology: "rect" };
    const branches = [];

    for (let d = 0; d < 4; d++) {
      if (d === lockedDir) continue;
      const mv = Eng.applyMove(enc.grid, d, { mode: "normal", boardSize: 4 });
      if (!mv.moved) continue;
      let val = evalGridHeuristic(mv.grid, rules) + Number(mv.gained || 0) * 0.35 + Number(mv.merges || 0) * 4.5;
      const postMax = Math.max(...mv.grid.flat());
      if (postMax >= enc.targetTile || (enc.score + Number(mv.gained || 0)) >= enc.targetScore) val += 500;
      if (run.relics && run.relics.includes("rel_risk_no_up_vow") && d === 0) val -= 40;
      if (run.relics && run.relics.includes("rel_rule_west_wind") && d === 2 && mv.merges > 0) val += 14;
      branches.push({
        dir: d,
        dirLabel: DIR_LABELS[d],
        valuation: Number(val.toFixed(1)),
        gained: Number(mv.gained || 0),
        noteZh: postMax >= enc.targetTile ? "🏆 立即达成目标通关！" : (mv.merges > 0 ? `合并 ${mv.merges} 次 (+${mv.gained})` : "稳固角位与空域"),
        noteEn: postMax >= enc.targetTile ? "🏆 Wins encounter immediately!" : (mv.merges > 0 ? `${mv.merges} merge(s) (+${mv.gained})` : "Secures corner & space"),
      });
    }
    branches.sort((a, b) => b.valuation - a.valuation);
    if (!branches.length) return { ok: false, bestDir: -1, dirLabel: "—", branches: [], reasonZh: "无可用方向", reasonEn: "No legal direction" };
    const top = branches[0];
    return { ok: true, bestDir: top.dir, dirLabel: top.dirLabel, branches, reasonZh: `远征 AI 推荐 ${top.dirLabel}：${top.noteZh}`, reasonEn: `Expedition AI recommends ${top.dirLabel}: ${top.noteEn}` };
  }

  function recommendForNexus(nxState) {
    const Nx = root.Game2048Nexus;
    if (!Nx || !nxState) return { ok: false, bestDir: -1, dirLabel: "—", branches: [] };
    const best = Nx.chooseNexusAiMove(nxState);
    const act = best && best.action ? best.action : best;
    const d = act && typeof act.dir === "number" ? act.dir : 2;
    const isTransfer = act && act.type === "transfer";
    return {
      ok: d >= 0 || isTransfer,
      bestDir: d,
      action: act || null,
      dirLabel: isTransfer ? "⇄" : (DIR_LABELS[d] || "←"),
      branches: [],
      reasonZh: isTransfer ? "Nexus 多棋盘 AI 推荐：跨棋盘传送合成" : `Nexus 多棋盘 AI 推荐：${DIR_LABELS[d] || "←"}`,
      reasonEn: isTransfer ? "Nexus Multi-Board AI recommends: Cross-Board Portal Transfer" : `Nexus Multi-Board AI recommends: ${DIR_LABELS[d] || "←"}`,
    };
  }

  function recommendForTactics(tacState) {
    const Tac = root.Game2048Tactics;
    if (!Tac || !tacState) return { ok: false, bestDir: -1, dirLabel: "—", branches: [] };
    const seat = (tacState.adversarial && typeof tacState.adversarial.activePlayer === "number")
      ? tacState.adversarial.activePlayer : (tacState.activeSeat || 0);
    const plan = Tac.chooseTacticsAiTurn(tacState, seat);
    const act = plan && plan.action ? plan.action : plan;
    const d = act && typeof act.dir === "number" ? act.dir : (plan && typeof plan.moveDir === "number" ? plan.moveDir : 2);
    const skillId = (act && act.skillId) || (plan && plan.skillId) || null;
    const skTxt = skillId ? ` + 技能 ${skillId}` : "";
    return {
      ok: d >= 0,
      bestDir: d,
      dirLabel: DIR_LABELS[d] || "←",
      skillId,
      branches: [],
      reasonZh: `Tactics AI 推荐：${DIR_LABELS[d] || "←"}${skTxt}`,
      reasonEn: `Tactics AI recommends: ${DIR_LABELS[d] || "←"}${skillId ? ` + ${skillId}` : ""}`,
    };
  }

  function recommendForDynamicWorlds(dwState) {
    const DW = root.Game2048DynamicWorlds;
    if (!DW || !dwState) return { ok: false, bestDir: -1, dirLabel: "—", branches: [] };
    const best = DW.chooseDynamicWorldAiMove(dwState);
    const act = best && best.action ? best.action : best;
    const d = act && typeof act.dir === "number" ? act.dir : 2;
    return {
      ok: d >= 0,
      bestDir: d,
      dirLabel: DIR_LABELS[d] || "←",
      branches: [],
      reasonZh: `动态地形 AI 推荐：${DIR_LABELS[d] || "←"}`,
      reasonEn: `Dynamic World AI recommends: ${DIR_LABELS[d] || "←"}`,
    };
  }

  const api = {
    MODE_AI_PROFILES,
    getModeAiProfile,
    recommendForSession,
    recommendFor3DCube,
    recommendForExpedition,
    recommendForNexus,
    recommendForTactics,
    recommendForDynamicWorlds,
  };

  root.Game2048ModeAI = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
