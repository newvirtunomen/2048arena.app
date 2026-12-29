# 2048 Arena `v3.0.0 — Mastery & Competition` · Cross-Platform Compatibility Report

> Explicitly documents what each distribution channel supports and what was actually verified — **zero fake entries or unsupported stubs**.

## 1. Platform Capability Matrix
| Capability | Desktop Web | Mobile Web | PWA (Offline) | Android Direct APK | Google Play AAB | Chrome MV3 Ext | Embed Widget (`/embed`) |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Classic 3.0 + 3-Tier HUD Density + Input Buffer | ✅ Full | ✅ Full | ✅ Offline | ✅ Offline | ✅ Offline | ✅ Compact | ✅ Focused |
| Expedition 3.0 (44 Relics, 6 Bosses, DAG Map) | ✅ Full | ✅ Full | ✅ Offline | ✅ Offline | ✅ Offline | ➖ Links to Web | ➖ Scope: Classic/Daily/Seed |
| Arena 3.0 (Glicko-2, Async Ghost, Cups, PvP) | ✅ Online | ✅ Online | ⚠ Online only | ✅ Online | ✅ Online | ➖ Links to Web | ➖ Scope: Single-player |
| AI Lab 3.0 (WASM + SIMD + 10-Algo Benchmark) | ✅ Full | ✅ Full | ✅ Offline | ✅ Offline | ✅ Offline | ✅ Hint Helper | ➖ Unassisted |
| Replay Studio 3.0 (6-Tier Quality, What-If) | ✅ Full | ✅ Full | ✅ Offline | ✅ Offline | ✅ Offline | ➖ Links to Web | ➖ Scope: Play |
| Academy 3.0 (8-Dim Skills, Puzzle Rush 3.0) | ✅ Full | ✅ Full | ✅ Offline | ✅ Offline | ✅ Offline | ➖ Links to Web | ➖ Scope: Play |
| Workshop 3.0 (Declarative Rules + AI Playtest) | ✅ Full | ✅ Full | ✅ Local Drafts | ✅ Full | ✅ Full | ➖ Links to Web | ✅ Custom Seed |
| In-App APK Updater & Voluntary Tipping | ✅ Direct Web | ✅ Direct Web | ✅ Direct Web | ✅ Included | **🚫 Stripped (Play Policy)** | ➖ N/A | ➖ Omitted |
| 6 Languages (`zh/zh-TW/en/ja/ko/es`, 843 keys) | ✅ Verified | ✅ Verified | ✅ Verified | ✅ Bundled | ✅ Bundled | ✅ EN/ZH | ✅ Verified |

## 2. Verification Summary
- **Desktop Web (`1280×800`) / Tablet (`768×1024`) / Mobile Web (`390×844`)**: Verified via live Headless Chrome CDP (`scratch/e2e_v3_chrome.mjs`) — **0px horizontal overflow**, **0 JS exceptions**, **0 failed network requests**.
- **PWA & Service Worker (`sw.js`)**: `CACHE_NAME = "game2048-static-v3.0.0-b300"` precaches all 30 static/JS/WASM modules; tested automatically in `tests/test_engine.mjs` Test 58.
- **Android Direct APK & Google Play AAB (`com.newvirtunom.arena2048`, `versionCode 300`, `versionName "3.0.0"`, API 36)**:
  - Reproducibly built via Capacitor + Gradle (`scripts/build_apk.py`).
  - Cryptographically signed & verified (`apksigner` v1+v2 for APK; `jarsigner -verify` for AAB).
  - **0 native `.so` libraries** → 100% Android 15/16 16 KB page-size compliant.
  - Play Store AAB verified with `__PLAY_STORE_BUILD__ = true`, 0 external payment links, 0 APK self-updater markup, and offline bundled legal pages.
  - *Honest Status*: `v3.0.0 (Build 300)` physical-device install smoke test is marked **Pending physical device check** (prior Android 16 emulator runtime test passed on `5fbec24`).
- **Chrome Extension MV3 (`chrome-extension/manifest.json`)**: Synced to `v3.0.0` via `scripts/sync_version.mjs --check`, strict MV3 CSP (no `eval`, no remote script execution).
- **itch.io Offline Static ZIP (`2048-Arena-3.0.0-itch-web.zip`)**: Rewritten relative paths including `wasm/` + all v3.0.0 JS modules (`1,037,506 B`).
