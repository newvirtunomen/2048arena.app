# 2048 Arena — Google Play Production Launch Checklist (`v1.1.0 Stable · Build 180`)

## 1. App Identity, Target API & Artifacts
- **App Name**: `2048 Arena`
- **Permanent Package ID (`applicationId`)**: `com.newvirtunom.arena2048`
- **Release Version**: `versionName = "1.1.0"`, `versionCode = 180` (`v1.1.0 Stable (Build 180)`)
- **Target & Compile SDK**: **Android 16 (API 36)** (`minSdkVersion = 23`, Android 6.0+) — satisfies Google Play's mandatory post-Aug 31, 2026 API 36 requirement.
- **16 KB Page-Size Compliance**: Pure Java/WebView bundle (**0 native `.so` libraries**), automatically verified in `scripts/build_apk.py`.
- **Android 15/16 Edge-to-Edge, Lifecycle & Back Handling**:
  - `MainActivity.java` handles `SplashScreen.installSplashScreen`, Edge-to-Edge `WindowInsetsCompat` (`systemBars | displayCutout`), `onPause()` auto-save/pause bridge, hardened WebView (no mixed content, no pinch zoom, no file cross-access), and Hardware Back unwinding (`"handled"` / `"exit"`).
  - `AndroidManifest.xml`: `INTERNET` permission ONLY, `allowBackup="false"`, `networkSecurityConfig` (`cleartextTrafficPermitted="false"`), `enableOnBackInvokedCallback="true"`, `resizeableActivity="true"`.
- **Artifacts Generated**:
  - Test/QA Debug APK: `2048-Arena-v1.1.0-b180-direct-debug.apk`
  - Direct Website Signed APK: `2048-Arena-v1.1.0-b180-direct-release.apk`
  - **Google Play Upload AAB**: `2048-Arena-v1.1.0-b180-playStore-release.aab` (strips external tipping, APK self-updater & `wechat-tip.jpg`; omits public Plaza; bundles offline `privacy.html` / `terms.html` / `license.html`; keeps all 6 languages unsplit).
- **Signing & Play App Signing**: Back up `android/release.keystore` and `android/keystore.properties` offline before enrolling in **Play App Signing** (upload key).

## 2. Google Play Console URLs & Contact Fields
- **Developer Website**: `https://newvirtunom.com/` (or `https://2048arena.app/`)
- **Support Email**: `support@newvirtunom.com` (verified Cloudflare Email Routing → developer inbox)
- **Privacy Policy URL**: `https://2048arena.app/privacy`
- **Account Deletion URL (Required)**: `https://2048arena.app/privacy#deletion`
- **Terms & Community Guidelines URL**: `https://2048arena.app/terms`
- **Open-Source License URL**: `https://2048arena.app/license`

## 3. Data Safety Form Copy-Paste Reference
| Data Category | Collected? | Shared with 3rd Parties? | Purpose | Optional? | Encrypted in Transit? |
|---|---|---|---|---|---|
| Nickname & Passphrase Hash (PBKDF2-SHA256) | Yes (optional account) | No | Account management, cross-device sync, leaderboards | Yes (guest plays 100% offline) | Yes (HTTPS/TLS) |
| Email Address & Google Sign-In ID (`sub`) | Yes (only if user selects Email or Google Sign-In/Linking) | No (not shared for ads; transactional OTP emails delivered via Resend) | Account authentication, password recovery & cross-device sync | Yes (optional) | Yes (HTTPS/TLS) |
| Cloud Game Saves (6 manual slots) | Yes (user-initiated upload) | No | Cross-device save backup & restore | Yes | Yes (HTTPS/TLS) |
| Gameplay Scores, Workshop Levels & Rule Mutators | Yes (when submitted) | No | Public leaderboards & Community Workshop | Yes | Yes (HTTPS/TLS) |
| Custom Avatar Image (≤64 KB compressed) | Yes (optional) | No | Profile & leaderboard display | Yes | Yes (HTTPS/TLS) |
| Anonymous Diagnostics & JS Error Logs (`prod`) | Minimal (auto-pruned 90d) | No | App functionality & crash diagnostics | Automatic when online | Yes (HTTPS/TLS) |
| Financial / Location / Contacts / Ads ID (`AD_ID`) | **No** | **No** | N/A | N/A | N/A |

