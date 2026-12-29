# 2048 Arena `v3.0.0 — Mastery & Competition` · Expedition Relic & Boss Balance Report

> Generated from real paired-seed Expectimax AI simulations (`js/expedition.js` → `runExpeditionBalanceSuite`) covering **270 simulated encounters** across **Ascension 0** and **Ascension 3**.

## 1. Structural & Anti-Degeneracy Guarantees
- **Total Catalog**: **44 Relics** (`14 common`, `12 rare`, `9 epic`, `5 legendary`, `4 curse`), **6 Archetypes**, **8 Node Types**, **6 Telegraphed Bosses**, **6 Ascension Tiers (0–5)**.
- **Zero Infinite Loops**: Enforced via per-encounter gold/trigger caps, 5-move cooldown on `Cascade Engine`, hard `2.6×` step score multiplier ceiling, shield cap (`<= 3`, `1` under Glass Cannon), and explicit mutual-exclusion conflict rules (`rel_risk_glass_cannon` vs `rel_chain_supernova` & `rel_space_citadel`; `rel_risk_no_up_vow` vs `rel_rule_mirror_tax`; `rel_high_catalyst` vs `rel_risk_pure2`).
- **Observed Infinite Loops Across 270 Encounters**: **`0`**.

## 2. Ascension 0 Paired-Seed Simulation (4 Paired Seeds × 6 Archetypes = 176 Encounters)
- **Dominance Ratio (`maxAvgScore / minAvgScore`)**: **`1.71`** (Target `<= 3.0` → **PASS**)

| Archetype | Starter Kit | Trials | Full Victory % | Avg Score | Avg Bosses Defeated | Avg Nodes Cleared |
|---|---|---:|---:|---:|---:|---:|
| `resource` | Caravan Pass + Gold Standard | 4 | 50% | 13,673 | 1.75 | 9.5 |
| `chain` | Chain Spark + Domino Prism | 4 | 25% | 12,986 | 1.50 | 9.3 |
| `space` | Open-Space Dividend + Expansion Buffer | 4 | 25% | 11,073 | 1.50 | 8.5 |
| `rule_bend` | Westward Gale + Time Dilation | 4 | 25% | 10,856 | 1.50 | 8.3 |
| `high_tile` | Forge Seal + Royal Decree | 4 | 0% | 9,227 | 1.00 | 7.5 |
| `risk_reward` | Adrenaline Pact + Tightrope Walker | 4 | 25% | 7,985 | 1.25 | 8.0 |

## 3. Ascension 3 Paired-Seed Simulation (3 Paired Seeds × 6 Archetypes = 94 Encounters)
- **Dominance Ratio**: **`2.64`** (Target `<= 3.0` → **PASS**)

| Archetype | Trials | Avg Score | Avg Bosses Defeated | Avg Nodes Cleared |
|---|---:|---:|---:|---:|
| `high_tile` | 3 | **8,829** | 1.00 | 7.0 |
| `rule_bend` | 3 | 5,988 | 0.67 | 6.3 |
| `chain` | 3 | 5,863 | 1.00 | 6.3 |
| `space` | 3 | 5,095 | 0.67 | 5.3 |
| `risk_reward` | 3 | 3,482 | 0.67 | 4.3 |
| `resource` | 3 | 3,338 | 0.67 | 4.3 |

### Key Balance Insight (Why Multi-Tier Simulation Matters)
Notice the genuine strategic meta shift across Ascensions: **Resource Economy** excels at Ascension 0 (where generous shop pricing allows compounding), while **High-Tile Forge** climbs to **#1 at Ascension 3** (where harsher shop markups and tight move budgets reward raw tile-forging efficiency). No single archetype dominates every difficulty tier!

## 4. Boss Fairness & Predictability Audit
Every Boss displays an explicit live `BOSS TELEGRAPH` banner before mechanics trigger:
- `Frost Sentinel` & `Shatter Architect` target only empty cells announced turns ahead (zero unfair tile destruction).
- `Metronome Tyrant` disables the repeated direction button visually in UI & engine.
- `Fourfold Forge` broadcasts exact turn countdown to each 4-turn spawn wave.
- `Gilded Taxman` penalizes missed merge quotas by 10% score rather than arbitrary instant-defeat.
- `Singularity Monarch` transitions cleanly from Phase I (256) to Phase II (512) with clear telegraphing.
