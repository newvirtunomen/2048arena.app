# 2048 Arena — Deployment, Backup, Monitoring & Rollback Runbook (`v2.0.0 — Arena Evolution`, Build 200)

## 1. Production Architecture & Environments
| Environment | Endpoint / Location | Purpose | Telemetry `env` |
|---|---|---|---|
| **Local Dev** | `http://127.0.0.1:8248` (`C:\Users\sheny\.gemini\antigravity\scratch\2048-ai-spectator`) | Development, automated tests & Android builds | `dev` |
| **Production (Primary)** | `https://2048arena.app/` (Cloudflare Tunnel `2048-arena-vps` → RackNerd `127.0.0.1:8248`) | Live global Web, PWA & Android API backend | `prod` |
| **Production (Legacy Bridge)** | `https://2048.terrier-adder.ts.net/` (Tailscale Funnel → `127.0.0.1:8248`) | Seamless compatibility bridge for older links/clients | `prod` |
| **Developer Domain & Mail** | `https://newvirtunom.com/` · `support@newvirtunom.com` (Cloudflare Email Routing) | Developer Website & Support Contact | N/A |
| **Git Repository** | `https://github.com/newvirtunomen/2048arena.app` (`main`) | Source of truth (zero `.env`, DBs, keystores, APKs/AABs committed) | N/A |

## 2. Single-Source Version Control & Pre-Deploy Checklist
1. Edit only `version.json` (`version`, `versionName`, `build`, `codename`, `assetRev`).
2. Run `node scripts/sync_version.mjs` to propagate across `package.json`, `android/app/build.gradle`, `chrome-extension/manifest.json`, `sw.js`, `index.html`, `embed.html`, and `js/ai_worker.js` (`server.py` reads `version.json` dynamically).
3. Verify parity & all suites before staging any deployment:
   ```bash
   node scripts/sync_version.mjs --check
   node tests/test_engine.mjs
   python tests/test_server_api.py
   ```
4. **Never deploy destructively** — always snapshot SQLite & JSON state first via `scripts/backup_data.py --tag pre-v2`.

## 3. SQLite Schema Migrations (`v1` → `v6`) & Rollback Safety
`db.py` runs idempotent, versioned migrations recorded in `schema_migrations` inside `PRAGMA journal_mode=WAL`:
- `v1`–`v4`: Core telemetry, errors, workshop, profiles/auth (`PBKDF2-SHA256`), `auth_identities`, `auth_sessions`, `cloud_saves`, `ugc_reports`, `issue_inbox`, `glicko_ratings`, `seasons`, `tournaments`, `match_series`, `clubs`, `community_items`.
- `v5` (`v2.0.0`): Adds `glicko_history`, `async_challenges`, `cup_configs` (auto-seeds Daily/Weekly/Monthly Cups), `match_tokens`, `appeals`, `puzzle_rush_scores`, `notifications`, `user_privacy`, `feature_flags`, plus `auth_sessions.device_label` and `telemetry_events.is_bot`.
- `v6` (`v2.0.0`): Ensures default operational feature flags (`async_challenges`, `configurable_cups`, `puzzle_rush`, `campaign_mode`, `ai_coach`, `sandbox_mode`, `public_plaza`).

Because all `v5`/`v6` migrations are strictly additive (`CREATE TABLE IF NOT EXISTS` / `ALTER TABLE ADD COLUMN`), existing `v1.1.0` user accounts, cloud saves, leaderboards, and clubs upgrade seamlessly with zero data loss.

## 4. Production Daemons on RackNerd VPS
Managed by non-root user `antigravity` via `crontab`:
```cron
@reboot nohup python3 /home/antigravity/2048/watchdog.pyw 8248 0.0.0.0 >/dev/null 2>&1 &
*/5 * * * * nohup python3 /home/antigravity/2048/watchdog.pyw 8248 0.0.0.0 >/dev/null 2>&1 &
@reboot /home/antigravity/bin/ensure_cloudflared.sh
*/5 * * * * /home/antigravity/bin/ensure_cloudflared.sh
15 3 * * * cd /home/antigravity/2048 && /usr/bin/python3 scripts/backup_data.py --tag daily >> /home/antigravity/2048/backups/cron_backup.log 2>&1
```
- **Tunnel Token Security**: Stored in `~/.cloudflared/tunnel.token` (`chmod 600`) and exported via `TUNNEL_TOKEN` env var.

