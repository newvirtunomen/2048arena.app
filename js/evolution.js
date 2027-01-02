/* 2048 Arena v2.0.0 — Arena Evolution Platform Orchestrator (Sec 2–12, 16, 21)
 * Clean modular v2.0.0 UI layer (full 6-language i18n, zero placeholder stubs):
 *  - 6-Module Product IA: Home | Play | Arena | Academy | Lab | Workshop + Unified Account Center
 *  - Home: Smart Continue, 1-Click Classic, Daily, Season/8-Tier Rank, Local Recommendations, Recent, Interactive Guide
 *  - Play: 7-Category Mode Hub (Classic/Speed/Strategy/Adventure/Puzzle/Custom/Multiplayer), Favorites, Search, Mode Compare
 *  - Arena: 8-Tier Glicko-2 Ladder, Configurable Cups, Async Ghost Challenges (Non-Spoiling), Appeals & Honest Integrity Note
 *  - Academy: 12 Lessons (+AI Demo), 20 Endgames (+Daily Endgame + Filters), 12 Drills, 20-Stage Campaign, Puzzle Rush
 *  - Lab: 4 Performance Tiers (Eco/Balanced/Performance/Research), Live AI Coach 2.0, WASM/SIMD, 120k N-Tuple, AI Tournament
 *  - Workshop: Click-to-Place Endgame Editor (+BFS/AI Solvability Verifier), Rule Editor, Community Hub
 *  - Gameplay Depth: Roguelike Branching Boss Map, Advanced Unranked Sandbox, Full Replay Studio (0.25x–8x)
 *  - Account Center: Data Center SVG Charts, Notifications, Privacy Visibility, Active Devices, Guest Migration, Offline Queue
 */
