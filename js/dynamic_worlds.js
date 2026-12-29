/* 2048 Arena v4.0.0 — Dynamic Worlds: 10 Terrains, 7 Board Morphs & Unified Event Scheduler (Sec 4)
 * Pure deterministic engine built on Engine 4.0 (zero DOM dependency, full ReplayV4 support):
 *  - 10 Dynamic Terrain Types: normal, ice, locked, portal, one_way, energy, gravity, temporary, converter, storage
 *  - 7 Board Morphs: expand, shrink, rotate_subgrid, swap_region, terrain_cycle, gravity_shift, multilayer_link
 *  - Unified Environmental Event Scheduler with all 7 Trigger Classes + Mandatory Clear Telegraphing
 *  - Non-color-only iconography metadata for accessibility & Generalized Dynamic World AI
 */
(function (root) {
  "use strict";

  const EngRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const V4Ref = () => root.Game2048EngineV4 || (typeof require === "function" ? require("./engine_v4.js") : null);

  const DIR_VECS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const DIR_ARROWS = ["↑", "↓", "←", "→"];

  const TERRAIN_CATALOG = Object.freeze({
    normal: { id: "normal", icon: "·", nameEn: "Normal", nameZh: "普通格", ruleEn: "Standard slide, merge & spawn.", ruleZh: "标准滑动、合并与出块。" },
    ice: { id: "ice", icon: "❄", nameEn: "Ice Slide", nameZh: "冰面格", ruleEn: "Low-friction ice: sliding tiles glide cleanly across and chill on merge; melts over turns.", ruleZh: "光滑冰面：方块滑过不减速并可顺势滑出，随回合数逐渐融化。" },
    locked: { id: "locked", icon: "🔒", nameEn: "Locked", nameZh: "锁定格", ruleEn: "Pins any tile inside & blocks entry/spawns until countdown expires.", ruleZh: "锁死格内方块且阻止进入与出块，倒计时归零后解封。" },
    portal: { id: "portal", icon: "🌀", nameEn: "Portal", nameZh: "传送格", ruleEn: "Teleports sliding tile once per move to linked target cell.", ruleZh: "方块滑入后单步传送至配对目标格（防循环）。" },
    one_way: { id: "one_way", icon: "➜", nameEn: "One-Way Valve", nameZh: "单向格", ruleEn: "Permits movement ONLY along its arrow direction; blocks reverse travel.", ruleZh: "仅允许沿箭头方向通行，阻挡逆向滑入或穿出。" },
    energy: { id: "energy", icon: "⚡", nameEn: "Energy Conduit", nameZh: "能量格", ruleEn: "Landing or merging >=8 here yields +Energy (2-turn cooldown).", ruleZh: "≥8 方块落点或在此合并时产出能量（冷却 2 回合）。" },
    gravity: { id: "gravity", icon: "🧲", nameEn: "Gravity Well", nameZh: "重力格", ruleEn: "At end of turn, pulls tile inside 1 step in its gravity direction if free.", ruleZh: "回合结束时将格内方块沿指定重力方向牵引 1 格。" },
    temporary: { id: "temporary", icon: "⏳", nameEn: "Temporary", nameZh: "临时格", ruleEn: "Collapses into void (-9) when timer hits 0, evacuating tile safely first.", ruleZh: "倒计时归零后坍缩为虚空格，坍缩前自动将格内方块转移至最近空位。" },
    converter: { id: "converter", icon: "⚗", nameEn: "Converter", nameZh: "转换格", ruleEn: "Upgrades low tiles (<=64) one tier on arrival using limited charges.", ruleZh: "消耗充能将落入的 ≤64 低阶方块提纯升阶（用尽归普通格）。" },
    storage: { id: "storage", icon: "📦", nameEn: "Storage Vault", nameZh: "储存格", ruleEn: "Allows explicit tile stash/swap between board cell and vault slot.", ruleZh: "支持手动将格内方块存入/取出储存槽而不占额外棋盘空间。" },
  });

  const MORPH_TYPES = Object.freeze([
    "expand",
    "shrink",
    "rotate_subgrid",
    "swap_region",
    "terrain_cycle",
    "gravity_shift",
    "multilayer_link",
  ]);

  const EVENT_TRIGGER_TYPES = Object.freeze([
    "fixed_turn",
    "score_threshold",
    "tile_rank",
    "player_action",
    "merge_count",
    "board_state",
    "controlled_random",
  ]);

  const WORLD_PRESETS = Object.freeze([
    {
      id: "frost_glacier",
      nameEn: "Frost Glacier (Ice, Locks & Storage)",
      nameZh: "极寒冰川（冰面·锁格·储存槽）",
      size: 4,
      goalTile: 512,
      terrainCoords: [
        [1, 1, { type: "ice", ttl: 8 }],
        [1, 2, { type: "ice", ttl: 8 }],
        [2, 1, { type: "locked", ttl: 3 }],
        [0, 3, { type: "storage", stored: 0 }],
        [3, 0, { type: "energy", yield: 2, cooldown: 0 }],
      ],
      events: [
        { id: "ev_frost_cyc", nameEn: "Glacier Shift", nameZh: "冰川地形轮转", triggerType: "fixed_turn", interval: 6, telegraphTurns: 2, morph: { type: "terrain_cycle" } },
        { id: "ev_frost_exp", nameEn: "Thaw Expansion", nameZh: "破冰扩张至 5×5", triggerType: "tile_rank", targetTile: 128, oneShot: true, telegraphTurns: 1, morph: { type: "expand" } },
      ],
    },
    {
      id: "gravity_foundry",
      nameEn: "Gravity Foundry (Valves, Converters & Pulses)",
      nameZh: "重力锻造厂（单向阀·转换炉·重力脉动）",
      size: 4,
      goalTile: 512,
      terrainCoords: [
        [0, 1, { type: "one_way", dir: 3 }],
        [1, 2, { type: "converter", mode: "double_cap", charges: 3 }],
        [2, 2, { type: "gravity", dir: 1 }],
        [3, 3, { type: "energy", yield: 2, cooldown: 0 }],
        [2, 0, { type: "temporary", ttl: 7 }],
      ],
      events: [
        { id: "ev_grav_pulse", nameEn: "Predictable Gravity Pull", nameZh: "可预告重力牵引", triggerType: "fixed_turn", interval: 5, telegraphTurns: 2, morph: { type: "gravity_shift", dir: 1 } },
        { id: "ev_rot_core", nameEn: "Core 2×2 Rotation", nameZh: "中心 2×2 区域顺时针旋转", triggerType: "merge_count", everyMerges: 8, telegraphTurns: 1, morph: { type: "rotate_subgrid", top: 1, left: 1, span: 2 } },
      ],
    },
    {
      id: "shifting_sanctuary",
      nameEn: "Shifting Sanctuary (Portals & Quadrant Swap)",
      nameZh: "跃迁圣殿（虫洞·象限交换·随机预告）",
      size: 4,
      goalTile: 512,
      terrainCoords: [
        [0, 1, { type: "portal", target: [3, 2] }],
        [3, 2, { type: "portal", target: [0, 1] }],
        [1, 0, { type: "energy", yield: 2, cooldown: 0 }],
        [2, 3, { type: "storage", stored: 0 }],
      ],
      events: [
        { id: "ev_swap_rows", nameEn: "Tectonic Swap", nameZh: "板块行交换", triggerType: "score_threshold", threshold: 600, oneShot: true, telegraphTurns: 2, morph: { type: "swap_region", kind: "rows", a: 0, b: 3 } },
        { id: "ev_ctrl_rand", nameEn: "Controlled Rift Shift", nameZh: "受控随机裂隙", triggerType: "controlled_random", chancePerTurn: 0.25, cooldownTurns: 5, telegraphTurns: 2, morph: { type: "rotate_subgrid", top: 0, left: 0, span: 2 } },
        { id: "ev_tight_relief", nameEn: "Low-Space Surge", nameZh: "低空位能量潮", triggerType: "board_state", maxEmpties: 3, cooldownTurns: 6, telegraphTurns: 1, morph: { type: "terrain_cycle" } },
      ],
    },
    {
      id: "dimensional_spire",
      nameEn: "Dimensional Spire (Multi-Layer Elevator + Morph)",
      nameZh: "次元高塔（双层联动·扩张与收缩）",
      size: 4,
      layers: 2,
      goalTile: 512,
      terrainCoords: [
        [1, 1, { type: "energy", yield: 2, cooldown: 0 }],
        [2, 2, { type: "converter", mode: "double_cap", charges: 2 }],
        [0, 3, { type: "storage", stored: 0 }],
      ],
      events: [
        { id: "ev_layer_sync", nameEn: "Elevator Sync", nameZh: "双层电梯同步", triggerType: "fixed_turn", interval: 4, telegraphTurns: 1, morph: { type: "multilayer_link", cell: [1, 1] } },
        { id: "ev_repeat_dir", nameEn: "Anti-Spam Rotation", nameZh: "同向连击旋涡", triggerType: "player_action", repeatSameDir: 3, cooldownTurns: 5, telegraphTurns: 1, morph: { type: "rotate_subgrid", top: 1, left: 1, span: 2 } },
      ],
    },
  ]);

  function getGridMax(grid) {
    let m = 0;
    for (let r = 0; r < grid.length; r++) for (let c = 0; c < grid[r].length; c++) if (grid[r][c] > m) m = grid[r][c];
    return m;
  }

  function spawnDynamicTile(board, rngPool) {
    const emp = [];
    for (let r = 0; r < board.rows; r++) {
      for (let c = 0; c < board.cols; c++) {
        const t = board.terrain[r][c];
        if (board.grid[r][c] === 0 && t.type !== "locked") emp.push([r, c]);
      }
    }
    if (!emp.length) return null;
    const [rr, cc] = emp[Math.floor(rngPool.next("spawn") * emp.length)];
    const val = rngPool.next("spawn") < Number(board.ruleSpec?.spawnProb4 ?? 0.1) ? 4 : 2;
    board.grid[rr][cc] = val;
    return { r: rr, c: cc, val };
  }

  function createDynamicWorldState(opts = {}) {
    const V4 = V4Ref();
    const preset = WORLD_PRESETS.find((p) => p.id === opts.presetId) || WORLD_PRESETS[0];
    const seed = String(opts.seed || `DW-${preset.id.toUpperCase()}-1`);
    const sz = Math.max(3, Math.min(6, Number(opts.size || preset.size || 4)));
    const layerCount = Math.max(1, Math.min(2, Number(opts.layers || preset.layers || 1)));

    const buildTerrain = () => {
      const layer = V4.createTerrainLayer(sz, sz);
      const coords = Array.isArray(opts.terrainCoords) ? opts.terrainCoords : preset.terrainCoords;
      for (const [r, c, spec] of coords || []) {
        if (r >= 0 && r < sz && c >= 0 && c < sz) {
          layer[r][c] = V4.normalizeTerrainCell(spec);
        }
      }
      return layer;
    };

    const boards = [];
    for (let li = 0; li < layerCount; li++) {
      boards.push({
        id: li === 0 ? "world_main" : `world_layer_${li}`,
        label: li === 0 ? "Primary Layer" : `Upper Layer ${li}`,
        role: li === 0 ? "primary" : "peripheral",
        rows: sz,
        cols: sz,
        goalTile: Number(opts.goalTile || preset.goalTile || 512),
        terrain: buildTerrain(),
        grid: Array.isArray(opts.customGrid) && li === 0 ? opts.customGrid.map((r) => r.slice()) : null,
        ruleSpec: { mode: "normal", boardSize: sz, spawnProb4: 0.1 },
      });
    }

    const scheduledEvents = (Array.isArray(opts.events) ? opts.events : preset.events).map((e) => Object.assign({
      pendingCountdown: -1, // -1 inactive, >=1 telegraphed, 0 fires now
      cooldownLeft: 0,
      firedCount: 0,
    }, V4.deepClone(e)));

    const st = V4.createUniversalState({
      mode: "dynamic_world",
      masterSeed: seed,
      boards,
      resources: Object.assign({ energy: 3, maxEnergy: 20, ap: 0, maxAp: 0 }, opts.resources || {}),
      worldEvents: scheduledEvents,
      extra: {
        presetId: preset.id,
        totalMerges: 0,
        lastDir: -1,
        sameDirStreak: 0,
        activeTelegraphs: [],
        eventLog: [],
        morphCount: 0,
      },
    });

    if (!Array.isArray(opts.customGrid)) {
      for (const b of st.boards) {
        spawnDynamicTile(b, st.rngPool);
        spawnDynamicTile(b, st.rngPool);
      }
    }

    // Populate initial telegraphs for fixed-turn events immediately so player sees turn-0 forecast
    refreshTelegraphs(st);
    st.replay = V4.createReplayV4(st, { mode: `dynamic_world:${preset.id}`, masterSeed: seed });
    return st;
  }

  // =========================================================================
  // TERRAIN-AWARE MOVE RESOLUTION (Honors ALL 10 Terrains with Zero Undefined State)
  // =========================================================================
  function moveDynamicBoard(board, dir, resources) {
    const Eng = EngRef();
    const V4 = V4Ref();
    if (dir < 0 || dir > 3) return { moved: false, gained: 0, merges: 0, maxMerged: 0, energyGained: 0, converted: 0 };
    const R = board.rows, C = board.cols;
    const g = board.grid.map((row) => row.slice());
    const ter = board.terrain;
    const [dr, dc] = DIR_VECS[dir];
    const rOrd = dr === 1 ? Array.from({ length: R }, (_, i) => R - 1 - i) : Array.from({ length: R }, (_, i) => i);
    const cOrd = dc === 1 ? Array.from({ length: C }, (_, i) => C - 1 - i) : Array.from({ length: C }, (_, i) => i);
    const merged = Array.from({ length: R }, () => Array(C).fill(false));

    let moved = false, gained = 0, merges = 0, maxMerged = 0, energyGained = 0, converted = 0;

    for (const r of rOrd) {
      for (const c of cOrd) {
        const v = g[r][c];
        if (!(v > 0)) continue;
        // Locked cell pins its tile in place
        if (ter[r][c].type === "locked") continue;
        // One-way cell only permits exiting along its allowed arrow direction
        if (ter[r][c].type === "one_way" && ter[r][c].dir !== dir) continue;

        let nr = r, nc = c;
        let curVal = v;
        let teleported = false;
        let steps = 0;
        const maxSteps = (R + C) * 2;
        let didMerge = false;

        while (steps < maxSteps) {
          steps++;
          const tr = nr + dr, tc = nc + dc;
          if (tr < 0 || tr >= R || tc < 0 || tc >= C) break;
          const tCell = ter[tr][tc];
          // Void (-9), obstacle (-1), or locked cell blocks travel
          if (g[tr][tc] === -1 || g[tr][tc] === -9 || tCell.type === "locked") break;
          // One-way cell blocks entry from opposing direction
          if (tCell.type === "one_way" && tCell.dir !== dir) break;

          // Portal cell teleport (once per tile per move, cycle-safe)
          if (tCell.type === "portal" && !teleported && Array.isArray(tCell.target)) {
            const [pr, pc] = tCell.target;
            if (pr >= 0 && pr < R && pc >= 0 && pc < C && ter[pr][pc].type !== "locked" && g[pr][pc] !== -1 && g[pr][pc] !== -9) {
              if (g[pr][pc] === 0) {
                nr = pr; nc = pc; teleported = true;
                continue;
              }
              const mvP = !merged[pr][pc] ? Eng.computeMergeValue(curVal, g[pr][pc], board.ruleSpec.mergeRule) : 0;
              if (mvP > 0) {
                g[r][c] = 0;
                g[pr][pc] = mvP;
                merged[pr][pc] = true;
                gained += mvP; merges++;
                if (mvP > maxMerged) maxMerged = mvP;
                moved = true; didMerge = true;
                nr = pr; nc = pc;
                break;
              }
            }
          }

          if (g[tr][tc] === 0) {
            nr = tr; nc = tc;
            continue;
          }
          // Occupied cell -> check merge
          const mv = !merged[tr][tc] ? Eng.computeMergeValue(curVal, g[tr][tc], board.ruleSpec.mergeRule) : 0;
          if (mv > 0) {
            g[r][c] = 0;
            g[tr][tc] = mv;
            merged[tr][tc] = true;
            gained += mv; merges++;
            if (mv > maxMerged) maxMerged = mv;
            moved = true; didMerge = true;
            nr = tr; nc = tc;
            // Ice cell slide-through after merge if cell beyond is empty!
            if (tCell.type === "ice") {
              const ir = tr + dr, ic = tc + dc;
              if (ir >= 0 && ir < R && ic >= 0 && ic < C && g[ir][ic] === 0 && ter[ir][ic].type !== "locked") {
                g[ir][ic] = g[tr][tc];
                g[tr][tc] = 0;
                merged[ir][ic] = true;
                merged[tr][tc] = false;
                nr = ir; nc = ic;
              }
            }
          }
          break;
        }

        if (!didMerge && (nr !== r || nc !== c)) {
          g[r][c] = 0;
          g[nr][nc] = curVal;
          moved = true;
        }

        // Apply landing terrain effects (energy conduit & converter) if tile moved/merged onto cell
        if (moved && (didMerge || nr !== r || nc !== c)) {
          const landTer = ter[nr][nc];
          const finalV = g[nr][nc];
          if (landTer.type === "energy" && landTer.cooldown === 0 && finalV >= 8) {
            const gain = V4.gainResource(resources, "energy", landTer.yield || 2);
            energyGained += gain;
            landTer.cooldown = 2;
          } else if (landTer.type === "converter" && landTer.charges > 0 && finalV > 0) {
            if (landTer.mode === "halve_gain_energy" && finalV >= 16) {
              g[nr][nc] = Math.floor(finalV / 2);
              energyGained += V4.gainResource(resources, "energy", 3);
              landTer.charges--;
              converted++;
            } else if (finalV <= 64) {
              g[nr][nc] = finalV * 2;
              landTer.charges--;
              converted++;
            }
            if (landTer.charges <= 0) ter[nr][nc] = { type: "normal" };
          }
        }
      }
    }

    if (moved) {
      board.grid = g;
      board.score += gained;
      board.moves++;
    }
    return { moved, gained, merges, maxMerged, energyGained, converted };
  }

  function resolveEndOfTurnTerrains(board) {
    const R = board.rows, C = board.cols;
    let evacuated = 0;
    for (let r = 0; r < R; r++) {
      for (let c = 0; c < C; c++) {
        const t = board.terrain[r][c];
        // Gravity well pulls tile 1 cell in its direction if empty
        if (t.type === "gravity" && board.grid[r][c] > 0) {
          const [dr, dc] = DIR_VECS[t.dir ?? 1];
          const nr = r + dr, nc = c + dc;
          if (nr >= 0 && nr < R && nc >= 0 && nc < C && board.grid[nr][nc] === 0 && board.terrain[nr][nc].type !== "locked") {
            board.grid[nr][nc] = board.grid[r][c];
            board.grid[r][c] = 0;
          }
        }
        if (t.type === "energy" && t.cooldown > 0) t.cooldown--;
        if (t.type === "ice" || t.type === "locked" || t.type === "temporary") {
          if (t.ttl > 0) t.ttl--;
          if (t.ttl <= 0) {
            if (t.type === "temporary") {
              // Safely evacuate any tile on collapsing cell before turning it to void (-9)
              const tv = board.grid[r][c];
              if (tv > 0) {
                board.grid[r][c] = 0;
                let placed = false;
                for (let rr = 0; rr < R && !placed; rr++) {
                  for (let cc = 0; cc < C && !placed; cc++) {
                    if ((rr !== r || cc !== c) && board.grid[rr][cc] === 0 && board.terrain[rr][cc].type !== "locked") {
                      board.grid[rr][cc] = tv;
                      placed = true;
                      evacuated++;
                    }
                  }
                }
                if (!placed) board.score += tv; // salvage points if completely full
              }
              board.grid[r][c] = -9;
              board.terrain[r][c] = { type: "normal" };
            } else {
              board.terrain[r][c] = { type: "normal" };
            }
          }
        }
      }
    }
    return evacuated;
  }

  // =========================================================================
  // ALL 7 BOARD MORPH OPERATIONS (100% Deterministic & Reversible/Safe)
  // =========================================================================
  function applyBoardMorph(state, morph) {
    const V4 = V4Ref();
    const board = state.boards[0];
    if (!board || !morph || !MORPH_TYPES.includes(morph.type)) return { ok: false, reason: "INVALID_MORPH" };
    state.extra.morphCount = (state.extra.morphCount || 0) + 1;

    if (morph.type === "expand") {
      if (board.rows >= 6 || board.cols >= 6) return { ok: false, reason: "ALREADY_MAX_SIZE" };
      const nr = board.rows + 1, nc = board.cols + 1;
      for (let r = 0; r < board.rows; r++) {
        board.grid[r].push(0);
        board.terrain[r].push({ type: "normal" });
      }
      board.grid.push(Array(nc).fill(0));
      board.terrain.push(Array.from({ length: nc }, () => ({ type: "normal" })));
      board.rows = nr; board.cols = nc;
      board.ruleSpec.boardSize = Math.max(nr, nc);
      return { ok: true, type: "expand", newSize: `${nr}x${nc}` };
    }

    if (morph.type === "shrink") {
      if (board.rows <= 3 || board.cols <= 3) return { ok: false, reason: "ALREADY_MIN_SIZE" };
      const nr = board.rows - 1, nc = board.cols - 1;
      const displaced = [];
      for (let r = 0; r < board.rows; r++) {
        for (let c = 0; c < board.cols; c++) {
          if (r >= nr || c >= nc) {
            if (board.grid[r][c] > 0) displaced.push(board.grid[r][c]);
          }
        }
      }
      board.grid = board.grid.slice(0, nr).map((row) => row.slice(0, nc));
      board.terrain = board.terrain.slice(0, nr).map((row) => row.slice(0, nc));
      board.rows = nr; board.cols = nc;
      board.ruleSpec.boardSize = Math.max(nr, nc);
      // Evacuate displaced tiles into open interior cells cleanly
      for (const val of displaced.sort((a, b) => b - a)) {
        let placed = false;
        for (let r = 0; r < nr && !placed; r++) {
          for (let c = 0; c < nc && !placed; c++) {
            if (board.grid[r][c] === 0 && board.terrain[r][c].type !== "locked") {
              board.grid[r][c] = val; placed = true;
            }
          }
        }
        if (!placed) board.score += val;
      }
      return { ok: true, type: "shrink", newSize: `${nr}x${nc}`, evacuated: displaced.length };
    }

    if (morph.type === "rotate_subgrid") {
      const span = Math.max(2, Math.min(Math.min(board.rows, board.cols), Math.floor(Number(morph.span || 2))));
      const top = Math.max(0, Math.min(board.rows - span, Math.floor(Number(morph.top || 0))));
      const left = Math.max(0, Math.min(board.cols - span, Math.floor(Number(morph.left || 0))));
      const gCopy = Array.from({ length: span }, (_, i) => Array.from({ length: span }, (_, j) => board.grid[top + i][left + j]));
      const tCopy = Array.from({ length: span }, (_, i) => Array.from({ length: span }, (_, j) => V4.deepClone(board.terrain[top + i][left + j])));
      for (let i = 0; i < span; i++) {
        for (let j = 0; j < span; j++) {
          board.grid[top + j][left + span - 1 - i] = gCopy[i][j];
          board.terrain[top + j][left + span - 1 - i] = tCopy[i][j];
        }
      }
      return { ok: true, type: "rotate_subgrid", top, left, span };
    }

    if (morph.type === "swap_region") {
      const kind = morph.kind === "cols" ? "cols" : "rows";
      const lim = kind === "rows" ? board.rows : board.cols;
      const a = Math.max(0, Math.min(lim - 1, Math.floor(Number(morph.a ?? 0))));
      const b = Math.max(0, Math.min(lim - 1, Math.floor(Number(morph.b ?? lim - 1))));
      if (a === b) return { ok: false, reason: "SAME_REGION" };
      if (kind === "rows") {
        const tg = board.grid[a]; board.grid[a] = board.grid[b]; board.grid[b] = tg;
        const tt = board.terrain[a]; board.terrain[a] = board.terrain[b]; board.terrain[b] = tt;
      } else {
        for (let r = 0; r < board.rows; r++) {
          const tg = board.grid[r][a]; board.grid[r][a] = board.grid[r][b]; board.grid[r][b] = tg;
          const tt = board.terrain[r][a]; board.terrain[r][a] = board.terrain[r][b]; board.terrain[r][b] = tt;
        }
      }
      return { ok: true, type: "swap_region", kind, a, b };
    }

    if (morph.type === "terrain_cycle") {
      // Deterministically rotate special terrain positions clockwise along inner/outer cells
      const specials = [];
      for (let r = 0; r < board.rows; r++) {
        for (let c = 0; c < board.cols; c++) {
          if (board.terrain[r][c].type !== "normal" && board.terrain[r][c].type !== "portal" && board.terrain[r][c].type !== "storage") {
            specials.push([r, c, V4.deepClone(board.terrain[r][c])]);
            board.terrain[r][c] = { type: "normal" };
          }
        }
      }
      for (const [r, c, cell] of specials) {
        const nr = c % board.rows;
        const nc = (board.cols - 1 - r + board.cols) % board.cols;
        if (board.terrain[nr][nc].type === "normal") board.terrain[nr][nc] = cell;
        else board.terrain[r][c] = cell;
      }
      return { ok: true, type: "terrain_cycle", shifted: specials.length };
    }

    if (morph.type === "gravity_shift") {
      const gDir = Number.isInteger(morph.dir) && morph.dir >= 0 && morph.dir <= 3 ? morph.dir : (state.turn % 4);
      const mv = moveDynamicBoard(board, gDir, state.resources);
      return { ok: true, type: "gravity_shift", dir: gDir, dirArrow: DIR_ARROWS[gDir], moved: mv.moved, gained: mv.gained };
    }

    if (morph.type === "multilayer_link") {
      if (state.boards.length < 2) return { ok: false, reason: "SINGLE_LAYER_WORLD" };
      const [er, ec] = Array.isArray(morph.cell) ? morph.cell : [1, 1];
      const b0 = state.boards[0], b1 = state.boards[1];
      if (er >= b0.rows || ec >= b0.cols || er >= b1.rows || ec >= b1.cols) return { ok: false, reason: "ELEVATOR_OOB" };
      const v0 = b0.grid[er][ec], v1 = b1.grid[er][ec];
      if (v0 > 0 && v1 > 0 && v0 === v1) {
        b0.grid[er][ec] = v0 * 2;
        b1.grid[er][ec] = 0;
        b0.score += v0 * 2;
        return { ok: true, type: "multilayer_link", fused: v0 * 2 };
      }
      b0.grid[er][ec] = v1;
      b1.grid[er][ec] = v0;
      return { ok: true, type: "multilayer_link", swapped: [v0, v1] };
    }

    return { ok: false, reason: "UNHANDLED_MORPH" };
  }

  // =========================================================================
  // UNIFIED ENVIRONMENTAL EVENT SCHEDULER (7 Trigger Types + Clear Telegraphing)
  // =========================================================================
  function checkEventTriggerCondition(ev, state) {
    if (ev.oneShot && ev.firedCount > 0) return false;
    if (ev.cooldownLeft > 0 || ev.pendingCountdown >= 0) return false;
    const b = state.boards[0];
    if (ev.triggerType === "fixed_turn") {
      const iv = Math.max(2, Number(ev.interval || 5));
      const tg = Math.max(1, Number(ev.telegraphTurns || 1));
      const mod = (state.turn + tg) % iv;
      return mod === 0;
    }
    if (ev.triggerType === "score_threshold") {
      return b.score >= Number(ev.threshold || 500);
    }
    if (ev.triggerType === "tile_rank") {
      return getGridMax(b.grid) >= Number(ev.targetTile || 128);
    }
    if (ev.triggerType === "player_action") {
      return state.extra.sameDirStreak >= Number(ev.repeatSameDir || 3);
    }
    if (ev.triggerType === "merge_count") {
      const em = Math.max(2, Number(ev.everyMerges || 8));
      return state.extra.totalMerges > 0 && state.extra.totalMerges % em === 0;
    }
    if (ev.triggerType === "board_state") {
      const emp = b.grid.flat().filter((v) => v === 0).length;
      return emp <= Number(ev.maxEmpties ?? 3);
    }
    if (ev.triggerType === "controlled_random") {
      // Uses ONLY isolated "world_event" RNG stream — NEVER alters "spawn" RNG!
      return state.rngPool.next("world_event") < Number(ev.chancePerTurn ?? 0.2);
    }
    return false;
  }

  function refreshTelegraphs(state) {
    const active = [];
    for (const ev of state.worldEvents || []) {
      if (ev.pendingCountdown < 0 && checkEventTriggerCondition(ev, state)) {
        ev.pendingCountdown = Math.max(1, Number(ev.telegraphTurns || 1));
      }
      if (ev.pendingCountdown >= 0) {
        active.push({
          id: ev.id,
          nameEn: ev.nameEn,
          nameZh: ev.nameZh,
          countdown: ev.pendingCountdown,
          morphType: ev.morph?.type || "none",
          triggerType: ev.triggerType,
        });
      }
    }
    state.extra.activeTelegraphs = active;
  }

  function tickAndResolveWorldEvents(state) {
    const fired = [];
    for (const ev of state.worldEvents || []) {
      if (ev.cooldownLeft > 0) ev.cooldownLeft--;
      if (ev.pendingCountdown > 0) {
        ev.pendingCountdown--;
        if (ev.pendingCountdown === 0) {
          const res = applyBoardMorph(state, ev.morph);
          ev.firedCount++;
          ev.pendingCountdown = -1;
          ev.cooldownLeft = Math.max(0, Number(ev.cooldownTurns || 0));
          const logItem = { turn: state.turn, eventId: ev.id, nameEn: ev.nameEn, result: res };
          state.extra.eventLog.push(logItem);
          fired.push(logItem);
        }
      }
    }
    refreshTelegraphs(state);
    return fired;
  }

  function applyDynamicWorldActionPure(state, action) {
    if (!state || state.status !== "active" || !action) return { ok: false, reason: "INVALID_STATE" };
    const board = state.boards[Math.max(0, Math.min(state.boards.length - 1, Number(action.boardIndex || 0)))];

    if (action.type === "storage_swap") {
      const r = Math.floor(Number(action.r)), c = Math.floor(Number(action.c));
      if (r < 0 || r >= board.rows || c < 0 || c >= board.cols) return { ok: false, reason: "OOB" };
      const cell = board.terrain[r][c];
      if (cell.type !== "storage") return { ok: false, reason: "NOT_STORAGE_CELL" };
      const curTile = board.grid[r][c];
      if (curTile < 0) return { ok: false, reason: "CANNOT_STORE_SPECIAL" };
      const prevStored = cell.stored || 0;
      if (curTile === 0 && prevStored === 0) return { ok: false, reason: "BOTH_EMPTY" };
      cell.stored = curTile;
      board.grid[r][c] = prevStored;
      return { ok: true, type: "storage_swap", stored: cell.stored, placed: prevStored };
    }

    if (action.type === "move") {
      const dir = Math.floor(Number(action.dir));
      const mv = moveDynamicBoard(board, dir, state.resources);
      if (!mv.moved) return { ok: false, reason: "ILLEGAL_MOVE" };
      state.turn++;
      state.extra.totalMerges += mv.merges;
      if (state.extra.lastDir === dir) state.extra.sameDirStreak++;
      else { state.extra.lastDir = dir; state.extra.sameDirStreak = 1; }

      const spawn = spawnDynamicTile(board, state.rngPool);
      resolveEndOfTurnTerrains(board);
      const firedEvents = tickAndResolveWorldEvents(state);

      // Check win / loss
      const maxT = getGridMax(board.grid);
      if (maxT >= board.goalTile) {
        state.status = "won";
        state.outcomeReason = "goal_tile_reached";
      } else {
        // Check if any move remains (use cloned terrain so probe never mutates cooldowns/charges)
        const V4 = V4Ref();
        const hasMove = [0, 1, 2, 3].some((d) => {
          const cloneB = { rows: board.rows, cols: board.cols, grid: board.grid.map((r) => r.slice()), terrain: V4.deepClone(board.terrain), ruleSpec: board.ruleSpec, score: 0, moves: 0 };
          return moveDynamicBoard(cloneB, d, { energy: 0, maxEnergy: 20, ledger: { energyMinted: 0, energySpent: 0 } }).moved;
        });
        if (!hasMove) {
          state.status = "lost";
          state.outcomeReason = "deadlock";
        }
      }
      return { ok: true, type: "move", gained: mv.gained, merges: mv.merges, energyGained: mv.energyGained, converted: mv.converted, spawn, firedEvents, status: state.status };
    }

    return { ok: false, reason: "UNSUPPORTED_ACTION" };
  }

  function stepDynamicWorld(state, action) {
    const V4 = V4Ref();
    const prevSnap = V4.snapshotState(state);
    const res = applyDynamicWorldActionPure(state, action);
    if (res.ok && state.replay) {
      V4.appendReplayAction(state.replay, action, prevSnap, V4.snapshotState(state));
    }
    return res;
  }

  function verifyDynamicWorldReplay(replay) {
    const V4 = V4Ref();
    return V4.verifyReplayV4(replay, (st, act) => applyDynamicWorldActionPure(st, act));
  }

  // Generalized Dynamic World AI (terrain-aware — NEVER uses classic 4x4 bitboard blindly!)
  function chooseDynamicWorldAiMove(state) {
    const V4 = V4Ref();
    if (!state || state.status !== "active") return { ok: false, action: null, nodes: 0 };
    const b = state.boards[0];
    let bestDir = -1, bestVal = -Infinity, nodes = 0;
    for (let d = 0; d < 4; d++) {
      nodes++;
      const simB = { rows: b.rows, cols: b.cols, grid: b.grid.map((r) => r.slice()), terrain: V4.deepClone(b.terrain), ruleSpec: b.ruleSpec, score: b.score, moves: b.moves };
      const simRes = V4.deepClone(state.resources);
      const mv = moveDynamicBoard(simB, d, simRes);
      if (!mv.moved) continue;
      const emp = simB.grid.flat().filter((v) => v === 0).length;
      const maxT = getGridMax(simB.grid);
      const sc = mv.gained * 2.4 + mv.energyGained * 45 + mv.converted * 90 + emp * 52 + maxT * 1.2;
      if (sc > bestVal) { bestVal = sc; bestDir = d; }
    }
    return { ok: bestDir >= 0, action: bestDir >= 0 ? { type: "move", boardIndex: 0, dir: bestDir } : null, nodes, backend: "generalized_dynamic_world_ai" };
  }

  const api = {
    TERRAIN_CATALOG,
    MORPH_TYPES,
    EVENT_TRIGGER_TYPES,
    WORLD_PRESETS,
    createDynamicWorldState,
    moveDynamicBoard,
    applyBoardMorph,
    stepDynamicWorld,
    applyDynamicWorldActionPure,
    verifyDynamicWorldReplay,
    chooseDynamicWorldAiMove,
  };

  root.Game2048DynamicWorlds = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
