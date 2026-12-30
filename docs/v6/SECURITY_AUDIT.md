# 2048 Arena v6.0.0 — Security Audit & Remediation Plan

Conducted against `v5.0.0` (`main @ 581fe08`) prior to v6.0.0 development.

## Confirmed Findings & v6.0.0 Remediations

| ID | Severity | Location | Finding | v6.0.0 Remediation | Status |
|---|---|---|---|---|---|
| `SEC-V6-01` | **P0** | `server.py:6858, 7448` | `/api/glicko/match` and `/api/glicko/ruleset_match` accept arbitrary client-supplied `{opponent, score}` and mutate both players' ratings without a server-issued match token or settled match proof. | Require server-issued single-use `matchToken` (from `/api/match/token`) bound to authenticated user & opponent, and reject unverified direct rating mutations with HTTP 403. | `Planned` |
| `SEC-V6-02` | **P0** | `server.py:3180`, `db.py:3040` | `verifiedReplayId` on leaderboard submission is not bound to `(user_key, mode_key, board_size)` and is never marked consumed, allowing replay reuse across users/modes. | Bind `verifiedReplayId` to submitter `user_key`, `mode_key`, `board_size` and mark `consumed_at` atomically in `backend/replay_verifier.py` + `db.py`. | `Planned` |
| `SEC-V6-03` | **P0** | `server.py:2719-3105` | 27 POST endpoints (including all `/api/admin/*` POST routes and `/api/match/token`) lack `check_rate_limit()`. | Add global default POST rate-limiting guard at the top of `do_POST` (via `backend/security.py`) with stricter limits on auth/admin/match-token routes. | `Planned` |
| `SEC-V6-04` | **P1** | `server.py:1100-1122` | `verify_profile_pin` returns `needs_upgrade=False` for all `pbkdf2$` hashes, so legacy 120k-iteration accounts never upgrade to 600k iterations on login. | Return `needs_upgrade = (iters < 600000)` in `backend/security.py` and re-hash transparently on successful login. | `Planned` |
| `SEC-V6-05` | **P1** | `server.py:131, 1433` | `AUTH_LOCKOUT` is stored solely in process memory and resets on server restart. | Persist auth lockout counters & expiry timestamps in SQLite (`auth_lockouts` table) via `backend/security.py`. | `Planned` |
| `SEC-V6-06` | **P1** | `db.py:5072-5114` | `submit_tactics_turn_v4` only blocks `status=="won"` on `turn_seq == 0`; on `turn_seq >= 1` clients can still submit arbitrary `status: "won"`. | Enforce server-side turn legality, minimum turn/board-score sanity, and reject inconsistent win claims in `submit_tactics_turn_v4`. | `Planned` |
| `SEC-V6-07` | **P2** | `server.py:1674` | CSP includes `'unsafe-inline'` for inline portal scripts/styles. | Documented as `Deferred` to v6.1 (requires extracting all inline portal `<script>` blocks into external ES modules). | `Deferred` |
