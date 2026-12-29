# 2048 Arena — Technical Architecture & Maintenance Guide (`v1.1.0`)

## 1. System Overview
2048 Arena is intentionally engineered with **zero frontend bundler dependencies** and a **pure Python stdlib + SQLite backend**, keeping cold builds fast, security surface small, and long-term solo maintenance straightforward.

```text
Web Browser / PWA (https://2048arena.app)        Android App (com.newvirtunom.arena2048)
  └─ Service Worker (sw.js, offline cache)         └─ Capacitor 7 WebView (dist/ bundled offline)
       │                                                │  (https://localhost -> NATIVE_API_ORIGIN)
       └────────────────────────┬───────────────────────┘
                                ▼ HTTPS (TLS 1.3)
                  Cloudflare Global Edge + Tunnel
                     (2048arena.app / CF-Connecting-IP)
                                │
                                ▼ http://127.0.0.1:8248
                 RackNerd VPS — Python server.py
                  ├─ SQLite WAL (game2048.db via db.py)
                  │   ├─ telemetry_events, client_errors, security_logs
                  │   ├─ workshop_levels (incl. rules_json)
                  │   ├─ auth_sessions, ugc_reports, user_blocks
                  │   └─ cloud_saves (6-slot optimistic concurrency)
                  ├─ Atomic JSON stores (profiles.json, leaderboards, DMs, support)
                  ├─ Content Moderation (moderation.py)
                  └─ 24/7 Exhibition Spectate Bots (bots.py, explicitly labeled AI BOT)
```

## 2. Frontend Modular Architecture
| File | Responsibility |
|---|---|
| `index.html` | 5-module Guest-First UI shell, game controller, lifecycle/offline hooks, Save Center Pro, Seed Studio, Ranked Hub, AI Lab UI |
| `css/app.css` | Unified design tokens, 12 themes, Okabe-Ito colorblind mode, high-contrast & 0ms motion accessibility, responsive mobile/tablet/desktop layouts |
| `js/core.js` | Pure UI-agnostic 2048 move/merge engine, Fibonacci & Wildcard/Obstacle rules, `Mulberry32` seeded PRNG, `SEQ-` spawn-order codec, tracked RNG cursor, board URL codec (shared by browser, Web Worker & Node unit tests) |
| `js/ai.js` | Bitboard Expectimax, Expectimax Master (Transposition Table), Beam-Expectimax, Custom 5-weight AI DNA codec, true UCB1-MCTS, Greedy, Random, 4-dimension evaluator, multi-mode tactical solvers |
| `js/ai_worker.js` | Dedicated Web Worker isolating heavy benchmarks, 2-Gen DNA evolution, replay post-mortems, Wilson-CI endgame solver & same-seed AI races off the UI thread |
| `js/art.js` | Procedural infinite `16384+` tile art (WCAG AAA contrast checked), 24 Roguelike relics, 12 tactical items, 18 mode emblems & 6 rank crests |
| `js/i18n.js` | Complete 6-language dictionary (`zh`, `zh-TW`, `en`, `ja`, `ko`, `es` — **670 keys × 6 languages, 0 missing**) |
| `js/sound.js` | Zero-asset Web Audio API synthesizer (5 sound packs + master volume) |
| `js/avatar.js` | 12 geometric vector avatars + XSS-safe renderer |
| `js/quests.js` | Deterministic daily quest pool (12 quests) + 12 unlockable titles |

## 3. Version Synchronization Map
Whenever bumping a release (`vX.Y.Z` / `Build N`), update these synchronized points and run `npm test`:
1. `android/app/build.gradle` (`versionCode`, `versionName`)
2. `package.json` (`version`)
3. `server.py` (`APP_VERSION`, `APP_VERSION_NAME`, `APP_VERSION_CODE`, `APP_BUILD_LABEL`, `DEFAULT_APP_RELEASE_NOTES`)
4. `index.html` (`?v=N` query params, `NATIVE_APP_VERSION_CODE`, `NATIVE_APP_VERSION_NAME`, `APP_ANNOUNCEMENT`, header/gate/footer labels)
5. `js/ai_worker.js` (`importScripts` `?v=N`)
6. `sw.js` (`CACHE_NAME`)
7. `privacy.html` & `terms.html` (version & effective date header)
8. `scripts/build_apk.py` (`DEFAULT_RELEASE_NOTES`)
9. `tests/test_engine.mjs` & `tests/test_server_api.py` (version assertions)

## 4. Dual Android Distribution Flavors
- **`direct` Flavor** (`python scripts/build_apk.py --flavor direct`): Official website APK with in-app update checks and voluntary support channels.
- **`playStore` Flavor** (`python scripts/build_apk.py --flavor playStore --aab`): Strictly compliant Google Play AAB — build-time strips `#tipModal`, `#appUpdateBanner`, external payment/APK URLs, and `wechat-tip.jpg`; omits unmoderated public Plaza; bundles offline `privacy.html`, `terms.html`, and `license.html`; runs automated post-build policy + 16 KB alignment + `jarsigner` signature verification.
