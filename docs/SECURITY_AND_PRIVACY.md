# 2048 Arena — Security & Privacy Architecture (`v1.1.0`)

## 1. Authentication & Credential Security
- **Password Hashing**: PBKDF2-HMAC-SHA256 with **120,000 iterations** and per-account random 96-bit salt (`secrets.token_hex(12)`). Legacy pre-v14 single-round SHA-256 accounts are transparently upgraded to PBKDF2 upon next valid login. Plaintext passphrases are never stored or logged.
- **Session Management**: Cryptographically random 256-bit tokens (`secrets.token_urlsafe(32)`), persisted in SQLite (`auth_sessions`) exclusively as SHA-256 hashes with expiration and single-click all-device revocation (`POST /api/auth/logout`, passphrase change, recovery reset, account deletion).
- **Account Recovery**: One-time 8-character unambiguous recovery codes (`XXXX-XXXX`), stored solely as salted PBKDF2-SHA256 hashes and rotated immediately on use.
- **Brute-Force Protection**: Account lockout (`AUTH_MAX_FAILS = 5`, 15-minute cooldown) with bounded memory pruning (`>500` stale purge), logged to SQLite `security_logs`, paired with per-IP sliding-window rate limits across all auth, social, UGC, and save endpoints.

## 2. Network, Injection & Anti-Abuse Controls
- **Anti-Spoof Client IP Resolution**: `get_client_ip()` trusts `CF-Connecting-IP` or the rightmost `X-Forwarded-For` hop **strictly** when the TCP peer is loopback (`127.0.0.1` / `::1`, i.e., our local Cloudflare Tunnel / reverse proxy). Direct remote peers cannot spoof rate-limit IPs.
- **HTTP Security Headers**: `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, and `Strict-Transport-Security` (over HTTPS).
- **CSRF & CORS**: Strict `Origin` validation rejecting cross-origin POSTs (`403 Forbidden`), permitting only same-origin, explicit trusted domains (`2048arena.app`, `www.2048arena.app`, `2048.terrier-adder.ts.net`), and Capacitor WebView local origins.
- **SQL & Path Safety**: 100% parameterized SQLite queries (`?` placeholders) in `db.py`; static file handler blocks `.env`, `.py`, `.db`, `.keystore`, `.apk`, `.aab`, `tests/`, `docs/`, `backups/`, `store_assets/`, `android/`, and dotfiles with HTTP `403`.
- **Anti-Cheat & Cloud-Save Integrity**:
  - Server-side mathematical plausibility checks + `runNonce` replay prevention (`HTTP 409`) on ranked leaderboard submissions; AI bots never enter human rankings.
  - Optimistic concurrency locking (`expectedUpdatedAt` → `HTTP 409 Conflict`) on `POST /api/saves/cloud` prevents silent cross-device save overwrites.
- **Android Client Hardening**:
  - `network_security_config.xml` enforces `cleartextTrafficPermitted="false"`.
  - `AndroidManifest.xml` sets `allowBackup="false"` and requests only `android.permission.INTERNET` (zero dangerous permissions, zero `AD_ID`).
  - WebView disables mixed content, zoom controls, and `file://` cross-origin access.

## 3. Privacy & Google Play Data Safety Compliance
- **Guest-First, Zero Ads, Zero Tracking SDKs**: Core gameplay, all 25+ modes, Seed Studio, and AI Lab run 100% offline with zero registration required.
- **Data Minimization & Retention**: Telemetry & JS error logs exclude PII and auto-prune after 90 days (`db.prune_old_records(90)`).
- **User Rights**:
  - Full JSON export of cloud profile + cloud saves (`POST /api/profile/export`).
  - Immediate self-service permanent deletion in-app & web (`POST /api/profile/delete`) + documented email deletion fallback (`support@newvirtunom.com`), published at `https://2048arena.app/privacy#deletion`.
- **UGC Moderation**: Profanity/spam filter (`moderation.py`), inline Report (`POST /api/ugc/report`), Block/Unblock (`POST /api/user/block`), admin takedown queue (`/admin`), and `ENABLE_PUBLIC_PLAZA` kill switch (`playStore` builds omit public live Plaza entirely).