- **Data Deletion Declaration**: Users can delete their account and all associated cloud data directly inside the app (*Me → Account & Security → Permanently Delete Account*) and via `https://2048arena.app/privacy#deletion`.

## 4. App Access, UGC & Content Rating (IARC)
- **App Access**: Select **"All functionality is available without special access."**
  - Reviewer Note: *2048 Arena is guest-first and requires no login to access all 25+ game modes, Seed Studio, Save Slots, or AI Lab. To test optional cloud sync or friends, create any test nickname + 4–16 character passphrase in Me → Account & Security (no email/SMS verification needed), and test immediate deletion in Danger Zone.*
- **UGC Moderation**: Community Workshop levels & Friends DMs provide inline **Report**, server-side profanity/spam moderation (`moderation.py`), one-click **Block/Unblock**, and admin takedown (`/admin`). Unmoderated public Plaza is disabled in `playStore` builds.
- **Content Rating (IARC)**: Expected **Everyone / PEGI 3** (abstract math puzzle; no violence, gambling, or ads; declare user-created puzzle levels & optional direct user interaction with reporting/blocking).
- **Monetization**: Free, Zero Ads, Zero In-App Purchases, Zero external payment links in Play Store build.

## 5. Store Listing Copy (EN & ZH-CN)
- **Category**: Games → Puzzle
- **Short Description (EN, 73/80 chars)**: `Classic 2048 + 18 creative modes, Seed Studio, 1v1 duels, Workshop & AI Lab.`
- **Short Description (ZH-CN, 43/80 chars)**: `经典 2048 与 18 大创意玩法、种子工坊、1v1 同种对战、残局工坊与 AI 实验室。`
- **Full Description (EN)**:
  > **2048 Arena** elevates classic 2048 into a complete, ad-free strategy game and algorithm lab built for offline play and competitive mastery.
  >
  > **25+ Playable Modes**: Classic 4×4 (Ranked or Casual), Daily Same-Seed Challenge, 60s/180s Blitz, Speed-Death, Master Boards (3×3 / 5×5 / 6×6), Obstacle Mode, and 18 Creative Arcade Modes — including Wildcard Prism, Magnet Pull, Quantum Leap, Golden Rush, Chain Surge, Black Hole, Fog, Fever, Mirror, Ice Melt, Dual-Board, 3D Cube, Fibonacci, 12 Tactical Items, and 24-Relic Roguelike.
  >
  > **Universal Deterministic Seeds & SEQ- Composer**: Every run is backed by a reproducible Mulberry32 seed. Inspect live spawn history, replay the exact same seed, or arrange custom spawn sequences (`SEQ-...`) and race the AI on the exact same tile stream.
  >
  > **Web Worker AI Lab**: Watch or benchmark Expectimax Master, Beam-Expectimax, UCB1-MCTS, Greedy, and your own 5-weight Custom AI DNA with 2-generation evolution and explainable move coaching — completely off the main thread.
  >
  > **Fair, Accessible & Free**: 100% free with zero ads, full offline play, 6-slot Save Center with cloud sync, Okabe-Ito colorblind mode, 0ms instant animation accessibility, and 6 languages (EN, 简体中文, 繁體中文, 日本語, 한국어, Español).

## 6. Store Graphics Package (`store_assets/`, 10 verified PNGs)
- `app-icon-512x512.png` (512×512)
- `feature-graphic-1024x500.png` (1024×500)
- 6 Phone Screenshots (`1080×1920`): `phone-1-home`, `phone-2-gameplay`, `phone-3-seedstudio`, `phone-4-ailab`, `phone-5-creative18`, `phone-6-colorblind`
- 2 10-inch Tablet Screenshots (`1920×1200`): `tablet-1-gameplay`, `tablet-2-ailab`
