# 2048 Arena v4.0.0 — Database Migrations (v9–v11) & Rollback Guide

> **Database**: SQLite WAL (`db.py`) · **Current Schema Version**: `v11`  
> **Migration Policy**: Strictly additive (`CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`). Zero destructive column drops; 100% backward compatible with `v1–v8` user accounts, leaderboards, saves, Glicko-2 ratings, and replays.

---

## 1. New Tables Added in `v9–v11`

### Migration `v9` — Multi-Board & Adversarial Strategy
- **`nexus_runs_v4`**: Stores verified Nexus runs (`id`, `user_key`, `player_name`, `preset_id`, `seed`, `score`, `cross_merges`, `actions_count`, `status`, `replay_hash`, `created_at`). Indexed on `(preset_id, score DESC)`.
- **`tactics_matches_v4`**: Server-authoritative REST turn-based Tactics rooms (`match_id`, `seed`, `match_type`, `p1_key`, `p1_name`, `p2_key`, `p2_name`, `turn_seq`, `active_player`, `status`, `winner`, `timeout_sec`, `state_json`, `updated_at`, `created_at`). Enforces optimistic concurrency on `expectedTurnSeq` (`HTTP 409 Conflict` on stale/duplicate turn submission).

### Migration `v10` — Tournaments, Delayed Spectator & Club Clashes
- **`tournaments_v4`**: Recoverable JSON state snapshots for all 8 tournament formats (`tournament_id`, `title`, `format`, `status`, `current_round`, `audit_digest`, `state_json`, `creator_key`, `updated_at`, `created_at`).
- **`spectator_feeds_v4`**: Delayed non-spoiling broadcast frames (`id`, `match_id`, `turn_num`, `ts_ms`, `delay_sec`, `sanitized_json`, `created_at`). Secret RNG and live AI hints are stripped before persistence and before serving.
- **`club_challenges_v4`**: Team/Club Clash challenges (`id`, `club_id`, `opponent_club_id`, `title`, `ruleset`, `seed`, `status`, `score_a`, `score_b`, `created_at`).

### Migration `v11` — Foundry, ARL Sandbox, Safe Model Registry & Fairness Telemetry
- **`puzzle_foundry_v4`**: Procedurally generated & verified puzzles (`id`, `creator_key`, `archetype`, `canonical_hash_d4 UNIQUE`, `verification_status`, `difficulty_tier`, `puzzle_json`, `created_at`). `UNIQUE(canonical_hash_d4)` enforces D4 symmetry deduplication (`HTTP 409` on rotated/mirrored duplicates).
- **`arl_rules_v4`**: Sandboxed Arena Rule Language definitions (`id`, `creator_key`, `title`, `version`, `arl_json`, `created_at`).
- **`ai_models_v4`**: Integrity-hashed, zero-code AI model registry records (`model_id`, `owner_key`, `name`, `arch`, `algorithm`, `episodes`, `model_hash`, `metadata_json`, `created_at`).
- **`fairness_telemetry_v4`**: Anonymized match outcomes (`mode`, `winner`, `device_type`, `latency_ms`, `seed`, `created_at`) backing sample-gated (`minSample = 30`) fairness reports.

### Glicko-2 Rulesets Expansion (`db.py`)
`VALID_GLICKO_RULESETS` expanded additively with:
- `tactics_duel`
- `nexus_ranked`
- `dynamic_worlds`

---

## 2. Backup & Rollback Procedure

### Mandatory Pre-Upgrade Backup (Production)
```bash
# Always create a consistent online SQLite backup BEFORE applying v4.0.0 in production
python -c "import sqlite3; src=sqlite3.connect('game2048.db'); dst=sqlite3.connect('backups/game2048_pre_v400.db'); src.backup(dst); dst.close(); src.close()"
```

### Safe Non-Destructive Rollback to `v3.0.0`
Because migrations `v9–v11` are strictly additive and never modify `v1–v8` tables, rolling back code to `v3.0.0` works immediately against the existing DB without data loss. To also drop unused `v4` tables if performing a full schema revert:
```sql
BEGIN TRANSACTION;
DROP TABLE IF EXISTS nexus_runs_v4;
DROP TABLE IF EXISTS tactics_matches_v4;
DROP TABLE IF EXISTS tournaments_v4;
DROP TABLE IF EXISTS spectator_feeds_v4;
DROP TABLE IF EXISTS club_challenges_v4;
DROP TABLE IF EXISTS puzzle_foundry_v4;
DROP TABLE IF EXISTS arl_rules_v4;
DROP TABLE IF EXISTS ai_models_v4;
DROP TABLE IF EXISTS fairness_telemetry_v4;
DELETE FROM schema_migrations WHERE version IN (9, 10, 11);
COMMIT;
```
Or restore `backups/game2048_pre_v400.db` cleanly while the service is stopped.
