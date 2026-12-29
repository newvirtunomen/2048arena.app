/* 2048 Arena v2.0 — Unified Platform Extension Module (Full 6-Language i18n, Zero Hardcoded Chinese):
 * Integrates:
 *  - Unlimited IndexedDB Career Analytics (strict ranked/casual/assist/training separation) & H2H Compare
 *  - AI Lab v2: Fair Budget Benchmark, N-Tuple RL (TD0/TD-lambda/TC/2-Stage/Pro5 + Lossless IDB + Official Pretrained),
 *    Explainable AI Tree + 8-Feature Attribution + Multi-Algo Votes, Multi-Algo Round-Robin League & Public Experiments
 *  - Training Academy v2: 20 Verified Endgames, 12-Lesson Curriculum, 12 Drills w/ Settlement & Blind Mode, Adaptive Plan & Fact-Checked Wiki
 *  - Strategic Topologies Runner: Threes, Hex 6-Dir, Toroidal, Portal, Cross Mask, Finite Deck, Multi-Stage (via Game2048Engine)
 *  - Competitive v2: Glicko-2 Leaderboard, BO3/BO5 Fixed-Seed Series, Tournament Lifecycle, Server Replay Verification & Anti-Cheat Spectate Delay
 *  - Social & Creation v2: Club Governance (Roles/Applications/Announcements), Unified Community Content Hub, Workshop Validator/Drafts,
 *    Scalable IDB Save Archive, Seed Studio v2 (Bookmarks/Batch Hard-Seed Finder/Seed Leaderboard), WCAG Theme Contrast/Colorblind Checker & Gamepad/Input Buffer.
 */
