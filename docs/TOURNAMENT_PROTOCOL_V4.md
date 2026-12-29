# 2048 Arena v4.0.0 — Tournament Protocol, Delayed Spectator & Fairness Research

> **Client Engine**: `js/arena_v4.js`, `js/analytics_v4.js`  
> **Backend APIs**: `/api/v4/tournaments/*`, `/api/v4/spectator/*`, `/api/v4/clubs/*`, `/api/v4/fairness/report`, `/api/v4/tactics/*`

---

## 1. Auditable 8-Format Tournament State Machine (`js/arena_v4.js`)

All 8 formats execute through a single deterministic, JSON-serializable, server-recoverable state machine (`tournaments_v4` SQLite table):

1. `single_elim` — Single-elimination bracket with bye handling.
2. `double_elim` — Upper & lower bracket elimination tracking.
3. `swiss` — Score-group pairing with Buchholz tiebreakers.
4. `round_robin` — Full all-play-all schedule.
5. `multi_stage` — Group qualifier advancing into elimination playoffs.
6. `fixed_seed_points` — Shared deterministic seed multi-round cumulative score race.
7. `multi_rule_decathlon` — Multi-mode aggregate scoring (Classic + Nexus + Dynamic Worlds + Tactics).
8. `team_clash` — Club/Team roster cumulative points battle (`/api/v4/clubs/challenge`).

### Integrity & Recovery Guarantees
- **Duplicate Settlement Protection**: Re-reporting an already settled match ID returns `{ ok: false, duplicate: true }` without mutating standings.
- **Mid-Tournament Recovery**: Full state serializes to JSON (`POST /api/v4/tournaments/save`) and resumes cleanly on reload or server restart.
- **Settlement Audit Digest**: `settleTournament()` computes a deterministic 16-hex SHA/FNV audit digest over final standings, match results, and seed bindings.

---

## 2. Delayed Non-Spoiling Spectator Studio

Designed for competitive integrity during live async/turn-based tournaments:
- Configurable broadcast delay (`delaySec >= 10`, default `15s`).
- `getDelayedSpectatorView(feed, nowMs)` and `GET /api/v4/spectator/view` withhold frames newer than `nowMs - delaySec * 1000`.
- **Mandatory Field Stripping**: Secret RNG state (`rng`, `rngPool`, `seedQueue`) and live AI hints (`liveAiAdvice`, `bestDir`) are stripped server-side and client-side before any spectator payload is returned.

---

## 3. Sample-Gated Competitive Fairness Research

`analyzeCompetitiveFairness(matches, minSample = 30)` and `GET /api/v4/fairness/report`:
- **Minimum Sample Gate (`n >= 30`)**: When `sampleSize < 30`, returns `conclusionStatus: "insufficient_sample"` and explicitly refuses to declare global first-mover or device-fairness conclusions.
- **Statistically Powered Evaluation (`n >= 30`)**: Computes Wilson 95% confidence intervals for P1 vs P2 win rates, mobile vs desktop latency deltas, seed variance, and skill pick-rate distributions.

---

## 4. Analytics 4.0 Personal Strategy Research Workbench (`js/analytics_v4.js`)

- Filters personal run history by `mode`, `ruleVersion`, `category`, `dateRange`, and `excludeAssistAndSandbox: true` (preventing sandbox/AI-assist outliers from polluting human statistics).
- Outputs mean, 95% confidence intervals, median (`P50`), `P90`, early-vs-recent growth deltas, pre-vs-post training comparisons, and explicit `uncertaintyLevel` warnings when `n < 10`.
- One-click **CSV** (`exportAnalyticsCsv`) and **JSON** (`exportAnalyticsJson`) download for external statistical tools.
