"""2048 Arena v6.0.0 — Centralized Security Services.

Fixes P0/P1 findings from the v6.0.0 Security Audit:
  - SEC-V6-02: Single-use user/mode/board-bound verified replay consumption in SQLite.
  - SEC-V6-04: Transparent PBKDF2 120k -> 600k iteration upgrade detection on login.
  - SEC-V6-05: SQLite-persisted account auth lockout surviving server restarts.
"""
import contextlib
import sqlite3
import time

PBKDF2_TARGET_ITERATIONS = 600000


def evaluate_pbkdf2_upgrade(stored_hash: str) -> tuple[int, bool]:
    """Parse iterations from a pbkdf2$<iters>$<hex> hash and report if it needs upgrade to 600k."""
    parts = str(stored_hash or "").split("$")
    if len(parts) != 3 or parts[0] != "pbkdf2":
        return PBKDF2_TARGET_ITERATIONS, True
    try:
        iters = max(10000, min(PBKDF2_TARGET_ITERATIONS, int(parts[1])))
    except ValueError:
        return PBKDF2_TARGET_ITERATIONS, True
    return iters, iters < PBKDF2_TARGET_ITERATIONS


class AuthLockoutStore:
    """SQLite-persisted account lockout store (survives process restarts)."""

    def __init__(self, db_path: str, max_fails: int = 8, lockout_sec: int = 300):
        self.db_path = db_path
        self.max_fails = max_fails
        self.lockout_sec = lockout_sec
        self._init_table()

    @contextlib.contextmanager
    def _conn(self):
        conn = sqlite3.connect(self.db_path, timeout=10)
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            with conn:
                yield conn
        finally:
            conn.close()

    def _init_table(self):
        with self._conn() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS auth_lockouts_v6 (
                    user_key TEXT PRIMARY KEY,
                    fails INTEGER NOT NULL DEFAULT 0,
                    locked_until REAL NOT NULL DEFAULT 0,
                    last_fail REAL NOT NULL DEFAULT 0
                )
                """
            )

    def check(self, user_key: str) -> tuple[bool, int]:
        now = time.time()
        with self._conn() as conn:
            row = conn.execute(
                "SELECT fails, locked_until, last_fail FROM auth_lockouts_v6 WHERE user_key = ?",
                (user_key,),
            ).fetchone()
            if not row:
                return False, 0
            _, locked_until, last_fail = int(row[0]), float(row[1]), float(row[2])
            if locked_until > now:
                return True, max(1, int(locked_until - now))
            if now - last_fail > self.lockout_sec:
                conn.execute("DELETE FROM auth_lockouts_v6 WHERE user_key = ?", (user_key,))
            return False, 0

    def record_failure(self, user_key: str) -> tuple[int, int]:
        now = time.time()
        with self._conn() as conn:
            row = conn.execute(
                "SELECT fails, locked_until, last_fail FROM auth_lockouts_v6 WHERE user_key = ?",
                (user_key,),
            ).fetchone()
            if not row or (now - float(row[2])) > self.lockout_sec:
                fails = 1
                until = 0.0
            else:
                fails = int(row[0]) + 1
                until = float(row[1])
            if fails >= self.max_fails:
                until = now + self.lockout_sec
            conn.execute(
                """
                INSERT INTO auth_lockouts_v6 (user_key, fails, locked_until, last_fail)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(user_key) DO UPDATE SET
                    fails = excluded.fails,
                    locked_until = excluded.locked_until,
                    last_fail = excluded.last_fail
                """,
                (user_key, fails, until, now),
            )
            return fails, max(0, int(until - now))

    def clear(self, user_key: str) -> None:
        with self._conn() as conn:
            conn.execute("DELETE FROM auth_lockouts_v6 WHERE user_key = ?", (user_key,))


class ReplayConsumptionStore:
    """Prevents cross-user / cross-mode / duplicate reuse of verifiedReplayId."""

    def __init__(self, db_path: str):
        self.db_path = db_path
        self._init_table()

    @contextlib.contextmanager
    def _conn(self):
        conn = sqlite3.connect(self.db_path, timeout=10)
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            with conn:
                yield conn
        finally:
            conn.close()

    def _init_table(self):
        with self._conn() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS consumed_replays_v6 (
                    replay_id TEXT PRIMARY KEY,
                    user_key TEXT NOT NULL,
                    board_key TEXT NOT NULL,
                    consumed_at REAL NOT NULL
                )
                """
            )

    def try_consume(self, replay_id: str, user_key: str, board_key: str) -> bool:
        """Atomically mark a verifiedReplayId consumed. Returns False if already used."""
        now = time.time()
        with self._conn() as conn:
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO consumed_replays_v6 (replay_id, user_key, board_key, consumed_at)
                VALUES (?, ?, ?, ?)
                """,
                (replay_id, user_key, board_key, now),
            )
            return cur.rowcount == 1
