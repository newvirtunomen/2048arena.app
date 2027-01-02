/* 2048 Arena v6.0.0 — Shared Multi-Subdomain Navigation, SVG Icons, Ctrl+K Command Palette, Unified Settings, Swipe Engine & Cookie Sync */
(function (root) {
  "use strict";

  const PROD_ROOT = "2048arena.app";
  const NATIVE_API_ORIGIN = "https://2048arena.app";
  const PREFS_LS_KEY = "arena2048_prefs_v5";
  const PREFS_COOKIE = "arena_prefs";

  // Unified crisp SVG Icon Registry (zero raw-emoji nav/control inconsistency)
  const SVG_ICONS = Object.freeze({
    home:       `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>`,
    community:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
    play:       `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/></svg>`,
    expedition: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5"/></svg>`,
    puzzles:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h4a2 2 0 1 1 4 0h4a1 1 0 0 1 1 1v4a2 2 0 1 1 0 4v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/></svg>`,
    arena:      `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h12v5a6 6 0 0 1-12 0V4Z"/><path d="M6 6H3v2a3 3 0 0 0 3 3M18 6h3v2a3 3 0 0 1-3 3M12 15v5M8 20h8"/></svg>`,
    academy:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m2 9 10-5 10 5-10 5-10-5Z"/><path d="M6 11v5c0 2 3 3.5 6 3.5s6-1.5 6-3.5v-5"/></svg>`,
    workshop:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.6 5.6a2 2 0 1 0 2.8 2.8l5.6-5.6a4 4 0 0 0 5.4-5.4l-2.1 2.1-2.8-2.8 2.1-2.1Z"/></svg>`,
    lab:        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v5.5L4.8 18A2 2 0 0 0 6.5 21h11a2 2 0 0 0 1.7-3L14 8.5V3"/><path d="M7.5 15h9"/></svg>`,
    profile:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>`,
    developer:  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>`,
    search:     `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>`,
    grid:       `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
    settings:   `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h.1a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>`,
    wifiOff:    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="2" y1="2" x2="22" y2="22"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5a15 15 0 0 1 11.3 3.8"/></svg>`,
  });

  const AVATAR_PRESET_MAP = Object.freeze({
    tile2048: { bg: "linear-gradient(135deg,#fbbf24,#ea580c)", glyph: "2048" },
    crown:    { bg: "linear-gradient(135deg,#f59e0b,#b45309)", glyph: "♛" },
    fox:      { bg: "linear-gradient(135deg,#fb923c,#dc2626)", glyph: "🦊" },
    cat:      { bg: "linear-gradient(135deg,#f472b6,#db2777)", glyph: "🐱" },
    robot:    { bg: "linear-gradient(135deg,#38bdf8,#2563eb)", glyph: "🤖" },
    dragon:   { bg: "linear-gradient(135deg,#ef4444,#991b1b)", glyph: "🐉" },
    owl:      { bg: "linear-gradient(135deg,#a78bfa,#6d28d9)", glyph: "🦉" },
    astronaut:{ bg: "linear-gradient(135deg,#60a5fa,#1d4ed8)", glyph: "👩‍🚀" },
    ninja:    { bg: "linear-gradient(135deg,#475569,#0f172a)", glyph: "🥷" },
    wizard:   { bg: "linear-gradient(135deg,#8b5cf6,#4c1d95)", glyph: "🧙" },
    star:     { bg: "linear-gradient(135deg,#facc15,#d97706)", glyph: "★" },
    diamond:  { bg: "linear-gradient(135deg,#2dd4bf,#0d9488)", glyph: "◆" },
  });

  function getLocalUser() {
    let name = "";
    let signedIn = false;
    let avatar = "tile2048";
    try {
      const av = localStorage.getItem("game2048_avatar_v1");
      if (av) avatar = av;
    } catch {}
    try {
      const raw = localStorage.getItem("game2048_sync_creds_v1");
      if (raw) {
        const c = JSON.parse(raw);
        if (c && c.name) {
          name = String(c.name);
          signedIn = true;
          if (c.avatar) avatar = c.avatar;
        }
      }
    } catch {}
    return { signedIn, name: name || tShell("guest"), avatar };
  }

  function renderMyAvatarHtml(size = 26, avatarOverride = null) {
    const av = avatarOverride || getLocalUser().avatar || "tile2048";
    if (root.Game2048Avatar && typeof root.Game2048Avatar.renderAvatarHtml === "function") {
      return root.Game2048Avatar.renderAvatarHtml(av, size);
    }
    if (typeof av === "string" && av.startsWith("data:image/")) {
      return `<img src="${esc(av)}" alt="" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover;display:block;" />`;
    }
    const p = AVATAR_PRESET_MAP[av] || AVATAR_PRESET_MAP.tile2048;
    const fs = p.glyph.length > 2 ? Math.max(8, Math.round(size * 0.34)) : Math.round(size * 0.56);
    return `<span style="width:${size}px;height:${size}px;border-radius:50%;background:${p.bg};color:#fff;display:inline-flex;align-items:center;justify-content:center;font-size:${fs}px;font-weight:900;line-height:1;box-shadow:inset 0 1px 0 rgba(255,255,255,0.3);">${esc(p.glyph)}</span>`;
  }

  function icon(name) {
    const svg = SVG_ICONS[name] || SVG_ICONS.grid;
    return `<span class="ds-icon" aria-hidden="true">${svg}</span>`;
  }

  // 6-language shell UI strings (eliminating binary zh/en limitation across all sub-portals)
  const SHELL_I18N = Object.freeze({
    zh:      { portals: "门户", guest: "游客", settings: "设置", search: "搜索", skip: "跳至主要内容", offline: "当前处于离线模式 — 单机玩法与本地存档可正常运行，联网后自动同步。", cmdPh: "搜索门户、玩法模式、AI 算法或快捷操作…", cmdEmpty: "未找到匹配项", retry: "重试" },
    "zh-TW": { portals: "門戶", guest: "遊客", settings: "設定", search: "搜尋", skip: "跳至主要內容", offline: "目前為離線模式 — 單機玩法與本地存檔正常運行，連線後自動同步。", cmdPh: "搜尋門戶、玩法模式、AI 演算法或快捷操作…", cmdEmpty: "找不到相符項目", retry: "重試" },
    en:      { portals: "Portals", guest: "Guest", settings: "Settings", search: "Search", skip: "Skip to main content", offline: "Offline Mode — Local gameplay & saves work normally; sync resumes when online.", cmdPh: "Search portals, game modes, AI agents, themes, or actions…", cmdEmpty: "No matching results", retry: "Retry" },
    ja:      { portals: "ポータル", guest: "ゲスト", settings: "設定", search: "検索", skip: "メインコンテンツへ", offline: "オフラインモード — ローカルプレイと保存は利用可能です。", cmdPh: "ポータル・モード・AI・テーマを検索…", cmdEmpty: "一致する結果がありません", retry: "再試行" },
    ko:      { portals: "포털", guest: "게스트", settings: "설정", search: "검색", skip: "본문으로 건너뛰기", offline: "오프라인 모드 — 로컬 플레이와 저장이 정상 작동합니다.", cmdPh: "포털, 게임 모드, AI, 테마 검색…", cmdEmpty: "일치하는 항목이 없습니다", retry: "다시 시도" },
    es:      { portals: "Portales", guest: "Invitado", settings: "Ajustes", search: "Buscar", skip: "Ir al contenido principal", offline: "Modo sin conexión — El juego local y los guardados funcionan normalmente.", cmdPh: "Buscar portales, modos, IA, temas o acciones…", cmdEmpty: "Sin resultados", retry: "Reintentar" },
  });
  function tShell(key) {
    const lang = getLang();
    return (SHELL_I18N[lang] && SHELL_I18N[lang][key]) || SHELL_I18N.en[key] || key;
  }

  const THEMES = Object.freeze([
    { id: "system",   zh: "跟随系统",     en: "System (Auto)" },
    { id: "classic",  zh: "暖纸（默认）", en: "Warm Paper" },
    { id: "minimal",  zh: "素白",         en: "Minimal White" },
    { id: "sage",     zh: "豆沙绿",       en: "Sage Green" },
    { id: "dark",     zh: "静谧黑",       en: "Quiet Dark" },
    { id: "oled",     zh: "OLED 纯黑",    en: "OLED Pure Black" },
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

  const BOARD_THEMES = Object.freeze([
    { id: "classic",       zh: "经典棋盘",   en: "Classic Board" },
    { id: "minimal",       zh: "极简浅灰",   en: "Minimal Gray" },
    { id: "high-contrast", zh: "高对比黑框", en: "High-Contrast" },
    { id: "neon",          zh: "霓虹深空",   en: "Neon Grid" },
  ]);

  const PORTALS = Object.freeze([
    { id: "home",       sub: "",           path: "/",           file: "index.html",      icon: "🏠", iconName: "home",       navPillar: true,  subZh: "极简大厅与经典 2048",           subEn: "Minimal Lobby & Classic",       en: "Lobby",      zh: "大厅",      "zh-TW": "大廳",      ja: "ロビー",     ko: "로비",     es: "Inicio" },
    { id: "play",       sub: "play",       path: "/play",       file: "play.html",       icon: "🎮", iconName: "play",       navPillar: false, subZh: "枢纽 · 战术 · 动态世界 · 41 玩法", subEn: "Nexus · Tactics · Worlds · 41 Modes", en: "Play",       zh: "策略模式",  "zh-TW": "策略模式",  ja: "プレイ",     ko: "플레이",   es: "Jugar" },
    { id: "expedition", sub: "expedition", path: "/expedition", file: "expedition.html", icon: "🧭", iconName: "expedition", navPillar: true,  subZh: "6 职业 · 44 遗物 · 无尽远征",    subEn: "6 Roles · 44 Relics · Endless", en: "Spire",      zh: "远征",      "zh-TW": "遠征",      ja: "遠征",       ko: "원정",     es: "Expedición" },
    { id: "puzzles",    sub: "puzzles",    path: "/puzzles",    file: "puzzles.html",    icon: "🧩", iconName: "puzzles",    navPillar: false, subZh: "精确求解 · 20 题库 · 每日残局",  subEn: "Exact Solvers · 20 Endgames",   en: "Puzzles",    zh: "残局解谜",  "zh-TW": "殘局解謎",  ja: "パズル",     ko: "퍼즐",     es: "Puzles" },
    { id: "arena",      sub: "arena",      path: "/arena",      file: "arena.html",      icon: "🏆", iconName: "arena",      navPillar: true,  subZh: "8 赛制锦标赛 · 全服排行榜",      subEn: "Tournaments · Leaderboards",    en: "Arena",      zh: "竞技",      "zh-TW": "競技",      ja: "アリーナ",   ko: "아레나",   es: "Arena" },
    { id: "academy",    sub: "academy",    path: "/academy",    file: "academy.html",    icon: "🎓", iconName: "academy",    navPillar: false, subZh: "6 区域战役 · 12 节策略课",       subEn: "24-Stage Campaign · 12 Lessons", en: "Academy",    zh: "策略学院",  "zh-TW": "策略學院",  ja: "アカデミー", ko: "아카데미", es: "Academia" },
    { id: "workshop",   sub: "workshop",   path: "/workshop",   file: "workshop.html",   icon: "🛠️", iconName: "workshop",   navPillar: false, subZh: "关卡编辑 · ARL 规则 · 社区",     subEn: "Level & ARL Rule Studio",       en: "Create",     zh: "创意工坊",  "zh-TW": "創意工坊",  ja: "クリエイト", ko: "창작",     es: "Crear" },
    { id: "lab",        sub: "lab",        path: "/lab",        file: "lab.html",        icon: "🧪", iconName: "lab",        navPillar: false, subZh: "11 算法评测 · RL 训练 · 研究",   subEn: "11 AI Agents · RL · Research",  en: "AI Lab",     zh: "AI 实验室", "zh-TW": "AI 實驗室", ja: "AIラボ",     ko: "AI 연구소", es: "Lab IA" },
    { id: "profile",    sub: "profile",    path: "/profile",    file: "profile.html",    icon: "📈", iconName: "profile",    navPillar: false, subZh: "个人数据 · 成长里程碑 · 回放",   subEn: "Data Center · Growth · Replays", en: "Profile",    zh: "档案回放",  "zh-TW": "檔案重播",  ja: "プロフィール", ko: "프로필",  es: "Perfil" },
    { id: "developer",  sub: "developer",  path: "/developer",  file: "developer.html",  icon: "💻", iconName: "developer",  navPillar: false, subZh: "SDK · API 文档 · 模型格式 · 开源", subEn: "JS/Python SDK · API · Open Source", en: "Developer",  zh: "开发者中心", "zh-TW": "開發者中心", ja: "開発者",     ko: "개발자",   es: "Desarrollador" },
  ]);
  const EXPLORE_PILLAR = Object.freeze({
    id: "explore", sub: "explore", path: "/explore", file: "explore.html", icon: "👤", iconName: "profile", navPillar: true,
    subZh: "个人主页 · 设置 · 工具中心", subEn: "Profile · Settings · Tools",
    en: "Me", zh: "我的", "zh-TW": "我的", ja: "マイ", ko: "나", es: "Yo",
  });
  const PLAY_PILLAR = Object.freeze({
    id: "play", sub: "play", path: "/play", file: "play.html", icon: "🎮", iconName: "play", navPillar: true,
    subZh: "全部 40+ 玩法合集", subEn: "All 40+ Game Modes",
    en: "Modes", zh: "玩法", "zh-TW": "玩法", ja: "モード", ko: "모드", es: "Modos",
  });
  const COMMUNITY_PILLAR = Object.freeze({
    id: "community", sub: "community", path: "/community", file: "community.html", icon: "💬", iconName: "community", navPillar: true,
    subZh: "好友约战 · 社区广场 · 工坊精选", subEn: "Friends · Plaza · Levels",
    en: "Community", zh: "社区", "zh-TW": "社群", ja: "コミュニティ", ko: "커뮤니티", es: "Comunidad",
  });
  const SUB_PORTALS = Object.freeze(PORTALS.filter((p) => p.id !== "home"));
  const NAV_PILLARS = Object.freeze([
    PORTALS.find((p) => p.id === "home"),
    PLAY_PILLAR,
    PORTALS.find((p) => p.id === "expedition"),
    COMMUNITY_PILLAR,
    EXPLORE_PILLAR,
  ]);

  const DEFAULT_PREFS = Object.freeze({
    showDpad: false,        // Swipe is default; users can opt-in to On-Screen D-Pad in Settings
    swipePx: 22,
    uiScale: "normal",      // compact | normal | large
    boardTheme: "classic",  // classic | minimal | high-contrast | neon (independent from platform theme)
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

  function applyLangDir(lang) {
    if (typeof document === "undefined") return;
    const code = (root.Game2048I18n && typeof root.Game2048I18n.normalizeLang === "function")
      ? root.Game2048I18n.normalizeLang(lang)
      : String(lang || "en");
    const isRtl = code === "ar" || code === "he";
    document.documentElement.dir = isRtl ? "rtl" : "ltr";
    document.documentElement.lang = code === "zh" ? "zh-CN" : code;
  }

  function getLang() {
    const ck = getCookie("arena_lang");
    if (ck) { applyLangDir(ck); return ck; }
    try {
      const ls = localStorage.getItem("game2048_lang_v1");
      if (ls) { applyLangDir(ls); return ls; }
    } catch {}
    if (root.Game2048I18n && typeof root.Game2048I18n.detectBrowserLang === "function") {
      const det = root.Game2048I18n.detectBrowserLang();
      applyLangDir(det);
      return det;
    }
    applyLangDir("en");
    return "en";
  }

  function setLang(lang) {
    const code = (root.Game2048I18n && typeof root.Game2048I18n.normalizeLang === "function")
      ? root.Game2048I18n.normalizeLang(lang)
      : String(lang || "en");
    try { localStorage.setItem("game2048_lang_v1", code); } catch {}
    setSharedCookie("arena_lang", code);
    applyLangDir(code);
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
        classic: "#0b0f1c", system: "#0b0f1c",
        dark: "#18181b", oled: "#000000", cyber: "#070b18", aurora: "#06131a", sunset: "#1c1022",
        obsidian: "#0c0c0e", ocean: "#06131f", amber: "#1c140e", nord: "#2e3440",
      };
      const lightMap = {
        minimal: "#f8fafc", sage: "#eff4ef", sakura: "#fff5f7",
        matcha: "#f3f6ef", lavender: "#f5f3ff", espresso: "#f7f2ec",
      };
      if (lightMap[theme]) root.ArenaNativeAuth.setSystemBarStyle(lightMap[theme], true);
      else root.ArenaNativeAuth.setSystemBarStyle(darkMap[theme] || "#0b0f1c", false);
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
          if (c.bt && ["classic", "minimal", "high-contrast", "neon"].includes(c.bt)) base.boardTheme = c.bt;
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
      document.documentElement.dataset.boardTheme = p.boardTheme || "classic";
      document.documentElement.dataset.reducedMotion = p.reducedMotion ? "1" : "0";
      if (p.highContrast) document.documentElement.setAttribute("data-a11y", "high-contrast");
      else document.documentElement.removeAttribute("data-a11y");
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
    if (!["classic", "minimal", "high-contrast", "neon"].includes(next.boardTheme)) next.boardTheme = "classic";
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
      bt: next.boardTheme,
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
    const qStr = query ? (query.startsWith("?") ? query : `?${query}`) : "";
    if (portalId === "explore") {
      if (isProdSubdomainEnv()) return `https://${PROD_ROOT}/explore${qStr}`;
      if (isStaticHtmlOrigin()) return `./explore.html${qStr}`;
      return `/explore${qStr}`;
    }
    if (portalId === "community") {
      if (isProdSubdomainEnv()) return `https://${PROD_ROOT}/community${qStr}`;
      if (isStaticHtmlOrigin()) return `./community.html${qStr}`;
      return `/community${qStr}`;
    }
    const p = PORTALS.find((x) => x.id === portalId) || PORTALS[0];
    if (isProdSubdomainEnv()) {
      const host = p.sub ? `${p.sub}.${PROD_ROOT}` : PROD_ROOT;
      return `https://${host}/${qStr}`;
    }
    if (isStaticHtmlOrigin()) {
      return `./${p.file}${qStr}`;
    }
    return `${p.path}${qStr}`;
  }

  function legalUrl(page) {
    const clean = String(page || "privacy").replace(/^\/|\.html$/gi, "");
    if (isProdSubdomainEnv()) return `https://${PROD_ROOT}/${clean}`;
    if (isStaticHtmlOrigin()) return `./${clean}.html`;
    return `/${clean}`;
  }

  const BESPOKE_MODE_PORTALS = Object.freeze({
    roguelike: "expedition",
    expedition: "expedition",
    expedition_v4: "expedition",
    puzzle_foundry: "puzzles",
    endgames: "puzzles",
    puzzlerush: "puzzles",
    campaign: "academy",
    workshop_rules: "workshop",
    pvp: "arena",
    async_challenge: "arena",
  });

  function modeUrl(modeId, query = "") {
    const id = String(modeId || "normal").trim().toLowerCase();
    if (BESPOKE_MODE_PORTALS[id]) return portalUrl(BESPOKE_MODE_PORTALS[id], query);
    const qClean = query ? query.replace(/^\?/, "") : "";
    if (isProdSubdomainEnv()) {
      return `https://play.${PROD_ROOT}/mode/${encodeURIComponent(id)}${qClean ? `?${qClean}` : ""}`;
    }
    if (isStaticHtmlOrigin()) {
      return `./mode.html?id=${encodeURIComponent(id)}${qClean ? `&${qClean}` : ""}`;
    }
    return `/mode/${encodeURIComponent(id)}${qClean ? `?${qClean}` : ""}`;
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
      let tok = "";
      try { tok = String(localStorage.getItem("game2048_session_token_v1") || "").trim(); } catch {}
      if (!tok) {
        const auth = JSON.parse(localStorage.getItem("game2048_auth_v1") || "null");
        if (auth && auth.sessionToken) tok = String(auth.sessionToken).trim();
      }
      if (tok && !headers["X-Session-Token"]) {
        headers["X-Session-Token"] = tok;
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
        const label = v === -9 ? (opts.editMode ? "∅" : "") : (v === -1 ? (opts.frostObstacle ? "❄" : "■") : (v === -2 ? "●" : (v > 0 ? v : "")));
        const valTier = v >= 4096 ? "4096" : String(v);
        const voidStyle = v === -9 ? (opts.editMode ? "opacity:0.28;border:1.5px dashed rgba(255,255,255,0.35);background:transparent;" : "visibility:hidden;pointer-events:none;") : "";
        const cls = `h4-cell h4-ter-${tc.type}${v < 0 ? " h4-cell-block" : (v > 0 ? " h4-cell-tile" : "")}${tg ? ` h4-cell-telegraph h4-tg-${tg.kind || "warn"}` : ""}`;
        const fs = C >= 5 ? (v >= 1024 ? 10 : 12) : (v >= 1024 ? 14 : (v >= 128 ? 16 : 19));
        return `<div class="${cls}" data-v="${esc(valTier)}" ${clickAttr ? `${clickAttr}="${key}"` : ""} style="font-size:${fs}px;${voidStyle}">${badge}<span>${label}</span></div>`;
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
            <div class="portal-settings-group-title">🔍 ${en ? "Quick Search" : "快速搜索"}</div>
            <button type="button" class="btn-sec" id="portalSettingsQuickSearch" style="width:100%;display:flex;align-items:center;justify-content:space-between;padding:9px 12px;border-radius:11px;font-size:12.5px;font-weight:700;">
              <span>${en ? "Search 40+ modes, AI tools & themes..." : "快速搜索 40+ 玩法、AI 工具与主题…"}</span>
              <span style="opacity:0.65;font-size:11px;">Ctrl+K</span>
            </button>
          </div>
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
                ${((root.Game2048I18n && Array.isArray(root.Game2048I18n.SUPPORTED_LANGS)) ? root.Game2048I18n.SUPPORTED_LANGS : [
                  { code: "en", label: "English" }, { code: "zh", label: "简体中文" }, { code: "zh-TW", label: "繁體中文" },
                  { code: "ja", label: "日本語" }, { code: "ko", label: "한국어" }, { code: "es", label: "Español" },
                  { code: "fr", label: "Français" }, { code: "de", label: "Deutsch" }, { code: "pt", label: "Português" },
                  { code: "pt-BR", label: "Português (Brasil)" }, { code: "ru", label: "Русский" }, { code: "ar", label: "العربية" },
                  { code: "he", label: "עברית" }, { code: "hi", label: "हिन्दी" }, { code: "id", label: "Bahasa Indonesia" },
                  { code: "vi", label: "Tiếng Việt" }, { code: "th", label: "ไทย" }, { code: "tr", label: "Türkçe" },
                  { code: "it", label: "Italiano" }, { code: "nl", label: "Nederlands" }, { code: "pl", label: "Polski" },
                  { code: "uk", label: "Українська" }, { code: "ms", label: "Bahasa Melayu" }, { code: "sv", label: "Svenska" },
                ]).map((l) => `<option value="${esc(l.code)}" ${lang === l.code ? "selected" : ""}>${esc(l.label)}</option>`).join("")}
              </select>
            </label>
            <label class="portal-settings-row">
              <span>${en ? "Visual Theme" : "视觉主题"}</span>
              <select id="pSetTheme" class="theme-select" style="padding:4px 8px;font-size:12px;">
                ${THEMES.map((t) => `<option value="${t.id}" ${theme === t.id ? "selected" : ""}>${esc(en ? t.en : t.zh)}</option>`).join("")}
              </select>
            </label>
            <label class="portal-settings-row">
              <span>${en ? "Board Theme" : "棋盘样式"}</span>
              <select id="pSetBoardTheme" class="theme-select" style="padding:4px 8px;font-size:12px;">
                ${BOARD_THEMES.map((bt) => `<option value="${bt.id}" ${(p.boardTheme || "classic") === bt.id ? "selected" : ""}>${esc(en ? bt.en : bt.zh)}</option>`).join("")}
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
              <a href="${esc(legalUrl("privacy"))}" ${isStaticHtmlOrigin() ? "" : 'target="_blank" rel="noopener noreferrer"'}>${en ? "Privacy" : "隐私政策"}</a>
              <span>·</span>
              <a href="${esc(legalUrl("terms"))}" ${isStaticHtmlOrigin() ? "" : 'target="_blank" rel="noopener noreferrer"'}>${en ? "Terms" : "服务条款"}</a>
              <span>·</span>
              <a href="${esc(legalUrl("license"))}" ${isStaticHtmlOrigin() ? "" : 'target="_blank" rel="noopener noreferrer"'}>${en ? "License" : "开源许可"}</a>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const close = () => modal.classList.remove("open");
    modal.querySelector("#portalSettingsClose").onclick = close;
    const qsBtn = modal.querySelector("#portalSettingsQuickSearch");
    if (qsBtn) qsBtn.onclick = () => { close(); openCommandPalette(); };
    modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal.classList.contains("open")) close(); });

    modal.querySelector("#pSetDpad").onchange = (e) => savePrefs({ showDpad: e.target.checked });
    modal.querySelector("#pSetSwipe").onchange = (e) => savePrefs({ swipePx: Number(e.target.value) });
    modal.querySelector("#pSetTheme").onchange = (e) => setTheme(e.target.value);
    const btSel = modal.querySelector("#pSetBoardTheme");
    if (btSel) btSel.onchange = (e) => savePrefs({ boardTheme: e.target.value });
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
    const btEl = modal.querySelector("#pSetBoardTheme");
    if (btEl) btEl.value = p.boardTheme || "classic";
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

  // Screen-reader aria-live announcer + State UI Helpers + Global Ctrl+K Command Palette
  function announce(msg) {
    if (typeof document === "undefined" || !msg) return;
    let el = document.getElementById("arenaLiveAnnouncer");
    if (!el) {
      el = document.createElement("div");
      el.id = "arenaLiveAnnouncer";
      el.className = "sr-only";
      el.setAttribute("aria-live", "polite");
      el.setAttribute("aria-atomic", "true");
      document.body.appendChild(el);
    }
    el.textContent = "";
    requestAnimationFrame(() => { el.textContent = String(msg); });
  }

  function renderSkeleton(lines = 3) {
    return `<div style="display:flex;flex-direction:column;gap:8px;width:100%;">${Array.from({ length: lines }, () => `<div class="ds-skeleton"></div>`).join("")}</div>`;
  }

  function renderEmptyState(msg, actionHtml = "") {
    return `<div class="ds-empty" role="status">${esc(msg)}${actionHtml ? `<div style="margin-top:8px;">${actionHtml}</div>` : ""}</div>`;
  }

  function renderErrorState(msg, retryId = "") {
    return `<div class="ds-error" role="alert"><strong>${esc(msg)}</strong>${retryId ? `<div style="margin-top:8px;"><button class="btn-sec" type="button" id="${esc(retryId)}">${esc(tShell("retry"))}</button></div>` : ""}</div>`;
  }

  function ensureCommandPalette() {
    if (typeof document === "undefined") return null;
    let ov = document.getElementById("arenaCmdOverlay");
    if (ov) return ov;
    ov = document.createElement("div");
    ov.id = "arenaCmdOverlay";
    ov.className = "ds-cmd-overlay";
    ov.setAttribute("role", "dialog");
    ov.setAttribute("aria-modal", "true");
    ov.setAttribute("aria-label", "Command Palette");
    ov.innerHTML = `
      <div class="ds-cmd-palette">
        <div class="ds-cmd-head">
          ${icon("search")}
          <input class="ds-cmd-input" id="arenaCmdInput" type="search" autocomplete="off" placeholder="${esc(tShell("cmdPh"))}" />
          <span class="ds-cmd-kbd">ESC</span>
        </div>
        <div class="ds-cmd-list" id="arenaCmdList" role="listbox"></div>
      </div>
    `;
    document.body.appendChild(ov);
    const input = ov.querySelector("#arenaCmdInput");
    const listEl = ov.querySelector("#arenaCmdList");
    let activeIdx = 0;
    let curItems = [];

    const buildCatalog = () => {
      const lang = getLang();
      const en = isEn();
      const items = [];
      for (const p of PORTALS) {
        items.push({
          group: en ? "Portal" : "门户",
          icon: icon(p.iconName || "grid"),
          label: p[lang] || p.en,
          sub: en ? p.subEn : p.subZh,
          keywords: `${p.id} ${p.en} ${p.zh} ${p.subEn} ${p.subZh}`.toLowerCase(),
          run: () => navigatePortal(p.id),
        });
      }
      if (root.Game2048ModesRegistry && Array.isArray(root.Game2048ModesRegistry.MODES_CATALOG)) {
        for (const m of root.Game2048ModesRegistry.MODES_CATALOG) {
          items.push({
            group: en ? "Mode" : "玩法",
            icon: icon("play"),
            label: en ? m.nameEn : m.nameZh,
            sub: `${m.category} · ${m.boardSize}x${m.boardSize}`,
            keywords: `${m.id} ${m.nameEn} ${m.nameZh} ${m.category}`.toLowerCase(),
            run: () => { if (root.location) root.location.assign(modeUrl(m.id)); },
          });
        }
      }
      items.push(
        { group: en ? "Theme" : "主题", icon: icon("settings"), label: en ? "Switch to OLED Pure Black" : "切换至 OLED 纯黑主题", sub: "data-theme=oled", keywords: "oled black dark theme 主题 纯黑", run: () => { setTheme("oled"); announce("OLED theme enabled"); } },
        { group: en ? "Theme" : "主题", icon: icon("settings"), label: en ? "Follow System Theme" : "主题跟随系统", sub: "data-theme=system", keywords: "system auto theme 系统 主题", run: () => { setTheme("system"); announce("System theme enabled"); } },
        { group: en ? "Action" : "快捷", icon: icon("settings"), label: en ? "Open Settings & Controls" : "打开设置与操控选项", sub: "D-Pad / Theme / A11y", keywords: "settings dpad swipe a11y 设置 按键 滑动", run: () => openPortalSettings() },
      );
      return items;
    };

    const renderList = () => {
      const q = (input.value || "").trim().toLowerCase();
      const all = buildCatalog();
      curItems = q ? all.filter((x) => x.keywords.includes(q) || x.label.toLowerCase().includes(q)).slice(0, 14) : all.slice(0, 12);
      activeIdx = Math.min(activeIdx, Math.max(0, curItems.length - 1));
      if (!curItems.length) {
        listEl.innerHTML = `<div class="ds-empty" style="margin:6px;">${esc(tShell("cmdEmpty"))}</div>`;
        return;
      }
      listEl.innerHTML = curItems.map((it, idx) => `
        <button type="button" class="ds-cmd-item ${idx === activeIdx ? "is-active" : ""}" data-cmd-idx="${idx}" role="option" aria-selected="${idx === activeIdx}">
          <span style="display:flex;align-items:center;gap:8px;min-width:0;">
            ${it.icon}
            <span style="display:flex;flex-direction:column;min-width:0;">
              <strong>${esc(it.label)}</strong>
              <small>${esc(it.sub)}</small>
            </span>
          </span>
          <span class="ds-badge">${esc(it.group)}</span>
        </button>
      `).join("");
      listEl.querySelectorAll("[data-cmd-idx]").forEach((b) => {
        b.onclick = () => {
          const item = curItems[Number(b.getAttribute("data-cmd-idx"))];
          ov.classList.remove("open");
          if (item && item.run) item.run();
        };
      });
    };

    input.oninput = () => { activeIdx = 0; renderList(); };
    input.onkeydown = (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); activeIdx = Math.min(curItems.length - 1, activeIdx + 1); renderList(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); activeIdx = Math.max(0, activeIdx - 1); renderList(); }
      else if (e.key === "Enter" && curItems[activeIdx]) { e.preventDefault(); ov.classList.remove("open"); curItems[activeIdx].run(); }
      else if (e.key === "Escape") { e.preventDefault(); ov.classList.remove("open"); }
    };
    ov.addEventListener("click", (e) => { if (e.target === ov) ov.classList.remove("open"); });
    ov.__refresh = () => { input.value = ""; activeIdx = 0; renderList(); setTimeout(() => input.focus(), 10); };
    return ov;
  }

  function openCommandPalette() {
    const ov = ensureCommandPalette();
    if (!ov) return;
    ov.classList.add("open");
    if (typeof ov.__refresh === "function") ov.__refresh();
  }

  if (typeof document !== "undefined" && !document.__arenaCmdBound) {
    document.__arenaCmdBound = true;
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        openCommandPalette();
      }
    });
  }

  function mountPortalShell(opts = {}) {
    _portalOpts = opts;
    applySharedTheme();
    applyPrefs();
    const active = opts.active || "home";
    const activePillar = (active === "home" || active === "play" || active === "expedition" || active === "arena")
      ? active
      : ((active === "puzzles" || active === "academy" || active === "workshop" || active === "create") ? "play" : "explore");
    const lang = getLang();
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.lang = lang === "zh" ? "zh-CN" : lang;
      document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    }
    const hostLabel = isProdSubdomainEnv()
      ? (root.location.hostname || PROD_ROOT)
      : (active === "home" ? PROD_ROOT : `${active}.${PROD_ROOT}`);

    const headerHost = document.getElementById("portalTopbarHost");
    if (headerHost) {
      const localUser = getLocalUser();
      headerHost.innerHTML = `
        <a class="skip-link" href="#mainPortalLandmark">${esc(tShell("skip"))}</a>
        <div class="ds-offline-banner" id="portalOfflineBar" role="status">${icon("wifiOff")}<span>${esc(tShell("offline"))}</span></div>
        <header class="portal-topbar">
          <a class="portal-user-pill" id="portalTopUserPill" href="${esc(portalUrl("home", "login=1"))}" title="${esc(localUser.name)}">
            <span class="portal-user-ava" id="portalTopUserAva" aria-hidden="true">${renderMyAvatarHtml(26, localUser.avatar)}</span>
            <span class="portal-user-name" id="portalTopUserName">${esc(localUser.name)}</span>
          </a>
          <nav class="portal-nav" aria-label="2048 Arena Primary Pillars">
            ${NAV_PILLARS.map((p) => {
              const label = p[lang] || p.en;
              const isAct = p.id === activePillar;
              return `<a class="portal-nav-link ${isAct ? "active" : ""}" href="${esc(portalUrl(p.id))}" data-portal-id="${p.id}" ${isAct ? 'aria-current="page"' : ""}>
                ${icon(p.iconName || "grid")}<span>${esc(label)}</span>
              </a>`;
            }).join("")}
          </nav>
          <div class="portal-right">
            <button class="portal-settings-btn" id="portalCmdBtn" type="button" title="${esc(tShell("search"))} (Ctrl+K)" aria-label="${esc(tShell("search"))}">${icon("search")} <span>Ctrl+K</span></button>
            <div class="portal-switcher-wrap">
              <button class="portal-settings-btn" id="portalSwitcherBtn" type="button" aria-expanded="false" aria-controls="portalSwitcherPop">${icon("grid")} <span>${esc(tShell("portals"))}</span></button>
              <div class="portal-switcher-pop" id="portalSwitcherPop" role="menu" aria-label="${esc(tShell("portals"))}">
                <a class="portal-sw-item ${active === "home" ? "active" : ""}" href="${esc(portalUrl("home"))}" role="menuitem">${icon("home")}<span><strong>${esc(PORTALS[0][lang] || PORTALS[0].en)}</strong><small>${isEn() ? PORTALS[0].subEn : PORTALS[0].subZh}</small></span></a>
                ${SUB_PORTALS.map((sp) => `<a class="portal-sw-item ${sp.id === active ? "active" : ""}" href="${esc(portalUrl(sp.id))}" role="menuitem">${icon(sp.iconName || "grid")}<span><strong>${esc(sp[lang] || sp.en)}</strong><small>${esc(isEn() ? sp.subEn : sp.subZh)}</small></span></a>`).join("")}
              </div>
            </div>
            <a class="portal-auth-pill" id="portalAuthPill" href="${esc(portalUrl("home", "login=1"))}">${icon("profile")} <span>${esc(tShell("guest"))}</span></a>
            <button class="portal-settings-btn" id="portalSettingsBtn" type="button" aria-label="${esc(tShell("settings"))}">${icon("settings")} <span>${esc(tShell("settings"))}</span></button>
          </div>
        </header>
      `;

      const offBar = document.getElementById("portalOfflineBar");
      const syncOnline = () => { if (offBar) offBar.classList.toggle("is-offline", typeof navigator !== "undefined" && navigator.onLine === false); };
      syncOnline();
      root.addEventListener("online", syncOnline);
      root.addEventListener("offline", syncOnline);

      const cmdBtn = document.getElementById("portalCmdBtn");
      if (cmdBtn) cmdBtn.onclick = () => openCommandPalette();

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
        const topName = document.getElementById("portalTopUserName");
        const topPill = document.getElementById("portalTopUserPill");
        const topAva = document.getElementById("portalTopUserAva");
        if (d && d.signedIn && d.name) {
          if (pill) {
            pill.textContent = `👤 ${d.name}`;
            pill.title = `${d.name} (${d.userKey})`;
          }
          if (topName) topName.textContent = d.name;
          if (topPill) topPill.title = `${d.name} (${d.userKey})`;
          if (topAva && d.avatar) topAva.innerHTML = renderMyAvatarHtml(26, d.avatar);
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
      installEdgeSwipeBack();
      if (isStaticHtmlOrigin()) {
        document.querySelectorAll('a[href="/privacy"], a[href="/terms"], a[href="/license"]').forEach((a) => {
          const href = a.getAttribute("href");
          if (href) {
            a.setAttribute("href", legalUrl(href));
            a.removeAttribute("target");
          }
        });
      }
    });
    if (document.readyState !== "loading") installEdgeSwipeBack();
  }

  function canEdgeSwipeBackHere() {
    if (typeof document === "undefined") return false;
    if (document.querySelector("#portalSettingsOverlay.open, #dsCmdOverlay.open, .modal.open, .overlay.open, .skin-modal.open")) return true;
    const homeView = document.getElementById("homeView");
    if (homeView && homeView.classList.contains("active")) return false;
    return true;
  }

  function performEdgeBack() {
    if (typeof document === "undefined") return false;
    // 1. Close any open modal / overlay first
    const cmdOv = document.getElementById("dsCmdOverlay");
    if (cmdOv && cmdOv.classList.contains("open")) { cmdOv.classList.remove("open"); return true; }
    const setOv = document.getElementById("portalSettingsOverlay");
    if (setOv && setOv.classList.contains("open")) { setOv.classList.remove("open"); return true; }
    const openModal = document.querySelector(".modal.open, .overlay.open, .skin-modal.open");
    if (openModal) { openModal.classList.remove("open"); return true; }

    // 2. SPA views on index.html (gameView / rankedHubView -> homeView)
    const gameView = document.getElementById("gameView");
    if (gameView && gameView.classList.contains("active")) {
      const btn = document.getElementById("backHomeBtn");
      if (btn) { btn.click(); return true; }
    }
    const rankedView = document.getElementById("rankedHubView");
    if (rankedView && rankedView.classList.contains("active")) {
      const btn = document.getElementById("rankedBackHomeBtn");
      if (btn) { btn.click(); return true; }
    }
    const homeView = document.getElementById("homeView");
    if (homeView && homeView.classList.contains("active")) return false;

    // 3. Dedicated sub-pages -> history.back() if same-origin / Capacitor, else clean parent fallback
    try {
      const ref = document.referrer || "";
      const sameOriginRef = ref && new URL(ref).origin === location.origin;
      if (root.history && root.history.length > 1 && (sameOriginRef || isCapacitorApp())) {
        root.history.back();
        return true;
      }
    } catch {}
    const pn = (root.location && root.location.pathname || "").toLowerCase();
    if (pn.includes("/mode") || pn.endsWith("mode.html")) {
      navigatePortal("play");
    } else {
      navigatePortal("home");
    }
    return true;
  }

  function installEdgeSwipeBack() {
    if (typeof document === "undefined" || document.__arenaEdgeBackBound) return;
    document.__arenaEdgeBackBound = true;

    // Wire Android system back gesture / button on all sub-pages (index.html defines its own handler)
    if (typeof root.__handleAndroidBack !== "function") {
      root.__handleAndroidBack = function () {
        return performEdgeBack() ? "handled" : "exit";
      };
    }

    let pill = document.getElementById("dsEdgeBackPill");
    if (!pill && document.body) {
      pill = document.createElement("div");
      pill.id = "dsEdgeBackPill";
      pill.className = "ds-edge-back-pill";
      pill.setAttribute("aria-hidden", "true");
      pill.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>`;
      document.body.appendChild(pill);
    }

    const EDGE_MAX_X = 36;
    const COMMIT_DX = 68;
    let tracking = false;
    let locked = false;
    let ready = false;
    let sx = 0, sy = 0, curDx = 0;

    const resetPill = () => {
      tracking = false; locked = false; ready = false; curDx = 0;
      if (pill) {
        pill.classList.remove("is-dragging", "is-ready");
        pill.style.opacity = "0";
        pill.style.transform = "translate3d(-44px, 0, 0)";
      }
    };

    const onStart = (x, y, target) => {
      if (x < 0 || x > EDGE_MAX_X) return;
      if (!canEdgeSwipeBackHere()) return;
      const inBoardOrInput = target && typeof target.closest === "function" && target.closest(".h4-grid, .h4-swipeable, #board, .board-wrap, .grid-container, input, textarea, select, [data-no-edge-back]");
      if (inBoardOrInput && x > 18) return;
      tracking = true;
      locked = false;
      ready = false;
      sx = x; sy = y; curDx = 0;
    };

    const onMove = (x, y) => {
      if (!tracking) return;
      const dx = x - sx;
      const dy = y - sy;
      if (!locked) {
        if (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) { resetPill(); return; }
        if (dx < 12) return;
        if (dx > Math.abs(dy) * 1.35) locked = true;
        else return;
      }
      curDx = Math.max(0, Math.min(120, dx));
      const nowReady = curDx >= COMMIT_DX;
      if (nowReady && !ready) {
        ready = true;
        try { if (getPrefs().hapticsOn && navigator.vibrate) navigator.vibrate(10); } catch {}
      } else if (!nowReady && ready) {
        ready = false;
      }
      if (pill) {
        pill.classList.add("is-dragging");
        pill.classList.toggle("is-ready", ready);
        const shift = -44 + Math.min(44, curDx * 0.62);
        pill.style.opacity = String(Math.min(1, curDx / 42));
        pill.style.transform = `translate3d(${shift.toFixed(1)}px, 0, 0)`;
      }
    };

    const onEnd = () => {
      if (!tracking) return;
      const shouldCommit = locked && curDx >= COMMIT_DX;
      resetPill();
      if (shouldCommit) performEdgeBack();
    };

    document.addEventListener("touchstart", (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      const t = e.touches[0];
      onStart(t.clientX, t.clientY, e.target);
    }, { passive: true });
    document.addEventListener("touchmove", (e) => {
      if (!tracking || !e.touches || !e.touches.length) return;
      const t = e.touches[0];
      onMove(t.clientX, t.clientY);
    }, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", resetPill, { passive: true });
  }

  root.Game2048Portal = {
    PORTALS,
    SUB_PORTALS,
    THEMES,
    BOARD_THEMES,
    PROD_ROOT,
    icon,
    getLocalUser,
    renderMyAvatarHtml,
    tShell,
    announce,
    renderSkeleton,
    renderEmptyState,
    renderErrorState,
    openCommandPalette,
    isProdSubdomainEnv,
    isCapacitorApp,
    isStaticHtmlOrigin,
    isSpaFallbackMode,
    legalUrl,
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
    modeUrl,
    navigatePortal,
    apiFetch,
    esc,
    bindBoardSwipe,
    wasRecentSwipe,
    renderControlHintHtml,
    renderGridHtml,
    openPortalSettings,
    mountPortalShell,
    performEdgeBack,
    installEdgeSwipeBack,
  };
})(typeof window !== "undefined" ? window : globalThis);
