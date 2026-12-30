# 2048 Arena (`v5.0.0 — Arena Ascension`)

> **Beyond 2048. Play, Compete, Create, Research.**

Free, ad-free, guest-first open strategy game platform, fair competitive arena, visual level & declarative rule creation workshop, and reproducible AI research lab — built with lightweight zero-framework Web + Python stdlib + SQLite + WebAssembly + Capacitor Android + Chrome Extension + JS/Python Gymnasium SDK.

## Live Multi-Domain Platform
- **Home & Classic 2048**: https://2048arena.app/
- **Play** (Classic, Variants, Nexus Multi-Board, Tactics 24-Skill, Dynamic Worlds, Expedition 5.0, Campaign & Puzzle Foundry): https://play.2048arena.app/
- **Arena** (Same-Seed, Async/Live Duel, 8-Format Auditable Tournaments, Consolidated Glicko-2, Fairness Research): https://arena.2048arena.app/
- **Create** (Visual Level Studio, Safe Zero-Eval ARL 5.0 Rule Studio & Step Debugger, Community Workshop): https://workshop.2048arena.app/
- **AI Lab** (11 Real Algorithms incl. Alpha-Beta Minimax, Benchmark Studio, N-Tuple TD/TC Training, Safe Model Registry, Strategy Explorer & SDK): https://lab.2048arena.app/
- **Academy** (Puzzle Foundry, 6-Region Campaign, Interactive Strategy Lessons & Verified Endgames): https://academy.2048arena.app/

## Quick Start (Local Development)
```bash
# 1. Start backend & static server (Python 3.10+, zero external PyPI packages required)
python server.py 8248 127.0.0.1

# 2. Open http://127.0.0.1:8248/ (or /play, /arena, /create, /lab, /academy)
```

## Developer SDK & Reproducible AI Benchmarks
```bash
# Run JS Benchmark CLI across any of the 11 verified algorithms
node sdk/js/benchmark_cli.mjs --algo=minimax_ab --mode=normal --games=6 --seed=BENCH-1

# Run Python Gymnasium-compatible environment (bit-exact parity with JS Engine 5.0)
python sdk/python/examples/custom_agent.py

# Verify 100-game bit-exact JS <-> Python parity
python tests/test_sdk_parity.py
```

## Running the Full Test Suite
```bash
node scripts/sync_version.mjs --check   # Version & manifest consistency across Web/Android/Extension
node tests/test_engine.mjs              # 58 core, AI, i18n, PWA & mastery suites
node tests/test_v4_phases.mjs           # 21 Strategic Horizons suites
node tests/test_engine_v5.mjs           # Unified Engine 5.0 + 500-game fuzz & competitive lock
python tests/test_sdk_parity.py         # 100-game bit-exact JS <-> Python SDK parity
python tests/test_security_v5.py        # Static allowlist, CSRF, IDOR, GDPR, transactional DB migration & rollback
python tests/test_server_api.py         # 76 full-stack backend API & subdomain routing suites
```

## Documentation
- Architecture & Phase Audit: [docs/v5/ARCHITECTURE.md](docs/v5/ARCHITECTURE.md) · [docs/v5/MASTER_PLAN.md](docs/v5/MASTER_PLAN.md)
- API Reference: [docs/API.md](docs/API.md)
- AI Benchmarks & Reproducibility: [docs/BENCHMARKS.md](docs/BENCHMARKS.md)
- Developer SDK & Model Format: [sdk/README.md](sdk/README.md) · [sdk/MODEL_FORMAT.md](sdk/MODEL_FORMAT.md)
- Security Policy & Disclosure: [SECURITY.md](SECURITY.md)
- Contributing & Code of Conduct: [CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)
- License & Third-Party Notices: [LICENSE](LICENSE) · [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)