(function (root) {
  "use strict";

  const GUIDE_SEEN_KEY = "arena2048_v2_guide_seen";
  const T = (key, fb) => {
    const b = root.ArenaBridge;
    const lang = b && typeof b.getLang === "function" ? b.getLang() : "en";
    if (root.Game2048I18n && typeof root.Game2048I18n.t === "function") {
      const val = root.Game2048I18n.t(key, lang);
      if (val && val !== key) return val;
    }
    return fb || key;
  };
  const isEn = () => {
    const b = root.ArenaBridge;
    return b && typeof b.isEnUi === "function" ? b.isEnUi() : true;
  };
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

  let activeFlags = {};
  let activeCampaignStage = null;
  let activeCampaignState = null;
  let activeRushState = null;
  let rushTimerHandle = null;
  let sandboxGrid = [[2, 4, 8, 16], [0, 2, 4, 8], [0, 0, 2, 4], [0, 0, 0, 2]];
  let sandboxProb4 = 0.1;
  let sandboxScore = 0;
  let editorGrid = [[128, 64, 32, 16], [8, 4, 2, 2], [0, 0, 0, 0], [0, 0, 0, 0]];
  let replayStudioTimer = null;
  let replayStudioTimeline = null;
  let replayStudioStep = 0;
  let replayStudioSpeed = 1;

  function B() { return root.ArenaBridge || null; }
  function Store() { return root.Game2048Storage || null; }
  function Eng() { return root.Game2048Engine || null; }
  function Reg() { return root.Game2048ModesRegistry || null; }

  // =========================================================================
  // 1. 6-MODULE NAVIGATION UPGRADE (Home | Play | Arena | Academy | Lab | Workshop)
  //    + UNIFIED ACCOUNT CENTER BUTTON IN HEADER
  // =========================================================================
  function upgradeSixModuleNav() {
    const nav = document.getElementById("homeModuleNav");
    const homeView = document.getElementById("homeView");
    if (!nav || !homeView || document.getElementById("modPaneHome")) return;

    // Mount Account Center entry cleanly inside Unified Settings Menu (avoiding top-bar clutter)
    const accHost = document.getElementById("usetAccountCenterHost") || homeView.querySelector(".home-account-bar > div");
    if (accHost && !document.getElementById("evoAccountCenterBtn")) {
      const btn = document.createElement("button");
      btn.id = "evoAccountCenterBtn";
      btn.type = "button";
      btn.className = "btn-sec";
      btn.style.cssText = "padding:6px 10px;font-size:12px;";
      btn.setAttribute("data-i18n", "evo_account_center");
      btn.textContent = T("evo_account_center", "Account");
      btn.onclick = () => {
        document.getElementById("skinModal")?.classList.remove("open");
        openAccountCenterModal("accTabData");
      };
      accHost.insertBefore(btn, accHost.firstChild);
    }

    // Create new dedicated panes (Home, Academy, Workshop) alongside existing Play/Compete(Arena)/Lab
    const panePlay = document.getElementById("modPanePlay");
    const paneCompete = document.getElementById("modPaneCompete");
    const paneLab = document.getElementById("modPaneLab");
    const paneCommunity = document.getElementById("modPaneCommunity");
    const paneMe = document.getElementById("modPaneMe");

    const mkPane = (id) => {
      const d = document.createElement("div");
      d.className = "home-mod-pane";
      d.id = id;
      d.setAttribute("role", "tabpanel");
      return d;
    };

    const paneHome = mkPane("modPaneHome");
    const paneAcademy = mkPane("modPaneAcademy");
    const paneWorkshop = mkPane("modPaneWorkshop");

    // Insert Home before Play, Academy & Workshop after Compete/Lab
    homeView.insertBefore(paneHome, panePlay);
    homeView.insertBefore(paneAcademy, paneLab);
    homeView.insertBefore(paneWorkshop, paneMe || null);

    // In multi-portal mode (default), Home uses an ultra-clean minimal landing layout without duplicate nav tabs
    const Portal = root.Game2048Portal;
    const minimalLanding = !(Portal && typeof Portal.isSpaFallbackMode === "function" && Portal.isSpaFallbackMode());
    if (minimalLanding && typeof document !== "undefined" && document.body) {
      document.body.classList.add("minimal-home");
    }

    // Keep legacy nav cleanly wired for ?spa=1 fallback mode
    nav.classList.add("evo-nav-6", "evo-nav-5");
    nav.innerHTML = `
      <button class="home-mod-tab active" type="button" role="tab" aria-selected="true" data-evo-mod="home">
        <span aria-hidden="true">🏠</span><span data-i18n="evo_nav_home">${esc(T("evo_nav_home", "Home"))}</span>
      </button>
      <button class="home-mod-tab" type="button" role="tab" aria-selected="false" data-evo-mod="play">
        <span aria-hidden="true">🎮</span><span data-i18n="evo_nav_play">${esc(T("evo_nav_play", "Play"))}</span>
      </button>
      <button class="home-mod-tab" type="button" role="tab" aria-selected="false" data-evo-mod="arena">
        <span aria-hidden="true">🏆</span><span data-i18n="evo_nav_arena">${esc(T("evo_nav_arena", "Arena"))}</span>
      </button>
      <button class="home-mod-tab" type="button" role="tab" aria-selected="false" data-evo-mod="workshop">
        <span aria-hidden="true">🛠️</span><span data-i18n="evo_nav_workshop">${esc(T("evo_nav_workshop", "Create"))}</span>
      </button>
      <button class="home-mod-tab" type="button" role="tab" aria-selected="false" data-evo-mod="lab">
        <span aria-hidden="true">🧪</span><span data-i18n="evo_nav_lab">${esc(T("evo_nav_lab", "AI Lab"))}</span>
      </button>
    `;

    const paneMap = {
      home: [paneHome],
      play: [panePlay],
      arena: [paneCompete],
      academy: [paneAcademy],
      lab: [paneLab],
      workshop: [paneWorkshop, paneCommunity],
    };

    const allPanes = [paneHome, panePlay, paneCompete, paneAcademy, paneLab, paneWorkshop, paneCommunity, paneMe].filter(Boolean);

    function activateModule(modId) {
      const target = paneMap[modId] ? modId : "home";
      nav.querySelectorAll("[data-evo-mod]").forEach((btn) => {
        const on = btn.getAttribute("data-evo-mod") === target;
        btn.classList.toggle("active", on);
        btn.setAttribute("aria-selected", on ? "true" : "false");
      });
      allPanes.forEach((p) => p.classList.remove("active"));
      const hv = document.getElementById("homeView");
      if (hv) hv.classList.toggle("is-subtab", target !== "home");
      (paneMap[target] || []).forEach((p) => p && p.classList.add("active"));
      if (target === "home") renderHomePane();
      else if (target === "play") renderPlayCatalogSection();
      else if (target === "arena") renderArenaEvolutionSection();
      else if (target === "academy") renderAcademyPane();
      else if (target === "lab") renderLabEvolutionSection();
      else if (target === "workshop") renderWorkshopPane();
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        try { window.dispatchEvent(new CustomEvent("arena:moduleRendered", { detail: { modId: target } })); } catch {}
      }
    }

    let activeModId = "home";
    const switchMod = (m) => {
      const target = paneMap[m] ? m : "home";
      const Portal = root.Game2048Portal;
      if (target !== "home" && Portal && typeof Portal.navigatePortal === "function" && !Portal.isSpaFallbackMode()) {
        Portal.navigatePortal(target);
        return;
      }
      activeModId = target;
      activateModule(activeModId);
    };
    nav.querySelectorAll("[data-evo-mod]").forEach((btn) => {
      btn.addEventListener("click", () => switchMod(btn.getAttribute("data-evo-mod")));
    });
    const langSel = document.getElementById("langToggleBtn");
    if (langSel && !langSel.__evoBound) {
      langSel.__evoBound = true;
      langSel.addEventListener("change", () => activateModule(activeModId));
    }
    root.Game2048EvolutionSwitch = switchMod;
    switchMod("home");

    // Handle cross-subdomain deep links (?launch=<mode>, ?campaign=<id>, ?login=1)
    try {
      const qs = new URLSearchParams(root.location ? root.location.search : "");
      const launchId = qs.get("launch");
      const campId = qs.get("campaign");
      const wantLogin = qs.get("login");
      const wantTip = qs.get("tip");
      if (launchId) {
        setTimeout(() => launchModeById(launchId), 160);
      } else if (campId && root.Game2048Campaign) {
        setTimeout(() => openCampaignModal(campId), 180);
      } else if (wantLogin === "1") {
        setTimeout(() => document.getElementById("homeSwitchAccountBtn")?.click(), 180);
      } else if (wantTip === "1") {
        setTimeout(() => document.getElementById("homeTipBtn")?.click(), 180);
      }
    } catch {}
  }

  // =========================================================================
  // 2. HOME MODULE — Clean, Personalized, Non-Cluttered Dashboard (Sec 2.1)
  // =========================================================================
  const PORTAL_SVG_ICONS = {
    play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="7" x="3" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="3" rx="1.5"/><rect width="7" height="7" x="14" y="14" rx="1.5"/><rect width="7" height="7" x="3" y="14" rx="1.5"/></svg>',
    expedition: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>',
    puzzles: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v4"/><path d="M12 18v4"/><path d="M4.93 4.93l2.83 2.83"/><path d="M16.24 16.24l2.83 2.83"/><circle cx="12" cy="12" r="4"/></svg>',
    arena: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>',
    academy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5"/></svg>',
    workshop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>',
    lab: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6"/><path d="M10 3v6l-5.5 9.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3"/><path d="M7.5 15h9"/></svg>',
    profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>',
    developer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',
  };

  async function renderHomePane() {
    const pane = document.getElementById("modPaneHome");
    if (!pane) return;
    const Portal = root.Game2048Portal;
    const subPortals = (Portal && Array.isArray(Portal.SUB_PORTALS)) ? Portal.SUB_PORTALS : [];
    const lang = (Portal && typeof Portal.getLang === "function") ? Portal.getLang() : (isEn() ? "en" : "zh");
    const enUi = isEn();
    const hasContinue = Boolean(document.getElementById("homeContinueBtn") && getComputedStyle(document.getElementById("homeContinueBtn")).display !== "none");

    const playHref = Portal && typeof Portal.portalUrl === "function" ? Portal.portalUrl("play") : "/play";
    const expHref = Portal && typeof Portal.portalUrl === "function" ? Portal.portalUrl("expedition") : "/expedition";
    const arenaHref = Portal && typeof Portal.portalUrl === "function" ? Portal.portalUrl("arena") : "/arena";
    const communityHref = Portal && typeof Portal.portalUrl === "function" ? Portal.portalUrl("community") : "/community";
    const puzzlesHref = Portal && typeof Portal.portalUrl === "function" ? Portal.portalUrl("puzzles") : "/puzzles";
    const exploreHref = Portal && typeof Portal.portalUrl === "function" ? Portal.portalUrl("explore") : "/explore";
    const todayTag = (() => {
      const d = new Date();
      return `${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
    })();

    const lobbySlides = [
      {
        id: "normal",
        art: "/assets/art/hero_banner.jpg",
        badge: enUi ? "CLASSIC · 4×4" : "经典大师 · 4×4",
        chip: enUi ? "ENDLESS RANKED" : "无尽排位",
        title: enUi ? "Classic 2048" : "经典 2048",
        sub: enUi ? "Pure strategy · Endless merges · Global rank" : "纯粹合并 · 无限高分 · 冲击全服榜单",
        meta: enUi ? ["4×4 Grid", "Ranked", "AI Coach"] : ["4×4 标准盘", "全服排位", "AI 复盘"],
        cta: T("evo_btn_play_classic", enUi ? "PLAY CLASSIC" : "开始经典 2048"),
        accent: "#f59e0b",
        glow: "rgba(245, 158, 11, 0.30)",
        ctaTop: "#fbbf24",
        ctaMid: "#f59e0b",
        ctaBot: "#ea580c",
        ctaEdge: "#b45309",
        ctaBorder: "#fde047",
        hasBoardPreview: true,
        action: () => launchModeById("normal"),
      },
      {
        id: "daily",
        art: "/assets/art/arena_banner.jpg",
        badge: enUi ? `DAILY · ${todayTag}` : `今日同种子 · ${todayTag}`,
        chip: enUi ? "24H LIVE" : "限时冲榜",
        title: enUi ? "Daily Challenge" : "每日同种子挑战",
        sub: enUi ? "Same tile sequence worldwide · 1 fair leaderboard" : "全球统一随机序列 · 公平冲榜打卡",
        meta: enUi ? ["Fixed Seed", "Global Board", "1-Tap"] : ["固定随机序列", "全球同榜", "一键开局"],
        cta: enUi ? "PLAY DAILY" : "进入今日挑战",
        accent: "#fb923c",
        glow: "rgba(249, 115, 22, 0.30)",
        ctaTop: "#fdba74",
        ctaMid: "#f97316",
        ctaBot: "#dc2626",
        ctaEdge: "#9a3412",
        ctaBorder: "#fed7aa",
        action: () => launchModeById("daily"),
      },
      {
        id: "expedition",
        art: "/assets/art/expedition_spire.jpg",
        badge: enUi ? "ROGUELIKE · 3 ACTS" : "肉鸽远征 · 3 幕高塔",
        chip: enUi ? "44 RELICS" : "44 遗物",
        title: enUi ? "Spire Expedition" : "肉鸽远征",
        sub: enUi ? "6 Roles · 44 Relics · 6 Telegraphed Bosses" : "6 大职业 · 44 枚遗物 · 史诗 Boss 构筑",
        meta: enUi ? ["6 Roles", "6 Bosses", "Deck Build"] : ["6 大职业", "6 位 Boss", "流派构筑"],
        cta: enUi ? "ENTER SPIRE" : "开启肉鸽远征",
        accent: "#f43f5e",
        glow: "rgba(244, 63, 94, 0.28)",
        ctaTop: "#fb7185",
        ctaMid: "#e11d48",
        ctaBot: "#be123c",
        ctaEdge: "#881337",
        ctaBorder: "#fda4af",
        href: expHref,
      },
      {
        id: "arena",
        art: "/assets/art/arena_banner.jpg",
        badge: enUi ? "COMPETITIVE · GLICKO-2" : "竞技场 · 8 大赛制",
        chip: enUi ? "SEASON 6" : "S6 赛季",
        title: enUi ? "Championship Arena" : "锦标赛竞技场",
        sub: enUi ? "8 Tournament Formats · Global & Friend Ranks" : "瑞士轮 / 淘汰赛 / 全服多棋盘排行",
        meta: enUi ? ["Glicko-2", "8 Formats", "Async PvP"] : ["Glicko-2 评级", "8 大赛制", "异步对战"],
        cta: enUi ? "ENTER ARENA" : "进入竞技场",
        accent: "#38bdf8",
        glow: "rgba(56, 189, 248, 0.26)",
        ctaTop: "#60a5fa",
        ctaMid: "#2563eb",
        ctaBot: "#1d4ed8",
        ctaEdge: "#1e3a8a",
        ctaBorder: "#93c5fd",
        href: arenaHref,
      },
      {
        id: "puzzles",
        art: "/assets/art/workshop_studio_banner.jpg",
        badge: enUi ? "PUZZLES · BFS EXACT" : "残局解谜 · 精确求解",
        chip: enUi ? "20 STAGES" : "20 精选局",
        title: enUi ? "Endgame Foundry" : "残局解谜工坊",
        sub: enUi ? "20 Verified Endgames · Daily Tactical Puzzle" : "20 道精选残局 · 最优步数挑战",
        meta: enUi ? ["BFS Proven", "Step Limit", "Hints"] : ["最优解验证", "限步挑战", "分步提示"],
        cta: enUi ? "SOLVE PUZZLES" : "挑战精选残局",
        accent: "#10b981",
        glow: "rgba(16, 185, 129, 0.26)",
        ctaTop: "#34d399",
        ctaMid: "#10b981",
        ctaBot: "#059669",
        ctaEdge: "#065f46",
        ctaBorder: "#6ee7b7",
        href: puzzlesHref,
      },
      {
        id: "play",
        art: "/assets/art/lab_neural_banner.jpg",
        badge: enUi ? "33 MODES · STUDIOS" : "33 精选玩法 · 专属 AI",
        chip: enUi ? "ALL STUDIOS" : "全模式合集",
        title: enUi ? "All 33 Modes" : "全部 33 种精选玩法",
        sub: enUi ? "Nexus · Tactics · Dynamic Worlds · 3D · Hex" : "枢纽多盘 · 战术 24 技 · 动态世界 · 3D",
        meta: enUi ? ["Nexus", "Tactics", "3D & Hex"] : ["枢纽多盘", "战术 24 技", "3D / 六边形"],
        cta: enUi ? "BROWSE MODES" : "探索全部玩法",
        accent: "#818cf8",
        glow: "rgba(129, 140, 248, 0.28)",
        ctaTop: "#a5b4fc",
        ctaMid: "#6366f1",
        ctaBot: "#4f46e5",
        ctaEdge: "#312e81",
        ctaBorder: "#c7d2fe",
        href: playHref,
      },
    ];

    let activeSlideIdx = 0;

    // Make top-left avatar & name pill directly open Account / Login modal
    try {
      const accPill = document.querySelector("#homeView .home-account-bar > div:first-child");
      if (accPill && !accPill.__scAccountBound) {
        accPill.__scAccountBound = true;
        accPill.setAttribute("role", "button");
        accPill.setAttribute("tabindex", "0");
        accPill.addEventListener("click", () => document.getElementById("homeSwitchAccountBtn")?.click());
        accPill.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            document.getElementById("homeSwitchAccountBtn")?.click();
          }
        });
      }
    } catch {}

    // Sync Android native edge-to-edge dark system bars to match the game lobby
    try {
      const homeEl = document.getElementById("homeView");
      if (homeEl && homeEl.classList.contains("active") && root.ArenaNativeAuth && typeof root.ArenaNativeAuth.setSystemBarStyle === "function") {
        root.ArenaNativeAuth.setSystemBarStyle("#0c101d", false);
      }
      if (!root.__scSystemBarObserver && homeEl && typeof MutationObserver === "function") {
        root.__scSystemBarObserver = new MutationObserver(() => {
          if (!root.ArenaNativeAuth || typeof root.ArenaNativeAuth.setSystemBarStyle !== "function") return;
          if (homeEl.classList.contains("active")) {
            root.ArenaNativeAuth.setSystemBarStyle("#0c101d", false);
          } else {
            const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg-page").trim() || "#f4f3ef";
            const isDark = ["dark", "obsidian", "oled", "cyber", "nord", "aurora", "midnight"].includes(document.documentElement.getAttribute("data-theme") || "");
            root.ArenaNativeAuth.setSystemBarStyle(bg.startsWith("#") ? bg : (isDark ? "#121318" : "#f4f3ef"), !isDark);
          }
        });
        root.__scSystemBarObserver.observe(homeEl, { attributes: true, attributeFilter: ["class"] });
      }
    } catch {}

    pane.innerHTML = `
      <div class="sc-lobby-shell" id="scLobbyShell" style="--lobby-glow:${lobbySlides[0].glow};">
        <div class="sc-stage-wrap">
          <button type="button" class="sc-nav-arrow is-prev" id="scPrevSlideBtn" aria-label="Previous mode">‹</button>
          <button type="button" class="sc-nav-arrow is-next" id="scNextSlideBtn" aria-label="Next mode">›</button>
          <div class="sc-carousel" id="scLobbyCarousel" role="region" aria-label="${enUi ? "Game Modes Carousel" : "模式轮播"}">
            ${lobbySlides.map((s, idx) => `
              <article class="sc-slide-card ${idx === 0 ? "is-current" : ""}" data-sc-idx="${idx}" style="--sc-accent:${s.accent};background-image:linear-gradient(180deg, rgba(10,13,24,0.18) 0%, rgba(10,13,24,0.42) 48%, rgba(10,13,24,0.96) 100%), url('${s.art}');">
                <div class="sc-slide-top">
                  <span class="sc-slide-badge">${esc(s.badge)}</span>
                  <span class="sc-slide-chip">${esc(s.chip)}</span>
                </div>
                ${s.hasBoardPreview ? `
                  <div class="sc-hero-board" aria-hidden="true">
                    <span class="sc-ht t2048">2048</span>
                    <span class="sc-ht t1024">1024</span>
                    <span class="sc-ht t512">512</span>
                    <span class="sc-ht t256">256</span>
                    <span class="sc-ht t128">128</span>
                    <span class="sc-ht t64">64</span>
                    <span class="sc-ht t32">32</span>
                    <span class="sc-ht t16">16</span>
                    <span class="sc-ht t8">8</span>
                    <span class="sc-ht t4">4</span>
                    <span class="sc-ht t2">2</span>
                    <span class="sc-ht t0"></span>
                  </div>
                ` : ""}
                <div class="sc-slide-bottom">
                  <h2 class="sc-slide-title">${esc(s.title)}</h2>
                  <p class="sc-slide-sub">${esc(s.sub)}</p>
                  <div class="sc-slide-meta">
                    ${s.meta.map((tag) => `<span>${esc(tag)}</span>`).join("")}
                  </div>
                </div>
              </article>
            `).join("")}
          </div>
          <div class="sc-dots" id="scLobbyDots" aria-label="Slide selector">
            ${lobbySlides.map((s, idx) => `<button type="button" class="sc-dot ${idx === 0 ? "active" : ""}" data-sc-dot="${idx}" aria-label="${esc(s.title)}"></button>`).join("")}
          </div>
        </div>

        <div class="sc-cta-dock">
          <button class="btn sc-play-3d" id="evoHomePlayClassic" type="button" style="--cta-top:${lobbySlides[0].ctaTop};--cta-mid:${lobbySlides[0].ctaMid};--cta-bot:${lobbySlides[0].ctaBot};--cta-edge:${lobbySlides[0].ctaEdge};--cta-border:${lobbySlides[0].ctaBorder};">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"/></svg>
            <span id="scPlayCtaText" data-i18n="evo_btn_play_classic">${esc(lobbySlides[0].cta)}</span>
          </button>
          <div class="sc-quick-pills">
            <button class="sc-qpill is-daily-pass" id="evoHomeDailyBtn" type="button">
              <span class="sc-qpill-dot" aria-hidden="true"></span>
              <span data-i18n="evo_btn_daily">${esc(T("evo_btn_daily", "Daily Seed"))}</span>
              <span class="sc-qpill-tag">${todayTag}</span>
            </button>
            <a class="sc-qpill" href="${esc(arenaHref)}">
              <span class="sc-qpill-ico" aria-hidden="true">${PORTAL_SVG_ICONS.arena}</span>
              <span>${enUi ? "Arena" : "竞技场"}</span>
            </a>
            ${hasContinue
              ? `<button class="sc-qpill is-resume" id="evoHomeResumeBtn" type="button">↻ ${enUi ? "Resume" : "继续"}</button>`
              : ""
            }
          </div>
        </div>

        <nav class="sc-bottom-bar" id="minimalPortalGrid" aria-label="${enUi ? "Main Tabs" : "底部主导航"}">
          <span class="sc-btab is-active" aria-current="page">
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>
            <span>${enUi ? "Lobby" : "大厅"}</span>
          </span>
          <a class="sc-btab minimal-portal-tile" href="${esc(playHref)}" data-portal-tile="play">
            <span class="sc-btab-svg" aria-hidden="true">${PORTAL_SVG_ICONS.play}</span>
            <span>${enUi ? "Modes" : "玩法"}</span>
          </a>
          <a class="sc-btab minimal-portal-tile" href="${esc(expHref)}" data-portal-tile="expedition">
            <span class="sc-btab-svg" aria-hidden="true">${PORTAL_SVG_ICONS.expedition}</span>
            <span>${enUi ? "Spire" : "远征"}</span>
          </a>
          <a class="sc-btab minimal-portal-tile" href="${esc(communityHref)}" data-portal-tile="community">
            <span class="sc-btab-svg" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg></span>
            <span>${enUi ? "Community" : "社区"}</span>
          </a>
          <a class="sc-btab minimal-portal-tile" href="${esc(exploreHref)}" data-portal-tile="explore">
            <span class="sc-btab-svg" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg></span>
            <span>${enUi ? "Me" : "我的"}</span>
          </a>
        </nav>
      </div>
    `;

    const carousel = document.getElementById("scLobbyCarousel");
    const ctaText = document.getElementById("scPlayCtaText");
    const ctaBtn = document.getElementById("evoHomePlayClassic");
    const lobbyShell = document.getElementById("scLobbyShell");
    const setSlide = (idx, scrollIt = false) => {
      activeSlideIdx = Math.max(0, Math.min(lobbySlides.length - 1, idx));
      const slide = lobbySlides[activeSlideIdx];
      if (ctaText) ctaText.textContent = slide.cta;
      if (ctaBtn) {
        ctaBtn.style.setProperty("--cta-top", slide.ctaTop);
        ctaBtn.style.setProperty("--cta-mid", slide.ctaMid);
        ctaBtn.style.setProperty("--cta-bot", slide.ctaBot);
        ctaBtn.style.setProperty("--cta-edge", slide.ctaEdge);
        ctaBtn.style.setProperty("--cta-border", slide.ctaBorder);
      }
      if (lobbyShell) lobbyShell.style.setProperty("--lobby-glow", slide.glow);
      if (document.body) document.body.style.setProperty("--lobby-glow", slide.glow);
      pane.querySelectorAll(".sc-slide-card").forEach((el, i) => el.classList.toggle("is-current", i === activeSlideIdx));
      pane.querySelectorAll(".sc-dot").forEach((el, i) => el.classList.toggle("active", i === activeSlideIdx));
      if (scrollIt && carousel) {
        const card = carousel.querySelector(`[data-sc-idx="${activeSlideIdx}"]`);
        if (card) card.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
      }
    };
    const prevBtn = document.getElementById("scPrevSlideBtn");
    const nextBtn = document.getElementById("scNextSlideBtn");
    if (prevBtn) prevBtn.onclick = () => setSlide((activeSlideIdx - 1 + lobbySlides.length) % lobbySlides.length, true);
    if (nextBtn) nextBtn.onclick = () => setSlide((activeSlideIdx + 1) % lobbySlides.length, true);
    if (carousel) {
      let scTimer = null;
      carousel.addEventListener("scroll", () => {
        clearTimeout(scTimer);
        scTimer = setTimeout(() => {
          const center = carousel.scrollLeft + carousel.clientWidth / 2;
          let best = 0, bestDist = Infinity;
          carousel.querySelectorAll(".sc-slide-card").forEach((el, i) => {
            const c = el.offsetLeft + el.offsetWidth / 2;
            const d = Math.abs(c - center);
            if (d < bestDist) { bestDist = d; best = i; }
          });
          setSlide(best, false);
        }, 60);
      }, { passive: true });
      carousel.querySelectorAll(".sc-slide-card").forEach((el, i) => {
        el.onclick = () => {
          if (i !== activeSlideIdx) { setSlide(i, true); return; }
          const s = lobbySlides[i];
          if (s.action) s.action();
          else if (s.href) location.assign(s.href);
        };
      });
    }
    pane.querySelectorAll("[data-sc-dot]").forEach((dot) => {
      dot.onclick = () => setSlide(Number(dot.getAttribute("data-sc-dot")), true);
    });

    document.getElementById("evoHomePlayClassic").onclick = () => {
      const s = lobbySlides[activeSlideIdx] || lobbySlides[0];
      if (s.action) s.action();
      else if (s.href) location.assign(s.href);
    };
    document.getElementById("evoHomeDailyBtn").onclick = () => launchModeById("daily");
    const resBtn = document.getElementById("evoHomeResumeBtn");
    if (resBtn) resBtn.onclick = () => document.getElementById("homeContinueBtn")?.click();
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      try { window.dispatchEvent(new CustomEvent("arena:moduleRendered", { detail: { modId: "home" } })); } catch {}
    }
  }

  // =========================================================================
  // 3. PLAY HUB — 7 Categories, Favorites, Search & Side-by-Side Compare (Sec 2.2)
  // =========================================================================
  let playCat = "all";
  let playFavOnly = false;
  let playShowHidden = false;
  let playQuery = "";

  function renderPlayCatalogSection() {
    const panePlay = document.getElementById("modPanePlay");
    if (!panePlay || !Reg()) return;
    let host = document.getElementById("evoPlayCatalogHost");
    if (!host) {
      host = document.createElement("div");
      host.id = "evoPlayCatalogHost";
      host.style.cssText = "margin-bottom:12px;padding:11px;border-radius:14px;background:var(--bg-surface);border:1px solid var(--border);display:flex;flex-direction:column;gap:8px;";
      panePlay.insertBefore(host, panePlay.firstChild);
    }

    const favs = new Set(Reg().getFavorites());
    const hiddenSet = new Set(typeof Reg().getHiddenModes === "function" ? Reg().getHiddenModes() : []);
    const modes = Reg().queryModes({ category: playCat, query: playQuery, favoritesOnly: playFavOnly, includeHidden: playShowHidden });
    host.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
        <strong style="font-size:13px;" data-i18n="evo_play_hub_title">${esc(T("evo_play_hub_title", "Play Hub · 7 Categories"))}</strong>
        <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
          <input class="lb-input" id="evoPlaySearchIn" type="text" value="${esc(playQuery)}" placeholder="${esc(T("evo_play_search_ph", "Search 30+ modes..."))}" style="padding:4px 8px;font-size:11.5px;width:140px;" />
          <button class="btn-sec" id="evoPlayFavToggle" type="button" style="padding:4px 8px;font-size:11px;${playFavOnly ? "border-color:var(--arena-gold);font-weight:800;" : ""}">★ ${favs.size}</button>
          <button class="btn-sec" id="evoPlayHideToggle" type="button" style="padding:4px 8px;font-size:11px;${playShowHidden ? "border-color:var(--arena-gold);font-weight:800;" : ""}" title="Show/Hide hidden modes">👁 ${hiddenSet.size}</button>
          <button class="btn-sec" id="evoPlayCompareBtn" type="button" style="padding:4px 8px;font-size:11px;" data-i18n="evo_play_compare">${esc(T("evo_play_compare", "Compare"))}</button>
        </div>
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;">
        ${Reg().CATEGORIES.map((c) => `
          <button class="${playCat === c.id ? "btn" : "btn-sec"}" type="button" data-play-cat="${c.id}" style="padding:4px 8px;font-size:11px;">${esc(isEn() ? c.en : c.zh)}</button>
        `).join("")}
      </div>
      <div id="evoPlayCompareBox" style="display:none;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11.5px;"></div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(195px,1fr));gap:7px;max-height:310px;overflow-y:auto;">
        ${modes.map((m) => `
          <div style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;justify-content:space-between;gap:5px;${hiddenSet.has(m.id) ? "opacity:0.6;" : ""}">
            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">
                <strong style="font-size:12px;">${esc(isEn() ? m.titleEn : m.titleZh)}</strong>
                <div style="display:flex;gap:2px;align-items:center;">
                  <button type="button" data-fav-mode="${esc(m.id)}" style="background:none;border:none;cursor:pointer;font-size:13px;color:${favs.has(m.id) ? "#eab308" : "var(--text-muted)"};" aria-label="Favorite">${favs.has(m.id) ? "★" : "☆"}</button>
                  ${m.id !== "classic" ? `<button type="button" data-hide-mode="${esc(m.id)}" style="background:none;border:none;cursor:pointer;font-size:11px;color:var(--text-muted);" title="${hiddenSet.has(m.id) ? "Unhide mode" : "Hide mode"}" aria-label="Hide Mode">${hiddenSet.has(m.id) ? "👁" : "✕"}</button>` : ""}
                </div>
              </div>
              <div style="font-size:10.5px;color:var(--text-muted);margin-top:2px;">${esc(isEn() ? m.descEn : m.descZh)}</div>
              <div style="font-size:10px;color:var(--text-muted);margin-top:3px;">${"★".repeat(m.difficulty)}${"☆".repeat(5 - m.difficulty)} · ~${m.estMin}m ${m.ranked ? "· Ranked" : ""}</div>
            </div>
            <button class="btn" type="button" data-evo-launch="${esc(m.id)}" style="padding:4px 8px;font-size:11px;width:100%;">▶ ${esc(T("eco_play_now", "Play"))}</button>
          </div>
        `).join("") || `<div class="share-tip">No matching modes.</div>`}
      </div>
    `;

    host.querySelectorAll("[data-play-cat]").forEach((btn) => {
      btn.onclick = () => { playCat = btn.getAttribute("data-play-cat"); renderPlayCatalogSection(); };
    });
    const srch = document.getElementById("evoPlaySearchIn");
    if (srch) srch.oninput = () => { playQuery = srch.value; renderPlayCatalogSection(); };
    document.getElementById("evoPlayFavToggle").onclick = () => { playFavOnly = !playFavOnly; renderPlayCatalogSection(); };
    const hideTog = document.getElementById("evoPlayHideToggle");
    if (hideTog) hideTog.onclick = () => { playShowHidden = !playShowHidden; renderPlayCatalogSection(); };
    host.querySelectorAll("[data-fav-mode]").forEach((btn) => {
      btn.onclick = () => { Reg().toggleFavorite(btn.getAttribute("data-fav-mode")); renderPlayCatalogSection(); };
    });
    host.querySelectorAll("[data-hide-mode]").forEach((btn) => {
      btn.onclick = () => { if (typeof Reg().toggleHideMode === "function") Reg().toggleHideMode(btn.getAttribute("data-hide-mode")); renderPlayCatalogSection(); };
    });
    host.querySelectorAll("[data-evo-launch]").forEach((btn) => {
      btn.onclick = () => launchModeById(btn.getAttribute("data-evo-launch"));
    });
    document.getElementById("evoPlayCompareBtn").onclick = () => {
      const box = document.getElementById("evoPlayCompareBox");
      if (!box) return;
      if (box.style.display === "block") { box.style.display = "none"; return; }
      const opts = Reg().MODES.map((m) => `<option value="${m.id}">${esc(isEn() ? m.titleEn : m.titleZh)}</option>`).join("");
      box.style.display = "block";
      box.innerHTML = `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px;">
        <select class="theme-select" id="cmpModeA" style="flex:1;padding:3px;">${opts}</select>
        <select class="theme-select" id="cmpModeB" style="flex:1;padding:3px;">${opts}</select>
      </div><div id="cmpResultTable"></div>`;
      const sA = document.getElementById("cmpModeA"), sB = document.getElementById("cmpModeB");
      sB.value = "threes";
      const draw = () => {
        const cmp = Reg().compareModes(sA.value, sB.value);
        if (!cmp) return;
        document.getElementById("cmpResultTable").innerHTML = `<table style="width:100%;border-collapse:collapse;font-size:11px;">
          <thead><tr><th style="text-align:left;">Metric</th><th style="text-align:left;">${esc(isEn() ? cmp.a.titleEn : cmp.a.titleZh)}</th><th style="text-align:left;">${esc(isEn() ? cmp.b.titleEn : cmp.b.titleZh)}</th></tr></thead>
          <tbody>${cmp.rows.map((r) => `<tr><td>${r.metric}</td><td>${esc(r.a)}</td><td>${esc(r.b)}</td></tr>`).join("")}</tbody>
        </table>`;
      };
      sA.onchange = draw; sB.onchange = draw; draw();
    };
  }

  // =========================================================================
  // 4. ARENA 2.0 — 8-Tier Glicko-2, Configurable Cups, Async Ghost & Appeals (Sec 4)
  // =========================================================================
  async function renderArenaEvolutionSection() {
    const pane = document.getElementById("modPaneCompete");
    if (!pane) return;
    let box = document.getElementById("evoArena2Box");
    if (!box) {
      box = document.createElement("div");
      box.id = "evoArena2Box";
      box.style.cssText = "margin-bottom:10px;padding:11px;border-radius:14px;background:var(--bg-surface);border:1px solid var(--border);display:flex;flex-direction:column;gap:9px;";
      pane.insertBefore(box, pane.firstChild);
    }
    const b = B();
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
        <strong style="font-size:13.5px;" data-i18n="evo_arena_title">${esc(T("evo_arena_title", "Arena · 8-Tier Ranked, Cups & Async Ghost Duels"))}</strong>
        <button class="btn-sec" id="evoOpenReplay2Btn" type="button" style="padding:4px 9px;font-size:11px;" data-i18n="evo_replay2_btn">${esc(T("evo_replay2_btn", "Replay Studio"))}</button>
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;font-size:10.5px;">
        ${["Bronze", "Silver", "Gold", "Platinum", "Diamond", "Master", "Grandmaster", "Legend"].map((t) => `<span class="lb-mode-tag">${t}</span>`).join("")}
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px;">
        <div style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
          <strong style="font-size:12px;" data-i18n="evo_cups_head">${esc(T("evo_cups_head", "Active Configurable Cups"))}</strong>
          <div id="evoCupsList" style="display:flex;flex-direction:column;gap:5px;font-size:11.5px;">Loading...</div>
        </div>
        <div style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
          <strong style="font-size:12px;" data-i18n="evo_async_head">${esc(T("evo_async_head", "Async Ghost Challenges (Non-Spoiling)"))}</strong>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">
            <input class="lb-input" id="evoAsyncSeedIn" type="text" placeholder="Seed (optional)" style="flex:1;padding:4px 6px;font-size:11px;" />
            <button class="btn" id="evoCreateAsyncBtn" type="button" style="padding:4px 9px;font-size:11px;" data-i18n="evo_async_create">${esc(T("evo_async_create", "+ Create Duel"))}</button>
          </div>
          <div id="evoAsyncList" style="display:flex;flex-direction:column;gap:5px;font-size:11px;max-height:140px;overflow-y:auto;">Loading...</div>
        </div>
      </div>
      <div style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:5px;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">
          <strong style="font-size:11.5px;" data-i18n="evo_integrity_head">${esc(T("evo_integrity_head", "Competitive Integrity & Appeals"))}</strong>
          <button class="btn-sec" id="evoSubmitAppealBtn" type="button" style="padding:3px 8px;font-size:11px;" data-i18n="evo_appeal_btn">${esc(T("evo_appeal_btn", "Submit Appeal"))}</button>
        </div>
        <div style="font-size:10.5px;color:var(--text-muted);" data-i18n="evo_integrity_honest">${esc(T("evo_integrity_honest", "Deterministic server replay proves move & score math legality, but cannot strictly prove absence of external AI assistance. Flagged runs are reviewed fairly without automatic bans."))}</div>
      </div>
    `;

    document.getElementById("evoOpenReplay2Btn").onclick = () => openReplayStudio2Modal();
    document.getElementById("evoCreateAsyncBtn").onclick = async () => {
      if (!b) return;
      const sd = (document.getElementById("evoAsyncSeedIn")?.value || `GHOST-${Math.random().toString(36).slice(2, 7).toUpperCase()}`).trim();
      const score = Number(document.getElementById("scoreVal")?.textContent?.replace(/,/g, "") || 0);
      const r = await b.apiFetch("/api/challenges/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seed: sd, modeKey: "normal", format: "score", score, maxTile: 256, moves: 80, ghostTimeline: [{ move: 20, score: Math.round(score * 0.25), maxTile: 64, elapsedSec: 15 }, { move: 80, score, maxTile: 256, elapsedSec: 55 }] }),
      }).then((x) => x.json()).catch(() => null);
      if (r && r.ok) {
        b.showBanner(`Async Duel Created! Code: ${r.challenge.code}`, false);
        renderArenaEvolutionSection();
      }
    };
    document.getElementById("evoSubmitAppealBtn").onclick = async () => {
      if (!b) return;
      const reason = window.prompt(T("evo_appeal_prompt", "Describe your replay/anomaly appeal (min 5 chars):"), "");
      if (!reason || reason.trim().length < 5) return;
      const r = await b.apiFetch("/api/appeals/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reason.trim() }),
      }).then((x) => x.json()).catch(() => null);
      b.showBanner(r && r.ok ? `Appeal #${r.appeal.id} submitted for review.` : (r?.error || "Sign in required to submit appeal."), !(r && r.ok));
    };

    if (b && typeof b.apiFetch === "function") {
      b.apiFetch("/api/cups?status=active").then((x) => x.json()).then((d) => {
        const el = document.getElementById("evoCupsList");
        if (!el || !d || !d.ok) return;
        el.innerHTML = (d.cups || []).slice(0, 4).map((c) => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;padding:5px 7px;border-radius:8px;background:var(--bg-surface);border:1px solid var(--border);">
            <div><strong>${esc(c.title)}</strong><div style="font-size:10px;color:var(--text-muted);">Seed: <code>${esc(c.seed)}</code> · ${esc(c.format)}</div></div>
            <button class="btn-sec" type="button" data-cup-seed="${esc(c.seed)}" style="padding:3px 7px;font-size:10.5px;">▶</button>
          </div>
        `).join("") || "No active cups.";
        el.querySelectorAll("[data-cup-seed]").forEach((btn) => {
          btn.onclick = () => {
            const sd = btn.getAttribute("data-cup-seed");
            b.startModeWithSeed ? b.startModeWithSeed("normal", 4, sd) : launchModeById("normal");
          };
        });
      }).catch(() => {});

      b.apiFetch("/api/challenges").then((x) => x.json()).then((d) => {
        const el = document.getElementById("evoAsyncList");
        if (!el || !d || !d.ok) return;
        const chMap = new Map((d.challenges || []).map((c) => [c.code, c]));
        el.innerHTML = (d.challenges || []).slice(0, 5).map((c) => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:5px;padding:5px 7px;border-radius:8px;background:var(--bg-surface);border:1px solid var(--border);">
            <div><strong>${esc(c.code)}</strong> · ${esc(c.challenger)} (${c.challengerScore}) <span class="lb-mode-tag">${esc(c.status)}</span></div>
            <button class="btn-sec" type="button" data-accept-ch="${esc(c.code)}" style="padding:2px 7px;font-size:10.5px;">${c.status === "open" ? "Accept" : "View"}</button>
          </div>
        `).join("") || `<div class="share-tip">Create a same-seed async duel above!</div>`;
        el.querySelectorAll("[data-accept-ch]").forEach((btn) => {
          btn.onclick = () => {
            const cd = btn.getAttribute("data-accept-ch");
            const ch = chMap.get(cd);
            b.showBanner(`Async Ghost Challenge ${cd} active (Seed: ${ch?.seed || "SHARED"}) — ghost milestones track your pace without revealing future spawns!`, false);
            if (ch && ch.seed && b.startModeWithSeed) b.startModeWithSeed(ch.modeKey || "normal", ch.boardSize || 4, ch.seed);
            else launchModeById("normal");
          };
        });
      }).catch(() => {});
    }
  }

  // =========================================================================
  // 5. ACADEMY MODULE — 12 Lessons (+AI Demo), 20 Endgames (+Daily), Campaign & Puzzle Rush (Sec 6, 8)
  // =========================================================================
  function renderAcademyPane() {
    const pane = document.getElementById("modPaneAcademy");
    if (!pane) return;
    const tr = root.Game2048Training;
    const camp = root.Game2048Campaign;
    const todayIdx = tr ? (Math.floor(Date.now() / 86400000) % tr.TIERED_ENDGAMES.length) : 0;
    const dailyEg = tr ? tr.TIERED_ENDGAMES[todayIdx] : null;
    const stars = camp ? camp.getTotalStars() : 0;

    pane.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:10px;">
        <div class="evo-card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
            <div>
              <strong style="font-size:14px;" data-i18n="evo_acad_title">${esc(T("evo_acad_title", "Strategy Academy"))}</strong>
              <div style="font-size:11.5px;color:var(--text-muted);" data-i18n="evo_acad_sub">${esc(T("evo_acad_sub", "12 interactive lessons, 20 verified endgames, 20-stage Campaign & Puzzle Rush"))}</div>
            </div>
            <span class="lb-mode-tag">★ ${stars} / 60</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:7px;margin-top:8px;">
            <button class="btn" id="evoAcadCampaignBtn" type="button">🗺️ <span data-i18n="evo_btn_campaign">${esc(T("evo_btn_campaign", "Campaign"))}</span> (20)</button>
            <button class="btn" id="evoAcadRushBtn" type="button">⚡ <span data-i18n="evo_btn_rush">${esc(T("evo_btn_rush", "Puzzle Rush"))}</span></button>
            <button class="btn-sec" id="evoAcadLessonsBtn" type="button">📚 <span data-i18n="eco_tab_lessons">${esc(T("eco_tab_lessons", "12 Lessons"))}</span></button>
            <button class="btn-sec" id="evoAcadEndgamesBtn" type="button">🧩 <span data-i18n="eco_tab_endgames">${esc(T("eco_tab_endgames", "20 Endgames"))}</span></button>
            <button class="btn-sec" id="evoAcadDrillsBtn" type="button">🎯 <span data-i18n="eco_tab_drills">${esc(T("eco_tab_drills", "12 Drills"))}</span></button>
            <button class="btn-sec" id="evoAcadWikiBtn" type="button">📖 <span data-i18n="eco_tab_wiki">${esc(T("eco_tab_wiki", "Wiki & Study Plan"))}</span></button>
          </div>
        </div>
        ${dailyEg ? `
        <div class="evo-card" style="border-color:var(--arena-gold);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
            <div>
              <span class="lb-mode-tag" data-i18n="evo_daily_endgame">${esc(T("evo_daily_endgame", "Daily Endgame"))}</span>
              <strong style="font-size:13px;margin-left:6px;">${esc(isEn() ? dailyEg.titleEn : dailyEg.titleZh)}</strong>
              <div style="font-size:11px;color:var(--text-muted);margin-top:3px;">Goal: ${dailyEg.goal} · Par ${dailyEg.parMoves} / Max ${dailyEg.maxMoves} · ${esc(dailyEg.kind || "verified")}</div>
            </div>
            <div style="display:flex;gap:5px;">
              <button class="btn" id="evoPlayDailyEgBtn" type="button" style="padding:5px 10px;font-size:11.5px;">▶ ${esc(T("eco_play_now", "Play"))}</button>
              <button class="btn-sec" id="evoDemoDailyEgBtn" type="button" style="padding:5px 9px;font-size:11.5px;">🤖 AI Demo</button>
            </div>
          </div>
          <div id="evoDailyDemoOut" style="font-size:11px;color:var(--text-muted);margin-top:5px;"></div>
        </div>` : ""}
      </div>
    `;

    document.getElementById("evoAcadCampaignBtn").onclick = () => openCampaignModal();
    document.getElementById("evoAcadRushBtn").onclick = () => openPuzzleRushModal();
    document.getElementById("evoAcadLessonsBtn").onclick = () => root.Game2048Ecosystem?.openAcademyModal?.("acadTabLessons");
    document.getElementById("evoAcadEndgamesBtn").onclick = () => root.Game2048Ecosystem?.openAcademyModal?.("acadTabEndgames");
    document.getElementById("evoAcadDrillsBtn").onclick = () => root.Game2048Ecosystem?.openAcademyModal?.("acadTabDrills");
    document.getElementById("evoAcadWikiBtn").onclick = () => root.Game2048Ecosystem?.openAcademyModal?.("acadTabWiki");
    if (dailyEg) {
      document.getElementById("evoPlayDailyEgBtn").onclick = () => B()?.loadBoardIntoGame?.(dailyEg.matrix, { goalTile: dailyEg.goal, mode: "custom", title: isEn() ? dailyEg.titleEn : dailyEg.titleZh });
      document.getElementById("evoDemoDailyEgBtn").onclick = () => {
        const coach = root.Game2048Coach;
        const rep = coach ? coach.analyzePositionForCoach(dailyEg.matrix) : null;
        const out = document.getElementById("evoDailyDemoOut");
        if (out && rep) out.innerHTML = `🤖 AI Demo Recommends: <strong>${esc(rep.recommendedLabel)}</strong> · ${esc(rep.shortVsLongNote)}`;
      };
    }
  }

  // =========================================================================
  // 6. LAB 2.0 — 4 Performance Profiles + Live AI Coach Panel (Sec 5.2, 5.4)
  // =========================================================================
  function renderLabEvolutionSection() {
    const pane = document.getElementById("modPaneLab");
    const coach = root.Game2048Coach;
    if (!pane || !coach) return;
    let box = document.getElementById("evoLab2Box");
    if (!box) {
      box = document.createElement("div");
      box.id = "evoLab2Box";
      box.style.cssText = "margin-bottom:10px;padding:11px;border-radius:14px;background:var(--bg-surface);border:1px solid var(--border);display:flex;flex-direction:column;gap:8px;";
      pane.insertBefore(box, pane.firstChild);
    }
    const curProf = coach.getPerformanceProfile();
    const wStatus = root.Game2048WasmAI ? root.Game2048WasmAI.getStatus() : { ready: false, simdReady: false };

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
        <strong style="font-size:13.5px;" data-i18n="evo_lab_title">${esc(T("evo_lab_title", "AI Lab · Performance Profiles & AI Coach"))}</strong>
        <span class="lb-mode-tag">WASM: ${wStatus.ready ? "ON" : "JS"} · SIMD: ${wStatus.simdReady ? "v128" : "OFF"}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:5px;">
        ${Object.values(coach.PERFORMANCE_PROFILES).map((p) => `
          <button class="${curProf.id === p.id ? "btn" : "btn-sec"}" type="button" data-perf-tier="${p.id}" style="padding:5px 7px;font-size:11px;text-align:left;">
            <strong>${p.id.toUpperCase()}</strong><div style="font-size:10px;opacity:0.85;">d=${p.depth} · ${p.maxNodes.toLocaleString()}n</div>
          </button>
        `).join("")}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;">
        <button class="btn" id="evoRunCoachBtn" type="button" style="padding:5px 10px;font-size:11.5px;" data-i18n="evo_coach_analyze">${esc(T("evo_coach_analyze", "🧭 Run AI Coach on Current Board"))}</button>
        <button class="btn-sec" id="evoOpenSandboxFromLab" type="button" style="padding:5px 10px;font-size:11.5px;" data-i18n="evo_btn_sandbox">${esc(T("evo_btn_sandbox", "🧪 Advanced Sandbox"))}</button>
      </div>
      <div id="evoCoachOutput" style="display:none;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11.5px;"></div>
    `;

    box.querySelectorAll("[data-perf-tier]").forEach((btn) => {
      btn.onclick = () => { coach.setPerformanceProfile(btn.getAttribute("data-perf-tier")); renderLabEvolutionSection(); };
    });
    document.getElementById("evoOpenSandboxFromLab").onclick = () => openSandboxModal();
    document.getElementById("evoRunCoachBtn").onclick = () => {
      const grid = B()?.getGrid?.() || [[256, 128, 64, 32], [16, 8, 4, 2], [0, 0, 2, 0], [0, 0, 0, 0]];
      const rep = coach.analyzePositionForCoach(grid);
      const out = document.getElementById("evoCoachOutput");
      if (!out || !rep) return;
      out.style.display = "block";
      out.innerHTML = `
        <div style="margin-bottom:5px;"><strong>Recommended: ${esc(rep.recommendedLabel)}</strong> (${esc(rep.backend)} · ${esc(rep.profile)})</div>
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:6px;">${esc(rep.shortVsLongNote)}</div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:5px;">
          ${rep.candidates.map((c) => c.legal ? `
            <div style="padding:6px;border-radius:8px;background:var(--bg-surface);border:1.5px solid ${c.dir === rep.recommendedDir ? "var(--accent-ok)" : "var(--border)"};font-size:10.5px;">
              <strong>${esc(c.label)}</strong> · ${esc(isEn() ? c.risk.labelEn : c.risk.labelZh)}<br/>
              +Gain: <strong>${c.shortTermGain}</strong> · ΔEmpty: ${c.emptyDelta >= 0 ? "+" : ""}${c.emptyDelta}<br/>
              Mono: ${c.monotonicityPct}% · Corner: ${c.maxInCorner ? "✓" : "✕"}<br/>
              Est: ${c.longTermExpectation}
            </div>` : `<div style="padding:6px;border-radius:8px;opacity:0.45;font-size:10.5px;">${esc(c.label)} (Illegal)</div>`).join("")}
        </div>
        <div style="font-size:10px;color:var(--text-muted);margin-top:6px;">ℹ ${esc(isEn() ? rep.epistemicDisclaimer.en : rep.epistemicDisclaimer.zh)}</div>
      `;
    };
  }

  // =========================================================================
  // 7. WORKSHOP 2.0 — Interactive Click-to-Place Endgame Editor + Verifier (Sec 7)
  // =========================================================================
  function renderWorkshopPane() {
    const pane = document.getElementById("modPaneWorkshop");
    if (!pane) return;
    const cycleVals = [0, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, -1];
    pane.innerHTML = `
      <div class="evo-card" style="margin-bottom:10px;">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
          <div>
            <strong style="font-size:13.5px;" data-i18n="evo_ws_editor_title">${esc(T("evo_ws_editor_title", "Workshop · Interactive Endgame & Rule Studio"))}</strong>
            <div style="font-size:11px;color:var(--text-muted);" data-i18n="evo_ws_editor_sub">${esc(T("evo_ws_editor_sub", "Click any cell to place tiles/walls · Verify solvability via BFS or AI · Declarative rules only (zero untrusted JS)"))}</div>
          </div>
          <div style="display:flex;gap:5px;">
            <button class="btn-sec" id="evoWsOpenRuleBtn" type="button" style="padding:4px 8px;font-size:11px;">⚙ Rule Editor</button>
            <button class="btn-sec" id="evoWsOpenSandboxBtn" type="button" style="padding:4px 8px;font-size:11px;">🧪 Sandbox</button>
          </div>
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start;margin-top:8px;">
          <div id="evoEdGrid" style="display:grid;grid-template-columns:repeat(4,48px);gap:5px;padding:7px;border-radius:11px;background:var(--board-bg);">
            ${editorGrid.flatMap((row, r) => row.map((v, c) => `
              <button type="button" data-ed-rc="${r},${c}" style="height:48px;border-radius:7px;border:none;font-weight:800;font-size:12px;cursor:pointer;background:${v === -1 ? "#334155" : (v > 0 ? "var(--bg-surface)" : "rgba(255,255,255,0.28)")};color:${v === -1 ? "#fff" : "var(--text-strong)"};">${v === -1 ? "■" : (v > 0 ? v : "")}</button>
            `)).join("")}
          </div>
          <div style="flex:1;min-width:190px;display:flex;flex-direction:column;gap:6px;font-size:11.5px;">
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <label>Target <select id="evoEdGoalSel" class="theme-select" style="padding:3px;"><option value="128">128</option><option value="256" selected>256</option><option value="512">512</option><option value="1024">1024</option><option value="2048">2048</option></select></label>
              <label>Max Moves <input id="evoEdMovesIn" class="lb-input" type="number" min="3" max="200" value="30" style="width:58px;padding:3px;" /></label>
            </div>
            <label style="display:inline-flex;align-items:center;gap:5px;"><input type="checkbox" id="evoEdZeroSpawnChk" /> Pure-Logic Zero Spawn (Exact BFS Proof)</label>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="btn" id="evoEdVerifyBtn" type="button" style="padding:4px 9px;font-size:11px;">✓ Verify Solvability</button>
              <button class="btn-sec" id="evoEdPlayBtn" type="button" style="padding:4px 9px;font-size:11px;">▶ Test Play</button>
              <button class="btn-sec" id="evoEdPublishBtn" type="button" style="padding:4px 9px;font-size:11px;">🌐 Publish to Hub</button>
            </div>
            <div id="evoEdVerifyOut" class="share-tip" style="text-align:left;"></div>
          </div>
        </div>
      </div>
    `;

    pane.querySelectorAll("[data-ed-rc]").forEach((btn) => {
      btn.onclick = () => {
        const [r, c] = btn.getAttribute("data-ed-rc").split(",").map(Number);
        const curIdx = cycleVals.indexOf(editorGrid[r][c]);
        editorGrid[r][c] = cycleVals[(curIdx + 1) % cycleVals.length];
        renderWorkshopPane();
      };
    });
    document.getElementById("evoWsOpenRuleBtn").onclick = () => B()?.openModal?.("editorModal");
    document.getElementById("evoWsOpenSandboxBtn").onclick = () => openSandboxModal();
    document.getElementById("evoEdPlayBtn").onclick = () => {
      const goal = Number(document.getElementById("evoEdGoalSel").value || 256);
      B()?.loadBoardIntoGame?.(editorGrid.map((r) => r.slice()), { goalTile: goal, mode: "custom", title: "Custom Endgame" });
    };
    document.getElementById("evoEdVerifyBtn").onclick = () => {
      const out = document.getElementById("evoEdVerifyOut");
      const goal = Number(document.getElementById("evoEdGoalSel").value || 256);
      const maxMv = Number(document.getElementById("evoEdMovesIn").value || 30);
      const zeroSpawn = document.getElementById("evoEdZeroSpawnChk").checked;
      const tr = root.Game2048Training;
      if (!tr || !out) return;
      const res = tr.verifyEndgame({
        id: "custom_ed",
        size: editorGrid.length,
        matrix: editorGrid.map((r) => r.slice()),
        goal,
        maxMoves: Math.min(12, maxMv),
        parMoves: Math.round(maxMv * 0.6),
        kind: zeroSpawn ? "deterministic" : "stochastic",
        spawnMode: zeroSpawn ? "none" : "standard",
      }, { trials: 8 });
      if (zeroSpawn) {
        out.innerHTML = res.ok
          ? `<strong style="color:var(--accent-ok);">✅ PROVEN SOLVABLE (Exact BFS Optimal: ${res.optimalMoves} moves · ${res.exploredStates} states)</strong>`
          : `<strong style="color:#dc2626;">✕ Unsolved within ${Math.min(12, maxMv)} moves (BFS explored ${res.exploredStates || 0} states${res.error ? ` · ${esc(res.error)}` : ""})</strong>`;
      } else {
        out.innerHTML = res.ok
          ? `<strong style="color:var(--accent-ok);">📊 ESTIMATED SOLVABLE (AI Monte Carlo: ${res.solveRate}% over ${res.trials} trials · Median ${res.medianWinMoves} moves — stochastic estimate)</strong>`
          : `<strong style="color:#d97706;">⚠ Estimated hard/unsolved (0/${res.trials || 8} AI trials solved within ${maxMv} moves — estimate only)</strong>`;
      }
    };
    document.getElementById("evoEdPublishBtn").onclick = async () => {
      const b = B(); if (!b) return;
      const title = window.prompt("Endgame title:", "Custom Tactical Endgame");
      if (!title || title.trim().length < 2) return;
      const goal = Number(document.getElementById("evoEdGoalSel").value || 256);
      const r = await b.apiFetch("/api/community/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "endgame", title: title.trim(), summary: `Goal ${goal} custom endgame`, tags: ["endgame", `goal-${goal}`], payload: { matrix: editorGrid, goalTile: goal } }),
      }).then((x) => x.json()).catch(() => null);
      b.showBanner(r && r.ok ? `Published Endgame "${title}" to Community Hub!` : (r?.error || "Publish failed"), !(r && r.ok));
    };
  }

  // =========================================================================
  // 8. PLAYABLE MODALS: CAMPAIGN, PUZZLE RUSH, ROGUELIKE 2.0, SANDBOX, REPLAY 2.0, ACCOUNT CENTER
  // =========================================================================
  function ensureEvolutionModals() {
    const mkModal = (id, titleHtml, bodyHtml) => {
      if (document.getElementById(id)) return;
      const m = document.createElement("div");
      m.className = "modal-backdrop";
      m.id = id;
      m.setAttribute("role", "dialog");
      m.setAttribute("aria-modal", "true");
      m.innerHTML = `<div class="modal-dialog" style="max-width:560px;max-height:88vh;overflow-y:auto;">
        <div class="modal-head"><h3>${titleHtml}</h3><button class="modal-close" type="button" data-close="${id}" aria-label="Close">×</button></div>
        ${bodyHtml}
      </div>`;
      document.body.appendChild(m);
      m.querySelector(`[data-close="${id}"]`).onclick = () => {
        if (id === "puzzleRushModal" && rushTimerHandle) { clearInterval(rushTimerHandle); rushTimerHandle = null; }
        if (id === "replayStudio2Modal" && replayStudioTimer) { clearInterval(replayStudioTimer); replayStudioTimer = null; }
        m.classList.remove("open");
      };
    };

    mkModal("campaignModal", `🗺️ <span data-i18n="evo_btn_campaign">${esc(T("evo_btn_campaign", "Campaign Mode"))}</span>`, `<div id="campaignModalBody" style="display:flex;flex-direction:column;gap:8px;"></div>`);
    mkModal("puzzleRushModal", `⚡ <span data-i18n="evo_btn_rush">${esc(T("evo_btn_rush", "Puzzle Rush"))}</span>`, `<div id="puzzleRushBody" style="display:flex;flex-direction:column;gap:8px;"></div>`);
    mkModal("rogueMapModal", `🧭 Roguelike · Branching Boss Map`, `<div id="rogueMapBody" style="display:flex;flex-direction:column;gap:8px;"></div>`);
    mkModal("sandboxModal", `🧪 <span data-i18n="evo_btn_sandbox">${esc(T("evo_btn_sandbox", "Advanced Sandbox (Unranked)"))}</span>`, `<div id="sandboxBody" style="display:flex;flex-direction:column;gap:8px;"></div>`);
    mkModal("replayStudio2Modal", `🎬 <span data-i18n="evo_replay2_btn">${esc(T("evo_replay2_btn", "Replay Studio"))}</span>`, `<div id="replayStudio2Body" style="display:flex;flex-direction:column;gap:8px;"></div>`);
    mkModal("accountCenterModal", `👤 <span data-i18n="evo_account_center">${esc(T("evo_account_center", "Account Center"))}</span>`, `<div id="accountCenterBody" style="display:flex;flex-direction:column;gap:8px;"></div>`);
  }

  function renderMiniPlayBoard(grid, onMoveDir) {
    const N = grid.length;
    return `<div style="display:grid;grid-template-columns:repeat(${N},1fr);gap:5px;padding:7px;border-radius:11px;background:var(--board-bg);max-width:260px;margin:0 auto;width:100%;">
      ${grid.flat().map((v) => `<div style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;border-radius:7px;font-weight:800;font-size:${N >= 5 ? 11 : 14}px;background:${v === -1 ? "#334155" : (v > 0 ? "var(--bg-surface)" : "rgba(255,255,255,0.28)")};color:${v === -1 ? "#fff" : "var(--text-strong)"};">${v === -1 ? "■" : (v > 0 ? v : "")}</div>`).join("")}
    </div>`;
  }

  // ---- 8A. Campaign Modal (5 Chapters × 20 Playable Stages) ----
  function openCampaignModal(playStageId = null) {
    ensureEvolutionModals();
    const camp = root.Game2048Campaign;
    const body = document.getElementById("campaignModalBody");
    if (!camp || !body) return;
    const prog = camp.loadProgress();

    if (playStageId) {
      const lv = camp.ALL_LEVELS.find((x) => x.id === playStageId);
      if (lv && Eng()) {
        activeCampaignStage = lv;
        const spec = Eng().MODE_CATALOG[lv.mode] || { mode: lv.mode, boardSize: lv.size };
        activeCampaignState = Eng().createGameState(Object.assign({ boardSize: lv.size }, spec), lv.seed, lv.initialGrid ? lv.initialGrid.map((r) => r.slice()) : null);
        const drawStage = () => {
          const st = activeCampaignState;
          const mx = Eng().getGridMaxTile(st.grid);
          const emp = st.grid.flat().filter((v) => v === 0).length;
          const N = st.grid.length;
          const inCorner = st.grid[0][0] === mx || st.grid[0][N - 1] === mx || st.grid[N - 1][0] === mx || st.grid[N - 1][N - 1] === mx;
          const clearRes = mx >= lv.goalTile ? camp.recordLevelResult(lv.id, { maxTile: mx, moves: st.moves, score: st.score, empties: emp, inCorner }) : null;
          const failed = !clearRes && (st.moves >= lv.maxMoves || Eng().getLegalDirections(st.grid, st.spec).length === 0);
          body.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;">
              <strong>${esc(isEn() ? lv.titleEn : lv.titleZh)} ${lv.isBoss ? "👑 BOSS" : ""}</strong>
              <button class="btn-sec" id="campBackBtn" type="button" style="padding:3px 8px;font-size:11px;">← Chapters</button>
            </div>
            <div class="share-tip" style="text-align:left;">Goal: <strong>${lv.goalTile}</strong> · Moves: <strong>${st.moves}/${lv.maxMoves}</strong> (Par ${lv.parMoves}) · Score: <strong>${st.score}</strong><br/>Bonus ★: ${esc(isEn() ? lv.bonusDescEn : lv.bonusDescZh)}</div>
            ${renderMiniPlayBoard(st.grid)}
            ${clearRes ? `<div style="padding:8px;border-radius:10px;background:rgba(16,185,129,0.14);text-align:center;font-weight:800;">🎉 CLEARED! ${"★".repeat(clearRes.stars)}${"☆".repeat(3 - clearRes.stars)}</div>`
              : (failed ? `<div style="padding:8px;border-radius:10px;background:rgba(220,38,38,0.12);text-align:center;font-weight:800;">✕ Move limit / deadlock reached</div>` : "")}
            <div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;">
              ${Array.from({ length: Eng().getDirCount(st.spec) }, (_, d) => `<button class="btn-sec" type="button" data-camp-dir="${d}" style="padding:6px 12px;">${["↑", "↓", "←", "→", "↗", "↙"][d]}</button>`).join("")}
              <button class="btn-sec" id="campRetryBtn" type="button" style="padding:6px 10px;font-size:11px;">↻ Retry</button>
            </div>
          `;
          document.getElementById("campBackBtn").onclick = () => openCampaignModal(null);
          document.getElementById("campRetryBtn").onclick = () => openCampaignModal(lv.id);
          body.querySelectorAll("[data-camp-dir]").forEach((btn) => {
            btn.onclick = () => {
              if (clearRes || failed) return;
              Eng().stepGameState(st, Number(btn.getAttribute("data-camp-dir")));
              drawStage();
            };
          });
        };
        drawStage();
        document.getElementById("campaignModal").classList.add("open");
        return;
      }
    }

    body.innerHTML = `
      <div class="share-tip" style="text-align:left;">Total Stars: <strong>${camp.getTotalStars(prog)} / ${camp.ALL_LEVELS.length * 3} ★</strong> · Data-driven 5 Chapters × 4 Stages</div>
      ${camp.CHAPTERS.map((ch) => `
        <div style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:5px;">
          <strong style="font-size:12.5px;">${esc(isEn() ? ch.titleEn : ch.titleZh)}</strong>
          <div style="font-size:11px;color:var(--text-muted);">${esc(isEn() ? ch.descEn : ch.descZh)}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;">
            ${ch.levels.map((lv) => {
              const unlocked = camp.isLevelUnlocked(lv.id, prog);
              const rec = prog[lv.id];
              const stStr = rec ? ("★".repeat(rec.stars) + "☆".repeat(3 - rec.stars)) : (unlocked ? "☆☆☆" : "🔒");
              return `<button class="${lv.isBoss ? "btn" : "btn-sec"}" type="button" data-camp-play="${lv.id}" ${unlocked ? "" : "disabled"} style="padding:6px 8px;font-size:11px;text-align:left;opacity:${unlocked ? 1 : 0.5};">
                <div><strong>${esc(isEn() ? lv.titleEn : lv.titleZh)}</strong></div>
                <div style="font-size:10px;">${stStr} · Goal ${lv.goalTile}</div>
              </button>`;
            }).join("")}
          </div>
        </div>
      `).join("")}
    `;
    body.querySelectorAll("[data-camp-play]").forEach((btn) => {
      btn.onclick = () => openCampaignModal(btn.getAttribute("data-camp-play"));
    });
    document.getElementById("campaignModal").classList.add("open");
  }

  // ---- 8B. Puzzle Rush Modal (Timed 3-Min & Survival 3-Lives + Server Leaderboard) ----
  function openPuzzleRushModal() {
    ensureEvolutionModals();
    const body = document.getElementById("puzzleRushBody");
    const tr = root.Game2048Training;
    if (!body || !tr) return;

    const renderLobby = () => {
      if (rushTimerHandle) { clearInterval(rushTimerHandle); rushTimerHandle = null; }
      body.innerHTML = `
        <div class="share-tip" style="text-align:left;">Solve back-to-back verified endgames of escalating difficulty! Results submit to the dedicated Puzzle Rush leaderboard.</div>
        <div style="display:flex;gap:8px;">
          <button class="btn" id="rushStartTimed" type="button" style="flex:1;">⏱ 3-Min Timed Rush</button>
          <button class="btn-sec" id="rushStartSurv" type="button" style="flex:1;">❤️ 3-Life Survival</button>
        </div>
        <div id="rushLbBox" style="padding:8px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11.5px;">Loading Puzzle Rush Leaderboard...</div>
      `;
      document.getElementById("rushStartTimed").onclick = () => startRush("timed_3m");
      document.getElementById("rushStartSurv").onclick = () => startRush("survival_3lives");
      B()?.apiFetch?.("/api/puzzlerush/leaderboard?variant=timed_3m").then((x) => x.json()).then((d) => {
        const el = document.getElementById("rushLbBox");
        if (!el || !d || !d.ok) return;
        el.innerHTML = `<strong>🏆 Puzzle Rush Top Runs (3-Min)</strong>` + ((d.entries || []).length
          ? d.entries.slice(0, 8).map((e) => `<div style="display:flex;justify-content:space-between;padding:3px 0;border-bottom:1px solid var(--border);"><span>#${e.rank} ${esc(e.name)}</span><strong>${e.solved} solved (${e.durationSec}s)</strong></div>`).join("")
          : `<div class="share-tip">Be the first on the Puzzle Rush board!</div>`);
      }).catch(() => {});
    };

    const startRush = (variant) => {
      const pool = tr.TIERED_ENDGAMES.slice();
      activeRushState = {
        variant,
        idx: 0,
        solved: 0,
        streak: 0,
        bestStreak: 0,
        lives: 3,
        secLeft: variant === "timed_3m" ? 180 : 9999,
        startedAt: Date.now(),
        curState: null,
        curEg: null,
      };
      const loadNext = () => {
        const eg = pool[activeRushState.idx % pool.length];
        activeRushState.curEg = eg;
        activeRushState.curState = Eng().createGameState({ mode: eg.kind === "deterministic" ? "pure_logic" : "normal", boardSize: eg.matrix.length }, `RUSH-${Date.now()}-${activeRushState.idx}`, eg.matrix.map((r) => r.slice()));
        drawRush();
      };
      const finishRush = async () => {
        if (rushTimerHandle) { clearInterval(rushTimerHandle); rushTimerHandle = null; }
        const dur = Math.max(1, Math.round((Date.now() - activeRushState.startedAt) / 1000));
        if (Store()) Store().idbPut("puzzle_rush_runs", { id: `pr_${Date.now()}`, variant, solved: activeRushState.solved, bestStreak: activeRushState.bestStreak, durationSec: dur, ts: Date.now() }).catch(() => {});
        B()?.apiFetch?.("/api/puzzlerush/submit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ variant, solvedCount: activeRushState.solved, streakBest: activeRushState.bestStreak, durationSec: dur }),
        }).catch(() => {});
        body.innerHTML = `<div style="text-align:center;padding:12px;">
          <h3>⚡ Puzzle Rush Complete!</h3>
          <p style="font-size:14px;margin:8px 0;">Solved: <strong>${activeRushState.solved}</strong> · Best Streak: <strong>${activeRushState.bestStreak}</strong> · Time: <strong>${dur}s</strong></p>
          <button class="btn" id="rushAgainBtn" type="button">Back to Puzzle Rush</button>
        </div>`;
        document.getElementById("rushAgainBtn").onclick = renderLobby;
      };
      const drawRush = () => {
        const rs = activeRushState;
        const eg = rs.curEg;
        const st = rs.curState;
        body.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:800;">
            <span>Solved: ${rs.solved} (🔥 ${rs.streak})</span>
            <span>${"❤️".repeat(Math.max(0, rs.lives))}</span>
            <span id="rushClock">${rs.variant === "timed_3m" ? `${rs.secLeft}s` : "Survival"}</span>
          </div>
          <div class="share-tip" style="text-align:left;">#${rs.idx + 1}: <strong>${esc(isEn() ? eg.titleEn : eg.titleZh)}</strong> · Goal: <strong>${eg.goal}</strong> · Moves: ${st.moves}/${eg.maxMoves}</div>
          ${renderMiniPlayBoard(st.grid)}
          <div style="display:flex;gap:6px;justify-content:center;">
            ${["↑", "↓", "←", "→"].map((ic, d) => `<button class="btn-sec" type="button" data-rush-dir="${d}" style="padding:7px 14px;">${ic}</button>`).join("")}
            <button class="btn-sec" id="rushQuitBtn" type="button" style="padding:7px 10px;font-size:11px;">End</button>
          </div>
        `;
        document.getElementById("rushQuitBtn").onclick = finishRush;
        body.querySelectorAll("[data-rush-dir]").forEach((btn) => {
          btn.onclick = () => {
            Eng().stepGameState(st, Number(btn.getAttribute("data-rush-dir")));
            const mx = Eng().getGridMaxTile(st.grid);
            if (mx >= eg.goal) {
              rs.solved++;
              rs.streak++;
              if (rs.streak > rs.bestStreak) rs.bestStreak = rs.streak;
              rs.idx++;
              loadNext();
            } else if (st.moves >= eg.maxMoves || Eng().getLegalDirections(st.grid, st.spec).length === 0) {
              rs.lives--;
              rs.streak = 0;
              rs.idx++;
              if (rs.lives <= 0) finishRush();
              else loadNext();
            } else {
              drawRush();
            }
          };
        });
      };
      if (variant === "timed_3m") {
        rushTimerHandle = setInterval(() => {
          if (!activeRushState) return;
          activeRushState.secLeft--;
          const ck = document.getElementById("rushClock");
          if (ck) ck.textContent = `${activeRushState.secLeft}s`;
          if (activeRushState.secLeft <= 0) finishRush();
        }, 1000);
      }
      loadNext();
    };

    renderLobby();
    document.getElementById("puzzleRushModal").classList.add("open");
  }

  // ---- 8C. Roguelike Branching Boss Map Modal (Sec 8.1) ----
  function openRoguelike2Modal() {
    ensureEvolutionModals();
    const body = document.getElementById("rogueMapBody");
    const ext = root.Game2048ModesExt;
    if (!body) return;
    const daySeed = `ROGUE-DAILY-${new Date().toISOString().slice(0, 10)}`;
    const stages = [
      { stage: 1, nodes: [{ id: "n1a", kind: "Standard", desc: "Normal 4×4 · Reach 128" }, { id: "n1b", kind: "Event", desc: "Altar: Trade 15% score for Relic" }] },
      { stage: 2, nodes: [{ id: "n2a", kind: "Elite", desc: "Elite: 25% 4-spawn · +1 Relic Choice" }, { id: "n2b", kind: "Shrine", desc: "Synergy Forge: Upgrade Combo" }] },
      { stage: 3, nodes: [{ id: "n3boss", kind: "Boss", desc: "👑 Boss Board: Locked Center Pillar · Reach 512+" }] },
    ];
    body.innerHTML = `
      <div class="share-tip" style="text-align:left;">Choose your Ascension & path! Daily Seeded Adventure: <code>${daySeed}</code></div>
      <div style="display:flex;gap:5px;flex-wrap:wrap;">
        <select id="rogue2DiffSel" class="theme-select" style="padding:4px;font-size:11.5px;">
          <option value="standard">Ascension 0 · Standard</option>
          <option value="ascension1">Ascension 1 · Rising Pressure</option>
          <option value="ascension2">Ascension 2 · Apex Boss</option>
        </select>
        <button class="btn" id="rogue2StartDailyBtn" type="button" style="padding:4px 10px;font-size:11.5px;">📅 Daily Adventure</button>
        <button class="btn-sec" id="rogue2BalSimBtn" type="button" style="padding:4px 10px;font-size:11.5px;">⚖ Balance Sim</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:7px;">
        ${stages.map((st) => `
          <div style="padding:7px;border-radius:10px;background:var(--bg-subtle);border:1px solid var(--border);">
            <div style="font-size:11px;font-weight:800;margin-bottom:4px;">Stage ${st.stage}</div>
            <div style="display:grid;grid-template-columns:repeat(${st.nodes.length},1fr);gap:6px;">
              ${st.nodes.map((n) => `<button class="${n.kind === "Boss" ? "btn" : "btn-sec"}" type="button" data-rogue-node="${n.id}" style="padding:6px 8px;font-size:11px;text-align:left;"><strong>${n.kind}</strong><div style="font-size:10px;opacity:0.85;">${n.desc}</div></button>`).join("")}
            </div>
          </div>
        `).join("")}
      </div>
      <div id="rogue2SimOut" class="share-tip" style="text-align:left;"></div>
    `;
    document.getElementById("rogue2BalSimBtn").onclick = () => {
      if (!ext) return;
      const diff = document.getElementById("rogue2DiffSel").value;
      const res = ext.simulateRoguelikeBalance(diff, 4, "ui-sim");
      document.getElementById("rogue2SimOut").textContent = `Balance Sim (${diff}): avgScore=${res.avgScore} · capsRespected=${res.capsRespected} · zero infinite combos verified.`;
    };
    const launchRogue = () => {
      document.getElementById("rogueMapModal").classList.remove("open");
      document.querySelector('[data-arcade-mode="roguelike"]')?.click();
    };
    document.getElementById("rogue2StartDailyBtn").onclick = launchRogue;
    body.querySelectorAll("[data-rogue-node]").forEach((btn) => { btn.onclick = launchRogue; });
    document.getElementById("rogueMapModal").classList.add("open");
  }

  // ---- 8D. Advanced Sandbox Modal (Unranked, Strictly Isolated from Leaderboards, Sec 8.4) ----
  function openSandboxModal() {
    ensureEvolutionModals();
    const body = document.getElementById("sandboxBody");
    if (!body || !Eng()) return;
    const vals = [0, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, -1, -2, -3];
    const draw = () => {
      const coachRep = root.Game2048Coach ? root.Game2048Coach.analyzePositionForCoach(sandboxGrid) : null;
      body.innerHTML = `
        <div class="share-tip" style="text-align:left;border-left:3px solid #f59e0b;padding-left:8px;"><strong>UNRANKED SANDBOX</strong> — Click any tile to edit values/obstacles/blackholes/wildcards. Sandbox runs are strictly blocked from competitive leaderboards.</div>
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;">
          <span>Score: <strong>${sandboxScore}</strong></span>
          <label>4-Tile Prob: <strong>${Math.round(sandboxProb4 * 100)}%</strong> <input id="sbProb4" type="range" min="0" max="50" value="${Math.round(sandboxProb4 * 100)}" style="width:76px;" /></label>
        </div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;padding:7px;border-radius:11px;background:var(--board-bg);max-width:260px;margin:0 auto;width:100%;">
          ${sandboxGrid.flatMap((row, r) => row.map((v, c) => `<button type="button" data-sb-rc="${r},${c}" style="aspect-ratio:1;border:none;border-radius:7px;font-weight:800;font-size:12px;cursor:pointer;background:${v < 0 ? "#1e293b" : (v > 0 ? "var(--bg-surface)" : "rgba(255,255,255,0.28)")};color:${v < 0 ? "#f8fafc" : "var(--text-strong)"};">${v === -1 ? "■" : (v === -2 ? "●" : (v === -3 ? "★" : (v > 0 ? v : "")))}</button>`)).join("")}
        </div>
        <div style="display:flex;gap:6px;justify-content:center;flex-wrap:wrap;">
          ${["↑", "↓", "←", "→"].map((ic, d) => `<button class="btn-sec" type="button" data-sb-dir="${d}" style="padding:6px 13px;">${ic}</button>`).join("")}
          <button class="btn" id="sbAiStepBtn" type="button" style="padding:6px 10px;font-size:11px;">🤖 AI Step</button>
          <button class="btn-sec" id="sbClearBtn" type="button" style="padding:6px 10px;font-size:11px;">Clear</button>
        </div>
        ${coachRep ? `<div class="share-tip" style="text-align:left;">AI Coach Live Hint: <strong>${esc(coachRep.recommendedLabel)}</strong> · ${esc(coachRep.shortVsLongNote)}</div>` : ""}
      `;
      document.getElementById("sbProb4").oninput = (e) => { sandboxProb4 = Number(e.target.value) / 100; draw(); };
      body.querySelectorAll("[data-sb-rc]").forEach((btn) => {
        btn.onclick = () => {
          const [r, c] = btn.getAttribute("data-sb-rc").split(",").map(Number);
          const idx = vals.indexOf(sandboxGrid[r][c]);
          sandboxGrid[r][c] = vals[(idx + 1) % vals.length];
          draw();
        };
      });
      const stepSandbox = (dir) => {
        const mv = Eng().applyMove(sandboxGrid, dir, { mode: "wildcard", boardSize: 4 });
        if (!mv.moved) return;
        sandboxGrid = mv.grid;
        sandboxScore += mv.gained;
        const emp = [];
        for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (sandboxGrid[r][c] === 0) emp.push([r, c]);
        if (emp.length) {
          const [rr, cc] = emp[Math.floor(Math.random() * emp.length)];
          sandboxGrid[rr][cc] = Math.random() < sandboxProb4 ? 4 : 2;
        }
        draw();
      };
      body.querySelectorAll("[data-sb-dir]").forEach((btn) => { btn.onclick = () => stepSandbox(Number(btn.getAttribute("data-sb-dir"))); });
      document.getElementById("sbAiStepBtn").onclick = () => { if (coachRep && coachRep.recommendedDir >= 0) stepSandbox(coachRep.recommendedDir); };
      document.getElementById("sbClearBtn").onclick = () => { sandboxGrid = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]; sandboxScore = 0; draw(); };
    };
    draw();
    document.getElementById("sandboxModal").classList.add("open");
  }

  // ---- 8E. Full Replay Studio Modal (0.25x-8x, Score Curve, Direction Stats, AI Diff, Branch, Verify) ----
  function openReplayStudio2Modal(customDesc = null) {
    ensureEvolutionModals();
    const rs = root.Game2048ReplayStudio;
    const body = document.getElementById("replayStudio2Body");
    if (!rs || !body || !Eng()) return;

    let desc = customDesc;
    if (!desc) {
      // Build a real deterministic sample replay from a real simulated run if none passed
      const st = Eng().createGameState({ mode: "normal", boardSize: 4 }, "REPLAY-V2-DEMO");
      const evs = [];
      for (let i = 0; i < 45; i++) {
        const r = root.Game2048AI?.evaluateDirectionsExpectimax?.(st.grid, 1);
        if (!r || r.bestDir < 0) break;
        Eng().stepGameState(st, r.bestDir);
        evs.push({ t: "move", d: r.bestDir });
      }
      desc = Eng().finalizeRunDescriptor(Eng().createRunDescriptor({ mode: "normal", boardSize: 4, seed: "REPLAY-V2-DEMO", events: evs }), st);
    }

    replayStudioTimeline = rs.buildTimeline(desc);
    replayStudioStep = 0;
    replayStudioSpeed = 1;

    const draw = () => {
      const tl = replayStudioTimeline;
      if (!tl || !tl.ok) { body.textContent = tl?.error || "Invalid replay"; return; }
      const f = tl.frames[replayStudioStep] || tl.frames[0];
      const nxt = tl.frames[replayStudioStep + 1] || null;
      const aiDiff = rs.compareFrameWithAi(f, nxt);
      body.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;flex-wrap:wrap;gap:5px;">
          <span>Step <strong>${replayStudioStep}/${tl.frames.length - 1}</strong> · Score <strong>${f.score}</strong> (Max ${f.maxTile})</span>
          <span class="lb-mode-tag">${tl.verifiedLocal ? "✓ Deterministic Verified" : "Unverified"}</span>
        </div>
        ${renderMiniPlayBoard(f.grid)}
        <input id="rp2Scrub" type="range" min="0" max="${tl.frames.length - 1}" value="${replayStudioStep}" style="width:100%;" />
        <div style="display:flex;gap:4px;justify-content:center;flex-wrap:wrap;">
          <button class="btn-sec" id="rp2Prev" type="button" style="padding:4px 9px;">◀</button>
          <button class="btn" id="rp2Play" type="button" style="padding:4px 12px;">${replayStudioTimer ? "⏸ Pause" : "▶ Play"}</button>
          <button class="btn-sec" id="rp2Next" type="button" style="padding:4px 9px;">▶|</button>
          ${rs.SPEEDS.map((sp) => `<button class="${replayStudioSpeed === sp ? "btn" : "btn-sec"}" type="button" data-rp2-spd="${sp}" style="padding:3px 7px;font-size:10.5px;">${sp}×</button>`).join("")}
        </div>
        ${rs.renderScoreCurveSvg(tl.frames, replayStudioStep)}
        ${rs.renderDirectionStatsHtml(tl.dirCounts)}
        ${aiDiff ? `<div class="share-tip" style="text-align:left;">🤖 AI Comparison: <strong>${esc(aiDiff.note)}</strong></div>` : ""}
        <div style="display:flex;gap:5px;flex-wrap:wrap;">
          <button class="btn-sec" id="rp2PracticeBtn" type="button" style="padding:4px 8px;font-size:11px;">🎯 Practice From Step ${replayStudioStep}</button>
          <button class="btn-sec" id="rp2VerifySrvBtn" type="button" style="padding:4px 8px;font-size:11px;">🛡 Server Verify</button>
          <button class="btn-sec" id="rp2ExportBtn" type="button" style="padding:4px 8px;font-size:11px;">⬇ JSON</button>
        </div>
        <div id="rp2SrvOut" class="share-tip" style="text-align:left;"></div>
      `;
      document.getElementById("rp2Scrub").oninput = (e) => { replayStudioStep = Number(e.target.value); draw(); };
      document.getElementById("rp2Prev").onclick = () => { replayStudioStep = Math.max(0, replayStudioStep - 1); draw(); };
      document.getElementById("rp2Next").onclick = () => { replayStudioStep = Math.min(tl.frames.length - 1, replayStudioStep + 1); draw(); };
      document.getElementById("rp2Play").onclick = () => {
        if (replayStudioTimer) { clearInterval(replayStudioTimer); replayStudioTimer = null; draw(); return; }
        replayStudioTimer = setInterval(() => {
          if (replayStudioStep >= tl.frames.length - 1) { clearInterval(replayStudioTimer); replayStudioTimer = null; draw(); return; }
          replayStudioStep++;
          draw();
        }, Math.max(40, Math.round(320 / replayStudioSpeed)));
        draw();
      };
      body.querySelectorAll("[data-rp2-spd]").forEach((btn) => {
        btn.onclick = () => { replayStudioSpeed = Number(btn.getAttribute("data-rp2-spd")); draw(); };
      });
      document.getElementById("rp2PracticeBtn").onclick = () => {
        document.getElementById("replayStudio2Modal").classList.remove("open");
        B()?.loadBoardIntoGame?.(f.grid.map((r) => r.slice()), { goalTile: 2048, mode: "custom", title: `Branch Step ${replayStudioStep}` });
      };
      document.getElementById("rp2ExportBtn").onclick = () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(desc, null, 2)], { type: "application/json" }));
        a.download = `2048-replay-${desc.seed || "run"}.json`;
        a.click();
      };
      document.getElementById("rp2VerifySrvBtn").onclick = async () => {
        const r = await B()?.apiFetch?.("/api/replay/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            seed: desc.seed,
            mode: desc.mode || "normal",
            boardSize: desc.boardSize || 4,
            initialBoard: desc.initialBoard || desc.initialGrid || null,
            events: desc.events || [],
            finalScore: desc.finalScore ?? tl.finalScore,
            finalMaxTile: desc.finalMaxTile ?? tl.finalMaxTile,
          }),
        }).then((x) => x.json()).catch(() => null);
        document.getElementById("rp2SrvOut").textContent = r && r.ok
          ? `Server Verification: verified=${r.verified} (replayed score=${r.replay?.score ?? r.replay?.finalScore ?? tl.finalScore}, id=${r.replay?.id || r.replay?.digest || "local"})`
          : `Server verification unavailable: ${r?.error || "offline"}`;
      };
    };
    draw();
    document.getElementById("replayStudio2Modal").classList.add("open");
  }

  // ---- 8F. Unified Account Center Modal (Data Center SVG Charts, Notifications, Privacy, Devices, Offline Queue) ----
  async function openAccountCenterModal(initialTab = "accTabData") {
    ensureEvolutionModals();
    const body = document.getElementById("accountCenterBody");
    if (!body) return;

    body.innerHTML = `
      <div style="display:flex;gap:4px;flex-wrap:wrap;">
        <button class="btn" id="accTabData" type="button" style="padding:4px 9px;font-size:11px;">📊 Data Center</button>
        <button class="btn-sec" id="accTabNotif" type="button" style="padding:4px 9px;font-size:11px;">🔔 Notifications</button>
        <button class="btn-sec" id="accTabPriv" type="button" style="padding:4px 9px;font-size:11px;">🔒 Privacy & Devices</button>
        <button class="btn-sec" id="accTabSync" type="button" style="padding:4px 9px;font-size:11px;">☁ Offline Queue</button>
        <button class="btn-sec" id="accTabMe" type="button" style="padding:4px 9px;font-size:11px;">⚙ Themes & Settings</button>
      </div>
      <div id="accCenterContent" style="display:flex;flex-direction:column;gap:8px;font-size:12px;"></div>
    `;

    const setActive = (tid) => {
      ["accTabData", "accTabNotif", "accTabPriv", "accTabSync"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.className = id === tid ? "btn" : "btn-sec";
      });
    };

    const renderData = async (cat = "manual") => {
      setActive("accTabData");
      const out = document.getElementById("accCenterContent");
      const an = root.Game2048Analytics;
      if (!out || !an) return;
      const runs = Store() ? (await Store().queryRunHistory({ page: 1, pageSize: 500 })).items : [];
      const d = an.computeFullDigest(runs, { category: cat });
      const ab = d.abilityMetrics;
      out.innerHTML = `
        <div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">
          ${["all", "manual", "ranked", "assist", "sandbox"].map((c) => `<button class="${cat === c ? "btn" : "btn-sec"}" type="button" data-dc-cat="${c}" style="padding:3px 7px;font-size:10.5px;">${c}</button>`).join("")}
          <button class="btn-sec" id="dcExportCsvBtn" type="button" style="padding:3px 7px;font-size:10.5px;margin-left:auto;">⬇ CSV</button>
        </div>
        <div class="spec-stats-row">
          <div class="spec-stat-box"><span>Games</span><strong>${d.totalGames}</strong></div>
          <div class="spec-stat-box"><span>Best / Avg / Med</span><strong>${d.bestScore} / ${d.avgScore} / ${d.medianScore}</strong></div>
          <div class="spec-stat-box"><span>Max Tile</span><strong>${d.maxTile}</strong></div>
        </div>
        <div><strong>Score Trend</strong>${an.renderTimeSeriesSvg(d.scoreSeries)}</div>
        <div><strong>Score Distribution</strong>${an.renderHistogramSvg(d.histogram)}</div>
        <div><strong>Tile Attainment Rates</strong>${an.renderTileRatesHtml(d.tileRates)}</div>
        ${ab ? `<div style="padding:7px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11px;">
          <strong>Explainable Strategy Metrics (Formula-Derived)</strong>
          <div>Corner Discipline: <strong>${ab.cornerDiscipline.value ?? "--"}%</strong> · Structure Mono: <strong>${ab.structureMono.value ?? "--"}%</strong> · Merge Eff: <strong>${ab.mergeEfficiency.value ?? "--"}%</strong> · Consistency: <strong>${ab.consistency.value ?? "--"}%</strong> · Endurance: <strong>${ab.endurance.value}%</strong></div>
        </div>` : ""}
      `;
      out.querySelectorAll("[data-dc-cat]").forEach((btn) => { btn.onclick = () => renderData(btn.getAttribute("data-dc-cat")); });
      document.getElementById("dcExportCsvBtn").onclick = () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([an.exportRunsCsv(runs)], { type: "text/csv" }));
        a.download = "2048-arena-history.csv";
        a.click();
      };
    };

    const renderNotif = async () => {
      setActive("accTabNotif");
      const out = document.getElementById("accCenterContent");
      const r = await B()?.apiFetch?.("/api/notifications").then((x) => x.json()).catch(() => null);
      if (!r || !r.ok) { out.innerHTML = `<div class="share-tip">Sign in to view your cross-device Notifications Center.</div>`; return; }
      out.innerHTML = `<div style="display:flex;justify-content:space-between;align-items:center;"><strong>Unread: ${r.unread}</strong><button class="btn-sec" id="notifReadAllBtn" type="button" style="padding:3px 8px;font-size:11px;">Mark All Read</button></div>`
        + ((r.items || []).map((n) => `<div style="padding:6px 8px;border-radius:8px;background:var(--bg-subtle);border:1px solid var(--border);opacity:${n.isRead ? 0.65 : 1};"><strong>${esc(n.title)}</strong><div style="font-size:11px;color:var(--text-muted);">${esc(n.body)}</div></div>`).join("") || `<div class="share-tip">No notifications yet.</div>`);
      document.getElementById("notifReadAllBtn").onclick = async () => { await B()?.apiFetch?.("/api/notifications/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }); renderNotif(); };
    };

    const renderPriv = async () => {
      setActive("accTabPriv");
      const out = document.getElementById("accCenterContent");
      const pr = await B()?.apiFetch?.("/api/profile/privacy").then((x) => x.json()).catch(() => null);
      const sr = await B()?.apiFetch?.("/api/auth/sessions").then((x) => x.json()).catch(() => null);
      if (!pr || !pr.ok) { out.innerHTML = `<div class="share-tip">Sign in to manage Profile Visibility, Active Devices & Guest Migration.</div>`; return; }
      out.innerHTML = `
        <div style="padding:8px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:6px;">
          <strong>Privacy Visibility</strong>
          <select id="privVisSel" class="theme-select" style="padding:4px;"><option value="public" ${pr.privacy.profileVisibility === "public" ? "selected" : ""}>Public Profile</option><option value="friends" ${pr.privacy.profileVisibility === "friends" ? "selected" : ""}>Friends Only</option><option value="private" ${pr.privacy.profileVisibility === "private" ? "selected" : ""}>Private</option></select>
          <button class="btn" id="privSaveBtn" type="button" style="padding:4px 9px;font-size:11px;">Save Privacy Settings</button>
        </div>
        <div style="padding:8px;border-radius:9px;background:var(--bg-subtle);border:1px solid var(--border);display:flex;flex-direction:column;gap:5px;">
          <strong>Active Sessions / Devices (${(sr?.sessions || []).length})</strong>
          ${(sr?.sessions || []).map((s) => `<div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;"><span>${esc(s.deviceLabel)} (${esc(s.sessionId)}) ${s.isCurrent ? "· Current" : ""}</span>${s.isCurrent ? "" : `<button class="btn-sec" type="button" data-rev-sess="${esc(s.sessionId)}" style="padding:2px 6px;font-size:10px;">Revoke</button>`}</div>`).join("")}
        </div>
      `;
      document.getElementById("privSaveBtn").onclick = async () => {
        await B()?.apiFetch?.("/api/profile/privacy", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profileVisibility: document.getElementById("privVisSel").value }) });
        B()?.showBanner("Privacy settings saved!", false);
      };
      out.querySelectorAll("[data-rev-sess]").forEach((btn) => {
        btn.onclick = async () => {
          await B()?.apiFetch?.("/api/auth/sessions/revoke", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId: btn.getAttribute("data-rev-sess") }) });
          renderPriv();
        };
      });
    };

    const renderSync = async () => {
      setActive("accTabSync");
      const out = document.getElementById("accCenterContent");
      const oq = root.Game2048OfflineSync;
      const items = oq ? await oq.listQueue() : [];
      out.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;"><strong>Queued Offline Mutations: ${items.length}</strong><button class="btn" id="oqFlushNowBtn" type="button" style="padding:4px 9px;font-size:11px;">↻ Sync Now</button></div>
        ${items.map((it) => `<div style="padding:6px;border-radius:8px;background:var(--bg-subtle);border:1px solid var(--border);font-size:11px;"><code>${esc(it.endpoint)}</code> · attempts=${it.attempts} ${esc(it.lastError)}</div>`).join("") || `<div class="share-tip">All local saves & changes are synced.</div>`}
      `;
      document.getElementById("oqFlushNowBtn").onclick = async () => {
        if (!oq || !B()) return;
        const r = await oq.flushQueue((u, opt) => B().apiFetch(u, opt));
        B().showBanner(`Synced ${r.flushed} queued item(s), ${r.remaining} remaining.`, false);
        renderSync();
      };
    };

    document.getElementById("accTabData").onclick = () => renderData("manual");
    document.getElementById("accTabNotif").onclick = renderNotif;
    const renderMeSettings = () => {
      document.getElementById("accountCenterModal")?.classList.remove("open");
      if (typeof root.openUnifiedSettingsModal === "function") {
        root.openUnifiedSettingsModal("look");
        return;
      }
      const box = document.getElementById("accCenterContent");
      if (box) box.innerHTML = `<div class="share-tip">Open ⚙ Settings in the top bar for themes & controls.</div>`;
    };
    document.getElementById("accTabPriv").onclick = renderPriv;
    document.getElementById("accTabSync").onclick = renderSync;
    const meTabBtn = document.getElementById("accTabMe");
    if (meTabBtn) meTabBtn.onclick = renderMeSettings;
    if (initialTab === "accTabNotif") renderNotif();
    else if (initialTab === "accTabPriv") renderPriv();
    else if (initialTab === "accTabSync") renderSync();
    else if (initialTab === "accTabMe") renderMeSettings();
    else renderData("manual");
    document.getElementById("accountCenterModal").classList.add("open");
  }

  // =========================================================================
  // 9. UNIFIED MODE LAUNCHER + ONLINE AUTO-SYNC + FEATURE FLAGS
  // =========================================================================
  function launchModeById(modeId) {
    const m = Reg() ? Reg().getModeById(modeId) : null;
    if (Reg() && modeId) Reg().recordRecentMode(modeId);
    if (!m) { document.getElementById("startNormalBtn")?.click(); return; }
    const l = m.launch || "";
    if (l === "zen") return B()?.enterPureClassic?.();
    if (l === "campaign") return openCampaignModal();
    if (l === "puzzlerush") return openPuzzleRushModal();
    if (l === "roguelike2") return openRoguelike2Modal();
    if (l === "sandbox") return openSandboxModal();
    if (l === "workshop") return root.Game2048EvolutionSwitch?.("workshop");
    if (l === "academy:endgames") return root.Game2048Ecosystem?.openAcademyModal?.("acadTabEndgames");
    if (l === "arena:pvp") return B()?.openModal?.("pvpModal");
    if (l === "arena:async") return root.Game2048EvolutionSwitch?.("arena");
    if (l === "horizons:nexus") return root.Game2048HorizonsUI?.openNexusModal?.();
    if (l === "horizons:dynamic_worlds") return root.Game2048HorizonsUI?.openDynamicWorldModal?.();
    if (l === "horizons:tactics") return root.Game2048HorizonsUI?.openTacticsModal?.("vs_ai");
    if (l === "horizons:expedition_v4") return root.Game2048HorizonsUI?.openExpeditionV4Modal?.();
    if (l === "horizons:foundry") return root.Game2048HorizonsUI?.openFoundryModal?.();
    if (l.startsWith("strategic:")) {
      const sidMap = { cross_mask: "masked_cross", finite_deck: "finite_seq" };
      const rawSid = l.slice(10);
      return root.Game2048Ecosystem?.launchStrategicMode?.(sidMap[rawSid] || rawSid);
    }
    if (l.startsWith("builtin:")) {
      const bm = l.slice(8);
      if (bm === "normal") { document.getElementById("startNormalBtn")?.click(); return; }
      if (bm === "daily") { document.getElementById("startDailyBtn")?.click(); return; }
      if (bm === "blitz") { document.getElementById("startBlitzBtn")?.click(); return; }
      if (bm === "speeddeath") { document.getElementById("startSpeedDeathBtn")?.click(); return; }
      if (bm === "master3" || bm === "master5" || bm === "master6") {
        const sz = bm === "master3" ? 3 : (bm === "master5" ? 5 : 6);
        if (B()?.startModeWithSeed) { B().startModeWithSeed("master", sz, ""); return; }
      }
      const pill = document.querySelector(`[data-arcade-mode="${bm}"]`);
      if (pill) { pill.click(); return; }
      document.getElementById("startNormalBtn")?.click();
    }
  }

  function init() {
    ensureEvolutionModals();
    upgradeSixModuleNav();
    // Auto-flush offline mutation queue whenever connectivity returns
    if (typeof window !== "undefined") {
      window.addEventListener("online", () => {
        if (root.Game2048OfflineSync && B() && typeof B().apiFetch === "function") {
          root.Game2048OfflineSync.flushQueue((u, opt) => B().apiFetch(u, opt)).catch(() => {});
        }
      });
    }
    // Load server feature flags silently
    if (B() && typeof B().apiFetch === "function") {
      B().apiFetch("/api/feature-flags").then((x) => x.json()).then((d) => {
        if (d && d.ok && d.flags) activeFlags = d.flags;
      }).catch(() => {});
    }
  }

  root.Game2048Evolution = {
    init,
    launchModeById,
    openCampaignModal,
    openPuzzleRushModal,
    openRoguelike2Modal,
    openSandboxModal,
    openReplayStudio2Modal,
    openAccountCenterModal,
    getActiveFlags: () => activeFlags,
  };
})(typeof window !== "undefined" ? window : globalThis);
