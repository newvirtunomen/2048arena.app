import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(APP_DIR, "dist");
const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function renderAssetsWithChrome(svgText, iconTargets, splashTargets) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "icon2048-"));
  const profileDir = path.join(tmpDir, "prof");
  fs.mkdirSync(profileDir, { recursive: true });
  const cdpPort = 19241;
  const chrome = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profileDir}`,
    "--no-first-run", "--no-default-browser-check", "about:blank"
  ], { stdio: ["ignore", "pipe", "pipe"] });

  try {
    let targetsJson = null;
    for (let i = 0; i < 40; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        if (r.ok) { targetsJson = await r.json(); break; }
      } catch {}
      await sleep(150);
    }
    if (!targetsJson || !targetsJson.length) throw new Error("Chrome CDP not ready");
    const page = targetsJson.find((t) => t.type === "page") || targetsJson[0];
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
      }
    };
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
      const id = seq++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

    await cdp("Runtime.enable");
    const dataUrl = "data:image/svg+xml;base64," + Buffer.from(svgText, "utf8").toString("base64");

    // 1. Render App Icons & Adaptive Icon Foregrounds (66% safe-zone inset prevents mask clipping!)
    for (const { size, outPaths, adaptiveSafeZone } of iconTargets) {
      const res = await cdp("Runtime.evaluate", {
        awaitPromise: true,
        returnByValue: true,
        expression: `(async () => {
          const img = new Image();
          await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = ${JSON.stringify(dataUrl)}; });
          const c = document.createElement('canvas');
          c.width = ${size}; c.height = ${size};
          const ctx = c.getContext('2d');
          ctx.clearRect(0, 0, ${size}, ${size});
          if (${Boolean(adaptiveSafeZone)}) {
            const inner = Math.round(${size} * 0.66);
            const offset = Math.round((${size} - inner) / 2);
            ctx.drawImage(img, offset, offset, inner, inner);
          } else {
            ctx.drawImage(img, 0, 0, ${size}, ${size});
          }
          return c.toDataURL('image/png').split(',')[1];
        })()`
      });
      if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
      const buf = Buffer.from(res.result.value, "base64");
      for (const p of outPaths) {
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, buf);
      }
    }

    // 2. Render bespoke dark obsidian + milled brass 2048 Arena Splash Screens (replaces default Capacitor logo!)
    for (const { width, height, outPath } of splashTargets) {
      const res = await cdp("Runtime.evaluate", {
        awaitPromise: true,
        returnByValue: true,
        expression: `(async () => {
          const img = new Image();
          await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = ${JSON.stringify(dataUrl)}; });
          const w = ${width}, h = ${height};
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const ctx = c.getContext('2d');
          const minDim = Math.min(w, h);

          // Rich dark obsidian radial backdrop
          const grad = ctx.createRadialGradient(w * 0.5, h * 0.44, minDim * 0.04, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
          grad.addColorStop(0, '#27221d');
          grad.addColorStop(0.55, '#191614');
          grad.addColorStop(1, '#110f0d');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);

          // Subtle architectural grid lines
          const step = Math.max(28, Math.round(minDim * 0.09));
          ctx.strokeStyle = 'rgba(226, 171, 39, 0.055)';
          ctx.lineWidth = Math.max(1, minDim * 0.002);
          for (let x = (w % step) / 2; x < w; x += step) {
            ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
          }
          for (let y = (h % step) / 2; y < h; y += step) {
            ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
          }

          // Centered 2048 Arena emblem with soft brass glow
          const iconSize = Math.round(minDim * 0.34);
          const ix = Math.round((w - iconSize) / 2);
          const iy = Math.round(h * 0.45 - iconSize / 2);
          const glow = ctx.createRadialGradient(w * 0.5, iy + iconSize * 0.5, iconSize * 0.15, w * 0.5, iy + iconSize * 0.5, iconSize * 0.85);
          glow.addColorStop(0, 'rgba(226, 171, 39, 0.24)');
          glow.addColorStop(1, 'rgba(226, 171, 39, 0)');
          ctx.fillStyle = glow;
          ctx.fillRect(ix - iconSize * 0.4, iy - iconSize * 0.4, iconSize * 1.8, iconSize * 1.8);
          ctx.drawImage(img, ix, iy, iconSize, iconSize);

          // Crisp brand wordmark below emblem
          const titlePx = Math.max(18, Math.round(minDim * 0.068));
          ctx.font = '800 ' + titlePx + 'px "Segoe UI", system-ui, -apple-system, sans-serif';
          ctx.fillStyle = '#f6f2ea';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillText('2048 Arena', w * 0.5, iy + iconSize + Math.round(minDim * 0.045));

          const subPx = Math.max(10, Math.round(minDim * 0.028));
          ctx.font = '600 ' + subPx + 'px "Segoe UI", system-ui, -apple-system, sans-serif';
          ctx.fillStyle = 'rgba(243, 201, 91, 0.82)';
          ctx.fillText('STRATEGY · CREATIVE · AI LAB', w * 0.5, iy + iconSize + Math.round(minDim * 0.045) + titlePx + Math.round(minDim * 0.018));

          return c.toDataURL('image/png').split(',')[1];
        })()`
      });
      if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
      const buf = Buffer.from(res.result.value, "base64");
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, buf);
    }
    ws.close();
  } finally {
    try { chrome.kill(); } catch {}
    await sleep(250);
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

function stripPlayStoreRestrictedMarkup(html) {
  let out = html.replace("<head>", "<head>\n  <script>window.__PLAY_STORE_BUILD__ = true;</script>");
  // Strip external APK self-updater banner completely (Google Play Device & Network Abuse compliance)
  out = out.replace(/<div id="appUpdateBanner"[\s\S]*?(?=\s*<nav class="home-module-nav")/, "<!-- Play Store flavor: APK self-updater banner omitted -->\n");
  // Strip external tipping modal completely (Google Play Payments Policy compliance)
  out = out.replace(/<!-- 9\.5 Voluntary Developer Support[\s\S]*?(?=<!-- 10\. Unified AI)/, "<!-- Play Store flavor: external tipping modal omitted -->\n  ");
  // Neutralize any hardcoded tipping / APK sideload URLs in JS constants for Play Store static scanner hygiene
  out = out.replace(/const PAYPAL_TIP_BASE_URL = "https:\/\/paypal\.me\/[^"]+";/, 'const PAYPAL_TIP_BASE_URL = "";');
  out = out.replace(/const KOFI_TIP_URL = "https:\/\/ko-fi\.com\/[^"]+";/, 'const KOFI_TIP_URL = "";');
  out = out.replaceAll('"/downloads/2048-Arena-latest.apk"', '""');
  return out;
}

async function main() {
  const svgText = fs.readFileSync(path.join(APP_DIR, "icon.svg"), "utf8");
  const androidRes = path.join(APP_DIR, "android", "app", "src", "main", "res");
  const iconTargets = [
    { size: 192, outPaths: [path.join(APP_DIR, "icon-192.png")], adaptiveSafeZone: false },
    { size: 512, outPaths: [path.join(APP_DIR, "icon-512.png")], adaptiveSafeZone: false }
  ];
  const splashTargets = [];
  if (fs.existsSync(androidRes)) {
    const densities = [
      ["mipmap-mdpi", 48, 108],
      ["mipmap-hdpi", 72, 162],
      ["mipmap-xhdpi", 96, 216],
      ["mipmap-xxhdpi", 144, 324],
      ["mipmap-xxxhdpi", 192, 432]
    ];
    for (const [dir, sz, fgSz] of densities) {
      const base = path.join(androidRes, dir);
      iconTargets.push({ size: sz, outPaths: [path.join(base, "ic_launcher.png"), path.join(base, "ic_launcher_round.png")], adaptiveSafeZone: false });
      iconTargets.push({ size: fgSz, outPaths: [path.join(base, "ic_launcher_foreground.png")], adaptiveSafeZone: true });
    }
    const splashSpecs = [
      ["drawable", 480, 320],
      ["drawable-land-mdpi", 480, 320],
      ["drawable-land-hdpi", 800, 480],
      ["drawable-land-xhdpi", 1280, 720],
      ["drawable-land-xxhdpi", 1600, 960],
      ["drawable-land-xxxhdpi", 1920, 1280],
      ["drawable-port-mdpi", 320, 480],
      ["drawable-port-hdpi", 480, 800],
      ["drawable-port-xhdpi", 720, 1280],
      ["drawable-port-xxhdpi", 960, 1600],
      ["drawable-port-xxxhdpi", 1280, 1920]
    ];
    for (const [dir, width, height] of splashSpecs) {
      splashTargets.push({ width, height, outPath: path.join(androidRes, dir, "splash.png") });
    }
  }
  await renderAssetsWithChrome(svgText, iconTargets, splashTargets);
  console.log(`[OK] Rendered ${iconTargets.length} icon sets (66% adaptive safe-zone) & ${splashTargets.length} branded splash screens`);

  // Prepare clean static web bundle in dist/ for Capacitor Android (zero .py/.db/.env!)
  const flavorArg = process.argv.find((a) => a.startsWith("--flavor="));
  const flavor = flavorArg ? flavorArg.split("=")[1].trim() : "direct";
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST_DIR, "js"), { recursive: true });
  fs.mkdirSync(path.join(DIST_DIR, "css"), { recursive: true });
  const baseFiles = [
    "index.html", "play.html", "expedition.html", "puzzles.html", "arena.html", "academy.html", "lab.html", "workshop.html", "profile.html", "developer.html", "explore.html", "community.html", "mode.html", "embed.html",
    "privacy.html", "terms.html", "license.html", "LICENSE", "manifest.json", "version.json", "icon.svg", "icon-192.png", "icon-512.png"
  ];
  if (flavor !== "playStore") baseFiles.push("wechat-tip.jpg");
  for (const f of baseFiles) {
    const src = path.join(APP_DIR, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(DIST_DIR, f));
  }
  const sanitizePlayStoreText = (txt) => txt
    .replace(/https?:\/\/(?:www\.)?paypal\.me\/[^\s"'<>)]*/gi, "")
    .replace(/https?:\/\/(?:www\.)?ko-fi\.com\/[^\s"'<>)]*/gi, "")
    .replace(/paypal\.me/gi, "support")
    .replace(/ko-fi\.com/gi, "support");

  if (flavor === "playStore") {
    const idxDist = path.join(DIST_DIR, "index.html");
    const rawIdx = fs.readFileSync(idxDist, "utf8");
    const sanitized = sanitizePlayStoreText(stripPlayStoreRestrictedMarkup(rawIdx));
    fs.writeFileSync(idxDist, sanitized, "utf8");
  }
  if (fs.existsSync(path.join(APP_DIR, "css"))) {
    for (const f of fs.readdirSync(path.join(APP_DIR, "css"))) {
      if (f.endsWith(".css")) fs.copyFileSync(path.join(APP_DIR, "css", f), path.join(DIST_DIR, "css", f));
    }
  }
  for (const f of fs.readdirSync(path.join(APP_DIR, "js"))) {
    if (f.endsWith(".js")) {
      const srcPath = path.join(APP_DIR, "js", f);
      const dstPath = path.join(DIST_DIR, "js", f);
      if (flavor === "playStore" && f === "i18n.js") {
        fs.writeFileSync(dstPath, sanitizePlayStoreText(fs.readFileSync(srcPath, "utf8")), "utf8");
      } else {
        fs.copyFileSync(srcPath, dstPath);
      }
    }
  }
  if (fs.existsSync(path.join(APP_DIR, "js", "locales"))) {
    fs.mkdirSync(path.join(DIST_DIR, "js", "locales"), { recursive: true });
    for (const f of fs.readdirSync(path.join(APP_DIR, "js", "locales"))) {
      if (f.endsWith(".json")) {
        const srcPath = path.join(APP_DIR, "js", "locales", f);
        const dstPath = path.join(DIST_DIR, "js", "locales", f);
        if (flavor === "playStore") {
          fs.writeFileSync(dstPath, sanitizePlayStoreText(fs.readFileSync(srcPath, "utf8")), "utf8");
        } else {
          fs.copyFileSync(srcPath, dstPath);
        }
      }
    }
  }
  if (fs.existsSync(path.join(APP_DIR, "wasm"))) {
    fs.mkdirSync(path.join(DIST_DIR, "wasm"), { recursive: true });
    for (const f of fs.readdirSync(path.join(APP_DIR, "wasm"))) {
      if (f.endsWith(".wasm")) {
        fs.copyFileSync(path.join(APP_DIR, "wasm", f), path.join(DIST_DIR, "wasm", f));
      }
    }
  }
  const copyDirRecursive = (srcDir, dstDir) => {
    if (!fs.existsSync(srcDir)) return;
    fs.mkdirSync(dstDir, { recursive: true });
    for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const sp = path.join(srcDir, ent.name);
      const dp = path.join(dstDir, ent.name);
      if (ent.isDirectory()) copyDirRecursive(sp, dp);
      else if (/\.(jpg|jpeg|png|webp|svg)$/i.test(ent.name)) fs.copyFileSync(sp, dp);
    }
  };
  copyDirRecursive(path.join(APP_DIR, "assets"), path.join(DIST_DIR, "assets"));
  if (fs.existsSync(path.join(APP_DIR, "models"))) {
    fs.mkdirSync(path.join(DIST_DIR, "models"), { recursive: true });
    for (const f of fs.readdirSync(path.join(APP_DIR, "models"))) {
      if (f.endsWith(".bin") || f.endsWith(".json") || f.endsWith(".gz")) {
        fs.copyFileSync(path.join(APP_DIR, "models", f), path.join(DIST_DIR, "models", f));
      }
    }
  }
  console.log(`[OK] Prepared clean Capacitor webDir (${flavor}) in ${DIST_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
