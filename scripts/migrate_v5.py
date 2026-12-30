#!/usr/bin/env python3
"""
2048 Arena v5.0 — Transactional SQLite Schema Migration & Rollback Utility
- Uses PRAGMA user_version + SHA-256 migration checksums in schema_migrations
- Creates automatic pre-migration safety backup before applying DDL changes
- Supports --status, --upgrade (v11 -> v12), and --rollback (v12 -> v11)
- Verifies PRAGMA integrity_check after every upgrade or rollback
"""
import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DB = os.path.join(ROOT, "game2048.db")

MIGRATION_V12_UP = """
CREATE TABLE IF NOT EXISTS v5_verified_runs (
    id TEXT PRIMARY KEY,
    user_key TEXT NOT NULL,
    user_name TEXT NOT NULL,
    mode_key TEXT NOT NULL,
    rule_version TEXT NOT NULL DEFAULT '5.0',
    seed TEXT NOT NULL,
    score INTEGER NOT NULL,
    max_tile INTEGER NOT NULL,
    moves INTEGER NOT NULL,
    terminal_hash TEXT NOT NULL,
    match_token TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_v5_runs_mode_score ON v5_verified_runs(mode_key, score DESC);
CREATE INDEX IF NOT EXISTS idx_user_blocks_blocked ON user_blocks(blocked_key);
CREATE INDEX IF NOT EXISTS idx_workshop_cat_time ON workshop_levels(category, created_at DESC);
"""

MIGRATION_V12_DOWN = """
DROP INDEX IF EXISTS idx_workshop_cat_time;
DROP INDEX IF EXISTS idx_user_blocks_blocked;
DROP INDEX IF EXISTS idx_v5_runs_mode_score;
DROP TABLE IF EXISTS v5_verified_runs;
"""


def sha256_text(s: str) -> str:
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


def ensure_integrity(conn: sqlite3.Connection) -> bool:
    row = conn.execute("PRAGMA integrity_check").fetchone()
    return bool(row and str(row[0]).lower() == "ok")


def get_status(db_path: str) -> dict:
    conn = sqlite3.connect(db_path)
    try:
        uv = int(conn.execute("PRAGMA user_version").fetchone()[0] or 0)
        tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()]
        has_v5 = "v5_verified_runs" in tables
        return {"dbPath": db_path, "userVersion": uv, "tableCount": len(tables), "hasV5Table": has_v5, "integrity": ensure_integrity(conn)}
    finally:
        conn.close()


def upgrade_v12(db_path: str, backup: bool = True) -> dict:
    if not os.path.isfile(db_path):
        raise FileNotFoundError(f"Database not found: {db_path}")
    bak_path = ""
    if backup:
        bak_path = f"{db_path}.pre_v5_bak_{int(time.time())}"
        shutil.copy2(db_path, bak_path)

    conn = sqlite3.connect(db_path)
    try:
        conn.isolation_level = None
        cur = conn.cursor()
        cur.execute("BEGIN IMMEDIATE")
        for stmt in [s.strip() for s in MIGRATION_V12_UP.split(";") if s.strip()]:
            cur.execute(stmt)
        # Ensure schema_migrations exists and record real SHA-256 checksum
        cur.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL, checksum TEXT NOT NULL)"
        )
        cur.execute(
            "INSERT OR REPLACE INTO schema_migrations (version, name, applied_at, checksum) VALUES (12, 'v5_ascension_verified_runs_and_indexes', ?, ?)",
            (int(time.time()), sha256_text(MIGRATION_V12_UP)),
        )
        cur.execute("PRAGMA user_version = 12")
        cur.execute("COMMIT")
        ok = ensure_integrity(conn)
        if not ok:
            raise RuntimeError("PRAGMA integrity_check failed after v12 upgrade")
        return {"ok": True, "action": "upgrade", "userVersion": 12, "checksum": sha256_text(MIGRATION_V12_UP), "backup": bak_path, "integrity": True}
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


def rollback_v12(db_path: str) -> dict:
    conn = sqlite3.connect(db_path)
    try:
        conn.isolation_level = None
        cur = conn.cursor()
        cur.execute("BEGIN IMMEDIATE")
        for stmt in [s.strip() for s in MIGRATION_V12_DOWN.split(";") if s.strip()]:
            cur.execute(stmt)
        cur.execute("DELETE FROM schema_migrations WHERE version = 12")
        cur.execute("PRAGMA user_version = 11")
        cur.execute("COMMIT")
        ok = ensure_integrity(conn)
        if not ok:
            raise RuntimeError("PRAGMA integrity_check failed after v12 rollback")
        return {"ok": True, "action": "rollback", "userVersion": 11, "integrity": True}
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except Exception:
            pass
        raise
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser(description="2048 Arena v5.0 Transactional DB Migration Runner")
    parser.add_argument("--db", default=DEFAULT_DB, help="Path to SQLite database")
    parser.add_argument("--status", action="store_true", help="Show schema version & integrity status")
    parser.add_argument("--upgrade", action="store_true", help="Apply v5 (v12) transactional migration")
    parser.add_argument("--rollback", action="store_true", help="Rollback v5 (v12 -> v11) transactionally")
    parser.add_argument("--no-backup", action="store_true", help="Skip pre-migration copy (for tests)")
    args = parser.parse_args()

    if args.upgrade:
        res = upgrade_v12(args.db, backup=not args.no_backup)
    elif args.rollback:
        res = rollback_v12(args.db)
    else:
        res = get_status(args.db)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
