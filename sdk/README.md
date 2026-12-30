# 2048 Arena v5.0 Developer SDK (JavaScript / TypeScript & Python Gymnasium)

Build, benchmark, and evaluate custom 2048 AI agents with **bit-exact cross-language parity** against the production 2048 Arena Engine 5.0 (`js/engine_v5.js`).

## Quick Start — JavaScript / TypeScript (`sdk/js`)
```bash
# List all 11 built-in verified algorithms
node sdk/js/benchmark_cli.mjs --list

# Run reproducible seeded benchmark (JSON or CSV)
node sdk/js/benchmark_cli.mjs --algo=minimax_ab --mode=normal --games=6 --seed=BENCH-1 --depth=2

# Run custom agent example
node sdk/js/examples/custom_agent.mjs
```

## Quick Start — Python & Gymnasium (`sdk/python`)
```bash
# Zero-dependency standalone or full gymnasium.Env compatibility
python sdk/python/examples/custom_agent.py

# Verify 100-game bit-exact parity against JS Engine 5.0
python tests/test_sdk_parity.py
```

## Supported Environments & Parity Guarantee
- Modes: `normal` (4×4), `3x3`, `5x5`, `6x6`, `fibonacci`, `threes`, `toroidal`, `portal`, `obstacle`, `blackhole`, `move_limit`, `finite_deck`.
- Actions: `0 = Up`, `1 = Down`, `2 = Left`, `3 = Right`.
- Every step emits identical `grid`, `score`, `maxTile`, `moves`, `status`, and 64-bit Dual-FNV1a `stateHash` across JS and Python.
