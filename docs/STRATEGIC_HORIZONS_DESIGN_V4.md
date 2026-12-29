# 2048 Arena v4.0.0 — Strategic Horizons Game Design Specification

> **Version**: `v4.0.0 (Build 400)` · **Engine**: `js/engine_v4.js` (`RuleSchema 4.0`)  
> **Core Principle**: Free · Ad-Free · Guest-First · Zero Pay-to-Win · Full Deterministic Replay (`ReplayV4`)

---

## 1. Engine 4.0 Universal Strategy Architecture (`js/engine_v4.js`)

Engine 4.0 preserves the existing Classic 4×4 fast-path (`js/core.js` + `js/engine.js`) with zero performance regression while introducing composable strategic subsystems:

1. **Scoped RNG Pool (`createScopedRngPool`)**: Seven isolated deterministic streams (`spawn`, `world_event`, `tactics`, `nexus`, `expedition`, `puzzle`, `cosmetic`). Cosmetic or UI draws never mutate competitive spawn or skill RNG state; full snapshot/restore preserves exact stream cursors.
2. **Canonical 10-Phase Turn Scheduler (`createTurnScheduler`)**: Strict ordered pipeline (`TURN_START → TELEGRAPH_RESOLVE → PLAYER_ACTION → BOARD_SLIDE → MERGE_RESOLVE → TERRAIN_EFFECT → RESOURCE_SETTLE → WORLD_EVENT → OUTCOME_CHECK → TURN_END`) with `maxEventsPerTurn = 64` cycle/infinite-loop abort guard.
3. **Resource Conservation Ledger (`verifyResourceConservation`)**: Every gain/spend/transfer of shared Energy, AP, Gold, and Reserve tiles is ledger-tracked (`gained - spent === current`) and asserted in automated tests.
4. **Incremental Delta Replay v4 (`ReplayV4`)**: Stores initial snapshot, ordered player actions, per-step state deltas, and 64-bit Dual-FNV state hashes (`hashStateV4`), supporting deterministic branching (`branchFromReplayTurn`), tamper rejection, and transparent legacy v1/v3 replay upgrading.
5. **IndexedDB v4 (`js/storage_idb.js`)**: Non-destructive schema upgrade (`DB_VERSION = 4`, 24 stores total), adding 10 additive v4 stores (`nexus_runs`, `dynamic_world_runs`, `tactics_matches`, `foundry_puzzles`, `arl_rules`, `ai_models`, `ai_training_jobs`, `ai_evo_experiments`, `tournaments_v4`, `analytics_snapshots`).

---

## 2. Nexus — Multi-Board Linked Strategy (`js/nexus.js`)

Unlike traditional independent dual-board play, Nexus connects 2–3 distinct boards via conserved shared resources and constrained transfer portals:

### 2.1 Multi-Board Presets (4 Configurations)
| Preset ID | Layout | Board Rules | Win Condition |
| :--- | :--- | :--- | :--- |
| `dual_conduit` | 2 × `4×4` (`Forge A` ↔ `Vault B`) | Standard 2048 | Joint 128 on both boards |
| `tri_relay` | 3 × `4×4` (`Alpha → Relay → Crown`) | Standard + Merge-Unlocked Seal | Crown reaches 256 (`target_board_goal`) |
| `core_periphery` | Center `4×4` + 2 × `3×3` Wings | Asymmetric sizes | Cross-board fusion quota + target tile |
| `mixed_alchemy` | `4×4` Standard + `4×4` Fibonacci | Mixed merge rules | Cross-board alchemy synthesis |

### 2.2 Six Constrained Portal Types
1. `one_way` — Directional transfer (`A → B`), 1 AP + Energy cost.
2. `two_way` — Bidirectional transfer with anti-ping-pong cooldown.
3. `value_gated` — Rejects tiles below `minValue` (e.g., `>= 16`).
4. `cooldown` — Enters multi-turn cooldown after each activation.
5. `energy_cost` — Scales transfer cost with tile tier (`cost >= 2 EN`).
6. `merge_unlocked` — Remains sealed until a threshold merge (e.g., `>= 16`) occurs on the source board.

