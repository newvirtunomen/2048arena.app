# 2048 Arena v2.0.0 — API Reference (`API v1`)

- **Base URL**: `https://2048arena.app` (supports both `/api/*` and versioned `/api/v1/*`, returning header `X-API-Version: 1`)
- **Auth Headers**:
  - Player session: `X-Session-Token: <token>`
  - Admin endpoints: `X-Admin-Token: <token>`
  - Idempotent writes: `Idempotency-Key: <unique-key>` / `X-Idempotency-Key: <unique-key>`
- **Content Security Policy**: Permits `'wasm-unsafe-eval'` for WebAssembly/SIMD compilation while blocking arbitrary JS `eval()`.
- **Static Binary MIME Types**: `.wasm` → `application/wasm`, `.bin` → `application/octet-stream`.

---

## 1. System Health, Version & Feature Flags
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/health` | Public | Live SQLite `SELECT 1` probe, version (`v2.0.0`), codename (`Arena Evolution`), build (`200`), uptime, bot count |
| `GET` | `/api/app/version` | Public | Android APK release metadata & SHA-256 |
| `GET` | `/api/feature-flags` | Public | Current active platform feature flags (`wasmEngine`, `proNTuple120k`, `campaignMode`, `puzzleRush`, `asyncChallenges`, `roguelike2`, `sandboxMode`, `aiCoach`) |
| `POST` | `/api/admin/feature-flags` | Admin | Toggle a feature flag live without server restart (`{ flagKey, enabled, description? }`) |

## 2. Competitive Arena 2.0 (8-Tier Glicko-2, Async Ghost, Cups, Series, Integrity)
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/leaderboard` | Public | Classic/Daily/Weekly/Monthly/Blitz/SpeedDeath leaderboards |
| `POST` | `/api/leaderboard` | Public/Session | Submit manual-only run (strictly rejects `manual !== true` with `403` and `sandbox` category/mode with `400`) |
| `POST` | `/api/replay/verify` | Public/Session | Server-authoritative deterministic replay verification (Mulberry32 parity, supports `Idempotency-Key`) |
| `POST` | `/api/glicko/match` | Session | Record ranked match result (`{ opponent, score: 1.0\|0.5\|0.0 }`), updates Glicko-2 Rating/RD/Volatility, 8-Tier Rank (`Bronze`→`Legend`), and `glicko_history` |
| `GET` | `/api/glicko/leaderboard` | Public | 8-Tier Glicko-2 ranked ladder |
| `GET` | `/api/glicko/history?name=<n>` | Public | Historical rating & RD progression timeline |
| `POST` | `/api/admin/season/soft_reset` | Admin | Apply Glicko-2 seasonal soft reset (25% compression toward 1500 + RD boost) |
| `POST` | `/api/challenges/create` | Optional Session | Create Async Same-Seed Ghost Challenge (`seed`, `modeKey`, `format`, `score`, sanitized non-spoiling `ghostTimeline`, `ttlHours`) |
| `GET` | `/api/challenges?code=<c>\|user=<u>` | Public | Retrieve specific challenge by code or list challenges for a player |
| `POST` | `/api/challenges/complete` | Optional Session | Complete opponent leg, auto-settle winner, update Glicko-2, emit challenger notification |
| `POST` | `/api/challenges/rematch` | Optional Session | Create linked rematch challenge with fresh seed |
| `GET` | `/api/cups?status=active\|all` | Public | List configurable Daily/Weekly/Monthly/Community Cups |
| `POST` | `/api/cups/create` | Session/Admin | Create data-driven cup configuration |
| `POST` | `/api/cups/settle` | Admin | Settle cup & archive champion |
| `POST` | `/api/series/create` & `/api/series/record` | Session | BO3 / BO5 fixed-seed series matches |
| `POST` | `/api/match/token` | Optional Session | Issue short-lived TTL match token bound to `user_key`, `ruleVersion`, and `seed` |
| `POST` | `/api/appeals/submit` | Session | Submit player appeal for flagged anomaly/replay |
| `GET` / `POST` | `/api/admin/appeals`, `/api/admin/appeals/resolve` | Admin | Review & approve/reject player appeals (auto-notifies player & clears anomaly on approval) |
| `POST` / `GET` | `/api/puzzlerush/submit`, `/api/puzzlerush/leaderboard` | Optional Session / Public | Dedicated Puzzle Rush (`timed_3m` / `survival_3lives`) leaderboard |
| `POST` / `GET` | `/api/seed/submit`, `/api/seed/leaderboard` | Optional Session / Public | Per-seed verified challenge leaderboard |

## 3. Account, Notifications, Privacy, Sessions & Offline Sync
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` / `POST` | `/api/notifications`, `/api/notifications/read` | Session | Cross-device notification inbox & mark-read |
| `GET` / `POST` | `/api/profile/privacy` | Session | Manage `profileVisibility` (`public`/`friends`/`private`), `showOnline`, `allowChallenges` |
| `GET` / `POST` | `/api/auth/sessions`, `/api/auth/sessions/revoke` | Session | Inspect active devices/sessions & revoke specific session |
| `POST` | `/api/profile/migrate_guest` | Session | Merge local guest high scores/stats safely into signed-in account (max-merge, zero loss) |
| `GET` / `POST` | `/api/cloud_saves` | Session | 6-slot cloud saves with optimistic locking (`expectedUpdatedAt` → HTTP `409 Conflict` + `force`) |
| `POST` | `/api/profile/export`, `/api/profile/delete` | Session | GDPR/Play Store data export & permanent immediate account deletion |

## 4. Workshop, Unified Community Hub & Club Governance RBAC
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` / `POST` | `/api/community/items`, `/api/community/item`, `/api/community/like` | Public / Session | Unified 10-kind content hub (`ruleset`, `endgame`, `seed`, `replay`, `ai_dna`, `ai_model`, `experiment`, `challenge`, `tournament`, `theme`) with pagination, search, tags & 128KB payload cap |
| `POST` / `GET` | `/api/clubs/apply`, `/api/clubs/applications`, `/api/clubs/review`, `/api/clubs/role`, `/api/clubs/announcements` | Session (RBAC) | Club governance with strict `owner` / `officer` / `member` 403 enforcement |

## 5. Admin Analytics, Migrations & Backup Integrity
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api/admin/analytics?days=30&env=prod` | Admin | Real SQLite telemetry aggregation (environment-isolated) |
| `GET` | `/api/admin/retention?days=30&env=prod` | Admin | D1/D7/D30 retention cohorts, first-game completion %, second-game start %, DB size & queue counts (strictly excludes `is_bot=1`) |
| `GET` / `POST` | `/api/admin/migrations`, `/api/admin/migrate_json`, `/api/admin/backup_verify` | Admin | Inspect `schema_migrations` (`v1–v6`), idempotently mirror legacy JSON into SQLite, and run live SQLite backup + `PRAGMA integrity_check` |
