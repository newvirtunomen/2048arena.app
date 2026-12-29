/* 2048 Arena v4.0.0 — Nexus: Multi-Board Linked Strategy Mode (Sec 2)
 * True multi-board resource & rule interdependence built on Engine 4.0:
 *  - 4 Multi-Board Structures: Dual Conduit, Tri-Board Relay, Core & Periphery, Mixed-Rule Alchemy
 *  - 6 Transfer Portal Types: one_way, two_way, value_gated, cooldown, energy_cost, merge_unlocked
 *  - Shared Resources: Energy, Action Points (AP), Tile Reserve Bank, Global Skills, Mission Progress
 *  - Strict Tile & Resource Conservation Ledger (zero illegal tile duplication / infinite ping-pong)
 *  - 6 Win Conditions: joint_target, core_target, cross_board_merges, timed_allocation, survival, multi_objective
 *  - Includes Nexus Tutorial, 4 Handcrafted Nexus Endgames, Generalized Multi-Board Nexus AI & ReplayV4
 */
(function (root) {
  "use strict";

  const CoreRef = () => root.Game2048Core || (typeof require === "function" ? require("./core.js") : null);
  const EngRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const V4Ref = () => root.Game2048EngineV4 || (typeof require === "function" ? require("./engine_v4.js") : null);

  const PORTAL_TYPES = Object.freeze([
    "one_way",
    "two_way",
    "value_gated",
    "cooldown",
    "energy_cost",
    "merge_unlocked",
  ]);

  const WIN_CONDITION_TYPES = Object.freeze([
    "joint_target",
    "core_target",
    "cross_board_merges",
    "timed_allocation",
    "survival",
    "multi_objective",
  ]);

  const NEXUS_SKILLS = Object.freeze([
    {
      id: "nx_overclock",
      nameEn: "Overclock Conduit",
      nameZh: "导管超频",
      energyCost: 4,
      cooldown: 4,
      descEn: "Reset all portal cooldowns and unlock merge-gated portals for 2 turns.",
      descZh: "重置所有传送门冷却，并临时开启合并触发型传送门 2 回合。",
    },
    {
      id: "nx_stabilize",
      nameEn: "Stabilize Sector",
      nameZh: "扇区稳态",
      energyCost: 3,
      cooldown: 3,
      descEn: "Skip the next random spawn on the selected board.",
      descZh: "指定棋盘下一次有效移动跳过随机出块。",
    },
    {
      id: "nx_surge_ap",
      nameEn: "Tactical Surge",
      nameZh: "行动充能",
      energyCost: 5,
      cooldown: 5,
      descEn: "Restore +2 Action Points immediately to extend a multi-board combo.",
      descZh: "立即恢复 +2 共享行动点数，延长跨棋盘连动节奏。",
    },
  ]);

  const NEXUS_PRESETS = Object.freeze([
    {
      id: "dual_conduit",
      nameEn: "Dual Conduit (2 × 4×4)",
      nameZh: "双核导管（双 4×4 联动）",
      descEn: "Two linked 4×4 boards sharing Energy, Reserve & bidirectional/energy conduits.",
      descZh: "两块 4×4 棋盘共享能量、储备槽与双向/耗能导管，通过跨盘融合冲刺联合目标。",
      boards: [
        { id: "forge", label: "Forge A", role: "primary", rows: 4, cols: 4, goalTile: 128, ruleSpec: { mode: "normal", boardSize: 4, spawnProb4: 0.12 } },
        { id: "vault", label: "Vault B", role: "primary", rows: 4, cols: 4, goalTile: 128, ruleSpec: { mode: "normal", boardSize: 4, spawnProb4: 0.08 } },
      ],
      portals: [
        { id: "p_ab_two", type: "two_way", fromBoard: 0, fromCell: [0, 3], toBoard: 1, toCell: [0, 0], energyCost: 2, cooldown: 2 },
        { id: "p_ba_en", type: "energy_cost", fromBoard: 1, fromCell: [3, 0], toBoard: 0, toCell: [3, 3], energyCost: 1, cooldown: 1 },
      ],
      resources: { energy: 5, maxEnergy: 18, ap: 60, maxAp: 60, maxReserve: 2 },
      winCondition: { type: "joint_target", targets: [128, 128], maxTurns: 60 },
    },
    {
      id: "tri_relay",
      nameEn: "Tri-Board Relay (3×3 + 4×4 + 4×4)",
      nameZh: "三盘中继（3×3 + 4×4 + 4×4）",
      descEn: "Compact 3×3 Catalyst feeds a 4×4 Relay and Crown board via merge-gated & cooldown gates.",
      descZh: "紧凑 3×3 催化盘经由中继盘向王冠盘输送方块，融合冷却与合并解锁机制。",
      boards: [
        { id: "catalyst", label: "Catalyst 3×3", role: "peripheral", rows: 3, cols: 3, goalTile: 64, ruleSpec: { mode: "normal", boardSize: 3, spawnProb4: 0.2 } },
        { id: "relay", label: "Relay 4×4", role: "primary", rows: 4, cols: 4, goalTile: 128, ruleSpec: { mode: "normal", boardSize: 4, spawnProb4: 0.1 } },
        { id: "crown", label: "Crown 4×4", role: "core", rows: 4, cols: 4, goalTile: 256, ruleSpec: { mode: "normal", boardSize: 4, spawnProb4: 0.08 } },
      ],
      portals: [
        { id: "p_cat_rel", type: "one_way", fromBoard: 0, fromCell: [1, 2], toBoard: 1, toCell: [1, 0], energyCost: 1, cooldown: 1 },
        { id: "p_rel_crn", type: "merge_unlocked", fromBoard: 1, fromCell: [0, 3], toBoard: 2, toCell: [0, 0], energyCost: 1, cooldown: 1, unlockMergeTile: 16, openDuration: 2 },
        { id: "p_crn_cat", type: "cooldown", fromBoard: 2, fromCell: [3, 0], toBoard: 0, toCell: [2, 2], energyCost: 0, cooldown: 3 },
      ],
      resources: { energy: 6, maxEnergy: 20, ap: 80, maxAp: 80, maxReserve: 2 },
      winCondition: { type: "multi_objective", coreBoard: 2, coreTarget: 256, crossMergesTarget: 2, scoreTarget: 2200, maxTurns: 80 },
    },
    {
      id: "core_periphery",
      nameEn: "Core & Periphery (3×3 → 4×4 ← 3×3)",
      nameZh: "中央核心与外围双翼",
      descEn: "Two fast 3×3 feeder boards funnel >=16 tiles into a central 4×4 Core.",
      descZh: "两侧 3×3 外围盘向中央 4×4 核心定向输送高阶方块，冲击核心目标。",
      boards: [
        { id: "west_wing", label: "West 3×3", role: "peripheral", rows: 3, cols: 3, goalTile: 64, ruleSpec: { mode: "normal", boardSize: 3, spawnProb4: 0.25 } },
        { id: "core", label: "Central Core 4×4", role: "core", rows: 4, cols: 4, goalTile: 256, ruleSpec: { mode: "normal", boardSize: 4, spawnProb4: 0.05 } },
        { id: "east_wing", label: "East 3×3", role: "peripheral", rows: 3, cols: 3, goalTile: 64, ruleSpec: { mode: "normal", boardSize: 3, spawnProb4: 0.25 } },
      ],
      portals: [
        { id: "p_w_core", type: "value_gated", fromBoard: 0, fromCell: [0, 2], toBoard: 1, toCell: [0, 0], minVal: 8, maxVal: 256, energyCost: 1, cooldown: 1 },
        { id: "p_e_core", type: "value_gated", fromBoard: 2, fromCell: [0, 0], toBoard: 1, toCell: [0, 3], minVal: 8, maxVal: 256, energyCost: 1, cooldown: 1 },
      ],
      resources: { energy: 5, maxEnergy: 18, ap: 75, maxAp: 75, maxReserve: 2 },
      winCondition: { type: "core_target", coreBoard: 1, targetTile: 256, maxTurns: 75 },
    },
    {
      id: "mixed_alchemy",
      nameEn: "Mixed-Rule Nexus (Standard + Fibonacci)",
      nameZh: "异构规则联棋（经典 + 斐波那契）",
      descEn: "Board A runs Standard 2048 while Board B runs Fibonacci; cross-transfers snap values cleanly.",
      descZh: "左盘标准倍增、右盘斐波那契序列，跨盘传送自动对齐合法数列并触发跨盘任务。",
      boards: [
        { id: "std_hub", label: "Standard 4×4", role: "primary", rows: 4, cols: 4, goalTile: 128, ruleSpec: { mode: "normal", mergeRule: "standard", boardSize: 4, spawnProb4: 0.12 } },
        { id: "fib_hub", label: "Fibonacci 4×4", role: "primary", rows: 4, cols: 4, goalTile: 55, ruleSpec: { mode: "fibonacci", mergeRule: "fibonacci", boardSize: 4, spawnProb4: 0.15 } },
      ],
      portals: [
        { id: "p_sf_one", type: "one_way", fromBoard: 0, fromCell: [0, 3], toBoard: 1, toCell: [0, 0], energyCost: 2, cooldown: 1 },
        { id: "p_fs_cd", type: "cooldown", fromBoard: 1, fromCell: [3, 0], toBoard: 0, toCell: [3, 3], energyCost: 0, cooldown: 2 },
      ],
      resources: { energy: 6, maxEnergy: 18, ap: 65, maxAp: 65, maxReserve: 2 },
      winCondition: { type: "cross_board_merges", targetCrossMerges: 3, maxTurns: 65 },
    },
  ]);

  const NEXUS_TUTORIAL_STEPS = Object.freeze([
    { step: 1, titleEn: "Select & Drive Any Board", titleZh: "自由切换并驱动多棋盘", descEn: "Each move spends 1 shared AP on your chosen board. Merges generate shared Energy.", descZh: "每次移动消耗 1 点共享行动点（AP），任意棋盘的合并都会产生共享能量。" },
    { step: 2, titleEn: "Transmit Tiles Across Portals", titleZh: "通过导管跨盘传输方块", descEn: "Move a tile onto a portal source cell, then activate the portal to send it to the target board. Energy & cooldowns prevent infinite ping-pong.", descZh: "将方块滑入传送源格后激活导管，即可支付能量/冷却将其跨盘送达目标棋盘。" },
    { step: 3, titleEn: "Trigger Cross-Board Fusions", titleZh: "触发跨盘直接合并", descEn: "If the destination cell holds a mergeable tile (e.g. 32 onto 32), the transfer fuses immediately for bonus score & Energy!", descZh: "若落点格已存在可合并方块（如 32 落到 32），传输会直接触发跨盘融合并获得双倍能量！" },
    { step: 4, titleEn: "Reserve Bank & Shared Skills", titleZh: "共享储备槽与全局技能", descEn: "Bank a key tile in the shared Reserve or trigger Overclock / Stabilize to rescue a tight board.", descZh: "可将关键方块暂存至共享储备槽，或释放导管超频/扇区稳态化解死局。" },
  ]);

  const NEXUS_ENDGAMES = Object.freeze([
    {
      id: "nx_eg_1",
      titleEn: "Twin 64 Fusion",
      titleZh: "双盘 64 跨界合体",
      difficulty: "Beginner",
      presetId: "dual_conduit",
      seed: "NX-EG-1",
      parTurns: 3,
      maxTurns: 8,
      boards: [
        [[0, 0, 32, 32], [2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        [[64, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
      ],
      winCondition: { type: "core_target", coreBoard: 1, targetTile: 128, maxTurns: 8 },
    },
    {
      id: "nx_eg_2",
      titleEn: "Three-Board Relay Chain",
      titleZh: "三盘连锁接力",
      difficulty: "Intermediate",
      presetId: "tri_relay",
      seed: "NX-EG-2",
      parTurns: 5,
      maxTurns: 12,
      boards: [
        [[0, 0, 0], [16, 16, 0], [0, 0, 0]],
        [[0, 0, 0, 32], [32, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        [[64, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
      ],
      winCondition: { type: "core_target", coreBoard: 2, targetTile: 128, maxTurns: 12 },
    },
    {
      id: "nx_eg_3",
      titleEn: "Core Feeder Convergence",
      titleZh: "双翼供核 256",
      difficulty: "Advanced",
      presetId: "core_periphery",
      seed: "NX-EG-3",
      parTurns: 6,
      maxTurns: 14,
      boards: [
        [[0, 32, 32], [0, 0, 0], [2, 0, 0]],
        [[64, 0, 0, 64], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
        [[32, 32, 0], [0, 0, 0], [0, 0, 2]],
      ],
      winCondition: { type: "core_target", coreBoard: 1, targetTile: 256, maxTurns: 14 },
    },
    {
      id: "nx_eg_4",
      titleEn: "Cross-Fusion Quota",
      titleZh: "跨盘融合双杀",
      difficulty: "Master",
      presetId: "dual_conduit",
      seed: "NX-EG-4",
      parTurns: 5,
      maxTurns: 12,
      boards: [
        [[0, 0, 0, 16], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 32]],
        [[16, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [32, 0, 0, 0]],
      ],
      winCondition: { type: "cross_board_merges", targetCrossMerges: 2, maxTurns: 12 },
    },
  ]);

  function getGridMax(grid) {
    let m = 0;
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) if (grid[r][c] > m) m = grid[r][c];
    }
    return m;
  }

  function sumGridTiles(grid) {
    let s = 0;
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) if (grid[r][c] > 0) s += grid[r][c];
    }
    return s;
  }

  function alignTileValueForRule(val, mergeRule) {
    if (mergeRule !== "fibonacci") {
      // Snap to nearest lower/equal power of 2 >= 2 (never inflates value!)
      let p = 2;
      while (p * 2 <= val) p *= 2;
      return Math.max(2, p);
    }
    const fib = CoreRef()?.FIB_SEQ || [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610];
    let best = 1;
    for (const f of fib) {
      if (f <= val) best = f;
      else break;
    }
    return best;
  }

  function spawnOnNexusBoard(board, rngPool) {
    const emp = [];
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) if (board.grid[r][c] === 0) emp.push([r, c]);
    }
    if (!emp.length) return null;
    const pick = emp[Math.floor(rngPool.next("spawn") * emp.length)];
    const isFib = board.ruleSpec && board.ruleSpec.mergeRule === "fibonacci";
    const p4 = Number(board.ruleSpec?.spawnProb4 ?? 0.1);
    const val = isFib ? (rngPool.next("spawn") < 0.85 ? 1 : 2) : (rngPool.next("spawn") < p4 ? 4 : 2);
    board.grid[pick[0]][pick[1]] = val;
    return { r: pick[0], c: pick[1], val };
  }

  function canBoardMove(board) {
    const Eng = EngRef();
    for (let d = 0; d < 4; d++) {
      if (Eng.applyMove(board.grid, d, board.ruleSpec).moved) return true;
    }
    return false;
  }

  function createNexusState(opts = {}) {
    const V4 = V4Ref();
    const preset = NEXUS_PRESETS.find((p) => p.id === opts.presetId) || NEXUS_PRESETS[0];
    const seed = String(opts.seed || `NX-${preset.id.toUpperCase()}-1`);
    const boardsCfg = preset.boards.map((b, i) => ({
      id: b.id,
      label: b.label,
      role: b.role,
      rows: b.rows,
      cols: b.cols,
      goalTile: b.goalTile,
      ruleSpec: Object.assign({}, b.ruleSpec),
      grid: Array.isArray(opts.customGrids) && opts.customGrids[i]
        ? opts.customGrids[i].map((r) => r.slice())
        : null,
    }));

    const portals = preset.portals.map((p) => Object.assign({
      currentCooldown: 0,
      openTurnsLeft: p.type === "merge_unlocked" ? 0 : -1,
      uses: 0,
      lastUsedTurn: -99,
    }, p));

    const winCond = opts.winCondition ? Object.assign({}, opts.winCondition) : Object.assign({}, preset.winCondition);
    const resourcesCfg = Object.assign({}, preset.resources, opts.resources || {});
    if (winCond.maxTurns && !opts.resources?.ap) {
      resourcesCfg.ap = winCond.maxTurns;
      resourcesCfg.maxAp = winCond.maxTurns;
    }

    const st = V4.createUniversalState({
      mode: "nexus",
      masterSeed: seed,
      boards: boardsCfg,
      resources: resourcesCfg,
      extra: {
        presetId: preset.id,
        activeBoardIndex: 0,
        portals,
        winCondition: winCond,
        crossBoardMerges: 0,
        totalTransfers: 0,
        stabilizedBoards: {},
        lastEventNote: "Nexus initialized.",
      },
    });

    // Spawn 2 initial tiles on each board unless customGrids supplied
    if (!Array.isArray(opts.customGrids)) {
      for (const b of st.boards) {
        spawnOnNexusBoard(b, st.rngPool);
        spawnOnNexusBoard(b, st.rngPool);
      }
    }

    st.replay = V4.createReplayV4(st, { mode: `nexus:${preset.id}`, masterSeed: seed });
    return st;
  }

  function computePortalCost(portal, tileVal) {
    if (portal.type === "cooldown") return 0;
    if (portal.type === "energy_cost") {
      return Math.max(1, Math.min(6, Math.floor(Math.log2(Math.max(2, tileVal)) / 2)));
    }
    return Math.max(0, Number(portal.energyCost ?? 1));
  }

  function canActivatePortal(state, portalId, reverse = false) {
    if (!state || state.status !== "active") return { ok: false, reason: "MATCH_NOT_ACTIVE" };
    const p = (state.extra.portals || []).find((x) => x.id === portalId);
    if (!p) return { ok: false, reason: "PORTAL_NOT_FOUND" };
    if (reverse && p.type !== "two_way") return { ok: false, reason: "PORTAL_NOT_BIDIRECTIONAL" };
    if (p.currentCooldown > 0) return { ok: false, reason: `PORTAL_COOLDOWN:${p.currentCooldown}` };
    if (p.type === "merge_unlocked" && p.openTurnsLeft <= 0) return { ok: false, reason: "PORTAL_SEALED_NEEDS_MERGE" };

    const fromIdx = reverse ? p.toBoard : p.fromBoard;
    const toIdx = reverse ? p.fromBoard : p.toBoard;
    const [fr, fc] = reverse ? p.toCell : p.fromCell;
    const [tr, tc] = reverse ? p.fromCell : p.toCell;
    const srcBoard = state.boards[fromIdx];
    const dstBoard = state.boards[toIdx];
    if (!srcBoard || !dstBoard) return { ok: false, reason: "INVALID_BOARD_INDEX" };

    const srcVal = srcBoard.grid[fr][fc];
    if (!(srcVal > 0)) return { ok: false, reason: "SOURCE_PORTAL_CELL_EMPTY" };

    // Anti ping-pong check: prevent sending same portal back immediately
    if (p.lastUsedTurn === state.turn) return { ok: false, reason: "PORTAL_ALREADY_USED_THIS_TURN" };

    if (p.type === "value_gated") {
      if (p.minVal && srcVal < p.minVal) return { ok: false, reason: `VALUE_BELOW_MIN:${p.minVal}` };
      if (p.maxVal && srcVal > p.maxVal) return { ok: false, reason: `VALUE_ABOVE_MAX:${p.maxVal}` };
    }

    const cost = computePortalCost(p, srcVal);
    if (state.resources.energy < cost) return { ok: false, reason: `INSUFFICIENT_ENERGY:${cost}` };

    const alignedVal = alignTileValueForRule(srcVal, dstBoard.ruleSpec.mergeRule);
    const dstVal = dstBoard.grid[tr][tc];
    const Eng = EngRef();
    const canFuse = dstVal > 0 && Eng.computeMergeValue(alignedVal, dstVal, dstBoard.ruleSpec.mergeRule) > 0;
    if (dstVal !== 0 && !canFuse) return { ok: false, reason: "DESTINATION_BLOCKED" };

    return { ok: true, portal: p, fromIdx, toIdx, fr, fc, tr, tc, srcVal, alignedVal, dstVal, canFuse, cost };
  }

  function evaluateNexusOutcome(state) {
    if (!state || state.status !== "active") return { status: state?.status || "lost", reason: state?.outcomeReason || "" };
    const wc = state.extra.winCondition || { type: "joint_target" };
    const maxTiles = state.boards.map((b) => getGridMax(b.grid));
    const totalScore = state.boards.reduce((acc, b) => acc + b.score, 0);

    let won = false;
    let winReason = "";
    if (wc.type === "joint_target") {
      const targets = Array.isArray(wc.targets) ? wc.targets : state.boards.map((b) => b.goalTile);
      if (state.boards.every((b, i) => maxTiles[i] >= (targets[i] || b.goalTile))) {
        won = true;
        winReason = "joint_target_reached";
      }
    } else if (wc.type === "core_target") {
      const ci = Math.max(0, Math.min(state.boards.length - 1, Number(wc.coreBoard || 0)));
      if (maxTiles[ci] >= Number(wc.targetTile || 256)) {
        won = true;
        winReason = "core_target_reached";
      }
    } else if (wc.type === "cross_board_merges") {
      if (state.extra.crossBoardMerges >= Number(wc.targetCrossMerges || 3)) {
        won = true;
        winReason = "cross_board_merges_complete";
      }
    } else if (wc.type === "survival") {
      if (state.turn >= Number(wc.targetTurns || 30) && state.boards.every((b) => canBoardMove(b))) {
        won = true;
        winReason = "survival_complete";
      }
    } else if (wc.type === "timed_allocation") {
      const lim = Number(wc.maxTurns || state.resources.maxAp || 40);
      if (state.turn >= lim || state.resources.ap <= 0) {
        won = totalScore >= Number(wc.minScore || 1000);
        winReason = won ? "timed_allocation_complete" : "timed_allocation_short";
        state.status = won ? "won" : "lost";
        state.outcomeReason = winReason;
        return { status: state.status, reason: winReason, totalScore, maxTiles };
      }
    } else if (wc.type === "multi_objective") {
      const ci = Math.max(0, Math.min(state.boards.length - 1, Number(wc.coreBoard ?? state.boards.length - 1)));
      if (
        maxTiles[ci] >= Number(wc.coreTarget || 256) &&
        state.extra.crossBoardMerges >= Number(wc.crossMergesTarget || 2) &&
        totalScore >= Number(wc.scoreTarget || 2000)
      ) {
        won = true;
        winReason = "multi_objective_complete";
      }
    }

    if (won) {
      state.status = "won";
      state.outcomeReason = winReason;
      return { status: "won", reason: winReason, totalScore, maxTiles };
    }

    // Loss checks: any board deadlocked (with no legal portal rescue or reserve) OR out of AP
    const anyDead = state.boards.some((b) => !canBoardMove(b));
    const hasPortalEscape = (state.extra.portals || []).some((p) => canActivatePortal(state, p.id, false).ok || (p.type === "two_way" && canActivatePortal(state, p.id, true).ok));
    if (anyDead && !hasPortalEscape) {
      state.status = "lost";
      state.outcomeReason = "board_deadlocked";
      return { status: "lost", reason: "board_deadlocked", totalScore, maxTiles };
    }
    const maxT = Number(wc.maxTurns || 0);
    if ((maxT > 0 && state.turn >= maxT) || state.resources.ap <= 0) {
      state.status = "lost";
      state.outcomeReason = "out_of_ap";
      return { status: "lost", reason: "out_of_ap", totalScore, maxTiles };
    }
    return { status: "active", reason: "", totalScore, maxTiles };
  }

  function tickNexusTurn(state) {
    const V4 = V4Ref();
    V4.tickCooldowns(state.resources);
    for (const p of state.extra.portals || []) {
      if (p.currentCooldown > 0) p.currentCooldown--;
      if (p.type === "merge_unlocked" && p.openTurnsLeft > 0) p.openTurnsLeft--;
    }
  }

  /**
   * Core deterministic step function for Nexus (reusable by UI, AI & ReplayV4 verification).
   * Action types:
   *  - { type: "move", boardIndex, dir }
   *  - { type: "transfer", portalId, reverse? }
   *  - { type: "store_reserve", boardIndex, r, c }
   *  - { type: "deploy_reserve", reserveIndex, boardIndex, r, c }
   *  - { type: "skill", skillId, boardIndex? }
   */
  function applyNexusActionPure(state, action) {
    const Eng = EngRef();
    const V4 = V4Ref();
    if (!state || state.status !== "active" || !action || !action.type) {
      return { ok: false, reason: "INVALID_STATE_OR_ACTION" };
    }

    if (action.type === "move") {
      const bi = Math.max(0, Math.min(state.boards.length - 1, Math.floor(Number(action.boardIndex ?? state.extra.activeBoardIndex ?? 0))));
      const board = state.boards[bi];
      const dir = Math.floor(Number(action.dir));
      const mv = Eng.applyMove(board.grid, dir, board.ruleSpec);
      if (!mv.moved) return { ok: false, reason: "ILLEGAL_MOVE" };
      if (!V4.spendResource(state.resources, "ap", 1)) return { ok: false, reason: "NO_AP" };

      board.grid = mv.grid;
      board.score += Number(mv.gained || 0);
      board.moves++;
      state.extra.activeBoardIndex = bi;
      state.turn++;

      // Merges fuel shared energy (1 energy per merge, capped at +3/move to avoid inflation)
      const energyGained = Math.min(3, Number(mv.merges || 0));
      if (energyGained > 0) V4.gainResource(state.resources, "energy", energyGained);

      // Unlock merge-gated portals sourced on this board
      for (const p of state.extra.portals || []) {
        if (p.type === "merge_unlocked" && p.fromBoard === bi && Number(mv.maxMerged || 0) >= Number(p.unlockMergeTile || 16)) {
          p.openTurnsLeft = Math.max(p.openTurnsLeft, Number(p.openDuration || 2));
        }
      }

      let spawn = null;
      if (state.extra.stabilizedBoards && state.extra.stabilizedBoards[bi]) {
        delete state.extra.stabilizedBoards[bi];
      } else {
        spawn = spawnOnNexusBoard(board, state.rngPool);
      }

      tickNexusTurn(state);
      const outcome = evaluateNexusOutcome(state);
      state.extra.lastEventNote = `Board ${board.label} moved (+${mv.gained} pts, +${energyGained} EN).`;
      return { ok: true, type: "move", boardIndex: bi, gained: mv.gained, merges: mv.merges, energyGained, spawn, outcome };
    }

    if (action.type === "transfer") {
      const chk = canActivatePortal(state, action.portalId, Boolean(action.reverse));
      if (!chk.ok) return chk;
      if (!V4.spendResource(state.resources, "energy", chk.cost)) return { ok: false, reason: "INSUFFICIENT_ENERGY" };

      const srcBoard = state.boards[chk.fromIdx];
      const dstBoard = state.boards[chk.toIdx];

      // Atomic transfer: remove source FIRST, increment conservation ledger strictly 1:1
      srcBoard.grid[chk.fr][chk.fc] = 0;
      state.resources.ledger.transfersOut += 1;
      state.resources.ledger.transfersIn += 1;

      let fusedVal = 0;
      if (chk.canFuse) {
        fusedVal = Eng.computeMergeValue(chk.alignedVal, chk.dstVal, dstBoard.ruleSpec.mergeRule);
        dstBoard.grid[chk.tr][chk.tc] = fusedVal;
        dstBoard.score += fusedVal;
        state.extra.crossBoardMerges += 1;
        // Cross-board fusion grants +1 net tactical energy bonus (bounded!)
        V4.gainResource(state.resources, "energy", 1);
      } else {
        dstBoard.grid[chk.tr][chk.tc] = chk.alignedVal;
      }

      chk.portal.currentCooldown = Math.max(1, Number(chk.portal.cooldown || 1));
      chk.portal.uses++;
      chk.portal.lastUsedTurn = state.turn;
      if (chk.portal.type === "merge_unlocked") chk.portal.openTurnsLeft = Math.max(0, chk.portal.openTurnsLeft - 1);
      state.extra.totalTransfers++;

      const outcome = evaluateNexusOutcome(state);
      state.extra.lastEventNote = fusedVal
        ? `Cross-board Fusion! ${chk.srcVal} → ${fusedVal} on ${dstBoard.label}`
        : `Transferred ${chk.srcVal} from ${srcBoard.label} → ${dstBoard.label}`;
      return { ok: true, type: "transfer", portalId: chk.portal.id, fusedVal, cost: chk.cost, outcome };
    }

    if (action.type === "store_reserve") {
      const bi = Math.floor(Number(action.boardIndex ?? 0));
      const r = Math.floor(Number(action.r)), c = Math.floor(Number(action.c));
      const b = state.boards[bi];
      if (!b || r < 0 || r >= b.rows || c < 0 || c >= b.cols) return { ok: false, reason: "INVALID_CELL" };
      const val = b.grid[r][c];
      if (!(val > 0)) return { ok: false, reason: "CELL_EMPTY" };
      if (state.resources.reserve.length >= state.resources.maxReserve) return { ok: false, reason: "RESERVE_FULL" };
      if (!V4.spendResource(state.resources, "energy", 2)) return { ok: false, reason: "INSUFFICIENT_ENERGY:2" };
      b.grid[r][c] = 0;
      state.resources.reserve.push(val);
      state.resources.ledger.reserveStored += 1;
      state.extra.lastEventNote = `Stored ${val} into Shared Reserve (-2 EN).`;
      return { ok: true, type: "store_reserve", val };
    }

    if (action.type === "deploy_reserve") {
      const ri = Math.floor(Number(action.reserveIndex ?? 0));
      const bi = Math.floor(Number(action.boardIndex ?? 0));
      const r = Math.floor(Number(action.r)), c = Math.floor(Number(action.c));
      const b = state.boards[bi];
      if (!b || r < 0 || r >= b.rows || c < 0 || c >= b.cols) return { ok: false, reason: "INVALID_CELL" };
      if (ri < 0 || ri >= state.resources.reserve.length) return { ok: false, reason: "INVALID_RESERVE_INDEX" };
      if (b.grid[r][c] !== 0) return { ok: false, reason: "TARGET_CELL_OCCUPIED" };
      if (!V4.spendResource(state.resources, "energy", 1)) return { ok: false, reason: "INSUFFICIENT_ENERGY:1" };
      const rawVal = state.resources.reserve.splice(ri, 1)[0];
      state.resources.ledger.reserveDeployed += 1;
      const val = alignTileValueForRule(rawVal, b.ruleSpec.mergeRule);
      b.grid[r][c] = val;
      const outcome = evaluateNexusOutcome(state);
      state.extra.lastEventNote = `Deployed ${val} onto ${b.label} (-1 EN).`;
      return { ok: true, type: "deploy_reserve", val, outcome };
    }

    if (action.type === "skill") {
      const sk = NEXUS_SKILLS.find((x) => x.id === action.skillId);
      if (!sk) return { ok: false, reason: "UNKNOWN_SKILL" };
      if ((state.resources.cooldowns[sk.id] || 0) > 0) return { ok: false, reason: "SKILL_ON_COOLDOWN" };
      if (!V4.spendResource(state.resources, "energy", sk.energyCost)) return { ok: false, reason: "INSUFFICIENT_ENERGY" };
      state.resources.cooldowns[sk.id] = sk.cooldown;
      if (sk.id === "nx_overclock") {
        for (const p of state.extra.portals || []) {
          p.currentCooldown = 0;
          if (p.type === "merge_unlocked") p.openTurnsLeft = Math.max(p.openTurnsLeft, 2);
        }
      } else if (sk.id === "nx_stabilize") {
        const bi = Math.max(0, Math.min(state.boards.length - 1, Math.floor(Number(action.boardIndex ?? state.extra.activeBoardIndex ?? 0))));
        state.extra.stabilizedBoards[bi] = true;
      } else if (sk.id === "nx_surge_ap") {
        V4.gainResource(state.resources, "ap", 2);
      }
      state.extra.lastEventNote = `Activated ${sk.nameEn} (-${sk.energyCost} EN).`;
      return { ok: true, type: "skill", skillId: sk.id };
    }

    return { ok: false, reason: "UNSUPPORTED_ACTION" };
  }

  function stepNexus(state, action) {
    const V4 = V4Ref();
    const prevSnap = V4.snapshotState(state);
    const res = applyNexusActionPure(state, action);
    if (res.ok && state.replay) {
      const nextSnap = V4.snapshotState(state);
      V4.appendReplayAction(state.replay, action, prevSnap, nextSnap);
    }
    return res;
  }

  function verifyNexusReplay(replay) {
    const V4 = V4Ref();
    return V4.verifyReplayV4(replay, (st, act) => applyNexusActionPure(st, act));
  }

  // =========================================================================
  // GENERALIZED MULTI-BOARD NEXUS AI (Explicitly Models Cross-Board Portals)
  // =========================================================================
  function evaluateNexusBoardHeuristic(board) {
    let emp = 0, maxT = 0, smooth = 0, mono = 0;
    const g = board.grid;
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const v = g[r][c];
        if (v === 0) emp++;
        if (v > maxT) maxT = v;
        if (v > 0 && c + 1 < board.cols && g[r][c + 1] > 0) {
          if (g[r][c + 1] === v) smooth += v * 0.6;
          if (g[r][c + 1] <= v) mono += 2;
        }
        if (v > 0 && r + 1 < board.rows && g[r + 1][c] > 0) {
          if (g[r + 1][c] === v) smooth += v * 0.6;
          if (g[r + 1][c] <= v) mono += 2;
        }
      }
    }
    const cornerBonus = (g[0][0] === maxT || g[0][board.cols - 1] === maxT || g[board.rows - 1][0] === maxT || g[board.rows - 1][board.cols - 1] === maxT) ? maxT * 0.8 : 0;
    return emp * 55 + smooth + mono * 6 + cornerBonus + maxT * 1.4;
  }

  function chooseNexusAiMove(state) {
    const Eng = EngRef();
    if (!state || state.status !== "active") return { ok: false, action: null, nodes: 0 };
    let nodes = 0;

    // 1. Prioritize high-value cross-board portal fusions first!
    let bestAction = null;
    let bestScore = -Infinity;
    for (const p of state.extra.portals || []) {
      for (const rev of (p.type === "two_way" ? [false, true] : [false])) {
        nodes++;
        const chk = canActivatePortal(state, p.id, rev);
        if (!chk.ok) continue;
        const valScore = chk.canFuse
          ? 2400 + chk.srcVal * 12 - chk.cost * 40
          : (state.boards[chk.toIdx].role === "core" && chk.srcVal >= 16 ? 480 + chk.srcVal * 3 - chk.cost * 50 : -100);
        if (valScore > bestScore) {
          bestScore = valScore;
          bestAction = { type: "transfer", portalId: p.id, reverse: rev };
        }
      }
    }

    // 2. Evaluate all 4 directional moves across all boards, weighting endangered boards & goal progress
    for (let bi = 0; bi < state.boards.length; bi++) {
      const b = state.boards[bi];
      const baseEmp = b.grid.flat().filter((v) => v === 0).length;
      const urgency = baseEmp <= 2 ? 320 : (b.role === "core" ? 80 : 0);
      for (let d = 0; d < 4; d++) {
        nodes++;
        const mv = Eng.applyMove(b.grid, d, b.ruleSpec);
        if (!mv.moved) continue;
        const simBoard = { rows: b.rows, cols: b.cols, grid: mv.grid };
        let sc = mv.gained * 2.5 + mv.merges * 65 + evaluateNexusBoardHeuristic(simBoard) + urgency;
        // Bonus if moving puts a matching tile on a portal source cell
        for (const p of state.extra.portals || []) {
          if (p.fromBoard === bi && mv.grid[p.fromCell[0]][p.fromCell[1]] > 0) sc += 45;
        }
        if (sc > bestScore) {
          bestScore = sc;
          bestAction = { type: "move", boardIndex: bi, dir: d };
        }
      }
    }

    return { ok: Boolean(bestAction), action: bestAction, score: Math.round(bestScore), nodes, backend: "generalized_nexus_ai" };
  }

  function createNexusEndgameState(endgameId) {
    const eg = NEXUS_ENDGAMES.find((x) => x.id === endgameId) || NEXUS_ENDGAMES[0];
    return createNexusState({
      presetId: eg.presetId,
      seed: eg.seed,
      customGrids: eg.boards,
      winCondition: eg.winCondition,
      resources: { energy: 6, maxEnergy: 18, ap: eg.maxTurns, maxAp: eg.maxTurns, maxReserve: 2 },
    });
  }

  const api = {
    PORTAL_TYPES,
    WIN_CONDITION_TYPES,
    NEXUS_SKILLS,
    NEXUS_PRESETS,
    NEXUS_TUTORIAL_STEPS,
    NEXUS_ENDGAMES,
    createNexusState,
    createNexusEndgameState,
    canActivatePortal,
    stepNexus,
    applyNexusActionPure,
    evaluateNexusOutcome,
    verifyNexusReplay,
    chooseNexusAiMove,
    sumGridTiles,
  };

  root.Game2048Nexus = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