(function (root) {
  "use strict";

  const ENDGAME_CLEARS_KEY = "game2048_tiered_endgame_clears_v1";
  const CUSTOM_PREFS_KEY = "game2048_visual_custom_v1";
  const GAMEPAD_PREF_KEY = "game2048_gamepad_enabled_v1";

  let activeTournament = null;
  let activeClubChallenge = null;
  let activeDrill = null;
  let activeDrillMeta = null;
  let activeTieredEndgame = null;
  let latestAiDuelData = null;
  let aiDuelTimer = null;
  let activeNTupleJobId = 0;
  let stopGamepadFn = null;
  let moveGradesBuffer = [];
  let analyticsPage = 1;
  let strategicState = null;
  let strategicModeCfg = null;

  function B() { return root.ArenaBridge || null; }
  function Store() { return root.Game2048Storage || null; }
  function Eng() { return root.Game2048Engine || null; }
  function Ext() { return root.Game2048ModesExt || null; }
  function getLang() {
    const b = B();
    return (b && typeof b.getLang === "function") ? b.getLang() : (isEn() ? "en" : "zh");
  }
  function isEn() {
    const b = B();
    return b && typeof b.isEnUi === "function" ? b.isEnUi() : false;
  }
  function T(key, fb) {
    if (root.Game2048I18n && typeof root.Game2048I18n.t === "function") {
      const val = root.Game2048I18n.t(key, getLang());
      if (val && val !== key) return val;
    }
    return fb || key;
  }
  function L(zh, en) { return isEn() ? en : zh; }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function loadJsonLS(key, fb) {
    try { const r = localStorage.getItem(key); return r ? JSON.parse(r) : fb; } catch { return fb; }
  }
  function saveJsonLS(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }
  function fmtDate(ts) {
    if (!ts) return "--";
    const d = new Date(ts < 1e12 ? ts * 1000 : ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  // =========================================================================
  // 1. RUN TELEMETRY -> INDEXEDDB + TOURNAMENT/CLUB/SEED AUTO-SYNC + POST-MORTEM
  // =========================================================================
  function onRunFinished(run) {
    if (!run || typeof run !== "object") return;
    const b = B();
    const grid = b ? b.getGrid() : null;
    let failCode = "";
    if (grid && grid.length === 4 && root.Game2048NTuple) {
      const diag = root.Game2048NTuple.diagnoseFailureCauses(grid);
      if (diag && diag.causes && diag.causes[0]) failCode = diag.causes[0].code;
    }
    const assistUsed = Boolean(run.assistUsed || run.usedAssistThisRun);
    const category = activeDrill || activeTieredEndgame
      ? "training"
      : (activeTournament ? "tournament" : (assistUsed ? "assist" : (run.isRanked ? "ranked" : "casual")));

    const rec = {
      ts: Date.now(),
      mode: String(run.mode || "normal"),
      size: Number(run.boardSize || 4),
      score: Math.max(0, Number(run.score || 0)),
      maxTile: Math.max(2, Number(run.maxTile || 2)),
      moves: Math.max(0, Number(run.moves || 0)),
      merges: Math.max(0, Number(run.merges || 0)),
      durationSec: Math.max(1, Number(run.durationSec || 1)),
      seed: String(run.seed || ""),
      cornerPct: Number(run.cornerPct || 0),
      monoAvg: Number(run.monoAvg || 0),
      assistUsed,
      category,
      failureCause: failCode,
      outcome: String(run.outcome || "deadlock"),
    };

    if (Store()) Store().addRunHistory(rec).catch(() => {});

    // Settle drill if ended by gameOver
    if (activeDrill && activeDrillMeta && root.Game2048Training) {
      const res = root.Game2048Training.evaluateDrillResult(activeDrill, {
        moves: rec.moves,
        maxTile: rec.maxTile,
        empties: grid ? grid.flat().filter((v) => v === 0).length : 0,
        score: rec.score,
        cornerPct: activeDrillMeta.moves > 0 ? Math.round((activeDrillMeta.cornerMoves / activeDrillMeta.moves) * 100) : 100,
        monoAvg: activeDrillMeta.moves > 0 ? Math.round(activeDrillMeta.monoSum / activeDrillMeta.moves) : 80,
        blunders: activeDrillMeta.blunders,
        elapsedSec: Math.round((Date.now() - activeDrillMeta.startedAt) / 1000),
        gameOver: true,
      });
      if (res.settled && b) {
        b.showBanner(isEn() ? res.reasonEn : res.reasonZh, res.passed);
        clearBlindDrillMask();
        activeDrill = null;
        activeDrillMeta = null;
      }
    }

    // Auto-submit to active Tournament
    if (activeTournament && b && rec.score > 0) {
      const auth = b.getAuth();
      const playerName = (auth && auth.name) || localStorage.getItem("game2048_lb_name_v1") || "Guest";
      const tid = activeTournament.id, tTitle = activeTournament.title;
      b.apiFetch("/api/tournaments/submit", {
        method: "POST",
        headers: b.getAuthHeaders(),
        body: JSON.stringify({
          tournamentId: tid, name: playerName, avatar: b.getMyAvatar(),
          score: rec.score, maxTile: rec.maxTile, moves: rec.moves, durationSec: rec.durationSec,
        }),
      }).then((r) => r.json()).then((d) => {
        if (d && d.ok) b.showBanner(L(`🏆 锦标赛成绩已同步（${rec.score}）→ ${tTitle}`, `🏆 Tournament score submitted (${rec.score}) -> ${tTitle}`), false);
      }).catch(() => {});
    }

    // Auto-submit to active Club Challenge
    if (activeClubChallenge && b && rec.score > 0 && b.getAuth()) {
      b.apiFetch("/api/clubs/action", {
        method: "POST",
        headers: b.getAuthHeaders(),
        body: JSON.stringify({ clubId: activeClubChallenge.id, action: "score", weeklyScore: rec.score }),
      }).then((r) => r.json()).then((d) => {
        if (d && d.ok) b.showBanner(L(`🛡️ 战队周赛成绩已更新：${rec.score}`, `🛡️ Club weekly score updated: ${rec.score}`), false);
      }).catch(() => {});
    }

    // Auto-submit pure-manual seeded run to Seed Leaderboard
    if (b && rec.seed && !assistUsed && rec.score >= 256 && rec.mode === "normal") {
      const auth = b.getAuth();
      const pname = (auth && auth.name) || localStorage.getItem("game2048_lb_name_v1") || "Guest";
      b.apiFetch("/api/seed/submit", {
        method: "POST",
        headers: b.getAuthHeaders(),
        body: JSON.stringify({ seed: rec.seed, modeKey: rec.mode, name: pname, avatar: b.getMyAvatar(), score: rec.score, maxTile: rec.maxTile, moves: rec.moves }),
      }).catch(() => {});
    }

    renderPostGameDiagnosticBox(rec);
  }

  function clearBlindDrillMask() {
    const stage = document.getElementById("boardStage");
    if (stage) stage.classList.remove("blind-drill-mask");
  }

  function onPlayerMoved(prevGrid, dir, nextGrid, stateSnap) {
    const b = B();
    // 1. Check Tiered Endgame goal clear
    if (activeTieredEndgame && stateSnap && stateSnap.maxTile >= activeTieredEndgame.goal) {
      const clears = loadJsonLS(ENDGAME_CLEARS_KEY, {});
      const prev = clears[activeTieredEndgame.id];
      const movesUsed = Number(stateSnap.moves || 0);
      const stars = movesUsed <= activeTieredEndgame.parMoves ? 3 : (movesUsed <= activeTieredEndgame.maxMoves ? 2 : 1);
      if (!prev || stars > prev.stars || movesUsed < prev.bestMoves) {
        clears[activeTieredEndgame.id] = { stars, bestMoves: movesUsed, ts: Date.now() };
        saveJsonLS(ENDGAME_CLEARS_KEY, clears);
      }
      if (b) {
        b.showBanner(
          L(`🎯 残局通关！${activeTieredEndgame.titleZh}（${"★".repeat(stars)} · ${movesUsed} 步）`,
            `🎯 Endgame Cleared! ${activeTieredEndgame.titleEn} (${"★".repeat(stars)} in ${movesUsed} moves)`),
          true
        );
      }
      activeTieredEndgame = null;
    }

    // 2. Real-time Drill Grading + Pass/Fail Settlement
    if (activeDrill && root.Game2048Training) {
      const bar = document.getElementById("drillCoachBar");
      const grade = root.Game2048Training.gradePlayerMove(prevGrid, dir, root.Game2048AI, isEn());
      if (grade) {
        moveGradesBuffer.push(grade);
        if (moveGradesBuffer.length > 200) moveGradesBuffer = moveGradesBuffer.slice(-200);
      }
      if (activeDrillMeta) {
        activeDrillMeta.moves++;
        if (grade && grade.grade === "blunder") activeDrillMeta.blunders++;
        if (root.Game2048AI && nextGrid) {
          const m = root.Game2048AI.analyzeBoardMetrics(nextGrid);
          if (m.inCorner) activeDrillMeta.cornerMoves++;
          activeDrillMeta.monoSum += m.monotonicity;
        }
      }
      const empties = nextGrid ? nextGrid.flat().filter((v) => v === 0).length : 0;
      const evalRes = root.Game2048Training.evaluateDrillResult(activeDrill, {
        moves: activeDrillMeta ? activeDrillMeta.moves : Number(stateSnap?.moves || 0),
        maxTile: Number(stateSnap?.maxTile || 2),
        empties,
        score: Number(stateSnap?.score || 0),
        cornerPct: activeDrillMeta && activeDrillMeta.moves > 0 ? Math.round((activeDrillMeta.cornerMoves / activeDrillMeta.moves) * 100) : 100,
        monoAvg: activeDrillMeta && activeDrillMeta.moves > 0 ? Math.round(activeDrillMeta.monoSum / activeDrillMeta.moves) : 80,
        blunders: activeDrillMeta ? activeDrillMeta.blunders : 0,
        elapsedSec: activeDrillMeta ? Math.round((Date.now() - activeDrillMeta.startedAt) / 1000) : 0,
        gameOver: false,
      });

      if (evalRes.settled) {
        clearBlindDrillMask();
        if (b) b.showBanner(isEn() ? evalRes.reasonEn : evalRes.reasonZh, evalRes.passed);
        if (bar) {
          bar.style.display = "flex";
          bar.innerHTML = `<strong style="color:${evalRes.passed ? "#10b981" : "#ef4444"};">${esc(isEn() ? evalRes.reasonEn : evalRes.reasonZh)}</strong>` +
            `<button class="btn-sec" type="button" id="drillExitBtn" style="padding:2px 8px;font-size:11px;margin-left:auto;">OK</button>`;
          const ex = document.getElementById("drillExitBtn");
          if (ex) ex.onclick = () => { bar.style.display = "none"; };
        }
        activeDrill = null;
        activeDrillMeta = null;
        return;
      }

      if (bar && grade) {
        const mvNow = activeDrillMeta ? activeDrillMeta.moves : 0;
        const limitTxt = activeDrill.maxMoves ? ` (${mvNow}/${activeDrill.maxMoves})` : "";
        bar.style.display = "flex";
        bar.innerHTML = `<span style="font-weight:800;color:${grade.color};">${esc(grade.badge)}${esc(limitTxt)}</span>` +
          `<span style="font-size:11.5px;color:var(--text-muted);">${esc(grade.reason || "")}</span>` +
          `<button class="btn-sec" type="button" id="drillExitBtn" style="padding:2px 8px;font-size:11px;margin-left:auto;">${L("退出训练", "Exit")}</button>`;
        const exitBtn = document.getElementById("drillExitBtn");
        if (exitBtn) exitBtn.onclick = () => { activeDrill = null; activeDrillMeta = null; clearBlindDrillMask(); bar.style.display = "none"; };
      }
    }
  }

  function renderPostGameDiagnosticBox(item) {
    const row = document.getElementById("overInsightsRow");
    if (!row) return;
    let diagWrap = document.getElementById("overEcoDiagWrap");
    if (!diagWrap) {
      diagWrap = document.createElement("div");
      diagWrap.id = "overEcoDiagWrap";
      diagWrap.style.cssText = "width:100%;margin-top:8px;display:flex;flex-direction:column;gap:6px;";
      row.parentNode.insertBefore(diagWrap, row.nextSibling);
    }
    const b = B();
    const grid = b ? b.getGrid() : null;
    let causeHtml = "";
    if (grid && grid.length === 4 && root.Game2048NTuple) {
      const diag = root.Game2048NTuple.diagnoseFailureCauses(grid);
      const topCause = diag.causes[0];
      if (topCause) {
        causeHtml = `<div style="font-size:11.5px;padding:6px 9px;border-radius:8px;background:rgba(239,68,68,0.1);border:1px solid rgba(239,68,68,0.28);color:var(--text-strong);text-align:left;">` +
          `<strong>${esc(T("eco_fail_diag", "Failure Diagnosis:"))}</strong> ${esc(isEn() ? topCause.en : topCause.zh)}` +
          `</div>`;
      }
    }
    const eff = item.moves > 0 ? (item.score / item.moves).toFixed(1) : "0.0";
    diagWrap.innerHTML = causeHtml +
      `<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;">` +
      `<span class="lb-mode-tag">${L(`效率：${eff} 分/步`, `Eff: ${eff}/mv`)}</span>` +
      (item.seed ? `<button class="btn-sec" id="overVsAiSeedBtn" type="button" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_over_vs_ai", "Compare vs AI"))}</button>` : "") +
      `<button class="btn-sec" id="overDeepReportBtn" type="button" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_over_report", "Full Report"))}</button>` +
      `</div><div id="overVsAiResult" style="font-size:11.5px;color:var(--text-muted);text-align:center;"></div>`;

    const vsBtn = document.getElementById("overVsAiSeedBtn");
    if (vsBtn && b) {
      vsBtn.onclick = () => runHumanVsAiOnSeed(item.seed, item.score, item.maxTile, document.getElementById("overVsAiResult"), vsBtn);
    }
    const repBtn = document.getElementById("overDeepReportBtn");
    if (repBtn && b) {
      repBtn.onclick = () => { b.openModal("statsModal"); setTimeout(renderDeepAnalyticsPanel, 80); };
    }
  }

  function runHumanVsAiOnSeed(seed, humanScore, humanMaxTile, outEl, btnEl) {
    const b = B();
    if (!b || !seed) return;
    if (btnEl) btnEl.disabled = true;
    if (outEl) outEl.textContent = L("正在 Web Worker 用大师 AI 同种子模拟...", "Running Expectimax Master on your exact seed...");
    b.runWorkerJob(
      { type: "seed_ai", seed, algo: "expectimax_master", spawn4Prob: 0.1, maxMoves: 1400, timeoutMs: 14000 },
      (prog) => { if (outEl && prog.moves) outEl.textContent = L(`AI 模拟中 · 第 ${prog.moves} 步 · ${prog.score} 分`, `AI move ${prog.moves} · score ${prog.score}`); },
      (done) => {
        if (btnEl) btnEl.disabled = false;
        const aiSc = Number(done.score || 0);
        const pct = aiSc > 0 ? Math.round((humanScore / aiSc) * 100) : 100;
        if (outEl) {
          outEl.innerHTML = L(
            `<strong>你的成绩 ${humanScore}</strong>（${humanMaxTile}） vs <strong>大师 AI ${aiSc}</strong>（${done.maxTile}）· 水平比：<strong>${pct}%</strong>`,
            `<strong>You ${humanScore}</strong> (${humanMaxTile}) vs <strong>Master AI ${aiSc}</strong> (${done.maxTile}) · Ratio: <strong>${pct}%</strong>`
          );
        }
      },
      (err) => { if (btnEl) btnEl.disabled = false; if (outEl) outEl.textContent = String(err || "Worker error"); }
    );
  }

  // =========================================================================
  // 2. AI LAB V2 (FAIR BENCHMARK + N-TUPLE RL + EXPLAINABILITY + ROUND-ROBIN LEAGUE)
  // =========================================================================
  function enhanceAiLabModal() {
    const modal = document.getElementById("aiLabModal");
    if (!modal || document.getElementById("labTabNTuple")) return;
    const tabsBar = modal.querySelector(".lb-tabs");
    const paneDna = document.getElementById("labPaneDna");
    if (!tabsBar || !paneDna) return;

    tabsBar.style.display = "flex";
    tabsBar.style.flexWrap = "wrap";
    tabsBar.style.gap = "4px";

    const extraTabs = [
      { id: "labTabNTuple", paneId: "labPaneNTuple", i18nKey: "eco_lab_ntuple" },
      { id: "labTabExplain", paneId: "labPaneExplain", i18nKey: "eco_lab_explain" },
      { id: "labTabDuel", paneId: "labPaneDuel", i18nKey: "eco_lab_duel" },
    ];
    for (const t of extraTabs) {
      const btn = document.createElement("button");
      btn.className = "lb-tab";
      btn.id = t.id;
      btn.type = "button";
      btn.setAttribute("data-i18n", t.i18nKey);
      btn.style.flex = "1 1 82px";
      btn.textContent = T(t.i18nKey, t.i18nKey);
      tabsBar.appendChild(btn);
    }

    // Add N-Tuple & N-Tuple Hybrid options to live AI selector (#secretAlgoSelect)
    const algoSel = document.getElementById("secretAlgoSelect") || document.getElementById("aiAlgoSelect");
    if (algoSel) {
      if (!algoSel.querySelector('option[value="ntuple_td"]')) {
        const opt = document.createElement("option");
        opt.value = "ntuple_td";
        opt.textContent = L("N-Tuple TC 神经网络（学习型 AI）", "N-Tuple TC Network (RL AI)");
        algoSel.appendChild(opt);
      }
      if (!algoSel.querySelector('option[value="ntuple_hybrid"]')) {
        const opt2 = document.createElement("option");
        opt2.value = "ntuple_hybrid";
        opt2.textContent = L("N-Tuple + Expectimax 混合搜索", "N-Tuple + Expectimax Hybrid");
        algoSel.appendChild(opt2);
      }
    }

    // Inject Fair Budget Mode toolbar inside #labPaneArena (Sec 8.1)
    const paneArena = document.getElementById("labPaneArena");
    if (paneArena && !document.getElementById("arenaFairBudgetBar")) {
      const bar = document.createElement("div");
      bar.id = "arenaFairBudgetBar";
      bar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:7px 9px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11.5px;";
      bar.innerHTML = `
        <strong data-i18n="eco_benchmark_budget">${esc(T("eco_benchmark_budget", "Fair Budget Mode:"))}</strong>
        <select class="theme-select" id="arenaBudgetModeSel" style="padding:3px 6px;font-size:11.5px;">
          <option value="fixed_depth">${L("固定深度（独立超时）", "Fixed Depth (Isolated Budget)")}</option>
          <option value="fixed_time">${L("固定时间（8ms/步）", "Fixed Time (8ms/move)")}</option>
          <option value="fixed_nodes">${L("固定节点（800 节点/步）", "Fixed Nodes (800 nodes/move)")}</option>
        </select>
        <button class="btn-sec" id="arenaFairRunBtn" type="button" style="padding:4px 9px;font-size:11.5px;margin-left:auto;">▶ ${L("运行公平统计基准", "Run Fair CI Benchmark")}</button>
        <div id="arenaFairStatsOut" style="width:100%;font-size:11px;color:var(--text-muted);"></div>
      `;
      paneArena.prepend(bar);
      document.getElementById("arenaFairRunBtn").onclick = () => {
        const b = B();
        if (!b) return;
        const bm = document.getElementById("arenaBudgetModeSel").value;
        const bv = bm === "fixed_time" ? 8 : (bm === "fixed_nodes" ? 800 : 2);
        const seed = (document.getElementById("arenaSeedInput")?.value || "fair-v2").trim();
        const runs = Math.min(8, Number(document.getElementById("arenaRunsSelect")?.value || 4));
        const out = document.getElementById("arenaFairStatsOut");
        out.textContent = L("正在公平独立预算下运行 5 算法基准（含 95% CI / 截断统计）...", "Running isolated-budget benchmark with 95% CI & termination breakdown...");
        b.runWorkerJob(
          {
            type: "arena",
            algos: [
              { id: "expectimax", name: "Expectimax" },
              { id: "ntuple_td", name: "N-Tuple TC" },
              { id: "ntuple_hybrid", name: "N-Tuple Hybrid" },
              { id: "beam_search", name: "Beam-Expectimax" },
              { id: "mcts", name: "Heuristic MCTS" },
            ],
            runsPer: runs,
            baseSeed: seed,
            budgetMode: bm,
            budgetValue: bv,
            depth: 2,
            perAlgoTimeoutMs: 14000,
            maxMoves: 2400,
          },
          (p) => { out.textContent = `${p.algoName} · run ${p.runIndex}/${p.runsPer}...`; },
          (done) => {
            const rows = (done.summary || []).map((s) =>
              `<div style="display:flex;justify-content:space-between;gap:6px;padding:3px 0;border-bottom:1px dashed var(--border);">
                <strong>${esc(s.name)}</strong>
                <span>avg <strong>${s.avgScore}</strong> ±${s.stdScore} [CI ${s.ci95Low}-${s.ci95High}] · med ${s.medianScore} · 2048:${s.rate2048}% · P95:${s.p95MoveMs}ms · nps:${s.nodesPerSec} · end:${s.terminationCounts.normal}/cap:${s.terminationCounts.move_cap}/to:${s.terminationCounts.timeout}</span>
              </div>`
            ).join("");
            const diffs = (done.pairedDiffs || []).map((d) => `${d.challenger} vs ${d.base}: ${d.wins}W-${d.losses}L (${d.meanScoreDiff >= 0 ? "+" : ""}${d.meanScoreDiff})`).join(" | ");
            out.innerHTML = rows + (diffs ? `<div style="margin-top:4px;color:var(--text-strong);">Paired Diff: ${esc(diffs)}</div>` : "");
          },
          (err) => { out.textContent = String(err); }
        );
      };
    }

    // Pane A: N-Tuple RL v2
    const pNT = document.createElement("div");
    pNT.id = "labPaneNTuple";
    pNT.style.cssText = "display:none;flex-direction:column;gap:8px;";
    pNT.innerHTML = `
      <div class="share-tip" data-i18n="eco_nt_intro" style="text-align:left;">${esc(T("eco_nt_intro"))}</div>
      <div class="spec-stats-row">
        <div class="spec-stat-box"><span data-i18n="eco_nt_episodes">${esc(T("eco_nt_episodes"))}</span><strong id="ntEpCount">0</strong></div>
        <div class="spec-stat-box"><span data-i18n="eco_nt_best_score">${esc(T("eco_nt_best_score"))}</span><strong id="ntBestScore">0</strong></div>
        <div class="spec-stat-box"><span data-i18n="eco_nt_val_avg">${esc(T("eco_nt_val_avg"))}</span><strong id="ntValAvg">--</strong></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px;">
        <select class="theme-select" id="ntArchSelect" style="padding:4px 6px;font-size:11.5px;">
          <option value="light_4x4">Light 4×4-Tuple (1MB)</option>
          <option value="standard_6x4" selected>Standard 6×4-Tuple (1.5MB)</option>
          <option value="pro_5tuple">Pro 5-Tuple (9MB)</option>
        </select>
        <select class="theme-select" id="ntAlgoSelect" style="padding:4px 6px;font-size:11.5px;">
          <option value="tc" selected>Temporal Coherence (TC)</option>
          <option value="td_lambda">Exact Backward TD(λ=0.5)</option>
          <option value="td0">Classic TD(0)</option>
        </select>
        <select class="theme-select" id="ntStagesSelect" style="padding:4px 6px;font-size:11.5px;">
          <option value="1" selected>1-Stage Net</option>
          <option value="2">2-Stage (&lt;1024 / ≥1024)</option>
        </select>
      </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
        <select class="theme-select" id="ntEpSelect" style="padding:4px 6px;font-size:11.5px;">
          <option value="200">+200 ep</option>
          <option value="500" selected>+500 ep</option>
          <option value="1200">+1200 ep</option>
        </select>
        <select class="theme-select" id="ntAlphaSelect" style="padding:4px 6px;font-size:11.5px;">
          <option value="0.08">α = 0.08</option>
          <option value="0.2" selected>α = 0.20 (TC)</option>
          <option value="0.3">α = 0.30</option>
        </select>
        <button class="btn" id="ntTrainBtn" type="button" data-i18n="eco_nt_train_btn" style="padding:5px 10px;font-size:11.5px;">${esc(T("eco_nt_train_btn"))}</button>
        <button class="btn-sec" id="ntCancelBtn" type="button" data-i18n="eco_nt_cancel_btn" style="padding:5px 8px;font-size:11.5px;display:none;">${esc(T("eco_nt_cancel_btn"))}</button>
        <button class="btn-sec" id="ntUseLiveBtn" type="button" data-i18n="eco_nt_use_live" style="padding:5px 9px;font-size:11.5px;">${esc(T("eco_nt_use_live"))}</button>
      </div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;">
        <button class="btn-sec" id="ntLoadOfficialBtn" type="button" data-i18n="eco_nt_load_official" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_nt_load_official"))}</button>
        <button class="btn" id="ntLoadPro120kBtn" type="button" style="padding:4px 9px;font-size:11.5px;">🚀 Pro-5Tuple 120k (4096/8192)</button>
        <button class="btn-sec" id="ntSaveIdbBtn" type="button" data-i18n="eco_nt_save_idb" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_nt_save_idb"))}</button>
        <button class="btn-sec" id="ntExportBtn" type="button" data-i18n="eco_nt_export_sparse" style="padding:4px 8px;font-size:11px;">${esc(T("eco_nt_export_sparse"))}</button>
        <label class="btn-sec" style="padding:4px 8px;font-size:11px;cursor:pointer;"><span data-i18n="eco_nt_import_sparse">${esc(T("eco_nt_import_sparse"))}</span><input type="file" id="ntImportInput" accept=".json,application/json" style="display:none;" /></label>
      </div>
      <div id="wasmStatusBadge" class="share-tip" style="text-align:left;font-family:monospace;font-size:11px;"></div>
      <div class="share-tip" id="ntStatusLine" style="text-align:left;min-height:15px;"></div>
      <div id="ntCurveSvgWrap" style="width:100%;min-height:95px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);padding:7px;"></div>
      <div id="ntSavedModelsList" style="display:flex;flex-direction:column;gap:4px;max-height:110px;overflow-y:auto;"></div>
    `;

    // Pane B: Explainability v2 (Search Tree + Feature Attribution + Multi-Algo Votes + Save Endgame)
    const pEx = document.createElement("div");
    pEx.id = "labPaneExplain";
    pEx.style.cssText = "display:none;flex-direction:column;gap:8px;";
    pEx.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
        <strong style="font-size:12px;" data-i18n="eco_explain_head">${esc(T("eco_explain_head"))}</strong>
        <div style="display:flex;gap:5px;">
          <button class="btn-sec" id="expSaveAsEndgameBtn" type="button" data-i18n="eco_save_as_endgame" style="padding:4px 8px;font-size:11px;">${esc(T("eco_save_as_endgame"))}</button>
          <button class="btn" id="expRefreshBoardBtn" type="button" data-i18n="eco_explain_refresh" style="padding:4px 10px;font-size:11.5px;">${esc(T("eco_explain_refresh"))}</button>
        </div>
      </div>
      <div id="expMultiAlgoBar" style="display:flex;gap:5px;flex-wrap:wrap;font-size:11px;"></div>
      <div id="expTreeBranches" style="display:flex;flex-direction:column;gap:6px;"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;" id="expHeatmapSplit">
        <div>
          <div class="stats-section-title" data-i18n="eco_heatmap_title">${esc(T("eco_heatmap_title"))}</div>
          <div id="expHeatmapGrid" style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:6px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);"></div>
        </div>
        <div>
          <div class="stats-section-title" data-i18n="eco_dist_diag_title">${esc(T("eco_dist_diag_title"))}</div>
          <div id="expDistDiagBox" style="font-size:11.5px;line-height:1.5;padding:7px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);"></div>
        </div>
      </div>
    `;

    // Pane C: AI Duel + Multi-Algo Round-Robin League + Public Experiments
    const pDl = document.createElement("div");
    pDl.id = "labPaneDuel";
    pDl.style.cssText = "display:none;flex-direction:column;gap:8px;";
    pDl.innerHTML = `
      <div style="padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:7px;">
        <strong style="font-size:12px;" data-i18n="eco_duel_head">${esc(T("eco_duel_head"))}</strong>
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
          <select class="theme-select" id="aiDuelAlgoA" style="flex:1;min-width:105px;padding:4px;font-size:11.5px;">
            <option value="expectimax_master">Expectimax Master</option>
            <option value="ntuple_hybrid">N-Tuple Hybrid</option>
            <option value="ntuple_td">N-Tuple TC</option>
            <option value="beam_search">Beam-Expectimax</option>
            <option value="mcts">Heuristic MCTS</option>
            <option value="custom_dna">Custom AI DNA</option>
            <option value="greedy">Greedy</option>
          </select>
          <span style="font-weight:800;font-size:11.5px;">VS</span>
          <select class="theme-select" id="aiDuelAlgoB" style="flex:1;min-width:105px;padding:4px;font-size:11.5px;">
            <option value="ntuple_hybrid" selected>N-Tuple Hybrid</option>
            <option value="expectimax_master">Expectimax Master</option>
            <option value="ntuple_td">N-Tuple TC</option>
            <option value="beam_search">Beam-Expectimax</option>
            <option value="mcts">Heuristic MCTS</option>
            <option value="greedy">Greedy</option>
          </select>
          <input class="lb-input" id="aiDuelSeedInput" type="text" value="LEAGUE-2048" style="width:98px;padding:4px 6px;font-size:11px;" />
          <button class="btn" id="aiDuelStartBtn" type="button" data-i18n="eco_duel_start" style="padding:4px 10px;font-size:11.5px;">${esc(T("eco_duel_start"))}</button>
          <button class="btn-sec" id="aiLeagueRunBtn" type="button" data-i18n="eco_league_start" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_league_start"))}</button>
        </div>
        <div id="aiDuelStatus" class="share-tip" style="text-align:left;min-height:15px;"></div>
        <div id="aiDuelBoardsWrap" style="display:none;grid-template-columns:1fr 1fr;gap:8px;"></div>
        <div id="aiLeagueTableWrap" style="display:none;flex-direction:column;gap:4px;font-size:11.5px;"></div>
      </div>
      <div style="padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:12px;" data-i18n="eco_exp_head">${esc(T("eco_exp_head"))}</strong>
          <button class="btn-sec" id="expSaveLatestBtn" type="button" data-i18n="eco_exp_save" style="padding:4px 9px;font-size:11px;">${esc(T("eco_exp_save"))}</button>
        </div>
        <div id="expShareTip" class="share-tip" style="text-align:left;min-height:14px;"></div>
        <div id="expPublicList" style="display:flex;flex-direction:column;gap:5px;max-height:145px;overflow-y:auto;"></div>
      </div>
    `;

    paneDna.parentNode.appendChild(pNT);
    paneDna.parentNode.appendChild(pEx);
    paneDna.parentNode.appendChild(pDl);

    const allPanes = ["labPaneLive", "labPaneArena", "labPaneSolver", "labPaneDna", "labPaneNTuple", "labPaneExplain", "labPaneDuel"];
    const activateEcoTab = (tabId, paneId) => {
      tabsBar.querySelectorAll(".lb-tab").forEach((el) => el.classList.toggle("active", el.id === tabId));
      allPanes.forEach((pid) => { const el = document.getElementById(pid); if (el) el.style.display = pid === paneId ? "flex" : "none"; });
      if (paneId === "labPaneExplain") renderDecisionAndHeatmap();
      if (paneId === "labPaneDuel") loadPublicExperiments();
      if (paneId === "labPaneNTuple") { syncNTupleStatsUI(); renderSavedNTupleModels(); }
    };
    tabsBar.querySelectorAll(".lb-tab").forEach((el) => {
      if (!extraTabs.some((t) => t.id === el.id)) {
        el.addEventListener("click", () => {
          ["labPaneNTuple", "labPaneExplain", "labPaneDuel"].forEach((pid) => { const p = document.getElementById(pid); if (p) p.style.display = "none"; });
          extraTabs.forEach((t) => { const bEl = document.getElementById(t.id); if (bEl) bEl.classList.remove("active"); });
        });
      }
    });
    for (const t of extraTabs) document.getElementById(t.id).addEventListener("click", () => activateEcoTab(t.id, t.paneId));

    // N-Tuple RL UI Wiring
    let latestLosslessBundle = null;
    function syncNTupleStatsUI() {
      if (!root.Game2048NTuple) return;
      const net = root.Game2048NTuple.getSharedNTupleNet(false);
      document.getElementById("ntEpCount").textContent = String(net.episodes);
      document.getElementById("ntBestScore").textContent = String(net.bestTrainScore);
      document.getElementById("ntValAvg").textContent = net.validationSummary ? `${net.validationSummary.avgScore} (${net.validationSummary.rate2048}%)` : "--";
      renderNTupleCurveSvg(net.history);
    }
    function renderNTupleCurveSvg(history) {
      const wrap = document.getElementById("ntCurveSvgWrap");
      if (!wrap) return;
      if (!history || history.length < 2) {
        wrap.innerHTML = `<div style="font-size:11px;color:var(--text-muted);text-align:center;padding:18px 0;">${L("点击「后台训练」或「加载官方预训练模型」观察真实学习曲线。", "Click Train or Load Official Pretrained to inspect live learning curves.")}</div>`;
        return;
      }
      const w = 420, h = 95, pad = 20;
      const maxS = Math.max(500, ...history.map((p) => p.avgScore));
      const pts = history.map((p, i) => `${(pad + (i / (history.length - 1)) * (w - pad * 2)).toFixed(1)},${(h - pad - (p.avgScore / maxS) * (h - pad * 2)).toFixed(1)}`).join(" ");
      const last = history[history.length - 1];
      wrap.innerHTML = `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:95px;display:block;">
        <polyline fill="none" stroke="#10b981" stroke-width="2.5" points="${pts}" />
        <text x="${pad}" y="13" font-size="10" fill="currentColor" opacity="0.75">Peak Avg: ${maxS}</text>
        <text x="${w - pad}" y="${h - 4}" text-anchor="end" font-size="10" fill="currentColor" opacity="0.75">Ep ${last.episode} · Avg ${last.avgScore} · Max ${last.maxTile}</text>
      </svg>`;
    }

    async function renderSavedNTupleModels() {
      const box = document.getElementById("ntSavedModelsList");
      if (!box || !Store()) return;
      const list = await Store().listNTupleModels();
      if (!list.length) { box.innerHTML = ""; return; }
      box.innerHTML = `<div class="stats-section-title">${L("本地无损模型库 (IndexedDB Float32)", "Lossless Local Models (IndexedDB Float32)")}</div>` +
        list.map((m) =>
          `<div class="auth-identity-row">
            <span style="font-size:11px;"><strong>${esc(m.name)}</strong> · ${(m.byteLength / 1048576).toFixed(1)}MB · #${esc(m.checksum)}</span>
            <div style="display:flex;gap:4px;">
              <button class="btn-sec" type="button" data-nt-load="${esc(m.id)}" style="padding:2px 7px;font-size:10.5px;">${L("载入", "Load")}</button>
              <button class="btn-sec" type="button" data-nt-del="${esc(m.id)}" style="padding:2px 6px;font-size:10.5px;">×</button>
            </div>
          </div>`
        ).join("");
      box.querySelectorAll("[data-nt-load]").forEach((btn) => {
        btn.onclick = async () => {
          const full = await Store().loadNTupleModel(btn.getAttribute("data-nt-load"));
          if (full && root.Game2048NTuple) {
            const net = new root.Game2048NTuple.NTupleTDNetwork({ arch: full.arch, algo: full.algo, stages: full.stages });
            const res = net.importLosslessBundle(full);
            if (res.ok) {
              root.Game2048NTuple.setSharedNTupleNet(net);
              latestLosslessBundle = full;
              syncNTupleStatsUI();
              document.getElementById("ntStatusLine").textContent = L(`✅ 无损恢复模型 ${full.name}（校验 #${res.checksum}）`, `✅ Losslessly restored ${full.name} (#${res.checksum})`);
            }
          }
        };
      });
      box.querySelectorAll("[data-nt-del]").forEach((btn) => {
        btn.onclick = async () => { await Store().idbDelete("ntuple_models", btn.getAttribute("data-nt-del")); renderSavedNTupleModels(); };
      });
    }

    document.getElementById("ntTrainBtn").addEventListener("click", () => {
      const b = B();
      if (!b) return;
      const btn = document.getElementById("ntTrainBtn");
      const cancelBtn = document.getElementById("ntCancelBtn");
      const status = document.getElementById("ntStatusLine");
      const eps = Number(document.getElementById("ntEpSelect").value || 500);
      const alpha = Number(document.getElementById("ntAlphaSelect").value || 0.2);
      const arch = document.getElementById("ntArchSelect").value;
      const algo = document.getElementById("ntAlgoSelect").value;
      const stages = Number(document.getElementById("ntStagesSelect").value || 1);
      btn.disabled = true;
      cancelBtn.style.display = "";
      status.textContent = L(`正在训练 ${arch} / ${algo.toUpperCase()} (${eps} 局)...`, `Training ${arch} / ${algo.toUpperCase()} (${eps} ep)...`);
      activeNTupleJobId = b.runWorkerJob(
        { type: "train_ntuple", episodes: eps, alpha, algo, arch, stages, seed: "ntuple-v2", importBundle: latestLosslessBundle, runValidation: true },
        (prog) => {
          if (prog.point) {
            document.getElementById("ntEpCount").textContent = String(prog.point.episode);
            status.textContent = `Ep ${prog.ep}/${prog.total} · Avg ${prog.point.avgScore} · Max ${prog.point.maxTile} · |TD| ${prog.point.meanTdErr}`;
          }
        },
        (done) => {
          btn.disabled = false;
          cancelBtn.style.display = "none";
          latestLosslessBundle = done.losslessBundle || null;
          if (root.Game2048NTuple && latestLosslessBundle) {
            const net = new root.Game2048NTuple.NTupleTDNetwork({ arch: done.arch, algo: done.algo, stages: done.stages });
            net.importLosslessBundle(latestLosslessBundle);
            root.Game2048NTuple.setSharedNTupleNet(net);
          }
          syncNTupleStatsUI();
          const v = done.validation;
          status.textContent = v
            ? L(`✅ 完成 ${done.episodes} 局（${(done.elapsedMs / 1000).toFixed(1)}s）| 独立验证集均分 ${v.avgScore} · 中位 ${v.medianScore} · 2048率 ${v.rate2048}%`,
                `✅ Done ${done.episodes} ep (${(done.elapsedMs / 1000).toFixed(1)}s) | Holdout Val Avg ${v.avgScore} · Med ${v.medianScore} · 2048: ${v.rate2048}%`)
            : `Done ${done.episodes} episodes.`;
        },
        (err) => { btn.disabled = false; cancelBtn.style.display = "none"; status.textContent = String(err); }
      );
    });

    document.getElementById("ntCancelBtn").addEventListener("click", () => {
      if (B() && typeof B().cancelWorkerJob === "function") B().cancelWorkerJob(activeNTupleJobId);
      document.getElementById("ntCancelBtn").style.display = "none";
      document.getElementById("ntTrainBtn").disabled = false;
    });

    document.getElementById("ntLoadOfficialBtn").addEventListener("click", () => {
      if (!root.Game2048NTuple || !root.ARENA_NTUPLE_PRETRAINED) {
        document.getElementById("ntStatusLine").textContent = L("未检测到官方预训练检查点。", "Official pretrained checkpoint unavailable.");
        return;
      }
      const pre = root.ARENA_NTUPLE_PRETRAINED;
      const net = new root.Game2048NTuple.NTupleTDNetwork({ arch: pre.arch || "standard_6x4", algo: pre.algo || "tc", stages: pre.stages || 1 });
      if (net.importSparseWeights(pre)) {
        if (pre.validationSummary) net.validationSummary = pre.validationSummary;
        else if (pre.officialCheckpoint && pre.officialCheckpoint.sparseRestored2Ply) net.validationSummary = pre.officialCheckpoint.sparseRestored2Ply;
        root.Game2048NTuple.setSharedNTupleNet(net);
        latestLosslessBundle = net.exportLosslessBundle("official_tc_120k", `Official Pretrained (${pre.episodes} ep)`);
        syncNTupleStatsUI();
        document.getElementById("ntStatusLine").textContent = L(
          `⭐ 已载入官方预训练模型（${pre.episodes} 局 TC · 独立验证集 2-ply 均分 ${net.validationSummary?.avgScore || "--"} · 2048率 ${net.validationSummary?.rate2048 || "--"}% · 4096率 ${net.validationSummary?.rate4096 || 0}%）`,
          `⭐ Loaded Official Pretrained (${pre.episodes} ep TC · Holdout 2-ply Avg ${net.validationSummary?.avgScore || "--"} · 2048: ${net.validationSummary?.rate2048 || "--"}% · 4096: ${net.validationSummary?.rate4096 || 0}%)`
        );
      }
    });

    // Lossless Pro-5Tuple 120k Binary Gzip Loader (/models/ntuple_pro5_120k.ntbin.gz)
    document.getElementById("ntLoadPro120kBtn").addEventListener("click", async () => {
      const status = document.getElementById("ntStatusLine");
      if (!root.Game2048NTuple) return;
      status.textContent = L("⏳ 正在下载并无损解压 Pro-5Tuple 120k 模型...", "⏳ Downloading & decompressing lossless Pro-5Tuple 120k model...");
      try {
        const resp = await fetch("/models/ntuple_pro5_120k.ntbin.gz");
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        let rawBuf = await resp.arrayBuffer();
        const peek = new Uint8Array(rawBuf, 0, 2);
        if (peek[0] === 0x1f && peek[1] === 0x8b && typeof DecompressionStream !== "undefined") {
          const ds = new DecompressionStream("gzip");
          rawBuf = await new Response(new Blob([rawBuf]).stream().pipeThrough(ds)).arrayBuffer();
        }
        const dv = new DataView(rawBuf);
        const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
        if (magic !== "ARNT") throw new Error("Invalid ARNT binary header");
        const metaLen = dv.getUint32(4, true);
        const metaJson = new TextDecoder().decode(new Uint8Array(rawBuf, 8, metaLen));
        const meta = JSON.parse(metaJson);
        const tables = [];
        let off = 8 + metaLen;
        for (const len of meta.tableLengths) {
          const byteLen = len * 4;
          tables.push(new Float32Array(rawBuf.slice(off, off + byteLen)));
          off += byteLen;
        }
        const bundle = Object.assign({}, meta, { tables });
        const net = new root.Game2048NTuple.NTupleTDNetwork({ arch: meta.arch, algo: meta.algo, stages: meta.stages });
        const imp = net.importLosslessBundle(bundle);
        if (!imp.ok) throw new Error(imp.error || "Checksum failed");
        root.Game2048NTuple.setSharedNTupleNet(net);
        latestLosslessBundle = bundle;
        if (Store()) Store().saveNTupleModel(bundle).then(renderSavedNTupleModels).catch(() => {});
        syncNTupleStatsUI();
        const v = meta.validationSummary || {};
        status.textContent = L(
          `🚀 已无损加载 Pro-5Tuple (${meta.episodes} 局 · 校验 #${imp.checksum}) | 2-ply 均分 ${v.avgScore || "--"} · 2048率 ${v.rate2048 || "--"}% · 4096率 ${v.rate4096 || "--"}% · 8192率 ${v.rate8192 || 0}%`,
          `🚀 Loaded Lossless Pro-5Tuple (${meta.episodes} ep · #${imp.checksum}) | 2-ply Avg ${v.avgScore || "--"} · 2048: ${v.rate2048 || "--"}% · 4096: ${v.rate4096 || "--"}% · 8192: ${v.rate8192 || 0}%`
        );
      } catch (err) {
        status.textContent = `❌ ${String(err && err.message ? err.message : err)}`;
      }
    });

    // Live WASM/SIMD Engine Status Badge
    const updateWasmBadge = () => {
      const badge = document.getElementById("wasmStatusBadge");
      if (!badge) return;
      const w = root.Game2048WasmAI;
      if (w && w.isReady && w.isReady()) {
        const st = w.getStatus();
        badge.textContent = `⚡ WebAssembly Bitboard Engine: ACTIVE (${st.initElapsedMs}ms) · SIMD v128: ${st.simdReady ? "ENABLED" : "JS Fallback"}`;
      } else {
        badge.textContent = "⚙ Engine Backend: Pure JS Bitboard (WASM initializing...)";
        if (w && typeof w.init === "function") w.init().then(() => { if (w.isReady()) updateWasmBadge(); }).catch(() => {});
      }
    };
    updateWasmBadge();

    document.getElementById("ntSaveIdbBtn").addEventListener("click", async () => {
      if (!root.Game2048NTuple || !Store()) return;
      const bundle = latestLosslessBundle || root.Game2048NTuple.getSharedNTupleNet(false).exportLosslessBundle();
      await Store().saveNTupleModel(bundle);
      renderSavedNTupleModels();
      document.getElementById("ntStatusLine").textContent = L(`💾 已无损保存至 IndexedDB（校验 #${bundle.checksum}）！`, `💾 Saved losslessly to IndexedDB (#${bundle.checksum})!`);
    });

    document.getElementById("ntUseLiveBtn").addEventListener("click", () => {
      const sel = document.getElementById("secretAlgoSelect") || document.getElementById("aiAlgoSelect");
      if (sel) { sel.value = "ntuple_hybrid"; sel.dispatchEvent(new Event("change")); }
      B() && B().showBanner(L("实盘 AI 已切换为 N-Tuple + Expectimax 混合搜索！", "Live AI switched to N-Tuple + Expectimax Hybrid!"), false);
    });

    document.getElementById("ntExportBtn").addEventListener("click", () => {
      const data = root.Game2048NTuple ? root.Game2048NTuple.getSharedNTupleNet(false).exportSparseWeights(2000) : null;
      if (!data) return;
      const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `2048-arena-ntuple-${data.arch}-ep${data.episodes}.json`;
      a.click();
    });

    document.getElementById("ntImportInput").addEventListener("change", (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (!f || !root.Game2048NTuple) return;
      if (f.size > 12 * 1024 * 1024) { document.getElementById("ntStatusLine").textContent = "File > 12MB cap rejected."; return; }
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const parsed = JSON.parse(String(rd.result || "{}"));
          const net = root.Game2048NTuple.getSharedNTupleNet(false);
          if (net.importSparseWeights(parsed)) {
            latestLosslessBundle = net.exportLosslessBundle();
            syncNTupleStatsUI();
            document.getElementById("ntStatusLine").textContent = L(`✅ 导入权重成功（${parsed.episodes} 局）`, `✅ Imported weights (${parsed.episodes} ep)`);
          } else {
            document.getElementById("ntStatusLine").textContent = L("格式校验未通过。", "Schema validation failed.");
          }
        } catch {
          document.getElementById("ntStatusLine").textContent = "Invalid JSON.";
        }
      };
      rd.readAsText(f);
    });

    // Explainability v2 (Tree + Chance Probabilities + Feature Attribution + Multi-Algo Votes + Save as Endgame)
    function renderDecisionAndHeatmap() {
      const b = B();
      if (!b || !root.Game2048NTuple) return;
      const grid = b.getGrid();
      const branchesEl = document.getElementById("expTreeBranches");
      const hmGrid = document.getElementById("expHeatmapGrid");
      const distBox = document.getElementById("expDistDiagBox");
      const multiBar = document.getElementById("expMultiAlgoBar");
      if (!grid || grid.length !== 4) {
        if (branchesEl) branchesEl.innerHTML = `<div class="share-tip">${L("当前非 4×4 棋盘，经典 4×4 决策树已自动停用以防误导。", "Non-4x4 board detected; 4x4 search tree paused to avoid misleading estimates.")}</div>`;
        return;
      }
      const exp = root.Game2048NTuple.buildSearchTreeExplanation(grid, root.Game2048AI);
      if (!exp) return;
      const dLbl = ["↑", "↓", "←", "→"];
      if (multiBar && Array.isArray(exp.multiAlgo)) {
        multiBar.innerHTML = `<span class="lb-mode-tag">${L("多算法投票（非绝对真理）", "Multi-Algo Votes (Estimates)")}:</span> ` +
          exp.multiAlgo.map((m) => `<span class="lb-mode-tag">${esc(m.algoId)} → <strong>${m.bestDir >= 0 ? dLbl[m.bestDir] : "✕"}</strong> (${m.nodes}n)</span>`).join(" ");
      }
      branchesEl.innerHTML = exp.branches.map((br, idx) => {
        if (!br.legal) return `<div class="auth-identity-row" style="opacity:0.5;"><span><strong>${br.label} ${isEn() ? br.en : br.zh}</strong> · ${L("不可移动", "Illegal")}</span><span>—</span></div>`;
        const badge = idx === 0 ? `<span class="auth-id-badge">${L("搜索推荐", "Search Pick")}</span>` : "";
        const featHtml = br.features && br.features.parts
          ? Object.entries(br.features.parts).slice(0, 5).map(([k, v]) => `<span style="font-size:10px;padding:1px 5px;border-radius:5px;background:var(--bg-subtle);border:1px solid var(--border);">${k}:${Math.round(v)}</span>`).join(" ")
          : "";
        const childrenHtml = br.children.map((ch) => `<span style="padding:2px 5px;border-radius:6px;background:var(--bg-panel);border:1px solid var(--border);font-size:10px;">${ch.spawn} (${ch.probPct}%) → ${ch.bestReply} (${ch.score})</span>`).join(" ");
        return `<details class="auth-identity-row" ${idx === 0 ? "open" : ""} style="flex-direction:column;align-items:stretch;gap:4px;">
          <summary style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span><strong>${br.label} ${isEn() ? br.en : br.zh}</strong>${badge} · +${br.gain} · ${L("空", "E")}${br.deltaEmpty >= 0 ? "+" : ""}${br.deltaEmpty} · ${L("险", "Risk")} ${br.riskScore}%</span>
            <strong>${L("估值", "Est.")} ${br.expectedVal}</strong>
          </summary>
          <div style="display:flex;gap:4px;flex-wrap:wrap;">${featHtml}</div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;">${childrenHtml}</div>
        </details>`;
      }).join("");

      const tagColor = { anchor_good: "rgba(16,185,129,0.28)", anchor_risk: "rgba(239,68,68,0.34)", trapped: "rgba(239,68,68,0.3)", merge_ready: "rgba(245,158,11,0.28)", chain_ok: "rgba(59,130,246,0.2)", neutral: "rgba(148,163,184,0.12)", empty: "rgba(148,163,184,0.06)", obstacle: "rgba(30,30,30,0.4)" };
      hmGrid.innerHTML = exp.heatmap.cells.flat().map((cell) =>
        `<div title="${cell.tag}" style="aspect-ratio:1;display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:7px;background:${tagColor[cell.tag] || tagColor.neutral};border:1px solid var(--border);font-weight:800;font-size:12px;">
          <span>${cell.value > 0 ? cell.value : (cell.value === 0 ? "·" : "■")}</span>
        </div>`
      ).join("");

      const diag = root.Game2048NTuple.diagnoseFailureCauses(grid);
      const distRows = Object.entries(exp.heatmap.distribution).sort((a, b) => Number(b[0]) - Number(a[0])).map(([k, v]) => `<span class="lb-mode-tag">${k}×${v}</span>`).join(" ");
      distBox.innerHTML = `<div style="margin-bottom:5px;">${L("空格", "Empty")}:<strong>${exp.heatmap.emptyCount}</strong> · ${L("可合对", "Pairs")}:<strong>${exp.heatmap.mergePairs}</strong> · ${L("夹死", "Trapped")}:<strong>${exp.heatmap.trappedCount}</strong></div>` +
        `<div style="display:flex;flex-wrap:wrap;gap:3px;margin-bottom:5px;">${distRows || "—"}</div>` +
        `<div>${diag.causes.map((c) => esc(isEn() ? c.en : c.zh)).join("; ")}</div>`;
    }
    document.getElementById("expRefreshBoardBtn").addEventListener("click", renderDecisionAndHeatmap);
    document.getElementById("expSaveAsEndgameBtn").addEventListener("click", () => {
      const b = B();
      if (!b) return;
      const mat = b.getGrid();
      if (mat && b.setEditorMatrix) {
        b.closeModal("aiLabModal");
        b.openModal("editorModal");
        b.setEditorMatrix(mat);
        b.showBanner(L("📌 已将当前棋盘导入残局编辑器！", "📌 Current position loaded into Endgame Editor!"), false);
      }
    });

    // AI Duel + Round-Robin League
    function renderMiniGridHtml(mat, title, score) {
      return `<div style="padding:6px;border-radius:9px;background:var(--bg-panel);border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:4px;"><strong>${esc(title)}</strong><span>${score}</span></div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:3px;">
          ${mat.flat().map((v) => `<div style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;border-radius:4px;font-size:10px;font-weight:800;background:${v ? "rgba(226,171,39,0.2)" : "var(--bg-subtle)"};">${v || ""}</div>`).join("")}
        </div>
      </div>`;
    }
    document.getElementById("aiDuelStartBtn").addEventListener("click", () => {
      const b = B();
      if (!b) return;
      if (aiDuelTimer) { clearInterval(aiDuelTimer); aiDuelTimer = null; }
      const algoA = document.getElementById("aiDuelAlgoA").value;
      const algoB = document.getElementById("aiDuelAlgoB").value;
      const seed = (document.getElementById("aiDuelSeedInput").value || "LEAGUE-2048").trim();
      const status = document.getElementById("aiDuelStatus");
      const wrap = document.getElementById("aiDuelBoardsWrap");
      const btn = document.getElementById("aiDuelStartBtn");
      btn.disabled = true;
      status.textContent = `[${seed}] ${algoA} vs ${algoB}...`;
      b.runWorkerJob(
        { type: "ai_duel", algoA, algoB, seed, maxMoves: 900 },
        (prog) => { status.textContent = `Step ${prog.step} | A:${prog.sA} (${prog.maxA}) vs B:${prog.sB} (${prog.maxB})`; },
        (done) => {
          btn.disabled = false;
          latestAiDuelData = done;
          const divTxt = done.keyDivergences && done.keyDivergences.length ? ` · ${L("首个分歧步", "First divergence")}: #${done.keyDivergences[0].step}` : "";
          status.textContent = `🏆 ${done.algoA}: ${done.sA} (${done.maxA}, ${done.avgMsA}ms) vs ${done.algoB}: ${done.sB} (${done.maxB}, ${done.avgMsB}ms)${divTxt}`;
          wrap.style.display = "grid";
          let fi = 0;
          const draw = () => {
            const f = done.frames[fi++];
            if (!f) { clearInterval(aiDuelTimer); aiDuelTimer = null; return; }
            wrap.innerHTML = renderMiniGridHtml(f.gA, done.algoA, f.sA) + renderMiniGridHtml(f.gB, done.algoB, f.sB);
            if (fi >= done.frames.length) { clearInterval(aiDuelTimer); aiDuelTimer = null; }
          };
          draw();
          aiDuelTimer = setInterval(draw, 110);
        },
        (err) => { btn.disabled = false; status.textContent = String(err); }
      );
    });

    document.getElementById("aiLeagueRunBtn").addEventListener("click", () => {
      const b = B();
      if (!b) return;
      const btn = document.getElementById("aiLeagueRunBtn");
      const status = document.getElementById("aiDuelStatus");
      const tbl = document.getElementById("aiLeagueTableWrap");
      btn.disabled = true;
      status.textContent = L("正在运行 5 算法循环锦标赛（4 同种子）...", "Running 5-algo Round-Robin League (4 paired seeds)...");
      b.runWorkerJob(
        { type: "ai_league", algos: ["expectimax", "ntuple_hybrid", "ntuple_td", "beam_search", "mcts"], seedsCount: 4, baseSeed: document.getElementById("aiDuelSeedInput").value || "RR-2048", maxMoves: 900 },
        (p) => { status.textContent = `League ${p.doneAlgos}/${p.totalAlgos}: ${p.algo}...`; },
        (done) => {
          btn.disabled = false;
          latestAiDuelData = { league: done, seed: (done.seeds && done.seeds[0]) || "RR" };
          status.textContent = `🏆 ${L("多算法循环赛完成", "Round-Robin League Finished")} (${(done.elapsedMs / 1000).toFixed(1)}s)`;
          tbl.style.display = "flex";
          tbl.innerHTML = (done.table || []).map((row, idx) =>
            `<div class="auth-identity-row"><span>#${idx + 1} <strong>${esc(row.algo)}</strong> · ${row.wins}W-${row.losses}L-${row.draws}D · Max ${row.maxTile}</span><strong>${row.points} pts (avg ${row.avgScore})</strong></div>`
          ).join("");
        },
        (err) => { btn.disabled = false; status.textContent = String(err); }
      );
    });

    async function loadPublicExperiments() {
      const b = B();
      const list = document.getElementById("expPublicList");
      if (!b || !list) return;
      try {
        const d = await b.apiFetch("/api/ai/experiments").then((r) => r.json());
        if (d && d.ok && Array.isArray(d.experiments) && d.experiments.length) {
          list.innerHTML = d.experiments.slice(0, 12).map((e) =>
            `<div class="auth-identity-row">
              <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><strong>${esc(e.title)}</strong> <span style="color:var(--text-muted);">by ${esc(e.author)} · ${esc(e.seed)}</span></div>
              <button class="btn-sec" type="button" data-copy-exp="${esc(e.id)}" style="padding:2px 8px;font-size:10.5px;">${L("复制链接", "Copy")}</button>
            </div>`
          ).join("");
          list.querySelectorAll("[data-copy-exp]").forEach((btn) => {
            btn.onclick = () => {
              const url = `${location.origin}/?exp=${btn.getAttribute("data-copy-exp")}`;
              navigator.clipboard?.writeText(url).catch(() => {});
              document.getElementById("expShareTip").textContent = url;
            };
          });
        }
      } catch {}
    }

    document.getElementById("expSaveLatestBtn").addEventListener("click", async () => {
      const b = B();
      const tip = document.getElementById("expShareTip");
      if (!b) return;
      const auth = b.getAuth();
      const payload = latestAiDuelData && latestAiDuelData.algoA
        ? { title: `${latestAiDuelData.algoA} vs ${latestAiDuelData.algoB}`, author: (auth && auth.name) || "Researcher", seed: latestAiDuelData.seed, config: { type: "ai_duel" }, results: { sA: latestAiDuelData.sA, sB: latestAiDuelData.sB, winner: latestAiDuelData.winner } }
        : { title: `AI Lab Experiment (${document.getElementById("arenaSeedInput")?.value || "v2"})`, author: (auth && auth.name) || "Researcher", seed: document.getElementById("arenaSeedInput")?.value || "v2", config: { budget: document.getElementById("arenaBudgetModeSel")?.value || "fixed_depth" }, results: latestAiDuelData || { note: "Snapshot" } };
      if (Store()) Store().saveAiExperimentLocal(payload).catch(() => {});
      try {
        const res = await b.apiFetch("/api/ai/experiments/save", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify(payload) });
        const d = await res.json();
        if (res.ok && d && d.ok) {
          const url = `${location.origin}/?exp=${d.experiment.id}`;
          navigator.clipboard?.writeText(url).catch(() => {});
          tip.textContent = `✅ ${url}`;
          loadPublicExperiments();
        }
      } catch { tip.textContent = L("已保存至本地 IndexedDB 实验库。", "Saved locally to IndexedDB."); }
    });
  }

  // =========================================================================
  // 3. COMPETITIVE V2: TOURNAMENTS, GLICKO-2, BO3/BO5 SERIES & REPLAY VERIFY
  // =========================================================================
  function enhancePvpReplayAndLeaderboard() {
    const pvpModal = document.getElementById("pvpModal");
    if (pvpModal && !document.getElementById("pvpEcoTabs")) {
      const dialog = pvpModal.querySelector(".modal-dialog");
      dialog.style.width = "min(540px, 95vw)";
      dialog.style.maxHeight = "90vh";
      dialog.style.overflowY = "auto";
      const head = dialog.querySelector(".modal-head");
      const existingChildren = Array.from(dialog.children).filter((el) => el !== head);
      const realtimeWrap = document.createElement("div");
      realtimeWrap.id = "pvpEcoRealtimeWrap";
      realtimeWrap.style.cssText = "display:flex;flex-direction:column;gap:10px;";
      existingChildren.forEach((el) => realtimeWrap.appendChild(el));

      const tabs = document.createElement("div");
      tabs.id = "pvpEcoTabs";
      tabs.className = "lb-tabs";
      tabs.style.gridTemplateColumns = "1fr 1fr 1fr";
      tabs.innerHTML = `
        <button class="lb-tab active" id="pvpSubTabReal" type="button" data-i18n="eco_pvp_realtime">${esc(T("eco_pvp_realtime"))}</button>
        <button class="lb-tab" id="pvpSubTabTourn" type="button" data-i18n="eco_pvp_tourn">${esc(T("eco_pvp_tourn"))}</button>
        <button class="lb-tab" id="pvpSubTabSeason" type="button" data-i18n="eco_pvp_season">${esc(T("eco_pvp_season"))}</button>
      `;

      const tournPane = document.createElement("div");
      tournPane.id = "pvpEcoTournPane";
      tournPane.style.cssText = "display:none;flex-direction:column;gap:8px;";
      tournPane.innerHTML = `
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <input class="lb-input" id="trnJoinCodeInput" type="text" maxlength="10" placeholder="${L("私人赛事邀请码...", "Private invite code...")}" style="flex:1;min-width:120px;text-transform:uppercase;" />
          <button class="btn-sec" id="trnJoinCodeBtn" type="button" style="padding:5px 10px;font-size:11.5px;">${L("查找", "Find")}</button>
          <button class="btn" id="trnToggleCreateBtn" type="button" style="padding:5px 10px;font-size:11.5px;">+ ${L("创建赛事", "Create")}</button>
        </div>
        <div id="trnCreateForm" style="display:none;flex-direction:column;gap:6px;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);">
          <input class="lb-input" id="trnTitleInput" type="text" maxlength="32" placeholder="${L("赛事名称", "Tournament title")}" />
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:5px;">
            <select class="theme-select" id="trnFormatSelect" style="padding:4px;font-size:11.5px;">
              <option value="async_seed">Async Seed</option>
              <option value="points_cup">Points Cup</option>
              <option value="knockout">Knockout</option>
            </select>
            <select class="theme-select" id="trnModeSelect" style="padding:4px;font-size:11.5px;">
              <option value="normal">Classic 4×4</option>
              <option value="blitz">60s Blitz</option>
              <option value="master5">Master 5×5</option>
              <option value="fibonacci">Fibonacci</option>
            </select>
            <input class="lb-input" id="trnSeedInput" type="text" maxlength="24" placeholder="Seed" style="padding:4px;font-size:11.5px;" />
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label style="font-size:11.5px;display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" id="trnPublicChk" checked /> ${L("公开可见", "Public")}</label>
            <button class="btn" id="trnCreateSubmitBtn" type="button" style="padding:4px 11px;font-size:11.5px;">${L("创建", "Create")}</button>
          </div>
          <div id="trnCreateTip" class="share-tip" style="text-align:left;min-height:14px;"></div>
        </div>
        <div id="trnListBox" style="display:flex;flex-direction:column;gap:7px;max-height:46vh;overflow-y:auto;"></div>
      `;

      const seasonPane = document.createElement("div");
      seasonPane.id = "pvpEcoSeasonPane";
      seasonPane.style.cssText = "display:none;flex-direction:column;gap:8px;";
      seasonPane.innerHTML = `
        <div style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
          <strong style="font-size:12px;" data-i18n="eco_series_create">${esc(T("eco_series_create"))}</strong>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <input class="lb-input" id="seriesOppInput" type="text" maxlength="20" placeholder="${L("对手昵称", "Opponent name")}" style="flex:1;min-width:110px;padding:4px 7px;font-size:11.5px;" />
            <select class="theme-select" id="seriesBoSel" style="padding:4px;font-size:11.5px;"><option value="3">BO3 (3 Seeds)</option><option value="5">BO5 (5 Seeds)</option></select>
            <button class="btn" id="seriesCreateBtn" type="button" style="padding:4px 10px;font-size:11.5px;">+ ${L("创建系列赛", "Start")}</button>
          </div>
          <div id="seriesStatusBox" style="font-size:11.5px;color:var(--text-muted);"></div>
        </div>
        <div id="glickoBoardBox" style="display:flex;flex-direction:column;gap:5px;"></div>
        <div id="seasonContentBox" class="share-tip"></div>
      `;

      head.insertAdjacentElement("afterend", tabs);
      tabs.insertAdjacentElement("afterend", realtimeWrap);
      realtimeWrap.insertAdjacentElement("afterend", tournPane);
      tournPane.insertAdjacentElement("afterend", seasonPane);

      const switchPvpTab = (which) => {
        ["pvpSubTabReal", "pvpSubTabTourn", "pvpSubTabSeason"].forEach((id) => document.getElementById(id).classList.toggle("active", id === which));
        realtimeWrap.style.display = which === "pvpSubTabReal" ? "flex" : "none";
        tournPane.style.display = which === "pvpSubTabTourn" ? "flex" : "none";
        seasonPane.style.display = which === "pvpSubTabSeason" ? "flex" : "none";
        if (which === "pvpSubTabTourn") loadTournamentsUI();
        if (which === "pvpSubTabSeason") { loadGlickoUI(); loadSeasonsUI(); }
      };
      document.getElementById("pvpSubTabReal").onclick = () => switchPvpTab("pvpSubTabReal");
      document.getElementById("pvpSubTabTourn").onclick = () => switchPvpTab("pvpSubTabTourn");
      document.getElementById("pvpSubTabSeason").onclick = () => switchPvpTab("pvpSubTabSeason");
      document.getElementById("trnToggleCreateBtn").onclick = () => { const f = document.getElementById("trnCreateForm"); f.style.display = f.style.display === "none" ? "flex" : "none"; };
      document.getElementById("trnCreateSubmitBtn").onclick = createTournamentFromUI;
      document.getElementById("trnJoinCodeBtn").onclick = async () => {
        const code = (document.getElementById("trnJoinCodeInput").value || "").trim().toUpperCase();
        if (!code || !B()) return;
        const r = await B().apiFetch(`/api/tournaments?code=${encodeURIComponent(code)}`);
        const d = await r.json();
        if (r.ok && d && d.tournament) renderTournamentsList([d.tournament]);
        else B().showBanner((d && d.error) || "Not found", false);
      };
      document.getElementById("seriesCreateBtn").onclick = async () => {
        const b = B();
        const box = document.getElementById("seriesStatusBox");
        if (!b) return;
        const opp = (document.getElementById("seriesOppInput").value || "Rival").trim();
        const bo = Number(document.getElementById("seriesBoSel").value || 3);
        const r = await b.apiFetch("/api/series/create", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ playerB: opp, bestOf: bo, modeKey: "normal" }) }).then((x) => x.json()).catch(() => null);
        if (r && r.ok && r.series) {
          const s = r.series;
          box.innerHTML = `✅ <strong>BO${s.bestOf}</strong> (${esc(s.playerA)} vs ${esc(s.playerB)}) · Seeds: <code>${esc(s.seeds.join(", "))}</code> ` +
            `<button class="btn-sec" id="seriesPlayG1Btn" type="button" style="padding:2px 7px;font-size:11px;margin-left:4px;">▶ Game 1</button>`;
          document.getElementById("seriesPlayG1Btn").onclick = () => {
            b.closeModal("pvpModal");
            b.startModeWithSeed("normal", 4, s.seeds[0]);
          };
        }
      };
    }

    // Upgrade #replayModal with Server Deterministic Verification + Save Frame as Endgame (Sec 12 & 13.3)
    const replayModal = document.getElementById("replayModal");
    if (replayModal && !document.getElementById("ecoReplayVerifyBar")) {
      const panePlayer = document.getElementById("replayPanePlayer");
      if (panePlayer) {
        const bar = document.createElement("div");
        bar.id = "ecoReplayVerifyBar";
        bar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;align-items:center;padding:6px 8px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);";
        bar.innerHTML = `
          <button class="btn-sec" id="ecoReplayVerifyBtn" type="button" data-i18n="eco_replay_verify_btn" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_replay_verify_btn"))}</button>
          <button class="btn-sec" id="ecoReplayToEndgameBtn" type="button" data-i18n="eco_replay_to_endgame" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_replay_to_endgame"))}</button>
          <span id="ecoReplayVerifyBadge" style="font-size:11px;color:var(--text-muted);"></span>
        `;
        panePlayer.appendChild(bar);
        document.getElementById("ecoReplayVerifyBtn").onclick = async () => {
          const b = B();
          const badge = document.getElementById("ecoReplayVerifyBadge");
          if (!b || typeof b.getRunDescriptor !== "function") return;
          const desc = b.getRunDescriptor();
          if (!desc || !desc.events || !desc.events.length) { badge.textContent = L("尚无可校验的步数记录。", "Play a few moves first."); return; }
          badge.textContent = L("正在服务端重放校验...", "Verifying deterministically on server...");
          try {
            const res = await b.apiFetch("/api/replay/verify", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ descriptor: desc }) });
            const d = await res.json();
            if (res.ok && d && d.ok) {
              badge.innerHTML = d.verified
                ? `<strong style="color:#10b981;">${esc(T("eco_replay_verified_ok"))} (ID: ${esc(d.replay.id)})</strong>`
                : `<strong style="color:#ef4444;">⚠ ${esc(d.detail)}</strong>`;
            } else badge.textContent = (d && d.error) || "Verification failed";
          } catch { badge.textContent = L("离线状态下仅执行本地重放校验。", "Offline: local verification only."); }
        };
        document.getElementById("ecoReplayToEndgameBtn").onclick = () => {
          const b = B();
          if (!b || typeof b.getReplayFrameMatrix !== "function") return;
          const mat = b.getReplayFrameMatrix();
          if (mat && b.setEditorMatrix) {
            b.closeModal("replayModal");
            b.openModal("editorModal");
            b.setEditorMatrix(mat);
            b.showBanner(L("🎯 已将当前回放帧导入残局编辑器！", "🎯 Replay frame loaded into Endgame Editor!"), false);
          }
        };
      }
    }

    // Upgrade #lbModal with Monthly, Mode/Size & World Records
    const lbModal = document.getElementById("lbModal");
    if (lbModal && !document.getElementById("lbEcoBar")) {
      const lbTabs = lbModal.querySelector(".lb-tabs");
      if (lbTabs) {
        const ecoBar = document.createElement("div");
        ecoBar.id = "lbEcoBar";
        ecoBar.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-top:4px;";
        ecoBar.innerHTML = `
          <button class="btn-sec" id="lbEcoMonthlyBtn" type="button" data-i18n="eco_lb_monthly" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_lb_monthly"))}</button>
          <button class="btn-sec" id="lbEcoModeBoardBtn" type="button" data-i18n="eco_lb_mode" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_lb_mode"))}</button>
          <button class="btn-sec" id="lbEcoWrBtn" type="button" data-i18n="eco_lb_wr" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_lb_wr"))}</button>
          <select class="theme-select" id="lbEcoModeSel" style="display:none;padding:3px 6px;font-size:11.5px;">
            <option value="normal:4">Classic 4×4</option><option value="master3:3">3×3</option><option value="master5:5">5×5</option>
            <option value="master6:6">6×6</option><option value="blitz:4">60s Blitz</option><option value="speeddeath:4">Speed-Death</option>
            <option value="fibonacci:4">Fibonacci</option><option value="roguelike:4">Roguelike</option><option value="items:4">Items</option>
          </select>
        `;
        const ecoPanel = document.createElement("div");
        ecoPanel.id = "lbEcoPanel";
        ecoPanel.style.cssText = "display:none;flex-direction:column;gap:6px;max-height:44vh;overflow-y:auto;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);";
        lbTabs.insertAdjacentElement("afterend", ecoBar);
        ecoBar.insertAdjacentElement("afterend", ecoPanel);
        lbTabs.querySelectorAll(".lb-tab").forEach((t) => t.addEventListener("click", () => { ecoPanel.style.display = "none"; document.getElementById("lbEcoModeSel").style.display = "none"; }));
        async function loadEcoLb(kind) {
          const b = B(); if (!b) return;
          ecoPanel.style.display = "flex";
          const sel = document.getElementById("lbEcoModeSel");
          sel.style.display = (kind === "monthly" || kind === "mode") ? "" : "none";
          const [mk, sz] = (sel.value || "normal:4").split(":");
          try {
            if (kind === "wr") {
              const d = await b.apiFetch("/api/records").then((r) => r.json());
              const cur = (d && d.current) || [];
              ecoPanel.innerHTML = cur.length
                ? cur.map((w) => `<div class="auth-identity-row"><span><strong>${esc(w.modeKey)} (${w.boardSize}×${w.boardSize})</strong> · ${esc(w.name)}</span><strong>${w.score} (${w.maxTile})</strong></div>`).join("")
                : `<div class="share-tip">${L("暂无世界纪录。", "No world records yet.")}</div>`;
            } else {
              const url = kind === "monthly" ? `/api/leaderboard?board=monthly&modeKey=${encodeURIComponent(mk)}&size=${sz}` : `/api/leaderboard?board=mode&modeKey=${encodeURIComponent(mk)}&size=${sz}`;
              const d = await b.apiFetch(url).then((r) => r.json());
              const rows = (d && d.entries) || [];
              ecoPanel.innerHTML = rows.length
                ? rows.map((e, i) => `<div class="auth-identity-row"><span>#${i + 1} <strong>${esc(e.name)}</strong> · ${e.maxTile} · ${e.moves}m</span><strong>${e.score}</strong></div>`).join("")
                : `<div class="share-tip">${L("该分类暂无记录。", "No entries yet.")}</div>`;
            }
          } catch { ecoPanel.innerHTML = `<div class="share-tip">Offline</div>`; }
        }
        let lastLbKind = "monthly";
        document.getElementById("lbEcoMonthlyBtn").onclick = () => { lastLbKind = "monthly"; loadEcoLb("monthly"); };
        document.getElementById("lbEcoModeBoardBtn").onclick = () => { lastLbKind = "mode"; loadEcoLb("mode"); };
        document.getElementById("lbEcoWrBtn").onclick = () => { lastLbKind = "wr"; loadEcoLb("wr"); };
        document.getElementById("lbEcoModeSel").onchange = () => loadEcoLb(lastLbKind);
      }
    }
  }

  async function loadGlickoUI() {
    const b = B();
    const box = document.getElementById("glickoBoardBox");
    if (!b || !box) return;
    try {
      const d = await b.apiFetch("/api/glicko/leaderboard").then((r) => r.json());
      const rows = (d && d.ratings) || [];
      box.innerHTML = `<div class="stats-section-title">⚖️ Glicko-2 Ranked Ratings (Rating ± RD)</div>` +
        (rows.length
          ? rows.slice(0, 12).map((r, i) =>
              `<div class="auth-identity-row"><span>#${i + 1} <strong>${esc(r.name)}</strong> · ${r.wins}W-${r.losses}L ${r.placementDone ? "" : `<span class="lb-mode-tag">Placement ${r.matchesPlayed}/5</span>`}</span><strong>${r.rating} ± ${r.rd}</strong></div>`
            ).join("")
          : `<div class="share-tip">${L("暂无 Glicko-2 排位记录（前 5 场为定级赛）。", "No Glicko-2 records yet (5 placement matches required).")}</div>`);
    } catch {}
  }

  async function loadTournamentsUI() {
    const b = B();
    const box = document.getElementById("trnListBox");
    if (!b || !box) return;
    try {
      const d = await b.apiFetch("/api/tournaments").then((r) => r.json());
      renderTournamentsList((d && d.tournaments) || []);
    } catch { box.innerHTML = `<div class="share-tip">Offline</div>`; }
  }

  function renderTournamentsList(list) {
    const box = document.getElementById("trnListBox");
    const b = B();
    if (!box || !b) return;
    if (!list.length) { box.innerHTML = `<div class="share-tip">${L("暂无赛事。", "No tournaments yet.")}</div>`; return; }
    box.innerHTML = list.map((t) => {
      const top3 = (t.standings || []).slice(0, 3).map((s) => `#${s.rank} ${esc(s.name)}(${s.score})`).join(" · ");
      return `<div style="padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:5px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:12.5px;">${esc(t.title)}</strong>
          <span class="lb-mode-tag">${esc(t.status)} · ${esc(t.modeKey)} ${t.boardSize}×${t.boardSize}</span>
        </div>
        <div style="font-size:11px;color:var(--text-muted);">Seed: <code>${esc(t.seed)}</code> · ${t.entryCount} ${L("人", "players")} · ${fmtDate(t.endAt)} ${t.inviteCode ? `· Code <strong>${esc(t.inviteCode)}</strong>` : ""}</div>
        <div style="font-size:11px;">${top3 || L("暂无成绩", "No scores yet")}</div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button class="btn" type="button" data-play-trn="${esc(t.id)}" style="padding:4px 10px;font-size:11.5px;">▶ ${L("报名并开局", "Register & Play")}</button>
          <button class="btn-sec" type="button" data-copy-trn="${esc(t.id)}" style="padding:4px 8px;font-size:11px;">${L("分享", "Share")}</button>
        </div>
      </div>`;
    }).join("");
    list.forEach((t) => {
      const pBtn = box.querySelector(`[data-play-trn="${t.id}"]`);
      if (pBtn) pBtn.onclick = () => {
        activeTournament = t;
        b.apiFetch("/api/tournaments/register", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ tournamentId: t.id }) }).catch(() => {});
        b.closeModal("pvpModal");
        b.startModeWithSeed(t.modeKey, t.boardSize, t.seed);
      };
      const cBtn = box.querySelector(`[data-copy-trn="${t.id}"]`);
      if (cBtn) cBtn.onclick = () => {
        const url = `${location.origin}/?tournament=${t.id}`;
        navigator.clipboard?.writeText(url).catch(() => {});
        b.showBanner(url, false);
      };
    });
  }

  async function createTournamentFromUI() {
    const b = B(); const tip = document.getElementById("trnCreateTip"); if (!b) return;
    const auth = b.getAuth();
    const modeKey = document.getElementById("trnModeSelect").value;
    const res = await b.apiFetch("/api/tournaments/create", {
      method: "POST", headers: b.getAuthHeaders(),
      body: JSON.stringify({
        title: document.getElementById("trnTitleInput").value.trim() || "Seed Cup",
        creator: (auth && auth.name) || "Player",
        format: document.getElementById("trnFormatSelect").value,
        modeKey, boardSize: modeKey === "master5" ? 5 : 4,
        seed: document.getElementById("trnSeedInput").value.trim(),
        isPublic: document.getElementById("trnPublicChk").checked, durationHours: 72,
      }),
    });
    const d = await res.json();
    if (res.ok && d && d.ok && d.tournament) {
      tip.textContent = d.tournament.inviteCode ? `Code: ${d.tournament.inviteCode}` : `Seed: ${d.tournament.seed}`;
      renderTournamentsList([d.tournament]);
    } else tip.textContent = (d && d.error) || "Error";
  }

  async function loadSeasonsUI() {
    const b = B(); const box = document.getElementById("seasonContentBox"); if (!b || !box) return;
    try {
      const d = await b.apiFetch("/api/seasons").then((r) => r.json());
      if (!d || !d.ok) return;
      const cs = d.currentSeason;
      const rows = (cs.standings || []).slice(0, 10).map((s, i) => `<div class="auth-identity-row"><span>#${i + 1} <strong>${esc(s.name)}</strong> · ${esc(isEn() ? s.tier.en : s.tier.zh)}</span><strong>Elo ${s.elo}</strong></div>`).join("");
      box.innerHTML = `<div style="text-align:left;display:flex;flex-direction:column;gap:5px;"><strong>🏆 ${esc(cs.title)}</strong>${rows || ""}</div>`;
    } catch {}
  }

  // =========================================================================
  // 4. UNLIMITED INDEXEDDB PERSONAL ANALYTICS + H2H COMPARE (Sec 18)
  // =========================================================================
  function enhanceStatsAndAnalytics() {
    const statsModal = document.getElementById("statsModal");
    if (!statsModal || document.getElementById("deepAnalyticsSection")) return;
    const dialog = statsModal.querySelector(".modal-dialog");
    const sec = document.createElement("div");
    sec.id = "deepAnalyticsSection";
    sec.style.cssText = "margin-top:12px;padding-top:12px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:9px;";
    sec.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <strong style="font-size:13px;" data-i18n="eco_analytics_head">${esc(T("eco_analytics_head"))}</strong>
        <select class="theme-select" id="analyticsCatFilter" style="padding:3px 6px;font-size:11.5px;">
          <option value="all" data-i18n="eco_cat_all">${esc(T("eco_cat_all"))}</option>
          <option value="ranked" data-i18n="eco_cat_ranked">${esc(T("eco_cat_ranked"))}</option>
          <option value="casual" data-i18n="eco_cat_casual">${esc(T("eco_cat_casual"))}</option>
          <option value="assist" data-i18n="eco_cat_assist">${esc(T("eco_cat_assist"))}</option>
          <option value="training" data-i18n="eco_cat_training">${esc(T("eco_cat_training"))}</option>
        </select>
      </div>
      <div id="deepTrendChartWrap" style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);"></div>
      <div id="deepHistoryPagedWrap" style="display:flex;flex-direction:column;gap:4px;font-size:11.5px;"></div>
      <div id="deepPbTimelineWrap" style="font-size:11px;color:var(--text-muted);"></div>
      <div style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;gap:6px;">
          <input class="lb-input" id="compareTargetInput" type="text" maxlength="16" data-i18n-placeholder="eco_compare_ph" placeholder="${esc(T("eco_compare_ph"))}" style="flex:1;" />
          <button class="btn" id="compareRunBtn" type="button" data-i18n="eco_compare_btn" style="padding:4px 11px;font-size:11.5px;">${esc(T("eco_compare_btn"))}</button>
        </div>
        <div id="compareResultBox" style="font-size:11.5px;"></div>
      </div>
    `;
    dialog.appendChild(sec);
    document.getElementById("compareRunBtn").onclick = () => runPlayerCompareUI(document.getElementById("compareTargetInput").value.trim());
    document.getElementById("analyticsCatFilter").onchange = () => { analyticsPage = 1; renderDeepAnalyticsPanel(); };
    new MutationObserver(() => { if (statsModal.classList.contains("open")) renderDeepAnalyticsPanel(); }).observe(statsModal, { attributes: true, attributeFilter: ["class"] });
  }

  async function renderDeepAnalyticsPanel() {
    const chartWrap = document.getElementById("deepTrendChartWrap");
    const pageWrap = document.getElementById("deepHistoryPagedWrap");
    const pbWrap = document.getElementById("deepPbTimelineWrap");
    if (!chartWrap || !Store()) return;
    const cat = document.getElementById("analyticsCatFilter")?.value || "all";
    const stats = await Store().computePersonalAnalytics({ category: cat });
    const paged = await Store().queryRunHistory({ category: cat, page: analyticsPage, pageSize: 6 });

    if (stats.totalGames === 0) {
      chartWrap.innerHTML = `<div class="share-tip">${L("该分类下暂无对局记录（已严格区分排位/休闲/辅助/训练）。", "No runs in this category yet (Ranked/Casual/Assist/Training strictly isolated).")}</div>`;
      if (pageWrap) pageWrap.innerHTML = "";
      if (pbWrap) pbWrap.innerHTML = "";
      return;
    }

    const recent = stats.recentTrend;
    const w = 380, h = 84, pad = 14;
    const maxS = Math.max(500, ...recent.map((r) => r.score));
    const pts = recent.length >= 2
      ? recent.map((r, i) => `${(pad + (i / (recent.length - 1)) * (w - pad * 2)).toFixed(1)},${(h - pad - (r.score / maxS) * (h - pad * 2)).toFixed(1)}`).join(" ")
      : "";
    chartWrap.innerHTML = `
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;font-size:11px;margin-bottom:4px;">
        <span><strong>${stats.totalGames}</strong> ${L("局", "runs")} · Best <strong>${stats.bestScore}</strong> (${stats.bestTile}) · Avg <strong>${stats.avgScore}</strong> · Med <strong>${stats.medianScore}</strong></span>
        <span>${stats.scorePerMove} pts/mv · ${L("合块率", "Merge")} ${stats.mergeEfficiencyPct}% · ${L("锁角", "Corner")} ${stats.avgCornerPct}%</span>
      </div>
      ${pts ? `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:84px;display:block;"><polyline fill="none" stroke="#e2ab27" stroke-width="2.5" points="${pts}" /></svg>` : ""}`;

    if (pageWrap) {
      pageWrap.innerHTML = paged.items.map((r) =>
        `<div class="auth-identity-row"><span>${fmtDate(r.ts)} · <strong>${esc(r.mode)}</strong> (${r.size}×${r.size}) <span class="lb-mode-tag">${esc(r.category)}</span></span><strong>${r.score} (${r.maxTile})</strong></div>`
      ).join("") +
      `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:3px;">
        <button class="btn-sec" id="anPrevPg" type="button" ${paged.page <= 1 ? "disabled" : ""} style="padding:2px 8px;font-size:11px;">←</button>
        <span>${paged.page} / ${paged.totalPages} (${paged.total})</span>
        <button class="btn-sec" id="anNextPg" type="button" ${paged.page >= paged.totalPages ? "disabled" : ""} style="padding:2px 8px;font-size:11px;">→</button>
      </div>`;
      const prev = document.getElementById("anPrevPg"), next = document.getElementById("anNextPg");
      if (prev) prev.onclick = () => { if (analyticsPage > 1) { analyticsPage--; renderDeepAnalyticsPanel(); } };
      if (next) next.onclick = () => { if (analyticsPage < paged.totalPages) { analyticsPage++; renderDeepAnalyticsPanel(); } };
    }
    if (pbWrap) {
      pbWrap.innerHTML = stats.pbTimeline.length
        ? stats.pbTimeline.slice(-4).reverse().map((p) => `🏅 ${fmtDate(p.ts)} · ${esc(p.mode)} → <strong>${p.score}</strong> (${p.maxTile})`).join("<br/>")
        : "";
    }
  }

  async function runPlayerCompareUI(targetName) {
    const b = B(); const box = document.getElementById("compareResultBox"); if (!b || !box || !targetName) return;
    const auth = b.getAuth();
    const myName = (auth && auth.name) || localStorage.getItem("game2048_lb_name_v1") || "Guest";
    try {
      const d = await b.apiFetch(`/api/profile/compare?a=${encodeURIComponent(myName)}&b=${encodeURIComponent(targetName)}`).then((r) => r.json());
      if (!d || !d.ok) return;
      const A = d.playerA, B2 = d.playerB;
      const rows = [["Best Score", A.bestScore, B2.bestScore], ["Max Tile", A.bestTile, B2.bestTile], ["Elo", A.elo, B2.elo], ["Avg", A.avgScore, B2.avgScore]];
      box.innerHTML = `<div style="display:flex;justify-content:space-between;font-weight:800;margin-bottom:4px;"><span>${esc(A.name)}</span><span>vs</span><span>${esc(B2.name)}</span></div>` +
        rows.map(([lbl, va, vb]) => `<div style="display:flex;justify-content:space-between;font-size:11px;"><strong>${va}</strong><span>${lbl}</span><strong>${vb}</strong></div>`).join("");
    } catch {}
  }

  // =========================================================================
  // 5. CLUB GOVERNANCE + UNIFIED COMMUNITY CONTENT HUB + WORKSHOP VALIDATOR
  // =========================================================================
  function enhanceClubsWorkshopAndHub() {
    const fModal = document.getElementById("friendsModal");
    if (fModal && !document.getElementById("friendsTabClubs")) {
      const tabsBar = fModal.querySelector(".lb-tabs");
      const blockedWrap = document.getElementById("friendsBlockedListWrap");
      if (tabsBar && blockedWrap) {
        tabsBar.style.gridTemplateColumns = "1fr 1fr 1fr";
        const clubTab = document.createElement("button");
        clubTab.className = "lb-tab"; clubTab.id = "friendsTabClubs"; clubTab.type = "button";
        clubTab.setAttribute("data-i18n", "eco_clubs_tab");
        clubTab.textContent = T("eco_clubs_tab");
        tabsBar.insertBefore(clubTab, document.getElementById("friendsTabBlocked"));

        const clubPane = document.createElement("div");
        clubPane.id = "friendsClubsPane";
        clubPane.style.cssText = "display:none;flex-direction:column;gap:8px;";
        clubPane.innerHTML = `
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <input class="lb-input" id="clubJoinCodeInput" type="text" maxlength="10" placeholder="Invite code..." style="flex:1;min-width:110px;text-transform:uppercase;" />
            <button class="btn-sec" id="clubJoinCodeBtn" type="button" style="padding:4px 9px;font-size:11.5px;">${L("加入", "Join")}</button>
            <button class="btn" id="clubToggleCreateBtn" type="button" style="padding:4px 9px;font-size:11.5px;">+ ${L("创建战队", "Create")}</button>
          </div>
          <div id="clubCreateForm" style="display:none;flex-direction:column;gap:5px;padding:7px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);">
            <div style="display:flex;gap:5px;"><input class="lb-input" id="clubNameInput" type="text" maxlength="24" placeholder="Club Name" style="flex:2;" /><input class="lb-input" id="clubTagInput" type="text" maxlength="6" placeholder="TAG" style="flex:1;" /></div>
            <input class="lb-input" id="clubDescInput" type="text" maxlength="120" placeholder="Description" />
            <button class="btn" id="clubCreateSubmitBtn" type="button" style="padding:5px 10px;font-size:11.5px;">OK</button>
            <div id="clubCreateTip" class="share-tip" style="text-align:left;min-height:14px;"></div>
          </div>
          <div id="clubsListBox" style="display:flex;flex-direction:column;gap:7px;max-height:42vh;overflow-y:auto;"></div>
        `;
        blockedWrap.insertAdjacentElement("afterend", clubPane);

        const hideClub = () => { clubPane.style.display = "none"; clubTab.classList.remove("active"); };
        document.getElementById("friendsTabList")?.addEventListener("click", hideClub);
        document.getElementById("friendsTabBlocked")?.addEventListener("click", hideClub);
        clubTab.addEventListener("click", () => {
          document.getElementById("friendsTabList")?.classList.remove("active");
          document.getElementById("friendsTabBlocked")?.classList.remove("active");
          clubTab.classList.add("active");
          const fl = document.getElementById("friendsPaneList") || document.getElementById("friendsList"); if (fl) fl.style.display = "none";
          const fw = document.getElementById("friendsListWrap"); if (fw) fw.style.display = "none";
          const addRow = document.getElementById("friendAddInput")?.closest("div"); if (addRow) addRow.style.display = "none";
          blockedWrap.style.display = "none";
          clubPane.style.display = "flex";
          loadClubsUI();
        });
        document.getElementById("clubToggleCreateBtn").onclick = () => { const f = document.getElementById("clubCreateForm"); f.style.display = f.style.display === "none" ? "flex" : "none"; };
        document.getElementById("clubCreateSubmitBtn").onclick = async () => {
          const b = B(); const tip = document.getElementById("clubCreateTip");
          if (!b || !b.getAuth()) { tip.textContent = L("请先登录。", "Sign in first."); return; }
          const r = await b.apiFetch("/api/clubs/create", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ clubName: document.getElementById("clubNameInput").value.trim(), tag: document.getElementById("clubTagInput").value.trim(), description: document.getElementById("clubDescInput").value.trim() }) });
          const d = await r.json();
          tip.textContent = (r.ok && d.ok) ? `✅ Code: ${d.club.inviteCode}` : ((d && d.error) || "Error");
          if (r.ok && d.ok) loadClubsUI();
        };
        document.getElementById("clubJoinCodeBtn").onclick = async () => {
          const b = B(); const code = (document.getElementById("clubJoinCodeInput").value || "").trim().toUpperCase();
          if (!b || !b.getAuth() || !code) return;
          const r = await b.apiFetch("/api/clubs/action", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ inviteCode: code, action: "join" }) }).then((x) => x.json());
          if (r && r.ok) loadClubsUI();
        };
      }
    }

    // Workshop Editor Validator + Drafts (IndexedDB) + Export/Import (Sec 16)
    const editorModal = document.getElementById("editorModal");
    if (editorModal && !document.getElementById("ecoRuleBuilderBox")) {
      const dialog = editorModal.querySelector(".modal-dialog");
      const box = document.createElement("div");
      box.id = "ecoRuleBuilderBox";
      box.style.cssText = "margin-top:8px;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;";
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;flex-wrap:wrap;">
          <strong style="font-size:12px;">🎛️ ${L("声明式规则校验 · 草稿与发布", "Declarative Rule Validator · Drafts & Publish")}</strong>
          <div style="display:flex;gap:4px;">
            <button class="btn-sec" id="ecoWsDraftBtn" type="button" data-i18n="eco_ws_draft_save" style="padding:3px 8px;font-size:11px;">${esc(T("eco_ws_draft_save"))}</button>
            <button class="btn-sec" id="ecoWsValidateBtn" type="button" data-i18n="eco_ws_validate" style="padding:3px 8px;font-size:11px;">${esc(T("eco_ws_validate"))}</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;font-size:11px;">
          <select class="theme-select" id="ecoRuleMergeSel" style="padding:4px;"><option value="standard">Standard 2^n</option><option value="fibonacci">Fibonacci</option><option value="threes">Threes 1+2=3</option><option value="wildcard">Wildcard ★</option></select>
          <select class="theme-select" id="ecoRuleTopoSel" style="padding:4px;"><option value="rect">Rect Grid</option><option value="toroidal">Toroidal Wrap</option><option value="portal">Portals</option></select>
          <select class="theme-select" id="ecoRuleCatSel" style="padding:4px;"><option value="puzzle">Puzzle</option><option value="ruleset">Ruleset</option><option value="speed">Speed</option><option value="creative">Creative</option></select>
          <input class="lb-input" id="ecoRuleTagsIn" type="text" maxlength="48" placeholder="tags,comma,sep" style="padding:4px;" />
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button class="btn-sec" id="ecoRuleExportBtn" type="button" style="padding:3px 8px;font-size:11px;">Export JSON</button>
          <button class="btn" id="ecoRulePublishBtn" type="button" style="padding:3px 9px;font-size:11px;margin-left:auto;">🚀 ${L("发布至社区", "Publish")}</button>
        </div>
        <div id="ecoRuleTip" class="share-tip" style="text-align:left;min-height:13px;"></div>
      `;
      dialog.appendChild(box);

      const buildSpec = () => ({
        topology: document.getElementById("ecoRuleTopoSel").value,
        mergeRule: document.getElementById("ecoRuleMergeSel").value,
        moveRule: document.getElementById("ecoRuleMergeSel").value === "threes" ? "step1" : "slide",
        boardSize: B() && B().getEditorMatrix ? B().getEditorMatrix().length : 4,
      });

      document.getElementById("ecoWsValidateBtn").onclick = () => {
        const tip = document.getElementById("ecoRuleTip");
        const spec = buildSpec();
        if (Eng()) {
          const chk = Eng().validateRuleSpec(spec);
          if (!chk.ok) { tip.textContent = `❌ ${chk.errors.map((e) => e.message).join("; ")}`; return; }
          const mat = B() && B().getEditorMatrix ? B().getEditorMatrix() : [[2, 0, 0, 0], [0, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
          const legal = Eng().getLegalDirections(mat, chk.spec);
          const aiMove = root.Game2048AI ? root.Game2048AI.findBestMoveRuleSpec(mat, chk.spec) : null;
          tip.textContent = legal.length
            ? `✅ ${L("规则兼容性通过", "Compatible")} · ${legal.length} legal dirs · AI pick dir=${aiMove ? aiMove.bestDir : "?"}`
            : `⚠ ${L("棋盘当前 0 步死局！", "Board has 0 legal moves!")}`;
        }
      };

      document.getElementById("ecoWsDraftBtn").onclick = async () => {
        if (!Store() || !B()) return;
        const d = await Store().saveWorkshopDraft({
          title: document.getElementById("workshopTitleInput")?.value || "Draft",
          matrix: B().getEditorMatrix ? B().getEditorMatrix() : [],
          rules: buildSpec(),
        });
        document.getElementById("ecoRuleTip").textContent = `💾 Draft saved (${d.id})`;
      };

      document.getElementById("ecoRuleExportBtn").onclick = () => {
        const pack = { format: "arena2048-ruleset-v2", title: document.getElementById("workshopTitleInput")?.value || "Ruleset", matrix: B()?.getEditorMatrix?.() || [], rules: buildSpec() };
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" }));
        a.download = "2048-arena-ruleset.json";
        a.click();
      };

      document.getElementById("ecoRulePublishBtn").onclick = async () => {
        const b = B(); const tip = document.getElementById("ecoRuleTip"); if (!b) return;
        const spec = buildSpec();
        if (Eng() && !Eng().validateRuleSpec(spec).ok) { tip.textContent = "Fix rule conflicts first."; return; }
        const auth = b.getAuth();
        const tags = (document.getElementById("ecoRuleTagsIn").value || "").split(/[,，]/).map((s) => s.trim()).filter(Boolean);
        const title = (document.getElementById("workshopTitleInput")?.value || "").trim() || "Custom Ruleset";
        const mat = b.getEditorMatrix ? b.getEditorMatrix() : [[2,0,0,0],[0,4,0,0],[0,0,0,0],[0,0,0,0]];
        const res = await b.apiFetch("/api/workshop", {
          method: "POST", headers: b.getAuthHeaders(),
          body: JSON.stringify({ author: (auth && auth.name) || "Creator", title, matrix: mat, spawn4Prob: 0.1, goalTile: Number(document.getElementById("workshopGoalSelect")?.value || 2048), rules: spec, category: document.getElementById("ecoRuleCatSel").value, tags }),
        });
        const d = await res.json();
        if (res.ok && d && d.ok) {
          // Also index into Unified Community Content Hub!
          b.apiFetch("/api/community/items", {
            method: "POST", headers: b.getAuthHeaders(),
            body: JSON.stringify({ kind: "ruleset", author: (auth && auth.name) || "Creator", title, summary: `${spec.topology} / ${spec.mergeRule}`, tags, payload: { workshopId: d.level.id, matrix: mat, rules: spec } }),
          }).catch(() => {});
          tip.textContent = `✅ Published (${d.level.id})`;
        } else tip.textContent = (d && d.error) || "Error";
      };
    }

    // Unified Community Content Hub inside #puzzleModal (Sec 17 — preserves Play Store channel isolation!)
    const puzzleModal = document.getElementById("puzzleModal");
    if (puzzleModal && !document.getElementById("ecoCommHubBox")) {
      const wsPane = document.getElementById("puzzlePaneWorkshop") || puzzleModal.querySelector(".modal-dialog");
      if (wsPane) {
        const hub = document.createElement("div");
        hub.id = "ecoCommHubBox";
        hub.style.cssText = "display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);margin-bottom:8px;";
        hub.innerHTML = `
          <strong style="font-size:12px;" data-i18n="eco_comm_hub_title">${esc(T("eco_comm_hub_title"))}</strong>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <select class="theme-select" id="hubKindSel" style="padding:3px 6px;font-size:11px;">
              <option value="all">All (10 Kinds)</option><option value="ruleset">Ruleset</option><option value="endgame">Endgame</option>
              <option value="seed">Seed</option><option value="replay">Replay</option><option value="ai_dna">AI DNA</option>
              <option value="ai_model">AI Model</option><option value="experiment">Experiment</option><option value="theme">Theme</option>
            </select>
            <input class="lb-input" id="hubSearchIn" type="text" placeholder="Search..." style="flex:1;min-width:90px;padding:3px 7px;font-size:11px;" />
            <button class="btn-sec" id="hubRefreshBtn" type="button" style="padding:3px 9px;font-size:11px;">${L("发现", "Browse")}</button>
          </div>
          <div id="hubItemsList" style="display:flex;flex-direction:column;gap:5px;max-height:28vh;overflow-y:auto;"></div>
        `;
        wsPane.prepend(hub);
        const loadHub = async () => {
          const b = B(); if (!b) return;
          const k = document.getElementById("hubKindSel").value;
          const q = (document.getElementById("hubSearchIn").value || "").trim();
          const out = document.getElementById("hubItemsList");
          try {
            const d = await b.apiFetch(`/api/community/items?kind=${encodeURIComponent(k)}&q=${encodeURIComponent(q)}`).then((r) => r.json());
            const items = (d && d.items) || [];
            out.innerHTML = items.length
              ? items.map((it) => `<div class="auth-identity-row"><span><span class="lb-mode-tag">${esc(it.kind)}</span> <strong>${esc(it.title)}</strong> · ${esc(it.author)}</span><button class="btn-sec" type="button" data-hub-like="${esc(it.id)}" style="padding:2px 7px;font-size:10.5px;">❤️ ${it.likes}</button></div>`).join("")
              : `<div class="share-tip">${L("暂无该分类社区作品。", "No items in this category yet.")}</div>`;
            out.querySelectorAll("[data-hub-like]").forEach((btn) => {
              btn.onclick = async () => {
                const r = await b.apiFetch("/api/community/like", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ id: btn.getAttribute("data-hub-like") }) }).then((x) => x.json());
                if (r && r.ok) btn.textContent = `❤️ ${r.likes}`;
              };
            });
          } catch {}
        };
        document.getElementById("hubRefreshBtn").onclick = loadHub;
      }
    }
  }

  async function loadClubsUI() {
    const b = B(); const box = document.getElementById("clubsListBox"); if (!b || !box) return;
    try {
      const d = await b.apiFetch("/api/clubs", { headers: b.getAuthHeaders() }).then((r) => r.json());
      const clubs = (d && d.clubs) || [];
      if (!clubs.length) { box.innerHTML = `<div class="share-tip">${L("暂无战队。", "No clubs yet.")}</div>`; return; }
      box.innerHTML = clubs.map((c) => {
        const memTop = (c.members || []).slice(0, 3).map((m, i) => `#${i + 1} ${esc(m.name)}[${m.role}](${m.weeklyScore})`).join(" · ");
        return `<div style="padding:8px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:5px;">
          <div style="display:flex;justify-content:space-between;"><strong>${c.tag ? `[${esc(c.tag)}] ` : ""}${esc(c.name)}</strong><span class="lb-mode-tag">${c.memberCount} · ${c.totalWeeklyScore}</span></div>
          <div style="font-size:11px;color:var(--text-muted);">${esc(c.description)} · Code <code>${esc(c.inviteCode)}</code></div>
          <div style="font-size:11px;">${memTop}</div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            ${c.joined
              ? `<button class="btn" type="button" data-club-play="${esc(c.id)}" style="padding:3px 9px;font-size:11px;">▶ ${L("周赛", "Weekly")}</button>
                 <button class="btn-sec" type="button" data-club-ann="${esc(c.id)}" style="padding:3px 8px;font-size:11px;" data-i18n="eco_club_announce">${esc(T("eco_club_announce"))}</button>
                 <button class="btn-sec" type="button" data-club-leave="${esc(c.id)}" style="padding:3px 8px;font-size:11px;">${L("退出", "Leave")}</button>`
              : `<button class="btn-sec" type="button" data-club-join="${esc(c.id)}" style="padding:3px 9px;font-size:11px;">${L("加入", "Join")}</button>
                 <button class="btn-sec" type="button" data-club-apply="${esc(c.id)}" style="padding:3px 8px;font-size:11px;">${esc(T("eco_club_apply"))}</button>`}
          </div>
        </div>`;
      }).join("");
      clubs.forEach((c) => {
        box.querySelector(`[data-club-play="${c.id}"]`)?.addEventListener("click", () => { activeClubChallenge = c; b.closeModal("friendsModal"); b.startModeWithSeed("normal", 4, c.weeklySeed); });
        box.querySelector(`[data-club-join="${c.id}"]`)?.addEventListener("click", async () => { if (!b.getAuth()) return; await b.apiFetch("/api/clubs/action", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ clubId: c.id, action: "join" }) }); loadClubsUI(); });
        box.querySelector(`[data-club-leave="${c.id}"]`)?.addEventListener("click", async () => { await b.apiFetch("/api/clubs/action", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ clubId: c.id, action: "leave" }) }); loadClubsUI(); });
        box.querySelector(`[data-club-apply="${c.id}"]`)?.addEventListener("click", async () => {
          if (!b.getAuth()) return;
          const msg = window.prompt(L("申请附言：", "Application note:"), "") || "";
          const r = await b.apiFetch("/api/clubs/apply", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ clubId: c.id, message: msg }) }).then((x) => x.json());
          b.showBanner(r && r.ok ? L("申请已提交！", "Application submitted!") : (r?.error || "Error"), false);
        });
        box.querySelector(`[data-club-ann="${c.id}"]`)?.addEventListener("click", async () => {
          const txt = window.prompt(L("输入战队公告：", "Club announcement:"), "");
          if (!txt) return;
          const r = await b.apiFetch("/api/clubs/announcements", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ clubId: c.id, content: txt, pinned: true }) }).then((x) => x.json());
          b.showBanner(r && r.ok ? L("📢 战队公告已发布！", "📢 Announcement posted!") : (r?.error || "Owner/Officer only"), false);
        });
      });
    } catch {}
  }

  // =========================================================================
  // 6. TRAINING ACADEMY V2 (20 VERIFIED ENDGAMES + 12 LESSONS + 12 DRILLS + ADAPTIVE WIKI)
  // =========================================================================
  function ensureEcoModals() {
    if (!document.getElementById("academyModal")) {
      const m = document.createElement("div");
      m.className = "modal-backdrop"; m.id = "academyModal"; m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true");
      m.innerHTML = `
        <div class="modal-dialog" style="width:min(580px,95vw);max-height:90vh;overflow-y:auto;">
          <div class="modal-head">
            <span data-i18n="eco_acad_title">${esc(T("eco_acad_title"))}</span>
            <button class="modal-close" data-close="academyModal" type="button">×</button>
          </div>
          <div class="lb-tabs" style="grid-template-columns:repeat(4,1fr);">
            <button class="lb-tab active" id="acadTabEndgames" type="button" data-i18n="eco_acad_endgames">${esc(T("eco_acad_endgames"))}</button>
            <button class="lb-tab" id="acadTabLessons" type="button" data-i18n="eco_acad_lessons">${esc(T("eco_acad_lessons"))}</button>
            <button class="lb-tab" id="acadTabDrills" type="button" data-i18n="eco_acad_drills">${esc(T("eco_acad_drills"))}</button>
            <button class="lb-tab" id="acadTabWiki" type="button" data-i18n="eco_acad_wiki">${esc(T("eco_acad_wiki"))}</button>
          </div>
          <div id="acadPaneEndgames" style="display:flex;flex-direction:column;gap:7px;"></div>
          <div id="acadPaneLessons" style="display:none;flex-direction:column;gap:7px;"></div>
          <div id="acadPaneDrills" style="display:none;flex-direction:column;gap:7px;"></div>
          <div id="acadPaneWiki" style="display:none;flex-direction:column;gap:8px;"></div>
        </div>
      `;
      document.body.appendChild(m);
      m.querySelector("[data-close='academyModal']").onclick = () => m.classList.remove("open");
      m.addEventListener("click", (e) => { if (e.target === m) m.classList.remove("open"); });
      const tabs = [
        ["acadTabEndgames", "acadPaneEndgames"],
        ["acadTabLessons", "acadPaneLessons"],
        ["acadTabDrills", "acadPaneDrills"],
        ["acadTabWiki", "acadPaneWiki"],
      ];
      tabs.forEach(([tid, pid]) => {
        document.getElementById(tid).onclick = () => {
          tabs.forEach(([t2, p2]) => {
            document.getElementById(t2).classList.toggle("active", t2 === tid);
            document.getElementById(p2).style.display = p2 === pid ? "flex" : "none";
          });
        };
      });
    }

    // Strategic Topologies Modal (Threes, Hex, Toroidal, Portal, Cross Mask, Finite Deck, Multi-Stage)
    if (!document.getElementById("strategicModesModal")) {
      const sm = document.createElement("div");
      sm.className = "modal-backdrop"; sm.id = "strategicModesModal"; sm.setAttribute("role", "dialog"); sm.setAttribute("aria-modal", "true");
      sm.innerHTML = `
        <div class="modal-dialog" style="width:min(540px,95vw);max-height:92vh;overflow-y:auto;">
          <div class="modal-head">
            <span data-i18n="eco_strat_title">${esc(T("eco_strat_title"))}</span>
            <button class="modal-close" data-close="strategicModesModal" type="button">×</button>
          </div>
          <div id="stratModePicker" style="display:flex;gap:5px;flex-wrap:wrap;"></div>
          <div id="stratModeDesc" class="share-tip" style="text-align:left;"></div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;">
            <span id="stratHudStats">Score: 0 · Moves: 0</span>
            <div style="display:flex;gap:5px;">
              <button class="btn-sec" id="stratAiHintBtn" type="button" data-i18n="eco_strat_ai_hint" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_strat_ai_hint"))}</button>
              <button class="btn" id="stratRestartBtn" type="button" data-i18n="eco_strat_restart" style="padding:4px 9px;font-size:11.5px;">${esc(T("eco_strat_restart"))}</button>
            </div>
          </div>
          <div id="stratBoardBox" style="width:min(330px,84vw);margin:4px auto;padding:8px;border-radius:12px;background:var(--board-bg,#bbada0);display:grid;gap:6px;"></div>
          <div id="stratControlsRow" style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;"></div>
          <div id="stratFeedbackLine" class="share-tip" style="min-height:16px;"></div>
        </div>
      `;
      document.body.appendChild(sm);
      sm.querySelector("[data-close='strategicModesModal']").onclick = () => sm.classList.remove("open");
      sm.addEventListener("click", (e) => { if (e.target === sm) sm.classList.remove("open"); });
      document.getElementById("stratRestartBtn").onclick = () => { if (strategicModeCfg) launchStrategicMode(strategicModeCfg.id); };
      document.getElementById("stratAiHintBtn").onclick = () => {
        if (!strategicState || !root.Game2048AI) return;
        const r = root.Game2048AI.findBestMoveRuleSpec(strategicState.grid, strategicState.spec);
        const dirLabels = strategicState.spec.topology === "hex" ? ["W ←", "E →", "NW ↖", "SE ↘", "NE ↗", "SW ↙"] : ["↑", "↓", "←", "→"];
        document.getElementById("stratFeedbackLine").textContent = r.bestDir >= 0
          ? `🤖 AI (${r.nodes}n): ${dirLabels[r.bestDir]}`
          : L("无合法走法", "No legal moves");
      };
      window.addEventListener("keydown", (ev) => {
        if (!sm.classList.contains("open") || !strategicState) return;
        const isHex = strategicState.spec.topology === "hex";
        let dir = -1;
        if (isHex) {
          const hm = { KeyA: 0, ArrowLeft: 0, KeyD: 1, ArrowRight: 1, KeyQ: 2, ArrowUp: 2, KeyC: 3, ArrowDown: 3, KeyE: 4, KeyZ: 5 };
          if (hm[ev.code] !== undefined) dir = hm[ev.code];
        } else {
          const m = { ArrowUp: 0, KeyW: 0, ArrowDown: 1, KeyS: 1, ArrowLeft: 2, KeyA: 2, ArrowRight: 3, KeyD: 3 };
          if (m[ev.code] !== undefined) dir = m[ev.code];
        }
        if (dir >= 0) { ev.preventDefault(); stepStrategicMode(dir); }
      });
    }

    if (!document.getElementById("creatorHubModal")) {
      const cm = document.createElement("div");
      cm.className = "modal-backdrop"; cm.id = "creatorHubModal"; cm.setAttribute("role", "dialog"); cm.setAttribute("aria-modal", "true");
      cm.innerHTML = `<div class="modal-dialog" style="width:min(480px,95vw);max-height:88vh;overflow-y:auto;"><div class="modal-head"><span>👤 Creator Profile</span><button class="modal-close" data-close="creatorHubModal" type="button">×</button></div><div id="creatorHubBody" style="display:flex;flex-direction:column;gap:8px;"></div></div>`;
      document.body.appendChild(cm);
      cm.querySelector("[data-close='creatorHubModal']").onclick = () => cm.classList.remove("open");
    }

    const boardStage = document.getElementById("boardStage");
    if (boardStage && !document.getElementById("drillCoachBar")) {
      const bar = document.createElement("div");
      bar.id = "drillCoachBar";
      bar.style.cssText = "display:none;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 10px;border-radius:10px;background:var(--bg-panel);border:1px solid var(--border);margin-bottom:8px;font-size:12px;";
      boardStage.parentNode.insertBefore(bar, boardStage);
      // Add CSS for blind memory drill
      if (!document.getElementById("ecoBlindCss")) {
        const st = document.createElement("style");
        st.id = "ecoBlindCss";
        st.textContent = ".blind-drill-mask .tile-num { opacity: 0 !important; transition: opacity 300ms ease; }";
        document.head.appendChild(st);
      }
    }
  }

  function launchStrategicMode(modeId) {
    ensureEcoModals();
    if (!Ext() || !Eng()) return;
    const cfg = Ext().STRATEGIC_MODES.find((m) => m.id === modeId) || Ext().STRATEGIC_MODES[0];
    strategicModeCfg = cfg;
    strategicState = Eng().createGameState(cfg.spec, `STRAT-${cfg.id.toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`);
    const picker = document.getElementById("stratModePicker");
    picker.innerHTML = Ext().STRATEGIC_MODES.map((m) =>
      `<button class="preset-btn ${m.id === cfg.id ? "active" : ""}" type="button" data-strat-id="${m.id}">${esc(isEn() ? m.titleEn : m.titleZh)}</button>`
    ).join("");
    picker.querySelectorAll("[data-strat-id]").forEach((btn) => { btn.onclick = () => launchStrategicMode(btn.getAttribute("data-strat-id")); });
    document.getElementById("stratModeDesc").textContent = isEn() ? cfg.descEn : cfg.descZh;
    document.getElementById("stratFeedbackLine").textContent = `Seed: ${strategicState.seed}`;
    renderStrategicBoard();
    document.getElementById("strategicModesModal").classList.add("open");
  }

  function stepStrategicMode(dir) {
    if (!strategicState || !Eng()) return;
    const res = Eng().stepGameState(strategicState, dir);
    if (!res.moved) return;
    renderStrategicBoard();
    if (strategicState.over) {
      document.getElementById("stratFeedbackLine").textContent = strategicState.won
        ? `🏆 ${L("目标达成！最终分", "Victory! Score")}: ${strategicState.score}`
        : `Game Over (${strategicState.outcome}) · Score ${strategicState.score}`;
      onRunFinished({ mode: strategicModeCfg.id, boardSize: strategicState.spec.boardSize, score: strategicState.score, maxTile: strategicState.maxTile, moves: strategicState.moves, merges: strategicState.merges, seed: strategicState.seed, outcome: strategicState.outcome });
    }
  }

  function renderStrategicBoard() {
    if (!strategicState) return;
    const g = strategicState.grid;
    const N = g.length;
    const box = document.getElementById("stratBoardBox");
    const portalSet = new Set((strategicState.spec.portalPairs || []).flat().map(([r, c]) => `${r},${c}`));
    box.style.gridTemplateColumns = `repeat(${N}, 1fr)`;
    box.innerHTML = "";
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const v = g[r][c];
        const cell = document.createElement("div");
        const isPortal = portalSet.has(`${r},${c}`);
        cell.style.cssText = `aspect-ratio:1;border-radius:8px;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:${N >= 5 ? 14 : 18}px;` +
          (v === -9 ? "opacity:0;pointer-events:none;" :
           v === -1 ? "background:#374151;color:#9ca3af;" :
           v > 0 ? "background:rgba(226,171,39,0.88);color:#181614;" :
           isPortal ? "background:rgba(139,92,246,0.35);border:2px dashed #a78bfa;color:#ddd6fe;" :
           "background:rgba(255,255,255,0.14);color:transparent;");
        cell.textContent = v === -9 ? "" : (v === -1 ? "■" : (v > 0 ? String(v) : (isPortal ? "◎" : "")));
        box.appendChild(cell);
      }
    }
    const extra = strategicState.spec.finiteSequence
      ? ` · Deck ${Math.max(0, strategicState.spec.spawnSequence.length - strategicState.spawnIndex)}`
      : (strategicState.spec.stages && strategicState.spec.stages.length ? ` · Stage ${strategicState.stageIndex}/${strategicState.spec.stages.length}` : "");
    document.getElementById("stratHudStats").textContent = `Score: ${strategicState.score} · Max: ${strategicState.maxTile} · Moves: ${strategicState.moves}${extra}`;

    const ctrls = document.getElementById("stratControlsRow");
    const btns = strategicState.spec.topology === "hex"
      ? [[2, "↖ NW (Q)"], [4, "↗ NE (E)"], [0, "← W (A)"], [1, "→ E (D)"], [5, "↙ SW (Z)"], [3, "↘ SE (C)"]]
      : [[0, "↑"], [2, "←"], [1, "↓"], [3, "→"]];
    ctrls.innerHTML = btns.map(([d, lbl]) => `<button class="btn-sec" type="button" data-sdir="${d}" style="padding:6px 12px;font-size:12px;font-weight:800;">${lbl}</button>`).join("");
    ctrls.querySelectorAll("[data-sdir]").forEach((btn) => { btn.onclick = () => stepStrategicMode(Number(btn.getAttribute("data-sdir"))); });
  }

  async function openAcademyModal(initialTab = "acadTabEndgames") {
    ensureEcoModals();
    const tr = root.Game2048Training;
    const b = B();
    if (!tr || !b) return;
    const clears = loadJsonLS(ENDGAME_CLEARS_KEY, {});
    const en = isEn();
    const dSym = ["↑", "↓", "←", "→"];

    // Tab 1: 20 Verified Endgames
    const pE = document.getElementById("acadPaneEndgames");
    pE.innerHTML = tr.TIERED_ENDGAMES.map((eg) => {
      const c = clears[eg.id];
      const vBadge = eg.kind === "deterministic"
        ? `<span class="auth-id-badge">${esc(T("eco_verified_det"))}</span>`
        : `<span class="lb-mode-tag">${esc(T("eco_verified_stoch"))}${eg.verifiedSolveRate ? ` ${eg.verifiedSolveRate}%` : ""}</span>`;
      const cBadge = c ? `<span class="auth-id-badge">${"★".repeat(c.stars)} ${c.bestMoves}m</span>` : "";
      const refHtml = Array.isArray(eg.referenceSolution)
        ? `<details style="font-size:11px;color:var(--text-muted);"><summary style="cursor:pointer;">${esc(T("eco_show_ref_sol"))} (${eg.referenceSolution.length})</summary><code>${eg.referenceSolution.map((d) => dSym[d]).join(" → ")}</code></details>`
        : "";
      return `<div style="padding:8px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:4px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:12.5px;">${esc(en ? eg.titleEn : eg.titleZh)}</strong>
          <div style="display:flex;gap:4px;">${vBadge}${cBadge}</div>
        </div>
        <div style="font-size:11px;color:var(--text-muted);">${esc(en ? eg.tipEn : eg.tipZh)} (★★★ ≤ ${eg.parMoves})</div>
        ${refHtml}
        <div><button class="btn" type="button" data-eg-id="${eg.id}" style="padding:4px 10px;font-size:11.5px;">${esc(T("eco_play_now"))}</button></div>
      </div>`;
    }).join("");
    pE.querySelectorAll("[data-eg-id]").forEach((btn) => {
      btn.onclick = () => {
        const eg = tr.TIERED_ENDGAMES.find((x) => x.id === btn.getAttribute("data-eg-id"));
        if (!eg) return;
        activeTieredEndgame = eg; activeDrill = null; clearBlindDrillMask();
        document.getElementById("academyModal").classList.remove("open");
        b.loadBoardIntoGame(eg.matrix, { goalTile: eg.goal, spawn4Prob: eg.spawn4Prob || 0.1, rules: eg.spawnMode === "none" ? { spawnMode: "none" } : {}, title: en ? eg.titleEn : eg.titleZh });
      };
    });

    // Tab 2: 12-Lesson Interactive Curriculum
    const pL = document.getElementById("acadPaneLessons");
    pL.innerHTML = (tr.STRATEGY_CURRICULUM || []).map((les) =>
      `<div style="padding:8px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:4px;">
        <div style="display:flex;justify-content:space-between;"><strong style="font-size:12px;">${esc(en ? les.titleEn : les.titleZh)}</strong><span class="lb-mode-tag">${esc(les.level)}</span></div>
        <div style="font-size:11px;color:var(--text-muted);">${esc(en ? les.summaryEn : les.summaryZh)}</div>
        <div><button class="btn-sec" type="button" data-les-id="${les.id}" style="padding:3px 9px;font-size:11px;">${esc(T("eco_play_now"))}</button></div>
      </div>`
    ).join("");
    pL.querySelectorAll("[data-les-id]").forEach((btn) => {
      btn.onclick = () => {
        const les = tr.STRATEGY_CURRICULUM.find((x) => x.id === btn.getAttribute("data-les-id"));
        if (!les) return;
        document.getElementById("academyModal").classList.remove("open");
        b.loadBoardIntoGame(les.exampleMatrix, { goalTile: les.goalTile, title: en ? les.titleEn : les.titleZh });
      };
    });

    // Tab 3: 12 Specialized Skill Drills
    const pD = document.getElementById("acadPaneDrills");
    pD.innerHTML = tr.SKILL_DRILLS.map((dr) =>
      `<div style="padding:8px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:5px;">
        <strong style="font-size:12.5px;">${esc(en ? dr.titleEn : dr.titleZh)}</strong>
        <div style="font-size:11px;color:var(--text-muted);">${esc(en ? dr.descEn : dr.descZh)}</div>
        <div><button class="btn" type="button" data-drill-id="${dr.id}" style="padding:4px 10px;font-size:11.5px;">⚡ ${esc(T("eco_play_now"))}</button></div>
      </div>`
    ).join("");
    pD.querySelectorAll("[data-drill-id]").forEach((btn) => {
      btn.onclick = () => {
        const dr = tr.SKILL_DRILLS.find((x) => x.id === btn.getAttribute("data-drill-id"));
        if (!dr) return;
        activeDrill = dr;
        activeDrillMeta = { startedAt: Date.now(), moves: 0, cornerMoves: 0, monoSum: 0, blunders: 0 };
        activeTieredEndgame = null;
        clearBlindDrillMask();
        document.getElementById("academyModal").classList.remove("open");
        b.loadBoardIntoGame(dr.matrix, { goalTile: dr.goalTile, mode: dr.mode || "custom", title: en ? dr.titleEn : dr.titleZh });
        if (dr.blindAfterMs) {
          setTimeout(() => { if (activeDrill && activeDrill.id === dr.id) document.getElementById("boardStage")?.classList.add("blind-drill-mask"); }, dr.blindAfterMs);
        }
      };
    });

    // Tab 4: Adaptive Study Plan + Fact-Checked Wiki
    const pW = document.getElementById("acadPaneWiki");
    let adaptiveHtml = "";
    if (Store()) {
      const hist = (await Store().queryRunHistory({ page: 1, pageSize: 50 })).items;
      const recs = tr.recommendAdaptiveTraining(hist, moveGradesBuffer);
      adaptiveHtml = `<div style="padding:8px;border-radius:9px;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.3);display:flex;flex-direction:column;gap:5px;">
        <strong style="font-size:12px;">🎯 ${L("个性化自适应训练推荐（基于你的真实历史数据）", "Adaptive Study Plan (From Your Real Run History)")}</strong>
        ${recs.slice(0, 3).map((r) => `<div style="font-size:11.5px;">• ${esc(en ? r.en : r.zh)}</div>`).join("")}
      </div>`;
    }
    pW.innerHTML = adaptiveHtml + tr.STRATEGY_WIKI.map((w, idx) =>
      `<details style="padding:8px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);" ${idx === 0 ? "open" : ""}>
        <summary style="cursor:pointer;font-weight:800;font-size:12px;">${esc(en ? w.titleEn : w.titleZh)}</summary>
        <div style="margin-top:5px;font-size:11.5px;color:var(--text-muted);line-height:1.55;">
          <div style="margin-bottom:4px;color:var(--text-strong);">${esc(en ? w.summaryEn : w.summaryZh)}</div>
          <div style="white-space:pre-line;">${esc(en ? w.bodyEn : w.bodyZh)}</div>
          <button class="btn-sec" type="button" data-wiki-idx="${idx}" style="margin-top:6px;padding:3px 9px;font-size:11px;">🎮 ${esc(T("eco_play_now"))}</button>
        </div>
      </details>`
    ).join("");
    pW.querySelectorAll("[data-wiki-idx]").forEach((btn) => {
      btn.onclick = () => {
        const w = tr.STRATEGY_WIKI[Number(btn.getAttribute("data-wiki-idx"))];
        if (!w) return;
        document.getElementById("academyModal").classList.remove("open");
        b.loadBoardIntoGame(w.exampleMatrix, { goalTile: 2048, title: en ? w.titleEn : w.titleZh });
      };
    });

    document.getElementById(initialTab)?.click();
    document.getElementById("academyModal").classList.add("open");
  }

  // =========================================================================
  // 7. SAVE CENTER IDB + SEED STUDIO V2 + THEME WCAG/COLORBLIND + GAMEPAD
  // =========================================================================
  function enhanceSavesSeedSkinAndShare() {
    // 7A. Save Center Pro IndexedDB Archive (#saveModal)
    const saveModal = document.getElementById("saveModal");
    if (saveModal && !document.getElementById("ecoSaveIdbSection")) {
      const dialog = saveModal.querySelector(".modal-dialog");
      const sec = document.createElement("div");
      sec.id = "ecoSaveIdbSection";
      sec.style.cssText = "margin-top:10px;padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;";
      sec.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:12px;" data-i18n="eco_save_idb_head">${esc(T("eco_save_idb_head"))}</strong>
          <button class="btn" id="ecoSaveNowIdbBtn" type="button" style="padding:4px 9px;font-size:11px;">+ ${L("存入无限库", "Archive Current")}</button>
        </div>
        <input class="lb-input" id="ecoSaveSearchIn" type="text" placeholder="Search label / mode / seed / tag..." style="padding:4px 7px;font-size:11.5px;" />
        <div id="ecoSaveIdbList" style="display:flex;flex-direction:column;gap:5px;max-height:24vh;overflow-y:auto;"></div>
      `;
      dialog.appendChild(sec);

      const renderIdbSaves = async () => {
        if (!Store()) return;
        const q = document.getElementById("ecoSaveSearchIn")?.value || "";
        const list = await Store().listLocalSaves({ query: q });
        const box = document.getElementById("ecoSaveIdbList");
        if (!box) return;
        box.innerHTML = list.length
          ? list.slice(0, 20).map((s) =>
              `<div class="auth-identity-row">
                <span style="font-size:11px;"><strong>${esc(s.label || s.gameMode)}</strong> · ${s.score} (${s.maxTile}) <span class="lb-mode-tag">${esc(s.syncStatus)}</span></span>
                <div style="display:flex;gap:3px;">
                  <button class="btn-sec" type="button" data-idb-load="${esc(s.id)}" style="padding:2px 6px;font-size:10.5px;">${L("载入", "Load")}</button>
                  <button class="btn-sec" type="button" data-idb-dup="${esc(s.id)}" style="padding:2px 6px;font-size:10.5px;">Copy</button>
                  <button class="btn-sec" type="button" data-idb-del="${esc(s.id)}" style="padding:2px 5px;font-size:10.5px;">×</button>
                </div>
              </div>`
            ).join("")
          : `<div class="share-tip">${L("点击「存入无限库」保存任意数量本地存档（不受 6 槽限制）。", "Archive unlimited local saves with tags & corruption validation.")}</div>`;
        box.querySelectorAll("[data-idb-load]").forEach((btn) => {
          btn.onclick = async () => {
            const s = await Store().idbGet("saves", btn.getAttribute("data-idb-load"));
            if (s && B()) { B().closeModal("saveModal"); B().loadBoardIntoGame(s.matrix, { goalTile: s.puzzleGoal || 2048, title: s.label }); }
          };
        });
        box.querySelectorAll("[data-idb-dup]").forEach((btn) => {
          btn.onclick = async () => { await Store().duplicateLocalSave(btn.getAttribute("data-idb-dup")); renderIdbSaves(); };
        });
        box.querySelectorAll("[data-idb-del]").forEach((btn) => {
          btn.onclick = async () => { await Store().idbDelete("saves", btn.getAttribute("data-idb-del")); renderIdbSaves(); };
        });
      };
      document.getElementById("ecoSaveSearchIn").oninput = renderIdbSaves;
      document.getElementById("ecoSaveNowIdbBtn").onclick = async () => {
        const b = B(); if (!b || !Store()) return;
        const mat = b.getGrid(); if (!mat) return;
        const label = window.prompt(L("存档标签：", "Save label:"), `Run ${new Date().toLocaleTimeString()}`) || "Save";
        await Store().saveLocalSnapshot({ matrix: mat, score: Number(document.getElementById("scoreVal")?.textContent?.replace(/,/g, "") || 0), label, gameMode: "normal" });
        renderIdbSaves();
      };
      new MutationObserver(() => { if (saveModal.classList.contains("open")) renderIdbSaves(); }).observe(saveModal, { attributes: true, attributeFilter: ["class"] });
    }

    // 7B. Seed Studio v2 (#seedStudioModal): Distinction Note + Bookmarks + Batch Hard-Seed Finder + Seed LB
    const seedModal = document.getElementById("seedStudioModal");
    if (seedModal && !document.getElementById("ecoSeedV2Box")) {
      const dialog = seedModal.querySelector(".modal-dialog");
      const box = document.createElement("div");
      box.id = "ecoSeedV2Box";
      box.style.cssText = "margin-top:8px;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;";
      box.innerHTML = `
        <div class="share-tip" data-i18n="eco_seed_type_note" style="text-align:left;font-size:11px;">${esc(T("eco_seed_type_note"))}</div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button class="btn-sec" id="ecoSeedBmBtn" type="button" data-i18n="eco_seed_bookmark_btn" style="padding:4px 9px;font-size:11px;">${esc(T("eco_seed_bookmark_btn"))}</button>
          <button class="btn-sec" id="ecoSeedBatchBtn" type="button" data-i18n="eco_seed_batch_btn" style="padding:4px 9px;font-size:11px;">${esc(T("eco_seed_batch_btn"))}</button>
          <button class="btn-sec" id="ecoSeedLbBtn" type="button" data-i18n="eco_seed_lb_btn" style="padding:4px 9px;font-size:11px;">${esc(T("eco_seed_lb_btn"))}</button>
        </div>
        <div id="ecoSeedV2Out" style="font-size:11px;display:flex;flex-direction:column;gap:4px;"></div>
      `;
      dialog.appendChild(box);

      document.getElementById("ecoSeedBmBtn").onclick = async () => {
        if (!Store()) return;
        const sd = (document.getElementById("seedStudioInput")?.value || "GOLD-2048").trim();
        await Store().saveSeedBookmark({ seed: sd, mode: document.getElementById("seedModeSelect")?.value || "normal" });
        const list = await Store().listSeedBookmarks();
        document.getElementById("ecoSeedV2Out").innerHTML = list.slice(0, 6).map((x) => `<div class="auth-identity-row"><code>${esc(x.seed)}</code><span>${esc(x.mode)}</span></div>`).join("");
      };
      document.getElementById("ecoSeedBatchBtn").onclick = () => {
        const b = B(); if (!b) return;
        const out = document.getElementById("ecoSeedV2Out");
        out.textContent = L("正在后台用 AI 评估 6 个候选种子难度（按难度排序）...", "Evaluating 6 candidate seeds in Worker (hardest first)...");
        const cands = Array.from({ length: 6 }, (_, i) => `HARD-${Math.floor(1000 + Math.random() * 8999)}-${i + 1}`);
        b.runWorkerJob(
          { type: "seed_batch", seeds: cands, spawn4Prob: Number(document.getElementById("seedProb4Select")?.value || 10) / 100 },
          (p) => { out.textContent = `${p.done}/${p.total} · ${p.latest.seed} (${p.latest.difficulty})`; },
          (done) => {
            out.innerHTML = (done.results || []).map((r) =>
              `<div class="auth-identity-row"><span><code>${esc(r.seed)}</code> <span class="lb-mode-tag">${esc(r.difficulty)}</span></span><strong>AI ${r.aiScore} (${r.maxTile})</strong></div>`
            ).join("");
          },
          (err) => { out.textContent = String(err); }
        );
      };
      document.getElementById("ecoSeedLbBtn").onclick = async () => {
        const b = B(); if (!b) return;
        const sd = (document.getElementById("seedStudioInput")?.value || "GOLD-2048").trim();
        const d = await b.apiFetch(`/api/seed/leaderboard?seed=${encodeURIComponent(sd)}&modeKey=normal`).then((r) => r.json()).catch(() => null);
        const rows = (d && d.entries) || [];
        document.getElementById("ecoSeedV2Out").innerHTML = rows.length
          ? rows.map((e) => `<div class="auth-identity-row"><span>#${e.rank} <strong>${esc(e.name)}</strong> ${e.verified ? "🛡️" : ""}</span><strong>${e.score} (${e.maxTile})</strong></div>`).join("")
          : `<div class="share-tip">${L("该种子暂无挑战记录，立即开玩成为第一人！", "No entries for this seed yet!")}</div>`;
      };
    }

    // 7C. Theme WCAG Auto-Contrast + Colorblind Verifier + Spectate Delay + Gamepad (#skinModal)
    const skinModal = document.getElementById("skinModal");
    if (skinModal && !document.getElementById("ecoPersonalizeBox")) {
      const dialog = skinModal.querySelector(".modal-dialog");
      const cur = loadJsonLS(CUSTOM_PREFS_KEY, {});
      const box = document.createElement("div");
      box.id = "ecoPersonalizeBox";
      box.style.cssText = "margin-top:10px;padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:7px;";
      box.innerHTML = `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;">
          <select class="theme-select" id="ecoFontSel" style="padding:4px;"><option value="">Default Geometric</option><option value="ui-monospace,monospace">Monospace</option><option value="Georgia,serif">Serif</option></select>
          <select class="theme-select" id="ecoAnimSpeedSel" style="padding:4px;"><option value="0">0ms Instant</option><option value="70">70ms Fast</option><option value="120" selected>120ms Standard</option><option value="180">180ms Smooth</option></select>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:11px;">
          ${[[64, "#0072b2"], [256, "#e69f00"], [1024, "#7c3aed"], [2048, "#111827"]].map(([v, defHex]) => `<label style="display:inline-flex;align-items:center;gap:3px;">${v}<input type="color" data-tile-color="${v}" value="${(cur.tileColors && cur.tileColors[v]) || defHex}" style="width:24px;height:20px;border:none;padding:0;cursor:pointer;" /></label>`).join("")}
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;font-size:11px;">
          <label style="display:inline-flex;align-items:center;gap:4px;"><input type="checkbox" id="ecoGamepadChk" ${localStorage.getItem(GAMEPAD_PREF_KEY) === "1" ? "checked" : ""} /> <span data-i18n="eco_controls_gamepad">${esc(T("eco_controls_gamepad"))}</span></label>
          <label style="display:inline-flex;align-items:center;gap:4px;margin-left:auto;"><span data-i18n="eco_spec_delay_label">${esc(T("eco_spec_delay_label"))}</span>
            <select class="theme-select" id="ecoSpecDelaySel" style="padding:2px 5px;font-size:11px;"><option value="0">0s</option><option value="10">10s</option><option value="20">20s</option><option value="30">30s</option></select>
          </label>
        </div>
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button class="btn-sec" id="ecoWcagCheckBtn" type="button" data-i18n="eco_theme_wcag_btn" style="padding:4px 8px;font-size:11px;">${esc(T("eco_theme_wcag_btn"))}</button>
          <button class="btn-sec" id="ecoThemeExpBtn" type="button" data-i18n="eco_theme_export" style="padding:4px 8px;font-size:11px;">${esc(T("eco_theme_export"))}</button>
          <button class="btn-sec" id="ecoResetStyleBtn" type="button" style="padding:4px 8px;font-size:11px;">Reset</button>
          <button class="btn" id="ecoSaveStyleBtn" type="button" style="padding:4px 9px;font-size:11px;margin-left:auto;">Apply</button>
        </div>
        <div id="ecoWcagOut" style="font-size:11px;color:var(--text-muted);"></div>
      `;
      dialog.appendChild(box);
      if (cur.fontFamily) document.getElementById("ecoFontSel").value = cur.fontFamily;
      if (cur.animMs !== undefined) document.getElementById("ecoAnimSpeedSel").value = String(cur.animMs);

      const getColors = () => {
        const tc = {};
        box.querySelectorAll("[data-tile-color]").forEach((inp) => { tc[inp.getAttribute("data-tile-color")] = inp.value; });
        return tc;
      };
      document.getElementById("ecoWcagCheckBtn").onclick = () => {
        if (!Ext()) return;
        const rep = Ext().verifyThemeAccessibility(getColors());
        document.getElementById("ecoWcagOut").innerHTML = rep.ok
          ? `<strong style="color:#10b981;">✅ WCAG AA (≥4.5:1) & Deuteranopia Colorblind Safe!</strong>`
          : `<strong style="color:#f59e0b;">⚠ ${esc(rep.warnings.join(" | "))}</strong>`;
      };
      document.getElementById("ecoSaveStyleBtn").onclick = () => {
        saveJsonLS(CUSTOM_PREFS_KEY, { fontFamily: document.getElementById("ecoFontSel").value, animMs: Number(document.getElementById("ecoAnimSpeedSel").value || 120), tileColors: getColors() });
        applySavedVisualPrefs();
        B()?.showBanner("🎨 Visual theme saved!", false);
      };
      document.getElementById("ecoThemeExpBtn").onclick = () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify({ format: "arena2048-theme-v2", fontFamily: document.getElementById("ecoFontSel").value, tileColors: getColors() }, null, 2)], { type: "application/json" }));
        a.download = "2048-arena-theme.json"; a.click();
      };
      document.getElementById("ecoResetStyleBtn").onclick = () => { localStorage.removeItem(CUSTOM_PREFS_KEY); applySavedVisualPrefs(); };
      document.getElementById("ecoSpecDelaySel").onchange = (e) => { B()?.setSpectateDelaySec?.(Number(e.target.value || 0)); };
      document.getElementById("ecoGamepadChk").onchange = (e) => {
        const on = e.target.checked;
        localStorage.setItem(GAMEPAD_PREF_KEY, on ? "1" : "0");
        syncGamepadState(on);
      };
    }

    // 7D. Embed code inside #shareModal
    const shareModal = document.getElementById("shareModal");
    if (shareModal && !document.getElementById("ecoEmbedBox")) {
      const dialog = shareModal.querySelector(".modal-dialog");
      const ebox = document.createElement("div");
      ebox.id = "ecoEmbedBox";
      ebox.style.cssText = "margin-top:8px;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:5px;";
      const origin = location.origin.startsWith("http") ? location.origin : "https://2048arena.app";
      const code = `<iframe src="${origin}/embed?mode=classic" width="420" height="540" style="border:0;border-radius:14px;" loading="lazy"></iframe>`;
      ebox.innerHTML = `<strong style="font-size:11.5px;" data-i18n="eco_embed_head">${esc(T("eco_embed_head"))}</strong><input class="lb-input" id="ecoEmbedCodeIn" type="text" readonly value="${esc(code)}" style="font-family:monospace;font-size:10.5px;" /><button class="btn-sec" id="ecoCopyEmbedBtn" type="button" data-i18n="eco_embed_copy" style="padding:3px 8px;font-size:11px;align-self:flex-end;">${esc(T("eco_embed_copy"))}</button>`;
      dialog.appendChild(ebox);
      document.getElementById("ecoCopyEmbedBtn").onclick = () => { navigator.clipboard?.writeText(document.getElementById("ecoEmbedCodeIn").value).catch(() => {}); B()?.showBanner("Copied!", false); };
    }
  }

  function applySavedVisualPrefs() {
    const p = loadJsonLS(CUSTOM_PREFS_KEY, {});
    const rootEl = document.documentElement;
    if (p.fontFamily) rootEl.style.setProperty("--tile-font", p.fontFamily);
    if (p.animMs !== undefined) rootEl.style.setProperty("--tile-anim-ms", `${Number(p.animMs)}ms`);
    let styleEl = document.getElementById("ecoCustomTileCss");
    if (!styleEl) { styleEl = document.createElement("style"); styleEl.id = "ecoCustomTileCss"; document.head.appendChild(styleEl); }
    const rules = [];
    if (p.fontFamily) rules.push(`.tile, .tile-num { font-family: ${p.fontFamily} !important; }`);
    if (p.animMs !== undefined) rules.push(`.tile { transition-duration: ${Number(p.animMs)}ms !important; }`);
    for (const [val, hex] of Object.entries(p.tileColors || {})) {
      if (/^#[0-9a-fA-F]{6}$/.test(hex)) rules.push(`.tile.v-${val} { background: ${hex} !important; }`);
    }
    styleEl.textContent = rules.join("\n");
  }

  function syncGamepadState(enabled) {
    if (stopGamepadFn) { stopGamepadFn(); stopGamepadFn = null; }
    if (enabled && Ext() && B() && typeof B().triggerMoveDir === "function") {
      stopGamepadFn = Ext().startGamepadPolling((dir) => B().triggerMoveDir(dir));
    }
  }

  function injectHomeShortcuts() {
    const homeHero = document.querySelector(".home-hero") || document.getElementById("homeHeroCard") || document.querySelector(".home-hero-actions") || document.querySelector(".home-quick-row");
    if (homeHero && !document.getElementById("ecoHomeQuickBar")) {
      const bar = document.createElement("div");
      bar.id = "ecoHomeQuickBar";
      bar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;";
      bar.innerHTML = `
        <button class="btn-sec" id="ecoPureClassicBtn" type="button" data-i18n="eco_pure_classic" style="flex:1 1 115px;padding:7px 8px;font-size:11.5px;">${esc(T("eco_pure_classic"))}</button>
        <button class="btn-sec" id="ecoOpenAcademyBtn" type="button" data-i18n="eco_academy_btn" style="flex:1 1 115px;padding:7px 8px;font-size:11.5px;">${esc(T("eco_academy_btn"))}</button>
        <button class="btn-sec" id="ecoOpenTournBtn" type="button" data-i18n="eco_tourn_btn" style="flex:1 1 115px;padding:7px 8px;font-size:11.5px;">${esc(T("eco_tourn_btn"))}</button>
        <button class="btn-sec" id="ecoOpenStratBtn" type="button" data-i18n="eco_strategic_btn" style="flex:1 1 115px;padding:7px 8px;font-size:11.5px;">${esc(T("eco_strategic_btn"))}</button>
      `;
      homeHero.appendChild(bar);
      document.getElementById("ecoPureClassicBtn").onclick = () => B()?.enterPureClassic?.();
      document.getElementById("ecoOpenAcademyBtn").onclick = () => openAcademyModal("acadTabEndgames");
      document.getElementById("ecoOpenTournBtn").onclick = () => { B()?.openModal("pvpModal"); setTimeout(() => document.getElementById("pvpSubTabTourn")?.click(), 60); };
      document.getElementById("ecoOpenStratBtn").onclick = () => launchStrategicMode("threes");
    }
  }

  function handleEcoDeepLinks() {
    const b = B(); if (!b) return;
    const qs = new URLSearchParams(location.search);
    if (qs.get("classic") === "1" || qs.get("zen") === "1") setTimeout(() => b.enterPureClassic?.(), 350);
    else if (qs.get("mode") && Ext()?.STRATEGIC_MODES?.some((m) => m.id === qs.get("mode"))) setTimeout(() => launchStrategicMode(qs.get("mode")), 350);
    else if (qs.get("tournament")) {
      setTimeout(async () => {
        b.openModal("pvpModal");
        document.getElementById("pvpSubTabTourn")?.click();
        const r = await b.apiFetch(`/api/tournaments?id=${encodeURIComponent(qs.get("tournament"))}`).then((x) => x.json()).catch(() => null);
        if (r && r.tournament) renderTournamentsList([r.tournament]);
      }, 400);
    } else if (qs.get("exp")) {
      setTimeout(() => { b.openModal("aiLabModal"); setTimeout(() => document.getElementById("labTabDuel")?.click(), 120); }, 450);
    }
  }

  function init() {
    if (Store()) Store().migrateLegacyLocalStorageHistory().catch(() => {});
    applySavedVisualPrefs();
    enhanceAiLabModal();
    enhancePvpReplayAndLeaderboard();
    enhanceStatsAndAnalytics();
    enhanceClubsWorkshopAndHub();
    ensureEcoModals();
    enhanceSavesSeedSkinAndShare();
    injectHomeShortcuts();
    handleEcoDeepLinks();
    if (localStorage.getItem(GAMEPAD_PREF_KEY) === "1") syncGamepadState(true);
  }

  root.Game2048Ecosystem = {
    init,
    onRunFinished,
    onPlayerMoved,
    openAcademyModal,
    launchStrategicMode,
    renderDeepAnalyticsPanel,
    runPlayerCompareUI,
    applySavedVisualPrefs,
  };
})(typeof window !== "undefined" ? window : globalThis);