### 2.3 Shared Resources, Conservation & Skills
- **Shared Pool**: Energy (`EN`), Action Points (`AP`), and a bounded 2-slot **Tile Reserve Bank** (`store_reserve` / `deploy_reserve`).
- **Atomic Conservation**: Every portal transfer or reserve operation atomically clears the source cell and writes/fuses the destination cell (`sumGridTiles` conserved; `verifyResourceConservation` = `true`).
- **3 Shared Skills**: `nx_skill_overcharge` (AP recovery), `nx_skill_portal_reset` (cooldown reset), `nx_skill_stabilize` (low-tile cleanup).
- **Support Suite**: 4-step interactive tutorial, 4 Nexus Endgames (`nx_eg_1..4`), Generalized Multi-Board Nexus AI (`generalized_nexus_ai`), ReplayV4 verification, and `/api/v4/nexus/*` leaderboards.

---

## 3. Tactics — Turn-Based Adversarial Duel (`js/tactics.js`)

Two players (Human vs AI, Local Hotseat, or REST Async Online Room with `409 Conflict` turn-sequence concurrency) manage independent 4×4 boards while weaving tactical abilities into an 8-phase deterministic turn FSM.

### 3.1 Fairness & First-Mover Balance
- **Equal Access**: All **24 abilities** across **6 archetypes** (4 per archetype: `offense`, `defense`, `control`, `economy`, `high_tile`, `counter`) are unlocked equally for every player with zero pay-to-win or grind gating. Players draft a 4-skill deck prior to each duel.
- **First-Mover Compensation**: Player 1 starts with `4 EN`, Player 2 starts with `5 EN` (`+1 EN` second-mover buffer).
- **Mandatory Telegraphing**: Every offensive disruption (`off_stone_drop`, `off_ice_lock`, `off_tax_drain`, `off_fog_pressure`) **never resolves instantly** — it enters the opponent's visible telegraph queue for 1 full turn, guaranteeing a deterministic counterplay window (`cnt_reflect` Mirror Reversal, `cnt_absorb`, `cnt_cleanse`, `cnt_rewind`, `def_aegis_zone`, `def_mirror_shield`).

### 3.2 Deterministic 8-Phase Turn Machine
`TURN_START → RESOLVE_TELEGRAPHS → PLAYER_MOVE → MERGE_RESOURCE_GAIN → TACTICAL_CAST → COUNTER_CHECK → TURN_END → OUTCOME_CHECK`

---

## 4. Dynamic Worlds — Terrains, Morphs & Event Scheduler (`js/dynamic_worlds.js`)

Extends the board into an evolving tactical terrain system with explicit non-color-only iconography (`css/app.css` `.h4-ter-*` borders, patterns, and Unicode badges):

- **10 Dynamic Terrain Types**: `normal`, `ice` (❄ frictionless slide/freeze), `locked` (🔒 timed immobilization), `portal` (🌀 intra-board warp), `one_way` (➜ directional valve), `energy` (⚡ +EN conduit), `gravity` (🧲 directional pull), `temporary` (⏳ TTL countdown collapse to `-9` void), `converter` (⚗ charged value transform), `storage` (📦 click-to-swap tile vault).
- **7 Board Morphs**: `expand` (`4×4 → 5×5`), `shrink` (`5×5 → 4×4`), `rotate_subgrid`, `swap_region`, `terrain_cycle`, `gravity_shift`, `multilayer_link`.
- **7 Event Trigger Classes**: `fixed_turn`, `score_threshold`, `tile_tier`, `player_action`, `merge_count`, `board_state`, `controlled_random` — all scheduled with mandatory advance telegraphing (`countdown >= 1`) and captured in `ReplayV4`.
- **4 Playable Presets**: `frost_glacier`, `gravity_foundry`, `shifting_sanctuary`, `dimensional_spire`.

---

## 5. Campaign 4.0 — 6-Region Strategic World (`js/campaign.js`)

Expands the existing 5-chapter campaign cleanly into a **6-Region, 24-Stage Strategic World** while preserving legacy stage IDs (`c1_1..c5_4`) for 100% save compatibility:
1. **Region 1 — Foundations** (`c1_1..c1_4`): Classic corner anchoring & monotonicity.
2. **Region 2 — Frozen Realm** (`c2_1..c2_4`): Ice terrains & frost hazards.
3. **Region 3 — Gravity Lab** (`c3_1..c3_4`): Directional pulls & morphs.
4. **Region 4 — Nexus Network** (`c4_1..c4_4`): Multi-board portals & resource sharing.
5. **Region 5 — Tactical Citadel** (`c5_1..c5_4`): Telegraphs, counters & adversarial pacing.
6. **Region 6 — Singularity** (`c6_1..c6_4`): Hybrid Strategic Horizons mastery trials.
