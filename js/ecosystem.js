/* 2048 Arena — Unified Ecosystem Extension Module
 * Integrates: Tournaments & Async Seed Arena, Ranked Seasons, Monthly/Mode Boards & World Records,
 * Deep Player Analytics & H2H Compare, Organic Milestones (zero forced check-in),
 * Clubs/Guilds & Creator Follow, Upgraded Visual Rule Editor & Workshop Ratings/Bookmarks,
 * N-Tuple TD Training, AI Decision Tree & Heatmap, AI-vs-AI Duel, Shareable Experiments,
 * Interactive Endgame Academy & 2048 Wiki, Pure Classic Zen, Customizer & Embed Code Generator.
 */
(function (root) {
  "use strict";

  const RUN_HISTORY_KEY = "game2048_run_history_v1";
  const PB_TIMELINE_KEY = "game2048_pb_timeline_v1";
  const ENDGAME_CLEARS_KEY = "game2048_tiered_endgame_clears_v1";
  const CUSTOM_PREFS_KEY = "game2048_visual_custom_v1";
  const EXP_HISTORY_KEY = "game2048_ai_exp_history_v1";

  let activeTournament = null;
  let activeClubChallenge = null;
  let activeDrill = null;
  let activeTieredEndgame = null;
  let latestAiDuelData = null;
  let aiDuelTimer = null;
  let customTileColors = {};

  function B() {
    return root.ArenaBridge || null;
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function isEn() {
    const b = B();
    return b && typeof b.isEnUi === "function" ? b.isEnUi() : false;
  }

  function loadJsonLS(key, fallback) {
    try {
      const r = localStorage.getItem(key);
      return r ? JSON.parse(r) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJsonLS(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {}
  }

  function fmtDate(ts) {
    if (!ts) return "--";
    const d = new Date(ts < 1e12 ? ts * 1000 : ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  // =========================================================
  // 1. RUN TELEMETRY, PB TIMELINE & AUTO-SUBMIT HOOKS
  // =========================================================
  function onRunFinished(run) {
    if (!run || typeof run !== "object") return;
    const hist = loadJsonLS(RUN_HISTORY_KEY, []);
    const item = {
      ts: Date.now(),
      mode: String(run.mode || "normal"),
      size: Number(run.boardSize || 4),
      score: Math.max(0, Number(run.score || 0)),
      maxTile: Math.max(2, Number(run.maxTile || 2)),
      moves: Math.max(0, Number(run.moves || 0)),
      durationSec: Math.max(1, Number(run.durationSec || 1)),
      seed: String(run.seed || ""),
      cornerPct: Number(run.cornerPct || 0),
      monoAvg: Number(run.monoAvg || 0),
    };
    hist.push(item);
    saveJsonLS(RUN_HISTORY_KEY, hist.slice(-60));

    // Track personal record timeline per mode
    const pbs = loadJsonLS(PB_TIMELINE_KEY, []);
    const prevMax = pbs.filter((p) => p.mode === item.mode).reduce((m, p) => Math.max(m, p.score), 0);
    if (item.score > prevMax && item.score >= 256) {
      pbs.push({ ts: item.ts, mode: item.mode, size: item.size, score: item.score, maxTile: item.maxTile, moves: item.moves });
      saveJsonLS(PB_TIMELINE_KEY, pbs.slice(-40));
    }

    // Auto-submit to active Async Seed Tournament if enrolled
    const b = B();
    if (activeTournament && b && item.score > 0) {
      const auth = b.getAuth();
      const playerName = (auth && auth.name) || localStorage.getItem("game2048_lb_name_v1") || "Guest";
      const tid = activeTournament.id;
      const tTitle = activeTournament.title;
      b.apiFetch("/api/tournaments/submit", {
        method: "POST",
        headers: b.getAuthHeaders(),
        body: JSON.stringify({
          tournamentId: tid,
          name: playerName,
          avatar: b.getMyAvatar(),
          score: item.score,
          maxTile: item.maxTile,
          moves: item.moves,
          durationSec: item.durationSec,
        }),
      }).then((r) => r.json()).then((d) => {
        if (d && d.ok) {
          b.showBanner(isEn() ? `🏆 Tournament score submitted (${item.score}) -> ${tTitle}` : `🏆 已自动提交锦标赛成绩（${item.score} 分）→ ${tTitle}`, false);
        }
      }).catch(() => {});
    }

    // Auto-submit to active Club weekly challenge if enrolled
    if (activeClubChallenge && b && item.score > 0 && b.getAuth()) {
      b.apiFetch("/api/clubs/action", {
        method: "POST",
        headers: b.getAuthHeaders(),
        body: JSON.stringify({ clubId: activeClubChallenge.id, action: "score", weeklyScore: item.score }),
      }).then((r) => r.json()).then((d) => {
        if (d && d.ok) {
          b.showBanner(isEn() ? `🛡️ Club weekly score updated: ${item.score}` : `🛡️ 战队周赛成绩已同步：${item.score} 分`, false);
        }
      }).catch(() => {});
    }

    // Render Failure Diagnosis + Same-Seed Human-vs-AI button inside Game Over overlay if present
    renderPostGameDiagnosticBox(item);
  }

  function onPlayerMoved(prevGrid, dir, nextGrid, stateSnap) {
    // Check tiered endgame goal completion
    if (activeTieredEndgame && stateSnap && stateSnap.maxTile >= activeTieredEndgame.goal) {
      const clears = loadJsonLS(ENDGAME_CLEARS_KEY, {});
      const prev = clears[activeTieredEndgame.id];
      const movesUsed = Number(stateSnap.moves || 0);
      const stars = movesUsed <= activeTieredEndgame.parMoves ? 3 : (movesUsed <= activeTieredEndgame.maxMoves ? 2 : 1);
      if (!prev || stars > prev.stars || movesUsed < prev.bestMoves) {
        clears[activeTieredEndgame.id] = { stars, bestMoves: movesUsed, ts: Date.now() };
        saveJsonLS(ENDGAME_CLEARS_KEY, clears);
      }
      const b = B();
      if (b) {
        b.showBanner(
          isEn()
            ? `🎯 Endgame Cleared! ${activeTieredEndgame.titleEn} (${"★".repeat(stars)} in ${movesUsed} moves)`
            : `🎯 残局通关！${activeTieredEndgame.titleZh}（${"★".repeat(stars)} · ${movesUsed} 步）`,
          true
        );
      }
      activeTieredEndgame = null;
    }

    // Live Skill Drill real-time move grading
    if (activeDrill && root.Game2048Training) {
      const bar = document.getElementById("drillCoachBar");
      const grade = root.Game2048Training.gradePlayerMove(prevGrid, dir, root.Game2048AI, isEn());
      if (bar && grade) {
        bar.style.display = "flex";
        bar.innerHTML = `<span style="font-weight:800;color:${grade.color};">${esc(grade.badge)}</span>` +
          `<span style="font-size:11.5px;color:var(--text-muted);">${esc(grade.reason || (isEn() ? `Eval delta: -${grade.loss}` : `估值差：-${grade.loss}`))}</span>` +
          `<button class="btn-sec" type="button" id="drillExitBtn" style="padding:2px 8px;font-size:11px;margin-left:auto;">${isEn() ? "Exit Drill" : "退出训练"}</button>`;
        const exitBtn = document.getElementById("drillExitBtn");
        if (exitBtn) exitBtn.onclick = () => { activeDrill = null; bar.style.display = "none"; };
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
          `<strong>${isEn() ? "Failure Diagnosis:" : "败局归因分析："}</strong> ${esc(isEn() ? topCause.en : topCause.zh)}` +
          `</div>`;
      }
    }
    const eff = item.moves > 0 ? (item.score / item.moves).toFixed(1) : "0.0";
    diagWrap.innerHTML = causeHtml +
      `<div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;">` +
      `<span class="lb-mode-tag">${isEn() ? `Efficiency: ${eff}/mv` : `效率：${eff} 分/步`}</span>` +
      (item.seed ? `<button class="btn-sec" id="overVsAiSeedBtn" type="button" style="padding:4px 9px;font-size:11.5px;">🤖 ${isEn() ? "Compare vs AI on Same Seed" : "同种子对比 AI 成绩"}</button>` : "") +
      `<button class="btn-sec" id="overDeepReportBtn" type="button" style="padding:4px 9px;font-size:11.5px;">📊 ${isEn() ? "Full Report & Card" : "完整报告与战绩卡"}</button>` +
      `</div><div id="overVsAiResult" style="font-size:11.5px;color:var(--text-muted);text-align:center;"></div>`;

    const vsBtn = document.getElementById("overVsAiSeedBtn");
    if (vsBtn && b) {
      vsBtn.onclick = () => runHumanVsAiOnSeed(item.seed, item.score, item.maxTile, document.getElementById("overVsAiResult"), vsBtn);
    }
    const repBtn = document.getElementById("overDeepReportBtn");
    if (repBtn && b) {
      repBtn.onclick = () => {
        b.openModal("statsModal");
        setTimeout(renderDeepAnalyticsPanel, 80);
      };
    }
  }

  function runHumanVsAiOnSeed(seed, humanScore, humanMaxTile, outEl, btnEl) {
    const b = B();
    if (!b || !seed) return;
    if (btnEl) btnEl.disabled = true;
    if (outEl) outEl.textContent = isEn() ? "Running Expectimax Master on your exact seed in Web Worker..." : "正在后台 Web Worker 用大师 AI 重跑你的完全相同种子...";
    b.runWorkerJob(
      { type: "seed_ai", seed, algo: "expectimax_master", spawn4Prob: 0.1, maxMoves: 1200, timeoutMs: 14000 },
      (prog) => {
        if (outEl && prog.moves) outEl.textContent = isEn() ? `AI simulating... move ${prog.moves} · score ${prog.score}` : `AI 正在同种模拟：第 ${prog.moves} 步 · ${prog.score} 分`;
      },
      (done) => {
        if (btnEl) btnEl.disabled = false;
        const aiSc = Number(done.score || 0);
        const pct = aiSc > 0 ? Math.round((humanScore / aiSc) * 100) : 100;
        if (outEl) {
          outEl.innerHTML = isEn()
            ? `<strong>Human ${humanScore}</strong> (${humanMaxTile}) vs <strong>AI Master ${aiSc}</strong> (${done.maxTile}) · Skill Ratio: <strong>${pct}%</strong>`
            : `<strong>你的成绩 ${humanScore}</strong>（${humanMaxTile}） vs <strong>大师 AI ${aiSc}</strong>（${done.maxTile}）· 人类/AI 水平比：<strong>${pct}%</strong>`;
        }
      },
      (err) => {
        if (btnEl) btnEl.disabled = false;
        if (outEl) outEl.textContent = String(err || "Worker error");
      }
    );
  }

  // =========================================================
  // 2. UPGRADED AI LAB (N-TUPLE TD + DECISION TREE + HEATMAP + AI DUEL + EXPERIMENTS)
  // =========================================================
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
      { id: "labTabNTuple", paneId: "labPaneNTuple", zh: "🧠 N-Tuple学习", en: "🧠 N-Tuple TD" },
      { id: "labTabExplain", paneId: "labPaneExplain", zh: "🔍 决策热力图", en: "🔍 Tree & Map" },
      { id: "labTabDuel", paneId: "labPaneDuel", zh: "⚔️ AI对战/实验", en: "⚔️ AI Duel/Exp" },
    ];
    for (const t of extraTabs) {
      const btn = document.createElement("button");
      btn.className = "lb-tab";
      btn.id = t.id;
      btn.type = "button";
      btn.style.flex = "1 1 82px";
      btn.textContent = isEn() ? t.en : t.zh;
      tabsBar.appendChild(btn);
    }

    // Add N-Tuple TD option into live AI algorithm selector if present
    const algoSel = document.getElementById("aiAlgoSelect");
    if (algoSel && !algoSel.querySelector('option[value="ntuple_td"]')) {
      const opt = document.createElement("option");
      opt.value = "ntuple_td";
      opt.textContent = isEn() ? "N-Tuple TD Network (Learning AI)" : "N-Tuple TD 神经网络（学习型 AI）";
      algoSel.appendChild(opt);
    }

    // Pane A: N-Tuple TD Learning Lab
    const pNT = document.createElement("div");
    pNT.id = "labPaneNTuple";
    pNT.style.cssText = "display:none;flex-direction:column;gap:9px;";
    pNT.innerHTML = `
      <div class="share-tip" style="text-align:left;">
        <strong>TD(0) Afterstate N-Tuple Network</strong>：4 组对称 4-tuple（8 重二面体对称 = 32 特征 · 仅 1MB 内存），在 Web Worker 后台通过自对弈实时学习 2048 价值函数，无需手写蛇形权重。
      </div>
      <div class="spec-stats-row">
        <div class="spec-stat-box"><span>累计训练局数</span><strong id="ntEpCount">0</strong></div>
        <div class="spec-stat-box"><span>训练最高分</span><strong id="ntBestScore">0</strong></div>
        <div class="spec-stat-box"><span>训练最大块</span><strong id="ntBestTile">2</strong></div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
        <select class="theme-select" id="ntEpSelect" style="padding:5px 8px;font-size:12px;">
          <option value="150">+150 局（快速）</option>
          <option value="400" selected>+400 局（标准）</option>
          <option value="900">+900 局（深度）</option>
        </select>
        <select class="theme-select" id="ntAlphaSelect" style="padding:5px 8px;font-size:12px;">
          <option value="0.05">α = 0.05 (稳健)</option>
          <option value="0.08" selected>α = 0.08 (均衡)</option>
          <option value="0.12">α = 0.12 (激进)</option>
        </select>
        <button class="btn" id="ntTrainBtn" type="button" style="padding:6px 12px;font-size:12px;">▶ 开始后台训练</button>
        <button class="btn-sec" id="ntUseLiveBtn" type="button" style="padding:6px 10px;font-size:12px;">设为实盘 AI</button>
      </div>
      <div class="share-tip" id="ntStatusLine" style="text-align:left;min-height:16px;">点击「开始后台训练」实时观察平均分与 TD 误差学习曲线。</div>
      <div id="ntCurveSvgWrap" style="width:100%;min-height:110px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);padding:8px;"></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">
        <button class="btn-sec" id="ntExportBtn" type="button" style="padding:5px 10px;font-size:11.5px;">导出网络权重 JSON</button>
        <label class="btn-sec" style="padding:5px 10px;font-size:11.5px;cursor:pointer;">导入权重<input type="file" id="ntImportInput" accept=".json,application/json" style="display:none;" /></label>
      </div>
    `;

    // Pane B: AI Decision Explanation, Search Tree & Structural Heatmap
    const pEx = document.createElement("div");
    pEx.id = "labPaneExplain";
    pEx.style.cssText = "display:none;flex-direction:column;gap:9px;";
    pEx.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
        <strong style="font-size:12.5px;">当前棋盘 AI 决策树、热力图与风险归因</strong>
        <button class="btn" id="expRefreshBoardBtn" type="button" style="padding:5px 11px;font-size:12px;">🔄 分析当前实盘</button>
      </div>
      <div id="expTreeBranches" style="display:flex;flex-direction:column;gap:6px;"></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;" id="expHeatmapSplit">
        <div>
          <div class="stats-section-title">棋盘结构热力图</div>
          <div id="expHeatmapGrid" style="display:grid;grid-template-columns:repeat(4,1fr);gap:4px;padding:6px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);"></div>
        </div>
        <div>
          <div class="stats-section-title">棋块分布 & 风险诊断</div>
          <div id="expDistDiagBox" style="font-size:11.5px;line-height:1.55;padding:7px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);"></div>
        </div>
      </div>
    `;

    // Pane C: AI-vs-AI Live Duel & Public Experiment Library
    const pDl = document.createElement("div");
    pDl.id = "labPaneDuel";
    pDl.style.cssText = "display:none;flex-direction:column;gap:9px;";
    pDl.innerHTML = `
      <div style="padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:8px;">
        <strong style="font-size:12.5px;">⚔️ AI 算法同种子自动对抗观赏台</strong>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <select class="theme-select" id="aiDuelAlgoA" style="flex:1;min-width:110px;padding:5px;font-size:12px;">
            <option value="expectimax_master">Expectimax 大师</option>
            <option value="ntuple_td">N-Tuple TD 神经网络</option>
            <option value="beam_search">Beam-Expectimax</option>
            <option value="mcts">UCB1-MCTS</option>
            <option value="custom_dna">自定义 AI DNA</option>
            <option value="greedy">贪心算法</option>
          </select>
          <span style="font-weight:800;font-size:12px;">VS</span>
          <select class="theme-select" id="aiDuelAlgoB" style="flex:1;min-width:110px;padding:5px;font-size:12px;">
            <option value="ntuple_td" selected>N-Tuple TD 神经网络</option>
            <option value="expectimax_master">Expectimax 大师</option>
            <option value="beam_search">Beam-Expectimax</option>
            <option value="mcts">UCB1-MCTS</option>
            <option value="custom_dna">自定义 AI DNA</option>
            <option value="greedy">贪心算法</option>
          </select>
          <input class="lb-input" id="aiDuelSeedInput" type="text" value="LEAGUE-2048" style="width:105px;padding:4px 7px;font-size:11.5px;" />
          <button class="btn" id="aiDuelStartBtn" type="button" style="padding:5px 11px;font-size:12px;">▶ 开赛</button>
        </div>
        <div id="aiDuelStatus" class="share-tip" style="text-align:left;min-height:15px;">选择任意两种算法，在完全相同的随机出块序列下自动展开 1v1 观赏赛。</div>
        <div id="aiDuelBoardsWrap" style="display:none;grid-template-columns:1fr 1fr;gap:8px;"></div>
      </div>
      <div style="padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:7px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:12.5px;">🧪 算法联赛实验存档与公开分享</strong>
          <button class="btn-sec" id="expSaveLatestBtn" type="button" style="padding:4px 9px;font-size:11.5px;">保存并生成公开实验链接</button>
        </div>
        <div id="expShareTip" class="share-tip" style="text-align:left;min-height:14px;">先在「算法竞技场」或上方对抗赛运行结果，即可保存并分享可复现实验链接。</div>
        <div id="expPublicList" style="display:flex;flex-direction:column;gap:5px;max-height:160px;overflow-y:auto;"></div>
      </div>
    `;

    paneDna.parentNode.appendChild(pNT);
    paneDna.parentNode.appendChild(pEx);
    paneDna.parentNode.appendChild(pDl);

    // Unified tab switcher across original + new panes
    const allPanes = ["labPaneLive", "labPaneArena", "labPaneSolver", "labPaneDna", "labPaneNTuple", "labPaneExplain", "labPaneDuel"];
    const activateEcoTab = (tabId, paneId) => {
      tabsBar.querySelectorAll(".lb-tab").forEach((el) => el.classList.toggle("active", el.id === tabId));
      allPanes.forEach((pid) => {
        const el = document.getElementById(pid);
        if (el) el.style.display = pid === paneId ? "flex" : "none";
      });
      if (paneId === "labPaneExplain") renderDecisionAndHeatmap();
      if (paneId === "labPaneDuel") loadPublicExperiments();
      if (paneId === "labPaneNTuple") syncNTupleStatsUI();
    };
    // Ensure clicking original tabs hides our new panes
    tabsBar.querySelectorAll(".lb-tab").forEach((el) => {
      if (!extraTabs.some((t) => t.id === el.id)) {
        el.addEventListener("click", () => {
          ["labPaneNTuple", "labPaneExplain", "labPaneDuel"].forEach((pid) => {
            const p = document.getElementById(pid);
            if (p) p.style.display = "none";
          });
          extraTabs.forEach((t) => {
            const bEl = document.getElementById(t.id);
            if (bEl) bEl.classList.remove("active");
          });
        });
      }
    });
    for (const t of extraTabs) {
      document.getElementById(t.id).addEventListener("click", () => activateEcoTab(t.id, t.paneId));
    }

    // Wire N-Tuple training
    let latestExportedWeights = null;
    function syncNTupleStatsUI() {
      if (!root.Game2048NTuple) return;
      const net = root.Game2048NTuple.getSharedNTupleNet(false);
      document.getElementById("ntEpCount").textContent = String(net.episodes);
      document.getElementById("ntBestScore").textContent = String(net.bestTrainScore);
      document.getElementById("ntBestTile").textContent = String(net.bestTrainTile);
      renderNTupleCurveSvg(net.history);
    }
    function renderNTupleCurveSvg(history) {
      const wrap = document.getElementById("ntCurveSvgWrap");
      if (!wrap) return;
      if (!history || history.length < 2) {
        wrap.innerHTML = `<div style="font-size:11.5px;color:var(--text-muted);text-align:center;padding:24px 0;">尚无学习曲线数据，点击「开始后台训练」启动 TD(0) 自对弈学习。</div>`;
        return;
      }
      const w = 420, h = 110, pad = 22;
      const maxS = Math.max(500, ...history.map((p) => p.avgScore));
      const pts = history.map((p, i) => {
        const x = pad + (i / (history.length - 1)) * (w - pad * 2);
        const y = h - pad - (p.avgScore / maxS) * (h - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(" ");
      const last = history[history.length - 1];
      wrap.innerHTML = `<svg viewBox="0 0 ${w} ${h}" style="width:100%;height:110px;display:block;">
        <polyline fill="none" stroke="#10b981" stroke-width="2.5" points="${pts}" />
        <text x="${pad}" y="14" font-size="10" fill="currentColor" opacity="0.75">Avg Score Peak: ${maxS}</text>
        <text x="${w - pad}" y="${h - 5}" text-anchor="end" font-size="10" fill="currentColor" opacity="0.75">Ep ${last.episode} · Avg ${last.avgScore} · Max ${last.maxTile}</text>
      </svg>`;
    }

    document.getElementById("ntTrainBtn").addEventListener("click", () => {
      const b = B();
      if (!b) return;
      const btn = document.getElementById("ntTrainBtn");
      const status = document.getElementById("ntStatusLine");
      const eps = Number(document.getElementById("ntEpSelect").value || 400);
      const alpha = Number(document.getElementById("ntAlphaSelect").value || 0.08);
      btn.disabled = true;
      status.textContent = `正在后台训练 ${eps} 局 TD(0) N-Tuple 自对弈...`;
      b.runWorkerJob(
        { type: "train_ntuple", episodes: eps, alpha, seed: "ntuple-arena", importWeights: latestExportedWeights },
        (prog) => {
          if (prog.point) {
            document.getElementById("ntEpCount").textContent = String(prog.point.episode);
            status.textContent = `训练进度 ${prog.ep}/${prog.total} · 批均分 ${prog.point.avgScore} · 批最大块 ${prog.point.maxTile} · TD误差 ${prog.point.meanTdErr}`;
          }
        },
        (done) => {
          btn.disabled = false;
          latestExportedWeights = done.weights || null;
          if (root.Game2048NTuple && latestExportedWeights) {
            const net = root.Game2048NTuple.getSharedNTupleNet(false);
            net.importSparseWeights(latestExportedWeights);
            net.history = done.history || done.curve || [];
          }
          document.getElementById("ntEpCount").textContent = String(done.episodes);
          document.getElementById("ntBestScore").textContent = String(done.bestTrainScore);
          document.getElementById("ntBestTile").textContent = String(done.bestTrainTile);
          renderNTupleCurveSvg(done.history || done.curve || []);
          status.textContent = `✅ 训练完成！累计 ${done.episodes} 局（耗时 ${(done.elapsedMs / 1000).toFixed(1)}s），最高分 ${done.bestTrainScore}（${done.bestTrainTile} 块）。`;
        },
        (err) => {
          btn.disabled = false;
          status.textContent = `训练失败：${err}`;
        }
      );
    });

    document.getElementById("ntUseLiveBtn").addEventListener("click", () => {
      const sel = document.getElementById("aiAlgoSelect");
      if (sel) {
        sel.value = "ntuple_td";
        sel.dispatchEvent(new Event("change"));
      }
      const b = B();
      if (b) b.showBanner(isEn() ? "Live AI switched to N-Tuple TD Network!" : "实盘 AI 已切换为 N-Tuple TD 神经网络！", false);
    });

    document.getElementById("ntExportBtn").addEventListener("click", () => {
      const data = latestExportedWeights || (root.Game2048NTuple ? root.Game2048NTuple.getSharedNTupleNet(true).exportSparseWeights(1800) : null);
      if (!data) return;
      const blob = new Blob([JSON.stringify(data)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `2048-arena-ntuple-ep${data.episodes}.json`;
      a.click();
    });

    document.getElementById("ntImportInput").addEventListener("change", (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (!f || !root.Game2048NTuple) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const parsed = JSON.parse(String(rd.result || "{}"));
          const ok = root.Game2048NTuple.getSharedNTupleNet(false).importSparseWeights(parsed);
          if (ok) {
            latestExportedWeights = parsed;
            syncNTupleStatsUI();
            document.getElementById("ntStatusLine").textContent = `✅ 成功导入权重（已训练 ${parsed.episodes} 局）！`;
          }
        } catch {
          document.getElementById("ntStatusLine").textContent = "权重 JSON 格式无效。";
        }
      };
      rd.readAsText(f);
    });

    // Wire Decision Tree & Structural Heatmap
    function renderDecisionAndHeatmap() {
      const b = B();
      if (!b || !root.Game2048NTuple) return;
      const grid = b.getGrid();
      const branchesEl = document.getElementById("expTreeBranches");
      const hmGrid = document.getElementById("expHeatmapGrid");
      const distBox = document.getElementById("expDistDiagBox");
      if (!grid || grid.length !== 4) {
        if (branchesEl) branchesEl.innerHTML = `<div class="share-tip">当前不是 4×4 标准棋盘，请先切换到经典 4×4 模式后再查看决策树。</div>`;
        return;
      }
      const exp = root.Game2048NTuple.buildSearchTreeExplanation(grid, root.Game2048AI);
      if (!exp) return;
      branchesEl.innerHTML = exp.branches.map((br, idx) => {
        if (!br.legal) {
          return `<div class="auth-identity-row" style="opacity:0.55;"><span><strong>${br.label} ${br.zh}</strong> · 不可移动</span><span>—</span></div>`;
        }
        const badge = idx === 0 ? `<span class="auth-id-badge">最优推荐</span>` : "";
        const childrenHtml = br.children.map((ch) => `<span style="padding:2px 6px;border-radius:6px;background:var(--bg-panel);border:1px solid var(--border);font-size:10.5px;">落块${ch.spawn} → 最优${ch.bestReply} (${ch.score})</span>`).join(" ");
        return `<details class="auth-identity-row" ${idx === 0 ? "open" : ""} style="flex-direction:column;align-items:stretch;gap:5px;">
          <summary style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <span><strong>${br.label} ${br.zh}</strong>${badge} · 合并+${br.gain} · 空格${br.deltaEmpty >= 0 ? "+" : ""}${br.deltaEmpty} · ${br.cornerSafe ? "稳角" : "⚠️脱角"}</span>
            <strong>估值 ${br.expectedVal}</strong>
          </summary>
          <div style="display:flex;gap:4px;flex-wrap:wrap;padding-top:4px;">${childrenHtml || "无空位分支"}</div>
        </details>`;
      }).join("");

      const tagColor = {
        anchor_good: "rgba(16,185,129,0.28)",
        anchor_risk: "rgba(239,68,68,0.34)",
        trapped: "rgba(239,68,68,0.3)",
        merge_ready: "rgba(245,158,11,0.28)",
        chain_ok: "rgba(59,130,246,0.2)",
        neutral: "rgba(148,163,184,0.12)",
        empty: "rgba(148,163,184,0.06)",
        obstacle: "rgba(30,30,30,0.4)",
      };
      hmGrid.innerHTML = exp.heatmap.cells.flat().map((cell) =>
        `<div title="${cell.tag}" style="aspect-ratio:1;display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:7px;background:${tagColor[cell.tag] || tagColor.neutral};border:1px solid var(--border);font-weight:800;font-size:12px;">
          <span>${cell.value > 0 ? cell.value : (cell.value === 0 ? "·" : "■")}</span>
          <span style="font-size:9px;opacity:0.75;">${cell.tag === "anchor_good" ? "稳角" : cell.tag === "trapped" ? "夹死" : cell.tag === "merge_ready" ? "可合" : cell.tag === "anchor_risk" ? "脱角" : ""}</span>
        </div>`
      ).join("");

      const diag = root.Game2048NTuple.diagnoseFailureCauses(grid);
      const distRows = Object.entries(exp.heatmap.distribution)
        .sort((a, b) => Number(b[0]) - Number(a[0]))
        .map(([k, v]) => `<span class="lb-mode-tag">${k} × ${v}</span>`).join(" ");
      distBox.innerHTML = `<div style="margin-bottom:6px;">空格：<strong>${exp.heatmap.emptyCount}</strong> · 可合并对：<strong>${exp.heatmap.mergePairs}</strong> · 孤立夹死：<strong>${exp.heatmap.trappedCount}</strong></div>` +
        `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;">${distRows || "—"}</div>` +
        `<div><strong>诊断：</strong>${diag.causes.map((c) => esc(c.zh)).join("；")}</div>`;
    }
    document.getElementById("expRefreshBoardBtn").addEventListener("click", renderDecisionAndHeatmap);

    // Wire AI vs AI Duel
    function renderMiniGridHtml(mat, title, score) {
      return `<div style="padding:7px;border-radius:9px;background:var(--bg-panel);border:1px solid var(--border);">
        <div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:5px;"><strong>${esc(title)}</strong><span>${score}</span></div>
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
      status.textContent = `正在同种子 [${seed}] 运行 ${algoA} vs ${algoB} ...`;
      b.runWorkerJob(
        { type: "ai_duel", algoA, algoB, seed, maxMoves: 800 },
        (prog) => { status.textContent = `模拟中 · 第 ${prog.step} 步 | A: ${prog.sA} (${prog.maxA}) vs B: ${prog.sB} (${prog.maxB})`; },
        (done) => {
          btn.disabled = false;
          latestAiDuelData = done;
          status.textContent = `🏆 决胜完成！${done.algoA}: ${done.sA} (${done.maxA}) vs ${done.algoB}: ${done.sB} (${done.maxB}) · 胜者：${done.winner === "A" ? done.algoA : (done.winner === "B" ? done.algoB : "平局")}`;
          wrap.style.display = "grid";
          let fi = 0;
          const drawFrame = () => {
            const f = done.frames[fi];
            if (!f) { clearInterval(aiDuelTimer); aiDuelTimer = null; return; }
            wrap.innerHTML = renderMiniGridHtml(f.gA, done.algoA, f.sA) + renderMiniGridHtml(f.gB, done.algoB, f.sB);
            fi++;
            if (fi >= done.frames.length) { clearInterval(aiDuelTimer); aiDuelTimer = null; }
          };
          drawFrame();
          aiDuelTimer = setInterval(drawFrame, 120);
        },
        (err) => { btn.disabled = false; status.textContent = `对抗出错：${err}`; }
      );
    });

    // Save & Share Public AI Experiments
    async function loadPublicExperiments() {
      const b = B();
      const list = document.getElementById("expPublicList");
      if (!b || !list) return;
      try {
        const d = await b.apiFetch("/api/ai/experiments").then((r) => r.json());
        if (d && d.ok && Array.isArray(d.experiments) && d.experiments.length) {
          list.innerHTML = d.experiments.slice(0, 12).map((e) =>
            `<div class="auth-identity-row">
              <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
                <strong>${esc(e.title)}</strong> <span style="color:var(--text-muted);">by ${esc(e.author)} · seed ${esc(e.seed)}</span>
              </div>
              <button class="btn-sec" type="button" data-copy-exp="${esc(e.id)}" style="padding:3px 8px;font-size:11px;">复制链接</button>
            </div>`
          ).join("");
          list.querySelectorAll("[data-copy-exp]").forEach((btn) => {
            btn.onclick = () => {
              const url = `${location.origin}/?exp=${btn.getAttribute("data-copy-exp")}`;
              navigator.clipboard?.writeText(url).catch(() => {});
              document.getElementById("expShareTip").textContent = `已复制公开实验分享链接：${url}`;
            };
          });
        } else {
          list.innerHTML = `<div class="share-tip">暂无已保存实验，运行对抗赛或竞技场后点击上方「保存」即可公开分享！</div>`;
        }
      } catch {}
    }

    document.getElementById("expSaveLatestBtn").addEventListener("click", async () => {
      const b = B();
      const tip = document.getElementById("expShareTip");
      if (!b) return;
      const auth = b.getAuth();
      const payload = latestAiDuelData
        ? {
            title: `${latestAiDuelData.algoA} vs ${latestAiDuelData.algoB}`,
            author: (auth && auth.name) || "Researcher",
            seed: latestAiDuelData.seed,
            config: { type: "ai_duel", algoA: latestAiDuelData.algoA, algoB: latestAiDuelData.algoB },
            results: { sA: latestAiDuelData.sA, sB: latestAiDuelData.sB, maxA: latestAiDuelData.maxA, maxB: latestAiDuelData.maxB, winner: latestAiDuelData.winner },
          }
        : {
            title: `Algorithm Benchmark (${document.getElementById("arenaSeedInput")?.value || "arena-v14"})`,
            author: (auth && auth.name) || "Researcher",
            seed: document.getElementById("arenaSeedInput")?.value || "arena-v14",
            config: { depth: Number(document.getElementById("arenaDepthSelect")?.value || 2), runs: Number(document.getElementById("arenaRunsSelect")?.value || 5) },
            results: { note: "Arena League snapshot" },
          };
      try {
        const res = await b.apiFetch("/api/ai/experiments/save", {
          method: "POST",
          headers: b.getAuthHeaders(),
          body: JSON.stringify(payload),
        });
        const d = await res.json();
        if (res.ok && d && d.ok) {
          const hist = loadJsonLS(EXP_HISTORY_KEY, []);
          hist.unshift(d.experiment);
          saveJsonLS(EXP_HISTORY_KEY, hist.slice(0, 20));
          const url = `${location.origin}/?exp=${d.experiment.id}`;
          navigator.clipboard?.writeText(url).catch(() => {});
          tip.textContent = `✅ 已保存实验并复制分享链接：${url}`;
          loadPublicExperiments();
        } else {
          tip.textContent = (d && d.error) || "保存失败。";
        }
      } catch {
        tip.textContent = "网络异常，保存实验失败。";
      }
    });
  }

  // =========================================================
  // 3. TOURNAMENTS, ASYNC SEED ARENA, SEASONS & WORLD RECORDS
  // =========================================================
  function enhancePvpAndLeaderboardModals() {
    // 3A. Upgrade #pvpModal with [⚡ 实时1v1] | [🏆 锦标赛/异步赛] | [🛡️ 排位赛季]
    const pvpModal = document.getElementById("pvpModal");
    if (pvpModal && !document.getElementById("pvpEcoTabs")) {
      const dialog = pvpModal.querySelector(".modal-dialog");
      dialog.style.width = "min(520px, 95vw)";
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
        <button class="lb-tab active" id="pvpSubTabReal" type="button">⚡ 实时 1v1</button>
        <button class="lb-tab" id="pvpSubTabTourn" type="button">🏆 锦标赛/异步赛</button>
        <button class="lb-tab" id="pvpSubTabSeason" type="button">🛡️ 排位赛季</button>
      `;

      const tournPane = document.createElement("div");
      tournPane.id = "pvpEcoTournPane";
      tournPane.style.cssText = "display:none;flex-direction:column;gap:9px;";
      tournPane.innerHTML = `
        <div class="share-tip" style="text-align:left;">
          <strong>异步同种竞技 & 公开锦标赛</strong>：所有选手在不同时间玩完全相同的随机种子，系统自动校验并同步排名！
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <input class="lb-input" id="trnJoinCodeInput" type="text" maxlength="10" placeholder="输入私人赛事邀请码..." style="flex:1;min-width:130px;text-transform:uppercase;" />
          <button class="btn-sec" id="trnJoinCodeBtn" type="button" style="padding:6px 11px;font-size:12px;">查找私人赛</button>
          <button class="btn" id="trnToggleCreateBtn" type="button" style="padding:6px 11px;font-size:12px;">+ 发起自定义赛事</button>
        </div>
        <div id="trnCreateForm" style="display:none;flex-direction:column;gap:7px;padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);">
          <input class="lb-input" id="trnTitleInput" type="text" maxlength="32" placeholder="赛事名称（如：周末 4×4 同种冲刺杯）" />
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">
            <select class="theme-select" id="trnFormatSelect" style="padding:5px;font-size:12px;">
              <option value="async_seed">异步同种赛</option>
              <option value="points_cup">积分锦标赛</option>
              <option value="knockout">极速淘汰赛</option>
            </select>
            <select class="theme-select" id="trnModeSelect" style="padding:5px;font-size:12px;">
              <option value="normal">经典 4×4</option>
              <option value="blitz">60s 闪电</option>
              <option value="master5">大师 5×5</option>
              <option value="fibonacci">斐波那契</option>
            </select>
            <input class="lb-input" id="trnSeedInput" type="text" maxlength="24" placeholder="种子(留空随机)" style="padding:5px;font-size:12px;" />
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <label style="font-size:12px;display:inline-flex;align-items:center;gap:5px;"><input type="checkbox" id="trnPublicChk" checked /> 公开可见（取消勾选生成私人邀请码）</label>
            <button class="btn" id="trnCreateSubmitBtn" type="button" style="padding:5px 12px;font-size:12px;">立即创建</button>
          </div>
          <div id="trnCreateTip" class="share-tip" style="text-align:left;min-height:14px;"></div>
        </div>
        <div id="trnListBox" style="display:flex;flex-direction:column;gap:8px;max-height:48vh;overflow-y:auto;"></div>
      `;

      const seasonPane = document.createElement("div");
      seasonPane.id = "pvpEcoSeasonPane";
      seasonPane.style.cssText = "display:none;flex-direction:column;gap:9px;";
      seasonPane.innerHTML = `<div id="seasonContentBox" class="share-tip">正在加载排位赛季档案...</div>`;

      head.insertAdjacentElement("afterend", tabs);
      tabs.insertAdjacentElement("afterend", realtimeWrap);
      realtimeWrap.insertAdjacentElement("afterend", tournPane);
      tournPane.insertAdjacentElement("afterend", seasonPane);

      const switchPvpTab = (which) => {
        ["pvpSubTabReal", "pvpSubTabTourn", "pvpSubTabSeason"].forEach((id) => {
          document.getElementById(id).classList.toggle("active", id === which);
        });
        realtimeWrap.style.display = which === "pvpSubTabReal" ? "flex" : "none";
        tournPane.style.display = which === "pvpSubTabTourn" ? "flex" : "none";
        seasonPane.style.display = which === "pvpSubTabSeason" ? "flex" : "none";
        if (which === "pvpSubTabTourn") loadTournamentsUI();
        if (which === "pvpSubTabSeason") loadSeasonsUI();
      };
      document.getElementById("pvpSubTabReal").onclick = () => switchPvpTab("pvpSubTabReal");
      document.getElementById("pvpSubTabTourn").onclick = () => switchPvpTab("pvpSubTabTourn");
      document.getElementById("pvpSubTabSeason").onclick = () => switchPvpTab("pvpSubTabSeason");
      document.getElementById("trnToggleCreateBtn").onclick = () => {
        const f = document.getElementById("trnCreateForm");
        f.style.display = f.style.display === "none" ? "flex" : "none";
      };
      document.getElementById("trnCreateSubmitBtn").onclick = createTournamentFromUI;
      document.getElementById("trnJoinCodeBtn").onclick = async () => {
        const code = (document.getElementById("trnJoinCodeInput").value || "").trim().toUpperCase();
        if (!code || !B()) return;
        const r = await B().apiFetch(`/api/tournaments?code=${encodeURIComponent(code)}`);
        const d = await r.json();
        if (r.ok && d && d.tournament) renderTournamentsList([d.tournament]);
        else B().showBanner((d && d.error) || "未找到该邀请码赛事", false);
      };
    }

    // 3B. Upgrade #lbModal with Monthly, Per-Mode/Size, and World Records & History
    const lbModal = document.getElementById("lbModal");
    if (lbModal && !document.getElementById("lbEcoBar")) {
      const lbTabs = lbModal.querySelector(".lb-tabs");
      if (lbTabs) {
        const ecoBar = document.createElement("div");
        ecoBar.id = "lbEcoBar";
        ecoBar.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin-top:4px;";
        ecoBar.innerHTML = `
          <button class="btn-sec" id="lbEcoMonthlyBtn" type="button" style="padding:4px 9px;font-size:11.5px;">📅 月度榜</button>
          <button class="btn-sec" id="lbEcoModeBoardBtn" type="button" style="padding:4px 9px;font-size:11.5px;">🧩 分玩法/尺寸榜</button>
          <button class="btn-sec" id="lbEcoWrBtn" type="button" style="padding:4px 9px;font-size:11.5px;">🌍 世界纪录与历史</button>
          <select class="theme-select" id="lbEcoModeSel" style="display:none;padding:3px 6px;font-size:11.5px;">
            <option value="normal:4">经典 4×4</option>
            <option value="master3:3">大师 3×3</option>
            <option value="master5:5">大师 5×5</option>
            <option value="master6:6">大师 6×6</option>
            <option value="blitz:4">60s 闪电</option>
            <option value="speeddeath:4">极速死局</option>
            <option value="fibonacci:4">斐波那契</option>
            <option value="roguelike:4">肉鸽 24 遗物</option>
            <option value="items:4">12 大道具</option>
          </select>
        `;
        const ecoPanel = document.createElement("div");
        ecoPanel.id = "lbEcoPanel";
        ecoPanel.style.cssText = "display:none;flex-direction:column;gap:6px;max-height:44vh;overflow-y:auto;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);";
        lbTabs.insertAdjacentElement("afterend", ecoBar);
        ecoBar.insertAdjacentElement("afterend", ecoPanel);

        // Hide ecoPanel when clicking original tabs
        lbTabs.querySelectorAll(".lb-tab").forEach((t) => {
          t.addEventListener("click", () => {
            ecoPanel.style.display = "none";
            document.getElementById("lbEcoModeSel").style.display = "none";
          });
        });

        async function loadEcoLb(kind) {
          const b = B();
          if (!b) return;
          ecoPanel.style.display = "flex";
          const sel = document.getElementById("lbEcoModeSel");
          sel.style.display = (kind === "monthly" || kind === "mode") ? "" : "none";
          ecoPanel.innerHTML = `<div class="share-tip">加载中...</div>`;
          const [mk, sz] = (sel.value || "normal:4").split(":");
          try {
            if (kind === "wr") {
              const d = await b.apiFetch("/api/records").then((r) => r.json());
              const cur = (d && d.current) || [];
              const hist = (d && d.history) || [];
              ecoPanel.innerHTML = `<div style="font-weight:800;font-size:12.5px;">🏆 当前各玩法世界纪录</div>` +
                (cur.length
                  ? cur.map((w) => `<div class="auth-identity-row"><span><strong>${esc(w.modeKey)} (${w.boardSize}×${w.boardSize})</strong> · ${esc(w.name)}</span><strong>${w.score} (${w.maxTile})</strong></div>`).join("")
                  : `<div class="share-tip">暂无纪录，完成任意排位对局即可成为首任世界纪录保持者！</div>`) +
                `<div style="font-weight:800;font-size:12.5px;margin-top:6px;">📜 纪录刷新变更历史</div>` +
                (hist.slice(0, 12).map((h) => `<div style="font-size:11.5px;color:var(--text-muted);">${esc(h.date)} · <strong>${esc(h.name)}</strong> 在 ${esc(h.modeKey)} ${h.boardSize}×${h.boardSize} 创下 <strong>${h.score}</strong>（${h.maxTile}块）</div>`).join("") || `<div class="share-tip">暂无刷新记录</div>`);
            } else {
              const url = kind === "monthly"
                ? `/api/leaderboard?board=monthly&modeKey=${encodeURIComponent(mk)}&size=${sz}`
                : `/api/leaderboard?board=mode&modeKey=${encodeURIComponent(mk)}&size=${sz}`;
              const d = await b.apiFetch(url).then((r) => r.json());
              const rows = (d && d.entries) || [];
              const headTxt = kind === "monthly" ? `📅 ${d.monthKey || "本月"} 月度榜 (${mk} ${sz}×${sz})` : `🧩 全服独立榜 (${mk} ${sz}×${sz})`;
              ecoPanel.innerHTML = `<div style="font-weight:800;font-size:12.5px;">${esc(headTxt)}</div>` +
                (rows.length
                  ? rows.map((e, i) => `<div class="auth-identity-row"><span>#${i + 1} <strong>${esc(e.name)}</strong> · ${e.maxTile} 块 · ${e.moves} 步</span><strong>${e.score}</strong></div>`).join("")
                  : `<div class="share-tip">该分类暂无记录，快去冲击榜首！</div>`);
            }
          } catch {
            ecoPanel.innerHTML = `<div class="share-tip">网络异常，暂时无法拉取榜单。</div>`;
          }
        }
        let lastLbKind = "monthly";
        document.getElementById("lbEcoMonthlyBtn").onclick = () => { lastLbKind = "monthly"; loadEcoLb("monthly"); };
        document.getElementById("lbEcoModeBoardBtn").onclick = () => { lastLbKind = "mode"; loadEcoLb("mode"); };
        document.getElementById("lbEcoWrBtn").onclick = () => { lastLbKind = "wr"; loadEcoLb("wr"); };
        document.getElementById("lbEcoModeSel").onchange = () => loadEcoLb(lastLbKind);
      }
    }
  }

  async function loadTournamentsUI() {
    const b = B();
    const box = document.getElementById("trnListBox");
    if (!b || !box) return;
    box.innerHTML = `<div class="share-tip">正在拉取公开赛事与异步同种赛...</div>`;
    try {
      const d = await b.apiFetch("/api/tournaments").then((r) => r.json());
      renderTournamentsList((d && d.tournaments) || []);
    } catch {
      box.innerHTML = `<div class="share-tip">离线状态下暂无法加载在线赛事。</div>`;
    }
  }

  function renderTournamentsList(list) {
    const box = document.getElementById("trnListBox");
    const b = B();
    if (!box || !b) return;
    if (!list.length) {
      box.innerHTML = `<div class="share-tip">暂无赛事，点击上方「发起自定义赛事」创建一场同种子比赛！</div>`;
      return;
    }
    const fmtMap = { points_cup: "积分杯", knockout: "淘汰赛", championship: "锦标赛", async_seed: "异步同种赛" };
    box.innerHTML = list.map((t) => {
      const top3 = (t.standings || []).slice(0, 3).map((s) => `#${s.rank} ${esc(s.name)} (${s.score})`).join(" · ");
      return `<div style="padding:10px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:13px;">${esc(t.title)}</strong>
          <span class="lb-mode-tag">${fmtMap[t.format] || "异步赛"} · ${esc(t.modeKey)} ${t.boardSize}×${t.boardSize}</span>
        </div>
        <div style="font-size:11.5px;color:var(--text-muted);">
          种子：<code>${esc(t.seed)}</code> · 参赛 ${t.entryCount} 人 · 截止 ${fmtDate(t.endAt)} ${t.inviteCode ? `· 邀请码 <strong>${esc(t.inviteCode)}</strong>` : ""}
        </div>
        <div style="font-size:11.5px;">${top3 || "暂无参赛成绩，快来抢占头名！"}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn" type="button" data-play-trn="${esc(t.id)}" style="padding:5px 11px;font-size:12px;">▶ 参赛开局（同种子）</button>
          <button class="btn-sec" type="button" data-copy-trn="${esc(t.id)}" style="padding:5px 9px;font-size:11.5px;">分享赛事链接</button>
        </div>
      </div>`;
    }).join("");
    list.forEach((t) => {
      const pBtn = box.querySelector(`[data-play-trn="${t.id}"]`);
      if (pBtn) {
        pBtn.onclick = () => {
          activeTournament = t;
          b.closeModal("pvpModal");
          b.startModeWithSeed(t.modeKey, t.boardSize, t.seed);
          b.showBanner(`🏆 已进入赛事「${t.title}」（同种子 ${t.seed}），对局结束后将自动提交成绩！`, false);
        };
      }
      const cBtn = box.querySelector(`[data-copy-trn="${t.id}"]`);
      if (cBtn) {
        cBtn.onclick = () => {
          const url = `${location.origin}/?tournament=${t.id}`;
          navigator.clipboard?.writeText(url).catch(() => {});
          b.showBanner(`已复制赛事分享链接：${url}`, false);
        };
      }
    });
  }

  async function createTournamentFromUI() {
    const b = B();
    const tip = document.getElementById("trnCreateTip");
    if (!b) return;
    const auth = b.getAuth();
    const modeKey = document.getElementById("trnModeSelect").value;
    const boardSize = modeKey === "master5" ? 5 : 4;
    try {
      const res = await b.apiFetch("/api/tournaments/create", {
        method: "POST",
        headers: b.getAuthHeaders(),
        body: JSON.stringify({
          title: document.getElementById("trnTitleInput").value.trim() || "玩家同种挑战赛",
          creator: (auth && auth.name) || localStorage.getItem("game2048_lb_name_v1") || "Player",
          format: document.getElementById("trnFormatSelect").value,
          modeKey,
          boardSize,
          seed: document.getElementById("trnSeedInput").value.trim(),
          isPublic: document.getElementById("trnPublicChk").checked,
          durationHours: 72,
        }),
      });
      const d = await res.json();
      if (res.ok && d && d.ok && d.tournament) {
        tip.textContent = d.tournament.inviteCode
          ? `✅ 私人赛事已创建！邀请码：${d.tournament.inviteCode}`
          : `✅ 公开赛事已创建（种子：${d.tournament.seed}）！`;
        renderTournamentsList([d.tournament]);
      } else {
        tip.textContent = (d && d.error) || "创建失败。";
      }
    } catch {
      tip.textContent = "网络异常。";
    }
  }

  async function loadSeasonsUI() {
    const b = B();
    const box = document.getElementById("seasonContentBox");
    if (!b || !box) return;
    try {
      const d = await b.apiFetch("/api/seasons").then((r) => r.json());
      if (!d || !d.ok) return;
      const cs = d.currentSeason;
      const tierChips = (cs.tiers || []).map((t) => `<span class="lb-mode-tag">${esc(t.zh)} (${t.min}+)</span>`).join(" ");
      const rows = (cs.standings || []).slice(0, 15).map((s, i) =>
        `<div class="auth-identity-row"><span>#${i + 1} <strong>${esc(s.name)}</strong> · ${esc(s.tier.zh)} · 胜率 ${s.winRate}%</span><strong>Elo ${s.elo}</strong></div>`
      ).join("") || `<div class="share-tip">本赛季暂无真人排位记录，快去 1v1 排位赛定级！</div>`;
      const past = (d.pastSeasons || []).map((p) => `<div style="font-size:11.5px;color:var(--text-muted);">${esc(p.title)} · 冠军 <strong>${esc(p.champion)}</strong> (Elo ${p.topElo})</div>`).join("");
      box.innerHTML = `<div style="text-align:left;display:flex;flex-direction:column;gap:8px;">
        <div><strong style="font-size:13.5px;">🏆 ${esc(cs.title)}</strong></div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;">${tierChips}</div>
        <div style="display:flex;flex-direction:column;gap:5px;">${rows}</div>
        <div style="margin-top:6px;padding-top:6px;border-top:1px solid var(--border);"><strong>📜 历史赛季档案</strong>${past}</div>
      </div>`;
    } catch {
      box.textContent = "离线状态下暂无法加载赛季数据。";
    }
  }

  // =========================================================
  // 4. DEEP PLAYER ANALYTICS, H2H COMPARE & ORGANIC MILESTONES
  // =========================================================
  function enhanceStatsAndMilestones() {
    // 4A. Repurpose #checkInBox into Organic Skill Milestones (NO forced daily check-in!)
    const questsModal = document.getElementById("questsModal");
    if (questsModal) {
      const hint = document.getElementById("questDayHint");
      if (hint) hint.textContent = "所有荣誉与称号均源于真实对局水平、残局训练与探索成果——绝无强制签到或重复刷任务压力。";
    }

    // 4B. Inject Deep Analytics + Player Compare inside #statsModal
    const statsModal = document.getElementById("statsModal");
    if (!statsModal || document.getElementById("deepAnalyticsSection")) return;
    const dialog = statsModal.querySelector(".modal-dialog");
    const sec = document.createElement("div");
    sec.id = "deepAnalyticsSection";
    sec.style.cssText = "margin-top:12px;padding-top:12px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:10px;";
    sec.innerHTML = `
      <div style="font-size:13.5px;font-weight:800;color:var(--text-strong);">📈 深度生涯趋势、效率分析与玩家对比</div>
      <div id="deepTrendChartWrap" style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);"></div>
      <div id="deepModeBreakdownWrap" style="font-size:12px;"></div>
      <div id="deepPbTimelineWrap" style="font-size:11.5px;color:var(--text-muted);"></div>
      <div style="padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:7px;">
        <strong style="font-size:12.5px;">⚖️ 玩家数据正面对比（Head-to-Head）</strong>
        <div style="display:flex;gap:6px;">
          <input class="lb-input" id="compareTargetInput" type="text" maxlength="16" placeholder="输入任意玩家昵称对比..." style="flex:1;" />
          <button class="btn" id="compareRunBtn" type="button" style="padding:5px 11px;font-size:12px;">对比数据</button>
        </div>
        <div id="compareResultBox" style="font-size:12px;"></div>
      </div>
    `;
    dialog.appendChild(sec);

    document.getElementById("compareRunBtn").onclick = () => runPlayerCompareUI(document.getElementById("compareTargetInput").value.trim());

    // Refresh deep analytics whenever statsModal opens
    const obs = new MutationObserver(() => {
      if (statsModal.classList.contains("open")) renderDeepAnalyticsPanel();
    });
    obs.observe(statsModal, { attributes: true, attributeFilter: ["class"] });
  }

  function renderDeepAnalyticsPanel() {
    const hist = loadJsonLS(RUN_HISTORY_KEY, []);
    const pbs = loadJsonLS(PB_TIMELINE_KEY, []);
    const chartWrap = document.getElementById("deepTrendChartWrap");
    const modeWrap = document.getElementById("deepModeBreakdownWrap");
    const pbWrap = document.getElementById("deepPbTimelineWrap");
    if (!chartWrap) return;

    if (hist.length < 2) {
      chartWrap.innerHTML = `<div class="share-tip">完成 2 局以上对局后，此处将自动绘制你的历史分数走势图与步均效率分析。</div>`;
    } else {
      const recent = hist.slice(-24);
      const w = 380, h = 96, pad = 16;
      const maxS = Math.max(500, ...recent.map((r) => r.score));
      const pts = recent.map((r, i) => `${(pad + (i / (recent.length - 1)) * (w - pad * 2)).toFixed(1)},${(h - pad - (r.score / maxS) * (h - pad * 2)).toFixed(1)}`).join(" ");
      const totMoves = recent.reduce((a, r) => a + r.moves, 0);
      const totScore = recent.reduce((a, r) => a + r.score, 0);
      const totMin = Math.round(recent.reduce((a, r) => a + r.durationSec, 0) / 60);
      const rate2048 = Math.round((recent.filter((r) => r.maxTile >= 2048).length / recent.length) * 100);
      chartWrap.innerHTML = `<div style="display:flex;justify-content:space-between;font-size:11.5px;margin-bottom:4px;">
          <span>近 ${recent.length} 局得分趋势（峰值 ${maxS}）</span>
          <span>效率 <strong>${(totScore / Math.max(1, totMoves)).toFixed(1)}</strong> 分/步 · 2048率 <strong>${rate2048}%</strong> · 时长 ${totMin}m</span>
        </div>
        <svg viewBox="0 0 ${w} ${h}" style="width:100%;height:96px;display:block;"><polyline fill="none" stroke="#e2ab27" stroke-width="2.5" points="${pts}" /></svg>`;
    }

    // Per-mode breakdown
    const byMode = {};
    for (const r of hist) {
      const m = byMode[r.mode] || { games: 0, total: 0, best: 0, maxTile: 2, sec: 0 };
      m.games++; m.total += r.score; m.best = Math.max(m.best, r.score); m.maxTile = Math.max(m.maxTile, r.maxTile); m.sec += r.durationSec;
      byMode[r.mode] = m;
    }
    const modeRows = Object.entries(byMode).sort((a, b) => b[1].games - a[1].games).slice(0, 8);
    if (modeWrap) {
      modeWrap.innerHTML = modeRows.length
        ? `<div class="stats-section-title">各玩法精细档案</div>` + modeRows.map(([k, v]) =>
            `<div class="auth-identity-row" style="margin-bottom:4px;"><span><strong>${esc(k)}</strong> · ${v.games} 局 · 均分 ${Math.round(v.total / v.games)} · ${Math.round(v.sec / 60)}m</span><strong>最高 ${v.best} (${v.maxTile})</strong></div>`
          ).join("")
        : "";
    }
    if (pbWrap) {
      pbWrap.innerHTML = pbs.length
        ? `<div class="stats-section-title">🏅 个人纪录突破时间线</div>` + pbs.slice(-6).reverse().map((p) => `<div>${fmtDate(p.ts)} · <strong>${esc(p.mode)}</strong> 刷新至 <strong>${p.score}</strong>（${p.maxTile} 块 · ${p.moves} 步）</div>`).join("")
        : "";
    }
  }

  async function runPlayerCompareUI(targetName) {
    const b = B();
    const box = document.getElementById("compareResultBox");
    if (!b || !box) return;
    if (!targetName) { box.textContent = "请输入要对比的玩家昵称。"; return; }
    const auth = b.getAuth();
    const myName = (auth && auth.name) || localStorage.getItem("game2048_lb_name_v1") || "Guest";
    box.textContent = "正在拉取对比数据...";
    try {
      const d = await b.apiFetch(`/api/profile/compare?a=${encodeURIComponent(myName)}&b=${encodeURIComponent(targetName)}`).then((r) => r.json());
      if (!d || !d.ok) { box.textContent = (d && d.error) || "对比失败。"; return; }
      const A = d.playerA, B2 = d.playerB;
      const metrics = [
        ["最高分", A.bestScore, B2.bestScore],
        ["最大方块", A.bestTile, B2.bestTile],
        ["排位 Elo", A.elo, B2.elo],
        ["均分", A.avgScore, B2.avgScore],
        ["总对局数", A.games, B2.games],
        ["PvP 胜场", A.pvpWins, B2.pvpWins],
      ];
      box.innerHTML = `<div style="display:flex;justify-content:space-between;font-weight:800;margin-bottom:6px;"><span>${esc(A.name)}</span><span>vs</span><span>${esc(B2.name)}${B2.exists ? "" : " (未注册)"}</span></div>` +
        metrics.map(([lbl, va, vb]) => {
          const mx = Math.max(1, va, vb);
          return `<div style="margin-bottom:5px;">
            <div style="display:flex;justify-content:space-between;font-size:11px;"><strong>${va}</strong><span>${lbl}</span><strong>${vb}</strong></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;height:6px;margin-top:2px;">
              <div style="background:var(--border);border-radius:4px;overflow:hidden;direction:rtl;"><div style="width:${Math.round((va / mx) * 100)}%;height:100%;background:#10b981;"></div></div>
              <div style="background:var(--border);border-radius:4px;overflow:hidden;"><div style="width:${Math.round((vb / mx) * 100)}%;height:100%;background:#3b82f6;"></div></div>
            </div>
          </div>`;
        }).join("");
    } catch {
      box.textContent = "网络异常，无法拉取玩家对比数据。";
    }
  }

  // =========================================================
  // 5. CLUBS/GUILDS & FOLLOWING (INSIDE #friendsModal) + CREATOR PROFILE
  // =========================================================
  function enhanceFriendsWithClubsAndFollows() {
    const modal = document.getElementById("friendsModal");
    if (!modal || document.getElementById("friendsTabClubs")) return;
    const tabsBar = modal.querySelector(".lb-tabs");
    const blockedWrap = document.getElementById("friendsBlockedListWrap");
    if (!tabsBar || !blockedWrap) return;

    tabsBar.style.gridTemplateColumns = "1fr 1fr 1fr";
    const clubTab = document.createElement("button");
    clubTab.className = "lb-tab";
    clubTab.id = "friendsTabClubs";
    clubTab.type = "button";
    clubTab.textContent = "🛡️ 战队俱乐部";
    tabsBar.insertBefore(clubTab, document.getElementById("friendsTabBlocked"));

    const clubPane = document.createElement("div");
    clubPane.id = "friendsClubsPane";
    clubPane.style.cssText = "display:none;flex-direction:column;gap:8px;";
    clubPane.innerHTML = `
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <input class="lb-input" id="clubJoinCodeInput" type="text" maxlength="10" placeholder="输入战队邀请码加入..." style="flex:1;min-width:120px;text-transform:uppercase;" />
        <button class="btn-sec" id="clubJoinCodeBtn" type="button" style="padding:5px 10px;font-size:12px;">加入</button>
        <button class="btn" id="clubToggleCreateBtn" type="button" style="padding:5px 10px;font-size:12px;">+ 创建战队</button>
      </div>
      <div id="clubCreateForm" style="display:none;flex-direction:column;gap:6px;padding:8px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);">
        <div style="display:flex;gap:6px;">
          <input class="lb-input" id="clubNameInput" type="text" maxlength="24" placeholder="战队名称（2~24字）" style="flex:2;" />
          <input class="lb-input" id="clubTagInput" type="text" maxlength="6" placeholder="徽标(如2048)" style="flex:1;" />
        </div>
        <input class="lb-input" id="clubDescInput" type="text" maxlength="120" placeholder="战队宣言与目标..." />
        <button class="btn" id="clubCreateSubmitBtn" type="button" style="padding:6px 12px;font-size:12px;">确认创建战队</button>
        <div id="clubCreateTip" class="share-tip" style="text-align:left;min-height:14px;"></div>
      </div>
      <div id="clubsListBox" style="display:flex;flex-direction:column;gap:7px;max-height:42vh;overflow-y:auto;"></div>
    `;
    blockedWrap.insertAdjacentElement("afterend", clubPane);

    const hideClub = () => {
      clubPane.style.display = "none";
      clubTab.classList.remove("active");
    };
    const fListTab = document.getElementById("friendsTabList");
    const fBlockTab = document.getElementById("friendsTabBlocked");
    if (fListTab) fListTab.addEventListener("click", hideClub);
    if (fBlockTab) fBlockTab.addEventListener("click", hideClub);

    clubTab.addEventListener("click", () => {
      if (fListTab) fListTab.classList.remove("active");
      if (fBlockTab) fBlockTab.classList.remove("active");
      clubTab.classList.add("active");
      const listArea = document.getElementById("friendsList");
      const addRow = document.getElementById("friendAddInput")?.closest("div");
      if (listArea) listArea.style.display = "none";
      if (addRow) addRow.style.display = "none";
      blockedWrap.style.display = "none";
      clubPane.style.display = "flex";
      loadClubsUI();
    });

    document.getElementById("clubToggleCreateBtn").onclick = () => {
      const f = document.getElementById("clubCreateForm");
      f.style.display = f.style.display === "none" ? "flex" : "none";
    };
    document.getElementById("clubCreateSubmitBtn").onclick = async () => {
      const b = B();
      const tip = document.getElementById("clubCreateTip");
      if (!b || !b.getAuth()) { tip.textContent = "请先登录账号再创建战队。"; return; }
      const r = await b.apiFetch("/api/clubs/create", {
        method: "POST",
        headers: b.getAuthHeaders(),
        body: JSON.stringify({
          clubName: document.getElementById("clubNameInput").value.trim(),
          tag: document.getElementById("clubTagInput").value.trim(),
          description: document.getElementById("clubDescInput").value.trim(),
        }),
      });
      const d = await r.json();
      if (r.ok && d && d.ok) {
        tip.textContent = `✅ 战队已创建！邀请码：${d.club.inviteCode}`;
        loadClubsUI();
      } else tip.textContent = (d && d.error) || "创建失败。";
    };
    document.getElementById("clubJoinCodeBtn").onclick = async () => {
      const b = B();
      const code = (document.getElementById("clubJoinCodeInput").value || "").trim().toUpperCase();
      if (!b || !b.getAuth()) { b && b.showBanner("请先登录账号再加入战队。", false); return; }
      if (!code) return;
      const r = await b.apiFetch("/api/clubs/action", {
        method: "POST",
        headers: b.getAuthHeaders(),
        body: JSON.stringify({ inviteCode: code, action: "join" }),
      });
      const d = await r.json();
      if (r.ok && d && d.ok) { b.showBanner(`🛡️ 已加入战队「${d.club.name}」！`, false); loadClubsUI(); }
      else b.showBanner((d && d.error) || "加入失败", false);
    };
  }

  async function loadClubsUI() {
    const b = B();
    const box = document.getElementById("clubsListBox");
    if (!b || !box) return;
    box.innerHTML = `<div class="share-tip">加载战队列表中...</div>`;
    try {
      const d = await b.apiFetch("/api/clubs", { headers: b.getAuthHeaders() }).then((r) => r.json());
      const clubs = (d && d.clubs) || [];
      if (!clubs.length) {
        box.innerHTML = `<div class="share-tip">还没有玩家创建战队，快成为首位战队创始人！</div>`;
        return;
      }
      box.innerHTML = clubs.map((c) => {
        const memTop = (c.members || []).slice(0, 3).map((m, i) => `#${i + 1} ${esc(m.name)}(${m.weeklyScore})`).join(" · ");
        return `<div style="padding:9px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:5px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong>${c.tag ? `[${esc(c.tag)}] ` : ""}${esc(c.name)}</strong>
            <span class="lb-mode-tag">${c.memberCount} 人 · 周总分 ${c.totalWeeklyScore}</span>
          </div>
          <div style="font-size:11.5px;color:var(--text-muted);">${esc(c.description || "同好切磋，共攀 2048 高峰")} · 邀请码 <code>${esc(c.inviteCode)}</code></div>
          <div style="font-size:11px;">队内周榜：${memTop || "暂无"}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${c.joined
              ? `<button class="btn" type="button" data-club-play="${esc(c.id)}" style="padding:4px 10px;font-size:11.5px;">▶ 打战队周赛种子</button>
                 <button class="btn-sec" type="button" data-club-leave="${esc(c.id)}" style="padding:4px 9px;font-size:11.5px;">退出</button>`
              : `<button class="btn-sec" type="button" data-club-join="${esc(c.id)}" style="padding:4px 10px;font-size:11.5px;">加入战队</button>`}
          </div>
        </div>`;
      }).join("");
      clubs.forEach((c) => {
        const pBtn = box.querySelector(`[data-club-play="${c.id}"]`);
        if (pBtn) pBtn.onclick = () => {
          activeClubChallenge = c;
          b.closeModal("friendsModal");
          b.startModeWithSeed("normal", 4, c.weeklySeed);
          b.showBanner(`🛡️ 已开启战队「${c.name}」周赛种子 ${c.weeklySeed}！`, false);
        };
        const jBtn = box.querySelector(`[data-club-join="${c.id}"]`);
        if (jBtn) jBtn.onclick = async () => {
          if (!b.getAuth()) { b.showBanner("请先登录账号再加入战队。", false); return; }
          await b.apiFetch("/api/clubs/action", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ clubId: c.id, action: "join" }) });
          loadClubsUI();
        };
        const lBtn = box.querySelector(`[data-club-leave="${c.id}"]`);
        if (lBtn) lBtn.onclick = async () => {
          await b.apiFetch("/api/clubs/action", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ clubId: c.id, action: "leave" }) });
          loadClubsUI();
        };
      });
    } catch {
      box.innerHTML = `<div class="share-tip">离线暂无法加载战队。</div>`;
    }
  }

  // =========================================================
  // 6. OPEN VISUAL RULE EDITOR UPGRADE & WORKSHOP RATINGS/CREATORS
  // =========================================================
  function enhanceEditorAndWorkshop() {
    const editorModal = document.getElementById("editorModal");
    if (editorModal && !document.getElementById("ecoRuleBuilderBox")) {
      const dialog = editorModal.querySelector(".modal-dialog");
      const box = document.createElement("div");
      box.id = "ecoRuleBuilderBox";
      box.style.cssText = "margin-top:8px;padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:7px;";
      box.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:12.5px;">🎛️ 开放式可视化玩法规则工坊</strong>
          <div style="display:flex;gap:4px;flex-wrap:wrap;">
            <button class="preset-btn" type="button" data-tpl="classic">经典模板</button>
            <button class="preset-btn" type="button" data-tpl="cross">十字异形</button>
            <button class="preset-btn" type="button" data-tpl="fib">斐波那契</button>
            <button class="preset-btn" type="button" data-tpl="gravity">重力周期</button>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;">
          <label style="display:flex;flex-direction:column;gap:3px;">
            <span>合并规则</span>
            <select class="theme-select" id="ecoRuleMergeSel" style="padding:4px 6px;font-size:11.5px;">
              <option value="standard">标准 2 的幂次</option>
              <option value="fibonacci">斐波那契相邻合并</option>
              <option value="wildcard">含百搭棱镜 ★</option>
            </select>
          </label>
          <label style="display:flex;flex-direction:column;gap:3px;">
            <span>周期性回合事件</span>
            <select class="theme-select" id="ecoRuleEventSel" style="padding:4px 6px;font-size:11.5px;">
              <option value="none">无周期事件</option>
              <option value="gravity">重力转向</option>
              <option value="blackhole">引力黑洞</option>
              <option value="ice">冰晶冻结</option>
              <option value="gold">黄金暴击</option>
              <option value="fever">狂热充能</option>
            </select>
          </label>
          <label style="display:flex;flex-direction:column;gap:3px;">
            <span>计分倍率 (0.5×~3×)</span>
            <input class="lb-input" id="ecoRuleMultIn" type="number" min="0.5" max="3" step="0.25" value="1" style="padding:4px 6px;font-size:11.5px;" />
          </label>
          <label style="display:flex;flex-direction:column;gap:3px;">
            <span>限时挑战秒数 (0=不限时)</span>
            <input class="lb-input" id="ecoRuleTimeIn" type="number" min="0" max="600" step="30" value="0" style="padding:4px 6px;font-size:11.5px;" />
          </label>
          <label style="display:flex;flex-direction:column;gap:3px;">
            <span>工坊分类</span>
            <select class="theme-select" id="ecoRuleCatSel" style="padding:4px 6px;font-size:11.5px;">
              <option value="puzzle">精妙残局</option>
              <option value="ruleset">原创玩法</option>
              <option value="speed">极限速通</option>
              <option value="endgame">残局训练</option>
              <option value="creative">异形棋盘</option>
            </select>
          </label>
          <label style="display:flex;flex-direction:column;gap:3px;">
            <span>标签（逗号分隔）</span>
            <input class="lb-input" id="ecoRuleTagsIn" type="text" maxlength="48" placeholder="如：高难度,蛇形,限时" style="padding:4px 6px;font-size:11.5px;" />
          </label>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn-sec" id="ecoRuleExportBtn" type="button" style="padding:4px 9px;font-size:11.5px;">导出玩法 JSON</button>
          <label class="btn-sec" style="padding:4px 9px;font-size:11.5px;cursor:pointer;">导入玩法 JSON<input type="file" id="ecoRuleImportIn" accept=".json,application/json" style="display:none;" /></label>
          <button class="btn" id="ecoRulePublishBtn" type="button" style="padding:4px 10px;font-size:11.5px;margin-left:auto;">🚀 发布含完整规则的玩法</button>
        </div>
        <div id="ecoRuleTip" class="share-tip" style="text-align:left;min-height:13px;"></div>
      `;
      dialog.appendChild(box);

      const getExtraRules = () => ({
        mergeRule: document.getElementById("ecoRuleMergeSel").value,
        fibonacci: document.getElementById("ecoRuleMergeSel").value === "fibonacci",
        wildInterval: document.getElementById("ecoRuleMergeSel").value === "wildcard",
        periodicEvent: document.getElementById("ecoRuleEventSel").value,
        gravity: document.getElementById("ecoRuleEventSel").value === "gravity",
        scoreMult: Number(document.getElementById("ecoRuleMultIn").value || 1),
        timeLimitSec: Number(document.getElementById("ecoRuleTimeIn").value || 0),
      });

      box.querySelectorAll("[data-tpl]").forEach((btn) => {
        btn.onclick = () => {
          const tpl = btn.getAttribute("data-tpl");
          const b = B();
          if (tpl === "fib") document.getElementById("ecoRuleMergeSel").value = "fibonacci";
          else if (tpl === "gravity") document.getElementById("ecoRuleEventSel").value = "gravity";
          else if (tpl === "cross" && b && typeof b.setEditorMatrix === "function") {
            b.setEditorMatrix([[-1, 0, 0, -1], [0, 2, 4, 0], [0, 4, 2, 0], [-1, 0, 0, -1]]);
          } else {
            document.getElementById("ecoRuleMergeSel").value = "standard";
            document.getElementById("ecoRuleEventSel").value = "none";
          }
          document.getElementById("ecoRuleTip").textContent = `已套用玩法模板：${btn.textContent}`;
        };
      });

      document.getElementById("ecoRuleExportBtn").onclick = () => {
        const b = B();
        const pack = {
          format: "arena2048-ruleset-v1",
          title: document.getElementById("workshopTitleInput")?.value || "Custom Ruleset",
          matrix: b && b.getEditorMatrix ? b.getEditorMatrix() : [[0,0,0,0],[0,2,0,0],[0,0,2,0],[0,0,0,0]],
          rules: getExtraRules(),
          category: document.getElementById("ecoRuleCatSel").value,
          tags: (document.getElementById("ecoRuleTagsIn").value || "").split(/[,，]/).map((s) => s.trim()).filter(Boolean),
        };
        const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = "2048-arena-custom-ruleset.json";
        a.click();
      };

      document.getElementById("ecoRuleImportIn").onchange = (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (!f) return;
        const rd = new FileReader();
        rd.onload = () => {
          try {
            const p = JSON.parse(String(rd.result || "{}"));
            if (p.rules) {
              if (p.rules.mergeRule) document.getElementById("ecoRuleMergeSel").value = p.rules.mergeRule;
              if (p.rules.periodicEvent) document.getElementById("ecoRuleEventSel").value = p.rules.periodicEvent;
              if (p.rules.scoreMult) document.getElementById("ecoRuleMultIn").value = String(p.rules.scoreMult);
              if (p.rules.timeLimitSec) document.getElementById("ecoRuleTimeIn").value = String(p.rules.timeLimitSec);
            }
            if (Array.isArray(p.matrix) && B() && B().setEditorMatrix) B().setEditorMatrix(p.matrix);
            document.getElementById("ecoRuleTip").textContent = "✅ 已导入自定义玩法配置！";
          } catch {
            document.getElementById("ecoRuleTip").textContent = "JSON 格式无效。";
          }
        };
        rd.readAsText(f);
      };

      document.getElementById("ecoRulePublishBtn").onclick = async () => {
        const b = B();
        const tip = document.getElementById("ecoRuleTip");
        if (!b) return;
        const auth = b.getAuth();
        const tags = (document.getElementById("ecoRuleTagsIn").value || "").split(/[,，]/).map((s) => s.trim()).filter(Boolean);
        const res = await b.apiFetch("/api/workshop", {
          method: "POST",
          headers: b.getAuthHeaders(),
          body: JSON.stringify({
            author: (auth && auth.name) || localStorage.getItem("game2048_lb_name_v1") || "Creator",
            title: (document.getElementById("workshopTitleInput")?.value || "").trim() || "原创规则玩法",
            matrix: b.getEditorMatrix ? b.getEditorMatrix() : [[2,0,0,0],[0,4,0,0],[0,0,0,0],[0,0,0,0]],
            spawn4Prob: 0.1,
            goalTile: Number(document.getElementById("workshopGoalSelect")?.value || 2048),
            rules: getExtraRules(),
            category: document.getElementById("ecoRuleCatSel").value,
            tags,
          }),
        });
        const d = await res.json();
        if (res.ok && d && d.ok) {
          tip.textContent = `✅ 发布成功（v1 · ID: ${d.level.id}）！已同步至社区工坊，支持评分、收藏与二次创作。`;
        } else {
          tip.textContent = (d && d.error) || "发布失败。";
        }
      };
    }

    // Add Community Filter / Rating / Bookmarks toolbar into #puzzleModal
    const puzzleModal = document.getElementById("puzzleModal");
    if (puzzleModal && !document.getElementById("wsEcoFilterBar")) {
      const wsPane = document.getElementById("puzzlePaneWorkshop") || puzzleModal.querySelector(".modal-dialog");
      if (wsPane) {
        const fBar = document.createElement("div");
        fBar.id = "wsEcoFilterBar";
        fBar.style.cssText = "display:flex;gap:5px;flex-wrap:wrap;align-items:center;margin:6px 0;padding:7px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);";
        fBar.innerHTML = `
          <select class="theme-select" id="wsEcoSortSel" style="padding:3px 6px;font-size:11.5px;">
            <option value="hot">🔥 热门玩法</option>
            <option value="new">🆕 最新发布</option>
            <option value="top_rated">⭐ 高评分榜</option>
            <option value="featured">🏅 编辑精选</option>
          </select>
          <select class="theme-select" id="wsEcoCatSel" style="padding:3px 6px;font-size:11.5px;">
            <option value="all">全部分类</option>
            <option value="puzzle">精妙残局</option>
            <option value="ruleset">原创玩法</option>
            <option value="speed">极限速通</option>
            <option value="creative">异形棋盘</option>
          </select>
          <button class="btn-sec" id="wsEcoLoadBtn" type="button" style="padding:4px 9px;font-size:11.5px;">筛选社区</button>
          <button class="btn-sec" id="wsEcoBmOnlyBtn" type="button" style="padding:4px 9px;font-size:11.5px;">⭐ 我的收藏</button>
        `;
        const resBox = document.createElement("div");
        resBox.id = "wsEcoResultsBox";
        resBox.style.cssText = "display:none;flex-direction:column;gap:6px;max-height:36vh;overflow-y:auto;margin-bottom:8px;";
        wsPane.prepend(resBox);
        wsPane.prepend(fBar);

        async function loadEcoWorkshop(bmOnly = false) {
          const b = B();
          if (!b) return;
          const sort = document.getElementById("wsEcoSortSel").value;
          const cat = document.getElementById("wsEcoCatSel").value;
          resBox.style.display = "flex";
          resBox.innerHTML = `<div class="share-tip">正在筛选社区工坊...</div>`;
          try {
            const d = await b.apiFetch(`/api/workshop?sort=${encodeURIComponent(sort)}&category=${encodeURIComponent(cat)}&bookmarked=${bmOnly ? 1 : 0}`, { headers: b.getAuthHeaders() }).then((r) => r.json());
            const lvls = (d && d.levels) || [];
            const bmSet = new Set((d && d.bookmarkedIds) || []);
            if (!lvls.length) {
              resBox.innerHTML = `<div class="share-tip">该筛选条件下暂无社区作品。</div>`;
              return;
            }
            resBox.innerHTML = lvls.slice(0, 20).map((l) =>
              `<div style="padding:8px;border-radius:9px;background:var(--bg-panel);border:1px solid var(--border);display:flex;flex-direction:column;gap:5px;">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
                  <strong>${esc(l.title)} <span style="font-size:10.5px;color:var(--text-muted);">v${l.version || 1}</span></strong>
                  <span style="font-size:11.5px;">⭐ ${l.avgRating || "—"} (${l.ratingCount || 0}) · ❤️ ${l.likes || 0}</span>
                </div>
                <div style="font-size:11px;color:var(--text-muted);">
                  创作者：<button class="footer-link" type="button" data-creator-open="${esc(l.author)}" style="font-size:11px;">${esc(l.author)}</button>
                  · ${l.boardSize}×${l.boardSize} · 目标 ${l.goalTile} · 分类 ${esc(l.category || "puzzle")}
                  ${(l.tags || []).map((tg) => `<span class="lb-mode-tag">#${esc(tg)}</span>`).join(" ")}
                </div>
                <div style="display:flex;gap:5px;flex-wrap:wrap;">
                  <button class="btn" type="button" data-ws-play="${esc(l.id)}" style="padding:3px 9px;font-size:11.5px;">▶ 立即试玩</button>
                  <button class="btn-sec" type="button" data-ws-bm="${esc(l.id)}" style="padding:3px 8px;font-size:11.5px;">${bmSet.has(l.id) ? "★ 已收藏" : "☆ 收藏"}</button>
                  <button class="btn-sec" type="button" data-ws-rate="${esc(l.id)}" style="padding:3px 8px;font-size:11.5px;">⭐ 评分/评论</button>
                </div>
              </div>`
            ).join("");
            lvls.forEach((l) => {
              const pBtn = resBox.querySelector(`[data-ws-play="${l.id}"]`);
              if (pBtn) pBtn.onclick = () => {
                b.closeModal("puzzleModal");
                b.loadBoardIntoGame(l.matrix, { goalTile: l.goalTile, spawn4Prob: l.spawn4Prob, rules: l.rules, title: l.title });
              };
              const bBtn = resBox.querySelector(`[data-ws-bm="${l.id}"]`);
              if (bBtn) bBtn.onclick = async () => {
                if (!b.getAuth()) { b.showBanner("请先登录账号再收藏关卡。", false); return; }
                const r = await b.apiFetch("/api/workshop/bookmark", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ id: l.id }) }).then((x) => x.json());
                if (r && r.ok) bBtn.textContent = r.bookmarked ? "★ 已收藏" : "☆ 收藏";
              };
              const rBtn = resBox.querySelector(`[data-ws-rate="${l.id}"]`);
              if (rBtn) rBtn.onclick = async () => {
                if (!b.getAuth()) { b.showBanner("请先登录账号再评分评论。", false); return; }
                const scoreStr = window.prompt("请为该作品打分（1~5 星）：", "5");
                if (!scoreStr) return;
                const rating = Math.max(1, Math.min(5, parseInt(scoreStr, 10) || 5));
                const comment = window.prompt("写一句评价（可选）：", "") || "";
                const r = await b.apiFetch("/api/workshop/rate", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ id: l.id, rating, comment }) }).then((x) => x.json());
                if (r && r.ok) { b.showBanner(`⭐ 评分已提交（均分 ${r.avgRating}）！`, false); loadEcoWorkshop(bmOnly); }
                else b.showBanner((r && r.error) || "评分失败", false);
              };
            });
            resBox.querySelectorAll("[data-creator-open]").forEach((btn) => {
              btn.onclick = () => openCreatorModal(btn.getAttribute("data-creator-open"));
            });
          } catch {
            resBox.innerHTML = `<div class="share-tip">网络异常，无法加载社区工坊。</div>`;
          }
        }
        document.getElementById("wsEcoLoadBtn").onclick = () => loadEcoWorkshop(false);
        document.getElementById("wsEcoBmOnlyBtn").onclick = () => loadEcoWorkshop(true);
      }
    }
  }

  // =========================================================
  // 7. TRAINING ACADEMY, WIKI & CREATOR MODAL + PERSONALIZATION + EMBED
  // =========================================================
  function ensureAcademyAndCreatorModals() {
    if (!document.getElementById("academyModal")) {
      const m = document.createElement("div");
      m.className = "modal-backdrop";
      m.id = "academyModal";
      m.setAttribute("role", "dialog");
      m.setAttribute("aria-modal", "true");
      m.innerHTML = `
        <div class="modal-dialog" style="width:min(560px,95vw);max-height:90vh;overflow-y:auto;">
          <div class="modal-head">
            <span>🎓 残局训练学院 · 专项演练与 2048 百科</span>
            <button class="modal-close" data-close="academyModal" type="button">×</button>
          </div>
          <div class="lb-tabs" style="grid-template-columns:1fr 1fr 1fr;">
            <button class="lb-tab active" id="acadTabEndgames" type="button">🎯 16关分级残局</button>
            <button class="lb-tab" id="acadTabDrills" type="button">⚡ 4大专项训练</button>
            <button class="lb-tab" id="acadTabWiki" type="button">📚 策略/AI百科</button>
          </div>
          <div id="acadPaneEndgames" style="display:flex;flex-direction:column;gap:8px;"></div>
          <div id="acadPaneDrills" style="display:none;flex-direction:column;gap:8px;"></div>
          <div id="acadPaneWiki" style="display:none;flex-direction:column;gap:8px;"></div>
        </div>
      `;
      document.body.appendChild(m);
      m.querySelector("[data-close='academyModal']").onclick = () => m.classList.remove("open");
      m.addEventListener("click", (e) => { if (e.target === m) m.classList.remove("open"); });

      const sw = (tab) => {
        ["acadTabEndgames", "acadTabDrills", "acadTabWiki"].forEach((id) => document.getElementById(id).classList.toggle("active", id === tab));
        document.getElementById("acadPaneEndgames").style.display = tab === "acadTabEndgames" ? "flex" : "none";
        document.getElementById("acadPaneDrills").style.display = tab === "acadTabDrills" ? "flex" : "none";
        document.getElementById("acadPaneWiki").style.display = tab === "acadTabWiki" ? "flex" : "none";
      };
      document.getElementById("acadTabEndgames").onclick = () => sw("acadTabEndgames");
      document.getElementById("acadTabDrills").onclick = () => sw("acadTabDrills");
      document.getElementById("acadTabWiki").onclick = () => sw("acadTabWiki");
    }

    if (!document.getElementById("creatorHubModal")) {
      const cm = document.createElement("div");
      cm.className = "modal-backdrop";
      cm.id = "creatorHubModal";
      cm.innerHTML = `
        <div class="modal-dialog" style="width:min(480px,94vw);max-height:86vh;overflow-y:auto;">
          <div class="modal-head">
            <span>👤 创作者公开主页</span>
            <button class="modal-close" data-close="creatorHubModal" type="button">×</button>
          </div>
          <div id="creatorHubBody" style="display:flex;flex-direction:column;gap:9px;"></div>
        </div>
      `;
      document.body.appendChild(cm);
      cm.querySelector("[data-close='creatorHubModal']").onclick = () => cm.classList.remove("open");
      cm.addEventListener("click", (e) => { if (e.target === cm) cm.classList.remove("open"); });
    }

    // Real-time drill coach bar above game board
    const boardStage = document.getElementById("boardStage");
    if (boardStage && !document.getElementById("drillCoachBar")) {
      const bar = document.createElement("div");
      bar.id = "drillCoachBar";
      bar.style.cssText = "display:none;align-items:center;gap:8px;flex-wrap:wrap;padding:7px 10px;border-radius:10px;background:var(--bg-panel);border:1px solid var(--border);margin-bottom:8px;font-size:12px;";
      boardStage.parentNode.insertBefore(bar, boardStage);
    }
  }

  function openAcademyModal(initialTab = "acadTabEndgames") {
    ensureAcademyAndCreatorModals();
    const tr = root.Game2048Training;
    const b = B();
    if (!tr || !b) return;
    const clears = loadJsonLS(ENDGAME_CLEARS_KEY, {});
    const en = isEn();

    const pE = document.getElementById("acadPaneEndgames");
    pE.innerHTML = tr.TIERED_ENDGAMES.map((eg) => {
      const c = clears[eg.id];
      const badge = c ? `<span class="auth-id-badge">${"★".repeat(c.stars)} ${c.bestMoves}步</span>` : `<span class="lb-mode-tag">${en ? eg.tierEn : eg.tierZh} · 目标 ${eg.goal}</span>`;
      return `<div style="padding:9px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:5px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <strong style="font-size:12.5px;">${esc(en ? eg.titleEn : eg.titleZh)}</strong>${badge}
        </div>
        <div style="font-size:11.5px;color:var(--text-muted);">${esc(en ? eg.tipEn : eg.tipZh)}（三星标准 ≤ ${eg.parMoves} 步）</div>
        <div><button class="btn" type="button" data-eg-id="${eg.id}" style="padding:4px 10px;font-size:11.5px;">▶ 立即挑战此残局</button></div>
      </div>`;
    }).join("");
    pE.querySelectorAll("[data-eg-id]").forEach((btn) => {
      btn.onclick = () => {
        const eg = tr.TIERED_ENDGAMES.find((x) => x.id === btn.getAttribute("data-eg-id"));
        if (!eg) return;
        activeTieredEndgame = eg;
        activeDrill = null;
        document.getElementById("academyModal").classList.remove("open");
        b.loadBoardIntoGame(eg.matrix, { goalTile: eg.goal, spawn4Prob: eg.spawn4Prob || 0.1, title: en ? eg.titleEn : eg.titleZh });
        b.showBanner(`🎯 残局挑战开始：${en ? eg.titleEn : eg.titleZh}（目标 ${eg.goal}，三星 ≤ ${eg.parMoves} 步）`, false);
      };
    });

    const pD = document.getElementById("acadPaneDrills");
    pD.innerHTML = `<div class="share-tip" style="text-align:left;">专项训练开启后，你的<strong>每一步滑动都会由 Expectimax 教练实时评分</strong>（最优 / 良好 / 偏离 / 关键失误），并给出更优方向提示。</div>` +
      tr.SKILL_DRILLS.map((dr) =>
        `<div style="padding:10px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
          <strong style="font-size:13px;">${esc(en ? dr.titleEn : dr.titleZh)}</strong>
          <div style="font-size:11.5px;color:var(--text-muted);">${esc(en ? dr.descEn : dr.descZh)}</div>
          <div><button class="btn" type="button" data-drill-id="${dr.id}" style="padding:5px 11px;font-size:12px;">⚡ 进入带实时教练评分的实战训练</button></div>
        </div>`
      ).join("");
    pD.querySelectorAll("[data-drill-id]").forEach((btn) => {
      btn.onclick = () => {
        const dr = tr.SKILL_DRILLS.find((x) => x.id === btn.getAttribute("data-drill-id"));
        if (!dr) return;
        activeDrill = dr;
        activeTieredEndgame = null;
        document.getElementById("academyModal").classList.remove("open");
        b.loadBoardIntoGame(dr.matrix, { goalTile: dr.goalTile, title: en ? dr.titleEn : dr.titleZh });
        const bar = document.getElementById("drillCoachBar");
        if (bar) {
          bar.style.display = "flex";
          bar.innerHTML = `<strong>${esc(en ? dr.titleEn : dr.titleZh)}</strong><span style="color:var(--text-muted);font-size:11.5px;">滑动棋盘即可获得实时走法评分！</span>`;
        }
      };
    });

    const pW = document.getElementById("acadPaneWiki");
    pW.innerHTML = tr.STRATEGY_WIKI.map((w, idx) =>
      `<details style="padding:9px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);" ${idx === 0 ? "open" : ""}>
        <summary style="cursor:pointer;font-weight:800;font-size:12.5px;">${esc(en ? w.titleEn : w.titleZh)}</summary>
        <div style="margin-top:6px;font-size:12px;color:var(--text-muted);line-height:1.6;">
          <div style="margin-bottom:5px;color:var(--text-strong);">${esc(en ? w.summaryEn : w.summaryZh)}</div>
          <div style="white-space:pre-line;">${esc(en ? w.bodyEn : w.bodyZh)}</div>
          <button class="btn-sec" type="button" data-wiki-idx="${idx}" style="margin-top:7px;padding:4px 10px;font-size:11.5px;">🎮 直接载入该示例棋局实操</button>
        </div>
      </details>`
    ).join("");
    pW.querySelectorAll("[data-wiki-idx]").forEach((btn) => {
      btn.onclick = () => {
        const w = tr.STRATEGY_WIKI[Number(btn.getAttribute("data-wiki-idx"))];
        if (!w) return;
        document.getElementById("academyModal").classList.remove("open");
        b.loadBoardIntoGame(w.exampleMatrix, { goalTile: 2048, title: en ? w.titleEn : w.titleZh });
        b.showBanner(`📚 已载入百科示例棋局：${en ? w.titleEn : w.titleZh}`, false);
      };
    });

    document.getElementById(initialTab)?.click();
    document.getElementById("academyModal").classList.add("open");
  }

  async function openCreatorModal(name) {
    ensureAcademyAndCreatorModals();
    const b = B();
    const modal = document.getElementById("creatorHubModal");
    const body = document.getElementById("creatorHubBody");
    if (!b || !modal || !body || !name) return;
    body.innerHTML = `<div class="share-tip">正在加载创作者主页...</div>`;
    modal.classList.add("open");
    try {
      const d = await b.apiFetch(`/api/social/creator?name=${encodeURIComponent(name)}`, { headers: b.getAuthHeaders() }).then((r) => r.json());
      if (!d || !d.ok) { body.innerHTML = `<div class="share-tip">加载失败。</div>`; return; }
      const c = d.creator;
      body.innerHTML = `
        <div class="auth-identity-row">
          <div>
            <strong style="font-size:15px;">${esc(c.name)}</strong> ${c.title ? `<span class="lb-mode-tag">${esc(c.title)}</span>` : ""}
            <div style="font-size:11.5px;color:var(--text-muted);">Elo ${c.elo} · 最高分 ${c.bestScore} (${c.bestTile}) · 粉丝 ${c.followersCount} · 获赞 ${c.totalLikes}</div>
          </div>
          <div style="display:flex;gap:5px;">
            <button class="btn" id="creatorFollowBtn" type="button" style="padding:5px 10px;font-size:11.5px;">${c.isFollowing ? "✓ 已关注" : "+ 关注"}</button>
            <button class="btn-sec" id="creatorCmpBtn" type="button" style="padding:5px 9px;font-size:11.5px;">对比</button>
          </div>
        </div>
        <div class="stats-section-title">作品合集（${c.levels.length}）</div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${c.levels.length
            ? c.levels.map((l) => `<div class="auth-identity-row"><span><strong>${esc(l.title)}</strong> · ${l.boardSize}×${l.boardSize} · ⭐${l.avgRating || "—"}</span><button class="btn-sec" type="button" data-cp-play="${esc(l.id)}" style="padding:3px 9px;font-size:11px;">试玩</button></div>`).join("")
            : `<div class="share-tip">该玩家暂未发布工坊关卡。</div>`}
        </div>
      `;
      document.getElementById("creatorFollowBtn").onclick = async () => {
        if (!b.getAuth()) { b.showBanner("请先登录账号再关注创作者。", false); return; }
        const r = await b.apiFetch("/api/social/follow", { method: "POST", headers: b.getAuthHeaders(), body: JSON.stringify({ target: c.name }) }).then((x) => x.json());
        if (r && r.ok) openCreatorModal(c.name);
      };
      document.getElementById("creatorCmpBtn").onclick = () => {
        modal.classList.remove("open");
        b.openModal("statsModal");
        setTimeout(() => {
          const inp = document.getElementById("compareTargetInput");
          if (inp) inp.value = c.name;
          runPlayerCompareUI(c.name);
        }, 100);
      };
      c.levels.forEach((l) => {
        const pb = body.querySelector(`[data-cp-play="${l.id}"]`);
        if (pb) pb.onclick = () => {
          modal.classList.remove("open");
          b.loadBoardIntoGame(l.matrix, { goalTile: l.goalTile, spawn4Prob: l.spawn4Prob, rules: l.rules, title: l.title });
        };
      });
    } catch {
      body.innerHTML = `<div class="share-tip">网络异常。</div>`;
    }
  }

  // =========================================================
  // 8. PERSONALIZATION (FONTS, SPEED, CUSTOM TILE COLORS) + EMBED CODE + HOME SHORTCUTS
  // =========================================================
  function applySavedVisualPrefs() {
    const p = loadJsonLS(CUSTOM_PREFS_KEY, {});
    const rootEl = document.documentElement;
    if (p.fontFamily) rootEl.style.setProperty("--tile-font", p.fontFamily);
    if (p.animMs !== undefined) rootEl.style.setProperty("--tile-anim-ms", `${Number(p.animMs)}ms`);
    if (p.bgColor) document.body.style.backgroundColor = p.bgColor;
    customTileColors = p.tileColors || {};
    let styleEl = document.getElementById("ecoCustomTileCss");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "ecoCustomTileCss";
      document.head.appendChild(styleEl);
    }
    const rules = [];
    if (p.fontFamily) rules.push(`.tile, .tile-num { font-family: ${p.fontFamily} !important; }`);
    if (p.animMs !== undefined) rules.push(`.tile { transition-duration: ${Number(p.animMs)}ms !important; }`);
    for (const [val, hex] of Object.entries(customTileColors)) {
      if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
        rules.push(`.tile.v-${val} { background: ${hex} !important; }`);
      }
    }
    styleEl.textContent = rules.join("\n");
  }

  function enhanceSkinAndShareModals() {
    // Rich Personalization inside #skinModal
    const skinModal = document.getElementById("skinModal");
    if (skinModal && !document.getElementById("ecoPersonalizeBox")) {
      const dialog = skinModal.querySelector(".modal-dialog");
      const cur = loadJsonLS(CUSTOM_PREFS_KEY, {});
      const box = document.createElement("div");
      box.id = "ecoPersonalizeBox";
      box.style.cssText = "margin-top:10px;padding:10px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:8px;";
      box.innerHTML = `
        <strong style="font-size:12.5px;">🎨 深度个性化：数字字体、动效速率与棋块配色</strong>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;font-size:11.5px;">
          <label style="display:flex;flex-direction:column;gap:3px;">
            <span>数字字体风格</span>
            <select class="theme-select" id="ecoFontSel" style="padding:4px 6px;font-size:11.5px;">
              <option value="">默认现代几何</option>
              <option value="ui-monospace,SFMono-Regular,Menlo,monospace">极客等宽数字</option>
              <option value="Georgia,serif">典雅衬线体</option>
              <option value="'Trebuchet MS',rounded,sans-serif">圆润休闲体</option>
            </select>
          </label>
          <label style="display:flex;flex-direction:column;gap:3px;">
            <span>动画速度</span>
            <select class="theme-select" id="ecoAnimSpeedSel" style="padding:4px 6px;font-size:11.5px;">
              <option value="0">0ms 无动画（极速）</option>
              <option value="70">70ms 疾速</option>
              <option value="120" selected>120ms 标准</option>
              <option value="180">180ms 柔和</option>
            </select>
          </label>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:11.5px;">
          <span>自定义高阶棋块色：</span>
          ${[64, 256, 1024, 2048].map((v) => `<label style="display:inline-flex;align-items:center;gap:3px;">${v}<input type="color" data-tile-color="${v}" value="${(cur.tileColors && cur.tileColors[v]) || (v === 2048 ? "#e2ab27" : "#d97706")}" style="width:24px;height:22px;border:none;padding:0;cursor:pointer;" /></label>`).join("")}
        </div>
        <div style="display:flex;gap:6px;justify-content:flex-end;">
          <button class="btn-sec" id="ecoResetStyleBtn" type="button" style="padding:4px 9px;font-size:11.5px;">恢复默认</button>
          <button class="btn" id="ecoSaveStyleBtn" type="button" style="padding:4px 10px;font-size:11.5px;">应用个性化</button>
        </div>
      `;
      dialog.appendChild(box);
      if (cur.fontFamily) document.getElementById("ecoFontSel").value = cur.fontFamily;
      if (cur.animMs !== undefined) document.getElementById("ecoAnimSpeedSel").value = String(cur.animMs);

      document.getElementById("ecoSaveStyleBtn").onclick = () => {
        const tc = {};
        box.querySelectorAll("[data-tile-color]").forEach((inp) => { tc[inp.getAttribute("data-tile-color")] = inp.value; });
        saveJsonLS(CUSTOM_PREFS_KEY, {
          fontFamily: document.getElementById("ecoFontSel").value,
          animMs: Number(document.getElementById("ecoAnimSpeedSel").value || 120),
          tileColors: tc,
        });
        applySavedVisualPrefs();
        B() && B().showBanner("🎨 已保存并应用个性化外观设置！", false);
      };
      document.getElementById("ecoResetStyleBtn").onclick = () => {
        localStorage.removeItem(CUSTOM_PREFS_KEY);
        document.body.style.backgroundColor = "";
        applySavedVisualPrefs();
        B() && B().showBanner("已恢复默认字体与配色。", false);
      };
    }

    // Embeddable Widget Code Generator inside #shareModal
    const shareModal = document.getElementById("shareModal");
    if (shareModal && !document.getElementById("ecoEmbedBox")) {
      const dialog = shareModal.querySelector(".modal-dialog");
      const ebox = document.createElement("div");
      ebox.id = "ecoEmbedBox";
      ebox.style.cssText = "margin-top:8px;padding:9px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;";
      const origin = location.origin.startsWith("http") ? location.origin : "https://2048arena.app";
      const code = `<iframe src="${origin}/embed?mode=classic" width="420" height="540" style="border:0;border-radius:14px;" loading="lazy"></iframe>`;
      ebox.innerHTML = `
        <strong style="font-size:12px;">🌐 嵌入其他网站（支持经典 / 每日 / 种子模式）</strong>
        <input class="lb-input" id="ecoEmbedCodeIn" type="text" readonly value="${esc(code)}" style="font-family:ui-monospace,monospace;font-size:11px;" />
        <button class="btn-sec" id="ecoCopyEmbedBtn" type="button" style="padding:4px 9px;font-size:11.5px;align-self:flex-end;">复制 iframe 嵌入代码</button>
      `;
      dialog.appendChild(ebox);
      document.getElementById("ecoCopyEmbedBtn").onclick = () => {
        const val = document.getElementById("ecoEmbedCodeIn").value;
        navigator.clipboard?.writeText(val).catch(() => {});
        B() && B().showBanner("🌐 已复制网站嵌入 iframe 代码！", false);
      };
    }
  }

  function injectHomeAndGameShortcuts() {
    // Inject 3 high-value unified entry chips on Home Lobby (Pure Classic Zen, Academy & Wiki, Tournaments/Clubs)
    const homeHero = document.getElementById("homeHeroCard") || document.querySelector(".home-hero-actions") || document.querySelector(".home-quick-row");
    if (homeHero && !document.getElementById("ecoHomeQuickBar")) {
      const bar = document.createElement("div");
      bar.id = "ecoHomeQuickBar";
      bar.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;";
      bar.innerHTML = `
        <button class="btn-sec" id="ecoPureClassicBtn" type="button" style="flex:1 1 110px;padding:7px 9px;font-size:12px;">✨ 纯粹经典·沉浸</button>
        <button class="btn-sec" id="ecoOpenAcademyBtn" type="button" style="flex:1 1 110px;padding:7px 9px;font-size:12px;">🎓 残局训练&百科</button>
        <button class="btn-sec" id="ecoOpenTournBtn" type="button" style="flex:1 1 110px;padding:7px 9px;font-size:12px;">🏆 锦标赛&异步赛</button>
      `;
      homeHero.appendChild(bar);
      document.getElementById("ecoPureClassicBtn").onclick = () => {
        const b = B();
        if (b && typeof b.enterPureClassic === "function") b.enterPureClassic();
      };
      document.getElementById("ecoOpenAcademyBtn").onclick = () => openAcademyModal("acadTabEndgames");
      document.getElementById("ecoOpenTournBtn").onclick = () => {
        const b = B();
        if (!b) return;
        b.openModal("pvpModal");
        setTimeout(() => document.getElementById("pvpSubTabTourn")?.click(), 60);
      };
    }
  }

  // Handle shareable deep-links (?tournament=..., ?creator=..., ?exp=..., ?classic=1)
  function handleEcoDeepLinks() {
    const b = B();
    if (!b) return;
    const qs = new URLSearchParams(location.search);
    if (qs.get("classic") === "1" || qs.get("zen") === "1") {
      setTimeout(() => b.enterPureClassic && b.enterPureClassic(), 350);
    } else if (qs.get("tournament")) {
      const tid = qs.get("tournament");
      setTimeout(async () => {
        b.openModal("pvpModal");
        document.getElementById("pvpSubTabTourn")?.click();
        const r = await b.apiFetch(`/api/tournaments?id=${encodeURIComponent(tid)}`).then((x) => x.json()).catch(() => null);
        if (r && r.tournament) renderTournamentsList([r.tournament]);
      }, 400);
    } else if (qs.get("creator")) {
      setTimeout(() => openCreatorModal(qs.get("creator")), 450);
    } else if (qs.get("exp")) {
      setTimeout(() => {
        b.openModal("aiLabModal");
        setTimeout(() => document.getElementById("labTabDuel")?.click(), 120);
      }, 450);
    }
  }

  function init() {
    applySavedVisualPrefs();
    enhanceAiLabModal();
    enhancePvpAndLeaderboardModals();
    enhanceStatsAndMilestones();
    enhanceFriendsWithClubsAndFollows();
    enhanceEditorAndWorkshop();
    ensureAcademyAndCreatorModals();
    injectHomeAndGameShortcuts();
    handleEcoDeepLinks();
  }

  root.Game2048Ecosystem = {
    init,
    onRunFinished,
    onPlayerMoved,
    openAcademyModal,
    openCreatorModal,
    renderDeepAnalyticsPanel,
    runPlayerCompareUI,
    applySavedVisualPrefs,
  };
})(typeof window !== "undefined" ? window : globalThis);
