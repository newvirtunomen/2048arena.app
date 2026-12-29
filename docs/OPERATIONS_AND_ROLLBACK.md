# 2048 Arena — Deployment, Backup, Monitoring & Rollback Runbook (`v1.1.0`)

## 1. Production Architecture & Environments
| Environment | Endpoint / Location | Purpose | Telemetry `env` |
|---|---|---|---|
| **Local Dev** | `http://127.0.0.1:8248` (`C:\Users\sheny\.gemini\antigravity\scratch\2048-ai-spectator`) | Development, automated tests & Android builds | `dev` |
| **Production (Primary)** | `https://2048arena.app/` (Cloudflare Tunnel `2048-arena-vps` → RackNerd `127.0.0.1:8248`) | Live global Web & Android API backend | `prod` |
| **Production (Legacy Bridge)** | `https://2048.terrier-adder.ts.net/` (Tailscale Funnel → `127.0.0.1:8248`) | Seamless compatibility bridge for older links/clients | `prod` |
| **Developer Domain & Mail** | `https://newvirtunom.com/` · `support@newvirtunom.com` (Cloudflare Email Routing) | Google Play Developer Website & Support Contact | N/A |
| **Git Repository** | `https://github.com/newvirtunomen/2048` (`main`) | Source of truth (zero `.env`, DBs, keystores, APKs committed) | N/A |

## 2. Production Daemons on RackNerd VPS
Managed by non-root user `antigravity` via `crontab`:
```cron
@reboot nohup python3 /home/antigravity/2048/watchdog.pyw 8248 0.0.0.0 >/dev/null 2>&1 &
*/5 * * * * nohup python3 /home/antigravity/2048/watchdog.pyw 8248 0.0.0.0 >/dev/null 2>&1 &
@reboot /home/antigravity/bin/ensure_cloudflared.sh
*/5 * * * * /home/antigravity/bin/ensure_cloudflared.sh
15 3 * * * cd /home/antigravity/2048 && /usr/bin/python3 scripts/backup_data.py --tag daily >> /home/antigravity/2048/backups/cron_backup.log 2>&1
```
- **Tunnel Token Security**: Stored in `~/.cloudflared/tunnel.token` (`chmod 600`) and exported via environment variable (`TUNNEL_TOKEN`), never visible in `ps` command arguments.

## 3. Online Zero-Lock Backup & Rollback
`scripts/backup_data.py` uses SQLite's online `Connection.backup()` API + SHA-256 verification manifest (retains latest 14 archives automatically).

```bash
# Create manual pre-deploy snapshot
python3 scripts/backup_data.py --tag pre-deploy

# Verify backup archive integrity without touching live data
python3 scripts/backup_data.py --restore backups/2048-backup-<TIMESTAMP>.zip --dry-run

# Full rollback (stop server.py first; automatically creates a pre-restore safety snapshot!)
pkill -f "^/usr/bin/python3.*2048/server\.py" || true
python3 scripts/backup_data.py --restore backups/2048-backup-<TIMESTAMP>.zip
```

## 4. Health Check & Monitoring
- **Endpoint**: `GET https://2048arena.app/api/health`
  - Returns HTTP `200` with `{ "ok": true, "version": "v1.1.0", "versionName": "1.1.0", "build": 180, "fullVersion": "v1.1.0 (Build 180)", "domain": "2048arena.app", "sqlite": "ok", "liveBots": 4, "uptimeSec": ... }`, or HTTP `503` if SQLite fails `SELECT 1`.
- **Admin Dashboard**: `https://2048arena.app/admin` (protected by `ADMIN_TOKEN` via `hmac.compare_digest`). Monitor `client_errors`, `security_logs`, `ugc_reports`, and support inbox.
- **Emergency Plaza Kill Switch**: Set `ENABLE_PUBLIC_PLAZA=0` in `.env` and restart `server.py`.

## 5. Android Build & Keystore Backup Procedure
1. **CRITICAL**: Maintain encrypted offline copies of `android/release.keystore` and `android/keystore.properties` (never committed to Git).
2. Build all 3 artifacts reproducibly:
   ```bash
   python scripts/build_apk.py --flavor direct --debug          # Test / QA APK
   python scripts/build_apk.py --flavor direct                  # Signed Direct Release APK
   python scripts/build_apk.py --flavor playStore --aab         # Signed Google Play Release AAB (API 36)
   ```
3. Verify cryptographic signatures (`apksigner verify` / `jarsigner -verify`) and automated Play Store policy + 16 KB alignment output before upload.

## 6. Telegram Community Group & Bot Issue Triage Workflow

1. **Create & Bind Group (One-Time)**:
   - Create a Telegram group (e.g., `2048 Arena 玩家交流与封测群`) and add your Bot (`TELEGRAM_BOT_TOKEN`).
   - In `@BotFather`, either set `/setprivacy` → **Disable** or promote the Bot to Group Admin (without delete permissions needed) so it receives slash commands cleanly.
   - Inside the group, the admin sends `/bindgroup` — the Bot persists `tg_group_id` into SQLite (`bot_settings`).
   - In private chat with the Bot, the admin sends `/setgrouplink https://t.me/+YourInviteLink` — the game's unified **AI Support & Feedback** modal immediately loads the group link via `GET /api/community/config` without redeploying.
2. **Everyday Issue Collection & Summary**:
   - Players in-game use the unified **AI Support & Feedback** modal (AI answers first; Feedback box submits directly to `issue_inbox` + Admin Telegram).
   - Group members send `/bug <desc>`, `/idea <desc>`, or `/beta <desc>` (or reply to any message with `/bug`).
   - Admin uses `/summary`, `/list`, `/done <id> [note]`, `/ignore <id>`, `/export` in private chat; daily digest pushes automatically at `TELEGRAM_DIGEST_HOUR` (default `21`) when open issues exist.
3. **Pull & Batch Upgrade**:
   ```bash
   python scripts/pull_issues.py --url https://2048arena.app --status open
   # After fixes are verified and deployed:
   python scripts/pull_issues.py --url https://2048arena.app --mark-done 1,2,3 --note "Fixed in v1.1.1"
   ```
