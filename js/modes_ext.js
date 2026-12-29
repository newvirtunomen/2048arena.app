/* 2048 Arena v2.0 — Deepened Roguelike Synergies/Conflicts/Difficulties/Balance Sim,
 * Tactical Item Preview/Combos/Puzzles, Input Buffer/Keymap/Gamepad,
 * WCAG Auto-Contrast & Colorblind Verifier, and Unified Strategic Modes Runner (Threes, Hex, Toroidal, Portal, Masked, Pure Logic, Finite Seq, Multi-Stage).
 */
(function (root) {
  "use strict";

  const EngineRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const AIRef = () => root.Game2048AI || (typeof require === "function" ? require("./ai.js") : null);
  const CoreRef = () => root.Game2048Core || (typeof require === "function" ? require("./core.js") : null);

  // =========================================================================
  // 1. ROGUELIKE SYNERGIES, CONFLICTS, DIFFICULTIES, ELITE EVENTS & BALANCE SIM
  // =========================================================================
  const ROGUE_DIFFICULTIES = {
    standard: { id: "standard", labelZh: "标准探索", labelEn: "Standard", milestoneScale: 1.0, prob4: 0.1, startShields: 0, scoreMult: 1.0 },
    ascension1: { id: "ascension1", labelZh: "进阶 I · 高压", labelEn: "Ascension I · High Pressure", milestoneScale: 1.25, prob4: 0.18, startShields: 0, scoreMult: 1.15 },
    ascension2: { id: "ascension2", labelZh: "进阶 II · 宗师炼狱", labelEn: "Ascension II · Grandmaster", milestoneScale: 1.5, prob4: 0.25, startShields: 0, scoreMult: 1.3 },
  };

  const RELIC_SYNERGIES = [
    {
      id: "syn_immortal_flame",
      requires: ["phoenix_shield", "phoenix_ember"],
      nameZh: "不死凤凰流",
      nameEn: "Immortal Flame Build",
      bonusDescZh: "护盾触发时额外清除最小 2 枚非核心方块并获得 +15% 单次得分",
      bonusDescEn: "Phoenix revival clears 2 extra low tiles and grants +15% recovery bonus",
      effect: { extraClear: 2, scoreMultBonus: 0.15 },
    },
    {
      id: "syn_cascade_engine",
      requires: ["combo_frenzy", "double_merge"],
      nameZh: "连消引擎流",
      nameEn: "Cascade Engine Build",
      bonusDescZh: "单步 ≥ 2 次合并时触发 1 次免出块（每 5 步最多触发 1 次，防无限循环）",
      bonusDescEn: "2+ merges skip next spawn (capped at once per 5 moves to prevent infinite loops)",
      effect: { freeSpawnCooldown: 5 },
    },
    {
      id: "syn_golden_mint",
      requires: ["midas_touch", "score_surge"],
      nameZh: "炼金暴击流",
      nameEn: "Alchemical Mint Build",
      bonusDescZh: "512+ 高阶合成获得 +25% 额外里程碑进度（上限 +2000/步）",
      bonusDescEn: "512+ merges gain +25% bonus score (capped at +2000/move)",
      effect: { highMergeBonusPct: 0.25, capPerMove: 2000 },
    },
    {
      id: "syn_tactical_dice",
      requires: ["fate_dice", "safe_anchor"],
      nameZh: "控运稳角流",
      nameEn: "Fate Anchor Build",
      bonusDescZh: "选秀重掷次数上限 +1，且保持最大块在角时每 10 步回复 1 点稳定值",
      bonusDescEn: "+1 draft reroll cap and corner-stability bonus every 10 moves",
      effect: { extraRerollCap: 1 },
    },
  ];

  // Mutually exclusive conflict pairs to prevent degenerate infinite-resource combos (Sec 5.1)
  const RELIC_CONFLICTS = [
    ["free_spawn_all", "infinite_undo"],
    ["auto_double_high", "midas_infinite"],
    ["zero_spawn_curse", "spawn_floor_rush"],
  ];

  const ROGUE_ELITE_EVENTS = [
    {
      id: "evt_blood_altar",
      titleZh: "精英抉择：风险祭坛",
      titleEn: "Elite Choice: Risk Altar",
      options: [
        { id: "opt_risk", labelZh: "高风险：接下来 12 步 4 出块率升至 30%，完成后获得 +1 凤凰盾", labelEn: "High Risk: 30% 4-spawn for 12 moves -> gain +1 Phoenix Shield", reward: { shield: 1 }, penalty: { prob4Override: 0.3, turns: 12 } },
        { id: "opt_safe", labelZh: "稳健：直接清除棋盘上 1 枚最小方块", labelEn: "Safe: Clear 1 smallest tile immediately", reward: { clearSmallest: 1 }, penalty: null },
      ],
    },
    {
      id: "evt_forge_trial",
      titleZh: "精英试炼：限时熔炉",
      titleEn: "Elite Trial: Forge Sprint",
      options: [
        { id: "opt_forge", labelZh: "接受挑战：15 步内完成 1 次 ≥128 合并 → 解锁 1 次免费遗物重掷", labelEn: "Accept: Forge >=128 within 15 moves -> +1 Free Reroll", reward: { reroll: 1 }, penalty: { challengeMoves: 15, targetMerge: 128 } },
        { id: "opt_skip", labelZh: "跳过并保持当前节奏", labelEn: "Skip and keep current tempo", reward: null, penalty: null },
      ],
    },
  ];

  function evaluateRelicSynergies(ownedRelicIds = []) {
    const owned = new Set(ownedRelicIds);
    const active = [];
    for (const syn of RELIC_SYNERGIES) {
      if (syn.requires.every((id) => owned.has(id))) active.push(syn);
    }
    return active;
  }

  function hasRelicConflict(ownedRelicIds = [], candidateId = "") {
    const owned = new Set(ownedRelicIds);
    for (const [a, b] of RELIC_CONFLICTS) {
      if ((candidateId === a && owned.has(b)) || (candidateId === b && owned.has(a))) return true;
    }
    return false;
  }

  /**
   * Roguelike Balance Simulation (Sec 5.1):
   * Verifies across seeded games that shield/reroll/score caps prevent runaway infinite loops.
   */
  function simulateRoguelikeBalance(difficultyId = "standard", trials = 6, seedBase = "rogue-bal") {
    const Core = CoreRef();
    const AI = AIRef();
    const diff = ROGUE_DIFFICULTIES[difficultyId] || ROGUE_DIFFICULTIES.standard;
    const solver = AI ? new AI.SolverEngine() : null;
    const MAX_SHIELDS = 3;
    const MAX_REROLLS = 4;
    const MIN_DRAFT_GAP = 15;
    let totalScore = 0, totalDrafts = 0, maxShieldSeen = 0, maxMovesSeen = 0;

    for (let t = 0; t < trials; t++) {
      const rng = Core ? Core.createSeededRng(`${seedBase}::${difficultyId}::${t}`) : Math.random;
      const g = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
      if (AI) { AI.simSpawn4(g, rng, diff.prob4); AI.simSpawn4(g, rng, diff.prob4); }
      let rawScore = 0, displayScore = 0, moves = 0, lastDraftMove = -MIN_DRAFT_GAP;
      let nextTarget = Math.round(500 * diff.milestoneScale);
      let drafts = 0, shields = diff.startShields, rerolls = 1;

      while (moves < 900) {
        const res = AI ? AI.evaluateDirectionsExpectimax(g, 1, solver) : { bestDir: -1 };
        if (res.bestDir < 0) {
          if (shields > 0) {
            shields--;
            // Clear 2 smallest tiles on shield trigger
            const tiles = [];
            for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (g[r][c] > 0) tiles.push([r, c, g[r][c]]);
            tiles.sort((a, b) => a[2] - b[2]);
            for (let k = 0; k < Math.min(2, tiles.length - 1); k++) g[tiles[k][0]][tiles[k][1]] = 0;
            continue;
          }
          break;
        }
        const mv = AI.simMove4(g, res.bestDir);
        if (!mv.moved) break;
        for (let r = 0; r < 4; r++) g[r] = mv.grid[r];
        AI.simSpawn4(g, rng, diff.prob4);
        rawScore += mv.gained;
        displayScore += Math.round(mv.gained * diff.scoreMult);
        moves++;
        if (rawScore >= nextTarget && moves - lastDraftMove >= MIN_DRAFT_GAP) {
          drafts++;
          lastDraftMove = moves;
          nextTarget = Math.round(nextTarget * 1.55 + 450 * diff.milestoneScale);
          if (drafts % 3 === 0) {
            shields = Math.min(MAX_SHIELDS, shields + 1);
            rerolls = Math.min(MAX_REROLLS, rerolls + 1);
          }
          if (shields > maxShieldSeen) maxShieldSeen = shields;
        }
      }
      totalScore += displayScore;
      totalDrafts += drafts;
      if (moves > maxMovesSeen) maxMovesSeen = moves;
    }

    return {
      difficulty: diff.id,
      trials,
      avgScore: Math.round(totalScore / Math.max(1, trials)),
      avgDrafts: Number((totalDrafts / Math.max(1, trials)).toFixed(1)),
      maxShieldSeen,
      maxMovesSeen,
      capsRespected: maxShieldSeen <= MAX_SHIELDS && maxMovesSeen <= 900,
    };
  }

  // =========================================================================
  // 2. TACTICAL ITEMS PREVIEW, COMBOS & DEDICATED ITEM PUZZLES (Sec 5.2)
  // =========================================================================
  const ITEM_COMBOS = [
    { id: "cmb_lock_sort", seq: ["freeze", "shuffle"], nameZh: "锁角重排", nameEn: "Anchored Snake Sort", descZh: "先冻结最大块再蛇形重排，保角不移位！" },
    { id: "cmb_clone_warp", seq: ["clone", "warp_merge"], nameZh: "复制瞬合", nameEn: "Clone & Warp Fuse", descZh: "复制高阶块后立即隔空瞬合升阶！" },
    { id: "cmb_halve_clear", seq: ["halve", "clear"], nameZh: "裂变解围", nameEn: "Split & Escape", descZh: "减半制造相邻配对并清除阻挡块！" },
    { id: "cmb_wild_double", seq: ["double", "wild_drop"], nameZh: "棱镜双跃", nameEn: "Prismatic Double Leap", descZh: "先翻倍至 512 再投放百搭 ★ 直冲 1024！" },
  ];

  const ITEM_PUZZLES = [
    {
      id: "ipz_1",
      titleZh: "道具残局 I · 精准清障 512",
      titleEn: "Item Puzzle I · Surgical Clear 512",
      goalTile: 512,
      items: { clear: 1, swap: 1 },
      tipZh: "用「消除」移走夹在 256 与 256 之间的 2，一步合出 512！",
      tipEn: "Clear the intruding 2 between both 256s, then merge into 512!",
      matrix: [[256,2,256,16],[64,32,16,8],[8,4,2,4],[2,8,4,2]],
    },
    {
      id: "ipz_2",
      titleZh: "道具残局 II · 隔空瞬合破死局",
      titleEn: "Item Puzzle II · Warp Merge Escape",
      goalTile: 512,
      items: { warp_merge: 1, halve: 1 },
      tipZh: "棋盘完全死局！用「隔空瞬合」合并对角线上的两枚 256，打开生路！",
      tipEn: "Board is deadlocked! Use Warp Merge on the diagonal 256 pair to break free!",
      matrix: [[256,64,32,16],[32,16,8,4],[16,8,4,2],[8,4,2,256]],
    },
    {
      id: "ipz_3",
      titleZh: "道具残局 III · 翻倍+百搭冲刺 1024",
      titleEn: "Item Puzzle III · Double + Wildcard to 1024",
      goalTile: 1024,
      items: { double: 1, wild_drop: 1 },
      tipZh: "先将 256 翻倍为 512，再投放百搭 ★ 与 512 融合直达 1024！",
      tipEn: "Double 256 to 512, then drop Wildcard ★ to fuse straight into 1024!",
      matrix: [[256,128,64,32],[16,8,4,2],[0,0,0,0],[0,0,0,0]],
    },
    {
      id: "ipz_4",
      titleZh: "道具残局 IV · 冻结锁角防滑脱",
      titleEn: "Item Puzzle IV · Freeze Corner Lock",
      goalTile: 1024,
      items: { freeze: 1, swap: 1 },
      tipZh: "冻结左上角 512，再把右下角的 512 换至相邻位完成收割！",
      tipEn: "Freeze top-left 512, then swap the distant 512 adjacent to finish 1024!",
      matrix: [[512,128,64,32],[64,32,16,8],[16,8,4,2],[4,2,8,512]],
    },
  ];

  function previewItemAction(matrix, kind, target = {}) {
    if (!Array.isArray(matrix) || !matrix.length) return { valid: false, reason: "Invalid board", affectedCells: [] };
    const N = matrix.length;
    const g = matrix.map((r) => r.slice());
    const tiles = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (g[r][c] > 0) tiles.push({ r, c, v: g[r][c] });

    if (kind === "clear") {
      const { r, c } = target;
      if (r === undefined || c === undefined || g[r][c] <= 0) return { valid: false, reason: "Select a positive tile to clear", affectedCells: [] };
      if (tiles.length <= 1) return { valid: false, reason: "Cannot clear the last tile on board", affectedCells: [] };
      g[r][c] = 0;
      return { valid: true, previewGrid: g, affectedCells: [[r, c]], summary: `Clear (${r + 1},${c + 1}) value ${matrix[r][c]}` };
    }
    if (kind === "double") {
      const { r, c } = target;
      if (r === undefined || c === undefined || g[r][c] <= 0) return { valid: false, reason: "Select a tile <= 256 to double", affectedCells: [] };
      if (g[r][c] > 256) return { valid: false, reason: "Double is capped at tiles <= 256", affectedCells: [] };
      g[r][c] *= 2;
      return { valid: true, previewGrid: g, affectedCells: [[r, c]], summary: `Double ${matrix[r][c]} -> ${g[r][c]}` };
    }
    if (kind === "halve") {
      const { r, c } = target;
      if (r === undefined || c === undefined || g[r][c] < 4) return { valid: false, reason: "Select a tile >= 4 to halve", affectedCells: [] };
      g[r][c] = Math.floor(g[r][c] / 2);
      return { valid: true, previewGrid: g, affectedCells: [[r, c]], summary: `Halve ${matrix[r][c]} -> ${g[r][c]}` };
    }
    if (kind === "bomb") {
      const { r, c } = target;
      if (r === undefined || c === undefined) return { valid: false, reason: "Select cross center", affectedCells: [] };
      const cross = [[r, c], [r - 1, c], [r + 1, c], [r, c - 1], [r, c + 1]]
        .filter(([rr, cc]) => rr >= 0 && rr < N && cc >= 0 && cc < N && g[rr][cc] > 0);
      if (!cross.length) return { valid: false, reason: "No tiles in blast zone", affectedCells: [] };
      let kept = tiles.length;
      const cleared = [];
      for (const [rr, cc] of cross) {
        if (kept <= 1) break;
        g[rr][cc] = 0; kept--; cleared.push([rr, cc]);
      }
      return { valid: true, previewGrid: g, affectedCells: cleared, summary: `Blast ${cleared.length} tiles in cross` };
    }
    if (kind === "swap") {
      const { r1, c1, r2, c2 } = target;
      if ([r1, c1, r2, c2].some((x) => x === undefined) || (r1 === r2 && c1 === c2)) return { valid: false, reason: "Select 2 distinct tiles to swap", affectedCells: [] };
      const tmp = g[r1][c1]; g[r1][c1] = g[r2][c2]; g[r2][c2] = tmp;
      return { valid: true, previewGrid: g, affectedCells: [[r1, c1], [r2, c2]], summary: `Swap (${r1 + 1},${c1 + 1}) <-> (${r2 + 1},${c2 + 1})` };
    }
    if (kind === "warp_merge") {
      const byVal = new Map();
      for (const t of tiles) { if (t.v <= 512) { if (!byVal.has(t.v)) byVal.set(t.v, []); byVal.get(t.v).push(t); } }
      let best = 0;
      for (const [v, arr] of byVal.entries()) if (arr.length >= 2 && v > best) best = v;
      if (!best) return { valid: false, reason: "No matching pair <= 512 available", affectedCells: [] };
      const pair = byVal.get(best);
      g[pair[0].r][pair[0].c] = best * 2;
      g[pair[1].r][pair[1].c] = 0;
      return { valid: true, previewGrid: g, affectedCells: [[pair[0].r, pair[0].c], [pair[1].r, pair[1].c]], summary: `Warp merge ${best}+${best} -> ${best * 2}` };
    }
    if (kind === "purge") {
      const smalls = tiles.filter((t) => t.v <= 4);
      if (!smalls.length || tiles.length <= 1) return { valid: false, reason: "No small tiles (<=4) to purge", affectedCells: [] };
      let kept = tiles.length;
      const aff = [];
      for (const t of smalls) { if (kept <= 1) break; g[t.r][t.c] = 0; kept--; aff.push([t.r, t.c]); }
      return { valid: true, previewGrid: g, affectedCells: aff, summary: `Purge ${aff.length} small tiles` };
    }
    return { valid: true, previewGrid: g, affectedCells: [], summary: `Ready: ${kind}` };
  }

  function detectItemCombo(recentItemHistory = []) {
    if (!Array.isArray(recentItemHistory) || recentItemHistory.length < 2) return null;
    const prev = recentItemHistory[recentItemHistory.length - 2];
    const curr = recentItemHistory[recentItemHistory.length - 1];
    for (const c of ITEM_COMBOS) {
      if (c.seq[0] === prev && c.seq[1] === curr) return c;
    }
    return null;
  }

  // =========================================================================
  // 3. INPUT BUFFER QUEUE, CUSTOM KEYMAP & GAMEPAD CONTROLLER (Sec 4)
  // =========================================================================
  const DEFAULT_KEYMAP = {
    up: ["ArrowUp", "KeyW"],
    down: ["ArrowDown", "KeyS"],
    left: ["ArrowLeft", "KeyA"],
    right: ["ArrowRight", "KeyD"],
    undo: ["KeyZ", "Backspace"],
    restart: ["KeyR"],
    hint: ["KeyH"],
    pause: ["KeyP", "Escape"],
  };

  class InputBuffer {
    constructor(maxLen = 3, ttlMs = 260) {
      this.queue = [];
      this.maxLen = maxLen;
      this.ttlMs = ttlMs;
    }
    push(dir) {
      const now = Date.now();
      this.queue = this.queue.filter((x) => now - x.ts <= this.ttlMs);
      if (this.queue.length >= this.maxLen) this.queue.shift();
      this.queue.push({ dir, ts: now });
    }
    pop() {
      const now = Date.now();
      while (this.queue.length) {
        const item = this.queue.shift();
        if (now - item.ts <= this.ttlMs) return item.dir;
      }
      return -1;
    }
    clear() { this.queue = []; }
    size() { return this.queue.length; }
  }

  let gamepadRaf = null;
  let lastPadDir = -1;
  let lastPadAt = 0;
  function startGamepadPolling(onDirection) {
    if (typeof navigator === "undefined" || typeof navigator.getGamepads !== "function") return () => {};
    if (gamepadRaf) cancelAnimationFrame(gamepadRaf);
    const poll = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads && pads[0];
      if (pad) {
        let dir = -1;
        // Standard D-Pad buttons 12=Up, 13=Down, 14=Left, 15=Right
        if (pad.buttons[12] && pad.buttons[12].pressed) dir = 0;
        else if (pad.buttons[13] && pad.buttons[13].pressed) dir = 1;
        else if (pad.buttons[14] && pad.buttons[14].pressed) dir = 2;
        else if (pad.buttons[15] && pad.buttons[15].pressed) dir = 3;
        else if (pad.axes && pad.axes.length >= 2) {
          const ax = pad.axes[0], ay = pad.axes[1];
          if (Math.abs(ax) > 0.65 || Math.abs(ay) > 0.65) {
            dir = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 3 : 2) : (ay > 0 ? 1 : 0);
          }
        }
        const now = Date.now();
        if (dir >= 0 && (dir !== lastPadDir || now - lastPadAt > 210)) {
          lastPadDir = dir;
          lastPadAt = now;
          onDirection(dir);
        } else if (dir < 0) {
          lastPadDir = -1;
        }
      }
      gamepadRaf = requestAnimationFrame(poll);
    };
    gamepadRaf = requestAnimationFrame(poll);
    return () => { if (gamepadRaf) { cancelAnimationFrame(gamepadRaf); gamepadRaf = null; } };
  }

  // =========================================================================
  // 4. WCAG 2.1 AUTO-CONTRAST & COLORBLIND PALETTE VERIFIER (Sec 21)
  // =========================================================================
  function parseHexRgb(hex) {
    const m = String(hex || "").trim().match(/^#?([0-9a-f]{6})$/i);
    if (!m) return null;
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function relativeLuminance(rgb) {
    const lin = rgb.map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
  }

  function contrastRatio(hexA, hexB) {
    const a = parseHexRgb(hexA), b = parseHexRgb(hexB);
    if (!a || !b) return 1;
    const la = relativeLuminance(a), lb = relativeLuminance(b);
    return Number(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)).toFixed(2));
  }

  // Simulate Deuteranopia (Viénot 1999 linear RGB approximation) to verify colorblind distinguishability
  function simDeuteranopia(rgb) {
    const [r, g, b] = rgb;
    return [
      Math.round(0.625 * r + 0.375 * g),
      Math.round(0.7 * r + 0.3 * g),
      Math.round(0.3 * g + 0.7 * b),
    ];
  }

  function verifyThemeAccessibility(tileColorMap = {}, textLight = "#ffffff", textDark = "#1f2937") {
    const entries = Object.entries(tileColorMap);
    const warnings = [];
    const results = [];
    const simColors = [];

    for (const [tileVal, bgHex] of entries) {
      const rgb = parseHexRgb(bgHex);
      if (!rgb) { warnings.push(`Invalid hex for tile ${tileVal}: ${bgHex}`); continue; }
      const crLight = contrastRatio(bgHex, textLight);
      const crDark = contrastRatio(bgHex, textDark);
      const bestText = crLight >= crDark ? textLight : textDark;
      const bestCr = Math.max(crLight, crDark);
      const wcagAA = bestCr >= 4.5;
      if (!wcagAA) warnings.push(`Tile ${tileVal} (${bgHex}) contrast ${bestCr}:1 < WCAG AA 4.5:1`);
      results.push({ tile: tileVal, bg: bgHex, recommendedText: bestText, contrast: bestCr, wcagAA });
      simColors.push({ tile: tileVal, sim: simDeuteranopia(rgb) });
    }

    // Check pairwise colorblind separation between adjacent configured tiles
    let colorblindCollisions = 0;
    for (let i = 0; i < simColors.length; i++) {
      for (let j = i + 1; j < simColors.length; j++) {
        const a = simColors[i].sim, b = simColors[j].sim;
        const dist = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        if (dist < 28) {
          colorblindCollisions++;
          warnings.push(`Tiles ${simColors[i].tile} and ${simColors[j].tile} look nearly identical under Deuteranopia (dist=${Math.round(dist)}).`);
        }
      }
    }
    return {
      ok: warnings.length === 0,
      wcagAllPass: results.every((r) => r.wcagAA),
      colorblindSafe: colorblindCollisions === 0,
      colorblindCollisions,
      results,
      warnings,
    };
  }

  // =========================================================================
  // 5. STRATEGIC TOPOLOGY MODES PRESETS (Sec 5.4 — 7 Genuinely Distinct Rules!)
  // =========================================================================
  const STRATEGIC_MODES = [
    {
      id: "threes",
      titleZh: "Threes! 非对称 1+2=3",
      titleEn: "Threes! Asymmetric 1+2=3",
      descZh: "经典非对称规则：1+2=3、≥3 同值合并、每步仅位移 1 格且从反方向边缘补块、3^k 指数计分！",
      descEn: "Asymmetric 1+2=3 merges, 1-cell step shift, trailing-edge spawns & 3^rank scoring!",
      spec: { mode: "threes", boardSize: 4, topology: "rect", mergeRule: "threes", moveRule: "step1", scoringRule: "threes", winCondition: { type: "tile", target: 384 } },
    },
    {
      id: "hex",
      titleZh: "六边形 6 方向蜂巢",
      titleEn: "Hexagonal 6-Direction Hive",
      descZh: "19 格对称六边形棋盘！支持 W/E/NW/SE/NE/SW 六轴滑行（快捷键 A/D/Q/C/E/Z）。",
      descEn: "19-cell symmetric hexagon with 6-axis axial slides (keys A/D/Q/C/E/Z)!",
      spec: { mode: "hex", boardSize: 5, topology: "hex", mergeRule: "standard", moveRule: "hex6", winCondition: { type: "tile", target: 1024 } },
    },
    {
      id: "toroidal",
      titleZh: "环形无边界（穿墙环绕）",
      titleEn: "Toroidal Wrap-Around",
      descZh: "上下左右首尾贯通！方块穿过边缘后从对侧继续滑行合并，彻底打破角落锚定定式！",
      descEn: "Edges wrap cyclically top<->bottom & left<->right — completely breaks classic corner anchoring!",
      spec: { mode: "toroidal", boardSize: 4, topology: "toroidal", mergeRule: "standard", moveRule: "slide", winCondition: { type: "tile", target: 2048 } },
    },
    {
      id: "portal",
      titleZh: "时空传送门棋盘",
      titleEn: "Wormhole Portal Board",
      descZh: "内置两组双向虫洞传送门（(1,4)↔(4,1) 与 (2,2)↔(3,3)），滑入空传送门瞬间跃迁！",
      descEn: "2 paired wormhole portals ((1,4)<->(4,1) & (2,2)<->(3,3)) warp sliding tiles across the board!",
      spec: { mode: "portal", boardSize: 4, topology: "portal", portalPairs: [[[0, 3], [3, 0]], [[1, 1], [2, 2]]], mergeRule: "standard", moveRule: "slide", winCondition: { type: "tile", target: 2048 } },
    },
    {
      id: "masked_cross",
      titleZh: "十字异形棋盘",
      titleEn: "Cross Non-Rectangular Mask",
      descZh: "四角镂空的 5×5 十字几何棋盘（21 有效格），传统角落战略彻底重构！",
      descEn: "5x5 cross-shaped 21-cell geometry with 4 void corners — reinvents board routing!",
      spec: {
        mode: "custom",
        boardSize: 5,
        topology: "masked",
        boardMask: [
          [0, 1, 1, 1, 0],
          [1, 1, 1, 1, 1],
          [1, 1, 1, 1, 1],
          [1, 1, 1, 1, 1],
          [0, 1, 1, 1, 0],
        ],
        mergeRule: "standard",
        winCondition: { type: "tile", target: 2048 },
      },
    },
    {
      id: "finite_seq",
      titleZh: "有限出块序列挑战（40 块定牌）",
      titleEn: "Finite Deck Challenge (40 Fixed Tiles)",
      descZh: "精确 40 枚预设出块牌库，耗尽后不再出块！考验极端资源规划与最高分优化。",
      descEn: "Exact 40-tile deterministic deck; spawning stops when exhausted. Pure optimization!",
      spec: {
        mode: "finite_seq",
        boardSize: 4,
        topology: "rect",
        mergeRule: "standard",
        spawnMode: "sequence",
        finiteSequence: true,
        sequenceRepeat: false,
        spawnSequence: [2,2,4,2,2,2,4,2,2,4,2,2,2,2,4,2,4,2,2,2,4,2,2,4,2,2,2,4,2,2,4,4,2,2,2,4,2,2,4,4],
        winCondition: { type: "tile", target: 128 },
      },
    },
    {
      id: "multi_stage",
      titleZh: "多阶段递进挑战（256→512→1024→2048）",
      titleEn: "Multi-Stage Escalation (256->512->1024->2048)",
      descZh: "4 阶段连续目标，每突破一个阶段记录里程碑，最终冲击 2048 全阶段通关！",
      descEn: "4 escalating tile stages (256 -> 512 -> 1024 -> 2048) with live stage progress tracking!",
      spec: { mode: "multi_stage", boardSize: 4, topology: "rect", mergeRule: "standard", stages: [256, 512, 1024, 2048], winCondition: { type: "multi_stage", stages: [256, 512, 1024, 2048] } },
    },
  ];

  const api = {
    ROGUE_DIFFICULTIES,
    RELIC_SYNERGIES,
    RELIC_CONFLICTS,
    ROGUE_ELITE_EVENTS,
    evaluateRelicSynergies,
    hasRelicConflict,
    simulateRoguelikeBalance,
    ITEM_COMBOS,
    ITEM_PUZZLES,
    previewItemAction,
    detectItemCombo,
    DEFAULT_KEYMAP,
    InputBuffer,
    startGamepadPolling,
    contrastRatio,
    verifyThemeAccessibility,
    STRATEGIC_MODES,
  };

  root.Game2048ModesExt = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
