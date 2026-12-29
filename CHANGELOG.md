# Changelog — 2048 Arena

All notable changes follow the 4-part granular versioning scheme:
`v<Major>.<Stage>.<Iteration> (Build <MonotonicVersionCode>)`

## v1.1.0 Stable (Build 180) — 2026-12-29
**Google Play Formal Release Candidate (RC) — Official Domain, Security, Android 16 & Universal Spawn Seeding**

### Brand, Domain & Android Release Infrastructure
- Launched official custom production domain `https://2048arena.app/` (and `www.2048arena.app`) via persistent Cloudflare Tunnel (`cloudflared`) with Cloudflare Universal SSL, DDoS protection, and `CF-Connecting-IP` edge routing; preserved `2048.terrier-adder.ts.net` as a non-breaking legacy bridge.
- Configured `https://newvirtunom.com/` developer domain and Cloudflare Email Routing forwarding `support@newvirtunom.com` to the developer inbox.
- Established permanent Google Play package identifier **`com.newvirtunom.arena2048`** (`versionName: "1.1.0"`, `versionCode: 180`).
- Upgraded Android compile/target SDK to **Android 16 (API 36)** (`compileSdkVersion = 36`, `targetSdkVersion = 36`) with verified 0 native `.so` libraries (100% 16 KB memory page-size compliant).
- Hardened `MainActivity.java`: Android 15/16 Edge-to-Edge `WindowInsetsCompat` (`systemBars | displayCutout`), Android 12+ `Theme.SplashScreen`, `onPause()` auto-save/auto-pause JS bridge, disabled WebView zoom/mixed-content/file-URL cross-access, and fixed Hardware Back key string bridge (`"handled"` / `"exit"`).
- Replaced all 11 default Capacitor splash images with bespoke dark obsidian & milled brass `2048 Arena` splash art; inset Adaptive Icon foreground to the 66% safe zone; added Android 13+ Material You `<monochrome>` vector icon.
- Added `network_security_config.xml` (`cleartextTrafficPermitted="false"`), `allowBackup="false"`, `enableOnBackInvokedCallback="true"`, `resizeableActivity="true"`, and AAB `bundle.language.enableSplit = false`.

### Universal Spawn-Order Seeding (`SEQ-`)
- Every run across all 25+ modes automatically binds to a deterministic `Mulberry32` run seed (`XXXX-XXXX` or `SEQ-...`) tracking exact PRNG cursor state (`rngCalls`, `spawnIndex`) across Undo, Auto-Save, 6 Manual Slots, and Cloud Saves.
- Added clickable in-game `#runSeedPill`, **Replay Same Seed** in Pause & Game Over screens, expanded Seed Studio to all 22 single-board modes, and added the **`SEQ-` Spawn Sequence Composer** (custom up-to-64 spawn deck + 1-click Pack Current Run Spawns, matching Web Worker AI benchmarks bit-for-bit).

### Security, Reliability & Offline Resilience
- Fixed IP-spoofing rate-limit/lockout bypass in `server.py` (`get_client_ip()` only trusts `CF-Connecting-IP` / rightmost `X-Forwarded-For` from loopback reverse proxy).
- Added strict `Content-Security-Policy` and `Strict-Transport-Security` response headers, bounded `AUTH_LOCKOUT` pruning, and rate limiting on `/api/auth/logout` and `/api/chat`.
- Added optimistic concurrency control (`expectedUpdatedAt` / HTTP `409 Conflict` + force confirmation) to Cloud Saves (`db.py`, `server.py`, `index.html`) preventing silent cross-device save overwrites.
- Upgraded `GET /api/health` to execute a live SQLite `SELECT 1` probe and report DB health & active bot count.
- Added background lifecycle handler (`visibilitychange` / `pagehide` / `__onAndroidPause`), subtle `#offlineStatusPill`, pinch-zoom guard, offline in-app Legal Reader Modal (`#legalDocModal`), `privacy.html#deletion` anchor + Cloud Saves disclosure, and styled `license.html`.
- Completed 100% 6-language localization across all views including AI Assist drawer, Seed Studio spawn rates, AI Lab SVG chart, and the unified AI Support & Feedback Hub (**676 keys × 6 languages, 0 missing**).
- Merged AI Assistant, Feedback submission, and Telegram Community Group into a single **AI Support & Feedback Hub** (`#chatModal`), removing the standalone live Human Support polling tab and orphan legacy modal.
- Added SQLite `issue_inbox` + `bot_settings` tables (`db.py`), dynamic `GET /api/community/config`, full Telegram Group & Bot triage commands (`/bug`, `/idea`, `/beta`, `/summary`, `/list`, `/done`, `/ignore`, `/reopen`, `/export`, `/bindgroup`, `/setgrouplink`, `/help`), daily Telegram digest loop, `/api/admin/issues` endpoints, and `scripts/pull_issues.py` for batch upgrade workflows.
- Added GitHub Actions CI (`.github/workflows/ci.yml`), automated VPS daily SQLite backup cron (`03:15 UTC`), regenerated 10-asset Google Play Store graphics kit (Phone + 10-inch Tablet), and complete Release Engineering documentation.

## v1.0.17 (Build 171) — 2026-12-27
- Adopted 4-part granular versioning (`v1.0.17 (Build 171)`).
- Added Player Innovation Suite (Workshop Rule Mutators + Remix, Beam-Expectimax + Custom AI DNA + Web Worker Evolution, Seed Studio) and Save Center Pro (6 manual slots, Auto-Save live card, lock/rename, SQLite Cloud Saves, JSON export/import).
- Resolved 9 deep-audit bugs across backups, WCAG contrast, PvP RNG fairness, and leaderboard preservation.

## v16.0 – v16.1 — 2026-12-26
- Dedicated Ranked Arena Hub, explicit AI Assist toggle, Expectimax Master (Transposition Table), Roguelike rebalance, Login/Register split + 8-char recovery codes, DM/Profile report & unblock manager, SEO sitemap/robots.

## v14.0 – v15.0 — 2026-12-26
- 5-module Guest-First IA, extracted `css/app.css`, Web Worker AI Lab (UCB1-MCTS + Wilson CI), PBKDF2-SHA256 + Session Tokens, UGC Report/Block, Modern Geometric Art System (`js/art.js` procedural `16384+` WCAG AAA tiles, 24 Relics, 12 Items, 18 Mode Emblems).
