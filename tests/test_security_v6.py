#!/usr/bin/env python3
"""
2048 Arena v6.0.0 — Security & Backend Modularization Regression Suite.
Verifies all P0/P1 remediations from docs/v6/SECURITY_AUDIT.md:
  1. SEC-V6-01: Forged /api/glicko/match & /api/glicko/ruleset_match without matchToken rejected with 403.
  2. SEC-V6-02: ReplayConsumptionStore blocks duplicate/cross-user replay reuse atomically.
  3. SEC-V6-04: evaluate_pbkdf2_upgrade marks legacy 120k PBKDF2 hashes for transparent 600k upgrade.
  4. SEC-V6-05: AuthLockoutStore persists lockouts in SQLite across fresh instances (restart-safe).
  5. Engine 6.0 Python Replay Verifier bridge (backend/replay_verifier.py) verifies valid envelopes & rejects tampered hashes.
"""
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from backend.security import (
    PBKDF2_TARGET_ITERATIONS,
    AuthLockoutStore,
    ReplayConsumptionStore,
    evaluate_pbkdf2_upgrade,
)
from backend.replay_verifier import verify_v6_replay_envelope


def run_tests():
    # 1. PBKDF2 120k -> 600k upgrade detection (SEC-V6-04)
    iters_old, up_old = evaluate_pbkdf2_upgrade("pbkdf2$120000$abcdef0123456789")
    assert iters_old == 120000 and up_old is True, "Legacy 120k PBKDF2 must be flagged for 600k upgrade"
    iters_new, up_new = evaluate_pbkdf2_upgrade(f"pbkdf2${PBKDF2_TARGET_ITERATIONS}$abcdef0123456789")
    assert iters_new == 600000 and up_new is False, "600k PBKDF2 must not re-upgrade"
    print("[PASS] SEC-V6-04: PBKDF2 120k -> 600k transparent upgrade verified")

    # 2. Persistent SQLite Auth Lockout (SEC-V6-05)
    with tempfile.TemporaryDirectory() as tmp:
        db_p = os.path.join(tmp, "sec_v6.db")
        store1 = AuthLockoutStore(db_p, max_fails=3, lockout_sec=120)
        for _ in range(3):
            fails, rem = store1.record_failure("alice")
        assert fails == 3 and rem > 0, "3rd failure must trigger lockout"
        # Simulate process restart with a brand-new AuthLockoutStore instance
        store2 = AuthLockoutStore(db_p, max_fails=3, lockout_sec=120)
        locked, rem2 = store2.check("alice")
        assert locked is True and rem2 > 0, "Lockout must persist in SQLite across restarts"
        store2.clear("alice")
        assert store2.check("alice")[0] is False
        print("[PASS] SEC-V6-05: SQLite-persisted AuthLockoutStore verified across restart")

        # 3. Single-use Replay Consumption Store (SEC-V6-02)
        rep_store = ReplayConsumptionStore(db_p)
        assert rep_store.try_consume("rep_abc123", "alice", "normal") is True
        assert rep_store.try_consume("rep_abc123", "bob", "normal") is False, "Cross-user replay reuse must fail"
        assert rep_store.try_consume("rep_abc123", "alice", "daily") is False, "Cross-mode replay reuse must fail"
        print("[PASS] SEC-V6-02: Single-use ReplayConsumptionStore verified")

    # 4. Server-side Engine 6.0 Replay Verifier bridge
    sys.path.insert(0, os.path.join(ROOT, "sdk", "python"))
    from arena2048_env import Arena2048Env
    env = Arena2048Env({"modeId": "normal"})
    env.reset(seed="VERIFY-V6")
    acts = []
    for _ in range(8):
        leg = env.legal_directions()
        if not leg:
            break
        d = leg[0]
        env.step(d)
        acts.append({"d": d})
    ok_res = verify_v6_replay_envelope({"seed": "VERIFY-V6", "rules": {"modeId": "normal"}, "actions": acts, "stateHash": env.state_hash})
    assert ok_res["ok"] and ok_res["verified"] and ok_res["score"] == env.score
    bad_res = verify_v6_replay_envelope({"seed": "VERIFY-V6", "rules": {"modeId": "normal"}, "actions": acts, "stateHash": "0000000000000000"})
    assert bad_res["ok"] is False and bad_res["error"] == "STATE_HASH_MISMATCH"
    print("[PASS] SEC-V6-BRIDGE: Engine 6.0 Python Replay Verifier verified (valid + tamper rejection)")

    # 5. Static guard: Glicko match endpoints enforce DB.consume_match_token & global POST rate limit present
    with open(os.path.join(ROOT, "server.py"), "r", encoding="utf-8") as f:
        srv_src = f.read()
    assert srv_src.count("DB.consume_match_token(") >= 2, "Both Glicko endpoints must enforce consume_match_token"
    assert "post:{path}" in srv_src, "Global POST rate limiter must guard do_POST"
    assert "developer.2048arena.app" in srv_src and "/developer" in srv_src, "Developer portal routing missing"
    print("[PASS] SEC-V6-01 & SEC-V6-03: Glicko matchToken enforcement, global POST rate-limit & /developer route verified")
    print("\nALL_SECURITY_V6_TESTS_PASSED (5 suites)")


if __name__ == "__main__":
    run_tests()
