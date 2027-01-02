const CACHE_NAME = "game2048-static-v6.0.0-b600";
const STATIC_ASSETS = [
  "/",
  "/play",
  "/expedition",
  "/puzzles",
  "/arena",
  "/academy",
  "/lab",
  "/workshop",
  "/profile",
  "/developer",
  "/explore",
  "/mode",
  "/css/design_system.css",
  "/css/app.css",
  "/css/portal.css",
  "/css/expedition.css",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/wechat-tip.jpg",
  "/manifest.json",
  "/privacy",
  "/terms",
  "/license",
  "/embed",
  "/js/core.js",
  "/js/engine.js",
  "/js/storage_idb.js",
  "/js/offline_sync.js",
  "/js/wasm_ai.js",
  "/wasm/arena_engine.wasm",
  "/wasm/arena_simd.wasm",
  "/js/ai.js",
  "/js/ntuple_pretrained.js",
  "/js/ntuple.js",
  "/js/ai_worker.js",
  "/js/sound.js",
  "/js/i18n.js",
  "/js/art.js",
  "/js/avatar.js",
  "/js/quests.js",
  "/js/training.js",
  "/js/modes_ext.js",
  "/js/modes_registry.js",
  "/js/coach.js",
  "/js/campaign.js",
  "/js/replay_studio.js",
  "/js/analytics_charts.js",
  "/js/ecosystem.js",
  "/js/portal_nav.js",
  "/js/evolution.js",
  "/js/expedition.js",
  "/js/ai_lab_v3.js",
  "/js/academy_v3.js",
  "/js/workshop_v3.js",
  "/js/growth_v3.js",
  "/js/mastery_ui.js",
  "/js/engine_v4.js",
  "/js/engine_v5.js",
  "/js/mode_ai.js",
  "/js/ai_agent_v5.js",
  "/js/nexus.js",
  "/js/dynamic_worlds.js",
  "/js/tactics.js",
  "/js/expedition_v4.js",
  "/js/puzzle_foundry.js",
  "/js/arl.js",
  "/js/ai_lab_v4.js",
  "/js/arena_v4.js",
  "/js/analytics_v4.js",
  "/js/horizons_ui.js",
  "/js/locales/ar.json",
  "/js/locales/de.json",
  "/js/locales/fr.json",
  "/js/locales/he.json",
  "/js/locales/hi.json",
  "/js/locales/id.json",
  "/js/locales/it.json",
  "/js/locales/ms.json",
  "/js/locales/nl.json",
  "/js/locales/pl.json",
  "/js/locales/pt-BR.json",
  "/js/locales/pt.json",
  "/js/locales/ru.json",
  "/js/locales/sv.json",
  "/js/locales/th.json",
  "/js/locales/tr.json",
  "/js/locales/uk.json",
  "/js/locales/vi.json",
  "/assets/art/hero_banner.jpg",
  "/assets/art/expedition_spire.jpg",
  "/assets/art/arena_banner.jpg",
  "/assets/art/exp_act2_foundry.jpg",
  "/assets/art/exp_act3_summit.jpg",
  "/assets/art/exp_act4_endless.jpg",
  "/assets/art/lab_neural_banner.jpg",
  "/assets/art/workshop_studio_banner.jpg",
  "/assets/art/wallpaper_warm_paper.jpg",
  "/assets/art/wallpaper_obsidian_gold.jpg",
  "/assets/art/achievement_crest.jpg",
  "/assets/art/app_icon_master.jpg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(STATIC_ASSETS.map((u) => cache.add(u).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/admin") || url.pathname.startsWith("/downloads/")) return;

  // Versioned modular JS/CSS (?v=...) is immutable -> instant Cache-First (0ms repeat load!)
  if ((url.pathname.startsWith("/js/") || url.pathname.startsWith("/css/")) && url.searchParams.has("v")) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        }).catch(() => caches.match(req, { ignoreSearch: true }));
      })
    );
    return;
  }

  // Network-first for HTML & unversioned JS so updates arrive immediately; fallback to cache offline
  if (
    req.mode === "navigate" ||
    url.pathname === "/" ||
    url.pathname === "/index.html" ||
    url.pathname.startsWith("/js/")
  ) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((m) =>
            m ||
            caches.match(req, { ignoreSearch: true }).then((m2) => {
              if (m2) return m2;
              if (req.mode === "navigate") {
                if (url.pathname.startsWith("/mode/")) return caches.match("/mode").then((mm) => mm || caches.match("/"));
                return caches.match("/");
              }
              return undefined;
            })
          )
        )
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => cached || fetch(req))
  );
});
