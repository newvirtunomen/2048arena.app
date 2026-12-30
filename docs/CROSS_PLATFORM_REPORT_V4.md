# 2048 Arena v4.0.0 — Cross-Platform Distribution & Packaging Report

> **Single-Source Manifest**: `version.json` (`v4.0.0`, `Build 400`, `Strategic Horizons`, `assetRev: 400`, `engineVersion: 4.0.0`, `ruleSchemaVersion: 4.0`)  
> **Sync Guard**: `node scripts/sync_version.mjs --check` → **PASS**

---

## 1. Verified Distribution Artifacts (`v4.0.0 Build 400`)

| Platform / Channel | Artifact / Entrypoint | Size | Cryptographic / Integrity Verification | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Web & PWA** | `index.html` + `sw.js` (`game2048-static-v4.0.0-b400`) | 11 new v4 JS modules precached | Real Headless Chrome E2E (`390px / 768px / 1280px`, `0px` overflow, `0` JS errors, `0` failed requests, 6 langs live) | **Verified** |
| **Android Direct APK** | `2048-Arena-v4.0.0-b400-direct-release.apk` (local artifact + GitHub Release) | `12,092,047 bytes` (`11.53 MB`, `572` entries) | `apksigner` v1+v2 **Verifies**; `0` native `.so` (100% 16 KB page-size compliant); **Android Emulator (`medium_phone`, API 36) cold-launch & WebView UI visually verified (`0` crash/console errors)**; SHA-256 `47f7d97d7bc934fb408fa45b95677742c972ce2211f866180d302554bd064b93` | **Verified on Emulator** (physical phone check recommended) |
| **Google Play AAB** | `2048-Arena-v4.0.0-b400-playStore-release.aab` (local artifact, gitignored) | `11,665,564 bytes` (`11.13 MB`, `575` entries) | `jarsigner -verify` **PASS**; `0` native `.so` (16 KB compliant); `playStore` hygiene verified (`0` external payment links, `0` APK self-updater, offline legal docs bundled); SHA-256 `a5f0b9441523ce532f988e4fccea52528bcee44cc35691165bc0946090724180` | **Built & Signed** (private local only; not uploaded) |
| **itch.io Static Web Bundle** | `2048-Arena-4.0.0-itch-web.zip` (local artifact, gitignored) | `4,612,251 bytes` (`4.40 MB`) | Includes `models/` & relative `./wasm/` & `./models/` paths for offline/iframe hosting | **Built & Verified** |
| **Chrome MV3 Extension** | `chrome-extension/` (`manifest.json` `4.0.0`) | `manifest.json`, `popup.html`, `popup.js`, synced `core.js` & `ai.js` | Byte-exact `core.js`/`ai.js` sync enforced by `scripts/sync_version.mjs --check` | **Synced & Verified** |
| **Embeddable Widget** | `embed.html` (`?v=400`) | Static zero-dependency embed | Synced cache-bust revision `400` | **Synced & Verified** |

---

## 2. Offline & Local Persistence Parity

- **IndexedDB v4 (`js/storage_idb.js`)**: 24 object stores (14 legacy v1–v3 + 10 additive v4 stores), fully backwards-compatible with existing local saves and run history.
- **Service Worker (`sw.js`)**: Precaches all 11 v4.0 modules (`/js/engine_v4.js` through `/js/horizons_ui.js`) alongside all legacy modules, WASM binaries, icons, and offline legal documents (`/privacy`, `/terms`, `/license`).
- **Guest-First**: Classic, Nexus, Dynamic Worlds, Tactics vs AI, Expedition 4.0, Campaign 4.0, Puzzle Foundry, ARL Sandbox, AI Lab 4.0, and Analytics 4.0 all function offline without mandatory registration.
