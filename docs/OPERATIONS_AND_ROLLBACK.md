# 2048 Arena — Deployment, Backup, Monitoring & Rollback Runbook (`v3.0.0 — Mastery & Competition`, Build 300)

## 1. Production Architecture & Environments
| Environment | Endpoint / Location | Purpose | Telemetry `env` |
|---|---|---|---|
| **Local Dev** | `http://127.0.0.1:8248` (`C:\Users\sheny\.gemini\antigravity\scratch\2048-ai-spectator`) | Development, automated tests & cross-platform builds | `dev` |
| **Production (Primary)** | `https://2048arena.app/` (Cloudflare Tunnel `2048-arena-vps` → RackNerd `127.0.0.1:8248`) | Live global Web, PWA & Android API backend | `prod` |
| **Production (Legacy Bridge)** | `https://2048.terrier-adder.ts.net/` (Tailscale Funnel → `127.0.0.1:8248`) | Backward-compatible bridge for legacy links | `prod` |
| **Git Repository** | `https://github.com/newvirtunomen/2048arena.app` (`main`) | Source of truth (zero `.env`, DBs, keystores, APKs/AABs committed) | N/A |

## 2. Single-Source Version Control & Pre-Deploy Checklist
1. Edit only `version.json` (`version`, `tag`, `codename`, `build`, `assetRev`).
2. Run `node scripts/sync_version.mjs` to propagate across `package.json`, `android/app/build.gradle`, `chrome-extension/manifest.json`, `sw.js`, `index.html`, `embed.html`, and `js/ai_worker.js`.
3. Mandatory pre-release verification gate:
   ```bash
   node scripts/sync_version.mjs --check
   node tests/test_engine.mjs            # 58 / 58 PASS
   python tests/test_server_api.py       # 72 / 72 PASS
   ```
4. **Never deploy destructively** — always snapshot SQLite & JSON state first via `scripts/backup_data.py --tag pre-v3-deploy`.

## 3. SQLite Schema Migrations (`v1` → `v8`) & Zero-Risk Rollback
`db.py` applies additive `v7` & `v8` migrations automatically on startup (`glicko_ruleset_ratings`, `settled_matches`, `expedition_runs`, `workshop_rules_v3`, `workshop_ratings_v3`, `workshop_subscriptions_v3`, `ai_tournament_records`, `player_growth_v3`, plus 5 v3.0.0 feature flags). All existing `v1.x`/`v2.0.0` user accounts, cloud saves, clubs, and leaderboards migrate with zero data loss.

```bash
# 1. Online zero-lock snapshot before deploy
python3 scripts/backup_data.py --tag pre-v3-deploy

# 2. Dry-run verify archive integrity
python3 scripts/backup_data.py --restore backups/2048-backup-<TIMESTAMP>.zip --dry-run

# 3. Full rollback (stop server.py; automatically saves a pre-restore safety snapshot!)
pkill -f "2048/server\.py" || true
git checkout 26ba15c
python3 scripts/backup_data.py --restore backups/2048-backup-<TIMESTAMP>.zip
# watchdog.pyw automatically respawns server.py on 0.0.0.0:8248 within ~5s
```

## 4. Health Check, 13 Live Feature Flags & Operations (`/admin`)
- `GET https://2048arena.app/api/health` → HTTP `200` (`version: "v3.0.0"`, `build: 300`, `codename: "Mastery & Competition"`, `sqlite: "ok"`).
- `/admin` (`X-Admin-Token`): Real D1/D7/D30 retention excluding bots/dev, Appeals resolution queue, and 13 hot-toggleable Feature Flags (`expeditionV3`, `replayStudio3`, `academySkill8`, `workshopV3`, `aiTournament3`, etc.).

## 5. Multi-Platform Reproducible Packaging
```bash
node scripts/build_itch_bundle.mjs                        # Offline static itch.io ZIP
python scripts/build_apk.py --flavor direct               # Signed Direct Release APK
python scripts/build_apk.py --flavor playStore --aab      # Signed Play Store AAB (API 36)
```
