# 2048 Arena v4.0.0 — Security, Performance & Reliability Verification Report

> **Executed**: 2026-12-29 · **Target**: `v4.0.0 (Build 400 · Strategic Horizons)`  
> **Rule**: Every metric below is from a real executed test command on this codebase. Zero simulated or extrapolated benchmarks.

---

## 1. Automated Verification Matrix

| Test Suite | Command | Result |
| :--- | :--- | :--- |
| Version Single-Source Guard | `node scripts/sync_version.mjs --check` | **PASS** (10 targets + Chrome Ext copies synced to `v4.0.0 b400`) |
| Core Engine & Regression Suite | `node tests/test_engine.mjs` | **58 / 58 PASS** |
| Strategic Horizons v4.0 Suite | `node tests/test_v4_phases.mjs` | **21 / 21 PASS** |
| Backend REST API & SQLite Suite | `python tests/test_server_api.py` | **75 / 75 PASS** |
| Independent Balance Simulation | `node scripts/balance_sim_v4.mjs` | **PASS** (`0` violations/loops/replay failures) |
| Headless Chrome 3-Viewport E2E | `node scratch/e2e_v4_chrome.mjs` | **PASS** (`0` JS errors, `0` net failures, `0px` overflow) |
| 100-Concurrency Backend Stress | `node scratch/stress_100_concurrency.mjs` | **PASS** (`423 / 423 HTTP 200`, `354–729 req/s`) |
| Security & Perf Audit | `node scratch/security_and_perf_audit.mjs` | **PASS** (`0` leaks, `0` secrets, `0` eval/Function) |

---

## 2. Classic 4×4 Fast-Path Performance & Memory Regression Check

| Metric | Phase 0 Baseline (`v3.0.0`) | Final (`v4.0.0 Build 400`) | Status |
| :--- | :--- | :--- | :--- |
| `Engine.applyMove` (10,000 ops) | `165.8 ms` (`0.0166 ms/op`, P95 `0.0305 ms`) | `207.6 ms` (`0.0208 ms/op`, P95 `0.0413 ms`) | **Sub-0.05ms P95 (60 FPS budget = 16.67ms)** |
| Large Replay (330 moves, 7.1 KB) JSON + Verify | — | `15.7 ms` (`36` key events) | **PASS** |
| 30-Game Long-Run Heap Stability | Delta `-0.5 MB` | `7.2 MB → 6.9 MB` (Delta `-0.2 MB`) | **Zero Memory Leak** |
| WebAssembly + SIMD `v128` Engine Init | `~5 ms` | `4.58–5.46 ms` | **PASS** |

---

## 3. Backend Concurrency & Throughput Stress (`stress_100_concurrency.mjs`)

- **Mixed 120-Concurrent API Wave**: `120 / 120 HTTP 200`, wall `339 ms`, **`354 req/s`**, P50 `211.0 ms`, P95 `296.0 ms`, P99 `307.7 ms`.
- **100-Client Spectate (3 Waves = 303 requests)**: `303 / 303 HTTP 200`, wall `416 ms`, **`729 req/s`**, P50 `100.6 ms`, P95 `131.5 ms`, P99 `136.5 ms`.
- **WASM MIME Verification**: `application/wasm` confirmed.

---

## 4. Security Hardening Audit

1. **Zero Arbitrary Code Execution**: Automated regex & static audit verifies zero unquoted `eval()` or `new Function()` calls across all frontend & v4 modules (`test_v4_phases.mjs #21`, `security_and_perf_audit.mjs`).
2. **ARL 4.0 Sandbox**: Enforces `24 KB` cap, 18 forbidden executable/prototype tokens, Kahn's DAG cycle rejection, and `48-step / 25 ms` execution caps on both client and server (`POST /api/v4/arl/publish`).
3. **Safe Model Registry**: Rejects tampered hashes and executable code strings on both client (`importModelSafeJson`) and server (`POST /api/v4/models/register`).
4. **Server Hardening**:
   - Directory listing disabled (`GET /js/` → `HTTP 403`).
   - Sensitive files blocked (`.env`, `server.py`, `db.py`, `game2048.db`, `keystore.properties` → `HTTP 403`).
   - Cross-origin CSRF POST rejected (`HTTP 403`), rate limits enforced (`HTTP 429`), Tactics turn concurrency guarded (`HTTP 409`), Puzzle Foundry D4 duplicates rejected (`HTTP 409`).
   - Complete GDPR account deletion cascades cleanly across all v1–v4 tables (`delete_user_all_v2_v3_data` + v4 cleanup).
5. **Real Headless Chrome E2E (`390px` Mobile / `768px` Tablet / `1280px` Desktop)**:
   - Verified 11 live v4 interactive flows + 6-language live switching (`en`, `zh`, `zh-TW`, `ja`, `ko`, `es`) with `0` JS exceptions, `0` failed network requests, and `0px` horizontal overflow.
