"""2048 Arena v6.0.0 — Server-Side Engine 5.0/6.0 Replay Verifier Bridge.

Reuses the bit-exact Python SDK (`sdk/python/arena2048_env`) to verify competitive
Engine 5.0/6.0 replay envelopes on the server without duplicating engine logic.
"""
import os
import sys

_SDK_PY_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "sdk", "python")
if _SDK_PY_DIR not in sys.path:
    sys.path.insert(0, _SDK_PY_DIR)


def verify_v6_replay_envelope(envelope: dict) -> dict:
    """Deterministically replay a RunDescriptor/Envelope using arena2048_env."""
    if not isinstance(envelope, dict):
        return {"ok": False, "error": "INVALID_ENVELOPE"}
    try:
        from arena2048_env import Arena2048Env
    except Exception as exc:
        return {"ok": False, "error": f"SDK_UNAVAILABLE: {exc}"}

    rules = envelope.get("rules") if isinstance(envelope.get("rules"), dict) else {}
    seed = str(envelope.get("seed") or "")
    actions = envelope.get("actions") if isinstance(envelope.get("actions"), list) else []
    if not seed:
        return {"ok": False, "error": "MISSING_SEED"}

    env = Arena2048Env(rules)
    env.reset(seed=seed)
    for idx, act in enumerate(actions):
        d = act.get("d") if isinstance(act, dict) else act
        if not isinstance(d, int) or d < 0 or d > 3:
            return {"ok": False, "error": f"INVALID_ACTION_AT_{idx}"}
        _, _, terminated, truncated, info = env.step(d)
        if not info.get("moved", True):
            return {"ok": False, "error": f"ILLEGAL_MOVE_AT_{idx}"}
        if terminated or truncated:
            break

    expected_hash = str(envelope.get("stateHash") or "")
    actual_hash = str(env.state_hash)
    hash_ok = (not expected_hash) or (expected_hash == actual_hash)
    return {
        "ok": hash_ok,
        "verified": hash_ok,
        "score": int(env.score),
        "maxTile": int(env.max_tile),
        "moves": int(env.moves),
        "stateHash": actual_hash,
        "error": "" if hash_ok else "STATE_HASH_MISMATCH",
    }
