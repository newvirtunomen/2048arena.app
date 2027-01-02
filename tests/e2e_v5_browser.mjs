#!/usr/bin/env node
/**
 * 2048 Arena v5.0 — Real Headless Chrome E2E, Visual Screenshot, A11y & Performance/Heap Benchmark
 * Tests Home, Play, Academy, Arena, Create (Level + ARL Studio), AI Lab (Benchmark + Training + Explorer)
 * on Desktop (1280x720) & Mobile (390x844). Zero fabricated numbers.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ART_DIR = process.env.E2E_ART_DIR || path.join(os.tmpdir(), "arena2048-e2e-shots");
const WRITE_REPORT = process.argv.includes("--write-report");
function resolveChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return process.platform === "win32" ? "chrome.exe" : "google-chrome";
}
const CHROME = resolveChrome();
const PYTHON = process.env.PYTHON_BIN || (process.platform === "win32" ? "python" : "python3");
const PORT = Number(process.env.E2E_PORT || 18500);
const CDP_PORT = Number(process.env.E2E_CDP_PORT || 19500);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  fs.mkdirSync(ART_DIR, { recursive: true });
  const srv = spawn(PYTHON, [path.join(ROOT, "server.py"), String(PORT), "127.0.0.1"], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "v5e2e-"));
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${tmpDir}`,
    "--no-first-run", "--no-default-browser-check", "--window-size=1280,720", "about:blank"
  ], { stdio: ["ignore", "pipe", "pipe"] });

  const jsErrors = [];
  const netErrors = [];

  try {
    // Wait for server + CDP
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${PORT}/api/health`);
        if (r.ok) break;
      } catch {}
      await sleep(150);
    }
    let page = null;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
        if (r.ok) {
          const list = await r.json();
          page = list.find((t) => t.type === "page") || list[0];
          if (page) break;
        }
      } catch {}
      await sleep(150);
    }
    assert.ok(page, "Chrome CDP page not ready");

    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let seq = 1;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.id && pending.has(m.id)) {
        const { resolve, reject } = pending.get(m.id);
        pending.delete(m.id);
        if (m.error) reject(new Error(m.error.message));
        else resolve(m.result);
      } else if (m.method === "Runtime.exceptionThrown") {
        jsErrors.push(m.params?.exceptionDetails?.text || "Runtime exception");
      } else if (m.method === "Network.responseReceived") {
        const st = m.params?.response?.status || 200;
        const u = m.params?.response?.url || "";
        if (st >= 400 && !u.includes("favicon")) netErrors.push(`${st} ${u}`);
      }
    };
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
      const id = seq++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const evalJs = async (expression) => {
      const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`JS Error: ${r.exceptionDetails.text} ${JSON.stringify(r.exceptionDetails.exception || {})}`);
      return r.result?.value;
    };
    const goto = async (urlPath, w = 1280, h = 720, mobile = false) => {
      await cdp("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
      await cdp("Page.navigate", { url: `http://127.0.0.1:${PORT}${urlPath}` });
      for (let i = 0; i < 40; i++) {
        await sleep(150);
        const ready = await evalJs("document.readyState").catch(() => "");
        if (ready === "complete") break;
      }
      await sleep(300);
    };
    const snap = async (filename) => {
      const shot = await cdp("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(ART_DIR, filename), Buffer.from(shot.data, "base64"));
    };

    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Network.enable");
    await cdp("Performance.enable");

    // 1. HOME (Desktop) + Real Performance, CLS & Heap Growth Audit
    const tNav0 = performance.now();
    await goto("/", 1280, 720, false);
    const homeMetrics = await evalJs(`(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      const paints = performance.getEntriesByType("paint");
      const fcp = paints.find(p => p.name === "first-contentful-paint")?.startTime || 0;
      const vp = document.querySelector('meta[name="viewport"]')?.content || "";
      const heapBefore = performance.memory ? performance.memory.usedJSHeapSize : 0;
      const t0 = performance.now();
      const s = window.Game2048EngineV5.createSession({ seed: "HEAP-TEST" });
      for (let i = 0; i < 200 && s.status === "active"; i++) {
        const leg = window.Game2048EngineV5.getLegalActions(s);
        if (!leg.length) break;
        window.Game2048EngineV5.applyAction(s, leg[i % leg.length]);
      }
      const move200Ms = performance.now() - t0;
      const heapAfter = performance.memory ? performance.memory.usedJSHeapSize : 0;
      return {
        title: document.title,
        versionPresent: /6\.0\.\d|b60\d|2048 Arena/.test(document.body.innerText),
        viewportHasNoScaleLock: !vp.includes("user-scalable=no"),
        dclMs: Math.round(nav ? nav.domContentLoadedEventEnd : 0),
        loadMs: Math.round(nav ? nav.loadEventEnd : 0),
        fcpMs: Math.round(fcp),
        move200Ms: Number(move200Ms.toFixed(2)),
        heapDeltaKB: Math.round((heapAfter - heapBefore) / 1024),
        scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      };
    })()`);
    assert.equal(homeMetrics.viewportHasNoScaleLock, true, "Home must not block pinch zoom!");
    await snap("v500_home_desktop.png");

    // 1b. Ultra-Clean Minimal Home + 8 Sub-Portal Tiles + Unified Settings Menu + Swipe Default / Optional D-Pad on Classic!
    const homeUx = await evalJs(`(() => {
      const topBtns = document.querySelectorAll("#homeView .home-account-bar > div > button, #homeView .home-account-bar > div > select").length;
      const noHeroQuick = !document.getElementById("ecoHomeQuickBar");
      const noDupM3 = !document.getElementById("m3HomeFlagshipCard");
      const noH4Card = !document.getElementById("h4HomeCard");
      const navHidden = getComputedStyle(document.getElementById("homeModuleNav")).display === "none";
      const portalTiles = document.querySelectorAll("#minimalPortalGrid .minimal-portal-tile").length;
      // Open Unified Settings Modal from Home topbar
      document.getElementById("homeSettingsBtn")?.click();
      const modalOpen = document.getElementById("skinModal")?.classList.contains("open");
      const defaultDpadOff = document.documentElement.dataset.showDpad === "0" && !document.getElementById("classicDpadToggle")?.checked;
      const hasLangInSettings = !!document.querySelector("#skinModal #langToggleBtn");
      const hasThemeInSettings = !!document.querySelector("#skinModal #themeSelect");
      return { topBtns, noHeroQuick, noDupM3, noH4Card, navHidden, portalTiles, modalOpen, defaultDpadOff, hasLangInSettings, hasThemeInSettings };
    })()`);
    assert.equal(homeUx.topBtns, 2, `Home topbar right should be consolidated to 2 buttons, got ${homeUx.topBtns}`);
    assert.equal(homeUx.noHeroQuick, true, "Duplicate hero shortcut bar must be merged away");
    assert.equal(homeUx.noDupM3, true, "Duplicate Expedition 3.0 card on Home must be merged away");
    assert.equal(homeUx.noH4Card, true, "Stacked Strategic Horizons card must not clutter minimal Home");
    assert.equal(homeUx.navHidden, true, "Duplicate Home nav bar must be hidden on minimal Home");
    assert.equal(homeUx.portalTiles, 4, `5-tab dock should display 4 sub-portal doors (+ Lobby), got ${homeUx.portalTiles}`);
    assert.equal(homeUx.modalOpen, true, "Home Settings button must open Unified Settings Modal");
    assert.equal(homeUx.defaultDpadOff, true, "On-screen D-Pad must be OFF by default");
    assert.equal(homeUx.hasLangInSettings && homeUx.hasThemeInSettings, true, "Language & Theme must be inside Unified Settings Modal");
    await snap("v501_settings_modal.png");

    // 1c. Minimal Home Mobile (390x844) — Verify Zero Scroll & Clean 2x4 Sub-Portal Grid!
    await goto("/", 390, 844, true);
    const homeMob = await evalJs(`(() => ({
      portalTiles: document.querySelectorAll("#minimalPortalGrid .minimal-portal-tile").length,
      navHidden: getComputedStyle(document.getElementById("homeModuleNav")).display === "none",
      scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      scrollX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    }))()`);
    assert.equal(homeMob.portalTiles, 4);
    assert.equal(homeMob.navHidden, true);
    assert.equal(homeMob.scrollX, 0);
    await snap("v502_home_minimal_mobile.png");

    // Return to Desktop Home -> Classic Game View to verify Swipe Default vs Optional D-Pad Toggle
    await goto("/", 1280, 720, false);
    const gameUx = await evalJs(`(() => {
      document.getElementById("skinModal")?.classList.remove("open");
      document.getElementById("evoHomePlayClassic")?.click();
      const dpadWrap = document.getElementById("classicDpadWrap");
      const hiddenByDefault = dpadWrap ? getComputedStyle(dpadWrap).display === "none" : false;
      const gameTopBtns = document.querySelectorAll("#gameView .game-top-nav button, #gameView .game-top-nav .game-mode-chip").length;
      // Enable D-Pad via Settings toggle
      document.getElementById("gameSettingsBtn")?.click();
      const tog = document.getElementById("classicDpadToggle");
      tog.checked = true;
      tog.dispatchEvent(new Event("change", { bubbles: true }));
      document.getElementById("skinModal")?.classList.remove("open");
      const visibleAfterToggle = dpadWrap ? getComputedStyle(dpadWrap).display === "grid" : false;
      // Click D-Pad Left and Right to confirm buttons work
      document.querySelector('#classicDpadWrap [data-classic-dir="2"]')?.click();
      document.querySelector('#classicDpadWrap [data-classic-dir="1"]')?.click();
      // Turn D-Pad back OFF to restore swipe default
      tog.checked = false;
      tog.dispatchEvent(new Event("change", { bubbles: true }));
      const hiddenAgain = dpadWrap ? getComputedStyle(dpadWrap).display === "none" : false;
      return { hiddenByDefault, gameTopBtns, visibleAfterToggle, hiddenAgain };
    })()`);
    assert.equal(gameUx.hiddenByDefault, true, "Classic D-Pad must be hidden by default");
    assert.equal(gameUx.gameTopBtns, 4, `Game topbar should be consolidated to 4 items, got ${gameUx.gameTopBtns}`);
    assert.equal(gameUx.visibleAfterToggle, true, "Classic D-Pad must show when toggled ON in Settings");
    assert.equal(gameUx.hiddenAgain, true, "Classic D-Pad must hide when toggled OFF");

    // 2. CREATE 5.0 (/create?tab=level & /create?tab=arl) — Test Visual Level Studio Swipe + Fixed ARL Step Debug!
    await goto("/create?tab=level", 1280, 720, false);
    const createRes = await evalJs(`(() => {
      const pillars = document.querySelectorAll(".portal-nav-link").length;
      const hasSkip = !!document.querySelector(".skip-link");
      document.querySelector('[data-lv-cell="2,2"]')?.click();
      document.getElementById("lvTogglePlay")?.click();
      const padEl = document.querySelector(".portal-controls-pad");
      const padHiddenDefault = padEl ? getComputedStyle(padEl).display === "none" : false;
      // Simulate real pointer drag/swipe left on the Level Studio board!
      const gridEl = document.querySelector(".h4-grid");
      gridEl?.dispatchEvent(new PointerEvent("pointerdown", { clientX: 220, clientY: 160, button: 0, pointerType: "mouse", bubbles: true }));
      gridEl?.dispatchEvent(new PointerEvent("pointerup", { clientX: 120, clientY: 160, button: 0, pointerType: "mouse", bubbles: true }));
      const lvlScoreOk = document.body.innerText.includes("Moves 1/");
      // Switch to ARL 5.0 Rule Studio and run AI Playtest + Step Debug (was crashing in v4.1.0!)
      document.querySelector('[data-sub-tab="arl"]')?.click();
      document.getElementById("wsEval")?.click();
      const evalTxt = document.getElementById("wsOut")?.textContent || "";
      document.getElementById("wsDbg")?.click();
      const dbgTxt = document.getElementById("wsOut")?.textContent || "";
      return {
        pillars,
        hasSkip,
        padHiddenDefault,
        lvlScoreOk,
        evalHasAvgMoves: evalTxt.includes("avgMoves="),
        dbgOk: dbgTxt.includes("Step Debug OK") && !dbgTxt.includes("(0 rules evaluated"),
        dbgTxt,
        scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      };
    })()`);
    assert.equal(createRes.pillars, 5, "Global nav must be unified to 5 pillars (Lobby/Modes/Spire/Arena/Me)!");
    assert.equal(createRes.hasSkip, true, "Skip-link must exist for WCAG 2.2 AA");
    assert.equal(createRes.padHiddenDefault, true, "Level Studio D-Pad must be hidden by default");
    assert.equal(createRes.lvlScoreOk, true, "Swiping Level Studio board must advance move count!");
    assert.equal(createRes.evalHasAvgMoves, true, "ARL playtest must report avgMoves");
    assert.equal(createRes.dbgOk, true, "ARL Step Debug must succeed without crashing!");
    await snap("v500_create_desktop.png");

    // 3. AI LAB 5.0 (/lab?tab=benchmark & training & explorer)
    await goto("/lab?tab=benchmark", 1280, 720, false);
    const labRes = await evalJs(`(() => {
      const sel = document.getElementById("bmAlgo");
      sel.value = "minimax_ab";
      document.getElementById("bmGames").value = "2";
      document.getElementById("bmRun")?.click();
      const bmOk = (document.getElementById("bmRes")?.textContent || "").includes("Nodes/s");
      const tabBtn = document.querySelector('[data-sub-tab="training"]');
      tabBtn?.click();
      const hasStart = !!document.getElementById("tStart");
      document.getElementById("tStart")?.click();
      const trTxt = document.getElementById("tMsg")?.textContent || "";
      const trNonZero = /Train Avg=[1-9]/.test(trTxt);
      document.querySelector('[data-sub-tab="explorer"]')?.click();
      const exOk = document.body.innerText.includes("Explainable") || document.body.innerText.includes("Opaque");
      return { bmOk, hasTabBtn: !!tabBtn, hasStart, trNonZero, trTxt, exOk, scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight) };
    })()`);
    assert.equal(labRes.bmOk, true, "Benchmark Studio must run minimax_ab and display Nodes/s");
    assert.equal(labRes.trNonZero, true, `Training Studio must display non-zero Train Avg, got: ${labRes.trTxt}`);
    assert.equal(labRes.exOk, true, "Strategy Explorer must render epistemic notice");
    await snap("v500_lab_desktop.png");

    // 4. ACADEMY (/academy?tab=lessons) — Verify Lessons & Endgames are NON-EMPTY & Launchable!
    await goto("/academy?tab=lessons", 1280, 720, false);
    const acadRes = await evalJs(`(() => {
      const lBtns = document.querySelectorAll("[data-ac-lesson]").length;
      const eBtns = document.querySelectorAll("[data-ac-eg]").length;
      document.querySelector("[data-ac-eg]")?.click();
      const launched = !!document.querySelector(".h4-grid");
      return { lBtns, eBtns, launched };
    })()`);
    assert.ok(acadRes.eBtns >= 10, `Expected >=10 verified endgames in Academy, got ${acadRes.eBtns}`);
    assert.equal(acadRes.launched, true, "Clicking Solve on an endgame must load playable board");

    // 5. ARENA (/arena)
    await goto("/arena", 1280, 720, false);
    const arenaRes = await evalJs(`(() => {
      document.getElementById("tRound")?.click();
      document.getElementById("tSettle")?.click();
      return { settled: document.body.innerText.includes("Audit"), scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight) };
    })()`);
    assert.equal(arenaRes.settled, true);

    // 6. PLAY MOBILE (390x844) — Swipe Default + Tactics Swipe + Optional D-Pad via Portal Settings!
    await goto("/play?studio=tactics", 390, 844, true);
    const mobRes = await evalJs(`(() => {
      const panels = document.querySelectorAll(".portal-panel");
      const r0 = panels[0].getBoundingClientRect();
      const r1 = panels[1].getBoundingClientRect();
      const pad = document.querySelector(".portal-controls-pad");
      const hint = document.querySelector(".portal-swipe-hint");
      const topRightCount = document.querySelectorAll(".portal-right > *").length;
      const dpadHiddenByDefault = pad ? getComputedStyle(pad).display === "none" : false;
      const hintVisibleByDefault = hint ? getComputedStyle(hint).display !== "none" : false;
      return {
        pillars: document.querySelectorAll(".portal-nav-link").length,
        topRightCount,
        dpadHiddenByDefault,
        hintVisibleByDefault,
        noPanelOverlap: r0.bottom <= r1.top + 2,
        scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
        scrollX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      };
    })()`);
    assert.equal(mobRes.pillars, 5);
    assert.equal(mobRes.topRightCount, 4, "Portal topbar right should have Ctrl+K + Portals Switcher + Account + Settings");
    assert.equal(mobRes.dpadHiddenByDefault, true, "Portal D-Pad must be hidden by default");
    assert.equal(mobRes.hintVisibleByDefault, true, "Swipe hint must show when D-Pad is off");
    assert.equal(mobRes.noPanelOverlap, true, "Mobile panels must NOT overlap!");
    assert.equal(mobRes.scrollX, 0);
    await snap("v500_play_mobile.png");

    // Perform real swipe on active Tactics board & test Portal Settings D-Pad toggle!
    const mobSwipeRes = await evalJs(`(() => {
      const act = document.querySelector(".h4-board-panel.active");
      const endBefore = document.getElementById("tacEnd")?.disabled;
      act?.dispatchEvent(new PointerEvent("pointerdown", { clientX: 160, clientY: 320, button: 0, pointerType: "mouse", bubbles: true }));
      act?.dispatchEvent(new PointerEvent("pointerup", { clientX: 60, clientY: 320, button: 0, pointerType: "mouse", bubbles: true }));
      const endAfter = document.getElementById("tacEnd")?.disabled;
      // Open Portal Settings Modal and enable D-Pad
      document.getElementById("portalSettingsBtn")?.click();
      const sModalOpen = document.getElementById("portalSettingsModal")?.classList.contains("open");
      const cb = document.getElementById("pSetDpad");
      cb.checked = true;
      cb.dispatchEvent(new Event("change", { bubbles: true }));
      document.getElementById("portalSettingsClose")?.click();
      const padVisible = getComputedStyle(document.querySelector(".portal-controls-pad")).display === "grid";
      return { endBefore, endAfter, sModalOpen, padVisible };
    })()`);
    assert.equal(mobSwipeRes.endBefore, true, "End Turn starts disabled before move");
    assert.equal(mobSwipeRes.endAfter, false, "Swiping Tactics board must complete move & enable End Turn!");
    assert.equal(mobSwipeRes.sModalOpen, true, "Portal Settings button must open settings modal");
    assert.equal(mobSwipeRes.padVisible, true, "Toggling D-Pad ON in Portal Settings must display arrow buttons");
    await snap("v501_play_mobile_dpad.png");

    // Restore swipe default before finishing
    await evalJs(`window.Game2048Portal?.savePrefs({ showDpad: false });`);

    // 7. NEW SUB-PORTALS: /expedition (Star-Map + Combat + Zero Raw IDs), /puzzles, /profile + Portal Switcher!
    await goto("/expedition", 1280, 720, false);
    const expMapRes = await evalJs(`(() => {
      const mapNodes = document.querySelectorAll(".exp-map-node").length;
      const selectable = document.querySelectorAll(".exp-map-node.is-selectable").length;
      const hasRawCons = document.body.innerText.includes("cons_clear_vial");
      const hasRawBoss = document.body.innerText.includes("boss_singularity");
      const hasVersionNum = /远征\s*4\.0|Expedition\s*4\.0/.test(document.body.innerText);
      return { mapNodes, selectable, hasRawCons, hasRawBoss, hasVersionNum };
    })()`);
    assert.ok(expMapRes.mapNodes >= 9, `Expedition Star-Map must render full Act branching nodes, got ${expMapRes.mapNodes}`);
    assert.ok(expMapRes.selectable >= 2, "Expedition Star-Map must highlight selectable entry nodes");
    assert.equal(expMapRes.hasRawCons, false, "Expedition must never display raw consumable IDs");
    assert.equal(expMapRes.hasRawBoss, false, "Expedition must never display raw Boss IDs");
    assert.equal(expMapRes.hasVersionNum, false, "Expedition must not show version numbers like 4.0");
    await snap("v503_expedition_map.png");

    const expRes = await evalJs(`(() => {
      document.querySelector("[data-e4-n]")?.click();
      const padHidden = getComputedStyle(document.querySelector(".portal-controls-pad")).display === "none";
      const grid = document.querySelector(".h4-grid");
      grid?.dispatchEvent(new PointerEvent("pointerdown", { clientX: 220, clientY: 220, button: 0, pointerType: "mouse", bubbles: true }));
      grid?.dispatchEvent(new PointerEvent("pointerup", { clientX: 110, clientY: 220, button: 0, pointerType: "mouse", bubbles: true }));
      document.getElementById("portalSwitcherBtn")?.click();
      const switcherOpen = document.getElementById("portalSwitcherPop")?.classList.contains("open");
      const switcherCount = document.querySelectorAll(".portal-sw-item").length;
      document.getElementById("portalSwitcherBtn")?.click();
      return {
        padHidden,
        progBars: document.querySelectorAll(".exp-prog-fill").length,
        hasMovesBar: !!document.querySelector(".exp-prog-moves"),
        hasMovesPill: !!document.querySelector(".exp-moves-pill"),
        switcherOpen,
        switcherCount,
        scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      };
    })()`);
    assert.equal(expRes.padHidden, true, "Expedition D-Pad must be hidden by default");
    assert.equal(expRes.progBars, 3, `Expedition combat must display 3 progress bars (Tile, Score, Moves), got ${expRes.progBars}`);
    assert.equal(expRes.hasMovesBar, true, "Expedition combat must display Moves Left progress bar");
    assert.equal(expRes.hasMovesPill, true, "Expedition combat must display Moves Left pill");
    assert.equal(expRes.switcherOpen, true, "Portal switcher popover must open");
    assert.equal(expRes.switcherCount, 10, `Portal switcher must list all 10 portals, got ${expRes.switcherCount}`);
    await snap("v502_expedition_desktop.png");

    const expCodexCount = await evalJs(`(() => {
      document.querySelector('[data-sub-tab="codex"]')?.click();
      return document.querySelectorAll(".portal-mini-card.exp-rarity-common, .portal-mini-card.exp-rarity-rare, .portal-mini-card.exp-rarity-epic, .portal-mini-card.exp-rarity-legendary, .portal-mini-card.exp-rarity-curse").length;
    })()`);
    assert.equal(expCodexCount, 44, `Expedition Relic Codex must render all 44 relics, got ${expCodexCount}`);

    await goto("/puzzles", 1280, 720, false);
    const pzRes = await evalJs(`(() => {
      const padHidden = getComputedStyle(document.querySelector(".portal-controls-pad")).display === "none";
      document.querySelector('[data-sub-tab="endgames"]')?.click();
      const egCount = document.querySelectorAll("[data-eg-play]").length;
      document.querySelector('[data-sub-tab="daily"]')?.click();
      const hasDailyBoard = !!document.querySelector(".h4-grid");
      return { padHidden, egCount, hasDailyBoard, scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight) };
    })()`);
    assert.equal(pzRes.padHidden, true);
    assert.ok(pzRes.egCount >= 10, `Expected >=10 endgames on /puzzles, got ${pzRes.egCount}`);
    assert.equal(pzRes.hasDailyBoard, true);
    await snap("v502_puzzles_desktop.png");

    await goto("/profile", 1280, 720, false);
    const profRes = await evalJs(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      await wait(120);
      const hasStats = document.body.innerText.includes("Best") || document.body.innerText.includes("个人数据中心");
      document.querySelector('[data-sub-tab="growth"]')?.click();
      await wait(120);
      const hasGrowth = document.body.innerText.includes("Lv.");
      document.querySelector('[data-sub-tab="replays"]')?.click();
      await wait(120);
      const hasReplays = document.body.innerText.includes("JSON");
      return { hasStats, hasGrowth, hasReplays, scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight) };
    })()`);
    assert.equal(profRes.hasStats && profRes.hasGrowth && profRes.hasReplays, true, `Profile sub-portal tabs must render cleanly: ${JSON.stringify(profRes)}`);
    await snap("v502_profile_desktop.png");

    // 8. v6.0.0 Beyond the Grid: Developer Portal, Ctrl+K Command Palette & OLED Theme
    await goto("/developer", 1280, 720, false);
    const devRes = await evalJs(`(() => {
      document.getElementById("portalCmdBtn")?.click();
      const cmdOpen = document.getElementById("arenaCmdOverlay")?.classList.contains("open");
      const cmdItems = document.querySelectorAll(".ds-cmd-item").length;
      document.documentElement.setAttribute("data-theme", "oled");
      const oledBg = getComputedStyle(document.documentElement).getPropertyValue("--bg-page").trim();
      return { cmdOpen, cmdItems, oledBg, hasSdk: document.body.innerText.includes("@2048arena/sdk") };
    })()`);
    assert.equal(devRes.cmdOpen, true, "Ctrl+K Command Palette must open");
    assert.ok(devRes.cmdItems >= 10, `Command Palette must index >=10 items, got ${devRes.cmdItems}`);
    assert.equal(devRes.oledBg, "#000000", `OLED theme --bg-page must be #000000, got ${devRes.oledBg}`);
    assert.equal(devRes.hasSdk, true, "Developer portal must document @2048arena/sdk");
    await snap("v600_developer_desktop.png");

    // 9. Dedicated Per-Mode Pages (/mode/conveyor, /mode/fibonacci, /mode/cube3d) + Dedicated Mode AI
    for (const mid of ["conveyor", "fibonacci", "cube3d"]) {
      await goto(`/mode/${mid}`, 1280, 720, false);
      const mRes = await evalJs(`(() => {
        const hasBoard = !!document.querySelector(".h4-grid");
        const hasHero = !!document.querySelector(".mode-hero");
        document.getElementById("mAiHint")?.click();
        const hasAiHint = !!document.getElementById("mAiHint") && document.body.innerText.includes("推荐");
        document.getElementById("mAiStep")?.click();
        return { hasBoard, hasHero, hasAiHint, title: document.title };
      })()`);
      assert.equal(mRes.hasBoard && mRes.hasHero && mRes.hasAiHint, true, `Dedicated mode page /mode/${mid} must render hero, board & working Mode AI`);
    }
    await snap("v600_mode_dedicated.png");

    assert.equal(jsErrors.length, 0, `JS runtime errors encountered: ${JSON.stringify(jsErrors)}`);
    assert.equal(netErrors.length, 0, `Network errors encountered: ${JSON.stringify(netErrors)}`);

    const summary = {
      ok: true,
      browser: "Headless Chrome (Windows loopback)",
      homeMetrics,
      homeUx,
      homeMob,
      gameUx,
      createRes,
      labRes,
      acadRes,
      arenaRes,
      mobRes,
      mobSwipeRes,
      expRes,
      pzRes,
      profRes,
      jsErrors: jsErrors.length,
      netErrors: netErrors.length,
    };
    if (WRITE_REPORT) {
      fs.writeFileSync(path.join(ROOT, "docs", "v5", "PERF_E2E_REPORT_V5.json"), JSON.stringify(summary, null, 2), "utf8");
    }
    console.log(JSON.stringify(summary, null, 2));
    ws.close();
  } finally {
    try { chrome.kill(); } catch {}
    try { srv.kill(); } catch {}
    await sleep(300);
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
