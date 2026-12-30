# 2048 Arena v5.0 — HTTP API Reference

Base URL: `https://2048arena.app` (all `/api/v1/*` routes alias `/api/*`).  
Authentication: `HttpOnly; SameSite=Lax` cookie `arena_session` (shared across `*.2048arena.app`) or `X-Session-Token` header. Admin endpoints strictly require `X-Admin-Token` header (query-string `?token=` is forbidden).

## Core & Health
- `GET /api/health` — Server version, build, SQLite status, uptime.
- `GET /api/app/version` — Latest signed Android APK release metadata & SHA-256.
- `GET /api/auth/whoami` — Current authenticated user across subdomains (`{ signedIn, userKey, name, avatarId }`).

## Accounts, Privacy & GDPR
- `POST /api/sync` — Sign in / register / sync profile (`pbkdf2$600000$...`).
- `POST /api/auth/logout` — Revoke active session & expire `arena_session` cookie.
- `POST /api/profile/rename` — Atomic rename across JSON & all SQLite user tables.
- `POST /api/profile/privacy` — Update `profileVisibility`, `showOnline`, `allowChallenges`, `analyticsOptOut`.
- `POST /api/profile/export` — Export complete personal data JSON.
- `POST /api/profile/delete` (`{"confirm":"DELETE"}`) — Permanent cascading GDPR deletion & cookie expiration.

## Competitive Arena, Glicko-2 & Tactics
- `GET /api/leaderboard?board=normal|daily|weekly|blitz` — Verified leaderboards.
- `GET /api/seasons` — Current season standings & real archived seasons (`season_archives`).
- `GET /api/glicko/profile?name=<user>&ruleset=<ruleset>` — Per-ruleset Glicko-2 rating, RD, tier, history.
- `POST /api/replay/verify` — Server-authoritative deterministic replay verification (rejects competitive `customStart`).
- `POST /api/v4/tactics/create|join|move` & `GET /api/v4/tactics/match` — Turn-based Tactics rooms with concurrency `409` & anti-cheat checks.
- `POST /api/v4/tournaments/save` (creator-owned) & `GET /api/v4/tournaments` — 8-format auditable tournaments.
- `POST /api/v4/spectator/push` (owner-authenticated) & `GET /api/v4/spectator/view` — Delayed non-spoiling spectator stream.
- `GET /api/v4/fairness/report?mode=tactics` — Sample-gated Wilson 95% CI competitive fairness report (`n >= 30`).

## Create 5.0 & AI Lab 5.0
- `POST /api/v4/arl/publish` & `GET /api/v4/arl/rules` (`/api/v4/arl/list`) — Zero-eval sandboxed ARL rules.
- `POST /api/v4/foundry/publish` & `GET /api/v4/foundry/puzzles` — D4-deduplicated (`409`) verified puzzles.
- `POST /api/v4/models/register` (owner-enforced, zero-code) & `GET /api/v4/models` — Safe Model Registry.

## Privacy-Respecting Analytics & Ops
- `POST /api/telemetry/event` — Consented telemetry (honors `analyticsOptOut`, `DNT: 1`, `Sec-GPC: 1`; server-derived `env` & bot filtering).
- `GET /api/v5/admin/ops_overview` (`X-Admin-Token`) — Real funnel, completion, error & mode usage metrics with explicit `insufficient_data` gating.
