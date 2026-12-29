# 2048 Arena `v3.0.0 — Mastery & Competition` · Competitive Rules Specification

## 1. Standardized Competitive RuleSet Descriptor
Every ranked game, async duel, cup, and verified replay carries a versioned deterministic descriptor (`js/engine.js` `RULES_VERSION = "3.0"`):
- `rulesVersion` (`"3.0"`), `engineVersion` (`"3.0.0"`), `mode`, `boardSize`, `topology`, `mergeRule`, `moveRule`
- `seed` (Mulberry32 32-bit PRNG seed or `SEQ-` value sequence) + `rngCalls` cursor snapshot
- `initialGrid`, `timeLimitSec`, `maxMoves`, `scoringRule`, `winCondition`, `loseCondition`
- `assistAllowed: false` (strictly enforced in Ranked / PvP / Cups / Async Ranked)

## 2. Multi-Ruleset Glicko-2 Rating System
- **Independent Ratings by Ruleset** (`glicko_ruleset_ratings`): `classic_4x4`, `daily_seed`, `timed_60s`, `fixed_moves`, `puzzle_rush`, `expedition_daily`.
- **8 Skill-Gated Tiers**: `Bronze` (<1350) → `Silver` (1350) → `Gold` (1500) → `Platinum` (1650) → `Diamond` (1800) → `Master` (1950) → `Grandmaster` (2100) → `Legend` (2250+, requires 5 completed placements).
- **Parameters & Safeguards**:
  - Initial: `rating = 1500.0`, `RD = 350.0`, `volatility = 0.06`, `tau = 0.5`.
  - **Inactivity RD Decay**: Inactive players accumulate rating uncertainty across 7-day rating periods via `phi_new = sqrt(phi^2 + periods * vol^2)`, capped at `RD <= 350.0`.
  - **Extreme-Value Clamping**: Ratings strictly bounded within `[100.0, 3500.0]`.
  - **Idempotent Settlement (`settled_matches`)**: Every ranked settlement requires a unique `matchId`; replayed/duplicate requests return **HTTP `409 Conflict`** — zero double scoring.
  - **Seasonal Soft Reset**: Compresses extreme ratings 25% toward 1500 and raises RD (`+60`, max `260`) while preserving rating history archive.

## 3. Asynchronous Same-Seed Arena (Zero-Online-Player Availability)
- Supports Random Opponent (`POST /api/challenges/match_random`), Friend Challenge, Custom Seed, Historical Ghost, Timed, Fixed-Moves, Multi-Game Series, Daily Global Cup, and Weekly Theme Cup.
- **Non-Spoiling Ghost Policy**: Opponent ghost timelines expose only aggregate milestones (`move`, `score`, `maxTile`, `elapsedSec`) and NEVER leak future spawn cells or spawn values.
- **Transparent Fallback**: When zero open human pool challenges exist, `match_random` issues an explicitly labeled `Seed Benchmark Ghost (AI)` — never disguised as a live human player.

## 4. Competitive Integrity, Verification & Honest Anti-Cheat Disclosure
- **Server-Authoritative Checks**:
  1. Single-use TTL Match Tokens (`POST /api/match/token`).
  2. Deterministic Replay Re-Simulation (`POST /api/replay/verify`).
  3. Mathematical Impossible-State Validator (`POST /api/verify/board_state`): rejects non-power-of-2 classic tiles, board tile sums exceeding `(2 + moves) * 4`, and scores exceeding theoretical merge bounds.
  4. Sandbox Isolation: Sandbox / AI-assisted runs are rejected from competitive leaderboards with **HTTP `400`/`403`**.
  5. AI Tournament Isolation: AI-vs-AI league results reside solely in `ai_tournament_records` and never enter human leaderboards.
- **Honest Boundary**: Deterministic replay and mathematical bounds prove move and score legality, **NOT** the absence of external AI assistance. Statistical anomalies create reviewable flags in `anomaly_audits` — **zero automatic bans**, with a built-in Appeals workflow (`POST /api/appeals/submit`).
