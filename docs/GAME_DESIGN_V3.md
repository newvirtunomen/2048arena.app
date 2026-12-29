# 2048 Arena `v3.0.0 — Mastery & Competition` · Game Design Document

## 1. Core Design Philosophy
Inspired by the competitive rigor of Lichess/Chess.com, the buildcraft depth of Balatro/Slay the Spire, and the instant clarity of original 2048 — **zero copied UI, assets, or code**:
- **Low Barrier to Entry**: Instant Guest-First Classic 2048 in 1 click, zero mandatory registration, zero ads, zero pay-to-win.
- **High Strategic Ceiling**: Deterministic replay analysis, 8-dimension explainable skill diagnostics, multi-ruleset Glicko-2 competition, and 3-Act Roguelike Expedition buildcraft.
- **Respectful Long-Term Retention**: Zero mandatory daily check-ins, zero streak punishments, zero resource anxiety.

## 2. Classic 3.0 & In-Game Information Density
- **Decoupled Core (`js/engine.js`)**: `createEventBus()` and `createInputBuffer()` separate rapid keyboard/touch/gamepad inputs from animation transitions so consecutive swipes never duplicate merges or corrupt PRNG cursors.
- **Three Information Densities**:
  - **Minimal**: Score & max tile only (distraction-free pure focus).
  - **Standard**: Adds empty count, PB delta/breakthrough %, single-move merge gain, and no-merge streak.
  - **Advanced**: Adds legal move arrows, board danger score (0–100), structural stability (monotonicity + smoothness), corner anchor status, and rolling score curve.
- **Competitive Fairness Lock (`filterHudTelemetryForCompetitive`)**: In Pure Ranked / PvP / Ranked Daily runs, strategic hints (`legalDirs`, `dangerLevel`, `structuralStability`, `cornerState`) are **strictly stripped** and replaced with an explicit `Ranked: Tactical Hints Locked` badge.

## 3. Expedition 3.0 — Flagship Roguelike System (`js/expedition.js`)
### 3.1 Procedural 3-Act Branching DAG Map (8 Node Types)
Each Expedition generates a deterministic seeded 3-Act branching graph (5 rows per Act, 2–3 choices per row converging on the Act Boss):
1. `standard` — Standard tactical board encounter.
2. `elite` — Elevated target & move pressure with bonus gold + guaranteed relic draft.
3. `boss` — Act finale featuring 1 of 6 unique telegraphed Bosses.
4. `shop` — Spend earned gold on relics, shields, or curse removal (with discount relics).
5. `event` — Narrative tactical decisions (e.g., Alchemist's Stall, Mirror Shrine).
6. `rest` — Restore Shield (+1), purge 1 Curse, or scavenge +30 Gold.
7. `treasure` — Guaranteed relic draft + coin cache.
8. `risk_trade` — High-stakes pact (e.g., accept a purgeable Curse for a Legendary Relic or +90 Gold).

### 3.2 44 Balanced Relics × 5 Rarities × 6 Build Archetypes
- **Rarities**: `common` (14), `rare` (12), `epic` (9), `legendary` (5), `curse` (4) = **44 Relics**.
- **6 Non-Dominant Archetypes**: `chain` (Chain Cascade), `space` (Space Control), `high_tile` (High-Tile Forge), `resource` (Resource Economy), `risk_reward` (Risk & Reward), `rule_bend` (Rule Bending). Hybrid builds are freely supported.
- **Anti-Degeneracy Safeguards**: Every relic declares explicit `maxStacks`, `conflictsWith` pairs (e.g., `rel_risk_glass_cannon` conflicts with `rel_chain_supernova` & `rel_space_citadel`), per-encounter gold/trigger caps, and a hard step multiplier cap (`2.6×`).

### 3.3 6 Telegraphed Bosses (Zero Unavoidable RNG Instant-Death)
| Act | Boss | Predictable Telegraphed Mechanic & Counterplay |
|---|---|---|
| 1 | **Frost Sentinel** | Announces target empty cell 1+ turns ahead before freezing for 2 turns; slide around or clear space proactively. |
| 1 | **Metronome Tyrant** | Locks the exact direction used on the prior move (HUD disables locked arrow); alternate orthogonal axes. |
| 2 | **Fourfold Forge** | Alternates announced 4-turn waves of Pure-2 Tide (0% 4s) and High-4 Tide (55% 4s) for parity planning. |
| 2 | **Shatter Architect** | Maintains 1 stone pillar relocating every 6 turns to an announced empty cell (never overwrites player tiles). |
| 3 | **Gilded Taxman** | Sets a visible 10-turn countdown quota (`merge >= 32`); failing trims 10% score rather than unfair instant-kill. |
| 3 | **Singularity Monarch** | 2-Phase Final Boss: Phase I reaches 256 with announced 6-turn gravity cadence; Phase II reaches 512 with alternating axis lock. |

### 3.4 Multi-Tier Progression
- **Ascension 0–5**: Tightens move tempo, target scale, shop markup, and starting shield without inflating permanent player stats.
- **Daily Seeded Expedition** (`EXP-DAILY-YYYY-MM-DD`) & **Weekly Special-Rule Expedition** (`EXP-WEEKLY-YYYY-Www`).

## 4. Academy 3.0 & Player Growth 3.0
- **8-Dimension Explainable Skill Model (`js/academy_v3.js`)**: Space Management, Merge Efficiency, Long-Term Planning, Corner Control, Board Stability, Risk Management, Endgame Handling, and RNG Adaptation. Every metric publishes its exact formula & sample size, displaying `insufficient_data` when `< 3` real games exist.
- **Strict 4-Way Metric Separation (`js/growth_v3.js`)**: Participation XP/Level ≠ Competitive Glicko-2 Rating ≠ 8-Dim Skill Metrics ≠ Achievements/Mode Mastery. They are never blended into a meaningless composite power score.
