# 2048 Arena `v3.0.0` · Database & Client Storage Migration Guide

## 1. Server SQLite Schema Migrations (`v1` → `v8`)
All migrations in `db.py` execute idempotently under `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;` and are recorded in `schema_migrations`:

| Version | Migration Name | Key Additive Schema Changes | Breaking? |
|---:|---|---|---|
| `v1`–`v4` | Core, Ecosystem, Platform v2 | Telemetry, errors, workshop, PBKDF2 auth, `auth_identities`, `auth_sessions`, `cloud_saves`, `glicko_ratings`, tournaments, series, clubs, `community_items` | No |
| `v5`–`v6` | Arena Evolution `v2.0.0` | `glicko_history`, `async_challenges`, `cup_configs`, `match_tokens`, `appeals`, `puzzle_rush_scores`, `notifications`, `user_privacy`, `feature_flags` | No |
| **`v7`** | **`mastery_v3_multiruleset_glicko_idempotency_async_types`** | Adds `glicko_ruleset_ratings` (indexed on `(ruleset, placement_done DESC, rating DESC)`), `settled_matches` (PK `match_id` duplicate guard), `async_challenges.{challenge_type, series_best_of, ruleset_json}`, `user_privacy.analytics_opt_out` | **No (100% additive)** |
| **`v8`** | **`mastery_v3_expedition_workshop_rules_ai_tournaments_growth`** | Adds `expedition_runs`, `workshop_rules_v3`, `workshop_ratings_v3`, `workshop_subscriptions_v3`, `ai_tournament_records`, `player_growth_v3` + 5 v3.0.0 default feature flags | **No (100% additive)** |

## 2. Client IndexedDB Migration (`DB_VERSION = 2` → `3`)
`js/storage_idb.js` upgrades `Arena2048PlatformDB` non-destructively via `onupgradeneeded`:
- Preserves all 10 v2 object stores (`run_history`, `saves`, `replays`, `ntuple_models`, `ai_experiments`, `workshop_drafts`, `seed_bookmarks`, `offline_queue`, `campaign_progress`, `puzzle_rush_runs`).
- Adds 4 new v3 object stores (`expedition_runs`, `training_history`, `ai_tournaments`, `skill_snapshots`).
- Automatic in-memory fallback preserves full testability in Node.js and restricted private-browsing contexts.

## 3. Zero-Downtime Backup & Rollback Procedure
Because `v7`/`v8` are strictly additive, rolling back application binaries to `v2.0.0` does not corrupt existing tables. For complete point-in-time data restore:
```bash
python3 scripts/backup_data.py --tag pre-v3-deploy
# Dry-run verify archive integrity before deploying:
python3 scripts/backup_data.py --restore backups/2048-backup-<TS>.zip --dry-run
# Full rollback (stop server.py first; creates automatic pre-restore safety snapshot):
pkill -f "2048/server\.py" || true
python3 scripts/backup_data.py --restore backups/2048-backup-<TS>.zip
```
