/* 2048 Arena v4.0.0 — Strategic Horizons UI 4.0 Orchestrator (Sec 12)
 * Integrates ALL v4.0 flagship systems cleanly inside the canonical 6-Module IA
 * (Home | Play | Arena | Academy | Lab | Workshop) — ZERO new top-level tabs, ZERO clutter on Classic!
 * Features:
 *  - Adaptive Interface Density (Novice | Standard | Expert) across complex strategy modals
 *  - Non-Color-Only Visual Language (explicit icons, patterns, borders, cooldown & telegraph tags)
 *  - Full Interactive Studios: Nexus, Dynamic Worlds, Tactics (24-Skill Deck), Expedition Roles/Endless,
 *    Puzzle Foundry (9 Archetypes + Solvers), Workshop Visual ARL Graph, AI Lab Training/Registry/Evo,
 *    Arena Tournaments/Delayed Spectator/Fairness, and Analytics Research Workbench (CSV/JSON)
 */
(function (root) {
  "use strict";

  const DENSITY_KEY = "arena2048_v4_ui_density";
  const B = () => root.ArenaBridge || null;
  const Nx = () => root.Game2048Nexus || null;
  const Dw = () => root.Game2048DynamicWorlds || null;
  const Tac = () => root.Game2048Tactics || null;
  const Exp3 = () => root.Game2048Expedition || null;
  const Exp4 = () => root.Game2048ExpeditionV4 || null;
  const Pf = () => root.Game2048PuzzleFoundry || null;
  const ARL = () => root.Game2048ARL || null;
  const Lab4 = () => root.Game2048AILabV4 || null;
  const Ar4 = () => root.Game2048ArenaV4 || null;
  const An4 = () => root.Game2048AnalyticsV4 || null;
  const Store = () => root.Game2048Storage || null;

  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const isEn = () => (B() && typeof B().isEnUi === "function" ? B().isEnUi() : true);
  const T = (key, fb) => {
    const lang = B() && typeof B().getLang === "function" ? B().getLang() : "en";
    if (root.Game2048I18n && typeof root.Game2048I18n.t === "function") {
      const val = root.Game2048I18n.t(key, lang);
      if (val && val !== key) return val;
    }
    return fb || key;
  };

  let uiDensity = "standard";
  try { uiDensity = localStorage.getItem(DENSITY_KEY) || "standard"; } catch {}

  let activeNexus = null;
  let activeWorld = null;
  let activeTactics = null;
  let activeExp4 = null;
  let activeFoundryPuzzle = null;
  let activeTrainSess = null;
  let activeModelRegistry = null;
  let activeTourn = null;
  let activeSpecFeed = null;
  let arlGraphNodes = [
    { id: "ev1", type: "event", config: { trigger: "on_merge" } },
    { id: "c1", type: "condition", config: { metric: "merges", op: "gte", value: 2 } },
    { id: "ef1", type: "effect", config: { type: "gain_energy", amount: 2 } },
    { id: "g1", type: "goal", config: { goalType: "tile", target: 128 } },
  ];
  let arlGraphEdges = [{ from: "ev1", to: "c1" }, { from: "c1", to: "ef1" }];

  function getRegistry() {
    if (!activeModelRegistry && Lab4()) activeModelRegistry = Lab4().createModelRegistry();
    return activeModelRegistry;
  }

  function renderAdaptiveDensityBar(onChange) {
    return `<div class="h4-density-bar" role="group" aria-label="Interface Complexity">
      <span style="font-size:11px;font-weight:700;color:var(--text-muted);">${esc(T("h4_density_lbl", "UI Mode"))}</span>
      ${["novice", "standard", "expert"].map((d) => `<button type="button" class="${uiDensity === d ? "btn" : "btn-sec"}" data-h4-dens="${d}" style="padding:2px 8px;font-size:10.5px;text-transform:capitalize;">${d}</button>`).join("")}
    </div>`;
  }

  function bindDensityButtons(container, rerender) {
    container.querySelectorAll("[data-h4-dens]").forEach((btn) => {
      btn.onclick = () => {
        uiDensity = btn.getAttribute("data-h4-dens");
        try { localStorage.setItem(DENSITY_KEY, uiDensity); } catch {}
        rerender();
      };
    });
  }

  function renderBoardGrid(grid, opts = {}) {
    const R = grid.length, C = grid[0].length;
    const terrain = opts.terrain || null;
    const portalCells = opts.portalCells || new Map();
    const clickAttr = opts.clickAttr || "";
    return `<div class="h4-grid" style="grid-template-columns:repeat(${C},1fr);max-width:${opts.maxW || 240}px;">
      ${grid.map((row, r) => row.map((v, c) => {
        const tc = terrain && terrain[r] && terrain[r][c] ? terrain[r][c] : { type: "normal" };
        const tMeta = Dw()?.TERRAIN_CATALOG?.[tc.type] || { icon: "" };
        const pTag = portalCells.get(`${r},${c}`) || "";
        const badge = tc.type !== "normal"
          ? `<span class="h4-ter-badge" title="${esc(tc.type)}">${tMeta.icon}${tc.dir !== undefined ? ["↑", "↓", "←", "→"][tc.dir] : (tc.ttl !== undefined ? tc.ttl : (tc.stored ? `:${tc.stored}` : ""))}</span>`
          : (pTag ? `<span class="h4-ter-badge h4-portal-badge">🌀${esc(pTag)}</span>` : "");
        const label = v === -1 ? "■" : (v === -9 ? "✕" : (v > 0 ? v : ""));
        const cls = `h4-cell h4-ter-${tc.type}${v < 0 ? " h4-cell-block" : (v > 0 ? " h4-cell-tile" : "")}`;
        return `<div class="${cls}" ${clickAttr ? `${clickAttr}="${r},${c}"` : ""} style="font-size:${C >= 5 ? 11 : 13.5}px;">${badge}<span>${label}</span></div>`;
      }).join("")).join("")}
    </div>`;
  }

  function ensureModals() {
    const mk = (id, titleKey, fb, maxW = 680) => {
      if (document.getElementById(id)) return;
      const m = document.createElement("div");
      m.className = "modal-backdrop";
      m.id = id;
      m.setAttribute("role", "dialog");
      m.setAttribute("aria-modal", "true");
      m.innerHTML = `<div class="modal-dialog" style="max-width:${maxW}px;max-height:92vh;overflow-y:auto;">
        <div class="modal-head"><h3 data-i18n="${titleKey}">${esc(T(titleKey, fb))}</h3><button class="modal-close" type="button" data-close="${id}" aria-label="Close">×</button></div>
        <div id="${id}Body" style="display:flex;flex-direction:column;gap:8px;"></div>
      </div>`;
      document.body.appendChild(m);
      m.querySelector(`[data-close="${id}"]`).onclick = () => m.classList.remove("open");
    };
    mk("nexusV4Modal", "h4_nexus_modal", "Nexus · Multi-Board Linked Strategy", 740);
    mk("worldV4Modal", "h4_world_modal", "Dynamic Worlds · Terrains & Board Morphs", 660);
    mk("tacticsV4Modal", "h4_tactics_modal", "Tactics · Turn-Based 24-Skill Duel", 760);
    mk("exp4Modal", "h4_exp4_modal", "Expedition · 6 Roles, Evolutions & Endless", 680);
    mk("foundryV4Modal", "h4_foundry_modal", "Puzzle Foundry · Procedural Generator & Exact Solvers", 660);
    mk("lab4Modal", "h4_lab4_modal", "AI Lab · Training Studio, Registry & Evolution", 720);
    mk("arena4Modal", "h4_arena4_modal", "Arena · 8-Format Tournaments, Delayed Spectator & Fairness", 700);
    mk("analytics4Modal", "h4_analytics4_modal", "Analytics · Personal Strategy Research Workbench", 680);
  }

  // =========================================================================
  // 1. NEXUS MULTI-BOARD STUDIO MODAL (Sec 2)
  // =========================================================================
  function openNexusModal(presetId = null) {
    ensureModals();
    const nx = Nx();
    const body = document.getElementById("nexusV4ModalBody");
    if (!nx || !body) return;
    if (!activeNexus || (presetId && activeNexus.extra.presetId !== presetId)) {
      activeNexus = nx.createNexusState({ presetId: presetId || "dual_conduit" });
    }
    const draw = () => {
      const st = activeNexus;
      const totScore = st.boards.reduce((a, b) => a + b.score, 0);
      const noviceTip = uiDensity === "novice"
        ? `<div class="h4-novice-tip">📘 <strong>How Nexus Works:</strong> Pick a board below, swipe/click arrows (1 AP), generate shared ⚡ Energy from merges, then activate 🌀 Portals to transfer & fuse tiles across boards!</div>`
        : "";
      const expertMeta = uiDensity === "expert"
        ? `<div class="share-tip" style="text-align:left;">Hash: <code>${esc(root.Game2048EngineV4?.hashStateV4(st) || "")}</code> · Ledger: out=${st.resources.ledger.transfersOut}/in=${st.resources.ledger.transfersIn} · Actions=${st.replay?.actions?.length || 0}</div>`
        : "";

      const portalMaps = st.boards.map(() => new Map());
      for (const p of st.extra.portals || []) {
        portalMaps[p.fromBoard]?.set(`${p.fromCell[0]},${p.fromCell[1]}`, "OUT");
        portalMaps[p.toBoard]?.set(`${p.toCell[0]},${p.toCell[1]}`, p.type === "two_way" ? "⇄" : "IN");
      }

      body.innerHTML = `
        ${renderAdaptiveDensityBar()}
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          <select id="nxPresetSel" class="theme-select" style="font-size:11.5px;padding:4px 7px;">
            ${nx.NEXUS_PRESETS.map((p) => `<option value="${p.id}" ${p.id === st.extra.presetId ? "selected" : ""}>${esc(isEn() ? p.nameEn : p.nameZh)}</option>`).join("")}
          </select>
          <button class="btn-sec" id="nxNewBtn" type="button" style="padding:4px 8px;font-size:11px;">🔄 New</button>
          <button class="btn-sec" id="nxEg1Btn" type="button" style="padding:4px 8px;font-size:11px;">🧩 Nexus Endgame</button>
          <button class="btn-sec" id="nxAiStepBtn" type="button" style="padding:4px 8px;font-size:11px;">🤖 Nexus AI Step</button>
          <button class="btn-sec" id="nxVerifyRpBtn" type="button" style="padding:4px 8px;font-size:11px;">✓ Verify ReplayV4</button>
        </div>
        ${noviceTip}
        <div class="h4-stat-strip">
          <span>⚡ EN <strong>${st.resources.energy}/${st.resources.maxEnergy}</strong></span>
          <span>🎯 AP <strong>${st.resources.ap}</strong></span>
          <span>🔀 Cross-Merges <strong>${st.extra.crossBoardMerges}</strong></span>
          <span>🏆 Score <strong>${totScore}</strong></span>
          <span class="lb-mode-tag">${esc(st.status.toUpperCase())}</span>
        </div>
        <div class="h4-multi-boards">
          ${st.boards.map((b, i) => `
            <div class="h4-board-panel ${st.extra.activeBoardIndex === i ? "active" : ""}" data-nx-board="${i}">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:4px;">
                <span>${st.extra.activeBoardIndex === i ? "▶ " : ""}${esc(b.label)} (${b.rows}×${b.cols})</span>
                <span>Goal ${b.goalTile} · ${b.score}</span>
              </div>
              ${renderBoardGrid(b.grid, { portalCells: portalMaps[i], maxW: 210 })}
            </div>
          `).join("")}
        </div>
        <div style="display:flex;gap:5px;justify-content:center;flex-wrap:wrap;">
          ${[["↑", 0], ["←", 2], ["↓", 1], ["→", 3]].map(([sym, d]) => `<button class="btn" type="button" data-nx-dir="${d}" style="min-width:44px;padding:6px 12px;">${sym}</button>`).join("")}
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          ${(st.extra.portals || []).map((p) => {
            const chk = nx.canActivatePortal(st, p.id, false);
            return `<button class="${chk.ok ? "btn" : "btn-sec"}" type="button" data-nx-portal="${p.id}" style="padding:4px 8px;font-size:11px;">🌀 ${esc(p.id)} (${esc(p.type)}${p.currentCooldown > 0 ? ` · CD ${p.currentCooldown}` : ""})</button>`;
          }).join("")}
          ${nx.NEXUS_SKILLS.map((sk) => `<button class="btn-sec" type="button" data-nx-skill="${sk.id}" style="padding:4px 8px;font-size:11px;">✨ ${esc(isEn() ? sk.nameEn : sk.nameZh)} (${sk.energyCost} EN)</button>`).join("")}
        </div>
        <div id="nxOutMsg" class="share-tip" style="text-align:left;">${esc(st.extra.lastEventNote || "")}</div>
        ${expertMeta}
      `;
      bindDensityButtons(body, draw);
      document.getElementById("nxPresetSel").onchange = (e) => { activeNexus = nx.createNexusState({ presetId: e.target.value }); draw(); };
      document.getElementById("nxNewBtn").onclick = () => { activeNexus = nx.createNexusState({ presetId: st.extra.presetId, seed: `NX-${Date.now().toString(36)}` }); draw(); };
      document.getElementById("nxEg1Btn").onclick = () => { activeNexus = nx.createNexusEndgameState("nx_eg_1"); draw(); };
      body.querySelectorAll("[data-nx-board]").forEach((el) => { el.onclick = () => { st.extra.activeBoardIndex = Number(el.getAttribute("data-nx-board")); draw(); }; });
      body.querySelectorAll("[data-nx-dir]").forEach((btn) => { btn.onclick = () => { nx.stepNexus(st, { type: "move", boardIndex: st.extra.activeBoardIndex, dir: Number(btn.getAttribute("data-nx-dir")) }); draw(); }; });
      body.querySelectorAll("[data-nx-portal]").forEach((btn) => {
        btn.onclick = () => {
          const r = nx.stepNexus(st, { type: "transfer", portalId: btn.getAttribute("data-nx-portal") });
          draw();
          if (!r.ok) document.getElementById("nxOutMsg").textContent = `Portal blocked: ${r.reason}`;
        };
      });
      body.querySelectorAll("[data-nx-skill]").forEach((btn) => {
        btn.onclick = () => {
          const r = nx.stepNexus(st, { type: "skill", skillId: btn.getAttribute("data-nx-skill"), boardIndex: st.extra.activeBoardIndex });
          draw();
          if (!r.ok) document.getElementById("nxOutMsg").textContent = `Skill unavailable: ${r.reason}`;
        };
      });
      document.getElementById("nxAiStepBtn").onclick = () => {
        const pick = nx.chooseNexusAiMove(st);
        if (pick.ok) nx.stepNexus(st, pick.action);
        draw();
      };
      document.getElementById("nxVerifyRpBtn").onclick = () => {
        const vr = nx.verifyNexusReplay(st.replay);
        document.getElementById("nxOutMsg").textContent = `ReplayV4 Deterministic Verification: verified=${vr.verified} · actions=${vr.actionsCount} · hash=${vr.terminalHash}`;
      };
    };
    draw();
    document.getElementById("nexusV4Modal").classList.add("open");
  }

  // =========================================================================
  // 2. DYNAMIC WORLDS STUDIO MODAL (Sec 4)
  // =========================================================================
  function openDynamicWorldModal(presetId = null) {
    ensureModals();
    const dw = Dw();
    const body = document.getElementById("worldV4ModalBody");
    if (!dw || !body) return;
    if (!activeWorld || (presetId && activeWorld.extra.presetId !== presetId)) {
      activeWorld = dw.createDynamicWorldState({ presetId: presetId || "frost_glacier" });
    }
    const draw = () => {
      const st = activeWorld;
      const b = st.boards[0];
      const tgs = st.extra.activeTelegraphs || [];
      const noviceTip = uiDensity === "novice"
        ? `<div class="h4-novice-tip">🌍 <strong>Terrain Icons:</strong> ❄ Ice · 🔒 Locked · 🌀 Portal · ➜ One-Way · ⚡ Energy · 🧲 Gravity · ⏳ Temp · ⚗ Converter · 📦 Storage (click 📦 cell to swap!).</div>`
        : "";
      body.innerHTML = `
        ${renderAdaptiveDensityBar()}
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          <select id="dwPresetSel" class="theme-select" style="font-size:11.5px;padding:4px 7px;">
            ${dw.WORLD_PRESETS.map((p) => `<option value="${p.id}" ${p.id === st.extra.presetId ? "selected" : ""}>${esc(isEn() ? p.nameEn : p.nameZh)}</option>`).join("")}
          </select>
          <button class="btn-sec" id="dwNewBtn" type="button" style="padding:4px 8px;font-size:11px;">🔄 New</button>
          <button class="btn-sec" id="dwAiBtn" type="button" style="padding:4px 8px;font-size:11px;">🤖 World AI Step</button>
          <button class="btn-sec" id="dwVerifyBtn" type="button" style="padding:4px 8px;font-size:11px;">✓ Verify ReplayV4</button>
        </div>
        ${noviceTip}
        <div class="h4-stat-strip">
          <span>Turn <strong>${st.turn}</strong></span>
          <span>Size <strong>${b.rows}×${b.cols}</strong></span>
          <span>⚡ EN <strong>${st.resources.energy}</strong></span>
          <span>🏆 Score <strong>${b.score}</strong></span>
          <span class="lb-mode-tag">${esc(st.status.toUpperCase())}</span>
        </div>
        <div class="h4-telegraph-bar">
          <strong>⚠ Upcoming World Events:</strong> ${tgs.length ? tgs.map((t) => `<span class="h4-tg-pill">${esc(isEn() ? t.nameEn : t.nameZh)} (T-${t.countdown})</span>`).join(" ") : "Stable — no immediate morph"}
        </div>
        <div style="display:flex;justify-content:center;">${renderBoardGrid(b.grid, { terrain: b.terrain, clickAttr: "data-dw-cell", maxW: 280 })}</div>
        <div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;">
          ${[["↑", 0], ["←", 2], ["↓", 1], ["→", 3]].map(([sym, d]) => `<button class="btn" type="button" data-dw-dir="${d}" style="min-width:44px;padding:6px 12px;">${sym}</button>`).join("")}
        </div>
        <div id="dwOutMsg" class="share-tip" style="text-align:left;">Morphs resolved: ${st.extra.morphCount}</div>
      `;
      bindDensityButtons(body, draw);
      document.getElementById("dwPresetSel").onchange = (e) => { activeWorld = dw.createDynamicWorldState({ presetId: e.target.value }); draw(); };
      document.getElementById("dwNewBtn").onclick = () => { activeWorld = dw.createDynamicWorldState({ presetId: st.extra.presetId, seed: `DW-${Date.now().toString(36)}` }); draw(); };
      body.querySelectorAll("[data-dw-dir]").forEach((btn) => { btn.onclick = () => { dw.stepDynamicWorld(st, { type: "move", dir: Number(btn.getAttribute("data-dw-dir")) }); draw(); }; });
      body.querySelectorAll("[data-dw-cell]").forEach((cellEl) => {
        cellEl.onclick = () => {
          const [r, c] = cellEl.getAttribute("data-dw-cell").split(",").map(Number);
          if (b.terrain[r][c].type === "storage") { dw.stepDynamicWorld(st, { type: "storage_swap", r, c }); draw(); }
        };
      });
      document.getElementById("dwAiBtn").onclick = () => { const p = dw.chooseDynamicWorldAiMove(st); if (p.ok) dw.stepDynamicWorld(st, p.action); draw(); };
      document.getElementById("dwVerifyBtn").onclick = () => {
        const vr = dw.verifyDynamicWorldReplay(st.replay);
        document.getElementById("dwOutMsg").textContent = `ReplayV4 Verified=${vr.verified} · actions=${vr.actionsCount} · hash=${vr.terminalHash}`;
      };
    };
    draw();
    document.getElementById("worldV4Modal").classList.add("open");
  }

  // =========================================================================
  // 3. TACTICS TURN-BASED 24-SKILL DUEL ARENA MODAL (Sec 3)
  // =========================================================================
  function openTacticsModal(matchType = "vs_ai") {
    ensureModals();
    const tac = Tac();
    const body = document.getElementById("tacticsV4ModalBody");
    if (!tac || !body) return;
    if (!activeTactics) activeTactics = tac.createTacticsMatch({ matchType, p1Name: B()?.getAuth?.()?.name || "You", p2Name: matchType === "vs_ai" ? "Tactics AI" : "Player 2" });
    let view = "play"; // play | deck
    let draftDeck = activeTactics.extra.players[0].deck.slice();

    const draw = () => {
      const st = activeTactics;
      if (view === "deck") {
        body.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
            <strong>🃏 Deck Builder (${draftDeck.length}/4 · All 24 Abilities Equally Unlocked)</strong>
            <div style="display:flex;gap:5px;">
              <button class="btn" id="tacSaveDeckBtn" type="button" style="padding:4px 10px;font-size:11px;">✓ Start Match with Deck</button>
              <button class="btn-sec" id="tacBackPlayBtn" type="button" style="padding:4px 10px;font-size:11px;">← Back</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:6px;">
            ${tac.TACTICS_SKILLS.map((sk) => {
              const sel = draftDeck.includes(sk.id);
              return `<button type="button" data-tac-pick="${sk.id}" class="${sel ? "btn" : "btn-sec"}" style="text-align:left;padding:6px 8px;font-size:10.5px;display:flex;flex-direction:column;gap:2px;">
                <strong>${sel ? "✓ " : ""}${esc(isEn() ? sk.nameEn : sk.nameZh)}</strong>
                <span style="opacity:0.85;">${esc(sk.archetype)} · ⚡${sk.cost} · CD ${sk.cooldown}${sk.telegraphed ? " · ⚠TG" : ""}</span>
              </button>`;
            }).join("")}
          </div>
        `;
        body.querySelectorAll("[data-tac-pick]").forEach((btn) => {
          btn.onclick = () => {
            const id = btn.getAttribute("data-tac-pick");
            if (draftDeck.includes(id)) draftDeck = draftDeck.filter((x) => x !== id);
            else if (draftDeck.length < 4) draftDeck.push(id);
            draw();
          };
        });
        document.getElementById("tacBackPlayBtn").onclick = () => { view = "play"; draw(); };
        document.getElementById("tacSaveDeckBtn").onclick = () => {
          activeTactics = tac.createTacticsMatch({ matchType: st.extra.matchType, p1Deck: draftDeck, p1Name: st.extra.players[0].name, p2Name: st.extra.players[1].name });
          view = "play";
          draw();
        };
        return;
      }

      const ap = st.adversarial.activePlayer;
      const p0 = st.extra.players[0], p1 = st.extra.players[1];
      const activeP = st.extra.players[ap];
      const incoming = (st.adversarial.telegraphed || []).filter((t) => !t.countered);
      const noviceTip = uiDensity === "novice"
        ? `<div class="h4-novice-tip">⚔ <strong>Turn Flow:</strong> Move to generate ⚡ Energy → optionally cast 1 Tactical Skill (all enemy attacks telegraph 1 full turn ahead!) → End Turn.</div>`
        : "";

      body.innerHTML = `
        ${renderAdaptiveDensityBar()}
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          <select id="tacModeSel" class="theme-select" style="font-size:11px;padding:3px 6px;">
            <option value="vs_ai" ${st.extra.matchType === "vs_ai" ? "selected" : ""}>vs Generalized Tactics AI</option>
            <option value="hotseat" ${st.extra.matchType === "hotseat" ? "selected" : ""}>Local 2-Player Hotseat</option>
            <option value="async" ${st.extra.matchType === "async" ? "selected" : ""}>Async Online Room (REST)</option>
          </select>
          <button class="btn-sec" id="tacDeckBtn" type="button" style="padding:4px 8px;font-size:11px;">🃏 Deck (24 Skills)</button>
          <button class="btn-sec" id="tacResetBtn" type="button" style="padding:4px 8px;font-size:11px;">🔄 New Duel</button>
          <button class="btn-sec" id="tacVerifyBtn" type="button" style="padding:4px 8px;font-size:11px;">✓ Verify ReplayV4</button>
        </div>
        ${noviceTip}
        <div class="h4-telegraph-bar">
          <strong>Turn #${st.adversarial.turnNumber} · Active: ${esc(activeP.name)}</strong> · Status: <span class="lb-mode-tag">${esc(st.status.toUpperCase())}${st.adversarial.winner >= 0 ? ` (W: P${st.adversarial.winner + 1})` : ""}</span>
          ${incoming.length ? ` · ⚠ Telegraphed: ${incoming.map((t) => `<span class="h4-tg-pill">P${t.fromPlayer + 1}→P${t.targetPlayer + 1}: ${esc(t.skillId)}</span>`).join(" ")}` : ""}
        </div>
        <div class="h4-multi-boards">
          ${[0, 1].map((idx) => {
            const pm = st.extra.players[idx];
            const bd = st.boards[idx];
            return `<div class="h4-board-panel ${ap === idx ? "active" : ""}">
              <div style="display:flex;justify-content:space-between;font-size:11px;font-weight:800;margin-bottom:4px;">
                <span>${ap === idx ? "▶ " : ""}${esc(pm.name)} · ⚡${pm.energy}/${pm.maxEnergy}</span>
                <span>Score ${bd.score}</span>
              </div>
              ${renderBoardGrid(bd.grid, { terrain: bd.terrain, maxW: 210 })}
            </div>`;
          }).join("")}
        </div>
        <div style="display:flex;gap:5px;justify-content:center;flex-wrap:wrap;align-items:center;">
          ${[["↑", 0], ["←", 2], ["↓", 1], ["→", 3]].map(([sym, d]) => `<button class="btn" type="button" data-tac-dir="${d}" ${st.extra.moveDoneThisTurn || st.status !== "active" ? "disabled" : ""} style="min-width:42px;padding:5px 11px;">${sym}</button>`).join("")}
          <button class="btn-sec" id="tacEndTurnBtn" type="button" ${!st.extra.moveDoneThisTurn || st.status !== "active" ? "disabled" : ""} style="padding:5px 10px;font-size:11px;">⏭ End Turn</button>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          ${activeP.deck.map((sid) => {
            const sk = tac.SKILL_BY_ID[sid];
            const chk = tac.canCastTacticsSkill(st, ap, sid);
            const cd = activeP.cooldowns[sid] || 0;
            return `<button class="${chk.ok ? "btn" : "btn-sec"}" type="button" data-tac-cast="${sid}" ${chk.ok ? "" : "disabled"} style="padding:4px 8px;font-size:11px;">${esc(isEn() ? sk.nameEn : sk.nameZh)} (⚡${sk.cost}${cd ? ` · CD ${cd}` : ""})</button>`;
          }).join("")}
        </div>
        <div id="tacOutMsg" class="share-tip" style="text-align:left;">Goal: Reach ${st.extra.targetTile} or outscore after ${st.extra.maxHalfTurns / 2} turns.</div>
      `;
      bindDensityButtons(body, draw);
      document.getElementById("tacModeSel").onchange = (e) => {
        activeTactics = tac.createTacticsMatch({ matchType: e.target.value, p1Deck: draftDeck, p1Name: p0.name, p2Name: e.target.value === "vs_ai" ? "Tactics AI" : "Player 2" });
        draw();
      };
      document.getElementById("tacDeckBtn").onclick = () => { view = "deck"; draw(); };
      document.getElementById("tacResetBtn").onclick = () => { activeTactics = tac.createTacticsMatch({ matchType: st.extra.matchType, p1Deck: draftDeck, seed: `TAC-${Date.now().toString(36)}` }); draw(); };
      body.querySelectorAll("[data-tac-dir]").forEach((btn) => { btn.onclick = () => { tac.stepTactics(st, { type: "move", player: ap, dir: Number(btn.getAttribute("data-tac-dir")) }); draw(); }; });
      body.querySelectorAll("[data-tac-cast]").forEach((btn) => { btn.onclick = () => { tac.stepTactics(st, { type: "cast_skill", player: ap, skillId: btn.getAttribute("data-tac-cast") }); draw(); }; });
      document.getElementById("tacEndTurnBtn").onclick = () => {
        tac.stepTactics(st, { type: "end_turn", player: ap });
        if (st.status === "active" && st.extra.matchType === "vs_ai" && st.adversarial.activePlayer === 1) {
          const aiPick = tac.chooseTacticsAiTurn(st, 1);
          if (aiPick.ok) tac.stepTactics(st, aiPick.action);
        }
        draw();
      };
      document.getElementById("tacVerifyBtn").onclick = () => {
        const vr = tac.verifyTacticsReplay(st.replay);
        document.getElementById("tacOutMsg").textContent = `Tactics ReplayV4 Verified=${vr.verified} · actions=${vr.actionsCount} · hash=${vr.terminalHash}`;
      };
    };
    draw();
    document.getElementById("tacticsV4Modal").classList.add("open");
  }

  // =========================================================================
  // 4. EXPEDITION 4.0 ROLE / SKILL / EVOLUTION / ENDLESS MODAL (Sec 5)
  // =========================================================================
  function openExpeditionV4Modal() {
    ensureModals();
    const e4 = Exp4(), e3 = Exp3();
    const body = document.getElementById("exp4ModalBody");
    if (!e4 || !e3 || !body) return;
    if (!activeExp4) activeExp4 = e4.createExpeditionV4Run({ roleId: "architect", seed: `EXP4-${Date.now().toString(36)}` });

    const draw = () => {
      const r = activeExp4;
      const sets = e4.getActiveCrossArchetypeSets(r);
      const enc = r.status === "encounter" ? r.activeEncounter : null;
      body.innerHTML = `
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          <select id="exp4RoleSel" class="theme-select" style="font-size:11.5px;padding:4px 7px;">
            ${e4.EXPEDITION_ROLES.map((ro) => `<option value="${ro.id}" ${ro.id === r.roleId ? "selected" : ""}>${esc(isEn() ? ro.nameEn : ro.nameZh)} (${esc(ro.archetypeFocus)})</option>`).join("")}
          </select>
          <button class="btn-sec" id="exp4StartBtn" type="button" style="padding:4px 8px;font-size:11px;">🔄 New Run</button>
          <button class="btn-sec" id="exp4ChainBtn" type="button" style="padding:4px 8px;font-size:11px;">📜 Clockmaker Event Chain</button>
          <button class="btn-sec" id="exp4AnalyzerBtn" type="button" style="padding:4px 8px;font-size:11px;">📊 Causal Build Analyzer</button>
        </div>
        <div class="h4-novice-tip">
          <strong>${esc(isEn() ? r.role.nameEn : r.role.nameZh)}</strong> · Passive: ${esc(isEn() ? r.role.passiveEn : r.role.passiveZh)}<br/>
          Active Skill: <strong>${esc(isEn() ? r.role.activeSkill.nameEn : r.role.activeSkill.nameZh)}</strong> (⚡${r.role.activeSkill.energyCost} · CD ${r.role.activeSkill.cooldown})
        </div>
        <div class="h4-stat-strip">
          <span>Act ${r.act}${r.endlessLoop ? ` · Endless #${r.endlessLoop}` : ""}</span>
          <span>🪙 ${r.gold}</span><span>⚡ ${r.energy}</span><span>🛡 ${r.shields}/${r.maxShields}</span>
          <span>Relics: ${r.relics.length} (Evolved: ${r.evolvedRelics.length})</span>
        </div>
        ${enc ? `
          <div style="text-align:center;font-size:11.5px;">🎯 <strong>${enc.targetTile}</strong> / 🏆 ${enc.score}/${enc.targetScore} · 👣 ${isEn() ? "Moves Left" : "剩余步数"}: <strong>${Math.max(0, enc.maxMoves - enc.moves)}</strong>/${enc.maxMoves}</div>
          <div style="display:flex;justify-content:center;">${renderBoardGrid(enc.grid, { maxW: 240 })}</div>
          <div style="display:flex;gap:5px;justify-content:center;flex-wrap:wrap;">
            ${[["↑", 0], ["←", 2], ["↓", 1], ["→", 3]].map(([s, d]) => `<button class="btn" type="button" data-e4-dir="${d}" style="min-width:42px;padding:5px 11px;">${s}</button>`).join("")}
            <button class="btn-sec" id="exp4CastBtn" type="button" style="padding:5px 9px;font-size:11px;">⚡ ${esc(isEn() ? r.role.activeSkill.nameEn : r.role.activeSkill.nameZh)}${r.skillCooldown ? ` (CD ${r.skillCooldown})` : ""}</button>
            ${r.consumables.map((cid) => `<button class="btn-sec" type="button" data-e4-cons="${cid}" style="padding:5px 8px;font-size:11px;">🧪 ${esc(cid)}</button>`).join("")}
          </div>
        ` : r.status === "reward" && Array.isArray(r.pendingDraft) ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${r.pendingDraft.map((item) => {
              const rid = typeof item === "string" ? item : item.id;
              const rel = (typeof item === "object" && item) ? item : (e3.RELIC_BY_ID[rid] || { nameEn: rid, nameZh: rid });
              return `<button class="btn" type="button" data-e4-pick="${esc(rid)}" style="padding:5px 10px;font-size:11.5px;">✨ ${esc(isEn() ? rel.nameEn : rel.nameZh)}</button>`;
            }).join("")}
            <button class="btn-sec" type="button" data-e4-pick="skip" style="padding:5px 10px;font-size:11.5px;">⏭ ${isEn() ? "Skip" : "跳过"}</button>
          </div>
        ` : r.status === "shop" && r.pendingShop ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${(r.pendingShop.items || []).map((it) => {
              const rel = e3.RELIC_BY_ID[it.relicId] || { nameEn: it.relicId, nameZh: it.relicId };
              return `<button class="btn-sec" type="button" data-e4-shop-buy="${esc(it.relicId)}" ${r.gold < it.price ? "disabled" : ""} style="padding:5px 10px;font-size:11.5px;">${esc(isEn() ? rel.nameEn : rel.nameZh)} (🪙${it.price})</button>`;
            }).join("")}
            <button class="btn" type="button" data-e4-shop="leave" style="padding:5px 10px;font-size:11.5px;">→ ${isEn() ? "Leave Shop" : "离开商店"}</button>
          </div>
        ` : r.status === "rest" ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn" type="button" data-e4-rest="shield" style="padding:5px 10px;font-size:11.5px;">🛡 +1 Shield</button>
            <button class="btn-sec" type="button" data-e4-rest="purge" style="padding:5px 10px;font-size:11.5px;">✨ Purge / +25g</button>
            <button class="btn-sec" type="button" data-e4-rest="gold" style="padding:5px 10px;font-size:11.5px;">🪙 +30g</button>
          </div>
        ` : r.status === "event" && r.pendingEvent ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${(r.pendingEvent.options || []).map((opt) => `<button class="btn" type="button" data-e4-ev="${esc(opt.id)}" ${opt.goldCost && r.gold < opt.goldCost ? "disabled" : ""} style="padding:5px 10px;font-size:11.5px;">${esc(isEn() ? (opt.labelEn || opt.id) : (opt.labelZh || opt.id))}</button>`).join("")}
          </div>
        ` : r.status === "defeated" ? `
          <div class="h4-novice-tip">💀 ${esc(isEn() ? (e3.analyzeExpeditionFailure(r)?.summaryEn || "Expedition fallen.") : (e3.analyzeExpeditionFailure(r)?.summaryZh || "远征止步。"))}</div>
        ` : `
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${e3.getSelectableNodeIds(r).map((nid) => `<button class="btn" type="button" data-e4-node="${nid}" style="padding:5px 10px;font-size:11.5px;">Enter Node ${esc(nid)}</button>`).join("")}
            ${r.status === "victory" ? `<button class="btn" id="exp4EndlessBtn" type="button" style="padding:5px 10px;font-size:11.5px;">♾ Enter Endless Loop</button>` : ""}
          </div>
        `}
        <div id="exp4Out" class="share-tip" style="text-align:left;">Sets Active: ${sets.map((s) => s.nameEn).join(", ") || "None"} · Final Boss: ${esc(r.selectedFinalBoss)}</div>
      `;
      document.getElementById("exp4RoleSel").onchange = (e) => { activeExp4 = e4.createExpeditionV4Run({ roleId: e.target.value, seed: `EXP4-${Date.now().toString(36)}` }); draw(); };
      document.getElementById("exp4StartBtn").onclick = () => { activeExp4 = e4.createExpeditionV4Run({ roleId: r.roleId, seed: `EXP4-${Date.now().toString(36)}` }); draw(); };
      body.querySelectorAll("[data-e4-node]").forEach((b) => { b.onclick = () => { e3.enterNode(r, b.getAttribute("data-e4-node")); draw(); }; });
      body.querySelectorAll("[data-e4-dir]").forEach((b) => { b.onclick = () => { e4.stepExpeditionV4Move(r, Number(b.getAttribute("data-e4-dir"))); draw(); }; });
      body.querySelectorAll("[data-e4-pick]").forEach((b) => { b.onclick = () => { const rid = b.getAttribute("data-e4-pick"); e3.pickDraftRelic(r, rid); if (rid !== "skip" && r.relicLevels) r.relicLevels[rid] = 1; draw(); }; });
      body.querySelectorAll("[data-e4-shop-buy]").forEach((b) => { b.onclick = () => { const rid = b.getAttribute("data-e4-shop-buy"); const res = e3.resolveShopAction(r, "buy_relic", { relicId: rid }); if (res.ok && r.relicLevels) r.relicLevels[rid] = 1; draw(); }; });
      body.querySelectorAll("[data-e4-shop]").forEach((b) => { b.onclick = () => { e3.resolveShopAction(r, b.getAttribute("data-e4-shop")); draw(); }; });
      body.querySelectorAll("[data-e4-rest]").forEach((b) => { b.onclick = () => { e3.resolveRestAction(r, b.getAttribute("data-e4-rest")); draw(); }; });
      body.querySelectorAll("[data-e4-ev]").forEach((b) => { b.onclick = () => { e3.resolveEventChoice(r, b.getAttribute("data-e4-ev")); draw(); }; });
      const cb = document.getElementById("exp4CastBtn"); if (cb) cb.onclick = () => { const res = e4.castRoleActiveSkill(r); draw(); if (!res.ok) document.getElementById("exp4Out").textContent = res.error; };
      body.querySelectorAll("[data-e4-cons]").forEach((b) => { b.onclick = () => { e4.useConsumable(r, b.getAttribute("data-e4-cons")); draw(); }; });
      const eb = document.getElementById("exp4EndlessBtn"); if (eb) eb.onclick = () => { e4.enterEndlessLoop(r); draw(); };
      document.getElementById("exp4ChainBtn").onclick = () => {
        const res = e4.resolveChainedEventOption(r, "chain_clockmaker_1", "fund_clockmaker");
        document.getElementById("exp4Out").textContent = res.ok ? "Clockmaker funded! Hidden Act 3 Route & Secret Final Boss path unlocked." : res.error;
      };
      document.getElementById("exp4AnalyzerBtn").onclick = () => {
        const an = e4.analyzeExpeditionBuilds([r]);
        document.getElementById("exp4Out").textContent = `Build Analyzer (n=${an.sampleSize}): ${an.epistemicNote}`;
      };
    };
    draw();
    document.getElementById("exp4Modal").classList.add("open");
  }

  // =========================================================================
  // 5. PUZZLE FOUNDRY 4.0 MODAL (Sec 6)
  // =========================================================================
  function openFoundryModal() {
    ensureModals();
    const pf = Pf();
    const body = document.getElementById("foundryV4ModalBody");
    if (!pf || !body) return;
    if (!activeFoundryPuzzle) activeFoundryPuzzle = pf.generateProceduralPuzzle("unique_first_move", "FOUNDRY-INIT");

    const draw = () => {
      const pz = activeFoundryPuzzle;
      const v = pz.verification || {};
      const badge = v.verificationStatus === "exact_proof" ? "✓ EXACT PROOF" : "≈ STATISTICAL ESTIMATE (Not Proof)";
      body.innerHTML = `
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          <select id="pfArchSel" class="theme-select" style="font-size:11.5px;padding:4px 7px;">
            ${pf.PUZZLE_ARCHETYPES.map((a) => `<option value="${a}" ${a === pz.archetype ? "selected" : ""}>${esc(a)}</option>`).join("")}
          </select>
          <button class="btn" id="pfGenBtn" type="button" style="padding:4px 10px;font-size:11px;">⚙ Generate & Verify</button>
          <button class="btn-sec" id="pfPubBtn" type="button" style="padding:4px 10px;font-size:11px;">🌐 Publish (D4 Dedup)</button>
        </div>
        <div class="h4-stat-strip">
          <span>Goal <strong>${pz.goalTile}</strong></span>
          <span>Solver <strong>${esc(v.solver || "bfs")}</strong></span>
          <span class="lb-mode-tag">${badge}</span>
          <span>Difficulty: <strong>${esc(pz.difficulty?.tier || "Balanced")}</strong> (${esc(pz.difficulty?.difficultyBasis || "algorithm_estimated")})</span>
        </div>
        <div style="display:flex;justify-content:center;">${renderBoardGrid(pz.grid, { maxW: 250 })}</div>
        <div id="pfOutMsg" class="share-tip" style="text-align:left;">D4 Canonical Hash: <code>${esc(pz.canonicalHashD4)}</code> · Optimal Moves: ${v.optimalMoves ?? v.moves ?? "?"} · Unique First Move: ${Boolean(v.uniqueFirstMove)}</div>
      `;
      document.getElementById("pfGenBtn").onclick = () => {
        const arch = document.getElementById("pfArchSel").value;
        activeFoundryPuzzle = pf.generateProceduralPuzzle(arch, `PF-${Date.now().toString(36)}`);
        draw();
      };
      document.getElementById("pfPubBtn").onclick = async () => {
        const res = await B()?.apiFetch?.("/api/v4/foundry/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ puzzle: activeFoundryPuzzle }) }).then((x) => x.json()).catch(() => null);
        document.getElementById("pfOutMsg").textContent = res && res.ok ? `Published Puzzle #${res.id} (D4 ${res.canonicalHashD4})` : (res?.error || "Publish failed.");
      };
    };
    draw();
    document.getElementById("foundryV4Modal").classList.add("open");
  }

  // =========================================================================
  // 6. AI LAB 4.0 STUDIO MODAL (Training, Model Registry, Evolution & Report)
  // =========================================================================
  function openLab4Modal(initialTab = "train") {
    ensureModals();
    const l4 = Lab4();
    const body = document.getElementById("lab4ModalBody");
    if (!l4 || !body) return;
    let tab = initialTab;

    const draw = () => {
      const nav = `<div style="display:flex;gap:4px;flex-wrap:wrap;">
        ${[["train", "🧠 Training Studio"], ["registry", "📦 Model Registry"], ["evo", "🧬 Evolution Lab"], ["gen", "🧭 Generalized AI"]].map(([k, lb]) => `<button type="button" class="${tab === k ? "btn" : "btn-sec"}" data-l4-tab="${k}" style="padding:4px 9px;font-size:11px;">${lb}</button>`).join("")}
      </div>`;

      if (tab === "train") {
        const s = activeTrainSess;
        body.innerHTML = nav + `
          <div style="display:flex;gap:5px;flex-wrap:wrap;font-size:11.5px;">
            <label>Arch <select id="l4Arch" class="theme-select" style="padding:3px;"><option value="light_4x4">Light 4×4</option><option value="standard_6x4">Standard 6×4</option></select></label>
            <label>Algo <select id="l4Algo" class="theme-select" style="padding:3px;"><option value="tc">Temporal Coherence</option><option value="td_lambda">TD(λ)</option><option value="td0">TD(0)</option></select></label>
            <label>LR Schedule <select id="l4Sched" class="theme-select" style="padding:3px;"><option value="cosine_anneal">Cosine</option><option value="linear_decay">Linear</option><option value="constant">Constant</option></select></label>
            <label>Episodes <input id="l4Eps" class="lb-input" type="number" min="5" max="200" value="12" style="width:55px;padding:3px;" /></label>
          </div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button class="btn" id="l4TrainStart" type="button" style="padding:4px 9px;font-size:11px;">▶ Train Batch</button>
            <button class="btn-sec" id="l4TrainPause" type="button" style="padding:4px 9px;font-size:11px;">⏸ Pause</button>
            <button class="btn-sec" id="l4TrainCancel" type="button" style="padding:4px 9px;font-size:11px;">✖ Cancel & Free RAM</button>
            <button class="btn-sec" id="l4SaveReg" type="button" style="padding:4px 9px;font-size:11px;">💾 Register Model</button>
          </div>
          <div id="l4TrainOut" class="share-tip" style="text-align:left;">${s ? `Status: ${s.status} · Episodes: ${s.completedEpisodes}/${s.config.totalEpisodes} · Elapsed: ${s.elapsedMs}ms · Last Val Avg: ${s.history.slice(-1)[0]?.valAvg ?? "pending"}` : "No background training runs without explicit Start."}</div>
        `;
        document.getElementById("l4TrainStart").onclick = () => {
          if (!activeTrainSess || activeTrainSess.status === "cancelled" || activeTrainSess.status === "completed") {
            activeTrainSess = l4.createTrainingSession({ arch: document.getElementById("l4Arch").value, algorithm: document.getElementById("l4Algo").value, lrSchedule: document.getElementById("l4Sched").value, episodes: Number(document.getElementById("l4Eps").value || 12) });
          } else if (activeTrainSess.status === "paused") {
            l4.resumeTrainingSession(activeTrainSess);
          }
          l4.stepTrainingSession(activeTrainSess, 6);
          draw();
        };
        document.getElementById("l4TrainPause").onclick = () => { if (activeTrainSess) l4.pauseTrainingSession(activeTrainSess); draw(); };
        document.getElementById("l4TrainCancel").onclick = () => { if (activeTrainSess) l4.cancelTrainingSession(activeTrainSess); draw(); };
        document.getElementById("l4SaveReg").onclick = () => {
          if (!activeTrainSess || !activeTrainSess.net) return;
          const res = getRegistry().registerFromSession(activeTrainSess);
          document.getElementById("l4TrainOut").textContent = res.ok ? `Registered ${res.model.name} (hash ${res.model.modelHash})` : res.error;
        };
      } else if (tab === "registry") {
        const list = getRegistry().listModels();
        body.innerHTML = nav + `
          <div style="font-size:11.5px;">Safe Model Registry (${list.length} models · Integrity-hashed, zero executable code import)</div>
          ${list.map((m) => `<div style="padding:6px;border-radius:8px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11px;">
            <strong>${esc(m.name)}</strong> (v${m.version} · ${esc(m.arch)}/${esc(m.algorithm)} · ${m.episodes} eps · hash <code>${esc(m.modelHash)}</code>)
          </div>`).join("") || `<div class="share-tip">Train and register a model in Training Studio first.</div>`}
        `;
      } else if (tab === "evo") {
        body.innerHTML = nav + `
          <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
            <select id="l4EvoMethod" class="theme-select" style="font-size:11px;padding:4px;"><option value="genetic">Genetic Algorithm</option><option value="bayesian_surrogate">Bayesian UCB Surrogate</option><option value="grid_search">Grid Search</option><option value="random_search">Random Search</option></select>
            <button class="btn" id="l4RunEvoBtn" type="button" style="padding:4px 10px;font-size:11px;">🧬 Run Held-Out Evolution</button>
          </div>
          <div id="l4EvoOut" class="share-tip" style="text-align:left;">Champion is selected strictly on disjoint held-out validation seeds.</div>
        `;
        document.getElementById("l4RunEvoBtn").onclick = () => {
          const r = l4.runEvolutionExperiment({ method: document.getElementById("l4EvoMethod").value, candidates: 4, trainGames: 2, valGames: 2, maxMoves: 45 });
          const rep = l4.generateResearchReport({ hypothesis: `${r.method} held-out optimization`, sampleSize: r.totalCandidatesEvaluated, metrics: r.champion.validation, seed: r.seed });
          document.getElementById("l4EvoOut").innerHTML = `<strong>${esc(r.method)}</strong> · Held-Out Champion Avg Score: <strong>${r.champion.validation.avgScore}</strong> (Train/Test Isolated: ${r.trainTestIsolated})<pre style="white-space:pre-wrap;font-size:10px;margin-top:6px;">${esc(rep.markdown.slice(0, 600))}</pre>`;
        };
      } else {
        body.innerHTML = nav + `
          <div style="font-size:11.5px;"><strong>Generalized AI Capability Matrix (No Silent Random Fallbacks)</strong></div>
          ${l4.GENERALIZED_AI_CAPABILITIES.map((c) => `<div style="padding:5px;border-radius:8px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11px;">
            <strong>${esc(c.id)}</strong> · Modes: ${esc(c.modes.join(", "))} · Terrains: ${c.terrains ? "✓" : "✕"} · MultiBoard: ${c.multiBoard ? "✓" : "✕"} · Adversarial: ${c.adversarial ? "✓" : "✕"}
          </div>`).join("")}
        `;
      }
      body.querySelectorAll("[data-l4-tab]").forEach((btn) => { btn.onclick = () => { tab = btn.getAttribute("data-l4-tab"); draw(); }; });
    };
    draw();
    document.getElementById("lab4Modal").classList.add("open");
  }

  // =========================================================================
  // 7. ARENA 4.0 TOURNAMENTS / DELAYED SPECTATOR / FAIRNESS & ANALYTICS 4.0
  // =========================================================================
  function openArena4Modal() {
    ensureModals();
    const a4 = Ar4();
    const body = document.getElementById("arena4ModalBody");
    if (!a4 || !body) return;
    if (!activeTourn) {
      activeTourn = a4.createTournament({ title: "Strategic Horizons Swiss Open", format: "swiss", totalRounds: 2 });
      ["Alpha", "Beta", "Gamma", "Delta"].forEach((nm) => a4.registerParticipant(activeTourn, { id: nm.toLowerCase(), name: nm }));
    }
    const draw = () => {
      const tr = activeTourn;
      body.innerHTML = `
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          <select id="a4FmtSel" class="theme-select" style="font-size:11px;padding:4px;">
            ${a4.TOURNAMENT_FORMATS.map((f) => `<option value="${f}" ${f === tr.format ? "selected" : ""}>${esc(f)}</option>`).join("")}
          </select>
          <button class="btn" id="a4NextRndBtn" type="button" style="padding:4px 9px;font-size:11px;">▶ Start / Simulate Round</button>
          <button class="btn-sec" id="a4SettleBtn" type="button" style="padding:4px 9px;font-size:11px;">🏆 Settle & Audit Digest</button>
          <button class="btn-sec" id="a4FairBtn" type="button" style="padding:4px 9px;font-size:11px;">⚖ Fairness Study</button>
        </div>
        <div class="h4-stat-strip">
          <span>Format: <strong>${esc(tr.format)}</strong></span>
          <span>Status: <strong>${esc(tr.status)}</strong></span>
          <span>Round: <strong>${tr.currentRound}/${tr.totalRounds}</strong></span>
          ${tr.auditDigest ? `<span>Audit: <code>${esc(tr.auditDigest)}</code></span>` : ""}
        </div>
        <div id="a4Out" class="share-tip" style="text-align:left;">${tr.standings.length ? tr.standings.map((s) => `#${s.rank} ${esc(s.name)} (${s.points} pts, Buchholz ${s.buchholz})`).join(" · ") : `${tr.participants.length} players registered.`}</div>
      `;
      document.getElementById("a4FmtSel").onchange = (e) => {
        activeTourn = a4.createTournament({ title: `Arena (${e.target.value})`, format: e.target.value, totalRounds: 2 });
        ["Alpha", "Beta", "Gamma", "Delta"].forEach((nm) => a4.registerParticipant(activeTourn, { id: nm.toLowerCase(), name: nm }));
        draw();
      };
      document.getElementById("a4NextRndBtn").onclick = () => {
        const r = a4.startNextRound(tr);
        if (r.ok) {
          for (const m of r.round.matches) {
            if (m.status === "pending") a4.reportTournamentMatch(tr, m.matchId, 3800 + Math.floor(Math.random() * 900), 3400 + Math.floor(Math.random() * 900));
          }
        }
        draw();
      };
      document.getElementById("a4SettleBtn").onclick = () => { a4.settleTournament(tr); draw(); };
      document.getElementById("a4FairBtn").onclick = async () => {
        const r = await B()?.apiFetch?.("/api/v4/fairness/report?mode=tactics").then((x) => x.json()).catch(() => null);
        const rep = r?.report || a4.analyzeCompetitiveFairness([], 30);
        document.getElementById("a4Out").textContent = `Fairness Research (n=${rep.sampleSize}/${rep.minSampleRequired}): ${rep.conclusion || rep.overallConclusion}`;
      };
    };
    draw();
    document.getElementById("arena4Modal").classList.add("open");
  }

  async function openAnalytics4Modal() {
    ensureModals();
    const an = An4();
    const body = document.getElementById("analytics4ModalBody");
    if (!an || !body) return;
    const runs = Store() && typeof Store().queryRunHistory === "function"
      ? ((await Store().queryRunHistory({ page: 1, pageSize: 500 }).catch(() => null))?.items || [])
      : [];
    const draw = (exclAssist = true) => {
      const prof = an.buildStrategyResearchProfile(runs, { excludeAssistAndSandbox: exclAssist });
      body.innerHTML = `
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <label style="font-size:11.5px;"><input type="checkbox" id="an4Excl" ${exclAssist ? "checked" : ""} /> Exclude Assist & Sandbox</label>
          <button class="btn-sec" id="an4CsvBtn" type="button" style="padding:4px 9px;font-size:11px;">⬇ Export CSV</button>
          <button class="btn-sec" id="an4JsonBtn" type="button" style="padding:4px 9px;font-size:11px;">⬇ Export JSON</button>
        </div>
        <div class="h4-stat-strip">
          <span>Sample n=<strong>${prof.sampleSize}</strong></span>
          <span>Mean <strong>${prof.scoreStats.mean}</strong> (95% CI: ${prof.scoreStats.ci95Low}–${prof.scoreStats.ci95High})</span>
          <span>Median P50: <strong>${prof.quantiles.p50}</strong> · P90: <strong>${prof.quantiles.p90}</strong></span>
        </div>
        <div class="share-tip" style="text-align:left;">${esc(prof.uncertaintyNote)}</div>
        <div style="font-size:11.5px;">Growth Trend: Early ${prof.growthTrend.earlyAvgScore} → Recent ${prof.growthTrend.recentAvgScore} (Δ ${prof.growthTrend.delta >= 0 ? "+" : ""}${prof.growthTrend.delta})</div>
      `;
      document.getElementById("an4Excl").onchange = (e) => draw(e.target.checked);
      document.getElementById("an4CsvBtn").onclick = () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([an.exportAnalyticsCsv(runs, { excludeAssistAndSandbox: exclAssist })], { type: "text/csv" }));
        a.download = "2048-arena-analytics-v4.csv"; a.click();
      };
      document.getElementById("an4JsonBtn").onclick = () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([an.exportAnalyticsJson(runs, { excludeAssistAndSandbox: exclAssist })], { type: "application/json" }));
        a.download = "2048-arena-analytics-v4.json"; a.click();
      };
    };
    draw(true);
    document.getElementById("analytics4Modal").classList.add("open");
  }

  // =========================================================================
  // 8. ZERO-CLUTTER MODULE ENHANCEMENT (Skip injecting onto minimal Home landing!)
  // =========================================================================
  function enhanceModulesWithV4() {
    // Minimal Home already links directly to dedicated sub-portals (play/expedition/puzzles/lab);
    // only inject the inline Strategic Horizons card in legacy ?spa=1 single-page fallback mode.
    const paneHome = document.getElementById("modPaneHome");
    const grid = paneHome ? paneHome.querySelector(".evo-home-grid") : null;
    if (paneHome && grid && !document.getElementById("h4HomeCard")) {
      const card = document.createElement("div");
      card.id = "h4HomeCard";
      card.className = "evo-card evo-card-h4";
      card.innerHTML = `
        <div class="evo-card-head">
          <strong class="evo-card-title" data-i18n="h4_home_title">${esc(T("h4_home_title", "Strategic Horizons"))}</strong>
          <span class="lb-mode-tag">v5.0 · b500</span>
        </div>
        <div class="evo-h4-btns">
          <button class="btn" id="h4OpenNexusBtn" type="button">🔗 <span data-i18n="h4_btn_nexus">${esc(T("h4_btn_nexus", "Nexus Multi-Board"))}</span></button>
          <button class="btn-sec" id="h4OpenTacticsBtn" type="button">⚔ <span data-i18n="h4_btn_tactics">${esc(T("h4_btn_tactics", "Tactics Duel"))}</span></button>
          <button class="btn-sec" id="h4OpenWorldBtn" type="button">🌍 <span data-i18n="h4_btn_worlds">${esc(T("h4_btn_worlds", "Dynamic Worlds"))}</span></button>
          <button class="btn-sec" id="h4OpenExp4Btn" type="button">🧭 <span data-i18n="h4_btn_exp4">${esc(T("h4_btn_exp4", "Expedition"))}</span></button>
          <button class="btn-sec" id="h4OpenAn4Btn" type="button">🔬 <span data-i18n="h4_btn_analytics4">${esc(T("h4_btn_analytics4", "Research Workbench"))}</span></button>
        </div>
      `;
      grid.insertBefore(card, grid.children[1] || null);
      const goPortal = (id, q, fallback) => {
        const Portal = root.Game2048Portal;
        if (Portal && typeof Portal.navigatePortal === "function" && !Portal.isSpaFallbackMode()) {
          Portal.navigatePortal(id, q);
        } else {
          fallback();
        }
      };
      document.getElementById("h4OpenNexusBtn").onclick = () => goPortal("play", "studio=nexus", () => openNexusModal());
      document.getElementById("h4OpenTacticsBtn").onclick = () => goPortal("play", "studio=tactics", () => openTacticsModal("vs_ai"));
      document.getElementById("h4OpenWorldBtn").onclick = () => goPortal("play", "studio=worlds", () => openDynamicWorldModal());
      document.getElementById("h4OpenExp4Btn").onclick = () => goPortal("play", "studio=expedition", () => openExpeditionV4Modal());
      document.getElementById("h4OpenAn4Btn").onclick = () => goPortal("lab", "tab=analytics", () => openAnalytics4Modal());
    }

    // 2. Arena: Tournament Engine + Delayed Spectator + Fairness launcher
    const paneArena = document.getElementById("modPaneCompete");
    if (paneArena && !document.getElementById("h4ArenaCard")) {
      const card = document.createElement("div");
      card.id = "h4ArenaCard";
      card.className = "evo-card";
      card.style.marginBottom = "10px";
      card.innerHTML = `
        <strong style="font-size:13px;" data-i18n="h4_arena_title">${esc(T("h4_arena_title", "Arena · 8-Format Tournaments, Tactics Ranked & Fairness"))}</strong>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn" id="h4ArenaTournBtn" type="button" style="padding:5px 10px;font-size:11.5px;">🏆 <span data-i18n="h4_btn_tourn4">${esc(T("h4_btn_tourn4", "Tournament Engine"))}</span></button>
          <button class="btn-sec" id="h4ArenaTacBtn" type="button" style="padding:5px 10px;font-size:11.5px;">⚔ <span data-i18n="h4_btn_tactics">${esc(T("h4_btn_tactics", "Tactics Duel"))}</span></button>
        </div>
      `;
      paneArena.insertBefore(card, paneArena.firstChild);
      document.getElementById("h4ArenaTournBtn").onclick = () => openArena4Modal();
      document.getElementById("h4ArenaTacBtn").onclick = () => openTacticsModal("vs_ai");
    }

    // 3. Academy: Puzzle Foundry launcher
    const paneAcad = document.getElementById("modPaneAcademy");
    if (paneAcad && !document.getElementById("h4AcadCard")) {
      const card = document.createElement("div");
      card.id = "h4AcadCard";
      card.className = "evo-card";
      card.style.marginBottom = "10px";
      card.innerHTML = `
        <strong style="font-size:13px;" data-i18n="h4_foundry_title">${esc(T("h4_foundry_title", "Puzzle Foundry · Procedural Generator & Exact Solvers"))}</strong>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn" id="h4OpenFoundryBtn" type="button" style="padding:5px 10px;font-size:11.5px;">🧩 <span data-i18n="h4_btn_foundry">${esc(T("h4_btn_foundry", "Open Puzzle Foundry"))}</span></button>
        </div>
      `;
      paneAcad.insertBefore(card, paneAcad.firstChild);
      document.getElementById("h4OpenFoundryBtn").onclick = () => openFoundryModal();
    }

    // 4. Lab: AI Lab Training Studio, Registry & Evolution launcher
    const paneLab = document.getElementById("modPaneLab");
    if (paneLab && !document.getElementById("h4LabCard")) {
      const card = document.createElement("div");
      card.id = "h4LabCard";
      card.className = "evo-card";
      card.style.marginBottom = "10px";
      card.innerHTML = `
        <strong style="font-size:13px;" data-i18n="h4_lab_title">${esc(T("h4_lab_title", "AI Lab · Training Studio, Safe Registry & Evolution Lab"))}</strong>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn" id="h4LabTrainBtn" type="button" style="padding:5px 10px;font-size:11.5px;">🧠 <span data-i18n="h4_btn_train4">${esc(T("h4_btn_train4", "Training Studio"))}</span></button>
          <button class="btn-sec" id="h4LabEvoBtn" type="button" style="padding:5px 10px;font-size:11.5px;">🧬 <span data-i18n="h4_btn_evo4">${esc(T("h4_btn_evo4", "Evolution Lab"))}</span></button>
          <button class="btn-sec" id="h4LabRegBtn" type="button" style="padding:5px 10px;font-size:11.5px;">📦 <span data-i18n="h4_btn_reg4">${esc(T("h4_btn_reg4", "Model Registry"))}</span></button>
        </div>
      `;
      paneLab.insertBefore(card, paneLab.firstChild);
      document.getElementById("h4LabTrainBtn").onclick = () => openLab4Modal("train");
      document.getElementById("h4LabEvoBtn").onclick = () => openLab4Modal("evo");
      document.getElementById("h4LabRegBtn").onclick = () => openLab4Modal("registry");
    }

    // 5. Workshop: Arena Rule Language (ARL) Visual Node Graph & Sandbox Evaluator
    const paneWs = document.getElementById("modPaneWorkshop");
    if (paneWs && !document.getElementById("h4WsCard")) {
      const card = document.createElement("div");
      card.id = "h4WsCard";
      card.className = "evo-card";
      card.style.marginBottom = "10px";
      card.innerHTML = `
        <strong style="font-size:13px;" data-i18n="h4_arl_title">${esc(T("h4_arl_title", "Workshop · Arena Rule Language (ARL) Visual Node Sandbox"))}</strong>
        <div style="font-size:11px;color:var(--text-muted);">DAG Graph: ${arlGraphNodes.map((n) => `[${n.type}:${n.id}]`).join(" → ")} · Zero JS Execution</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn" id="h4ArlEvalBtn" type="button" style="padding:4px 9px;font-size:11px;">⚙ <span data-i18n="h4_btn_arl_eval">${esc(T("h4_btn_arl_eval", "Compile & AI Playtest ARL"))}</span></button>
          <button class="btn-sec" id="h4ArlPubBtn" type="button" style="padding:4px 9px;font-size:11px;">🌐 Publish ARL v4</button>
        </div>
        <div id="h4ArlOut" class="share-tip" style="text-align:left;"></div>
      `;
      paneWs.insertBefore(card, paneWs.firstChild);
      document.getElementById("h4ArlEvalBtn").onclick = () => {
        if (!ARL()) return;
        const c = ARL().compileGraphToARL({ nodes: arlGraphNodes, edges: arlGraphEdges }, { title: "Double-Merge Energy Forge" });
        const ev = c.ok ? ARL().evaluateARLPlayability(c.arl, { trials: 3 }) : { ok: false, errors: c.validation.errors };
        document.getElementById("h4ArlOut").textContent = ev.ok
          ? `ARL Sandbox OK · runnable=${ev.runnable} · loopFree=${ev.loopFree} · resourceBalanced=${ev.resourceBalanced} · avgScore=${ev.avgScore} · Note: ${ev.humanFunDisclaimer}`
          : `ARL Error: ${(ev.errors || []).map((e) => e.message).join("; ")}`;
      };
      document.getElementById("h4ArlPubBtn").onclick = async () => {
        if (!ARL()) return;
        const c = ARL().compileGraphToARL({ nodes: arlGraphNodes, edges: arlGraphEdges }, { title: "Double-Merge Energy Forge" });
        const res = await B()?.apiFetch?.("/api/v4/arl/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: c.arl.title, arl: c.arl }) }).then((x) => x.json()).catch(() => null);
        document.getElementById("h4ArlOut").textContent = res && res.ok ? `Published ARL #${res.id} (v${res.version})` : (res?.error || "Sign in to publish ARL.");
      };
    }
  }

  function init() {
    ensureModals();
    enhanceModulesWithV4();
    if (typeof window !== "undefined" && !window.__h4ModRenderBound) {
      window.__h4ModRenderBound = true;
      window.addEventListener("arena:moduleRendered", () => enhanceModulesWithV4());
    }
    const scheduleAttach = () => {
      enhanceModulesWithV4();
      setTimeout(enhanceModulesWithV4, 50);
    };
    const langSel = document.getElementById("langToggleBtn");
    if (langSel && !langSel.__h4LangBound) {
      langSel.__h4LangBound = true;
      langSel.addEventListener("change", scheduleAttach);
    }
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(init, 140));
    else setTimeout(init, 140);
  }

  root.Game2048HorizonsUI = {
    init,
    openNexusModal,
    openDynamicWorldModal,
    openTacticsModal,
    openExpeditionV4Modal,
    openFoundryModal,
    openLab4Modal,
    openArena4Modal,
    openAnalytics4Modal,
    enhanceModulesWithV4,
  };
})(typeof window !== "undefined" ? window : globalThis);
