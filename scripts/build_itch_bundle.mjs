#!/usr/bin/env node
/**
 * 2048 Arena — itch.io / Static Web Game Portal Exporter
 * Produces a self-contained relative-path ZIP (2048-Arena-v14.1-itch-web.zip)
 * ready for drag-and-drop upload on itch.io (runs 100% client-side offline including Web Worker AI Lab!).
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(__dirname, "..");
const STAGE_DIR = path.join(APP_DIR, "dist", "itch_stage");

function main() {
  const verMeta = JSON.parse(fs.readFileSync(path.join(APP_DIR, "version.json"), "utf8"));
  const pkgVer = verMeta.version || "v2.0.0";
  const outZip = path.join(APP_DIR, `2048-Arena-${pkgVer}-itch-web.zip`);

  fs.rmSync(STAGE_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(STAGE_DIR, "css"), { recursive: true });
  fs.mkdirSync(path.join(STAGE_DIR, "js"), { recursive: true });
  fs.mkdirSync(path.join(STAGE_DIR, "wasm"), { recursive: true });
  fs.mkdirSync(path.join(STAGE_DIR, "models"), { recursive: true });

  for (const f of ["privacy.html", "terms.html", "license.html", "LICENSE", "manifest.json", "version.json", "icon.svg", "icon-192.png", "icon-512.png"]) {
    const src = path.join(APP_DIR, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(STAGE_DIR, f));
  }
  if (fs.existsSync(path.join(APP_DIR, "wasm"))) {
    for (const f of fs.readdirSync(path.join(APP_DIR, "wasm"))) {
      if (f.endsWith(".wasm")) fs.copyFileSync(path.join(APP_DIR, "wasm", f), path.join(STAGE_DIR, "wasm", f));
    }
  }
  if (fs.existsSync(path.join(APP_DIR, "models"))) {
    for (const f of fs.readdirSync(path.join(APP_DIR, "models"))) {
      fs.copyFileSync(path.join(APP_DIR, "models", f), path.join(STAGE_DIR, "models", f));
    }
  }
  for (const f of fs.readdirSync(path.join(APP_DIR, "css"))) {
    if (f.endsWith(".css")) fs.copyFileSync(path.join(APP_DIR, "css", f), path.join(STAGE_DIR, "css", f));
  }
  for (const f of fs.readdirSync(path.join(APP_DIR, "js"))) {
    if (f.endsWith(".js")) {
      let jsTxt = fs.readFileSync(path.join(APP_DIR, "js", f), "utf8");
      if (f === "ai_worker.js") {
        jsTxt = jsTxt.replace(/importScripts\([^)]+\)/, (m) => m.replaceAll('"/js/', '"./'));
      }
      if (f === "wasm_ai.js") {
        jsTxt = jsTxt.replaceAll('"/wasm/', '(typeof importScripts === "function" ? "../wasm/" : "./wasm/") + "');
      }
      if (f === "ecosystem.js") {
        jsTxt = jsTxt.replaceAll('"/models/', '"./models/');
      }
      fs.writeFileSync(path.join(STAGE_DIR, "js", f), jsTxt, "utf8");
    }
  }

  const rewriteHtml = (raw, isIndex = false) => {
    let out = raw;
    if (isIndex) out = out.replace("<head>", "<head>\n  <script>window.__PLAY_STORE_BUILD__ = true;</script>");
    return out
      .replace(/href="\/css\//g, 'href="./css/')
      .replace(/src="\/js\//g, 'src="./js/')
      .replace(/href="\/icon/g, 'href="./icon')
      .replace(/href="\/manifest\.json"/g, 'href="./manifest.json"')
      .replace(/href="\/privacy"/g, 'href="./privacy.html"')
      .replace(/href="\/terms"/g, 'href="./terms.html"')
      .replace(/href="\/license"/g, 'href="./LICENSE"')
      .replace(/new Worker\("\/js\/ai_worker\.js/g, 'new Worker("./js/ai_worker.js');
  };

  // Rewrite root-absolute static asset links in index.html & dedicated multi-domain portal pages for itch.io CDN subpaths
  fs.writeFileSync(path.join(STAGE_DIR, "index.html"), rewriteHtml(fs.readFileSync(path.join(APP_DIR, "index.html"), "utf8"), true), "utf8");
  for (const page of ["play.html", "expedition.html", "puzzles.html", "arena.html", "academy.html", "lab.html", "workshop.html", "profile.html", "developer.html", "mode.html", "embed.html"]) {
    const pSrc = path.join(APP_DIR, page);
    if (fs.existsSync(pSrc)) {
      fs.writeFileSync(path.join(STAGE_DIR, page), rewriteHtml(fs.readFileSync(pSrc, "utf8"), false), "utf8");
    }
  }

  // Zip via Python zipfile (portable, zero external zip binary needed)
  const py = `import zipfile, os, sys
stage, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    for root, _, files in os.walk(stage):
        for fn in sorted(files):
            full = os.path.join(root, fn)
            zf.write(full, os.path.relpath(full, stage).replace('\\\\', '/'))
print('Wrote', out, os.path.getsize(out), 'bytes')`;
  const r = spawnSync("python", ["-c", py, STAGE_DIR, outZip], { encoding: "utf8" });
  if (r.status !== 0) {
    console.error(r.stderr || r.stdout);
    process.exit(r.status || 1);
  }
  console.log("[itch-bundle]", r.stdout.trim());
  fs.rmSync(STAGE_DIR, { recursive: true, force: true });
}

main();
