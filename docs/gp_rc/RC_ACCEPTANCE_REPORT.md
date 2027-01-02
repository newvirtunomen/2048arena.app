# 2048 Arena — Google Play Release Candidate Acceptance Report

- **Branch**: `release/v6.0.1-gp-rc`
- **Version**: `v6.0.0 — Beyond the Grid (Build 600 · GP-RC)`
- **Package ID**: `com.newvirtunom.arena2048`
- **Target SDK / Min SDK**: Android API 36 / API 23 (Android 6.0+)
- **Feature Freeze Compliance**: Confirmed — zero new game modes, AI algorithms, themes, social features, or monetization added. Only permitted expansion: 24-language internationalization + RTL.

---

## Three Independent Final Review Passes

### Pass 1: Core Logic, Data Integrity & Security
- **Offline Queue & Sync (`js/offline_sync.js`)**: Verified via `tests/test_offline_sync.mjs` — HTTP `401`/`403` pauses queue with `authRequired: true` (zero data loss); Account A/B isolation verified; single-flight mutex verified; `409` conflict preserved; `429 Retry-After` backoff verified.
- **Cloud Save Conflict Handling (`index.html`)**: Push always sends `expectedUpdatedAt`; `409` renders side-by-side `compareSnapshots` / `renderConflictModalHtml` (with `dir="ltr"` board isolation); Pull preserves both locked slots and strictly newer unlocked local slots.
- **Account Deletion Cascade (`db.py`)**: Verified via `tests/test_security_v6.py` Suite 6 — fixed `tournament_registrations.player_key` bug and cascaded deletion across all v2–v6 user tables including `tactics_matches_v4`, `async_challenges`, `community_items`, `world_records`, `ai_experiments`, and `auth_email_otps`.
- **Server & Engine Suites**: `npm test` (all 11 suites) exited `0`.

### Pass 2: UI/UX, 24-Language i18n, RTL & Accessibility
- **24 Languages (`js/i18n.js` + `js/locales/*.json`)**: Verified via `tests/test_i18n_24.mjs` — 24 languages (6 inline + 18 lazy offline packs), 868/868 key parity, placeholder parity, zero script/XSS payloads, native labels (zero flag emojis), unknown locale fallback to `en`.
- **RTL (`ar`, `he`)**: `<html dir="rtl">` applied automatically; 2048 boards (`.board`, `#board`, `.h4-grid`, `.h4-board-wrap`, `.h4-dpad`, `.tile`, `.h4-cell`) strictly isolated with `direction: ltr !important; unicode-bidi: isolate;`.
- **Headless Chrome E2E (`npm run test:e2e`)**: Desktop (`1280×720`) + Mobile (`390×844`) across Home, Play, Create, Lab, Academy, Arena, Expedition, Puzzles, Profile, Developer & dedicated `/mode/<id>` pages — **`jsErrors: 0`, `netErrors: 0`, `scrollX: 0`, `scrollY: 0`, `heapDeltaKB: 0`, `move200Ms: 10ms`**.
- **Audio & Motion (`js/sound.js`, `css/design_system.css`)**: Safe Web Audio gain clamping + `onended` node disconnect; `body.reduced-motion` matches `prefers-reduced-motion`.

### Pass 3: Android Native Hardening, Play Compliance & Build Artifacts
- **Native Bridge (`MainActivity.java`)**: Enforces `isTrustedAppOrigin` (`https://localhost/` or `capacitor://localhost/`) on ingress & callback, allowlists official Google Web Client ID, disables `file://` and `content://` WebView access, and clamps system accessibility font scaling to `90%–135%`.
- **Signed Google Play AAB (`2048-Arena-v6.0.0-b600-playStore-release.aab`)**:
  - `jarsigner -verify`: **PASSED**
  - Native `.so` libraries: **0** (100% Android 15/16 16 KB page-size compliant)
  - Full case-insensitive scan across ALL `base/assets/public/**/*.{html,js,json,css}`: **0 external payment links (`paypal.me`, `ko-fi.com`), 0 `wechat-tip.jpg`, 0 APK self-updater**
  - 24 languages + offline `privacy.html` / `terms.html` / `license.html` bundled: **VERIFIED**
- **Signed Direct APK (`2048-Arena-v6.0.0-b600-direct-release.apk`)**:
  - Size: `12,524,468` bytes (`11.94 MB`)
  - SHA-256: `93934dfccafc5c13de931c323c3499d3203b4684d0f9b1f859592782cc9b5f64`
  - `apksigner verify`: **PASSED (v1 + v2)**
- **Legal & Store Assets**: `privacy.html` & `terms.html` updated to v6.0.0 RC with accurate Account Deletion / Export / Opt-Out UI paths and complete Data Safety disclosures; all 10 `store_assets/*.png` graphics regenerated.

---

## Honest Disclosure — Unverified / Pending Items
1. **Physical Android Device / Emulator QA**: **Unverified (`Pending Physical Device`)** — `adb devices` reported 0 attached devices/emulators in this build environment. Cold launch, hardware back gesture, Google Credential Manager native sign-in prompt, touch swipe feel, and Android 15/16 Edge-to-Edge insets MUST be verified on physical Android hardware during the 14-day Closed Testing phase before promoting to Production.
2. **Native-Speaker Linguistic Review (18 New Languages)**: The 18 newly added locale packs (`fr`, `de`, `pt`, `pt-BR`, `ru`, `ar`, `he`, `hi`, `id`, `vi`, `th`, `tr`, `it`, `nl`, `pl`, `uk`, `ms`, `sv`) are structurally verified (100% key parity, placeholder parity, RTL isolation), but **pending native-speaker editorial sign-off**.
3. **Production Deployment**: Intentionally NOT pushed or deployed to `https://2048arena.app` or `main` pending user review and approval.
