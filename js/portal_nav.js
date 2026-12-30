/* 2048 Arena v4.1.0 — Shared Multi-Subdomain Navigation, Cookie Sync & Portal Shell */
(function (root) {
  "use strict";

  const PROD_ROOT = "2048arena.app";
  const NATIVE_API_ORIGIN = "https://2048arena.app";
  const PORTALS = Object.freeze([
    { id: "home",     sub: "",         path: "/",         file: "index.html",    icon: "🏠", navPillar: false, en: "Home",   zh: "首页",   "zh-TW": "首頁",   ja: "ホーム",   ko: "홈",       es: "Inicio" },
    { id: "play",     sub: "play",     path: "/play",     file: "play.html",     icon: "🎮", navPillar: true,  en: "Play",   zh: "游戏",   "zh-TW": "遊戲",   ja: "プレイ",   ko: "플레이",   es: "Jugar" },
    { id: "arena",    sub: "arena",    path: "/arena",    file: "arena.html",    icon: "🏆", navPillar: true,  en: "Arena",  zh: "竞技场", "zh-TW": "競技場", ja: "アリーナ", ko: "아레나",   es: "Arena" },
    { id: "workshop", sub: "workshop", path: "/workshop", file: "workshop.html", icon: "🛠️", navPillar: true,  en: "Create", zh: "创作",   "zh-TW": "創作",   ja: "クリエイト", ko: "창작",     es: "Crear" },
    { id: "lab",      sub: "lab",      path: "/lab",      file: "lab.html",      icon: "🧪", navPillar: true,  en: "AI Lab", zh: "AI 实验室", "zh-TW": "AI 實驗室", ja: "AIラボ", ko: "AI 연구소", es: "Lab IA" },
    { id: "academy",  sub: "academy",  path: "/academy",  file: "academy.html",  icon: "🎓", navPillar: false, en: "Academy", zh: "学院",  "zh-TW": "學院",   ja: "アカデミー", ko: "아카데미", es: "Academia" },
  ]);
  const NAV_PILLARS = Object.freeze(PORTALS.filter((p) => p.navPillar));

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

  function applySharedTheme() {
    const ck = getCookie("arena_theme");
    let theme = ck;
    if (!theme) {
      try { theme = localStorage.getItem("game2048_theme_v1") || "classic"; } catch { theme = "classic"; }
    }
    if (theme && typeof document !== "undefined") {
      document.documentElement.setAttribute("data-theme", theme);
      try { localStorage.setItem("game2048_theme_v1", theme); } catch {}
      setSharedCookie("arena_theme", theme);
    }
    return theme || "classic";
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

  function renderGridHtml(grid, opts = {}) {
    const R = grid.length, C = grid[0].length;
    const terrain = opts.terrain || null;
    const portalCells = opts.portalCells || new Map();
    const clickAttr = opts.clickAttr || "";
    const Dw = root.Game2048DynamicWorlds || null;
    return `<div class="h4-grid" style="grid-template-columns:repeat(${C},1fr);max-width:${opts.maxW || 280}px;">
      ${grid.map((row, r) => row.map((v, c) => {
        const tc = terrain && terrain[r] && terrain[r][c] ? terrain[r][c] : { type: "normal" };
        const tMeta = Dw?.TERRAIN_CATALOG?.[tc.type] || { icon: "" };
        const pTag = portalCells.get(`${r},${c}`) || "";
        const badge = tc.type !== "normal"
          ? `<span class="h4-ter-badge" title="${esc(tc.type)}">${tMeta.icon}${tc.dir !== undefined ? ["↑", "↓", "←", "→"][tc.dir] : (tc.ttl !== undefined ? tc.ttl : (tc.stored ? `:${tc.stored}` : ""))}</span>`
          : (pTag ? `<span class="h4-ter-badge h4-portal-badge">🌀${esc(pTag)}</span>` : "");
        const label = v === -1 ? "■" : (v === -9 ? "✕" : (v > 0 ? v : ""));
        const cls = `h4-cell h4-ter-${tc.type}${v < 0 ? " h4-cell-block" : (v > 0 ? " h4-cell-tile" : "")}`;
        return `<div class="${cls}" ${clickAttr ? `${clickAttr}="${r},${c}"` : ""} style="font-size:${C >= 5 ? 11.5 : 15}px;">${badge}<span>${label}</span></div>`;
      }).join("")).join("")}
    </div>`;
  }

  function mountPortalShell(opts = {}) {
    applySharedTheme();
    const active = opts.active || "home";
    const activePillar = active === "academy" ? "play" : (active === "create" ? "workshop" : active);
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
            <a class="portal-auth-pill" id="portalAuthPill" href="${esc(portalUrl("home", "login=1"))}">👤 ${isEn() ? "Guest" : "游客"}</a>
            <select class="btn-sec" id="portalLangSelect" aria-label="Language" style="padding:4px 6px;font-size:11px;cursor:pointer;">
              <option value="zh" ${lang === "zh" ? "selected" : ""}>🌐 简中</option>
              <option value="zh-TW" ${lang === "zh-TW" ? "selected" : ""}>🌐 繁中</option>
              <option value="en" ${lang === "en" ? "selected" : ""}>🌐 EN</option>
              <option value="ja" ${lang === "ja" ? "selected" : ""}>🌐 日本語</option>
              <option value="ko" ${lang === "ko" ? "selected" : ""}>🌐 한국어</option>
              <option value="es" ${lang === "es" ? "selected" : ""}>🌐 ES</option>
            </select>
          </div>
        </header>
      `;

      const sel = document.getElementById("portalLangSelect");
      if (sel) {
        sel.onchange = () => {
          setLang(sel.value);
          if (typeof opts.onLangChange === "function") opts.onLangChange(sel.value);
          else root.location.reload();
        };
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
            <a class="btn-sec" href="${esc(portalUrl("home", "launch=normal"))}" style="padding:4px 9px;font-size:11px;text-decoration:none;white-space:nowrap;">▶ ${isEn() ? "Classic 2048" : "返回经典 2048"}</a>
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

  // Also keep shared cookies synced whenever index.html changes language or theme
  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", () => {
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
    PROD_ROOT,
    isProdSubdomainEnv,
    isSpaFallbackMode,
    getCookie,
    setSharedCookie,
    getLang,
    setLang,
    isEn,
    applySharedTheme,
    portalUrl,
    navigatePortal,
    apiFetch,
    esc,
    renderGridHtml,
    mountPortalShell,
  };
})(typeof window !== "undefined" ? window : globalThis);
