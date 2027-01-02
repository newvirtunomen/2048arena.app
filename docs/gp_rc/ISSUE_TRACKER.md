# 2048 Arena — Google Play Launch & Polish (RC Issue Tracker)

- **Branch**: `release/v6.0.1-gp-rc` (branched from `main @ 1f69146`)
- **Target Release Candidate**: `v6.0.0 Beyond the Grid (Build 600 GP-RC)`
- **Scope**: Feature Freeze polish, P0/P1/P2 defect resolution, 24-language i18n + RTL expansion, Android native hardening, Google Play policy compliance, and Release Candidate verification.

---

## Final Issue Status Matrix

| ID | Priority | Category | File(s) | Status | Verification Evidence |
|---|---|---|---|---|---|
| GP-001 | **P0** | Data Integrity / Offline Sync | `js/offline_sync.js` | **Fixed & Verified** | `tests/test_offline_sync.mjs` (401/403 preserves queue with `authRequired: true`) |
| GP-002 | **P0** | Cross-Account Isolation | `js/offline_sync.js`, `index.html` | **Fixed & Verified** | `tests/test_offline_sync.mjs` (Account B skips Account A; logout clears account queue & `STORAGE_CLOUD_SAVES_TS`) |
| GP-003 | **P0** | Sub-Portal & Capacitor Auth | `js/portal_nav.js` | **Fixed & Verified** | Reads `game2048_session_token_v1` with legacy fallback |
| GP-004 | **P0** | Play Store Policy Leak | `scripts/build_android_assets.mjs`, `scripts/build_apk.py` | **Fixed & Verified** | Case-insensitive full-asset scanner caught & fixed `PayPal.Me` in `index.html` + `i18n.js` + `js/locales/*`; AAB scan 0 leaks |
| GP-005 | **P0** | Account Deletion Cascade | `db.py` | **Fixed & Verified** | `tests/test_security_v6.py` Suite 6 (`tournament_registrations.player_key` + all 10+ v4–v6 user tables + `auth_email_otps`) |
| GP-006 | **P0** | Legal / Privacy Path Accuracy | `privacy.html`, `terms.html` | **Fixed & Verified** | Updated to v6.0.0 Build 600; exact Topbar Account Pill & ⚙ Settings paths; IP/UA/cookie/v4–v6 disclosures |
| GP-007 | **P0** | Portable E2E & CI Gates | `tests/e2e_v5_browser.mjs`, `package.json` | **Fixed & Verified** | Cross-platform Chrome/Python/tmp paths; `npm test` runs all 11 suites; `npm run test:e2e` passes cleanly |
| GP-008 | **P1** | Cloud Save Conflict Handling | `index.html`, `js/offline_sync.js` | **Fixed & Verified** | Always sends `expectedUpdatedAt`; 409 renders `compareSnapshots`/`renderConflictModalHtml`; pull preserves newer unlocked local slots |
| GP-009 | **P1** | Android JS Bridge Security | `android/.../MainActivity.java` | **Fixed & Verified** | `isTrustedAppOrigin` check on ingress & callback, `ALLOWED_GOOGLE_CLIENT_ID` allowlist, `setAllowFileAccess(false)` & `setAllowContentAccess(false)` |
| GP-010 | **P1** | Gradle Flavor Isolation | `android/app/build.gradle` | **Fixed & Verified** | `BuildConfig.IS_PLAY_STORE` (`false` for `direct`, `true` for `playStore`) + `isPlayStoreBuild()` JS bridge |
| GP-011 | **P1** | 24-Language i18n + RTL | `js/i18n.js`, `js/locales/*.json`, `js/portal_nav.js`, `css/design_system.css`, `server.py` | **Fixed & Verified** | `tests/test_i18n_24.mjs` (24 × 868 keys, 18 offline packs, RTL `ar`/`he` + LTR-isolated boards) |
| GP-012 | **P1** | Store Assets Refresh | `scripts/generate_store_assets.mjs`, `store_assets/*.png` | **Fixed & Verified** | All 10 Play Store graphics regenerated with v6.0.0 RC copy (`40 Dedicated Modes`, `44 Relics`, `24 Languages · RTL`) |
| GP-013 | **P2** | Android Font Scaling (A11y) | `android/.../MainActivity.java` | **Fixed & Verified** | Clamped system `fontScale` (`90%–135%`) replaces hardcoded `setTextZoom(100)` |
| GP-014 | **P2** | Audio / UX Polish | `js/sound.js`, `css/design_system.css` | **Fixed & Verified** | Safe gain clamping, automatic Web Audio node disconnect on `onended`, `suspend()`, `body.reduced-motion` parity |
| GP-015 | **P2** | Release Hygiene | `scripts/build_apk.py` | **Fixed & Verified** | Updated `DEFAULT_RELEASE_NOTES` to v6.0.0 RC |
| GP-016 | **P1** | Physical Android 15 Device QA & Stat Overflow | `index.html`, `css/app.css`, Physical `23054RA19C` (Android 15 / API 35) | **Fixed & Verified** | Installed & verified on real `23054RA19C` (`1080×2460`, `440 dpi`, Android 15 API 35): cold start `548–609 ms`, 0 Logcat crashes/JS errors, Back key closes modals cleanly, caught & fixed `2^1023` astronomical tile overflow in home 3-column stat bar (`formatCompactStatNum` + `.home-stat-pill` overflow guard). |
