/* 2048 Arena v3.0.0 — Mastery & Competition UI Orchestrator (Sec 2, 3, 4, 5, 6, 7, 8, 9, 10)
 * Integrates all v3.0.0 systems seamlessly into the 6-Module IA (Home/Play/Arena/Academy/Lab/Workshop):
 *  - 3-Tier In-Game HUD Density (Minimal / Standard / Advanced) + Ranked Tactical Hint Lock
 *  - Expedition 3.0 Flagship Playable Modal (3-Act DAG Map, 8 Node Types, 44 Relics, 6 Telegraphed Bosses, Compendium)
 *  - Arena 3.0 Per-Ruleset Glicko-2 Profile & Zero-Online Random Async Matchmaking
 *  - AI Lab 3.0 Benchmark Studio, Multi-Algo Explainability & AI Tournament League
 *  - Replay Studio 3.0 (6-Tier Move Quality, Eval/Risk Curves, What-If Branch, 1-Click Mistake Training)
 *  - Academy 3.0 (8-Dim Explainable Skill Model, Personalized Training Plan, 5-Variant Puzzle Rush 3.0)
 *  - Workshop 3.0 Declarative Visual Rule Studio + AI Auto-Playtest + Community Ratings/Subscriptions
 *  - Player Growth & Public Profile 3.0 (Strict Metric Separation, Weekly/Monthly Reports, Analytics Opt-Out)
 */
