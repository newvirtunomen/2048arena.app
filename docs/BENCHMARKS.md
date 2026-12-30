# 2048 Arena v5.0 — Reproducible AI Benchmark Documentation

All metrics published in 2048 Arena are measured from real deterministic runs using fixed disjoint seed sets — never extrapolated or fabricated.

## Official Pretrained Checkpoint (`models/ntuple_pro5_120k.ntbin.gz`)
- **Architecture**: `pro_5tuple` (2-ply Expectimax + N-Tuple LUT, 120,000 TC training episodes)
- **Measured Validation Performance**: Mean `82,915`, `2048` rate `100%`, `4096` rate `87%`, `8192` rate `23%`.

## Reproducing Benchmarks via CLI (`v5.0.0`)
```bash
# List all 11 built-in verified algorithms
node sdk/js/benchmark_cli.mjs --list

# Benchmark Minimax Alpha-Beta (adversarial worst-case spawner)
node sdk/js/benchmark_cli.mjs --algo=minimax_ab --mode=normal --games=10 --depth=2 --seed=BENCH-V5

# Benchmark Expectimax Master on 4x4 Classic
node sdk/js/benchmark_cli.mjs --algo=expectimax_master --mode=normal --games=10 --seed=BENCH-V5 --format=csv

# Run Automated Tactics & Expedition Balance Simulation (Wilson 95% CI)
node scripts/balance_sim_v5.mjs 60
```

## Sample Measured Run (v5.0.0 Build 500, Node v24.17.0, Windows)
- `minimax_ab` (`depth=2`, `maxMoves=80`, `games=4`, seed `TEST-MM`): Mean `781`, Median `776`, Max `908`, Avg Latency `0.10 ms`, Throughput `207,166 nodes/s`.
- Tactics Balance (`scripts/balance_sim_v5.mjs 60`): `60` matches (`52` decisive, `8` draws), First-Player Win Rate `36.54%` (Wilson 95% CI `[24.8%, 50.13%]`), Median `36` turns.
- Cross-Language JS ↔ Python Parity (`tests/test_sdk_parity.py`): `100/100` games (`2,932` moves across 8 rulesets) bit-exact `stateHash` match.
