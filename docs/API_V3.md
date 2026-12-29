# 2048 Arena `v3.0.0 — Mastery & Competition` · REST API Specification

All endpoints support `/api/*` and `/api/v1/*`, JSON bodies, `X-Session-Token` (player auth), `X-Admin-Token` (admin auth via `hmac.compare_digest`), and `Idempotency-Key` CORS header.

## 1. Arena 3.0 — Multi-Ruleset Glicko-2 & Async Matchmaking
| Method & Endpoint | Auth | Description |
|---|---|---|
| `GET /api/glicko/profile?name=<n>&ruleset=<rs>` | Public | Returns full per-ruleset Glicko-2 profile: `rating`, `rd`, inactivity-decayed `effectiveRd`, `volatility`, `peakRating`, `opponentAvgRating`, `placementRemaining`, `seasonPercentile`, 8-tier badge & history curve. Valid rulesets: `classic_4x4`, `daily_seed`, `timed_60s`, `fixed_moves`, `puzzle_rush`, `expedition_daily`. |
| `POST /api/glicko/ruleset_match` | Session | Settles a ranked match for a specific ruleset. Body: `{ matchId, ruleset, opponent, score }`. Returns **HTTP `409`** on duplicate `matchId` (strict idempotency). |
| `POST /api/challenges/match_random` | Optional | Zero-online-player async matchmaking: pairs player with an open human challenge on the requested mode, or generates a clearly labeled `Seed Benchmark Ghost (AI)` challenge (never disguised as a human). |
| `POST /api/verify/board_state` | Public | Server-authoritative mathematical impossible-state check (`{ grid, score, moves, modeKey }`). Returns `{ valid, reasons, tileSum, maxTile, disclosure }`. |

## 2. Expedition 3.0 Leaderboards
| Method & Endpoint | Auth | Description |
|---|---|---|
| `GET /api/expedition/leaderboard?mode=<standard\|daily\|weekly>&ascension=<-1..5>` | Public | Lists verified Expedition runs sorted by victory, ascension, and score, including build archetype, bosses defeated, and relic loadout. |
| `POST /api/expedition/submit` | Optional | Submits a completed Expedition run (`{ mode, ascension, seed, score, victory, archetype, bossesDefeated, relics, failureCause }`). |

## 3. Workshop 3.0 — Declarative Rule Platform
| Method & Endpoint | Auth | Description |
|---|---|---|
| `GET /api/workshop/v3/rules?q=<search>` | Public | Searches published declarative rules sorted by subscribers and update time. |
| `POST /api/workshop/v3/publish` | Session | Publishes a new rule or increments version for an existing author-owned rule (`{ id?, title, summary, ruleSpec, aiPlaytest, tags, parentId? }`). Rejects payloads >16 KB or containing executable patterns (`<script`, `eval(`, `new Function`, `__proto__`) with **HTTP `400`**. |
| `POST /api/workshop/v3/rate` | Session | Submits a 1–5 star community rating (`{ ruleId, stars }`). |
| `POST /api/workshop/v3/subscribe` | Session | Subscribes/unsubscribes (`{ ruleId, subscribe }`) and updates subscriber counter. |

## 4. AI Tournament 3.0 (Isolated League)
| Method & Endpoint | Auth | Description |
|---|---|---|
| `GET /api/ai/tournaments` | Public | Lists AI-vs-AI league archives (`humanLeaderboardIsolated: true`). |
| `POST /api/ai/tournaments` | Public | Persists an AI Round-Robin / Knockout tournament report (`{ title, format, budgetGroup, ruleset, seeds, standings, report }`). Never writes to human leaderboards. |

## 5. Player Growth & Public Profile 3.0
| Method & Endpoint | Auth | Description |
|---|---|---|
| `POST /api/profile/growth_sync` | Session | Syncs strictly separated participation XP/level, bio, showcase, mode mastery & 8-dim skill snapshot. |
| `GET /api/profile/public_v3?name=<n>` | Optional | Returns public player profile separating `participation` (XP/level) from `competitive` (Glicko-2) and `expeditionSummary`. Enforces `user_privacy.profile_visibility` (**HTTP `403`** when private to non-owner viewers). |

*(All v1.x and v2.0.0 endpoints documented in [API_V2.md](file:///C:/Users/sheny/.gemini/antigravity/scratch/2048-ai-spectator/docs/API_V2.md) remain 100% preserved and backward-compatible.)*
