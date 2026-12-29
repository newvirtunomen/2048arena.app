#!/usr/bin/env node
/**
 * 2048 Arena — Single Source of Truth Version Synchronizer (Sec 20)
 * Reads version.json and synchronizes version strings & cache-bust query params across:
 *   - package.json
 *   - android/app/build.gradle
 *   - chrome-extension/manifest.json
 *   - sw.js
 *   - index.html
 *   - embed.html
 *   - js/ai_worker.js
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

// 1. package.json
patchFile("package.json", (s) => s.replace(/"version":\s*"[^"]+"/, `"version": "${v.version}"`));

// 2. android/app/build.gradle
patchFile("android/app/build.gradle", (s) =>
  s
    .replace(/versionCode\s+\d+/, `versionCode ${v.build}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${v.version}"`)
);

// 3. chrome-extension/manifest.json
patchFile("chrome-extension/manifest.json", (s) => s.replace(/"version":\s*"[^"]+"/, `"version": "${v.version}"`));

// 4. sw.js
patchFile("sw.js", (s) =>
  s.replace(/const CACHE_NAME = "game2048-static-[^"]+";/, `const CACHE_NAME = "game2048-static-v${v.version}-b${v.build}";`)
);

// 5. index.html (header badge + NATIVE_APP_VERSION_CODE + asset query ?v=NNN)
patchFile("index.html", (s) =>
  s
    .replace(/v\d+\.\d+\.\d+\s*·\s*b\d+/g, `v${v.version} · b${v.build}`)
    .replace(/NATIVE_APP_VERSION_CODE\s*=\s*\d+/g, `NATIVE_APP_VERSION_CODE = ${v.build}`)
    .replace(/\?v=\d{3}/g, `?v=${v.assetRev}`)
);

// 6. embed.html
patchFile("embed.html", (s) => s.replace(/\?v=\d{3}/g, `?v=${v.assetRev}`));

// 7. js/ai_worker.js
patchFile("js/ai_worker.js", (s) => s.replace(/\?v=\d{3}/g, `?v=${v.assetRev}`));

if (checkOnly) {
  if (mismatches.length) {
    console.error(`[FAIL] Version drift detected vs version.json (${v.tag} b${v.build}): ${mismatches.join(", ")}`);
    process.exit(1);
  }
  console.log(`[OK] All platform manifests & assets match version.json (${v.tag} · Build ${v.build} · ${v.codename})`);
} else {
  console.log(`[DONE] Synchronized all targets to ${v.tag} (Build ${v.build} — ${v.codename})`);
}
