# 2048 Arena — Deployment, Backup, Monitoring & Rollback Runbook (`v4.0.0 — Strategic Horizons`, Build 400)

## 1. Production Architecture & Environments
| Environment | Endpoint / Location | Purpose | Telemetry `env` |
|---|---|---|---|
| **Local Dev** | `http://127.0.0.1:8248` (`C:\Users\sheny\.gemini\antigravity\scratch\2048-ai-spectator`) | Development, automated tests & cross-platform builds | `dev` |
| **Production (Primary)** | `https://2048arena.app/` (Cloudflare Tunnel `2048-arena-vps` → RackNerd `127.0.0.1:8248`) | Live global Web, PWA & Android API backend | `prod` |
| **Production (Legacy Bridge)** | `https://2048.terrier-adder.ts.net/` (Tailscale Funnel → `127.0.0.1:8248`) | Backward-compatible bridge for legacy links | `prod` |
| **Git Repository** | `https://github.com/newvirtunomen/2048arena.app` (`main`) | Source of truth (zero `.env`, DBs, keystores, APKs/AABs committed) | N/A |

## 2. Single-Source Version Control & Pre-Deploy Checklist
1. Edit only `version.json` (`version`, `tag`, `codename`, `build`, `assetRev`, `engineVersion`, `ruleSchemaVersion`).
2. Run `node scripts/sync_version.mjs` to propagate across `package.json`, `android/app/build.gradle`, `chrome-extension/manifest.json` (+ synced `core.js`/`ai.js`), `sw.js`, `index.html`, `embed.html`, `js/ai_worker.js`, `js/engine.js`, and `server.py`.
3. Mandatory pre-release verification gate:
   ```bash
   node scripts/sync_version.mjs --check
   node tests/test_engine.mjs            # 58 / 58 PASS
   node tests/test_v4_phases.mjs         # 21 / 21 PASS
   python tests/test_server_api.py       # 75 / 75 PASS
   node scripts/balance_sim_v4.mjs       # 0 invariant violations
   ```
4. **Never deploy destructively** — always snapshot SQLite & JSON state first via `scripts/backup_data.py --tag pre-v4-deploy`.

## 3. SQLite Schema Migrations (`v1` → `v11`) & Zero-Risk Rollback
`db.py` applies additive `v9`, `v10`, and `v11` migrations automatically on startup (`nexus_runs_v4`, `tactics_matches_v4`, `tournaments_v4`, `spectator_feeds_v4`, `club_challenges_v4`, `puzzle_foundry_v4`, `arl_rules_v4`, `ai_models_v4`, `fairness_telemetry_v4`). Zero existing `v1–v8` tables or columns are modified or dropped. See [docs/DB_MIGRATIONS_V4.md](DB_MIGRATIONS_V4.md) for exact rollback SQL.

```bash
# 1. Online zero-lock snapshot before deploy
python3 scripts/backup_data.py --tag pre-v4-deploy

# 2. Dry-run verify archive integrity
python3 scripts/backup_data.py --restore backups/2048-backup-<TIMESTAMP>.zip --dry-run

# 3. Full rollback (stop server.py; automatically saves a pre-restore safety snapshot!)
pkill -f "2048/server\.py" || true
git checkout <previous-stable-sha>
python3 scripts/backup_data.py --restore backups/2048-backup-<TIMESTAMP>.zip
# watchdog.pyw automatically respawns server.py on 0.0.0.0:8248 within ~5s
```

## 4. Health Check, Telemetry & Operations (`/admin`)
- `GET https://2048arena.app/api/health` → HTTP `200` (`version: "v4.0.0"`, `build: 400`, `codename: "Strategic Horizons"`, `sqlite: "ok"`).
- `/admin` (`X-Admin-Token`): Real D1/D7/D30 retention excluding bots/dev, Appeals resolution queue, and hot-toggleable Feature Flags.

## 5. Multi-Platform Reproducible Packaging
```bash
node scripts/build_itch_bundle.mjs                        # Offline static itch.io ZIP (with models/ & ./wasm/)
python scripts/build_apk.py --flavor direct               # Signed Direct Release APK (v4.0.0 b400)
python scripts/build_apk.py --flavor playStore --aab      # Signed Play Store AAB (API 36, 0 native .so)
```
