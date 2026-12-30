"""2048 Arena v6.0.0 — Modular Backend Domain Services (Modular Monolith)."""
from .security import (
    PBKDF2_TARGET_ITERATIONS,
    AuthLockoutStore,
    ReplayConsumptionStore,
    evaluate_pbkdf2_upgrade,
)
from .replay_verifier import verify_v6_replay_envelope

__all__ = [
    "PBKDF2_TARGET_ITERATIONS",
    "AuthLockoutStore",
    "ReplayConsumptionStore",
    "evaluate_pbkdf2_upgrade",
    "verify_v6_replay_envelope",
]
