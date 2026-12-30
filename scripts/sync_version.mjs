#!/usr/bin/env node
/**
 * 2048 Arena — Single Source of Truth Version Synchronizer (v4.0.0 Build 400)
 * Reads version.json and synchronizes version strings, cache-bust params & extension engine copies across:
 *   - package.json
 *   - android/app/build.gradle
 *   - chrome-extension/manifest.json + synced core.js / ai.js
 *   - sw.js
 *   - index.html (header badges, NATIVE_APP_VERSION_CODE/NAME, announcement version, ?v=NNN)
 *   - embed.html
 *   - js/ai_worker.js
 *   - server.py fallback manifest
 * Usage:
 *   node scripts/sync_version.mjs          # apply sync
 *   node scripts/sync_version.mjs --check  # exit 1 if any file is out of sync (CI guard)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const checkOnly = process.argv.includes("--check");

const v = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8"));
const mismatches = [];

function patchFile(relPath, transform) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) return;
  const orig = fs.readFileSync(full, "utf8");
  const next = transform(orig);
  if (next !== orig) {
    if (checkOnly) {
      mismatches.push(relPath);
    } else {
      fs.writeFileSync(full, next, "utf8");
      console.log(`[SYNC] ${relPath} -> ${v.tag} (Build ${v.build}, rev ${v.assetRev})`);
    }
  }
}

function syncCopy(srcRel, dstRel) {
  const srcFull = path.join(ROOT, srcRel);
  const dstFull = path.join(ROOT, dstRel);
  if (!fs.existsSync(srcFull)) return;
  const srcBuf = fs.readFileSync(srcFull);
  const dstBuf = fs.existsSync(dstFull) ? fs.readFileSync(dstFull) : null;
  if (!dstBuf || !srcBuf.equals(dstBuf)) {
    if (checkOnly) {
      mismatches.push(dstRel);
    } else {
      fs.writeFileSync(dstFull, srcBuf);
      console.log(`[SYNC] ${dstRel} <- ${srcRel}`);
    }
  }
}

// 1. package.json
patchFile("package.json", (s) => s.replace(/"version":\s*"[^"]+"/, `"version": "${v.version}"`));

// 2. android/app/build.gradle
patchFile("android/app/build.gradle", (s) =>
  s
    .replace(/versionCode\s+\d+/, `versionCode ${v.build}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${v.version}"`)
);

// 3. chrome-extension/manifest.json + synced core.js / ai.js
patchFile("chrome-extension/manifest.json", (s) => s.replace(/"version":\s*"[^"]+"/, `"version": "${v.version}"`));
syncCopy("js/core.js", "chrome-extension/core.js");
syncCopy("js/ai.js", "chrome-extension/ai.js");

// 4. sw.js
patchFile("sw.js", (s) =>
  s.replace(/const CACHE_NAME = "game2048-static-[^"]+";/, `const CACHE_NAME = "game2048-static-v${v.version}-b${v.build}";`)
);

// 5. index.html
patchFile("index.html", (s) =>
  s
    .replace(/v\d+\.\d+\.\d+\s*·\s*b\d+/g, `v${v.version} · b${v.build}`)
    .replace(/2048 Arena · v\d+\.\d+\.\d+ \(Build \d+\)/g, `2048 Arena · v${v.version} (Build ${v.build})`)
    .replace(/更新日志 v\d+\.\d+\.\d+ \(Build \d+\)/g, `更新日志 v${v.version} (Build ${v.build})`)
    .replace(/NATIVE_APP_VERSION_CODE\s*=\s*\d+/g, `NATIVE_APP_VERSION_CODE = ${v.build}`)
    .replace(/NATIVE_APP_VERSION_NAME\s*=\s*"[^"]+"/g, `NATIVE_APP_VERSION_NAME = "${v.version}"`)
    .replace(/(const APP_ANNOUNCEMENT = \{\r?\n\s*version:\s*)"[^"]+"/g, `$1"v${v.version} (Build ${v.build})"`)
    .replace(/\?v=\d{3}/g, `?v=${v.assetRev}`)
);

// 6. embed.html & dedicated multi-subdomain portal HTML pages
for (const htmlFile of ["embed.html", "play.html", "expedition.html", "puzzles.html", "arena.html", "academy.html", "lab.html", "workshop.html", "profile.html", "developer.html", "mode.html"]) {
  patchFile(htmlFile, (s) => s.replace(/\?v=\d{3}/g, `?v=${v.assetRev}`));
}

// 7. js/ai_worker.js & js/horizons_ui.js
patchFile("js/ai_worker.js", (s) => s.replace(/\?v=\d{3}/g, `?v=${v.assetRev}`));
patchFile("js/horizons_ui.js", (s) => s.replace(/v\d+\.\d+\s*·\s*b\d+/g, `v${v.version.split(".").slice(0, 2).join(".")} · b${v.build}`));

// 8. js/engine.js & js/engine_v5.js ENGINE_VERSION & RULES_VERSION
patchFile("js/engine.js", (s) =>
  s
    .replace(/const ENGINE_VERSION = "[^"]+";/, `const ENGINE_VERSION = "${v.engineVersion || v.version}";`)
    .replace(/const RULES_VERSION = "[^"]+";/, `const RULES_VERSION = "${v.ruleSchemaVersion || "5.0"}";`)
);
patchFile("js/engine_v5.js", (s) =>
  s
    .replace(/const ENGINE_VERSION = "[^"]+";/, `const ENGINE_VERSION = "${v.engineVersion || v.version}";`)
    .replace(/const RULES_VERSION = "[^"]+";/, `const RULES_VERSION = "${v.ruleSchemaVersion || "5.0"}";`)
);

// 9. server.py fallback manifest
patchFile("server.py", (s) =>
  s
    .replace(
      /return \{"version": "[^"]+", "tag": "[^"]+", "codename": "[^"]+", "build": \d+, "domain": "[^"]+"\}/,
      `return {"version": "${v.version}", "tag": "${v.tag}", "codename": "${v.codename}", "build": ${v.build}, "domain": "${v.domain}"}`
    )
    .replace(/_VER\.get\('version', '[^']+'\)/g, `_VER.get('version', '${v.version}')`)
    .replace(/_VER\.get\("version"\) or "[^"]+"/g, `_VER.get("version") or "${v.version}"`)
    .replace(/_VER\.get\("build"\) or \d+/g, `_VER.get("build") or ${v.build}`)
    .replace(/_VER\.get\("codename"\) or "[^"]+"/g, `_VER.get("codename") or "${v.codename}"`)
);

if (checkOnly) {
  if (mismatches.length) {
    console.error(`[FAIL] Version drift detected vs version.json (${v.tag} b${v.build}): ${mismatches.join(", ")}`);
    process.exit(1);
  }
  console.log(`[OK] All platform manifests, assets & extension copies match version.json (${v.tag} · Build ${v.build} · ${v.codename})`);
} else {
  console.log(`[DONE] Synchronized all targets to ${v.tag} (Build ${v.build} — ${v.codename})`);
}