## 5. Online Zero-Lock Backup, Dry-Run & Emergency Rollback
`scripts/backup_data.py` uses SQLite's online `Connection.backup()` API + SHA-256 verification manifest (retains latest 14 archives automatically).

```bash
# 1. Create manual pre-deploy snapshot (mandatory before any prod release)
python3 scripts/backup_data.py --tag pre-v2-deploy

# 2. Verify backup archive integrity without modifying live data
python3 scripts/backup_data.py --restore backups/2048-backup-<TIMESTAMP>.zip --dry-run

# 3. Full rollback (stop server.py first; creates an automatic pre-restore safety snapshot!)
pkill -f "^/usr/bin/python3.*2048/server\.py" || true
git checkout <PREVIOUS_STABLE_COMMIT>
python3 scripts/backup_data.py --restore backups/2048-backup-<TIMESTAMP>.zip
nohup python3 /home/antigravity/2048/watchdog.pyw 8248 0.0.0.0 >/dev/null 2>&1 &
```

## 6. Health Check, Feature Flags & Admin Operations (`/admin`)
- **Health Endpoint**: `GET https://2048arena.app/api/health` (and `/api/v1/health`)
  - Returns HTTP `200` with `{ "ok": true, "version": "v2.0.0", "versionName": "2.0.0", "build": 200, "codename": "Arena Evolution", "sqlite": "ok", "liveBots": 4, "uptimeSec": ... }`, or HTTP `503` if SQLite fails `SELECT 1`.
- **Admin Ops Dashboard (`https://2048arena.app/admin`)**: Protected by `ADMIN_TOKEN` via `hmac.compare_digest`.
  - **D1 / D7 / D30 Retention & Funnel**: Excludes `is_bot=1` and `env=dev` automatically via `GET /api/admin/retention`.
  - **Live Feature Flags**: Toggle `async_challenges`, `configurable_cups`, `puzzle_rush`, `campaign_mode`, `ai_coach`, `sandbox_mode`, `public_plaza` instantly with zero server restart via `POST /api/admin/feature-flags`.
  - **Competitive Appeals Queue**: Review & resolve flagged replay appeals (`upheld` / `dismissed`) via `GET /api/admin/appeals` and `POST /api/admin/appeals/resolve`.
  - **Emergency Plaza Kill Switch**: Also supported via `ENABLE_PUBLIC_PLAZA=0` in `.env`.

## 7. Multi-Platform Packaging (Android Direct APK, Google Play AAB, Chrome Extension, itch.io)
1. **CRITICAL**: Maintain encrypted offline copies of `android/release.keystore` and `android/keystore.properties` (never committed to Git).
2. Reproducible build commands:
   ```bash
   python scripts/build_apk.py --flavor direct --debug          # QA / Emulator Debug APK
   python scripts/build_apk.py --flavor direct                  # Signed Direct Release APK
   python scripts/build_apk.py --flavor playStore --aab         # Signed Google Play Release AAB (API 36)
   node scripts/build_itch_bundle.mjs                           # Static offline itch.io ZIP
   ```
3. Verify cryptographic signatures (`apksigner verify` / `jarsigner -verify`), zero `.so` 16 KB alignment compliance, and Play Store policy hygiene before any distribution.

## 8. Telegram Community Group & Bot Issue Triage Workflow
- Group members use `/bug <desc>`, `/idea <desc>`, or `/beta <desc>`.
- Admin runs `/summary`, `/list`, `/done <id> [note]`, `/ignore <id>`, `/export` in private Bot chat or pulls locally via:
  ```bash
  python scripts/pull_issues.py --url https://2048arena.app --status open
  ```
