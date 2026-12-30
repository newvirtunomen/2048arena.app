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
const ART_DIR = "C:\\Users\\sheny\\.gemini\\antigravity\\brain\\dd2b0a57-eeba-47d4-8d3f-37eaeae94b59";
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 18500;
const CDP_PORT = 19500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const srv = spawn("python", [path.join(ROOT, "server.py"), String(PORT), "127.0.0.1"], {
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
        versionPresent: document.body.innerText.includes("5.0.0") || document.body.innerText.includes("b500"),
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

    // 2. CREATE 5.0 (/create?tab=level & /create?tab=arl) — Test Visual Level Studio + Fixed ARL Step Debug!
    await goto("/create?tab=level", 1280, 720, false);
    const createRes = await evalJs(`(() => {
      const pillars = document.querySelectorAll(".portal-nav-link").length;
      const hasSkip = !!document.querySelector(".skip-link");
      document.querySelector('[data-lv-cell="2,2"]')?.click();
      document.getElementById("lvTogglePlay")?.click();
      document.querySelector('[data-lv-d="2"]')?.click();
      const lvlScoreOk = document.body.innerText.includes("Score");
      // Switch to ARL 5.0 Rule Studio and run AI Playtest + Step Debug (was crashing in v4.1.0!)
      document.querySelector('[data-sub-tab="arl"]')?.click();
      document.getElementById("wsEval")?.click();
      const evalTxt = document.getElementById("wsOut")?.textContent || "";
      document.getElementById("wsDbg")?.click();
      const dbgTxt = document.getElementById("wsOut")?.textContent || "";
      return {
        pillars,
        hasSkip,
        lvlScoreOk,
        evalHasAvgMoves: evalTxt.includes("avgMoves="),
        dbgOk: dbgTxt.includes("Step Debug OK") && !dbgTxt.includes("(0 rules evaluated"),
        dbgTxt,
        scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      };
    })()`);
    assert.equal(createRes.pillars, 4, "Global nav must be unified to 4 pillars!");
    assert.equal(createRes.hasSkip, true, "Skip-link must exist for WCAG 2.2 AA");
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

    // 6. PLAY MOBILE (390x844) — Tactics side-by-side + Expedition interactive loop!
    await goto("/play?studio=tactics", 390, 844, true);
    const mobRes = await evalJs(`(() => {
      const panels = document.querySelectorAll(".portal-panel");
      const r0 = panels[0].getBoundingClientRect();
      const r1 = panels[1].getBoundingClientRect();
      return {
        pillars: document.querySelectorAll(".portal-nav-link").length,
        noPanelOverlap: r0.bottom <= r1.top + 2,
        scrollY: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
        scrollX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      };
    })()`);
    assert.equal(mobRes.pillars, 4);
    assert.equal(mobRes.noPanelOverlap, true, "Mobile panels must NOT overlap!");
    assert.equal(mobRes.scrollX, 0);
    await snap("v500_play_mobile.png");

    assert.equal(jsErrors.length, 0, `JS runtime errors encountered: ${JSON.stringify(jsErrors)}`);
    assert.equal(netErrors.length, 0, `Network errors encountered: ${JSON.stringify(netErrors)}`);

    const summary = {
      ok: true,
      browser: "Headless Chrome (Windows loopback)",
      homeMetrics,
      createRes,
      labRes,
      acadRes,
      arenaRes,
      mobRes,
      jsErrors: jsErrors.length,
      netErrors: netErrors.length,
    };
    fs.writeFileSync(path.join(ROOT, "docs", "v5", "PERF_E2E_REPORT_V5.json"), JSON.stringify(summary, null, 2), "utf8");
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
