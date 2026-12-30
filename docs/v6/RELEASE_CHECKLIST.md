# 2048 Arena v6.0.0 — Performance, Migration & Release Checklist

## Measured Performance Baseline (Headless Chrome Windows Loopback)
- **Home Load**: `DCL = 1078 ms`, `Load = 1088 ms`, `FCP = 852 ms`
- **200 Consecutive Classic Moves**: `7.8 ms` (`0.039 ms/move`), `heapDelta = 0 KB`
- **WASM Bitboard Engine Init**: `5.03 ms` (`3,361` nodes benchmarked)
- **Scroll Overflow (`scrollY`, `scrollX`)**: `0 px` across Desktop (1280×720) & Mobile (390×844) on Home, Play, Expedition, Puzzles, Arena, Lab, Workshop, Profile, Developer.

## Database Migration & Rollback Guide (v5.0.0 -> v6.0.0)
- **Additive, Zero-Downtime SQLite Tables** (created automatically via `CREATE TABLE IF NOT EXISTS` in `backend/security.py`):
  - `auth_lockouts_v6` (persisted brute-force lockouts)
  - `consumed_replays_v6` (single-use verified replay consumption guard)
- **Compatibility**: 100% backward compatible with all v5.0.0 SQLite tables, JSON files, `localStorage` saves, and replays.
- **Pre-Deploy Backup & Rollback**:
  1. Run `python3 scripts/backup_data.py backup --tag pre-v6` on production before deploying.
  2. Rollback by checking out `v5.0.0` (`main @ 581fe08`) and restoring via `python3 scripts/backup_data.py restore <archive>` if needed (additive tables are harmlessly ignored by v5.0.0).

## Release Checklist
- [x] Phase 0–6 implementation completed on `feat/v6.0.0-beyond-the-grid`
- [x] All 10 automated test & Playwright E2E suites green (0 JS/net errors)
- [x] Three independent review passes completed (Logic/Security, Visual/UX/CSS Cascade, Architecture/Docs)
- [ ] **Pending User Confirmation**: Merge `feat/v6.0.0-beyond-the-grid` → `main`, add `developer.2048arena.app` Cloudflare DNS/Tunnel ingress, deploy to production VPS, and build signed `v6.0.0` (Build 600) Android APK/AAB & GitHub Release.
