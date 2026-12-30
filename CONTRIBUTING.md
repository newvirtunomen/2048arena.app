# Contributing to 2048 Arena

Thank you for contributing to 2048 Arena!

## Engineering Principles
1. **Correctness & Determinism First**: All core rules live in UI-free deterministic engines (`js/engine_v5.js`, `js/core.js`, `js/engine.js`, `js/engine_v4.js`) and must maintain bit-exact parity with `sdk/python/arena2048_env`.
2. **Zero Fake Data & Zero Placeholder UI**: Never ship mock leaderboards, fabricated stats, or no-op buttons.
3. **Security by Default**: Static files are served strictly via explicit allowlist; ARL custom rules and AI models are strictly zero-code-execution.
4. **No Heavy Framework Bloat**: Keep frontend vanilla JS/CSS + WASM and backend Python 3 stdlib + SQLite.

## Development Workflow
1. Fork and branch from `main` (e.g. `feat/my-improvement` or `fix/issue-123`).
2. Run all verification suites before opening a PR:
   ```bash
   node scripts/sync_version.mjs --check
   node tests/test_engine.mjs
   node tests/test_v4_phases.mjs
   node tests/test_engine_v5.mjs
   python tests/test_sdk_parity.py
   python tests/test_security_v5.py
   python tests/test_server_api.py
   ```
3. Never commit `.env`, `game2048.db`, `profiles.json`, `*.keystore`, `*.apk`, `*.aab`, or user data.
4. Update `CHANGELOG.md` and `docs/` for user-facing changes.
