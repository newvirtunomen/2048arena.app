/* 2048 Arena v5.0.0 — Shared Multi-Subdomain Navigation, Unified Settings, Swipe Engine & Cookie Sync */
(function (root) {
  "use strict";

  const PROD_ROOT = "2048arena.app";
  const NATIVE_API_ORIGIN = "https://2048arena.app";
  const PREFS_LS_KEY = "arena2048_prefs_v5";
  const PREFS_COOKIE = "arena_prefs";

  const THEMES = Object.freeze([
    { id: "classic",  zh: "暖纸（默认）", en: "Warm Paper" },
    { id: "minimal",  zh: "素白",         en: "Minimal White" },
    { id: "sage",     zh: "豆沙绿",       en: "Sage Green" },
    { id: "dark",     zh: "静谧黑",       en: "Quiet Dark" },
    { id: "cyber",    zh: "赛博霓虹",     en: "Cyber Neon" },
    { id: "aurora",   zh: "极光幻境",     en: "Aurora" },
    { id: "sunset",   zh: "落日熔金",     en: "Sunset Gold" },
    { id: "sakura",   zh: "樱花初雪",     en: "Sakura Snow" },
    { id: "obsidian", zh: "黑金奢华",     en: "Obsidian Gold" },
    { id: "ocean",    zh: "深海星渊",     en: "Deep Ocean" },
    { id: "matcha",   zh: "京都抹茶",     en: "Kyoto Matcha" },
    { id: "amber",    zh: "琥珀胶片",     en: "Amber Film" },
    { id: "lavender", zh: "薰衣草梦境",   en: "Lavender" },
    { id: "nord",     zh: "北欧极夜",     en: "Nord Night" },
    { id: "espresso", zh: "焦糖拿铁",     en: "Espresso" },
  ]);

  const PORTALS = Object.freeze([
    { id: "home",       sub: "",           path: "/",           file: "index.html",      icon: "🏠", navPillar: false, subZh: "极简大厅与经典 2048",     subEn: "Minimal Lobby & Classic",       en: "Home",       zh: "首页",      "zh-TW": "首頁",      ja: "ホーム",     ko: "홈",       es: "Inicio" },
    { id: "play",       sub: "play",       path: "/play",       file: "play.html",       icon: "🎮", navPillar: true,  subZh: "枢纽 · 战术 · 动态世界 · 38 玩法", subEn: "Nexus · Tactics · Worlds · 38 Modes", en: "Play",       zh: "策略模式",  "zh-TW": "策略模式",  ja: "プレイ",     ko: "플레이",   es: "Jugar" },
    { id: "expedition", sub: "expedition", path: "/expedition", file: "expedition.html", icon: "🧭", navPillar: false, subZh: "6 职业 · 44 遗物 · 无尽远征",  subEn: "6 Roles · 44 Relics · Endless", en: "Expedition", zh: "肉鸽远征",  "zh-TW": "肉鴿遠征",  ja: "遠征",       ko: "원정",     es: "Expedición" },
    { id: "puzzles",    sub: "puzzles",    path: "/puzzles",    file: "puzzles.html",    icon: "🧩", navPillar: false, subZh: "精确求解 · 20 题库 · 每日残局", subEn: "Exact Solvers · 20 Endgames",   en: "Puzzles",    zh: "残局解谜",  "zh-TW": "殘局解謎",  ja: "パズル",     ko: "퍼즐",     es: "Puzles" },
    { id: "arena",      sub: "arena",      path: "/arena",      file: "arena.html",      icon: "🏆", navPillar: true,  subZh: "8 赛制锦标赛 · 全服排行榜",    subEn: "Tournaments · Leaderboards",    en: "Arena",      zh: "竞技场",    "zh-TW": "競技場",    ja: "アリーナ",   ko: "아레나",   es: "Arena" },
    { id: "academy",    sub: "academy",    path: "/academy",    file: "academy.html",    icon: "🎓", navPillar: false, subZh: "6 区域战役 · 12 节策略课",     subEn: "24-Stage Campaign · 12 Lessons", en: "Academy",    zh: "策略学院",  "zh-TW": "策略學院",  ja: "アカデミー", ko: "아카데미", es: "Academia" },
    { id: "workshop",   sub: "workshop",   path: "/workshop",   file: "workshop.html",   icon: "🛠️", navPillar: true,  subZh: "关卡编辑 · ARL 规则 · 社区",   subEn: "Level & ARL Rule Studio",       en: "Create",     zh: "创意工坊",  "zh-TW": "創意工坊",  ja: "クリエイト", ko: "창작",     es: "Crear" },
    { id: "lab",        sub: "lab",        path: "/lab",        file: "lab.html",        icon: "🧪", navPillar: true,  subZh: "11 算法评测 · RL 训练 · SDK",  subEn: "11 AI Agents · RL · SDK",       en: "AI Lab",     zh: "AI 实验室", "zh-TW": "AI 實驗室", ja: "AIラボ",     ko: "AI 연구소", es: "Lab IA" },
    { id: "profile",    sub: "profile",    path: "/profile",    file: "profile.html",    icon: "📈", navPillar: false, subZh: "个人数据 · 成长里程碑 · 回放", subEn: "Data Center · Growth · Replays", en: "Profile",    zh: "档案回放",  "zh-TW": "檔案重播",  ja: "プロフィール", ko: "프로필",  es: "Perfil" },
  ]);
  const SUB_PORTALS = Object.freeze(PORTALS.filter((p) => p.id !== "home"));
  const NAV_PILLARS = Object.freeze(PORTALS.filter((p) => p.navPillar));

  const DEFAULT_PREFS = Object.freeze({
    showDpad: false,        // Swipe is default; users can opt-in to On-Screen D-Pad in Settings
    swipePx: 22,
    uiScale: "normal",      // compact | normal | large
    reducedMotion: false,
    highContrast: false,
    colorblind: false,
    soundOn: true,
    hapticsOn: true,
    analyticsOptOut: false,
  });

  function isProdSubdomainEnv() {
    try {
      const h = (root.location && root.location.hostname || "").toLowerCase();
      return h === PROD_ROOT || h.endsWith("." + PROD_ROOT);
    } catch {
      return false;
    }
  }

  function isCapacitorApp() {
    try {
      if (root.Capacitor && typeof root.Capacitor.isNativePlatform === "function" && root.Capacitor.isNativePlatform()) return true;
      const p = root.location ? root.location.protocol : "";
      const h = (root.location && root.location.hostname || "").toLowerCase();
      const port = root.location ? root.location.port : "";
      return p === "capacitor:" || p === "ionic:" || (h === "localhost" && !port && p === "https:");
    } catch {
      return false;
    }
  }

  function isStaticHtmlOrigin() {
    try {
      if (isProdSubdomainEnv()) return false;
      if (isCapacitorApp()) return true;
      const p = root.location ? root.location.protocol : "";
      const pn = root.location ? (root.location.pathname || "") : "";
      if (p === "file:") return true;
      if (/\.html$/i.test(pn)) return true;
      return false;
    } catch {
      return false;
    }
  }

  function isSpaFallbackMode() {
    try {
      const qs = new URLSearchParams(root.location ? root.location.search : "");
      return qs.get("spa") === "1";
    } catch {
      return false;
    }
  }

  function getCookie(name) {
    try {
      const parts = String(document.cookie || "").split(";");
      for (const p of parts) {
        const idx = p.indexOf("=");
        if (idx > 0 && p.slice(0, idx).trim() === name) {
          return decodeURIComponent(p.slice(idx + 1).trim());
        }
      }
    } catch {}
    return "";
  }

  function setSharedCookie(name, value, maxAgeSec = 2592000) {
    try {
      const dom = isProdSubdomainEnv() ? `; Domain=.${PROD_ROOT}; Secure` : "";
      document.cookie = `${name}=${encodeURIComponent(String(value))}; Path=/; SameSite=Lax; Max-Age=${maxAgeSec}${dom}`;
    } catch {}
  }

  function getLang() {
    const ck = getCookie("arena_lang");
    if (ck) return ck;
    try {
      const ls = localStorage.getItem("game2048_lang_v1");
      if (ls) return ls;
    } catch {}
    if (root.Game2048I18n && typeof root.Game2048I18n.detectBrowserLang === "function") {
      return root.Game2048I18n.detectBrowserLang();
    }
    return "zh";
  }

  function setLang(lang) {
    try { localStorage.setItem("game2048_lang_v1", lang); } catch {}
    setSharedCookie("arena_lang", lang);
  }

  function getTheme() {
    const ck = getCookie("arena_theme");
    if (ck) return ck;
    try { return localStorage.getItem("game2048_theme_v1") || "classic"; } catch { return "classic"; }
  }

  function syncNativeBars(theme) {
    try {
      if (!root.ArenaNativeAuth || typeof root.ArenaNativeAuth.setSystemBarStyle !== "function") return;
      const darkMap = {
        dark: "#18181b", cyber: "#070b18", aurora: "#06131a", sunset: "#1c1022",
        obsidian: "#0c0c0e", ocean: "#06131f", amber: "#1c140e", nord: "#2e3440",
      };
      const lightMap = {
        classic: "#f6f2ea", minimal: "#f8fafc", sage: "#eff4ef", sakura: "#fff5f7",
        matcha: "#f3f6ef", lavender: "#f5f3ff", espresso: "#f7f2ec",
      };
      if (darkMap[theme]) root.ArenaNativeAuth.setSystemBarStyle(darkMap[theme], false);
      else root.ArenaNativeAuth.setSystemBarStyle(lightMap[theme] || "#f6f2ea", true);
    } catch {}
  }

  function setTheme(theme) {
    if (!theme || theme === "__upload__") return;
    if (typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", theme);
    }
    try { localStorage.setItem("game2048_theme_v1", theme); } catch {}
    setSharedCookie("arena_theme", theme);
    syncNativeBars(theme);
  }

  function applySharedTheme() {
    const theme = getTheme();
    if (theme && typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", theme);
      try { localStorage.setItem("game2048_theme_v1", theme); } catch {}
      setSharedCookie("arena_theme", theme);
      syncNativeBars(theme);
    }
    return theme || "classic";
  }

  function getPrefs() {
    let base = Object.assign({}, DEFAULT_PREFS);
    try {
      const rawLs = localStorage.getItem(PREFS_LS_KEY);
      if (rawLs) {
        const parsed = JSON.parse(rawLs);
        if (parsed && typeof parsed === "object") base = Object.assign(base, parsed);
      }
      // Sync legacy keys when present
      const legacySwipe = Number(localStorage.getItem("game2048_swipe_px_v1"));
      if (legacySwipe >= 12 && legacySwipe <= 48) base.swipePx = legacySwipe;
      const legacyHc = localStorage.getItem("game2048_hc_v1");
      if (legacyHc === "1" || legacyHc === "0") base.highContrast = legacyHc === "1";
      const legacyCb = localStorage.getItem("game2048_cb_v1");
      if (legacyCb === "1" || legacyCb === "0") base.colorblind = legacyCb === "1";
      const legacyMuted = localStorage.getItem("game2048_muted_v1");
      if (legacyMuted === "1" || legacyMuted === "0") base.soundOn = legacyMuted !== "1";
      const legacyHaptic = localStorage.getItem("game2048_haptic_v1");
      if (legacyHaptic === "1" || legacyHaptic === "0") base.hapticsOn = legacyHaptic === "1";
    } catch {}
    // Cross-subdomain cookie overrides if present (so subdomain changes reflect everywhere)
    try {
      const ck = getCookie(PREFS_COOKIE);
      if (ck) {
        const c = JSON.parse(ck);
        if (c && typeof c === "object") {
          if (typeof c.dpad === "number") base.showDpad = c.dpad === 1;
          if (typeof c.sp === "number" && c.sp >= 12 && c.sp <= 48) base.swipePx = c.sp;
          if (c.sc === "compact" || c.sc === "normal" || c.sc === "large") base.uiScale = c.sc;
          if (typeof c.rm === "number") base.reducedMotion = c.rm === 1;
          if (typeof c.hc === "number") base.highContrast = c.hc === 1;
          if (typeof c.cb === "number") base.colorblind = c.cb === 1;
          if (typeof c.snd === "number") base.soundOn = c.snd === 1;
          if (typeof c.hap === "number") base.hapticsOn = c.hap === 1;
          if (typeof c.ao === "number") base.analyticsOptOut = c.ao === 1;
        }
      }
    } catch {}
    return base;
  }

  function applyPrefs(prefs = null) {
    const p = prefs || getPrefs();
    if (typeof document !== "undefined") {
      document.documentElement.dataset.showDpad = p.showDpad ? "1" : "0";
      document.documentElement.dataset.uiScale = p.uiScale || "normal";
      document.documentElement.dataset.reducedMotion = p.reducedMotion ? "1" : "0";
      if (document.body) {
        document.body.classList.toggle("hc-mode", Boolean(p.highContrast));
        document.body.classList.toggle("cb-mode", Boolean(p.colorblind));
        document.body.classList.toggle("reduced-motion", Boolean(p.reducedMotion));
      }
    }
    return p;
  }

  function savePrefs(patch = {}) {
    const next = Object.assign(getPrefs(), patch);
    next.swipePx = (Number(next.swipePx) >= 12 && Number(next.swipePx) <= 48) ? Number(next.swipePx) : 22;
    if (!["compact", "normal", "large"].includes(next.uiScale)) next.uiScale = "normal";
    try {
      localStorage.setItem(PREFS_LS_KEY, JSON.stringify(next));
      localStorage.setItem("game2048_swipe_px_v1", String(next.swipePx));
      localStorage.setItem("game2048_hc_v1", next.highContrast ? "1" : "0");
      localStorage.setItem("game2048_cb_v1", next.colorblind ? "1" : "0");
      localStorage.setItem("game2048_muted_v1", next.soundOn ? "0" : "1");
      localStorage.setItem("game2048_haptic_v1", next.hapticsOn ? "1" : "0");
    } catch {}
    setSharedCookie(PREFS_COOKIE, JSON.stringify({
      dpad: next.showDpad ? 1 : 0,
      sp: next.swipePx,
      sc: next.uiScale,
      rm: next.reducedMotion ? 1 : 0,
      hc: next.highContrast ? 1 : 0,
      cb: next.colorblind ? 1 : 0,
      snd: next.soundOn ? 1 : 0,
      hap: next.hapticsOn ? 1 : 0,
      ao: next.analyticsOptOut ? 1 : 0,
    }));
    applyPrefs(next);
    if (typeof root.dispatchEvent === "function") {
      try { root.dispatchEvent(new CustomEvent("arena:prefsChanged", { detail: next })); } catch {}
    }
    return next;
  }

  function portalUrl(portalId, query = "") {
    const p = PORTALS.find((x) => x.id === portalId) || PORTALS[0];
    const qStr = query ? (query.startsWith("?") ? query : `?${query}`) : "";
    if (isProdSubdomainEnv()) {
      const host = p.sub ? `${p.sub}.${PROD_ROOT}` : PROD_ROOT;
      return `https://${host}/${qStr}`;
    }
    if (isStaticHtmlOrigin()) {
      return `./${p.file}${qStr}`;
    }
    return `${p.path}${qStr}`;
  }

  function navigatePortal(portalId, query = "") {
    const dest = portalUrl(portalId, query);
    if (root.location) root.location.assign(dest);
    return dest;
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function isEn() {
    const lg = getLang();
    return lg !== "zh" && lg !== "zh-TW";
  }

  async function apiFetch(path, opts = {}) {
    const headers = Object.assign({}, opts.headers || {});
    try {
      const auth = JSON.parse(localStorage.getItem("game2048_auth_v1") || "null");
      if (auth && auth.sessionToken && !headers["X-Session-Token"]) {
        headers["X-Session-Token"] = auth.sessionToken;
      }
    } catch {}
    const native = isCapacitorApp();
    const targetUrl = (native && typeof path === "string" && path.startsWith("/")) ? (NATIVE_API_ORIGIN + path) : path;
    const init = Object.assign({ credentials: native ? "omit" : "same-origin" }, opts, { headers });
    return fetch(targetUrl, init);
  }

  // Reusable Swipe & Mouse-Drag Gesture Binder for all playable portal boards
  // Direction convention: 0 = Up, 1 = Down, 2 = Left, 3 = Right
  function bindBoardSwipe(el, onDir, opts = {}) {
    if (!el || typeof onDir !== "function" || el.__arenaSwipeBound) return;
    el.__arenaSwipeBound = true;
    el.classList.add("h4-swipeable");

    let startX = 0, startY = 0, active = false, usedTouch = false;

    const finish = (endX, endY) => {
      const dx = endX - startX;
      const dy = endY - startY;
      const thresh = opts.thresholdPx || getPrefs().swipePx || 22;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < thresh) return;
      const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 2) : (dy > 0 ? 1 : 0);
      el.dataset.lastSwipeTs = String(Date.now());
      if (getPrefs().hapticsOn && root.navigator && typeof root.navigator.vibrate === "function") {
        try { root.navigator.vibrate(8); } catch {}
      }
      onDir(dir);
    };

    el.addEventListener("touchstart", (e) => {
      if (typeof opts.canSwipe === "function" && !opts.canSwipe()) { active = false; return; }
      if (e.touches.length !== 1) return;
      usedTouch = true;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      active = true;
    }, { passive: true });

    el.addEventListener("touchmove", (e) => {
      if (!active || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (Math.max(Math.abs(dx), Math.abs(dy)) > 8) e.preventDefault();
    }, { passive: false });

    el.addEventListener("touchend", (e) => {
      if (!active || !e.changedTouches.length) return;
      active = false;
      finish(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
    }, { passive: true });

    el.addEventListener("touchcancel", () => { active = false; }, { passive: true });

    // Desktop mouse / trackpad drag support
    el.addEventListener("pointerdown", (e) => {
      if (usedTouch || e.pointerType === "touch" || e.button !== 0) return;
      if (typeof opts.canSwipe === "function" && !opts.canSwipe()) { active = false; return; }
      startX = e.clientX;
      startY = e.clientY;
      active = true;
    });

    el.addEventListener("pointerup", (e) => {
      if (usedTouch || e.pointerType === "touch" || !active) return;
      active = false;
      finish(e.clientX, e.clientY);
    });

    el.addEventListener("pointercancel", () => { active = false; });
  }

  function wasRecentSwipe(el, windowMs = 280) {
    if (!el || !el.dataset || !el.dataset.lastSwipeTs) return false;
    return (Date.now() - Number(el.dataset.lastSwipeTs)) < windowMs;
  }

  function renderControlHintHtml() {
    const en = isEn();
    return `<div class="portal-swipe-hint">
      <span>👆 ${en ? "Swipe board or use Arrow/WASD keys" : "滑动棋盘或键盘方向键操作"}</span>
      <button type="button" class="portal-hint-btn" data-open-portal-settings="1">⚙ ${en ? "Show Buttons" : "切换按键"}</button>
    </div>`;
  }

  function renderGridHtml(grid, opts = {}) {
    const R = grid.length, C = grid[0].length;
    const terrain = opts.terrain || null;
    const portalCells = opts.portalCells || new Map();
    const telegraphCells = opts.telegraphCells || new Map();
    const clickAttr = opts.clickAttr || "";
    const Dw = root.Game2048DynamicWorlds || null;
    return `<div class="h4-grid" style="grid-template-columns:repeat(${C},1fr);max-width:${opts.maxW || 300}px;">
      ${grid.map((row, r) => row.map((v, c) => {
        const key = `${r},${c}`;
        const tc = terrain && terrain[r] && terrain[r][c] ? terrain[r][c] : { type: "normal" };
        const tMeta = Dw?.TERRAIN_CATALOG?.[tc.type] || { icon: "" };
        const pTag = portalCells.get(key) || "";
        const tg = telegraphCells.get(key) || null;
        const badge = tg
          ? `<span class="h4-ter-badge h4-tg-cell-badge" title="${esc(tg.label || "")}">${esc(tg.icon || "⚠")}</span>`
          : (tc.type !== "normal"
            ? `<span class="h4-ter-badge" title="${esc(tc.type)}">${tMeta.icon}${tc.dir !== undefined ? ["↑", "↓", "←", "→"][tc.dir] : (tc.ttl !== undefined ? tc.ttl : (tc.stored ? `:${tc.stored}` : ""))}</span>`
            : (pTag ? `<span class="h4-ter-badge h4-portal-badge">🌀${esc(pTag)}</span>` : ""));
        const label = v === -1 ? (opts.frostObstacle ? "❄" : "■") : (v === -2 ? "●" : (v === -9 ? "✕" : (v > 0 ? v : "")));
        const valTier = v >= 4096 ? "4096" : String(v);
        const cls = `h4-cell h4-ter-${tc.type}${v < 0 ? " h4-cell-block" : (v > 0 ? " h4-cell-tile" : "")}${tg ? ` h4-cell-telegraph h4-tg-${tg.kind || "warn"}` : ""}`;
        const fs = C >= 5 ? (v >= 1024 ? 10 : 12) : (v >= 1024 ? 14 : (v >= 128 ? 16 : 19));
        return `<div class="${cls}" data-v="${esc(valTier)}" ${clickAttr ? `${clickAttr}="${key}"` : ""} style="font-size:${fs}px;">${badge}<span>${label}</span></div>`;
      }).join("")).join("")}
    </div>`;
  }

  let _portalOpts = {};

  function ensurePortalSettingsModal() {
    if (typeof document === "undefined") return null;
    let modal = document.getElementById("portalSettingsModal");
    if (modal) return modal;
    const en = isEn();
    const lang = getLang();
    const theme = getTheme();
    const p = getPrefs();

    modal = document.createElement("div");
    modal.id = "portalSettingsModal";
    modal.className = "portal-settings-backdrop";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", en ? "Settings" : "设置");
    modal.innerHTML = `
      <div class="portal-settings-dialog">
        <div class="portal-settings-head">
          <h3>⚙ ${en ? "Settings & Menu" : "设置与菜单"}</h3>
          <button type="button" class="portal-settings-close" id="portalSettingsClose" aria-label="Close">×</button>
        </div>
        <div class="portal-settings-body">
          <div class="portal-settings-group">
            <div class="portal-settings-group-title">🎮 ${en ? "Controls" : "操控方式"}</div>
            <div class="portal-settings-note">${en ? "Default: direct board swipe (touch or mouse drag) + keyboard Arrow/WASD." : "默认直接滑动棋盘（触屏滑动 / 鼠标拖拽）与键盘方向键 / WASD。"}</div>
            <label class="portal-settings-row">
              <span>${en ? "Show On-Screen D-Pad Buttons" : "显示屏幕方向按键 (D-Pad)"}</span>
              <input type="checkbox" id="pSetDpad" ${p.showDpad ? "checked" : ""} />
            </label>
            <label class="portal-settings-row">
              <span>${en ? "Swipe Sensitivity" : "滑动灵敏度"}</span>
              <select id="pSetSwipe" class="theme-select" style="padding:4px 8px;font-size:12px;">
                <option value="14" ${p.swipePx === 14 ? "selected" : ""}>${en ? "Sensitive (14px)" : "灵敏 (14px)"}</option>
                <option value="22" ${p.swipePx === 22 ? "selected" : ""}>${en ? "Standard (22px)" : "标准 (22px)"}</option>
                <option value="36" ${p.swipePx === 36 ? "selected" : ""}>${en ? "Safe (36px)" : "防误触 (36px)"}</option>
              </select>
            </label>
          </div>

          <div class="portal-settings-group">
            <div class="portal-settings-group-title">🎨 ${en ? "Appearance & Language" : "外观与语言"}</div>
            <label class="portal-settings-row">
              <span>${en ? "Language" : "界面语言"}</span>
              <select id="portalLangSelect" class="theme-select" aria-label="Language" style="padding:4px 8px;font-size:12px;">
                <option value="zh" ${lang === "zh" ? "selected" : ""}>🌐 简体中文</option>
                <option value="zh-TW" ${lang === "zh-TW" ? "selected" : ""}>🌐 繁體中文</option>
                <option value="en" ${lang === "en" ? "selected" : ""}>🌐 English</option>
                <option value="ja" ${lang === "ja" ? "selected" : ""}>🌐 日本語</option>
                <option value="ko" ${lang === "ko" ? "selected" : ""}>🌐 한국어</option>
                <option value="es" ${lang === "es" ? "selected" : ""}>🌐 Español</option>
              </select>
            </label>
            <label class="portal-settings-row">
              <span>${en ? "Visual Theme" : "视觉主题"}</span>
              <select id="pSetTheme" class="theme-select" style="padding:4px 8px;font-size:12px;">
                ${THEMES.map((t) => `<option value="${t.id}" ${theme === t.id ? "selected" : ""}>${esc(en ? t.en : t.zh)}</option>`).join("")}
              </select>
            </label>
            <label class="portal-settings-row">
              <span>${en ? "Display Scale" : "界面缩放尺寸"}</span>
              <select id="pSetScale" class="theme-select" style="padding:4px 8px;font-size:12px;">
                <option value="compact" ${p.uiScale === "compact" ? "selected" : ""}>${en ? "Compact (Small Screen)" : "紧凑（小屏适配）"}</option>
                <option value="normal" ${!p.uiScale || p.uiScale === "normal" ? "selected" : ""}>${en ? "Standard" : "标准（推荐）"}</option>
                <option value="large" ${p.uiScale === "large" ? "selected" : ""}>${en ? "Comfortable (Large)" : "舒展（大字大屏）"}</option>
              </select>
            </label>
            <label class="portal-settings-row">
              <span>${en ? "High Contrast Mode" : "高对比清晰模式"}</span>
              <input type="checkbox" id="pSetHc" ${p.highContrast ? "checked" : ""} />
            </label>
            <label class="portal-settings-row">
              <span>${en ? "Colorblind-Safe Palette" : "色觉障碍友好配色"}</span>
              <input type="checkbox" id="pSetCb" ${p.colorblind ? "checked" : ""} />
            </label>
            <label class="portal-settings-row">
              <span>${en ? "Reduce Motion" : "减少动态效果"}</span>
              <input type="checkbox" id="pSetRm" ${p.reducedMotion ? "checked" : ""} />
            </label>
          </div>

          <div class="portal-settings-group">
            <div class="portal-settings-group-title">🔊 ${en ? "Feedback & Privacy" : "反馈与隐私"}</div>
            <label class="portal-settings-row">
              <span>${en ? "Sound Effects" : "游戏音效"}</span>
              <input type="checkbox" id="pSetSound" ${p.soundOn ? "checked" : ""} />
            </label>
            <label class="portal-settings-row">
              <span>${en ? "Haptic Vibration" : "触觉震动反馈"}</span>
              <input type="checkbox" id="pSetHaptic" ${p.hapticsOn ? "checked" : ""} />
            </label>
            <label class="portal-settings-row">
              <span>${en ? "Opt Out of Analytics" : "退出匿名分析统计"}</span>
              <input type="checkbox" id="pSetOptOut" ${p.analyticsOptOut ? "checked" : ""} />
            </label>
          </div>

          <div class="portal-settings-group">
            <div class="portal-settings-group-title">🧭 ${en ? "All Sub-Portals & Legal" : "全部子门户与条款"}</div>
            <div class="portal-settings-links">
              <a class="btn-sec" href="${esc(portalUrl("home"))}">🏠 ${en ? "Home" : "极简首页"}</a>
              <a class="btn-sec" href="${esc(portalUrl("home", "launch=normal"))}">▶ ${en ? "Classic 2048" : "经典 2048"}</a>
              ${SUB_PORTALS.map((sp) => `<a class="btn-sec" href="${esc(portalUrl(sp.id))}">${sp.icon} ${esc(sp[lang] || sp.en)}</a>`).join("")}
            </div>
            <div class="portal-settings-legal">
              <a href="/privacy" target="_blank" rel="noopener noreferrer">${en ? "Privacy" : "隐私政策"}</a>
              <span>·</span>
              <a href="/terms" target="_blank" rel="noopener noreferrer">${en ? "Terms" : "服务条款"}</a>
              <span>·</span>
              <a href="/license" target="_blank" rel="noopener noreferrer">${en ? "License" : "开源许可"}</a>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const close = () => modal.classList.remove("open");
    modal.querySelector("#portalSettingsClose").onclick = close;
    modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal.classList.contains("open")) close(); });

    modal.querySelector("#pSetDpad").onchange = (e) => savePrefs({ showDpad: e.target.checked });
    modal.querySelector("#pSetSwipe").onchange = (e) => savePrefs({ swipePx: Number(e.target.value) });
    modal.querySelector("#pSetTheme").onchange = (e) => setTheme(e.target.value);
    modal.querySelector("#pSetScale").onchange = (e) => savePrefs({ uiScale: e.target.value });
    modal.querySelector("#pSetHc").onchange = (e) => savePrefs({ highContrast: e.target.checked });
    modal.querySelector("#pSetCb").onchange = (e) => savePrefs({ colorblind: e.target.checked });
    modal.querySelector("#pSetRm").onchange = (e) => savePrefs({ reducedMotion: e.target.checked });
    modal.querySelector("#pSetSound").onchange = (e) => savePrefs({ soundOn: e.target.checked });
    modal.querySelector("#pSetHaptic").onchange = (e) => savePrefs({ hapticsOn: e.target.checked });
    modal.querySelector("#pSetOptOut").onchange = (e) => {
      const checked = e.target.checked;
      savePrefs({ analyticsOptOut: checked });
      apiFetch("/api/profile/privacy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ analyticsOptOut: checked }),
      }).catch(() => {});
    };
    modal.querySelector("#portalLangSelect").onchange = (e) => {
      setLang(e.target.value);
      if (typeof _portalOpts.onLangChange === "function") _portalOpts.onLangChange(e.target.value);
      else root.location.reload();
    };

    return modal;
  }

  function openPortalSettings() {
    const modal = ensurePortalSettingsModal();
    if (!modal) return;
    const p = getPrefs();
    const dpadEl = modal.querySelector("#pSetDpad");
    const swipeEl = modal.querySelector("#pSetSwipe");
    const themeEl = modal.querySelector("#pSetTheme");
    const scaleEl = modal.querySelector("#pSetScale");
    if (scaleEl) scaleEl.value = p.uiScale || "normal";
    const hcEl = modal.querySelector("#pSetHc");
    const cbEl = modal.querySelector("#pSetCb");
    const rmEl = modal.querySelector("#pSetRm");
    const sndEl = modal.querySelector("#pSetSound");
    const hapEl = modal.querySelector("#pSetHaptic");
    const aoEl = modal.querySelector("#pSetOptOut");
    if (dpadEl) dpadEl.checked = Boolean(p.showDpad);
    if (swipeEl) swipeEl.value = String(p.swipePx);
    if (themeEl) themeEl.value = getTheme();
    if (hcEl) hcEl.checked = Boolean(p.highContrast);
    if (cbEl) cbEl.checked = Boolean(p.colorblind);
    if (rmEl) rmEl.checked = Boolean(p.reducedMotion);
    if (sndEl) sndEl.checked = Boolean(p.soundOn);
    if (hapEl) hapEl.checked = Boolean(p.hapticsOn);
    if (aoEl) aoEl.checked = Boolean(p.analyticsOptOut);
    modal.classList.add("open");
  }

  function mountPortalShell(opts = {}) {
    _portalOpts = opts;
    applySharedTheme();
    applyPrefs();
    const active = opts.active || "home";
    const activePillar = (active === "academy" || active === "expedition" || active === "puzzles")
      ? "play"
      : (active === "create" ? "workshop" : active);
    const lang = getLang();
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.lang = lang === "zh" ? "zh-CN" : lang;
    }
    const hostLabel = isProdSubdomainEnv()
      ? (root.location.hostname || PROD_ROOT)
      : (active === "home" ? PROD_ROOT : `${active}.${PROD_ROOT}`);

    const headerHost = document.getElementById("portalTopbarHost");
    if (headerHost) {
      headerHost.innerHTML = `
        <a class="skip-link" href="#mainPortalLandmark">${isEn() ? "Skip to main content" : "跳至主要内容"}</a>
        <header class="portal-topbar">
          <a class="portal-brand" href="${esc(portalUrl("home"))}" title="${isEn() ? "Beyond 2048. Play, Compete, Create, Research." : "超越 2048 · 游玩、竞技、创作与研究"}">
            <span class="portal-logo" aria-hidden="true"><span>2</span><span>0</span><span>4</span><span>8</span></span>
            <span class="portal-brand-text">
              <strong>2048 Arena</strong>
              <span class="portal-host-tag">${esc(hostLabel)}</span>
            </span>
          </a>
          <nav class="portal-nav" aria-label="2048 Arena Primary Pillars">
            ${NAV_PILLARS.map((p) => {
              const label = p[lang] || p.en;
              const isAct = p.id === activePillar;
              return `<a class="portal-nav-link ${isAct ? "active" : ""}" href="${esc(portalUrl(p.id))}" data-portal-id="${p.id}" ${isAct ? 'aria-current="page"' : ""}>
                <span aria-hidden="true">${p.icon}</span><span>${esc(label)}</span>
              </a>`;
            }).join("")}
          </nav>
          <div class="portal-right">
            <div class="portal-switcher-wrap">
              <button class="portal-settings-btn" id="portalSwitcherBtn" type="button" aria-expanded="false" aria-controls="portalSwitcherPop">⊞ <span>${isEn() ? "Portals" : "门户"}</span></button>
              <div class="portal-switcher-pop" id="portalSwitcherPop" role="menu" aria-label="${isEn() ? "All Sub-Portals" : "全部子门户"}">
                <a class="portal-sw-item ${active === "home" ? "active" : ""}" href="${esc(portalUrl("home"))}" role="menuitem"><span>🏠</span><span><strong>${isEn() ? "Home" : "极简首页"}</strong><small>${isEn() ? "Classic 2048" : "经典模式与入口"}</small></span></a>
                ${SUB_PORTALS.map((sp) => `<a class="portal-sw-item ${sp.id === active ? "active" : ""}" href="${esc(portalUrl(sp.id))}" role="menuitem"><span>${sp.icon}</span><span><strong>${esc(sp[lang] || sp.en)}</strong><small>${esc(isEn() ? sp.subEn : sp.subZh)}</small></span></a>`).join("")}
              </div>
            </div>
            <a class="portal-auth-pill" id="portalAuthPill" href="${esc(portalUrl("home", "login=1"))}">👤 ${isEn() ? "Guest" : "游客"}</a>
            <button class="portal-settings-btn" id="portalSettingsBtn" type="button" aria-label="${isEn() ? "Settings" : "设置"}">⚙ <span>${isEn() ? "Settings" : "设置"}</span></button>
          </div>
        </header>
      `;

      ensurePortalSettingsModal();
      const setBtn = document.getElementById("portalSettingsBtn");
      if (setBtn) setBtn.onclick = () => openPortalSettings();
      const swBtn = document.getElementById("portalSwitcherBtn");
      const swPop = document.getElementById("portalSwitcherPop");
      if (swBtn && swPop) {
        const closeSw = () => { swPop.classList.remove("open"); swBtn.setAttribute("aria-expanded", "false"); };
        swBtn.onclick = (e) => {
          e.stopPropagation();
          const open = !swPop.classList.contains("open");
          swPop.classList.toggle("open", open);
          swBtn.setAttribute("aria-expanded", open ? "true" : "false");
        };
        document.addEventListener("click", (e) => {
          if (swPop.classList.contains("open") && !swPop.contains(e.target) && e.target !== swBtn) closeSw();
        });
        document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSw(); });
      }

      // Delegated click handler for inline "⚙ Show Buttons" swipe hint buttons
      if (!document.__portalSettingsDelegated) {
        document.__portalSettingsDelegated = true;
        document.addEventListener("click", (e) => {
          if (e.target && e.target.closest && e.target.closest("[data-open-portal-settings]")) {
            openPortalSettings();
          }
        });
      }

      // Sync shared cross-subdomain login session via HttpOnly cookie
      apiFetch("/api/auth/whoami").then((r) => r.json()).then((d) => {
        const pill = document.getElementById("portalAuthPill");
        if (pill && d && d.signedIn && d.name) {
          pill.textContent = `👤 ${d.name}`;
          pill.title = `${d.name} (${d.userKey})`;
        }
      }).catch(() => {});
    }

    const subHost = document.getElementById("portalSubbarHost");
    if (subHost && Array.isArray(opts.tabs) && opts.tabs.length) {
      let currentTab = opts.activeTab || opts.tabs[0].id;
      const drawSub = () => {
        subHost.innerHTML = `
          <div class="portal-subbar">
            <div class="portal-subtabs" role="tablist">
              ${opts.tabs.map((t) => `<button type="button" role="tab" aria-selected="${t.id === currentTab}" class="portal-subtab ${t.id === currentTab ? "active" : ""}" data-sub-tab="${esc(t.id)}">${esc(isEn() ? t.en : t.zh)}</button>`).join("")}
            </div>
          </div>
        `;
        subHost.querySelectorAll("[data-sub-tab]").forEach((btn) => {
          btn.onclick = () => {
            currentTab = btn.getAttribute("data-sub-tab");
            drawSub();
            if (typeof opts.onTabChange === "function") opts.onTabChange(currentTab);
          };
        });
      };
      drawSub();
      return { setTab(id) { currentTab = id; drawSub(); if (typeof opts.onTabChange === "function") opts.onTabChange(id); } };
    }
    return null;
  }

  // Keep shared cookies & unified prefs synced on index.html as well
  if (typeof document !== "undefined") {
    applyPrefs();
    document.addEventListener("DOMContentLoaded", () => {
      applyPrefs();
      const langSel = document.getElementById("langToggleBtn");
      if (langSel && !langSel.__portalSyncBound) {
        langSel.__portalSyncBound = true;
        const ckLang = getCookie("arena_lang");
        if (ckLang && langSel.value !== ckLang) {
          langSel.value = ckLang;
          langSel.dispatchEvent(new Event("change"));
        }
        langSel.addEventListener("change", () => setLang(langSel.value));
      }
      const themeSel = document.getElementById("themeSelect");
      if (themeSel && !themeSel.__portalThemeBound) {
        themeSel.__portalThemeBound = true;
        themeSel.addEventListener("change", () => {
          if (themeSel.value && themeSel.value !== "__upload__") setSharedCookie("arena_theme", themeSel.value);
        });
      }
    });
  }

  root.Game2048Portal = {
    PORTALS,
    SUB_PORTALS,
    THEMES,
    PROD_ROOT,
    isProdSubdomainEnv,
    isSpaFallbackMode,
    getCookie,
    setSharedCookie,
    getLang,
    setLang,
    getTheme,
    setTheme,
    getPrefs,
    savePrefs,
    applyPrefs,
    isEn,
    applySharedTheme,
    portalUrl,
    navigatePortal,
    apiFetch,
    esc,
    bindBoardSwipe,
    wasRecentSwipe,
    renderControlHintHtml,
    renderGridHtml,
    openPortalSettings,
    mountPortalShell,
  };
})(typeof window !== "undefined" ? window : globalThis);
