# 2048 Arena v4.0.0 — AI Lab 4.0, Training Studio & Model Registry Report

> **Modules**: `js/ai_lab_v4.js`, `js/ai_lab_v3.js`, `js/ntuple.js`, `js/wasm_ai.js`, `js/ai.js`  
> **Epistemic Policy**: No fabricated benchmarks, no training-set champion selection, no silent random fallback on incompatible rules.

---

## 1. Training Studio (`js/ai_lab_v4.js`)

Browser-safe N-Tuple reinforcement learning session manager supporting:
- **Architectures**: `light_4x4` (fast browser training) and `standard_6x4` (6-tuple symmetric feature network).
- **Learning Algorithms**: `TD(0)`, `TD(λ)` with eligibility traces, and `TC` (Temporal Coherence adaptive per-weight learning rate).
- **LR Schedules & Exploration**: `constant`, `linear_decay`, `cosine_anneal`; experience replay buffer; adaptive ε-greedy schedule.
- **Strict Lifecycle Control**:
  - Zero background training ever starts without explicit user invocation.
  - Full `pauseTrainingSession`, `resumeTrainingSession`, and `cancelTrainingSession` — cancellation immediately dereferences `Float32Array` weight tables (`session.net = null`, `releasedResources = true`) so browser RAM is reclaimed instantly.
  - Disjoint training (`TRAIN-...`) vs validation (`VAL-...`) seed pools on every evaluation checkpoint.

---

## 2. Safe Model Registry & Official Pretrained Checkpoints

- **Safe Serialization (`createModelRegistry`)**: Every registered model records `id`, `name`, `version`, `arch`, `algorithm`, `episodes`, `trainSeeds`, `valSeeds`, `paramCount`, `sizeBytes`, `modelHash` (integrity digest), and `rulesCompatibility`.
- **Zero-Code Import Guard**: `importModelSafeJson()` rejects executable tokens (`eval(`, `Function(`, `__proto__`, etc.) and fails immediately on tampered metadata or weight hashes; supports clone, compare, and rollback (`rollbackModel`).
- **Official Verified Pretrained Checkpoints** (carried forward intact from v2.0/v3.0, trained offline on 12-core `SharedArrayBuffer` TC):
  - `Standard-6x4-TC-120k` (`js/ntuple_pretrained.js`, `359.8 KB`): 30-seed held-out 2-ply avg **57,332** (**100% 2048 / 70% 4096**).
  - `Pro-5tuple-TC-120k` (`models/ntuple_pro5_120k.ntbin.gz`, `3.32 MB` gzip, checksum `#74c376e2`): 30-seed held-out 2-ply avg **82,915** (max **147,420**, **100% 2048 / 87% 4096 / 23% 8192**).
  - **WebAssembly + SIMD `v128` (`wasm/arena_engine.wasm`)**: Verified init `4.58–5.46 ms`, `32.63M` nodes/sec Expectimax with 1 MB Transposition Table (and JS fallback for `>= 32768` tiles fixed in Phase 0).

---

## 3. Evolution Lab (`runEvolutionExperiment`)

Supports 4 optimization strategies over multi-objective heuristic DNA weights:
1. `genetic` (tournament selection, crossover, Gaussian mutation)
2. `random_search` (baseline uniform exploration)
3. `grid_search` (deterministic lattice sweep)
4. `bayesian_surrogate` (Upper Confidence Bound surrogate acquisition)

**Strict Train/Validation Isolation (`trainTestIsolated: true`)**: Candidate ranking is performed on training seeds, while the final **Champion** is selected and scored strictly on a disjoint held-out validation seed set. Verified in `tests/test_v4_phases.mjs` (`V4-18`) and live Chrome E2E.

---

## 4. Strategy Discovery & Generalized Multi-Mode AI Capability Matrix

- **Strategy Discovery (`discoverStrategicPatterns` & `compareHumanVsAiDecisions`)**: Measures corner anchoring, monotonicity, smoothness, empty-cell preservation, and human-vs-AI move agreement while appending an explicit epistemic disclaimer (`"Statistical correlations are descriptive patterns, NOT claimed to be mathematically proven optimal strategy."`).
- **Generalized AI Router (`chooseGeneralizedMove`)**: Enforces declared mode/terrain/multi-board/adversarial capabilities:
  - Explicitly refuses applying Classic 4×4 bitboard Expectimax (`expectimax_master`) onto Nexus or Tactics states (`unsupported: true`), preventing invalid heuristics or silent random moves.
  - Routes Nexus → `generalized_nexus_ai`, Dynamic Worlds → `generalized_dynamic_world_ai`, Tactics → `generalized_tactics_ai`, and Classic/Multi-Topology → verified v3 agents.
- **Reproducible Research Reports (`generateResearchReport`)**: Exports structured Markdown + JSON containing hypothesis, seed ranges, sample size, train/test isolation status, and measured metrics.
