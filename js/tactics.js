/* 2048 Arena v4.0.0 — Tactics: Turn-Based Tactical Adversarial Mode (Sec 3)
 * Deterministic 2-player tactical duel built on Engine 4.0:
 *  - 24 Distinct Free-for-All Tactical Abilities across 6 Archetypes (Offense/Defense/Control/Economy/High-Tile/Counter)
 *  - 4-Card Pre-Match Deck Selection (100% Equal Competitive Access — Zero Grind / Zero Pay-to-Win)
 *  - Complete Deterministic 8-Phase Turn State Machine with Mandatory Advance Telegraphing & Counterplay Windows
 *  - Supports vs_ai (Generalized Tactics AI), Local Hotseat, Async Match & Server-Authoritative Turn REST Rooms
 *  - Full ReplayV4 Deterministic Verification & Fair First/Second-Player Energy Compensation (P1: 4 EN, P2: 5 EN)
 */
(function (root) {
  "use strict";

  const EngRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const V4Ref = () => root.Game2048EngineV4 || (typeof require === "function" ? require("./engine_v4.js") : null);

  const DECK_SIZE = 4;
  const TACTICS_PHASES = Object.freeze([
    "TURN_START",
    "RESOLVE_TELEGRAPHED",
    "PLAYER_MOVE",
    "MERGE_AND_ENERGY",
    "TACTICAL_ACTION",
    "COUNTER_AND_DEFENSE",
    "TURN_END",
    "OUTCOME_CHECK",
  ]);

  const SKILL_ARCHETYPES = Object.freeze(["offense", "defense", "control", "economy", "high_tile", "counter"]);

  // 24 Balanced, Equally Unlocked Tactical Skills (4 per Archetype)
  const TACTICS_SKILLS = Object.freeze([
    // --- OFFENSE (4) — ALL MANDATORILY TELEGRAPHED >= 1 OPPONENT TURN AHEAD ---
    { id: "off_stone_drop", archetype: "offense", telegraphed: true, cost: 4, cooldown: 4, maxUses: 4,
      nameEn: "Tectonic Monolith", nameZh: "岩块空投",
      descEn: "Telegraph: drops a 3-turn Stone blocker on opponent's edge next turn.", descZh: "预告：下回合在对手边缘空位投下持续 3 回合的石块障碍。" },
    { id: "off_frost_lock", archetype: "offense", telegraphed: true, cost: 3, cooldown: 3, maxUses: 5,
      nameEn: "Cryo Pin", nameZh: "寒冰钉锁",
      descEn: "Telegraph: locks opponent's smallest tile for 2 turns.", descZh: "预告：锁定对手棋盘最小非空方块 2 回合无法移动。" },
    { id: "off_tax_drain", archetype: "offense", telegraphed: true, cost: 3, cooldown: 3, maxUses: 5,
      nameEn: "Energy Siphon", nameZh: "战术虹吸",
      descEn: "Telegraph: drains 3 Energy from opponent upon resolution.", descZh: "预告：生效时削减对手 3 点战术能量。" },
    { id: "off_spawn_jolt", archetype: "offense", telegraphed: true, cost: 4, cooldown: 4, maxUses: 4,
      nameEn: "Core Jammer", nameZh: "中路干扰",
      descEn: "Telegraph: forces opponent's next spawn toward inner center cells.", descZh: "预告：迫使对手下一次出块优先落于棋盘中心区域。" },

    // --- DEFENSE (4) ---
    { id: "def_aegis_zone", archetype: "defense", telegraphed: false, cost: 3, cooldown: 3, maxUses: 5,
      nameEn: "Aegis Perimeter", nameZh: "神盾防区",
      descEn: "Grants 2-turn immunity against stone/lock disruptions on your board.", descZh: "为己方棋盘提供 2 回合障碍/锁定干扰免疫。" },
    { id: "def_purge_stone", archetype: "defense", telegraphed: false, cost: 3, cooldown: 3, maxUses: 5,
      nameEn: "Shatter Hammer", nameZh: "破障重锤",
      descEn: "Immediately removes 1 Stone (-1) or Locked status from your board.", descZh: "立即清除己方棋盘上 1 枚石块障碍或解除锁定状态。" },
    { id: "def_ward_barrier", archetype: "defense", telegraphed: false, cost: 3, cooldown: 3, maxUses: 5,
      nameEn: "Null Ward", nameZh: "静默结界",
      descEn: "Cancels the earliest incoming telegraphed attack targeting you.", descZh: "直接中和最早到达的一条对手预告干扰。" },
    { id: "def_emergency_clear", archetype: "defense", telegraphed: false, cost: 5, cooldown: 5, maxUses: 3,
      nameEn: "Tactical Purge", nameZh: "危机清障",
      descEn: "Removes your single smallest positive tile (<=4) to open space.", descZh: "清除己方棋盘 1 枚最小低阶方块（≤4）释放关键空位。" },

    // --- CONTROL (4) ---
    { id: "ctl_dir_seal", archetype: "control", telegraphed: true, cost: 4, cooldown: 4, maxUses: 4,
      nameEn: "Vector Lock", nameZh: "方向封锁",
      descEn: "Telegraph: forbids opponent from repeating their last direction for 1 turn.", descZh: "预告：下回合禁止对手连续使用上一步相同移动方向。" },
    { id: "ctl_delay_event", archetype: "control", telegraphed: false, cost: 3, cooldown: 3, maxUses: 5,
      nameEn: "Chrono Delay", nameZh: "时序延缓",
      descEn: "Delays all incoming enemy telegraphs targeting you by +2 turns.", descZh: "将所有针对己方的未生效预告效果延后 2 回合。" },
    { id: "ctl_tile_stash", archetype: "control", telegraphed: false, cost: 2, cooldown: 2, maxUses: 6,
      nameEn: "Pocket Vault", nameZh: "战术封存",
      descEn: "Stashes your smallest >=4 tile (<=64) into tactical Reserve (max 1).", descZh: "将己方 1 枚 4~64 方块暂存进战术储备槽（上限 1 枚）。" },
    { id: "ctl_tile_deploy", archetype: "control", telegraphed: false, cost: 1, cooldown: 1, maxUses: 6,
      nameEn: "Precision Drop", nameZh: "精准投放",
      descEn: "Deploys your stashed Reserve tile onto your first open corner/edge.", descZh: "将储备槽中的方块精准投放至己方角落/边缘空位。" },

    // --- ECONOMY (4) ---
    { id: "eco_spawn_tune", archetype: "economy", telegraphed: false, cost: 3, cooldown: 4, maxUses: 4,
      nameEn: "Forge Calibration", nameZh: "高阶出块校准",
      descEn: "Raises your 4-tile spawn rate to 40% for your next 3 moves.", descZh: "接下来 3 步己方出块为 4 的概率提升至 40%。" },
    { id: "eco_energy_surge", archetype: "economy", telegraphed: false, cost: 2, cooldown: 4, maxUses: 5,
      nameEn: "Overdrive Battery", nameZh: "超频储能",
      descEn: "Doubles Energy gained from merges on your next move (cap +6).", descZh: "下次移动合并获得的战术能量翻倍（上限 +6）。" },
    { id: "eco_pure_twos", archetype: "economy", telegraphed: false, cost: 2, cooldown: 3, maxUses: 5,
      nameEn: "Harmonic Stream", nameZh: "纯 2 稳流",
      descEn: "Guarantees 100% 2-tile spawns for your next 3 moves.", descZh: "接下来 3 步己方出块 100% 为 2，便于精准控盘。" },
    { id: "eco_score_dividend", archetype: "economy", telegraphed: false, cost: 3, cooldown: 3, maxUses: 5,
      nameEn: "Tactical Dividend", nameZh: "合并红利",
      descEn: "Next move earns +30% bonus Tactical Score on merges.", descZh: "下次移动所有合并得分额外 +30%。" },

    // --- HIGH-TILE (4) ---
    { id: "ht_catalyst", archetype: "high_tile", telegraphed: false, cost: 5, cooldown: 5, maxUses: 3,
      nameEn: "Rank Catalyst", nameZh: "阶位催化",
      descEn: "Upgrades one 4..32 tile on your board up one tier.", descZh: "将己方 1 枚 4~32 方块立即升阶翻倍。" },
    { id: "ht_corner_anchor", archetype: "high_tile", telegraphed: false, cost: 3, cooldown: 4, maxUses: 4,
      nameEn: "Citadel Anchor", nameZh: "角堡稳固",
      descEn: "Protects your max tile from locks & grants +2 Energy on >=64 merges (3 turns).", descZh: "3 回合内最大块免疫锁定，且合成 ≥64 额外 +2 能量。" },
    { id: "ht_royal_echo", archetype: "high_tile", telegraphed: false, cost: 4, cooldown: 4, maxUses: 4,
      nameEn: "Crown Echo", nameZh: "王冠共鸣",
      descEn: "Your next >=64 merge awards +250 bonus Tactical Score.", descZh: "下次合成 ≥64 方块时额外获得 +250 战术分。" },
    { id: "ht_twin_spark", archetype: "high_tile", telegraphed: false, cost: 5, cooldown: 5, maxUses: 3,
      nameEn: "Resonant Fuse", nameZh: "共振直融",
      descEn: "Instantly fuses one matching pair of tiles (<=16) anywhere on board.", descZh: "立即将己方棋盘上任意一对相同方块（≤16）直接合并。" },

    // --- COUNTER (4) ---
    { id: "cnt_reflect", archetype: "counter", telegraphed: false, cost: 4, cooldown: 4, maxUses: 3,
      nameEn: "Mirror Reversal", nameZh: "镜像反制",
      descEn: "Reflects 1 incoming enemy telegraph back onto your opponent!", descZh: "将 1 条来袭的对手预告干扰反弹给对手！" },
    { id: "cnt_absorb", archetype: "counter", telegraphed: false, cost: 3, cooldown: 4, maxUses: 4,
      nameEn: "Kinetic Siphon", nameZh: "反制吸能",
      descEn: "Cancels 1 incoming enemy telegraph and grants +3 Energy.", descZh: "反制 1 条对手预告干扰并吸收 +3 点能量。" },
    { id: "cnt_disrupt_break", archetype: "counter", telegraphed: false, cost: 5, cooldown: 5, maxUses: 3,
      nameEn: "EMP Cleanse", nameZh: "全域净化",
      descEn: "Cancels ALL pending enemy telegraphs currently targeting you.", descZh: "一次性清除当前所有针对己方的未生效预告干扰。" },
    { id: "cnt_counter_tempo", archetype: "counter", telegraphed: false, cost: 3, cooldown: 3, maxUses: 4,
      nameEn: "Tempo Riposte", nameZh: "节奏反击",
      descEn: "If an enemy telegraph targets you, skips your next tile spawn.", descZh: "若当前存在针对己方的预告干扰，下一次移动跳过出块。" },
  ]);

  const SKILL_BY_ID = Object.freeze(Object.fromEntries(TACTICS_SKILLS.map((s) => [s.id, s])));

  const STARTER_DECKS = Object.freeze([
    { id: "deck_balanced", nameEn: "Vanguard Balanced", nameZh: "全能均衡卡组", skills: ["off_frost_lock", "def_ward_barrier", "eco_spawn_tune", "cnt_absorb"] },
    { id: "deck_pressure", nameEn: "Siege Pressure", nameZh: "压制进攻卡组", skills: ["off_stone_drop", "off_tax_drain", "ctl_dir_seal", "def_purge_stone"] },
    { id: "deck_fortress", nameEn: "Aegis Counter", nameZh: "铁壁反制卡组", skills: ["def_aegis_zone", "cnt_reflect", "cnt_disrupt_break", "ht_corner_anchor"] },
    { id: "deck_forge", nameEn: "High-Tile Engine", nameZh: "高阶引擎卡组", skills: ["eco_energy_surge", "ht_catalyst", "ht_royal_echo", "def_emergency_clear"] },
  ]);

  function getGridMax(grid) {
    let m = 0;
    for (let r = 0; r < grid.length; r++) for (let c = 0; c < grid[r].length; c++) if (grid[r][c] > m) m = grid[r][c];
    return m;
  }

  function sanitizeDeck(deckIds) {
    const out = [];
    const arr = Array.isArray(deckIds) ? deckIds : STARTER_DECKS[0].skills;
    for (const id of arr) {
      if (SKILL_BY_ID[id] && !out.includes(id)) out.push(id);
      if (out.length >= DECK_SIZE) break;
    }
    for (const fb of STARTER_DECKS[0].skills) {
      if (out.length >= DECK_SIZE) break;
      if (!out.includes(fb)) out.push(fb);
    }
    return out;
  }

  function spawnTacticsTile(board, rngPool, streamKey, pState) {
    const emp = [];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) if (board.grid[r][c] === 0 && board.terrain[r][c].type !== "locked") emp.push([r, c]);
    }
    if (!emp.length) return null;
    let pool = emp;
    if (pState.centerJamTurns > 0) {
      const inner = emp.filter(([r, c]) => r >= 1 && r <= 2 && c >= 1 && c <= 2);
      if (inner.length) pool = inner;
      pState.centerJamTurns--;
    }
    const [rr, cc] = pool[Math.floor(rngPool.next(streamKey) * pool.length)];
    let p4 = 0.1;
    if (pState.pureTwosTurns > 0) { p4 = 0.0; pState.pureTwosTurns--; }
    else if (pState.spawnBoostTurns > 0) { p4 = 0.4; pState.spawnBoostTurns--; }
    const val = rngPool.next(streamKey) < p4 ? 4 : 2;
    board.grid[rr][cc] = val;
    return { r: rr, c: cc, val };
  }

  function createTacticsMatch(opts = {}) {
    const V4 = V4Ref();
    const seed = String(opts.seed || `TAC-${Date.now().toString(36).toUpperCase()}`);
    const p1Name = String(opts.p1Name || "Player 1").slice(0, 24);
    const p2Name = String(opts.p2Name || (opts.matchType === "vs_ai" ? "Tactics AI" : "Player 2")).slice(0, 24);
    const p1Deck = sanitizeDeck(opts.p1Deck);
    const p2Deck = sanitizeDeck(opts.p2Deck || STARTER_DECKS[1].skills);
    const targetTile = Math.max(64, Math.min(2048, Number(opts.targetTile || 512)));
    const maxTurnsPerPlayer = Math.max(10, Math.min(80, Number(opts.maxTurnsPerPlayer || 35)));

    const mkPlayerMeta = (idx, name, deck, initEnergy) => ({
      index: idx,
      name,
      deck,
      energy: initEnergy, // P1 starts at 4 EN, P2 starts at 5 EN (first-mover compensation)
      maxEnergy: 16,
      cooldowns: {},
      uses: {},
      reserveTile: 0,
      lastDir: -1,
      forbiddenDir: -1,
      aegisTurns: 0,
      spawnBoostTurns: 0,
      pureTwosTurns: 0,
      energyDoubleNext: false,
      scoreDivNext: false,
      cornerAnchorTurns: 0,
      royalEchoReady: false,
      skipNextSpawn: false,
      centerJamTurns: 0,
      stoneTTLs: {}, // "r,c" -> remaining turns
      lockedTTLs: {}, // "r,c" -> remaining turns
      skillsCast: 0,
      countersLanded: 0,
    });

    const st = V4.createUniversalState({
      mode: "tactics",
      masterSeed: seed,
      boards: [
        { id: "p1_board", label: p1Name, role: "player1", rows: 4, cols: 4, goalTile: targetTile, ruleSpec: { mode: "normal", boardSize: 4 } },
        { id: "p2_board", label: p2Name, role: "player2", rows: 4, cols: 4, goalTile: targetTile, ruleSpec: { mode: "normal", boardSize: 4 } },
      ],
      resources: { energy: 4, maxEnergy: 16, ap: maxTurnsPerPlayer * 2, maxAp: maxTurnsPerPlayer * 2 },
      adversarial: { p1: p1Name, p2: p2Name },
      extra: {
        matchType: String(opts.matchType || "vs_ai"), // vs_ai | hotseat | async | online_room
        targetTile,
        maxHalfTurns: maxTurnsPerPlayer * 2,
        players: [mkPlayerMeta(0, p1Name, p1Deck, 4), mkPlayerMeta(1, p2Name, p2Deck, 5)],
        actionUsedThisTurn: false,
        moveDoneThisTurn: false,
        combatLog: [],
      },
    });

    // Deterministic mirrored opening spawns so both players start on identical fair boards!
    const initG = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (let k = 0; k < 2; k++) {
      const emp = [];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (initG[r][c] === 0) emp.push([r, c]);
      const [rr, cc] = emp[Math.floor(st.rngPool.next("spawn") * emp.length)];
      initG[rr][cc] = st.rngPool.next("spawn") < 0.1 ? 4 : 2;
    }
    st.boards[0].grid = initG.map((r) => r.slice());
    st.boards[1].grid = initG.map((r) => r.slice());

    st.adversarial.phase = "PLAYER_MOVE";
    st.replay = V4.createReplayV4(st, { mode: `tactics:${st.extra.matchType}`, masterSeed: seed });
    return st;
  }

  function resolveTelegraphedForPlayer(state, targetIdx) {
    const adv = state.adversarial;
    const pTarget = state.extra.players[targetIdx];
    const bTarget = state.boards[targetIdx];
    const resolved = [];

    for (let i = adv.telegraphed.length - 1; i >= 0; i--) {
      const tg = adv.telegraphed[i];
      if (tg.targetPlayer !== targetIdx || tg.resolvesOnHalfTurn > state.turn) continue;
      adv.telegraphed.splice(i, 1);
      if (tg.countered) continue;

      if (tg.skillId === "off_stone_drop") {
        if (pTarget.aegisTurns > 0) {
          resolved.push({ skillId: tg.skillId, blockedBy: "aegis" });
        } else {
          const edges = [];
          for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
            if ((r === 0 || r === 3 || c === 0 || c === 3) && bTarget.grid[r][c] === 0) edges.push([r, c]);
          }
          if (edges.length) {
            const [sr, sc] = edges[Math.floor(state.rngPool.next("tactics") * edges.length)];
            bTarget.grid[sr][sc] = -1;
            pTarget.stoneTTLs[`${sr},${sc}`] = 3;
            resolved.push({ skillId: tg.skillId, placedAt: [sr, sc] });
          }
        }
      } else if (tg.skillId === "off_frost_lock") {
        if (pTarget.aegisTurns > 0) {
          resolved.push({ skillId: tg.skillId, blockedBy: "aegis" });
        } else {
          const mx = getGridMax(bTarget.grid);
          let pick = null, minV = Infinity;
          for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
            const v = bTarget.grid[r][c];
            if (v > 0 && !(pTarget.cornerAnchorTurns > 0 && v === mx) && v < minV) {
              minV = v; pick = [r, c];
            }
          }
          if (pick) {
            bTarget.terrain[pick[0]][pick[1]] = { type: "locked", ttl: 2 };
            pTarget.lockedTTLs[`${pick[0]},${pick[1]}`] = 2;
            resolved.push({ skillId: tg.skillId, lockedAt: pick });
          }
        }
      } else if (tg.skillId === "off_tax_drain") {
        const lost = Math.min(3, pTarget.energy);
        pTarget.energy -= lost;
        resolved.push({ skillId: tg.skillId, energyLost: lost });
      } else if (tg.skillId === "off_spawn_jolt") {
        pTarget.centerJamTurns += 2;
        resolved.push({ skillId: tg.skillId, centerJamTurns: 2 });
      } else if (tg.skillId === "ctl_dir_seal") {
        pTarget.forbiddenDir = pTarget.lastDir;
        resolved.push({ skillId: tg.skillId, forbiddenDir: pTarget.forbiddenDir });
      }
    }
    if (resolved.length) state.extra.combatLog.push({ turn: state.turn, player: targetIdx, event: "telegraph_resolved", resolved });
    return resolved;
  }

  function tickPlayerBoardHazards(state, pIdx) {
    const p = state.extra.players[pIdx];
    const b = state.boards[pIdx];
    for (const k of Object.keys(p.cooldowns)) {
      if (p.cooldowns[k] > 0) p.cooldowns[k]--;
      if (p.cooldowns[k] <= 0) delete p.cooldowns[k];
    }
    if (p.aegisTurns > 0) p.aegisTurns--;
    if (p.cornerAnchorTurns > 0) p.cornerAnchorTurns--;
    p.forbiddenDir = -1;
    for (const key of Object.keys(p.stoneTTLs)) {
      p.stoneTTLs[key]--;
      if (p.stoneTTLs[key] <= 0) {
        const [r, c] = key.split(",").map(Number);
        if (b.grid[r][c] === -1) b.grid[r][c] = 0;
        delete p.stoneTTLs[key];
      }
    }
    for (const key of Object.keys(p.lockedTTLs)) {
      p.lockedTTLs[key]--;
      if (p.lockedTTLs[key] <= 0) {
        const [r, c] = key.split(",").map(Number);
        if (b.terrain[r][c].type === "locked") b.terrain[r][c] = { type: "normal" };
        delete p.lockedTTLs[key];
      }
    }
  }

  function moveTacticsBoard(board, dir) {
    const Eng = EngRef();
    // Temporarily mask locked cells as -1 blockers during slide, then restore values cleanly!
    const lockedBackup = [];
    const work = board.grid.map((r) => r.slice());
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        if (board.terrain[r][c].type === "locked" && work[r][c] > 0) {
          lockedBackup.push([r, c, work[r][c]]);
          work[r][c] = -1;
        }
      }
    }
    const mv = Eng.applyMove(work, dir, { mode: "normal", boardSize: 4 });
    for (const [r, c, v] of lockedBackup) mv.grid[r][c] = v;
    return mv;
  }

  function hasAnyTacticsMove(board, forbiddenDir = -1) {
    for (let d = 0; d < 4; d++) {
      if (d === forbiddenDir) continue;
      if (moveTacticsBoard(board, d).moved) return true;
    }
    // If forbiddenDir is the ONLY legal move, never cause an unfair deadlock — allow it!
    if (forbiddenDir >= 0 && moveTacticsBoard(board, forbiddenDir).moved) return true;
    return false;
  }

  function checkTacticsOutcome(state) {
    const adv = state.adversarial;
    if (state.status !== "active") return { over: true, winner: adv.winner, reason: adv.winReason };
    const m0 = getGridMax(state.boards[0].grid);
    const m1 = getGridMax(state.boards[1].grid);
    const target = state.extra.targetTile;

    if (m0 >= target || m1 >= target) {
      adv.winner = m0 >= target && m1 >= target ? (state.boards[0].score >= state.boards[1].score ? 0 : 1) : (m0 >= target ? 0 : 1);
      adv.winReason = "target_tile_reached";
      state.status = "won";
      state.outcomeReason = adv.winReason;
      return { over: true, winner: adv.winner, reason: adv.winReason };
    }

    const p0Alive = hasAnyTacticsMove(state.boards[0], state.extra.players[0].forbiddenDir);
    const p1Alive = hasAnyTacticsMove(state.boards[1], state.extra.players[1].forbiddenDir);
    if (!p0Alive || !p1Alive) {
      adv.winner = !p0Alive && !p1Alive ? 2 : (!p0Alive ? 1 : 0);
      adv.winReason = "opponent_deadlock_ko";
      state.status = "won";
      state.outcomeReason = adv.winReason;
      return { over: true, winner: adv.winner, reason: adv.winReason };
    }

    if (state.turn >= state.extra.maxHalfTurns) {
      const s0 = state.boards[0].score, s1 = state.boards[1].score;
      adv.winner = s0 > s1 ? 0 : (s1 > s0 ? 1 : 2);
      adv.winReason = "turn_limit_score";
      state.status = adv.winner === 2 ? "draw" : "won";
      state.outcomeReason = adv.winReason;
      return { over: true, winner: adv.winner, reason: adv.winReason };
    }
    return { over: false, winner: -1, reason: "" };
  }

  function canCastTacticsSkill(state, playerIdx, skillId) {
    if (!state || state.status !== "active") return { ok: false, reason: "MATCH_ENDED" };
    if (state.adversarial.activePlayer !== playerIdx) return { ok: false, reason: "NOT_YOUR_TURN" };
    const p = state.extra.players[playerIdx];
    const sk = SKILL_BY_ID[skillId];
    if (!sk) return { ok: false, reason: "UNKNOWN_SKILL" };
    if (!p.deck.includes(skillId)) return { ok: false, reason: "NOT_IN_DECK" };
    if (state.extra.actionUsedThisTurn) return { ok: false, reason: "MAX_ONE_SKILL_PER_TURN" };
    if ((p.cooldowns[skillId] || 0) > 0) return { ok: false, reason: `ON_COOLDOWN:${p.cooldowns[skillId]}` };
    if ((p.uses[skillId] || 0) >= sk.maxUses) return { ok: false, reason: "MAX_USES_EXCEEDED" };
    if (p.energy < sk.cost) return { ok: false, reason: `INSUFFICIENT_ENERGY:${sk.cost}` };

    const incoming = state.adversarial.telegraphed.filter((t) => t.targetPlayer === playerIdx && !t.countered);
    if ((skillId === "def_ward_barrier" || skillId === "cnt_reflect" || skillId === "cnt_absorb" || skillId === "cnt_disrupt_break" || skillId === "cnt_counter_tempo" || skillId === "ctl_delay_event") && !incoming.length) {
      return { ok: false, reason: "NO_INCOMING_TELEGRAPH" };
    }
    if (skillId === "ctl_tile_stash" && p.reserveTile > 0) return { ok: false, reason: "RESERVE_OCCUPIED" };
    if (skillId === "ctl_tile_deploy" && p.reserveTile === 0) return { ok: false, reason: "RESERVE_EMPTY" };
    return { ok: true, skill: sk };
  }

  /**
   * Core Deterministic Tactics Action Executor:
   *  - { type: "move", player, dir }
   *  - { type: "cast_skill", player, skillId }
   *  - { type: "end_turn", player }
   *  (Also supports compound convenience { type: "turn", player, dir, skillId? } for fast play & AI!)
   */
  function applyTacticsActionPure(state, action) {
    if (!state || state.status !== "active" || !action) return { ok: false, reason: "INVALID_STATE" };
    const adv = state.adversarial;
    const pIdx = Number(action.player ?? adv.activePlayer);
    if (pIdx !== adv.activePlayer) return { ok: false, reason: "OUT_OF_TURN" };
    const oppIdx = 1 - pIdx;
    const p = state.extra.players[pIdx];
    const b = state.boards[pIdx];

    if (action.type === "turn") {
      // Optionally cast a counter/defense BEFORE moving, or cast offense AFTER moving, then end turn cleanly
      let skillRes = null;
      const sk = action.skillId ? SKILL_BY_ID[action.skillId] : null;
      const preMoveSkill = sk && (sk.archetype === "counter" || sk.archetype === "defense" || sk.archetype === "economy");
      if (preMoveSkill) {
        skillRes = applyTacticsActionPure(state, { type: "cast_skill", player: pIdx, skillId: action.skillId });
      }
      const mvRes = applyTacticsActionPure(state, { type: "move", player: pIdx, dir: action.dir });
      if (!mvRes.ok) return mvRes;
      if (sk && !preMoveSkill && state.status === "active") {
        skillRes = applyTacticsActionPure(state, { type: "cast_skill", player: pIdx, skillId: action.skillId });
      }
      const endRes = state.status === "active" ? applyTacticsActionPure(state, { type: "end_turn", player: pIdx }) : { ok: true, outcome: checkTacticsOutcome(state) };
      return { ok: true, type: "turn", move: mvRes, skill: skillRes, end: endRes };
    }

    if (action.type === "move") {
      if (state.extra.moveDoneThisTurn) return { ok: false, reason: "ALREADY_MOVED_THIS_TURN" };
      const dir = Math.floor(Number(action.dir));
      if (dir < 0 || dir > 3) return { ok: false, reason: "INVALID_DIR" };
      // Only enforce forbiddenDir if another direction is legal (never causes unfair forced loss)
      if (dir === p.forbiddenDir && [0, 1, 2, 3].some((d) => d !== p.forbiddenDir && moveTacticsBoard(b, d).moved)) {
        return { ok: false, reason: "DIRECTION_SEALED" };
      }
      const mv = moveTacticsBoard(b, dir);
      if (!mv.moved) return { ok: false, reason: "ILLEGAL_MOVE" };

      adv.phase = "MERGE_AND_ENERGY";
      b.grid = mv.grid;
      b.moves++;
      p.lastDir = dir;
      let gained = Number(mv.gained || 0);
      if (p.scoreDivNext) { gained = Math.round(gained * 1.3); p.scoreDivNext = false; }
      if (p.royalEchoReady && mv.maxMerged >= 64) { gained += 250; p.royalEchoReady = false; }
      b.score += gained;

      let enGain = Math.min(3, Number(mv.merges || 0)) + (mv.maxMerged >= 64 ? 1 : 0);
      if (p.cornerAnchorTurns > 0 && mv.maxMerged >= 64) enGain += 2;
      if (p.energyDoubleNext) { enGain = Math.min(6, enGain * 2); p.energyDoubleNext = false; }
      p.energy = Math.min(p.maxEnergy, p.energy + enGain);

      let spawn = null;
      if (p.skipNextSpawn) {
        p.skipNextSpawn = false;
      } else {
        spawn = spawnTacticsTile(b, state.rngPool, `spawn_p${pIdx}`, p);
      }

      state.extra.moveDoneThisTurn = true;
      adv.phase = "TACTICAL_ACTION";
      const out = checkTacticsOutcome(state);
      return { ok: true, type: "move", gained, merges: mv.merges, energyGained: enGain, spawn, outcome: out };
    }

    if (action.type === "cast_skill") {
      const chk = canCastTacticsSkill(state, pIdx, action.skillId);
      if (!chk.ok) return chk;
      const sk = chk.skill;
      p.energy -= sk.cost;
      p.cooldowns[sk.id] = sk.cooldown;
      p.uses[sk.id] = (p.uses[sk.id] || 0) + 1;
      p.skillsCast++;
      state.extra.actionUsedThisTurn = true;

      let detail = {};
      if (sk.telegraphed) {
        // Mandatory telegraph >= 1 full opponent turn ahead (resolves on opponent's NEXT turn start after their counter window!)
        const tgObj = {
          id: `tg_${state.turn}_${sk.id}`,
          fromPlayer: pIdx,
          targetPlayer: oppIdx,
          skillId: sk.id,
          resolvesOnHalfTurn: state.turn + 2,
          countered: false,
        };
        adv.telegraphed.push(tgObj);
        detail = { telegraphed: tgObj };
      } else if (sk.id === "def_aegis_zone") {
        p.aegisTurns = Math.max(p.aegisTurns, 2);
      } else if (sk.id === "def_purge_stone") {
        let cleared = false;
        for (let r = 0; r < 4 && !cleared; r++) for (let c = 0; c < 4 && !cleared; c++) {
          if (b.grid[r][c] === -1) { b.grid[r][c] = 0; delete p.stoneTTLs[`${r},${c}`]; cleared = true; }
          else if (b.terrain[r][c].type === "locked") { b.terrain[r][c] = { type: "normal" }; delete p.lockedTTLs[`${r},${c}`]; cleared = true; }
        }
        detail = { cleared };
      } else if (sk.id === "def_ward_barrier" || sk.id === "cnt_absorb") {
        const tg = adv.telegraphed.find((t) => t.targetPlayer === pIdx && !t.countered);
        if (tg) {
          tg.countered = true;
          p.countersLanded++;
          if (sk.id === "cnt_absorb") p.energy = Math.min(p.maxEnergy, p.energy + 3);
          detail = { cancelled: tg.skillId };
        }
      } else if (sk.id === "cnt_reflect") {
        const tg = adv.telegraphed.find((t) => t.targetPlayer === pIdx && !t.countered);
        if (tg) {
          tg.targetPlayer = oppIdx;
          tg.fromPlayer = pIdx;
          tg.resolvesOnHalfTurn = state.turn + 2;
          p.countersLanded++;
          detail = { reflected: tg.skillId };
        }
      } else if (sk.id === "cnt_disrupt_break") {
        let cnt = 0;
        for (const tg of adv.telegraphed) {
          if (tg.targetPlayer === pIdx && !tg.countered) { tg.countered = true; cnt++; }
        }
        p.countersLanded += cnt;
        detail = { cleansed: cnt };
      } else if (sk.id === "cnt_counter_tempo") {
        p.skipNextSpawn = true;
        p.countersLanded++;
      } else if (sk.id === "def_emergency_clear") {
        let pick = null, minV = 5;
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
          if (b.grid[r][c] > 0 && b.grid[r][c] < minV) { minV = b.grid[r][c]; pick = [r, c]; }
        }
        if (pick) { b.grid[pick[0]][pick[1]] = 0; detail = { clearedCell: pick, val: minV }; }
      } else if (sk.id === "ctl_delay_event") {
        let delayed = 0;
        for (const tg of adv.telegraphed) {
          if (tg.targetPlayer === pIdx && !tg.countered) { tg.resolvesOnHalfTurn += 2; delayed++; }
        }
        detail = { delayed };
      } else if (sk.id === "ctl_tile_stash") {
        let pick = null, minV = 65;
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
          if (b.grid[r][c] >= 4 && b.grid[r][c] < minV) { minV = b.grid[r][c]; pick = [r, c]; }
        }
        if (pick) { p.reserveTile = minV; b.grid[pick[0]][pick[1]] = 0; detail = { stashed: minV }; }
      } else if (sk.id === "ctl_tile_deploy") {
        const order = [[0, 0], [0, 3], [3, 0], [3, 3]];
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) order.push([r, c]);
        for (const [r, c] of order) {
          if (b.grid[r][c] === 0 && b.terrain[r][c].type !== "locked") {
            b.grid[r][c] = p.reserveTile;
            detail = { deployed: p.reserveTile, at: [r, c] };
            p.reserveTile = 0;
            break;
          }
        }
      } else if (sk.id === "eco_spawn_tune") { p.spawnBoostTurns += 3; }
      else if (sk.id === "eco_energy_surge") { p.energyDoubleNext = true; }
      else if (sk.id === "eco_pure_twos") { p.pureTwosTurns += 3; }
      else if (sk.id === "eco_score_dividend") { p.scoreDivNext = true; }
      else if (sk.id === "ht_catalyst") {
        let pick = null, minV = 33;
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
          if (b.grid[r][c] >= 4 && b.grid[r][c] < minV) { minV = b.grid[r][c]; pick = [r, c]; }
        }
        if (pick) { b.grid[pick[0]][pick[1]] = minV * 2; detail = { upgradedTo: minV * 2 }; }
      } else if (sk.id === "ht_corner_anchor") { p.cornerAnchorTurns = Math.max(p.cornerAnchorTurns, 3); }
      else if (sk.id === "ht_royal_echo") { p.royalEchoReady = true; }
      else if (sk.id === "ht_twin_spark") {
        const pos = new Map();
        let fused = 0;
        for (let r = 0; r < 4 && !fused; r++) for (let c = 0; c < 4 && !fused; c++) {
          const v = b.grid[r][c];
          if (v > 0 && v <= 16) {
            if (pos.has(v)) {
              const [pr, pc] = pos.get(v);
              b.grid[pr][pc] = v * 2; b.grid[r][c] = 0; b.score += v * 2; fused = v * 2;
            } else pos.set(v, [r, c]);
          }
        }
        detail = { fused };
      }

      state.extra.combatLog.push({ turn: state.turn, player: pIdx, event: "skill_cast", skillId: sk.id, detail });
      return { ok: true, type: "cast_skill", skillId: sk.id, detail };
    }

    if (action.type === "end_turn") {
      if (!state.extra.moveDoneThisTurn) return { ok: false, reason: "MUST_MOVE_BEFORE_END_TURN" };
      adv.phase = "TURN_END";
      tickPlayerBoardHazards(state, pIdx);
      state.turn++;
      adv.turnNumber = Math.floor(state.turn / 2) + 1;
      adv.activePlayer = oppIdx;
      state.extra.moveDoneThisTurn = false;
      state.extra.actionUsedThisTurn = false;

      // Turn Start + Resolve any telegraphed attacks maturing on the incoming player's turn
      adv.phase = "RESOLVE_TELEGRAPHED";
      const resolved = resolveTelegraphedForPlayer(state, oppIdx);
      adv.phase = "OUTCOME_CHECK";
      const outcome = checkTacticsOutcome(state);
      if (!outcome.over) adv.phase = "PLAYER_MOVE";
      return { ok: true, type: "end_turn", nextPlayer: oppIdx, resolved, outcome };
    }

    return { ok: false, reason: "UNSUPPORTED_TACTICS_ACTION" };
  }

  function stepTactics(state, action) {
    const V4 = V4Ref();
    const prevSnap = V4.snapshotState(state);
    const res = applyTacticsActionPure(state, action);
    if (res.ok && state.replay) {
      V4.appendReplayAction(state.replay, action, prevSnap, V4.snapshotState(state));
    }
    return res;
  }

  function verifyTacticsReplay(replay) {
    const V4 = V4Ref();
    return V4.verifyReplayV4(replay, (st, act) => applyTacticsActionPure(st, act));
  }

  // =========================================================================
  // GENERALIZED TACTICS AI (Models Energy, Counterplay, Hazards & Board Health)
  // =========================================================================
  function chooseTacticsAiTurn(state, playerIdx = null) {
    if (!state || state.status !== "active") return { ok: false, action: null, nodes: 0 };
    const pIdx = playerIdx === null ? state.adversarial.activePlayer : playerIdx;
    const p = state.extra.players[pIdx];
    const b = state.boards[pIdx];
    let nodes = 0;

    // 1. Choose best directional move considering hazards & locked cells
    let bestDir = -1, bestVal = -Infinity;
    for (let d = 0; d < 4; d++) {
      if (d === p.forbiddenDir && [0, 1, 2, 3].some((x) => x !== p.forbiddenDir && moveTacticsBoard(b, x).moved)) continue;
      nodes++;
      const mv = moveTacticsBoard(b, d);
      if (!mv.moved) continue;
      const emp = mv.grid.flat().filter((v) => v === 0).length;
      const maxT = getGridMax(mv.grid);
      const inCorner = mv.grid[0][0] === maxT || mv.grid[0][3] === maxT || mv.grid[3][0] === maxT || mv.grid[3][3] === maxT;
      const val = mv.gained * 2.2 + mv.merges * 55 + emp * 65 + (inCorner ? maxT * 0.9 : 0);
      if (val > bestVal) { bestVal = val; bestDir = d; }
    }
    if (bestDir < 0) return { ok: false, action: null, nodes };

    // 2. Choose high-value tactical skill (counter incoming threat -> purge hazard -> offense -> economy)
    let chosenSkill = null;
    const incoming = state.adversarial.telegraphed.filter((t) => t.targetPlayer === pIdx && !t.countered);
    const hasHazard = b.grid.flat().some((v) => v === -1) || b.terrain.flat().some((t) => t.type === "locked");
    const priorities = incoming.length
      ? ["cnt_reflect", "cnt_absorb", "def_ward_barrier", "cnt_disrupt_break", "ctl_delay_event", "cnt_counter_tempo"]
      : (hasHazard ? ["def_purge_stone", "def_aegis_zone"] : ["ht_catalyst", "off_stone_drop", "off_frost_lock", "off_tax_drain", "ctl_dir_seal", "eco_spawn_tune", "eco_energy_surge", "ht_royal_echo"]);

    for (const sid of priorities) {
      nodes++;
      if (canCastTacticsSkill(state, pIdx, sid).ok) { chosenSkill = sid; break; }
    }

    return {
      ok: true,
      action: { type: "turn", player: pIdx, dir: bestDir, skillId: chosenSkill },
      nodes,
      backend: "generalized_tactics_ai",
    };
  }

  /**
   * Non-spoiling Spectator Snapshot for Tactics (Sec 8.2):
   * Hides unconsumed RNG streams and live AI recommendations while exposing boards, scores, energy & telegraphed intents.
   */
  function buildPublicSpectatorView(state) {
    if (!state) return null;
    return {
      turn: state.turn,
      turnNumber: state.adversarial?.turnNumber || 1,
      activePlayer: state.adversarial?.activePlayer ?? 0,
      phase: state.adversarial?.phase || "PLAYER_MOVE",
      status: state.status,
      winner: state.adversarial?.winner ?? -1,
      winReason: state.adversarial?.winReason || "",
      boards: state.boards.map((b, i) => ({
        name: state.extra.players[i].name,
        score: b.score,
        moves: b.moves,
        maxTile: getGridMax(b.grid),
        energy: state.extra.players[i].energy,
        deck: state.extra.players[i].deck.slice(),
        grid: b.grid.map((r) => r.slice()),
      })),
      telegraphed: (state.adversarial?.telegraphed || []).filter((t) => !t.countered).map((t) => ({
        fromPlayer: t.fromPlayer,
        targetPlayer: t.targetPlayer,
        skillId: t.skillId,
        resolvesOnHalfTurn: t.resolvesOnHalfTurn,
      })),
    };
  }

  const api = {
    DECK_SIZE,
    TACTICS_PHASES,
    SKILL_ARCHETYPES,
    TACTICS_SKILLS,
    SKILL_BY_ID,
    STARTER_DECKS,
    sanitizeDeck,
    createTacticsMatch,
    canCastTacticsSkill,
    stepTactics,
    applyTacticsActionPure,
    verifyTacticsReplay,
    chooseTacticsAiTurn,
    buildPublicSpectatorView,
  };

  root.Game2048Tactics = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