(function (root) {
  "use strict";

  const HUD_DENSITY_KEY = "arena2048_hud_density_v3";
  const ANALYTICS_OPTOUT_KEY = "arena2048_analytics_optout_v3";

  const B = () => root.ArenaBridge || null;
  const Eng = () => root.Game2048Engine || null;
  const Store = () => root.Game2048Storage || null;
  const Exp = () => root.Game2048Expedition || null;
  const Lab3 = () => root.Game2048AILabV3 || null;
  const Acad3 = () => root.Game2048AcademyV3 || null;
  const Ws3 = () => root.Game2048WorkshopV3 || null;
  const Gr3 = () => root.Game2048GrowthV3 || null;
  const Rp = () => root.Game2048ReplayStudio || null;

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

  let hudDensity = "standard";
  try { hudDensity = localStorage.getItem(HUD_DENSITY_KEY) || "standard"; } catch {}
  let activeExpRun = null;
  let activeBmSession = null;
  let activePr3Session = null;
  let pr3Timer = null;

  function renderGridBoxes(grid) {
    const N = grid.length;
    return `<div style="display:grid;grid-template-columns:repeat(${N},1fr);gap:5px;padding:7px;border-radius:11px;background:var(--board-bg);max-width:255px;margin:0 auto;width:100%;">
      ${grid.flat().map((v) => `<div style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;border-radius:7px;font-weight:800;font-size:${N >= 5 ? 11 : 14}px;background:${v < 0 ? "#334155" : (v > 0 ? "var(--bg-surface)" : "rgba(255,255,255,0.28)")};color:${v < 0 ? "#fff" : "var(--text-strong)"};">${v === -1 ? "■" : (v > 0 ? v : "")}</div>`).join("")}
    </div>`;
  }

  function ensureModals() {
    const mk = (id, titleKey, titleFb) => {
      if (document.getElementById(id)) return;
      const m = document.createElement("div");
      m.className = "modal-backdrop";
      m.id = id;
      m.setAttribute("role", "dialog");
      m.setAttribute("aria-modal", "true");
      m.innerHTML = `<div class="modal-dialog" style="max-width:600px;max-height:90vh;overflow-y:auto;">
        <div class="modal-head"><h3 data-i18n="${titleKey}">${esc(T(titleKey, titleFb))}</h3><button class="modal-close" type="button" data-close="${id}" aria-label="Close">×</button></div>
        <div id="${id}Body" style="display:flex;flex-direction:column;gap:8px;"></div>
      </div>`;
      document.body.appendChild(m);
      m.querySelector(`[data-close="${id}"]`).onclick = () => {
        if (id === "pr3Modal" && pr3Timer) { clearInterval(pr3Timer); pr3Timer = null; }
        m.classList.remove("open");
      };
    };
    mk("expeditionV3Modal", "m3_exp_modal_title", "Expedition 3.0 · Branching Roguelike");
    mk("lab3Modal", "m3_lab_modal_title", "AI Lab 3.0 · Benchmark, Explainability & League");
    mk("replayV3Modal", "m3_rp3_modal_title", "Replay Studio 3.0 · 6-Tier Move Analysis");
    mk("pr3Modal", "m3_pr3_modal_title", "Puzzle Rush 3.0 · 5 Challenge Formats");
    mk("growthV3Modal", "m3_growth_modal_title", "Player Growth & Public Profile 3.0");
  }

  // =========================================================================
  // 1. IN-GAME 3-TIER HUD DENSITY (Minimal | Standard | Advanced) + RANKED LOCK
  // =========================================================================
  function mountInGameHudDensity() {
    const gameView = document.getElementById("gameView");
    if (!gameView || document.getElementById("m3HudBar")) return;
    const bar = document.createElement("div");
    bar.id = "m3HudBar";
    bar.className = "m3-hud-bar";
    bar.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <span style="font-size:11px;font-weight:800;color:var(--text-muted);" data-i18n="m3_hud_density_lbl">${esc(T("m3_hud_density_lbl", "HUD Density"))}</span>
        <div style="display:flex;gap:4px;" role="group" aria-label="HUD Density">
          ${["minimal", "standard", "advanced"].map((d) => `<button type="button" class="${hudDensity === d ? "btn" : "btn-sec"}" data-m3-hud="${d}" style="padding:2px 7px;font-size:10.5px;">${d}</button>`).join("")}
        </div>
      </div>
      <div id="m3HudTelemetry" style="display:flex;gap:8px;flex-wrap:wrap;font-size:11px;margin-top:4px;color:var(--text-main);"></div>
    `;
    const boardWrap = gameView.querySelector(".board-wrapper") || gameView.firstElementChild;
    if (boardWrap && boardWrap.parentNode) boardWrap.parentNode.insertBefore(bar, boardWrap);
    else gameView.appendChild(bar);

    bar.querySelectorAll("[data-m3-hud]").forEach((btn) => {
      btn.onclick = () => {
        hudDensity = btn.getAttribute("data-m3-hud");
        try { localStorage.setItem(HUD_DENSITY_KEY, hudDensity); } catch {}
        bar.querySelectorAll("[data-m3-hud]").forEach((b) => { b.className = b.getAttribute("data-m3-hud") === hudDensity ? "btn" : "btn-sec"; });
        refreshInGameHudTelemetry();
      };
    });
    setInterval(refreshInGameHudTelemetry, 1200);
  }

  function refreshInGameHudTelemetry() {
    const out = document.getElementById("m3HudTelemetry");
    const gv = document.getElementById("gameView");
    if (!out || !gv || !gv.classList.contains("active") || !Eng()) return;
    const grid = B()?.getGrid?.();
    if (!Array.isArray(grid) || !grid.length) return;
    const score = Number(document.getElementById("scoreVal")?.textContent?.replace(/,/g, "") || 0);
    const best = Number(document.getElementById("bestVal")?.textContent?.replace(/,/g, "") || 0);
    const isRanked = Boolean(
      (B() && typeof B().isRankedRun === "function" && B().isRankedRun()) ||
      document.getElementById("rankedBadge")?.classList?.contains("show") ||
      document.body.classList.contains("ranked-run")
    );
    const raw = Eng().computeLiveHudTelemetry(grid, { score, bestScore: best });
    const filtered = Eng().filterHudTelemetryForCompetitive(raw, { density: hudDensity, isRanked });
    if (!filtered) return;
    if (hudDensity === "minimal") {
      out.innerHTML = `<span style="color:var(--text-muted);">Minimal HUD · Focus Mode</span>`;
      return;
    }
    const pills = [
      `<span>Empty: <strong>${filtered.emptyCount}</strong></span>`,
      `<span>PB: <strong>${filtered.pbBreakthroughPct}%</strong></span>`,
    ];
    if (filtered.restrictedTacticalHidden) {
      pills.push(`<span class="lb-mode-tag">🛡 Ranked: Tactical Hints Locked</span>`);
    } else if (hudDensity === "advanced") {
      pills.push(`<span>Dirs: <strong>${(filtered.legalDirSymbols || []).join(" ")}</strong></span>`);
      pills.push(`<span>Stability: <strong>${filtered.structuralStability}%</strong></span>`);
      pills.push(`<span>Corner: <strong>${filtered.cornerState?.status || "--"}</strong></span>`);
      pills.push(`<span>Risk: <strong>${filtered.dangerLevel} (${filtered.dangerScore}%)</strong></span>`);
    }
    out.innerHTML = pills.join(" · ");
  }

  // =========================================================================
  // 2. EXPEDITION 3.0 FLAGSHIP MODAL (MAP, 8 NODES, 44 RELICS, 6 BOSSES, COMPENDIUM)
  // =========================================================================
  function openExpeditionV3Modal(initialView = "play") {
    ensureModals();
    const exp = Exp();
    const body = document.getElementById("expeditionV3ModalBody");
    if (!exp || !body) return;

    const renderView = (tab = "play") => {
      if (tab === "relics") {
        body.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>44 Relics Compendium (5 Rarities × 6 Archetypes)</strong>
            <button class="btn-sec" id="expBackPlay" type="button" style="padding:3px 8px;font-size:11px;">← Expedition</button>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:6px;max-height:420px;overflow-y:auto;">
            ${exp.EXPEDITION_RELICS.map((r) => `<div style="padding:7px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11px;">
              <div style="display:flex;justify-content:space-between;"><strong>${esc(isEn() ? r.nameEn : r.nameZh)}</strong><span class="lb-mode-tag">${esc(r.rarity)}</span></div>
              <div style="font-size:10px;color:var(--text-muted);">${esc(r.archetype)} · cap ${r.maxStacks}</div>
              <div style="margin-top:3px;">${esc(isEn() ? r.descEn : r.descZh)}</div>
            </div>`).join("")}
          </div>`;
        document.getElementById("expBackPlay").onclick = () => renderView("play");
        return;
      }

      if (tab === "bosses") {
        body.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>6 Telegraphed Bosses Compendium</strong>
            <button class="btn-sec" id="expBackPlay" type="button" style="padding:3px 8px;font-size:11px;">← Expedition</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${exp.EXPEDITION_BOSSES.map((b) => `<div style="padding:8px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11.5px;">
              <strong>Act ${b.act} · ${esc(isEn() ? b.nameEn : b.nameZh)}</strong> (Target ${b.baseTargetTile} / ${b.baseMaxMoves} moves)
              <div style="color:var(--text-muted);margin-top:2px;">${esc(isEn() ? b.mechanicEn : b.mechanicZh)}</div>
            </div>`).join("")}
          </div>`;
        document.getElementById("expBackPlay").onclick = () => renderView("play");
        return;
      }

      if (!activeExpRun) {
        const dailySeed = exp.getDailyExpeditionSeed();
        const wk = exp.getWeeklyExpeditionConfig();
        body.innerHTML = `
          <div class="share-tip" style="text-align:left;" data-i18n="m3_exp_intro">${esc(T("m3_exp_intro", "3-Act procedural branching map · 8 Node Types · 44 Relics across 6 Archetypes · 6 Telegraphed Bosses."))}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <label style="font-size:11.5px;">Ascension <select id="expAscSel" class="theme-select" style="padding:3px;">
              ${exp.ASCENSION_TIERS.map((a) => `<option value="${a.level}">${esc(isEn() ? a.nameEn : a.nameZh)}</option>`).join("")}
            </select></label>
            <button class="btn" id="expStartStd" type="button" style="padding:5px 10px;font-size:11.5px;">▶ Start Expedition</button>
            <button class="btn-sec" id="expStartDaily" type="button" style="padding:5px 9px;font-size:11px;">📅 Daily (${esc(dailySeed.slice(-10))})</button>
            <button class="btn-sec" id="expStartWeekly" type="button" style="padding:5px 9px;font-size:11px;">🌟 Weekly</button>
          </div>
          <div style="font-size:11px;padding:7px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);">
            <strong>Weekly Special:</strong> ${esc(isEn() ? wk.titleEn : wk.titleZh)} (Seed <code>${esc(wk.seed)}</code>)
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn-sec" id="expOpenRelics" type="button" style="padding:4px 9px;font-size:11px;">📚 44 Relics</button>
            <button class="btn-sec" id="expOpenBosses" type="button" style="padding:4px 9px;font-size:11px;">👑 6 Bosses</button>
            <button class="btn-sec" id="expRunBalSim" type="button" style="padding:4px 9px;font-size:11px;">⚖ 6-Archetype Balance Sim</button>
          </div>
          <div id="expBalOut" class="share-tip" style="text-align:left;"></div>
        `;
        const launch = (mode) => {
          const asc = Number(document.getElementById("expAscSel")?.value || 0);
          activeExpRun = exp.createExpeditionRun({ mode, ascension: asc });
          renderView("play");
        };
        document.getElementById("expStartStd").onclick = () => launch("standard");
        document.getElementById("expStartDaily").onclick = () => launch("daily");
        document.getElementById("expStartWeekly").onclick = () => launch("weekly");
        document.getElementById("expOpenRelics").onclick = () => renderView("relics");
        document.getElementById("expOpenBosses").onclick = () => renderView("bosses");
        document.getElementById("expRunBalSim").onclick = () => {
          const r = exp.runExpeditionBalanceSuite({ seedsPerArchetype: 2, ascension: 0 });
          document.getElementById("expBalOut").textContent = `Simulated ${r.totalSimulatedEncounters} encounters across 6 archetypes · dominanceRatio=${r.dominanceRatio} · infiniteLoops=${r.infiniteLoopDetected}`;
        };
        return;
      }

      const run = activeExpRun;
      const arch = exp.detectBuildArchetype(run.relics);
      const header = `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:5px;padding:7px 9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11.5px;">
        <span>Act <strong>${run.act}/3</strong> · 🪙 <strong>${run.gold}</strong> · 🛡 <strong>${run.shields}/${run.maxShields}</strong> · ⚡ <strong>${run.energy}</strong> · Score <strong>${run.totalScore}</strong></span>
        <span>Build: <span class="lb-mode-tag">${esc(arch.primary)}</span> · Relics: <strong>${run.relics.length}</strong> <button class="btn-sec" id="expAbandonBtn" type="button" style="padding:2px 6px;font-size:10px;">Reset</button></span>
      </div>`;

      if (run.status === "map") {
        const actObj = run.map.acts[run.act - 1];
        const selectable = new Set(exp.getSelectableNodeIds(run));
        const icons = { standard: "⚔️", elite: "🔥", boss: "👑", shop: "🛒", event: "❓", rest: "⛺", treasure: "🎁", risk_trade: "⚖️" };
        body.innerHTML = header + `
          <div style="font-size:11px;color:var(--text-muted);">Seed: <code>${esc(run.seed)}</code> · Select next reachable route node:</div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${actObj.rows.map((row, rIdx) => `
              <div style="display:grid;grid-template-columns:repeat(${row.length},1fr);gap:6px;">
                ${row.map((n) => {
                  const can = selectable.has(n.id);
                  return `<button type="button" class="${can ? "btn" : "btn-sec"}" data-exp-node="${n.id}" ${can ? "" : "disabled"} style="padding:6px;font-size:11px;opacity:${n.cleared ? 0.55 : (can ? 1 : 0.45)};">
                    ${icons[n.type] || "•"} ${esc(n.type.toUpperCase())} ${n.cleared ? "✓" : ""}
                  </button>`;
                }).join("")}
              </div>`).join("")}
          </div>`;
        body.querySelectorAll("[data-exp-node]").forEach((btn) => {
          btn.onclick = () => { exp.enterNode(run, btn.getAttribute("data-exp-node")); renderView("play"); };
        });
      } else if (run.status === "encounter") {
        const enc = run.activeEncounter;
        const bossBanner = enc.bossState
          ? `<div style="padding:6px 8px;border-radius:8px;background:rgba(220,38,38,0.12);border:1px solid #ef4444;font-size:11px;"><strong>👑 BOSS TELEGRAPH:</strong> ${esc(enc.bossState.telegraphText)}</div>`
          : "";
        body.innerHTML = header + bossBanner + `
          <div class="share-tip" style="text-align:left;">Goal: Tile <strong>${enc.targetTile}</strong> OR Score <strong>${enc.targetScore}</strong> · Moves: <strong>${enc.moves}/${enc.maxMoves}</strong> · Score: <strong>${enc.score}</strong></div>
          ${renderGridBoxes(enc.grid)}
          <div style="display:flex;gap:6px;justify-content:center;">
            ${["↑", "↓", "←", "→"].map((ic, d) => `<button class="btn-sec" type="button" data-exp-dir="${d}" ${(enc.bossState && enc.bossState.lockedDir === d) ? "disabled style='opacity:0.35;padding:7px 14px;'" : "style='padding:7px 14px;'"}>${ic}</button>`).join("")}
          </div>`;
        body.querySelectorAll("[data-exp-dir]").forEach((btn) => {
          btn.onclick = () => {
            const res = exp.stepExpeditionMove(run, Number(btn.getAttribute("data-exp-dir")));
            if (res && (res.runVictory || res.defeated)) {
              Store()?.saveExpeditionRun?.({ mode: run.mode, ascension: run.ascension, seed: run.seed, score: run.totalScore, victory: run.status === "victory", archetype: arch.primary, bossesDefeated: run.bossesDefeated, relics: run.relics, failureCause: run.failureCause }).catch(() => {});
              B()?.apiFetch?.("/api/expedition/submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode: run.mode, ascension: run.ascension, seed: run.seed, score: run.totalScore, victory: run.status === "victory", archetype: arch.primary, bossesDefeated: run.bossesDefeated.length, relics: run.relics, failureCause: run.failureCause }) }).catch(() => {});
            }
            renderView("play");
          };
        });
      } else if (run.status === "reward") {
        body.innerHTML = header + `<strong>🎁 Draft 1 Relic</strong>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${(run.pendingDraft || []).map((r) => `<button class="btn-sec" type="button" data-exp-pick="${r.id}" style="padding:8px;text-align:left;font-size:11.5px;">
              <strong>${esc(isEn() ? r.nameEn : r.nameZh)}</strong> <span class="lb-mode-tag">${esc(r.rarity)} · ${esc(r.archetype)}</span>
              <div style="font-size:10.5px;color:var(--text-muted);">${esc(isEn() ? r.descEn : r.descZh)}</div>
            </button>`).join("")}
            <button class="btn-sec" type="button" data-exp-pick="skip" style="padding:6px;font-size:11px;">Skip Relic</button>
          </div>`;
        body.querySelectorAll("[data-exp-pick]").forEach((btn) => { btn.onclick = () => { exp.pickDraftRelic(run, btn.getAttribute("data-exp-pick")); renderView("play"); }; });
      } else if (run.status === "shop") {
        const sh = run.pendingShop;
        body.innerHTML = header + `<strong>🛒 Merchant Camp</strong>
          <div style="display:flex;flex-direction:column;gap:5px;">
            ${(sh.items || []).map((it) => {
              const r = exp.RELIC_BY_ID[it.relicId];
              return `<button class="btn-sec" type="button" data-shop-buy="${it.relicId}" style="padding:7px;text-align:left;font-size:11px;">
                <strong>${esc(r ? (isEn() ? r.nameEn : r.nameZh) : it.relicId)}</strong> — 🪙 ${it.price}
                <div style="font-size:10px;color:var(--text-muted);">${esc(r ? (isEn() ? r.descEn : r.descZh) : "")}</div>
              </button>`;
            }).join("")}
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              ${sh.freeRerolls > 0 ? `<button class="btn-sec" id="expShopReroll" type="button" style="padding:5px 9px;font-size:11px;">🎲 Free Reroll (${sh.freeRerolls})</button>` : ""}
              <button class="btn-sec" id="expShopShield" type="button" style="padding:5px 9px;font-size:11px;">🛡 +1 Shield (🪙 ${sh.shieldPrice})</button>
              <button class="btn-sec" id="expShopPurge" type="button" style="padding:5px 9px;font-size:11px;">✨ Purge Curse (🪙 ${sh.purgePrice})</button>
              <button class="btn" id="expShopLeave" type="button" style="padding:5px 10px;font-size:11px;">Continue →</button>
            </div>
          </div>`;
        body.querySelectorAll("[data-shop-buy]").forEach((b) => { b.onclick = () => { exp.resolveShopAction(run, "buy_relic", { relicId: b.getAttribute("data-shop-buy") }); renderView("play"); }; });
        const rrBtn = document.getElementById("expShopReroll");
        if (rrBtn) rrBtn.onclick = () => { exp.resolveShopAction(run, "reroll"); renderView("play"); };
        document.getElementById("expShopShield").onclick = () => { exp.resolveShopAction(run, "buy_shield"); renderView("play"); };
        document.getElementById("expShopPurge").onclick = () => { exp.resolveShopAction(run, "purge_curse"); renderView("play"); };
        document.getElementById("expShopLeave").onclick = () => { exp.resolveShopAction(run, "leave"); renderView("play"); };
      } else if (run.status === "rest") {
        body.innerHTML = header + `<strong>⛺ Rest Camp</strong>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn" type="button" data-rest-act="shield" style="flex:1;">🛡 Restore +1 Shield</button>
            <button class="btn-sec" type="button" data-rest-act="purge" style="flex:1;">✨ Purge 1 Curse</button>
            <button class="btn-sec" type="button" data-rest-act="gold" style="flex:1;">🪙 Scavenge +30 Gold</button>
          </div>`;
        body.querySelectorAll("[data-rest-act]").forEach((b) => { b.onclick = () => { exp.resolveRestAction(run, b.getAttribute("data-rest-act")); renderView("play"); }; });
      } else if (run.status === "event") {
        const ev = run.pendingEvent;
        body.innerHTML = header + `<strong>${ev.isRiskTrade ? "⚖️" : "❓"} ${esc(isEn() ? ev.titleEn : ev.titleZh)}</strong>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${ev.options.map((o) => `<button class="btn-sec" type="button" data-ev-opt="${o.id}" style="padding:8px;text-align:left;font-size:11.5px;">${esc(isEn() ? o.labelEn : o.labelZh)}</button>`).join("")}
          </div>`;
        body.querySelectorAll("[data-ev-opt]").forEach((b) => { b.onclick = () => { exp.resolveEventChoice(run, b.getAttribute("data-ev-opt")); renderView("play"); }; });
      } else {
        const an = exp.analyzeExpeditionFailure(run);
        body.innerHTML = header + `<div style="padding:10px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);">
          <h3>${run.status === "victory" ? "🏆 EXPEDITION VICTORY!" : "💀 EXPEDITION ENDED"}</h3>
          <div style="font-size:12px;">Total Score: <strong>${run.totalScore}</strong> · Archetype: <strong>${esc(an.archetype)}</strong> · Bosses: <strong>${run.bossesDefeated.length}/3</strong></div>
          ${an.recommendations.length ? `<ul style="margin:6px 0 0 16px;font-size:11px;">${an.recommendations.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
          <button class="btn" id="expNewRunBtn" type="button" style="margin-top:8px;">New Expedition</button>
        </div>`;
        document.getElementById("expNewRunBtn").onclick = () => { activeExpRun = null; renderView("play"); };
      }

      const ab = document.getElementById("expAbandonBtn");
      if (ab) ab.onclick = () => { activeExpRun = null; renderView("play"); };
    };

    renderView(initialView);
    document.getElementById("expeditionV3Modal").classList.add("open");
  }

  // =========================================================================
  // 3. AI LAB 3.0 MODAL (BENCHMARK STUDIO, MULTI-ALGO EXPLAINABILITY, AI LEAGUE)
  // =========================================================================
  function openLab3Modal(initialTab = "bench") {
    ensureModals();
    const lab = Lab3();
    const body = document.getElementById("lab3ModalBody");
    if (!lab || !body) return;

    const renderTab = (tab) => {
      const nav = `<div style="display:flex;gap:5px;flex-wrap:wrap;">
        <button class="${tab === "bench" ? "btn" : "btn-sec"}" type="button" data-l3-tab="bench" style="padding:4px 9px;font-size:11px;">📊 Benchmark Studio 3.0</button>
        <button class="${tab === "explain" ? "btn" : "btn-sec"}" type="button" data-l3-tab="explain" style="padding:4px 9px;font-size:11px;">🧭 Multi-Algo Explainability</button>
        <button class="${tab === "league" ? "btn" : "btn-sec"}" type="button" data-l3-tab="league" style="padding:4px 9px;font-size:11px;">🏆 AI Tournament 3.0</button>
      </div>`;

      if (tab === "bench") {
        const sum = activeBmSession ? lab.summarizeBenchmarkSession(activeBmSession) : null;
        body.innerHTML = nav + `
          <div class="share-tip" style="text-align:left;">Unified 10-Algorithm Benchmark Studio · Paired Seeds · CI95 · P95 Latency · NPS · Pause/Resume · CSV/JSON Export</div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <button class="btn" id="l3RunBenchBtn" type="button" style="padding:5px 10px;font-size:11.5px;">▶ Run Paired Benchmark (Greedy / Expectimax / N-Tuple)</button>
            ${activeBmSession ? `<button class="btn-sec" id="l3ExportCsvBtn" type="button" style="padding:5px 9px;font-size:11px;">⬇ CSV</button>` : ""}
          </div>
          ${sum ? `<div style="font-size:11px;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);overflow-x:auto;">
            <div>Config Digest: <code>#${esc(sum.digest)}</code> · Completed: ${sum.completed}/${sum.total}</div>
            <table style="width:100%;border-collapse:collapse;margin-top:6px;font-size:10.5px;">
              <thead><tr><th style="text-align:left;">Agent</th><th>Mean</th><th>Med</th><th>95% CI</th><th>P95 ms</th><th>NPS</th></tr></thead>
              <tbody>${Object.values(sum.byAgent).map((a) => `<tr><td><strong>${esc(a.agentId)}</strong></td><td>${a.meanScore}</td><td>${a.medianScore}</td><td>[${a.ci95[0]}, ${a.ci95[1]}]</td><td>${a.p95DecisionMs}</td><td>${a.nps.toLocaleString()}</td></tr>`).join("")}</tbody>
            </table>
          </div>` : ""}`;
        document.getElementById("l3RunBenchBtn").onclick = () => {
          activeBmSession = lab.createBenchmarkSession({ agents: ["greedy", "expectimax", "ntuple_td"], gamesPerAgent: 2, depth: 1, maxMoves: 90 });
          while (activeBmSession.cursor < activeBmSession.queue.length) lab.stepBenchmarkSession(activeBmSession, 4);
          renderTab("bench");
        };
        const exBtn = document.getElementById("l3ExportCsvBtn");
        if (exBtn) exBtn.onclick = () => {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([lab.exportBenchmarkCsv(activeBmSession)], { type: "text/csv" }));
          a.download = `2048-benchmark-${activeBmSession.digest}.csv`;
          a.click();
        };
      } else if (tab === "explain") {
        const g = B()?.getGrid?.() || [[256, 128, 64, 32], [16, 8, 4, 2], [2, 0, 2, 0], [0, 0, 0, 0]];
        const rep = lab.explainBoardMultiAlgo(g, { depth: 1 });
        body.innerHTML = nav + `
          <div style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11.5px;">
            <div><strong>Primary Suggestion: ${esc(rep.primaryLabel)}</strong> · ${rep.hasDisagreement ? `<span style="color:#d97706;">⚠ Multi-Algo Divergence</span>` : `<span style="color:#16a34a;">✓ Consensus</span>`}</div>
            <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">${esc(rep.disagreementNote)}</div>
            <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:5px;margin-top:7px;">
              ${rep.directions.map((d) => d.legal ? `<div style="padding:6px;border-radius:8px;background:var(--bg-surface);border:1px solid var(--border);font-size:10.5px;">
                <strong>${esc(d.label)}</strong> (+${d.immediateGain})<br/>
                Empty: ${d.emptyAfter} · Mono: ${d.monotonicityPct}%<br/>
                Corner: ${esc(d.cornerState.status)} · Risk: ${d.dangerScore}%
              </div>` : `<div style="padding:6px;opacity:0.4;font-size:10.5px;">${esc(d.label)} Illegal</div>`).join("")}
            </div>
            <div style="font-size:10px;color:var(--text-muted);margin-top:6px;">ℹ ${esc(rep.epistemicDistinction.heuristic_search)} · ${esc(rep.epistemicDistinction.learned_value)}</div>
          </div>`;
      } else {
        body.innerHTML = nav + `
          <div class="share-tip" style="text-align:left;">AI-vs-AI League (Round-Robin / Knockout). Strictly isolated from Human Ranked Leaderboards!</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn" id="l3RunRrBtn" type="button" style="padding:5px 10px;font-size:11px;">▶ Run Round-Robin League</button>
            <button class="btn-sec" id="l3RunKoBtn" type="button" style="padding:5px 10px;font-size:11px;">🏆 Run Knockout Bracket</button>
          </div>
          <div id="l3LeagueOut" style="font-size:11.5px;"></div>`;
        const runLeague = (fmt) => {
          const res = lab.runAiTournament({ agents: ["greedy", "expectimax", "ntuple_td", "hybrid_search_ntuple"], format: fmt, seeds: ["L3-1", "L3-2"], maxMoves: 85 });
          B()?.apiFetch?.("/api/ai/tournaments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: `AI ${fmt}`, format: fmt, seeds: res.seeds, standings: res.standings, report: { summary: res.summaryReport } }) }).catch(() => {});
          document.getElementById("l3LeagueOut").innerHTML = `<div style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);">
            <div><strong>${esc(res.summaryReport)}</strong></div>
            ${res.standings.map((s, idx) => `<div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid var(--border);"><span>#${idx + 1} <strong>${esc(s.agentId)}</strong></span><span>Pts ${s.points} · Elo ${s.rating} · ${s.wins}W-${s.losses}L</span></div>`).join("")}
          </div>`;
        };
        document.getElementById("l3RunRrBtn").onclick = () => runLeague("round_robin");
        document.getElementById("l3RunKoBtn").onclick = () => runLeague("knockout");
      }

      body.querySelectorAll("[data-l3-tab]").forEach((b) => { b.onclick = () => renderTab(b.getAttribute("data-l3-tab")); });
    };

    renderTab(initialTab);
    document.getElementById("lab3Modal").classList.add("open");
  }

  // =========================================================================
  // 4. REPLAY STUDIO 3.0 MODAL (6-TIER QUALITY, EVAL/RISK CURVE, WHAT-IF, TRAIN BLUNDER)
  // =========================================================================
  function openReplayV3Modal() {
    ensureModals();
    const rp = Rp();
    const body = document.getElementById("replayV3ModalBody");
    if (!rp || !Eng() || !body) return;

    const st = Eng().createGameState({ mode: "normal", boardSize: 4 }, "REPLAY-V3-ANALYSIS");
    const evs = [];
    for (let i = 0; i < 36; i++) {
      const ld = Eng().getLegalDirections(st.grid, st.spec);
      if (!ld.length) break;
      const d = i % 5 === 0 ? ld[ld.length - 1] : ld[0];
      Eng().stepGameState(st, d);
      evs.push({ t: "move", d });
    }
    const desc = Eng().finalizeRunDescriptor(Eng().createRunDescriptor({ mode: "normal", boardSize: 4, seed: "REPLAY-V3-ANALYSIS", events: evs }), st);
    const tl = rp.buildTimeline(desc);
    const an = rp.analyzeFullReplayV3(tl, { maxSamples: 16 });
    const c = an.counts;
    const ar = an.autoReport;

    body.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;">
        <span>Move Quality Score: <strong>${an.qualityScorePct}%</strong> (${an.totalChecked} sampled)</span>
        <span class="lb-mode-tag">Seed ${esc(desc.seed)}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:5px;font-size:11px;text-align:center;">
        <div style="padding:5px;border-radius:8px;background:var(--bg-subtle);">Best <strong>${c.best}</strong></div>
        <div style="padding:5px;border-radius:8px;background:var(--bg-subtle);">Good <strong>${c.good}</strong></div>
        <div style="padding:5px;border-radius:8px;background:var(--bg-subtle);">Subopt <strong>${c.suboptimal}</strong></div>
        <div style="padding:5px;border-radius:8px;background:var(--bg-subtle);color:#dc2626;">Blunder <strong>${c.blunder}</strong></div>
        <div style="padding:5px;border-radius:8px;background:var(--bg-subtle);color:#d97706;">HighRisk <strong>${c.high_risk}</strong></div>
        <div style="padding:5px;border-radius:8px;background:var(--bg-subtle);color:#6366f1;">Uncertain <strong>${c.uncertain}</strong></div>
      </div>
      <div><strong>Evaluation % vs Risk % Curves</strong>${rp.renderEvalAndRiskCurvesSvg(an.evalCurve, an.riskCurve)}</div>
      <div style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11.5px;">
        <strong>Auto Post-Game Report</strong>
        <div style="margin-top:3px;">${esc(ar.trainingAdvice)}</div>
        <div style="font-size:10.5px;color:var(--text-muted);margin-top:2px;">End Cause: ${esc(ar.failureCause)}</div>
        ${ar.trainablePositions.length ? `<div style="display:flex;flex-direction:column;gap:4px;margin-top:6px;">
          ${ar.trainablePositions.map((m, idx) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;font-size:11px;">
            <span>${esc(m.reason)}</span>
            <button class="btn-sec" type="button" data-train-mistake="${idx}" style="padding:2px 7px;font-size:10.5px;">🎯 Train This</button>
          </div>`).join("")}
        </div>` : ""}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn-sec" id="rp3WhatIfBtn" type="button" style="padding:4px 9px;font-size:11px;">🔀 Simulate What-If Branch</button>
        <button class="btn-sec" id="rp3ClipBtn" type="button" style="padding:4px 9px;font-size:11px;">🔗 Copy Key Clip</button>
      </div>
      <div id="rp3ExtraOut" class="share-tip" style="text-align:left;"></div>
    `;
    body.querySelectorAll("[data-train-mistake]").forEach((btn) => {
      btn.onclick = () => {
        const m = ar.trainablePositions[Number(btn.getAttribute("data-train-mistake"))];
        document.getElementById("replayV3Modal").classList.remove("open");
        if (m && B()?.loadBoardIntoGame) B().loadBoardIntoGame(m.grid, { goalTile: m.goalTile, mode: "custom", title: `Mistake Step ${m.step}` });
      };
    });
    document.getElementById("rp3WhatIfBtn").onclick = () => {
      const f = tl.frames[Math.min(5, tl.frames.length - 1)];
      const sim = rp.simulateWhatIfBranch(f.grid, 2, 6);
      document.getElementById("rp3ExtraOut").textContent = sim && sim.ok
        ? `What-If (${sim.altLabel}, 6 moves): Projected +${sim.projectedGain} score · Max ${sim.projectedMaxTile} · ${sim.projectedEmpties} empties.`
        : "Alternative branch illegal at sample frame.";
    };
    document.getElementById("rp3ClipBtn").onclick = () => {
      const clip = rp.encodeKeyClip(tl, 0, Math.min(12, tl.frames.length));
      document.getElementById("rp3ExtraOut").textContent = `Key Clip Share Code (${clip.length} chars): ${clip.slice(0, 48)}...`;
    };
    document.getElementById("replayV3Modal").classList.add("open");
  }

  // =========================================================================
  // 5. PUZZLE RUSH 3.0 MODAL (5 FORMATS + DETERMINISTIC VS STOCHASTIC TAGS)
  // =========================================================================
  function openPuzzleRush3Modal() {
    ensureModals();
    const ac = Acad3();
    const body = document.getElementById("pr3ModalBody");
    if (!ac || !body) return;

    const renderLobby = () => {
      if (pr3Timer) { clearInterval(pr3Timer); pr3Timer = null; }
      body.innerHTML = `
        <div class="share-tip" style="text-align:left;">5 Challenge Formats · Clearly tags Deterministic Optimal (BFS Proven) vs Stochastic Strategy puzzles.</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px;">
          ${Object.values(ac.PUZZLE_RUSH_VARIANTS).map((v) => `<button class="${v.id === "timed_3m" ? "btn" : "btn-sec"}" type="button" data-pr3-start="${v.id}" style="padding:7px;font-size:11.5px;">${esc(isEn() ? v.labelEn : v.labelZh)}</button>`).join("")}
        </div>
        <label style="font-size:11.5px;">Custom Difficulty Filter:
          <select id="pr3DiffSel" class="theme-select" style="padding:3px;">
            <option value="all">All Tiers</option><option value="beginner">Beginner</option><option value="intermediate">Intermediate</option><option value="advanced">Advanced</option><option value="grandmaster">Grandmaster</option>
          </select>
        </label>
      `;
      body.querySelectorAll("[data-pr3-start]").forEach((btn) => {
        btn.onclick = () => {
          const diff = document.getElementById("pr3DiffSel")?.value || "all";
          activePr3Session = ac.createPuzzleRushSession(btn.getAttribute("data-pr3-start"), { difficulty: diff });
          if (activePr3Session.secLeft > 0) {
            pr3Timer = setInterval(() => {
              if (!activePr3Session || activePr3Session.status !== "playing") { clearInterval(pr3Timer); pr3Timer = null; return; }
              activePr3Session.secLeft--;
              const cEl = document.getElementById("pr3Clock");
              if (cEl) cEl.textContent = `${activePr3Session.secLeft}s`;
              if (activePr3Session.secLeft <= 0) { activePr3Session.status = "finished"; renderPlay(); }
            }, 1000);
          }
          renderPlay();
        };
      });
    };

    const renderPlay = () => {
      const s = activePr3Session;
      if (!s || s.status !== "playing") {
        if (pr3Timer) { clearInterval(pr3Timer); pr3Timer = null; }
        body.innerHTML = `<div style="text-align:center;padding:12px;">
          <h3>⚡ Puzzle Rush 3.0 Complete!</h3>
          <p>Solved: <strong>${s?.solved || 0}</strong> · Best Streak: <strong>${s?.bestStreak || 0}</strong></p>
          <button class="btn" id="pr3BackBtn" type="button">Back to Formats</button>
        </div>`;
        document.getElementById("pr3BackBtn").onclick = renderLobby;
        return;
      }
      const pz = s.curPuzzle;
      body.innerHTML = `
        <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:800;">
          <span>Solved: ${s.solved} (🔥 ${s.streak})</span>
          <span>${s.lives >= 99 ? "∞ Study" : "❤️".repeat(s.lives)}</span>
          <span id="pr3Clock">${s.secLeft > 0 ? `${s.secLeft}s` : s.variant}</span>
        </div>
        <div class="share-tip" style="text-align:left;">
          <strong>${esc(isEn() ? pz.titleEn : pz.titleZh)}</strong> · Goal <strong>${pz.goal}</strong> · Moves ${s.curState.moves}/${pz.maxMoves}<br/>
          <span class="lb-mode-tag">${esc(pz.solvabilityTag)}</span>
        </div>
        ${renderGridBoxes(s.curState.grid)}
        <div style="display:flex;gap:6px;justify-content:center;">
          ${["↑", "↓", "←", "→"].map((ic, d) => `<button class="btn-sec" type="button" data-pr3-dir="${d}" style="padding:7px 14px;">${ic}</button>`).join("")}
          <button class="btn-sec" id="pr3EndBtn" type="button" style="padding:7px 10px;font-size:11px;">End</button>
        </div>`;
      document.getElementById("pr3EndBtn").onclick = () => { s.status = "finished"; renderPlay(); };
      body.querySelectorAll("[data-pr3-dir]").forEach((btn) => {
        btn.onclick = () => { ac.stepPuzzleRush(s, Number(btn.getAttribute("data-pr3-dir"))); renderPlay(); };
      });
    };

    renderLobby();
    document.getElementById("pr3Modal").classList.add("open");
  }

  // =========================================================================
  // 6. GROWTH & PUBLIC PROFILE 3.0 MODAL (STRICT 4-WAY METRIC SEPARATION)
  // =========================================================================
  async function openGrowthV3Modal() {
    ensureModals();
    const gr = Gr3();
    const ac = Acad3();
    const body = document.getElementById("growthV3ModalBody");
    if (!gr || !ac || !body) return;
    const runs = Store() ? (await Store().queryRunHistory({ page: 1, pageSize: 300 })).items : [];
    const expRuns = Store() ? await Store().listExpeditionRuns(30) : [];
    const trRecs = Store() ? await Store().listTrainingRecords(60) : [];
    const skillModel = ac.computeEightDimSkillModel(runs, { trainingRecords: trRecs });
    const prof = gr.buildUnifiedPlayerProfile({ runs, expeditionRuns: expRuns, trainingRecords: trRecs, skillModel });
    const optOut = localStorage.getItem(ANALYTICS_OPTOUT_KEY) === "1";

    body.innerHTML = `
      <div class="share-tip" style="text-align:left;">Strict Separation Guarantee: Participation Level ≠ Competitive Glicko-2 Rating ≠ 8-Dim Skill Metrics ≠ Achievements. Zero forced check-ins or pay-to-win.</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:11.5px;">
        <div class="evo-card"><strong>1. Participation (XP)</strong><div>Lv. <strong>${prof.participation.level}</strong> · ${prof.participation.xp} XP (${prof.participation.progressPct}%)</div></div>
        <div class="evo-card"><strong>2. Competitive Glicko-2</strong><div>Rating <strong>${prof.competitiveRating.rating}</strong> · RD ${prof.competitiveRating.rd}</div></div>
      </div>
      <div class="evo-card" style="font-size:11px;">
        <strong>3. 8-Dimension Explainable Skill Model (${skillModel.measuredCount}/8 measured)</strong>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-top:4px;">
          ${skillModel.dimensions.map((d) => `<div style="padding:5px;border-radius:7px;background:var(--bg-subtle);">
            <div><strong>${esc(isEn() ? d.nameEn : d.nameZh)}</strong>: ${d.status === "measured" ? `<strong>${d.value}%</strong>` : `<span style="color:var(--text-muted);">Need ≥3 games (${d.sampleSize})</span>`}</div>
            <div style="font-size:9.5px;color:var(--text-muted);">${esc(d.formula)}</div>
          </div>`).join("")}
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:11px;">
        <div class="evo-card"><strong>Weekly Report (7d)</strong><div>Games: ${prof.weeklyReport.gamesPlayed} · Avg: ${prof.weeklyReport.avgScore} · Best: ${prof.weeklyReport.bestScore}</div></div>
        <div class="evo-card"><strong>Monthly Report (30d)</strong><div>Games: ${prof.monthlyReport.gamesPlayed} · Avg: ${prof.monthlyReport.avgScore} · Time: ${prof.monthlyReport.totalMinutes}m</div></div>
      </div>
      <label style="display:flex;align-items:center;gap:6px;font-size:11.5px;"><input type="checkbox" id="m3OptOutChk" ${optOut ? "checked" : ""} /> Opt out of optional gameplay analytics telemetry (privacy control)</label>
    `;
    document.getElementById("m3OptOutChk").onchange = (e) => {
      try { localStorage.setItem(ANALYTICS_OPTOUT_KEY, e.target.checked ? "1" : "0"); } catch {}
      B()?.showBanner?.(e.target.checked ? "Telemetry analytics opted out." : "Privacy-safe analytics enabled.", false);
    };
    document.getElementById("growthV3Modal").classList.add("open");
  }

  // =========================================================================
  // 7. INJECT v3.0.0 CARDS INTO THE 6-MODULE IA (NO CLUTTER, PROGRESSIVE DISCLOSURE)
  // =========================================================================
  function enhanceModulesWithV3() {
    // Home: Flagship Expedition 3.0 + Growth 3.0 quick bar
    const paneHome = document.getElementById("modPaneHome");
    if (paneHome && !document.getElementById("m3HomeFlagshipCard")) {
      const card = document.createElement("div");
      card.id = "m3HomeFlagshipCard";
      card.className = "evo-card";
      card.style.borderColor = "var(--arena-gold)";
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
          <div>
            <strong style="font-size:13.5px;" data-i18n="m3_home_exp_title">${esc(T("m3_home_exp_title", "Expedition 3.0 · Mastery & Competition"))}</strong>
            <div style="font-size:11.5px;color:var(--text-muted);" data-i18n="m3_home_exp_sub">${esc(T("m3_home_exp_sub", "3-Act branching map · 44 Relics · 6 Telegraphed Bosses · 8-Dim Skill Profile"))}</div>
          </div>
          <span class="lb-mode-tag">v3.0.0</span>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
          <button class="btn" id="m3OpenExpBtn" type="button" style="flex:1 1 130px;padding:6px 10px;font-size:12px;">🧭 <span data-i18n="m3_btn_expedition">${esc(T("m3_btn_expedition", "Start Expedition"))}</span></button>
          <button class="btn-sec" id="m3OpenGrowthBtn" type="button" style="flex:1 1 120px;padding:6px 10px;font-size:12px;">📈 <span data-i18n="m3_btn_growth">${esc(T("m3_btn_growth", "Skills & Growth"))}</span></button>
          <button class="btn-sec" id="m3OpenRp3Btn" type="button" style="flex:1 1 120px;padding:6px 10px;font-size:12px;">🔬 <span data-i18n="m3_btn_replay3">${esc(T("m3_btn_replay3", "Replay Studio 3.0"))}</span></button>
        </div>
      `;
      const grid = paneHome.querySelector(".evo-home-grid") || paneHome;
      grid.insertBefore(card, grid.children[1] || null);
      document.getElementById("m3OpenExpBtn").onclick = () => openExpeditionV3Modal("play");
      document.getElementById("m3OpenGrowthBtn").onclick = () => openGrowthV3Modal();
      document.getElementById("m3OpenRp3Btn").onclick = () => openReplayV3Modal();
    }

    // Arena: Per-Ruleset Glicko-2 + Zero-Online Random Async Matchmaking
    const paneArena = document.getElementById("modPaneCompete");
    if (paneArena && !document.getElementById("m3ArenaCard")) {
      const card = document.createElement("div");
      card.id = "m3ArenaCard";
      card.className = "evo-card";
      card.style.marginBottom = "10px";
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
          <strong style="font-size:13px;" data-i18n="m3_arena_title">${esc(T("m3_arena_title", "Arena 3.0 · Multi-Ruleset Glicko-2 & Instant Async Match"))}</strong>
          <select id="m3GlickoRsSel" class="theme-select" style="padding:3px;font-size:11px;">
            <option value="classic_4x4">Classic 4×4</option><option value="daily_seed">Daily Seed</option><option value="timed_60s">60s Blitz</option><option value="fixed_moves">Fixed Moves</option><option value="puzzle_rush">Puzzle Rush</option><option value="expedition_daily">Daily Expedition</option>
          </select>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn" id="m3AsyncRandomBtn" type="button" style="padding:5px 10px;font-size:11.5px;">⚡ <span data-i18n="m3_btn_async_match">${esc(T("m3_btn_async_match", "Instant Async Match (Zero Wait)"))}</span></button>
          <button class="btn-sec" id="m3ArenaRp3Btn" type="button" style="padding:5px 10px;font-size:11.5px;">🔬 <span data-i18n="m3_btn_replay3">${esc(T("m3_btn_replay3", "Replay Studio 3.0"))}</span></button>
        </div>
        <div id="m3ArenaOut" class="share-tip" style="text-align:left;"></div>
      `;
      paneArena.insertBefore(card, paneArena.firstChild);
      document.getElementById("m3ArenaRp3Btn").onclick = () => openReplayV3Modal();
      const rsSel = document.getElementById("m3GlickoRsSel");
      const loadRsProfile = async () => {
        const out = document.getElementById("m3ArenaOut");
        const auth = B()?.getAuth?.();
        const uname = auth?.name || "";
        if (!uname || !out) return;
        const rs = rsSel ? rsSel.value : "classic_4x4";
        const r = await B()?.apiFetch?.(`/api/glicko/profile?name=${encodeURIComponent(uname)}&ruleset=${encodeURIComponent(rs)}`).then((x) => x.json()).catch(() => null);
        if (r && r.ok && r.profile) {
          out.innerHTML = `[${esc(rs)}] Rating <strong>${Math.round(r.profile.rating)}</strong> ± ${Math.round(r.profile.rd)} · Tier <strong>${esc(r.profile.tier)}</strong> · Peak ${Math.round(r.profile.peakRating)} · Top ${r.profile.percentile ?? 50}%`;
        }
      };
      if (rsSel) rsSel.onchange = loadRsProfile;
      document.getElementById("m3AsyncRandomBtn").onclick = async () => {
        const out = document.getElementById("m3ArenaOut");
        const r = await B()?.apiFetch?.("/api/challenges/match_random", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ modeKey: "normal", format: "score" }) }).then((x) => x.json()).catch(() => null);
        if (out && r && r.ok) {
          out.innerHTML = `Matched (${esc(r.matched)}): <strong>${esc(r.challenge.challenger)}</strong> · Seed <code>${esc(r.challenge.seed)}</code> · Target Score ${r.challenge.challengerScore}`;
        }
      };
    }

    // Academy: 8-Dim Skills & Puzzle Rush 3.0 buttons
    const paneAcad = document.getElementById("modPaneAcademy");
    if (paneAcad && !document.getElementById("m3AcadBar")) {
      const card = document.createElement("div");
      card.id = "m3AcadBar";
      card.className = "evo-card";
      card.style.marginBottom = "10px";
      card.innerHTML = `
        <strong style="font-size:13px;" data-i18n="m3_acad_title">${esc(T("m3_acad_title", "Academy 3.0 · 8-Dim Skill Diagnostics & 5-Mode Puzzle Rush"))}</strong>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn" id="m3OpenPr3Btn" type="button" style="padding:5px 10px;font-size:11.5px;">⚡ <span data-i18n="m3_btn_pr3">${esc(T("m3_btn_pr3", "Puzzle Rush 3.0 (5 Formats)"))}</span></button>
          <button class="btn-sec" id="m3AcadSkillsBtn" type="button" style="padding:5px 10px;font-size:11.5px;">📈 <span data-i18n="m3_btn_growth">${esc(T("m3_btn_growth", "8-Dim Skill Profile"))}</span></button>
        </div>
      `;
      paneAcad.insertBefore(card, paneAcad.firstChild);
      document.getElementById("m3OpenPr3Btn").onclick = () => openPuzzleRush3Modal();
      document.getElementById("m3AcadSkillsBtn").onclick = () => openGrowthV3Modal();
    }

    // Lab: AI Lab 3.0 Studio launcher
    const paneLab = document.getElementById("modPaneLab");
    if (paneLab && !document.getElementById("m3LabCard")) {
      const card = document.createElement("div");
      card.id = "m3LabCard";
      card.className = "evo-card";
      card.style.marginBottom = "10px";
      card.innerHTML = `
        <strong style="font-size:13px;" data-i18n="m3_lab_title">${esc(T("m3_lab_title", "AI Lab 3.0 · Benchmark Studio, Explainability & AI League"))}</strong>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn" id="m3OpenBenchBtn" type="button" style="padding:5px 10px;font-size:11.5px;">📊 Benchmark Studio</button>
          <button class="btn-sec" id="m3OpenExplainBtn" type="button" style="padding:5px 10px;font-size:11.5px;">🧭 Multi-Algo Explain</button>
          <button class="btn-sec" id="m3OpenLeagueBtn" type="button" style="padding:5px 10px;font-size:11.5px;">🏆 AI League</button>
        </div>
      `;
      paneLab.insertBefore(card, paneLab.firstChild);
      document.getElementById("m3OpenBenchBtn").onclick = () => openLab3Modal("bench");
      document.getElementById("m3OpenExplainBtn").onclick = () => openLab3Modal("explain");
      document.getElementById("m3OpenLeagueBtn").onclick = () => openLab3Modal("league");
    }

    // Workshop: Declarative Rule Creator + AI Auto-Playtest
    const paneWs = document.getElementById("modPaneWorkshop");
    if (paneWs && !document.getElementById("m3WsCard")) {
      const card = document.createElement("div");
      card.id = "m3WsCard";
      card.className = "evo-card";
      card.style.marginBottom = "10px";
      card.innerHTML = `
        <strong style="font-size:13px;" data-i18n="m3_ws_title">${esc(T("m3_ws_title", "Workshop 3.0 · Declarative Visual Rule Creator & AI Playtest"))}</strong>
        <div style="display:flex;gap:6px;flex-wrap:wrap;font-size:11.5px;">
          <label>Topology <select id="m3WsTopo" class="theme-select" style="padding:3px;"><option value="rect">Rect</option><option value="toroidal">Toroidal</option><option value="hex">Hex 6-Dir</option><option value="portal">Portal</option></select></label>
          <label>Size <select id="m3WsSize" class="theme-select" style="padding:3px;"><option value="4" selected>4×4</option><option value="3">3×3</option><option value="5">5×5</option></select></label>
          <label>Max Moves <input id="m3WsMoves" class="lb-input" type="number" min="0" max="500" value="60" style="width:60px;padding:3px;" /></label>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn" id="m3WsPlaytestBtn" type="button" style="padding:4px 9px;font-size:11px;">🤖 AI Auto-Playtest</button>
          <button class="btn-sec" id="m3WsPublishBtn" type="button" style="padding:4px 9px;font-size:11px;">🌐 Publish Declarative Rule</button>
        </div>
        <div id="m3WsOut" class="share-tip" style="text-align:left;"></div>
      `;
      paneWs.insertBefore(card, paneWs.firstChild);
      const getSpec = () => {
        const topo = document.getElementById("m3WsTopo").value;
        const sz = Number(document.getElementById("m3WsSize").value || 4);
        return {
          mode: topo === "rect" ? "normal" : topo,
          topology: topo,
          moveRule: topo === "hex" ? "hex6" : "slide",
          boardSize: sz,
          portalPairs: topo === "portal" ? [[[0, 1], [sz - 1, sz - 2]]] : [],
          maxMoves: Number(document.getElementById("m3WsMoves").value || 0),
        };
      };
      document.getElementById("m3WsPlaytestBtn").onclick = () => {
        if (!Ws3()) return;
        const r = Ws3().autoPlaytestRuleSpec(getSpec(), { trials: 2 });
        document.getElementById("m3WsOut").textContent = r.ok
          ? `AI Auto-Playtest (${r.trials} trials): playable=${r.playable} · avgScore=${r.avgScore} · bestTile=${r.bestTileReached} · difficulty=${r.estimatedDifficulty}`
          : `Validation Error: ${(r.errors || []).map((e) => e.message).join("; ")}`;
      };
      document.getElementById("m3WsPublishBtn").onclick = async () => {
        const title = window.prompt("Rule title:", "Custom Toroidal Sprint");
        if (!title || title.trim().length < 2) return;
        const r = await B()?.apiFetch?.("/api/workshop/v3/publish", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: title.trim(), summary: "Declarative v3 rule", ruleSpec: getSpec(), tags: [getSpec().topology] }) }).then((x) => x.json()).catch(() => null);
        document.getElementById("m3WsOut").textContent = r && r.ok ? `Published Rule #${r.id} (v${r.version})!` : (r?.error || "Sign in to publish.");
      };
    }
  }

  function init() {
    ensureModals();
    mountInGameHudDensity();
    enhanceModulesWithV3();
    // Re-attach v3.0.0 cards synchronously right after Evolution module renders (zero flicker/race)
    if (typeof window !== "undefined" && !window.__m3ModRenderBound) {
      window.__m3ModRenderBound = true;
      window.addEventListener("arena:moduleRendered", () => enhanceModulesWithV3());
    }
    const scheduleAttach = () => {
      enhanceModulesWithV3();
      setTimeout(enhanceModulesWithV3, 40);
    };
    const nav = document.getElementById("homeModuleNav");
    if (nav && !nav.__m3TabBound) {
      nav.__m3TabBound = true;
      nav.addEventListener("click", scheduleAttach);
    }
    const langSel = document.getElementById("langToggleBtn");
    if (langSel && !langSel.__m3LangBound) {
      langSel.__m3LangBound = true;
      langSel.addEventListener("change", scheduleAttach);
    }
    const origSwitch = root.Game2048EvolutionSwitch;
    if (typeof origSwitch === "function" && !origSwitch.__m3Wrapped) {
      const wrapped = (mod) => {
        origSwitch(mod);
        enhanceModulesWithV3();
      };
      wrapped.__m3Wrapped = true;
      root.Game2048EvolutionSwitch = wrapped;
    }
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(init, 120));
    else setTimeout(init, 120);
  }

  root.Game2048MasteryUI = {
    init,
    openExpeditionV3Modal,
    openLab3Modal,
    openReplayV3Modal,
    openPuzzleRush3Modal,
    openGrowthV3Modal,
    refreshInGameHudTelemetry,
  };
})(typeof window !== "undefined" ? window : globalThis);
