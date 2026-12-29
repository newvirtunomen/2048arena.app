#!/usr/bin/env python3
"""Modular SQLite persistence layer for 2048 telemetry, error logs, and community workshop."""

import contextlib
import json
import math
import os
import sqlite3
import threading
import time
import uuid

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_DB_PATH = os.environ.get("GAME2048_DB_PATH") or os.path.join(BASE_DIR, "game2048.db")
DB_LOCK = threading.Lock()


class CloudSaveConflictError(Exception):
    """Raised when an optimistic-locking cloud save upload sees a newer server revision."""
    def __init__(self, current_data):
        super().__init__("Cloud save conflict")
        self.current_data = current_data


class GameDatabase:
    def __init__(self, db_path=DEFAULT_DB_PATH):
        self.db_path = db_path
        self.init_schema()
        self.prune_old_records(retention_days=90)

    @contextlib.contextmanager
    def _connect(self):
        conn = sqlite3.connect(self.db_path, timeout=10.0, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    def init_schema(self):
        with DB_LOCK:
            with self._connect() as conn:
                conn.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS telemetry_events (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        event_type TEXT NOT NULL,
                        category TEXT NOT NULL DEFAULT '',
                        label TEXT NOT NULL DEFAULT '',
                        value_num REAL NOT NULL DEFAULT 0,
                        session_id TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_te_type_time ON telemetry_events(event_type, created_at);
                    CREATE INDEX IF NOT EXISTS idx_te_cat ON telemetry_events(category);
                    CREATE INDEX IF NOT EXISTS idx_te_session ON telemetry_events(session_id);

                    CREATE TABLE IF NOT EXISTS client_errors (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        message TEXT NOT NULL,
                        source TEXT NOT NULL DEFAULT '',
                        line_no INTEGER NOT NULL DEFAULT 0,
                        col_no INTEGER NOT NULL DEFAULT 0,
                        ua TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_err_time ON client_errors(created_at DESC);

                    CREATE TABLE IF NOT EXISTS workshop_levels (
                        id TEXT PRIMARY KEY,
                        author TEXT NOT NULL,
                        title TEXT NOT NULL,
                        board_size INTEGER NOT NULL,
                        spawn4_prob REAL NOT NULL DEFAULT 0.1,
                        goal_tile INTEGER NOT NULL DEFAULT 2048,
                        matrix_json TEXT NOT NULL,
                        plays INTEGER NOT NULL DEFAULT 0,
                        clears INTEGER NOT NULL DEFAULT 0,
                        likes INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_ws_created ON workshop_levels(created_at DESC);
                    CREATE INDEX IF NOT EXISTS idx_ws_plays ON workshop_levels(plays DESC);

                    CREATE TABLE IF NOT EXISTS auth_sessions (
                        token_hash TEXT PRIMARY KEY,
                        user_key TEXT NOT NULL,
                        created_at INTEGER NOT NULL,
                        expires_at INTEGER NOT NULL,
                        last_used_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_sess_user ON auth_sessions(user_key);
                    CREATE INDEX IF NOT EXISTS idx_sess_exp ON auth_sessions(expires_at);

                    CREATE TABLE IF NOT EXISTS ugc_reports (
                        id TEXT PRIMARY KEY,
                        target_type TEXT NOT NULL,
                        target_id TEXT NOT NULL,
                        target_author TEXT NOT NULL DEFAULT '',
                        reason TEXT NOT NULL,
                        reporter TEXT NOT NULL DEFAULT 'guest',
                        snippet TEXT NOT NULL DEFAULT '',
                        status TEXT NOT NULL DEFAULT 'open',
                        created_at INTEGER NOT NULL,
                        resolved_at INTEGER NOT NULL DEFAULT 0
                    );
                    CREATE INDEX IF NOT EXISTS idx_rep_status_time ON ugc_reports(status, created_at DESC);

                    CREATE TABLE IF NOT EXISTS user_blocks (
                        blocker_key TEXT NOT NULL,
                        blocked_key TEXT NOT NULL,
                        created_at INTEGER NOT NULL,
                        PRIMARY KEY (blocker_key, blocked_key)
                    );

                    CREATE TABLE IF NOT EXISTS cloud_saves (
                        user_key TEXT PRIMARY KEY,
                        slots_json TEXT NOT NULL,
                        updated_at INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS security_logs (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        event_type TEXT NOT NULL,
                        actor TEXT NOT NULL DEFAULT '',
                        ip TEXT NOT NULL DEFAULT '',
                        detail TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_sec_time ON security_logs(created_at DESC);

                    CREATE TABLE IF NOT EXISTS issue_inbox (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        source TEXT NOT NULL DEFAULT 'web_feedback',
                        category TEXT NOT NULL DEFAULT 'bug',
                        priority TEXT NOT NULL DEFAULT 'normal',
                        status TEXT NOT NULL DEFAULT 'open',
                        reporter TEXT NOT NULL DEFAULT 'anonymous',
                        message TEXT NOT NULL,
                        diag TEXT NOT NULL DEFAULT '',
                        tg_chat_id TEXT NOT NULL DEFAULT '',
                        tg_msg_id INTEGER NOT NULL DEFAULT 0,
                        resolution_note TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL,
                        resolved_at INTEGER NOT NULL DEFAULT 0
                    );
                    CREATE INDEX IF NOT EXISTS idx_issue_status_time ON issue_inbox(status, created_at DESC);
                    CREATE INDEX IF NOT EXISTS idx_issue_cat ON issue_inbox(category, status);

                    CREATE TABLE IF NOT EXISTS bot_settings (
                        key TEXT PRIMARY KEY,
                        value TEXT NOT NULL DEFAULT '',
                        updated_at INTEGER NOT NULL DEFAULT 0
                    );

                    CREATE TABLE IF NOT EXISTS auth_identities (
                        provider TEXT NOT NULL,
                        subject TEXT NOT NULL,
                        user_key TEXT NOT NULL,
                        email TEXT NOT NULL DEFAULT '',
                        display_name TEXT NOT NULL DEFAULT '',
                        verified INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL,
                        PRIMARY KEY (provider, subject)
                    );
                    CREATE INDEX IF NOT EXISTS idx_id_user ON auth_identities(user_key);
                    CREATE INDEX IF NOT EXISTS idx_id_email ON auth_identities(email);

                    CREATE TABLE IF NOT EXISTS auth_email_otps (
                        email TEXT NOT NULL,
                        purpose TEXT NOT NULL,
                        code_hash TEXT NOT NULL,
                        salt TEXT NOT NULL,
                        attempts INTEGER NOT NULL DEFAULT 0,
                        max_attempts INTEGER NOT NULL DEFAULT 5,
                        expires_at INTEGER NOT NULL,
                        created_at INTEGER NOT NULL,
                        ip TEXT NOT NULL DEFAULT '',
                        PRIMARY KEY (email, purpose)
                    );
                    CREATE INDEX IF NOT EXISTS idx_otp_exp ON auth_email_otps(expires_at);

                    CREATE TABLE IF NOT EXISTS tournaments (
                        id TEXT PRIMARY KEY,
                        title TEXT NOT NULL,
                        format TEXT NOT NULL DEFAULT 'async_seed',
                        mode_key TEXT NOT NULL DEFAULT 'normal',
                        board_size INTEGER NOT NULL DEFAULT 4,
                        seed TEXT NOT NULL,
                        rules_json TEXT NOT NULL DEFAULT '{}',
                        creator TEXT NOT NULL DEFAULT '2048 Arena',
                        invite_code TEXT NOT NULL DEFAULT '',
                        is_public INTEGER NOT NULL DEFAULT 1,
                        status TEXT NOT NULL DEFAULT 'active',
                        start_at INTEGER NOT NULL,
                        end_at INTEGER NOT NULL,
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_tourn_status ON tournaments(status, end_at DESC);

                    CREATE TABLE IF NOT EXISTS tournament_entries (
                        tournament_id TEXT NOT NULL,
                        player_key TEXT NOT NULL,
                        player_name TEXT NOT NULL,
                        avatar TEXT NOT NULL DEFAULT 'tile2048',
                        score INTEGER NOT NULL DEFAULT 0,
                        max_tile INTEGER NOT NULL DEFAULT 2,
                        moves INTEGER NOT NULL DEFAULT 0,
                        duration_sec INTEGER NOT NULL DEFAULT 0,
                        attempts INTEGER NOT NULL DEFAULT 1,
                        updated_at INTEGER NOT NULL,
                        PRIMARY KEY (tournament_id, player_key)
                    );
                    CREATE INDEX IF NOT EXISTS idx_te_rank ON tournament_entries(tournament_id, score DESC, max_tile DESC);

                    CREATE TABLE IF NOT EXISTS world_records (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        mode_key TEXT NOT NULL,
                        board_size INTEGER NOT NULL DEFAULT 4,
                        player_name TEXT NOT NULL,
                        player_key TEXT NOT NULL DEFAULT '',
                        avatar TEXT NOT NULL DEFAULT 'tile2048',
                        score INTEGER NOT NULL,
                        max_tile INTEGER NOT NULL DEFAULT 2,
                        moves INTEGER NOT NULL DEFAULT 0,
                        seed TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_wr_mode ON world_records(mode_key, board_size, score DESC);

                    CREATE TABLE IF NOT EXISTS mode_leaderboards (
                        scope TEXT NOT NULL,
                        mode_key TEXT NOT NULL,
                        board_size INTEGER NOT NULL DEFAULT 4,
                        player_key TEXT NOT NULL,
                        player_name TEXT NOT NULL,
                        avatar TEXT NOT NULL DEFAULT 'tile2048',
                        score INTEGER NOT NULL,
                        max_tile INTEGER NOT NULL DEFAULT 2,
                        moves INTEGER NOT NULL DEFAULT 0,
                        updated_at INTEGER NOT NULL,
                        PRIMARY KEY (scope, mode_key, board_size, player_key)
                    );
                    CREATE INDEX IF NOT EXISTS idx_mlb_rank ON mode_leaderboards(scope, mode_key, board_size, score DESC);

                    CREATE TABLE IF NOT EXISTS season_archives (
                        season_id TEXT PRIMARY KEY,
                        title TEXT NOT NULL,
                        start_at INTEGER NOT NULL,
                        end_at INTEGER NOT NULL,
                        standings_json TEXT NOT NULL DEFAULT '[]',
                        status TEXT NOT NULL DEFAULT 'active'
                    );

                    CREATE TABLE IF NOT EXISTS user_follows (
                        follower_key TEXT NOT NULL,
                        target_key TEXT NOT NULL,
                        created_at INTEGER NOT NULL,
                        PRIMARY KEY (follower_key, target_key)
                    );
                    CREATE INDEX IF NOT EXISTS idx_uf_target ON user_follows(target_key);

                    CREATE TABLE IF NOT EXISTS clubs (
                        id TEXT PRIMARY KEY,
                        name TEXT NOT NULL,
                        tag TEXT NOT NULL DEFAULT '',
                        description TEXT NOT NULL DEFAULT '',
                        owner_key TEXT NOT NULL,
                        owner_name TEXT NOT NULL,
                        invite_code TEXT NOT NULL DEFAULT '',
                        weekly_seed TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS club_members (
                        club_id TEXT NOT NULL,
                        user_key TEXT NOT NULL,
                        user_name TEXT NOT NULL,
                        role TEXT NOT NULL DEFAULT 'member',
                        weekly_score INTEGER NOT NULL DEFAULT 0,
                        joined_at INTEGER NOT NULL,
                        PRIMARY KEY (club_id, user_key)
                    );
                    CREATE INDEX IF NOT EXISTS idx_cm_user ON club_members(user_key);

                    CREATE TABLE IF NOT EXISTS workshop_reviews (
                        level_id TEXT NOT NULL,
                        user_key TEXT NOT NULL,
                        user_name TEXT NOT NULL,
                        rating INTEGER NOT NULL,
                        comment TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL,
                        PRIMARY KEY (level_id, user_key)
                    );

                    CREATE TABLE IF NOT EXISTS workshop_bookmarks (
                        user_key TEXT NOT NULL,
                        level_id TEXT NOT NULL,
                        created_at INTEGER NOT NULL,
                        PRIMARY KEY (user_key, level_id)
                    );

                    CREATE TABLE IF NOT EXISTS ai_experiments (
                        id TEXT PRIMARY KEY,
                        author TEXT NOT NULL,
                        title TEXT NOT NULL,
                        seed TEXT NOT NULL,
                        config_json TEXT NOT NULL,
                        results_json TEXT NOT NULL,
                        likes INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_aiexp_time ON ai_experiments(created_at DESC);
                    """
                )
                # Safe non-destructive migrations for existing databases
                for alter_sql in (
                    "ALTER TABLE workshop_levels ADD COLUMN likes INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE telemetry_events ADD COLUMN env TEXT NOT NULL DEFAULT 'prod'",
                    "ALTER TABLE workshop_levels ADD COLUMN rules_json TEXT NOT NULL DEFAULT '{}'",
                    "ALTER TABLE workshop_levels ADD COLUMN category TEXT NOT NULL DEFAULT 'puzzle'",
                    "ALTER TABLE workshop_levels ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'",
                    "ALTER TABLE workshop_levels ADD COLUMN version INTEGER NOT NULL DEFAULT 1",
                    "ALTER TABLE workshop_levels ADD COLUMN parent_id TEXT NOT NULL DEFAULT ''",
                    "ALTER TABLE workshop_levels ADD COLUMN rating_sum INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE workshop_levels ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE workshop_levels ADD COLUMN featured INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE workshop_levels ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0",
                ):
                    try:
                        conn.execute(alter_sql)
                    except sqlite3.OperationalError:
                        pass

    def prune_old_records(self, retention_days=90):
        cutoff = int(time.time()) - max(1, int(retention_days or 90)) * 86400
        deleted = 0
        with DB_LOCK:
            with self._connect() as conn:
                c1 = conn.execute("DELETE FROM telemetry_events WHERE created_at < ?", (cutoff,)).rowcount
                c2 = conn.execute("DELETE FROM client_errors WHERE created_at < ?", (cutoff,)).rowcount
                c3 = conn.execute("DELETE FROM security_logs WHERE created_at < ?", (cutoff,)).rowcount
                c4 = conn.execute("DELETE FROM auth_sessions WHERE expires_at < ?", (int(time.time()),)).rowcount
                c5 = conn.execute("DELETE FROM auth_email_otps WHERE expires_at < ?", (int(time.time()),)).rowcount
                deleted = max(0, int(c1 or 0)) + max(0, int(c2 or 0)) + max(0, int(c3 or 0)) + max(0, int(c4 or 0)) + max(0, int(c5 or 0))
            if deleted > 0:
                try:
                    vconn = sqlite3.connect(self.db_path, timeout=10.0, isolation_level=None, check_same_thread=False)
                    try:
                        vconn.execute("PRAGMA wal_checkpoint(TRUNCATE);")
                        vconn.execute("VACUUM;")
                    finally:
                        vconn.close()
                except Exception:
                    pass
        return deleted

    def record_telemetry(self, event_type, category="", label="", value_num=0.0, session_id="", env="prod"):
        now = int(time.time())
        et = str(event_type or "").strip()[:32]
        if not et:
            return False
        cat = str(category or "").strip()[:40]
        lbl = str(label or "").strip()[:64]
        sid = str(session_id or "").strip()[:40]
        env_s = "dev" if str(env or "").strip().lower() in ("dev", "test", "local") else "prod"
        try:
            vnum = float(value_num or 0)
            if not math.isfinite(vnum):
                vnum = 0.0
        except (TypeError, ValueError):
            vnum = 0.0
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO telemetry_events (event_type, category, label, value_num, session_id, created_at, env) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (et, cat, lbl, vnum, sid, now, env_s),
                )
        return True

    def create_session(self, token_hash, user_key, ttl_seconds=30 * 86400):
        now = int(time.time())
        exp = now + max(300, int(ttl_seconds))
        uk = str(user_key or "").strip().lower()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT OR REPLACE INTO auth_sessions (token_hash, user_key, created_at, expires_at, last_used_at) VALUES (?, ?, ?, ?, ?)",
                    (str(token_hash), uk, now, exp, now),
                )
                # Cap active sessions per user at 12 (evict oldest)
                conn.execute(
                    "DELETE FROM auth_sessions WHERE user_key = ? AND token_hash NOT IN "
                    "(SELECT token_hash FROM auth_sessions WHERE user_key = ? ORDER BY last_used_at DESC LIMIT 12)",
                    (uk, uk),
                )
        return exp

    def lookup_session(self, token_hash):
        if not token_hash:
            return None
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT user_key, expires_at FROM auth_sessions WHERE token_hash = ?",
                    (str(token_hash),),
                ).fetchone()
                if not row:
                    return None
                if int(row["expires_at"]) < now:
                    conn.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (str(token_hash),))
                    return None
                conn.execute("UPDATE auth_sessions SET last_used_at = ? WHERE token_hash = ?", (now, str(token_hash)))
                return str(row["user_key"])

    def revoke_session(self, token_hash=None, user_key=None):
        with DB_LOCK:
            with self._connect() as conn:
                if token_hash:
                    conn.execute("DELETE FROM auth_sessions WHERE token_hash = ?", (str(token_hash),))
                if user_key:
                    conn.execute("DELETE FROM auth_sessions WHERE user_key = ?", (str(user_key).strip().lower(),))

    def rename_session_user(self, old_key, new_key):
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute("UPDATE auth_sessions SET user_key = ? WHERE user_key = ?", (new_key.lower(), old_key.lower()))
                conn.execute("UPDATE OR IGNORE user_blocks SET blocker_key = ? WHERE blocker_key = ?", (new_key.lower(), old_key.lower()))
                conn.execute("UPDATE OR IGNORE user_blocks SET blocked_key = ? WHERE blocked_key = ?", (new_key.lower(), old_key.lower()))

    def record_security_event(self, event_type, actor="", ip="", detail=""):
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO security_logs (event_type, actor, ip, detail, created_at) VALUES (?, ?, ?, ?, ?)",
                    (str(event_type)[:32], str(actor)[:32], str(ip)[:48], str(detail)[:240], now),
                )

    def list_security_events(self, limit=40):
        lim = max(1, min(100, int(limit or 40)))
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT id, event_type, actor, ip, detail, created_at FROM security_logs ORDER BY created_at DESC LIMIT ?",
                    (lim,),
                ).fetchall()
        return [dict(r) for r in rows]

    def create_ugc_report(self, target_type, target_id, target_author, reason, reporter="guest", snippet=""):
        rid = "rep_" + uuid.uuid4().hex[:10]
        now = int(time.time())
        tt = str(target_type or "").strip().lower()[:24]
        if tt not in ("plaza", "workshop", "dm", "profile", "live"):
            return None
        tid = str(target_id or "").strip()[:48]
        tauth = str(target_author or "").strip()[:32]
        rsn = str(reason or "").strip()[:120] or "inappropriate"
        rep = str(reporter or "guest").strip()[:32]
        snip = str(snippet or "").strip()[:200]
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO ugc_reports (id, target_type, target_id, target_author, reason, reporter, snippet, status, created_at) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)",
                    (rid, tt, tid, tauth, rsn, rep, snip, now),
                )
        return {"id": rid, "targetType": tt, "targetId": tid, "targetAuthor": tauth, "reason": rsn, "status": "open", "createdAt": now}

    def list_ugc_reports(self, status="open", limit=60):
        lim = max(1, min(100, int(limit or 60)))
        with DB_LOCK:
            with self._connect() as conn:
                if status in ("open", "resolved", "dismissed"):
                    rows = conn.execute(
                        "SELECT * FROM ugc_reports WHERE status = ? ORDER BY created_at DESC LIMIT ?",
                        (status, lim),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        "SELECT * FROM ugc_reports ORDER BY created_at DESC LIMIT ?",
                        (lim,),
                    ).fetchall()
        return [dict(r) for r in rows]

    def resolve_ugc_report(self, report_id, new_status="resolved"):
        st = "dismissed" if new_status == "dismissed" else "resolved"
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                row = conn.execute("SELECT * FROM ugc_reports WHERE id = ?", (str(report_id),)).fetchone()
                if not row:
                    return None
                conn.execute("UPDATE ugc_reports SET status = ?, resolved_at = ? WHERE id = ?", (st, now, str(report_id)))
                return dict(row)

    def delete_workshop_level(self, level_id):
        with DB_LOCK:
            with self._connect() as conn:
                cur = conn.execute("DELETE FROM workshop_levels WHERE id = ?", (str(level_id or "").strip()[:32],))
                return cur.rowcount > 0

    def set_user_block(self, blocker_key, blocked_key, blocked=True):
        bk = str(blocker_key or "").strip().lower()[:32]
        tk = str(blocked_key or "").strip().lower()[:32]
        if not bk or not tk or bk == tk:
            return False
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                if blocked:
                    conn.execute(
                        "INSERT OR REPLACE INTO user_blocks (blocker_key, blocked_key, created_at) VALUES (?, ?, ?)",
                        (bk, tk, now),
                    )
                else:
                    conn.execute("DELETE FROM user_blocks WHERE blocker_key = ? AND blocked_key = ?", (bk, tk))
        return True

    def list_blocked_users(self, blocker_key):
        bk = str(blocker_key or "").strip().lower()[:32]
        if not bk:
            return []
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT blocked_key FROM user_blocks WHERE blocker_key = ? ORDER BY created_at DESC LIMIT 100",
                    (bk,),
                ).fetchall()
        return [str(r["blocked_key"]) for r in rows]

    def is_blocked_between(self, user_a, user_b):
        ka = str(user_a or "").strip().lower()[:32]
        kb = str(user_b or "").strip().lower()[:32]
        if not ka or not kb:
            return False
        with DB_LOCK:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT 1 FROM user_blocks WHERE (blocker_key = ? AND blocked_key = ?) OR (blocker_key = ? AND blocked_key = ?) LIMIT 1",
                    (ka, kb, kb, ka),
                ).fetchone()
        return row is not None

    def delete_user_blocks(self, user_key):
        uk = str(user_key or "").strip().lower()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute("DELETE FROM user_blocks WHERE blocker_key = ? OR blocked_key = ?", (uk, uk))

    def rename_user_blocks(self, old_key, new_key):
        ok = str(old_key or "").strip().lower()[:32]
        nk = str(new_key or "").strip().lower()[:32]
        if not ok or not nk or ok == nk:
            return
        with DB_LOCK:
            with self._connect() as conn:
                rows_out = conn.execute(
                    "SELECT blocked_key, created_at FROM user_blocks WHERE blocker_key = ?", (ok,)
                ).fetchall()
                rows_in = conn.execute(
                    "SELECT blocker_key, created_at FROM user_blocks WHERE blocked_key = ?", (ok,)
                ).fetchall()
                conn.execute("DELETE FROM user_blocks WHERE blocker_key = ? OR blocked_key = ?", (ok, ok))
                for r in rows_out:
                    tk = str(r["blocked_key"])
                    if tk != nk:
                        conn.execute(
                            "INSERT OR IGNORE INTO user_blocks(blocker_key, blocked_key, created_at) VALUES(?,?,?)",
                            (nk, tk, int(r["created_at"] or 0)),
                        )
                for r in rows_in:
                    bk = str(r["blocker_key"])
                    if bk != nk:
                        conn.execute(
                            "INSERT OR IGNORE INTO user_blocks(blocker_key, blocked_key, created_at) VALUES(?,?,?)",
                            (bk, nk, int(r["created_at"] or 0)),
                        )

    def link_identity(self, provider, subject, user_key, email="", display_name="", verified=0):
        prov = str(provider or "").strip().lower()[:24]
        subj = str(subject or "").strip().lower()[:160] if prov in ("email", "phone") else str(subject or "").strip()[:160]
        uk = str(user_key or "").strip().lower()[:32]
        em = str(email or "").strip().lower()[:160]
        dn = str(display_name or "").strip()[:64]
        ver = 1 if verified else 0
        if not prov or not subj or not uk:
            return False, "身份参数不完整"
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                existing = conn.execute(
                    "SELECT user_key, verified, created_at FROM auth_identities WHERE provider = ? AND subject = ?",
                    (prov, subj),
                ).fetchone()
                if existing and str(existing["user_key"]) != uk:
                    return False, "该登录方式已绑定到其他账号"
                # One email / google / apple slot per account: replace prior binding of same provider for this user
                if not existing:
                    conn.execute(
                        "DELETE FROM auth_identities WHERE provider = ? AND user_key = ?",
                        (prov, uk),
                    )
                    conn.execute(
                        "INSERT INTO auth_identities (provider, subject, user_key, email, display_name, verified, created_at, updated_at) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                        (prov, subj, uk, em, dn, ver, now, now),
                    )
                else:
                    merged_ver = 1 if (ver or int(existing["verified"] or 0)) else 0
                    conn.execute(
                        "UPDATE auth_identities SET email = ?, display_name = ?, verified = ?, updated_at = ? "
                        "WHERE provider = ? AND subject = ?",
                        (em or "", dn or "", merged_ver, now, prov, subj),
                    )
        return True, ""

    def find_identity(self, provider, subject):
        prov = str(provider or "").strip().lower()[:24]
        subj = str(subject or "").strip().lower()[:160] if prov in ("email", "phone") else str(subject or "").strip()[:160]
        if not prov or not subj:
            return None
        with DB_LOCK:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT provider, subject, user_key, email, display_name, verified, created_at, updated_at "
                    "FROM auth_identities WHERE provider = ? AND subject = ?",
                    (prov, subj),
                ).fetchone()
        if not row:
            return None
        return {
            "provider": str(row["provider"]),
            "subject": str(row["subject"]),
            "user_key": str(row["user_key"]),
            "email": str(row["email"] or ""),
            "displayName": str(row["display_name"] or ""),
            "verified": bool(row["verified"]),
            "createdAt": int(row["created_at"] or 0),
            "updatedAt": int(row["updated_at"] or 0),
        }

    def list_user_identities(self, user_key):
        uk = str(user_key or "").strip().lower()[:32]
        if not uk:
            return []
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT provider, subject, email, display_name, verified, created_at, updated_at "
                    "FROM auth_identities WHERE user_key = ? ORDER BY created_at ASC",
                    (uk,),
                ).fetchall()
        out = []
        for r in rows:
            prov = str(r["provider"])
            em = str(r["email"] or (r["subject"] if prov == "email" else ""))
            out.append({
                "provider": prov,
                "email": em,
                "displayName": str(r["display_name"] or ""),
                "verified": bool(r["verified"]),
                "createdAt": int(r["created_at"] or 0),
                "updatedAt": int(r["updated_at"] or 0),
            })
        return out

    def unlink_identity(self, provider, user_key):
        prov = str(provider or "").strip().lower()[:24]
        uk = str(user_key or "").strip().lower()[:32]
        if not prov or not uk:
            return False
        with DB_LOCK:
            with self._connect() as conn:
                cur = conn.execute(
                    "DELETE FROM auth_identities WHERE provider = ? AND user_key = ?",
                    (prov, uk),
                )
                return cur.rowcount > 0

    def rename_identity_user(self, old_key, new_key):
        ok = str(old_key or "").strip().lower()[:32]
        nk = str(new_key or "").strip().lower()[:32]
        if not ok or not nk or ok == nk:
            return
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute("UPDATE auth_identities SET user_key = ? WHERE user_key = ?", (nk, ok))

    def delete_user_identities(self, user_key):
        uk = str(user_key or "").strip().lower()[:32]
        if not uk:
            return
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute("DELETE FROM auth_identities WHERE user_key = ?", (uk,))

    def store_email_otp(self, email, purpose, code_hash, salt, ttl_seconds=600, cooldown_seconds=45, ip=""):
        em = str(email or "").strip().lower()[:160]
        pur = str(purpose or "login").strip().lower()[:16]
        now = int(time.time())
        ttl = max(60, min(1800, int(ttl_seconds or 600)))
        cd = max(0, int(cooldown_seconds or 0))
        with DB_LOCK:
            with self._connect() as conn:
                existing = conn.execute(
                    "SELECT created_at, expires_at FROM auth_email_otps WHERE email = ? AND purpose = ?",
                    (em, pur),
                ).fetchone()
                if existing and cd > 0:
                    elapsed = now - int(existing["created_at"] or 0)
                    if elapsed < cd:
                        return False, cd - elapsed
                conn.execute(
                    "INSERT OR REPLACE INTO auth_email_otps "
                    "(email, purpose, code_hash, salt, attempts, max_attempts, expires_at, created_at, ip) "
                    "VALUES (?, ?, ?, ?, 0, 5, ?, ?, ?)",
                    (em, pur, str(code_hash), str(salt), now + ttl, now, str(ip or "")[:64]),
                )
        return True, 0

    def get_email_otp(self, email, purpose):
        em = str(email or "").strip().lower()[:160]
        pur = str(purpose or "login").strip().lower()[:16]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT email, purpose, code_hash, salt, attempts, max_attempts, expires_at, created_at "
                    "FROM auth_email_otps WHERE email = ? AND purpose = ?",
                    (em, pur),
                ).fetchone()
                if not row:
                    return None
                if int(row["expires_at"] or 0) < now:
                    conn.execute("DELETE FROM auth_email_otps WHERE email = ? AND purpose = ?", (em, pur))
                    return None
                return dict(row)

    def increment_email_otp_attempts(self, email, purpose):
        em = str(email or "").strip().lower()[:160]
        pur = str(purpose or "login").strip().lower()[:16]
        with DB_LOCK:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT attempts, max_attempts FROM auth_email_otps WHERE email = ? AND purpose = ?",
                    (em, pur),
                ).fetchone()
                if not row:
                    return 0, True
                nxt = int(row["attempts"] or 0) + 1
                mx = max(1, int(row["max_attempts"] or 5))
                if nxt >= mx:
                    conn.execute("DELETE FROM auth_email_otps WHERE email = ? AND purpose = ?", (em, pur))
                    return nxt, True
                conn.execute(
                    "UPDATE auth_email_otps SET attempts = ? WHERE email = ? AND purpose = ?",
                    (nxt, em, pur),
                )
                return nxt, False

    def consume_email_otp(self, email, purpose):
        em = str(email or "").strip().lower()[:160]
        pur = str(purpose or "login").strip().lower()[:16]
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute("DELETE FROM auth_email_otps WHERE email = ? AND purpose = ?", (em, pur))

    def record_client_error(self, message, source="", line_no=0, col_no=0, ua=""):
        now = int(time.time())
        msg = str(message or "").strip()[:400]
        if not msg:
            return False
        src = str(source or "").strip()[:200]
        ua_s = str(ua or "").strip()[:160]
        try:
            ln = max(0, int(line_no or 0))
            cn = max(0, int(col_no or 0))
        except (TypeError, ValueError):
            ln, cn = 0, 0
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO client_errors (message, source, line_no, col_no, ua, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (msg, src, ln, cn, ua_s, now),
                )
        return True

    @staticmethod
    def sanitize_workshop_rules(raw_rules):
        if not isinstance(raw_rules, dict):
            return {}
        out = {}
        for bk in ("fibonacci", "comboFreeSpawn", "gravity", "wildInterval", "mirror", "itemsEnabled"):
            if raw_rules.get(bk) is True:
                out[bk] = True
        mr = str(raw_rules.get("mergeRule") or "").strip().lower()
        if mr in ("standard", "fibonacci", "powers3", "wildcard"):
            out["mergeRule"] = mr
            if mr == "fibonacci":
                out["fibonacci"] = True
        pe = str(raw_rules.get("periodicEvent") or "").strip().lower()
        if pe in ("none", "gravity", "blackhole", "ice", "gold", "fever"):
            out["periodicEvent"] = pe
            if pe == "gravity":
                out["gravity"] = True
        try:
            ei = int(raw_rules.get("eventInterval") or 0)
            if 2 <= ei <= 20:
                out["eventInterval"] = ei
        except (TypeError, ValueError):
            pass
        try:
            sm = float(raw_rules.get("scoreMult") or 0)
            if 0.5 <= sm <= 3.0 and abs(sm - 1.0) > 1e-6:
                out["scoreMult"] = round(sm, 2)
        except (TypeError, ValueError):
            pass
        try:
            mm = int(raw_rules.get("maxMoves") or 0)
            if 10 <= mm <= 500:
                out["maxMoves"] = mm
        except (TypeError, ValueError):
            pass
        try:
            tl = int(raw_rules.get("timeLimitSec") or 0)
            if 30 <= tl <= 600:
                out["timeLimitSec"] = tl
        except (TypeError, ValueError):
            pass
        bm = raw_rules.get("boardMask")
        if isinstance(bm, list) and 3 <= len(bm) <= 6 and all(isinstance(r, list) and len(r) == len(bm) for r in bm):
            out["boardMask"] = [[1 if cell else 0 for cell in r] for r in bm]
        return out

    def create_workshop_level(self, author, title, board_size, spawn4_prob, goal_tile, matrix, rules=None, category="puzzle", tags=None, parent_id="", featured=0):
        lvl_id = "ws_" + uuid.uuid4().hex[:10]
        now = int(time.time())
        clean_author = str(author or "").strip()[:16] or "匿名创作者"
        clean_title = str(title or "").strip()[:28] or "未命名关卡"
        n = max(3, min(6, int(board_size or 4)))
        prob4 = max(0.0, min(0.5, float(spawn4_prob if spawn4_prob is not None else 0.1)))
        goal = max(16, min(65536, int(goal_tile or 2048)))
        mat_json = json.dumps(matrix, separators=(",", ":"))
        clean_rules = self.sanitize_workshop_rules(rules)
        rules_json = json.dumps(clean_rules, separators=(",", ":"))
        cat = str(category or "puzzle").strip().lower()[:20]
        if cat not in ("puzzle", "ruleset", "speed", "endgame", "creative", "template"):
            cat = "puzzle"
        clean_tags = []
        if isinstance(tags, list):
            for t in tags[:6]:
                ts = str(t or "").strip()[:14]
                if ts and ts not in clean_tags:
                    clean_tags.append(ts)
        tags_json = json.dumps(clean_tags, ensure_ascii=False, separators=(",", ":"))
        pid = str(parent_id or "").strip()[:32]
        feat = 1 if featured else 0
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    """
                    INSERT INTO workshop_levels
                    (id, author, title, board_size, spawn4_prob, goal_tile, matrix_json, rules_json, plays, clears, created_at, category, tags_json, version, parent_id, rating_sum, rating_count, featured, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 1, ?, 0, 0, ?, ?)
                    """,
                    (lvl_id, clean_author, clean_title, n, prob4, goal, mat_json, rules_json, now, cat, tags_json, pid, feat, now),
                )
        return {
            "id": lvl_id,
            "author": clean_author,
            "title": clean_title,
            "boardSize": n,
            "spawn4Prob": prob4,
            "goalTile": goal,
            "matrix": matrix,
            "rules": clean_rules,
            "category": cat,
            "tags": clean_tags,
            "version": 1,
            "parentId": pid,
            "avgRating": 0.0,
            "ratingCount": 0,
            "featured": bool(feat),
            "plays": 0,
            "clears": 0,
            "likes": 0,
            "createdAt": now,
            "updatedAt": now,
        }

    def list_workshop_levels(self, limit=40, sort="new", category="", tag="", author="", bookmarked_by=""):
        lim = max(1, min(100, int(limit or 40)))
        where = []
        params = []
        if category and category not in ("all", ""):
            where.append("w.category = ?")
            params.append(str(category).strip().lower()[:20])
        if author:
            where.append("LOWER(w.author) = ?")
            params.append(str(author).strip().lower()[:24])
        if sort == "featured":
            where.append("w.featured = 1")
        join_sql = ""
        if bookmarked_by:
            join_sql = "INNER JOIN workshop_bookmarks b ON b.level_id = w.id AND b.user_key = ?"
            params.insert(0, str(bookmarked_by).strip().lower()[:32])
        where_sql = ("WHERE " + " AND ".join(where)) if where else ""
        if sort == "hot":
            order_sql = "w.likes DESC, w.plays DESC, w.created_at DESC"
        elif sort == "top_rated":
            order_sql = "(CASE WHEN w.rating_count > 0 THEN CAST(w.rating_sum AS REAL)/w.rating_count ELSE 0 END) DESC, w.rating_count DESC, w.likes DESC"
        else:
            order_sql = "w.created_at DESC"
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    f"SELECT w.id, w.author, w.title, w.board_size, w.spawn4_prob, w.goal_tile, w.matrix_json, w.rules_json, "
                    f"w.plays, w.clears, w.likes, w.created_at, w.category, w.tags_json, w.version, w.parent_id, "
                    f"w.rating_sum, w.rating_count, w.featured, w.updated_at "
                    f"FROM workshop_levels w {join_sql} {where_sql} ORDER BY {order_sql} LIMIT ?",
                    tuple(params) + (lim,),
                ).fetchall()
        out = []
        tag_filter = str(tag or "").strip().lower()
        for r in rows:
            try:
                mat = json.loads(r["matrix_json"])
            except Exception:
                continue
            try:
                rules_raw = json.loads(r["rules_json"] or "{}")
            except Exception:
                rules_raw = {}
            try:
                tags_list = json.loads(r["tags_json"] or "[]")
                if not isinstance(tags_list, list):
                    tags_list = []
            except Exception:
                tags_list = []
            if tag_filter and not any(str(t).lower() == tag_filter for t in tags_list):
                continue
            rc = int(r["rating_count"] or 0)
            rs = int(r["rating_sum"] or 0)
            out.append({
                "id": r["id"],
                "author": r["author"],
                "title": r["title"],
                "boardSize": r["board_size"],
                "spawn4Prob": r["spawn4_prob"],
                "goalTile": r["goal_tile"],
                "matrix": mat,
                "rules": self.sanitize_workshop_rules(rules_raw),
                "category": str(r["category"] or "puzzle"),
                "tags": tags_list,
                "version": int(r["version"] or 1),
                "parentId": str(r["parent_id"] or ""),
                "avgRating": round(rs / rc, 1) if rc > 0 else 0.0,
                "ratingCount": rc,
                "featured": bool(r["featured"]),
                "plays": r["plays"],
                "clears": r["clears"],
                "likes": r["likes"],
                "createdAt": r["created_at"],
                "updatedAt": int(r["updated_at"] or r["created_at"] or 0),
            })
        return out

    def update_workshop_level(self, level_id, author_key, title=None, matrix=None, rules=None, spawn4_prob=None, goal_tile=None, category=None, tags=None):
        lid = str(level_id or "").strip()[:32]
        ak = str(author_key or "").strip().lower()[:32]
        if not lid or not ak:
            return False, "参数无效"
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                row = conn.execute("SELECT author, version FROM workshop_levels WHERE id = ?", (lid,)).fetchone()
                if not row:
                    return False, "关卡不存在"
                if str(row["author"] or "").strip().lower() != ak:
                    return False, "仅原作者可更新版本"
                sets = ["version = version + 1", "updated_at = ?"]
                vals = [now]
                if title is not None and str(title).strip():
                    sets.append("title = ?")
                    vals.append(str(title).strip()[:28])
                if matrix is not None:
                    sets.append("matrix_json = ?")
                    vals.append(json.dumps(matrix, separators=(",", ":")))
                    sets.append("board_size = ?")
                    vals.append(max(3, min(6, len(matrix))))
                if rules is not None:
                    sets.append("rules_json = ?")
                    vals.append(json.dumps(self.sanitize_workshop_rules(rules), separators=(",", ":")))
                if spawn4_prob is not None:
                    sets.append("spawn4_prob = ?")
                    vals.append(max(0.0, min(0.5, float(spawn4_prob))))
                if goal_tile is not None:
                    sets.append("goal_tile = ?")
                    vals.append(max(16, min(65536, int(goal_tile))))
                if category is not None:
                    sets.append("category = ?")
                    vals.append(str(category).strip().lower()[:20] or "puzzle")
                if isinstance(tags, list):
                    clean_tags = [str(t).strip()[:14] for t in tags[:6] if str(t).strip()]
                    sets.append("tags_json = ?")
                    vals.append(json.dumps(clean_tags, ensure_ascii=False, separators=(",", ":")))
                vals.append(lid)
                conn.execute(f"UPDATE workshop_levels SET {', '.join(sets)} WHERE id = ?", tuple(vals))
                new_ver = int(row["version"] or 1) + 1
        return True, new_ver

    def rate_workshop_level(self, level_id, user_key, user_name, rating, comment=""):
        lid = str(level_id or "").strip()[:32]
        uk = str(user_key or "").strip().lower()[:32]
        un = str(user_name or "").strip()[:24] or uk
        rt = max(1, min(5, int(rating or 5)))
        cm = str(comment or "").strip()[:200]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                if not conn.execute("SELECT 1 FROM workshop_levels WHERE id = ?", (lid,)).fetchone():
                    return False, "关卡不存在", {}
                conn.execute(
                    "INSERT INTO workshop_reviews (level_id, user_key, user_name, rating, comment, created_at) VALUES (?,?,?,?,?,?) "
                    "ON CONFLICT(level_id, user_key) DO UPDATE SET rating=excluded.rating, comment=excluded.comment, user_name=excluded.user_name, created_at=excluded.created_at",
                    (lid, uk, un, rt, cm, now),
                )
                agg = conn.execute("SELECT COALESCE(SUM(rating),0) AS s, COUNT(*) AS c FROM workshop_reviews WHERE level_id = ?", (lid,)).fetchone()
                rs, rc = int(agg["s"] or 0), int(agg["c"] or 0)
                conn.execute("UPDATE workshop_levels SET rating_sum = ?, rating_count = ? WHERE id = ?", (rs, rc, lid))
                reviews = conn.execute(
                    "SELECT user_name, rating, comment, created_at FROM workshop_reviews WHERE level_id = ? ORDER BY created_at DESC LIMIT 20",
                    (lid,),
                ).fetchall()
        return True, "", {
            "avgRating": round(rs / rc, 1) if rc > 0 else 0.0,
            "ratingCount": rc,
            "reviews": [{"user": str(r["user_name"]), "rating": int(r["rating"]), "comment": str(r["comment"]), "createdAt": int(r["created_at"])} for r in reviews],
        }

    def list_workshop_reviews(self, level_id, limit=20):
        lid = str(level_id or "").strip()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT user_name, rating, comment, created_at FROM workshop_reviews WHERE level_id = ? ORDER BY created_at DESC LIMIT ?",
                    (lid, max(1, min(50, int(limit or 20)))),
                ).fetchall()
        return [{"user": str(r["user_name"]), "rating": int(r["rating"]), "comment": str(r["comment"]), "createdAt": int(r["created_at"])} for r in rows]

    def toggle_workshop_bookmark(self, user_key, level_id):
        uk = str(user_key or "").strip().lower()[:32]
        lid = str(level_id or "").strip()[:32]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                exists = conn.execute("SELECT 1 FROM workshop_bookmarks WHERE user_key = ? AND level_id = ?", (uk, lid)).fetchone()
                if exists:
                    conn.execute("DELETE FROM workshop_bookmarks WHERE user_key = ? AND level_id = ?", (uk, lid))
                    return False
                conn.execute("INSERT OR IGNORE INTO workshop_bookmarks (user_key, level_id, created_at) VALUES (?,?,?)", (uk, lid, now))
                return True

    def list_user_bookmark_ids(self, user_key):
        uk = str(user_key or "").strip().lower()[:32]
        if not uk:
            return []
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT level_id FROM workshop_bookmarks WHERE user_key = ?", (uk,)).fetchall()
        return [str(r["level_id"]) for r in rows]

    def like_workshop_level(self, level_id):
        lid = str(level_id or "").strip()[:32]
        if not lid:
            return False, 0
        with DB_LOCK:
            with self._connect() as conn:
                cur = conn.execute("UPDATE workshop_levels SET likes = likes + 1 WHERE id = ?", (lid,))
                if cur.rowcount <= 0:
                    return False, 0
                row = conn.execute("SELECT likes FROM workshop_levels WHERE id = ?", (lid,)).fetchone()
                return True, int(row["likes"]) if row else 0

    def increment_workshop_stat(self, level_id, cleared=False):
        lid = str(level_id or "").strip()[:32]
        if not lid:
            return False
        with DB_LOCK:
            with self._connect() as conn:
                if cleared:
                    cur = conn.execute("UPDATE workshop_levels SET clears = clears + 1 WHERE id = ?", (lid,))
                else:
                    cur = conn.execute("UPDATE workshop_levels SET plays = plays + 1 WHERE id = ?", (lid,))
                return cur.rowcount > 0

    def get_admin_analytics_summary(self, days=30, env_filter="all"):
        since = int(time.time()) - max(1, int(days or 30)) * 86400
        ef = str(env_filter or "all").strip().lower()
        if ef not in ("all", "prod", "dev"):
            ef = "all"
        env_clause = "" if ef == "all" else " AND env = ?"
        base_params = (since,) if ef == "all" else (since, ef)
        with DB_LOCK:
            with self._connect() as conn:
                env_rows = conn.execute(
                    "SELECT env, COUNT(*) AS c FROM telemetry_events WHERE created_at >= ? GROUP BY env",
                    (since,),
                ).fetchall()
                env_breakdown = {"prod": 0, "dev": 0}
                for er in env_rows:
                    ek = str(er["env"] or "prod").lower()
                    env_breakdown[ek] = env_breakdown.get(ek, 0) + int(er["c"] or 0)

                total_events = conn.execute(
                    f"SELECT COUNT(*) AS c FROM telemetry_events WHERE created_at >= ?{env_clause}", base_params
                ).fetchone()["c"]
                unique_sessions = conn.execute(
                    f"SELECT COUNT(DISTINCT session_id) AS c FROM telemetry_events WHERE created_at >= ?{env_clause} AND session_id != ''",
                    base_params,
                ).fetchone()["c"]

                # 1. Mode usage
                mode_rows = conn.execute(
                    f"SELECT category, COUNT(*) AS cnt FROM telemetry_events "
                    f"WHERE event_type = 'mode_start' AND created_at >= ?{env_clause} GROUP BY category ORDER BY cnt DESC",
                    base_params,
                ).fetchall()
                total_modes = sum(r["cnt"] for r in mode_rows)
                mode_usage = [
                    {
                        "mode": r["category"] or "unknown",
                        "count": r["cnt"],
                        "ratePct": round((r["cnt"] / total_modes) * 100, 1) if total_modes else 0.0,
                    }
                    for r in mode_rows
                ]

                # 2. Challenge completion rate
                ch_starts = conn.execute(
                    f"SELECT COUNT(*) AS c FROM telemetry_events WHERE event_type = 'challenge_start' AND created_at >= ?{env_clause}",
                    base_params,
                ).fetchone()["c"]
                ch_done = conn.execute(
                    f"SELECT COUNT(*) AS c FROM telemetry_events WHERE event_type = 'challenge_complete' AND created_at >= ?{env_clause}",
                    base_params,
                ).fetchone()["c"]
                challenge_rate = round((ch_done / ch_starts) * 100, 1) if ch_starts else 0.0

                # 3. Share rate & channel conversion
                share_opens = conn.execute(
                    f"SELECT COUNT(*) AS c FROM telemetry_events WHERE event_type = 'share_open' AND created_at >= ?{env_clause}",
                    base_params,
                ).fetchone()["c"]
                share_actions = conn.execute(
                    f"SELECT category, COUNT(*) AS cnt FROM telemetry_events "
                    f"WHERE event_type = 'share_action' AND created_at >= ?{env_clause} GROUP BY category ORDER BY cnt DESC",
                    base_params,
                ).fetchall()
                share_visits = conn.execute(
                    f"SELECT category, COUNT(*) AS cnt FROM telemetry_events "
                    f"WHERE event_type = 'share_visit' AND created_at >= ?{env_clause} GROUP BY category ORDER BY cnt DESC",
                    base_params,
                ).fetchall()
                total_share_actions = sum(r["cnt"] for r in share_actions)
                share_visit_map = {r["category"]: r["cnt"] for r in share_visits}
                share_channels = [
                    {
                        "channel": r["category"] or "direct",
                        "shares": r["cnt"],
                        "visits": share_visit_map.get(r["category"], 0),
                        "conversionPct": round((share_visit_map.get(r["category"], 0) / r["cnt"]) * 100, 1) if r["cnt"] else 0.0,
                    }
                    for r in share_actions
                ]
                share_rate = round((total_share_actions / unique_sessions) * 100, 1) if unique_sessions else 0.0

                # 4. Friend invite conversion
                invite_sent = conn.execute(
                    f"SELECT COUNT(*) AS c FROM telemetry_events WHERE event_type = 'friend_invite_sent' AND created_at >= ?{env_clause}",
                    base_params,
                ).fetchone()["c"]
                invite_conv = conn.execute(
                    f"SELECT COUNT(*) AS c FROM telemetry_events WHERE event_type = 'friend_invite_visit' AND created_at >= ?{env_clause}",
                    base_params,
                ).fetchone()["c"]
                invite_rate = round((invite_conv / invite_sent) * 100, 1) if invite_sent else 0.0

                # 5. User exit locations
                exit_rows = conn.execute(
                    f"SELECT category, label, COUNT(*) AS cnt FROM telemetry_events "
                    f"WHERE event_type = 'page_exit' AND created_at >= ?{env_clause} GROUP BY category, label ORDER BY cnt DESC LIMIT 15",
                    base_params,
                ).fetchall()
                total_exits = sum(r["cnt"] for r in exit_rows)
                exit_locations = [
                    {
                        "location": f"{r['category'] or 'unknown'} / {r['label'] or '-'}",
                        "count": r["cnt"],
                        "ratePct": round((r["cnt"] / total_exits) * 100, 1) if total_exits else 0.0,
                    }
                    for r in exit_rows
                ]

                # 6. Feature usage
                feat_rows = conn.execute(
                    f"SELECT category, COUNT(*) AS cnt, COUNT(DISTINCT session_id) AS u_sess FROM telemetry_events "
                    f"WHERE event_type = 'feature_use' AND created_at >= ?{env_clause} GROUP BY category ORDER BY cnt DESC",
                    base_params,
                ).fetchall()
                feature_usage = [
                    {
                        "feature": r["category"] or "other",
                        "count": r["cnt"],
                        "sessionRatePct": round((r["u_sess"] / unique_sessions) * 100, 1) if unique_sessions else 0.0,
                    }
                    for r in feat_rows
                ]

                # 7. Performance metrics
                perf_rows = conn.execute(
                    f"SELECT category, AVG(value_num) AS avg_v, MAX(value_num) AS max_v, COUNT(*) AS cnt "
                    f"FROM telemetry_events WHERE event_type = 'perf_metric' AND created_at >= ?{env_clause} GROUP BY category",
                    base_params,
                ).fetchall()
                performance = [
                    {
                        "metric": r["category"],
                        "avg": round(r["avg_v"] or 0, 1),
                        "max": round(r["max_v"] or 0, 1),
                        "samples": r["cnt"],
                    }
                    for r in perf_rows
                ]

                # 8. Client errors
                err_total = conn.execute(
                    "SELECT COUNT(*) AS c FROM client_errors WHERE created_at >= ?", (since,)
                ).fetchone()["c"]
                recent_errs = conn.execute(
                    "SELECT message, source, line_no, col_no, created_at FROM client_errors "
                    "WHERE created_at >= ? ORDER BY created_at DESC LIMIT 20",
                    (since,),
                ).fetchall()
                errors = [
                    {
                        "message": r["message"],
                        "source": r["source"],
                        "line": r["line_no"],
                        "col": r["col_no"],
                        "createdAt": r["created_at"],
                    }
                    for r in recent_errs
                ]

                workshop_count = conn.execute("SELECT COUNT(*) AS c FROM workshop_levels").fetchone()["c"]

        return {
            "windowDays": days,
            "envFilter": ef,
            "envBreakdown": env_breakdown,
            "totalEvents": total_events,
            "uniqueSessions": unique_sessions,
            "modeUsage": mode_usage,
            "challengeCompletion": {
                "starts": ch_starts,
                "completions": ch_done,
                "ratePct": challenge_rate,
            },
            "shareStats": {
                "opens": share_opens,
                "totalActions": total_share_actions,
                "shareRatePct": share_rate,
                "channels": share_channels,
            },
            "inviteStats": {
                "sent": invite_sent,
                "visits": invite_conv,
                "conversionPct": invite_rate,
            },
            "exitLocations": exit_locations,
            "featureUsage": feature_usage,
            "performance": performance,
            "errors": {
                "total": err_total,
                "recent": errors,
            },
            "workshopCount": workshop_count,
        }

    # ---------- Cross-Device Cloud Save Slots (6-Slot Pro Saves) ----------
    @staticmethod
    def sanitize_save_snapshot(raw):
        if not isinstance(raw, dict):
            return None
        mat = raw.get("matrix")
        if not isinstance(mat, list) or not (3 <= len(mat) <= 6):
            return None
        n = len(mat)
        clean_mat = []
        for row in mat:
            if not isinstance(row, list) or len(row) != n:
                return None
            clean_row = []
            for cell in row:
                try:
                    v = int(cell)
                except (TypeError, ValueError):
                    return None
                if v not in (-3, -2, -1, 0) and not (1 <= v <= 1048576):
                    return None
                clean_row.append(v)
            clean_mat.append(clean_row)

        def _safe_int(val, default=0, lo=0, hi=1000000000):
            try:
                x = int(val)
            except (TypeError, ValueError):
                return default
            return max(lo, min(hi, x))

        try:
            prob4 = max(0.0, min(0.5, float(raw.get("spawn4Prob", 0.1))))
        except (TypeError, ValueError):
            prob4 = 0.1

        valid_modes = {
            "normal", "ranked", "speeddeath", "master", "obstacle", "endgame", "custom",
            "roguelike", "items", "gravity", "goal", "fibonacci", "fog", "fever", "mirror",
            "icemelt", "blackhole", "chainsurge", "goldenrush", "quantum", "magnet", "wildcard",
        }
        gmode = str(raw.get("gameMode", "normal")).strip().lower()
        if gmode not in valid_modes:
            gmode = "normal"

        dir_counts = raw.get("dirCounts")
        if isinstance(dir_counts, list) and len(dir_counts) == 4:
            dir_counts = [_safe_int(x, 0, 0, 1000000) for x in dir_counts]
        else:
            dir_counts = [0, 0, 0, 0]

        mode_state = raw.get("modeState")
        if not isinstance(mode_state, dict) or len(json.dumps(mode_state, ensure_ascii=False)) > 8192:
            mode_state = None
        elif isinstance(mode_state.get("customRules"), dict):
            mode_state = dict(mode_state)
            mode_state["customRules"] = GameDatabase.sanitize_workshop_rules(mode_state.get("customRules"))

        tile_meta = raw.get("tileMeta")
        if not isinstance(tile_meta, list) or len(tile_meta) != n or len(json.dumps(tile_meta)) > 4096:
            tile_meta = None

        duel_sp4 = raw.get("duelSpawn4Override")
        try:
            duel_sp4_clean = max(0.0, min(0.5, float(duel_sp4))) if duel_sp4 is not None else None
        except (TypeError, ValueError):
            duel_sp4_clean = None

        return {
            "boardSize": n,
            "spawn4Prob": round(prob4, 3),
            "obstacleCount": _safe_int(raw.get("obstacleCount"), 0, 0, 36),
            "puzzleGoal": _safe_int(raw.get("puzzleGoal"), 0, 0, 131072),
            "puzzleTitle": str(raw.get("puzzleTitle", "")).strip()[:40],
            "label": str(raw.get("label", "")).strip()[:28],
            "locked": bool(raw.get("locked", False)),
            "duelSeed": str(raw.get("duelSeed", "")).strip()[:80],
            "runSeed": str(raw.get("runSeed", "")).strip()[:80],
            "rngCalls": _safe_int(raw.get("rngCalls"), 0, 0, 500000),
            "spawnIndex": _safe_int(raw.get("spawnIndex"), 0, 0, 500000),
            "duelSpawn4Override": duel_sp4_clean,
            "duelChallenger": str(raw.get("duelChallenger", "")).strip()[:16],
            "duelTarget": _safe_int(raw.get("duelTarget"), 0, 0, 1000000000),
            "matrix": clean_mat,
            "tileMeta": tile_meta,
            "modeState": mode_state,
            "score": _safe_int(raw.get("score"), 0, 0, 1000000000),
            "maxTile": _safe_int(raw.get("maxTile"), 2, 1, 1048576),
            "moves": _safe_int(raw.get("moves"), 0, 0, 1000000),
            "mergeMoves": _safe_int(raw.get("mergeMoves"), 0, 0, 1000000),
            "dirCounts": dir_counts,
            "gameMode": gmode,
            "isCustomEndgame": bool(raw.get("isCustomEndgame", False)),
            "assistEnabledForRun": bool(raw.get("assistEnabledForRun", False)),
            "usedAssistThisRun": bool(raw.get("usedAssistThisRun", False)),
            "submittedThisRun": bool(raw.get("submittedThisRun", False)),
            "gameOver": bool(raw.get("gameOver", False)),
            "savedAt": str(raw.get("savedAt", "")).strip()[:32],
        }

    @classmethod
    def sanitize_cloud_slots(cls, raw_slots, max_slots=6):
        out = [None] * max_slots
        if not isinstance(raw_slots, list):
            return out
        for i in range(min(max_slots, len(raw_slots))):
            if raw_slots[i] is not None:
                out[i] = cls.sanitize_save_snapshot(raw_slots[i])
        return out

    def get_cloud_saves(self, user_key):
        uk = str(user_key or "").strip().lower()[:24]
        if not uk:
            return {"slots": [None] * 6, "updatedAt": 0}
        with DB_LOCK:
            with self._connect() as conn:
                row = conn.execute(
                    "SELECT slots_json, updated_at FROM cloud_saves WHERE user_key = ?", (uk,)
                ).fetchone()
        if not row:
            return {"slots": [None] * 6, "updatedAt": 0}
        try:
            parsed = json.loads(row["slots_json"])
        except Exception:
            parsed = [None] * 6
        return {
            "slots": self.sanitize_cloud_slots(parsed, 6),
            "updatedAt": int(row["updated_at"] or 0),
        }

    def ping(self):
        try:
            with self._connect() as conn:
                row = conn.execute("SELECT 1").fetchone()
                return bool(row and row[0] == 1)
        except Exception:
            return False

    def upsert_cloud_saves(self, user_key, raw_slots, expected_updated_at=None, force=False):
        uk = str(user_key or "").strip().lower()[:24]
        if not uk:
            return {"slots": [None] * 6, "updatedAt": 0}
        clean = self.sanitize_cloud_slots(raw_slots, 6)
        raw_json = json.dumps(clean, ensure_ascii=False)
        if len(raw_json.encode("utf-8")) > 120000:
            raise ValueError("Cloud saves payload exceeds size limit")
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                if expected_updated_at is not None and not force:
                    row = conn.execute(
                        "SELECT slots_json, updated_at FROM cloud_saves WHERE user_key = ?", (uk,)
                    ).fetchone()
                    if row:
                        cur_ts = int(row["updated_at"] or 0)
                        if cur_ts > int(expected_updated_at):
                            try:
                                cur_slots = self.sanitize_cloud_slots(json.loads(row["slots_json"]), 6)
                            except Exception:
                                cur_slots = [None] * 6
                            raise CloudSaveConflictError({"slots": cur_slots, "updatedAt": cur_ts})
                conn.execute(
                    "INSERT INTO cloud_saves(user_key, slots_json, updated_at) VALUES(?,?,?) "
                    "ON CONFLICT(user_key) DO UPDATE SET slots_json=excluded.slots_json, updated_at=excluded.updated_at",
                    (uk, raw_json, now),
                )
        return {"slots": clean, "updatedAt": now}

    def delete_cloud_saves(self, user_key):
        uk = str(user_key or "").strip().lower()[:24]
        if not uk:
            return
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute("DELETE FROM cloud_saves WHERE user_key = ?", (uk,))

    def rename_cloud_saves(self, old_key, new_key):
        ok = str(old_key or "").strip().lower()[:24]
        nk = str(new_key or "").strip().lower()[:24]
        if not ok or not nk or ok == nk:
            return
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute("DELETE FROM cloud_saves WHERE user_key = ?", (nk,))
                conn.execute("UPDATE cloud_saves SET user_key = ? WHERE user_key = ?", (nk, ok))

    # =========================================================
    # TELEGRAM BOT SETTINGS & UNIFIED ISSUE INBOX (v1.1.0+)
    # =========================================================
    def get_bot_setting(self, key, default=""):
        k = str(key or "").strip()[:64]
        if not k:
            return default
        with DB_LOCK:
            with self._connect() as conn:
                row = conn.execute("SELECT value FROM bot_settings WHERE key = ?", (k,)).fetchone()
        return str(row["value"]) if row else default

    def set_bot_setting(self, key, value):
        k = str(key or "").strip()[:64]
        if not k:
            return
        v = str(value or "").strip()[:512]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO bot_settings(key, value, updated_at) VALUES(?,?,?) "
                    "ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
                    (k, v, now),
                )

    @staticmethod
    def normalize_issue_category(raw):
        s = str(raw or "").strip().lower()
        if any(k in s for k in ("bug", "报错", "故障", "崩溃", "异常", "闪退", "缺陷", "error", "crash")):
            return "bug"
        if any(k in s for k in ("idea", "建议", "优化", "需求", "feature", "suggest")):
            return "idea"
        if any(k in s for k in ("beta", "封测", "内测", "测试", "test")):
            return "beta"
        if any(k in s for k in ("report", "举报", "违规", "申诉", "abuse")):
            return "report"
        if any(k in s for k in ("question", "咨询", "疑问", "问答", "help")):
            return "question"
        return "other"

    @staticmethod
    def _row_to_issue(row):
        iid = int(row["id"])
        created = int(row["created_at"] or 0)
        resolved = int(row["resolved_at"] or 0)
        return {
            "id": iid,
            "code": f"ISS-{iid}",
            "source": str(row["source"] or "web_feedback"),
            "category": str(row["category"] or "other"),
            "priority": str(row["priority"] or "normal"),
            "status": str(row["status"] or "open"),
            "reporter": str(row["reporter"] or "anonymous"),
            "message": str(row["message"] or ""),
            "diag": str(row["diag"] or ""),
            "tgChatId": str(row["tg_chat_id"] or ""),
            "tgMsgId": int(row["tg_msg_id"] or 0),
            "resolutionNote": str(row["resolution_note"] or ""),
            "createdAt": created,
            "createdStr": time.strftime("%Y-%m-%d %H:%M", time.localtime(created)) if created else "",
            "resolvedAt": resolved,
        }

    def create_issue(
        self,
        source,
        category,
        message,
        reporter="anonymous",
        diag="",
        tg_chat_id="",
        tg_msg_id=0,
        priority=None,
    ):
        msg = str(message or "").strip()[:1000]
        if not msg:
            return None
        cat = self.normalize_issue_category(category)
        src = str(source or "web_feedback").strip()[:24] or "web_feedback"
        rep = str(reporter or "anonymous").strip()[:64] or "anonymous"
        diag_s = str(diag or "").strip()[:240]
        prio = str(priority or ("high" if cat in ("bug", "report") else "normal")).strip().lower()
        if prio not in ("high", "normal", "low"):
            prio = "normal"
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                cur = conn.execute(
                    """
                    INSERT INTO issue_inbox(
                        source, category, priority, status, reporter, message,
                        diag, tg_chat_id, tg_msg_id, created_at
                    ) VALUES(?,?,?,?,?,?,?,?,?,?)
                    """,
                    (src, cat, prio, "open", rep, msg, diag_s, str(tg_chat_id or "")[:32], int(tg_msg_id or 0), now),
                )
                row = conn.execute("SELECT * FROM issue_inbox WHERE id = ?", (cur.lastrowid,)).fetchone()
        return self._row_to_issue(row) if row else None

    def list_issues(self, status="open", category="", limit=50):
        lim = max(1, min(200, int(limit or 50)))
        st = str(status or "open").strip().lower()
        cat = str(category or "").strip().lower()
        clauses = []
        params = []
        if st in ("open", "done", "ignored"):
            clauses.append("status = ?")
            params.append(st)
        if cat and cat != "all":
            clauses.append("category = ?")
            params.append(self.normalize_issue_category(cat) if cat not in ("bug", "idea", "beta", "report", "question", "other") else cat)
        where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        sql = f"SELECT * FROM issue_inbox {where} ORDER BY CASE WHEN priority='high' THEN 0 WHEN priority='normal' THEN 1 ELSE 2 END, created_at DESC LIMIT ?"
        params.append(lim)
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(sql, tuple(params)).fetchall()
        return [self._row_to_issue(r) for r in rows]

    def update_issue_status(self, issue_id, status, note=""):
        try:
            iid = int(str(issue_id).upper().replace("#", "").replace("ISS-", "").strip())
        except (TypeError, ValueError):
            return None
        st = str(status or "").strip().lower()
        if st not in ("open", "done", "ignored"):
            return None
        note_s = str(note or "").strip()[:240]
        res_ts = int(time.time()) if st in ("done", "ignored") else 0
        with DB_LOCK:
            with self._connect() as conn:
                cur = conn.execute(
                    "UPDATE issue_inbox SET status = ?, resolution_note = ?, resolved_at = ? WHERE id = ?",
                    (st, note_s, res_ts, iid),
                )
                if cur.rowcount <= 0:
                    return None
                row = conn.execute("SELECT * FROM issue_inbox WHERE id = ?", (iid,)).fetchone()
        return self._row_to_issue(row) if row else None

    def summarize_issues(self, since_ts=0, max_items=25):
        now = int(time.time())
        cutoff_24h = now - 86400
        since = int(since_ts or 0)
        with DB_LOCK:
            with self._connect() as conn:
                status_rows = conn.execute(
                    "SELECT status, COUNT(*) AS cnt FROM issue_inbox GROUP BY status"
                ).fetchall()
                cat_rows = conn.execute(
                    "SELECT category, COUNT(*) AS cnt FROM issue_inbox WHERE status = 'open' GROUP BY category"
                ).fetchall()
                src_rows = conn.execute(
                    "SELECT source, COUNT(*) AS cnt FROM issue_inbox WHERE status = 'open' GROUP BY source"
                ).fetchall()
                recent_open = conn.execute(
                    "SELECT COUNT(*) AS cnt FROM issue_inbox WHERE status = 'open' AND created_at >= ?",
                    (since if since > 0 else cutoff_24h,),
                ).fetchone()["cnt"]
                open_ugc = conn.execute(
                    "SELECT COUNT(*) AS cnt FROM ugc_reports WHERE status = 'open'"
                ).fetchone()["cnt"]
                recent_err = conn.execute(
                    "SELECT COUNT(*) AS cnt FROM client_errors WHERE created_at >= ?",
                    (cutoff_24h,),
                ).fetchone()["cnt"]
                open_rows = conn.execute(
                    """
                    SELECT * FROM issue_inbox
                    WHERE status = 'open'
                    ORDER BY CASE WHEN category='bug' THEN 0 WHEN category='report' THEN 1 WHEN category='beta' THEN 2 WHEN category='idea' THEN 3 ELSE 4 END,
                             created_at DESC
                    LIMIT ?
                    """,
                    (max(1, min(100, int(max_items or 25))),),
                ).fetchall()
        st_map = {str(r["status"]): int(r["cnt"]) for r in status_rows}
        cat_map = {str(r["category"]): int(r["cnt"]) for r in cat_rows}
        src_map = {str(r["source"]): int(r["cnt"]) for r in src_rows}
        return {
            "generatedAt": now,
            "generatedStr": time.strftime("%Y-%m-%d %H:%M", time.localtime(now)),
            "openCount": st_map.get("open", 0),
            "doneCount": st_map.get("done", 0),
            "ignoredCount": st_map.get("ignored", 0),
            "recentOpenCount": int(recent_open or 0),
            "openUgcReports": int(open_ugc or 0),
            "recentClientErrors24h": int(recent_err or 0),
            "byCategory": {
                "bug": cat_map.get("bug", 0),
                "idea": cat_map.get("idea", 0),
                "beta": cat_map.get("beta", 0),
                "report": cat_map.get("report", 0),
                "question": cat_map.get("question", 0),
                "other": cat_map.get("other", 0),
            },
            "bySource": src_map,
            "items": [self._row_to_issue(r) for r in open_rows],
        }

    def format_issue_summary_text(self, since_ts=0, max_items=15):
        s = self.summarize_issues(since_ts=since_ts, max_items=max_items)
        bc = s["byCategory"]
        cat_label = {
            "bug": "🐞Bug",
            "idea": "💡建议",
            "beta": "🧪封测",
            "report": "🚨举报",
            "question": "❓咨询",
            "other": "📝其他",
        }
        src_label = {
            "web_feedback": "游戏反馈",
            "tg_group": "交流群",
            "tg_dm": "Bot私聊",
            "ugc_report": "社区举报",
            "legacy_support": "旧版通道",
        }
        lines = [
            f"📊 2048 Arena 问题与反馈汇总 ({s['generatedStr']})",
            "━━━━━━━━━━━━━━",
            f"• 待处理总计：{s['openCount']}（近24h新增 {s['recentOpenCount']} · 已完成 {s['doneCount']}）",
            f"• 分类：🐞Bug {bc['bug']} | 💡建议 {bc['idea']} | 🧪封测 {bc['beta']} | 🚨举报 {bc['report']} | 📝其他 {bc['question'] + bc['other']}",
            f"• 运行监控：未结社区举报 {s['openUgcReports']} · 近24h前端报错 {s['recentClientErrors24h']}",
        ]
        if not s["items"]:
            lines.append("\n✅ 当前没有待处理的未关闭问题！")
        else:
            lines.append(f"\n📌 待处理清单（前 {len(s['items'])} 条）：")
            for it in s["items"]:
                cl = cat_label.get(it["category"], "📝其他")
                sl = src_label.get(it["source"], it["source"])
                msg_short = it["message"].replace("\n", " ")[:90]
                lines.append(f"• #{it['code']} [{cl}·{sl}] {it['reporter']}: {msg_short}")
        lines.append("\n常用指令：/done 编号 · /ignore 编号 · /export 导出升级清单")
        text = "\n".join(lines)
        return text[:3850]

    def format_issue_export_markdown(self, max_items=40):
        s = self.summarize_issues(max_items=max_items)
        bc = s["byCategory"]
        lines = [
            f"# 2048 Arena 待升级问题汇总 ({s['generatedStr']})",
            "",
            f"- 待处理总数：**{s['openCount']}**（Bug: {bc['bug']} / 封测: {bc['beta']} / 建议: {bc['idea']} / 举报: {bc['report']} / 其他: {bc['question'] + bc['other']}）",
            f"- 已完成：{s['doneCount']} | 已忽略：{s['ignoredCount']} | 近 24h 前端报错：{s['recentClientErrors24h']}",
            "",
        ]
        if not s["items"]:
            lines.append("> 当前无待处理工单。")
            return "\n".join(lines)
        for cat, title in (
            ("bug", "## 🐞 Bug 缺陷（高优修复）"),
            ("report", "## 🚨 举报与安全"),
            ("beta", "## 🧪 封测体验反馈"),
            ("idea", "## 💡 功能建议与优化"),
            ("question", "## ❓ 高频疑问（可补入 AI 客服知识库）"),
            ("other", "## 📝 其他反馈"),
        ):
            grp = [it for it in s["items"] if it["category"] == cat]
            if not grp:
                continue
            lines.append(title)
            for it in grp:
                diag_part = f" `{it['diag']}`" if it["diag"] else ""
                lines.append(f"- [ ] **#{it['code']}** ({it['source']} · {it['reporter']} · {it['createdStr']}): {it['message']}{diag_part}")
            lines.append("")
        return "\n".join(lines)

    # =========================================================
    # TOURNAMENTS, ASYNC SEED ARENA, WORLD RECORDS, MODE BOARDS,
    # SOCIAL FOLLOWS, CLUBS & SHAREABLE AI EXPERIMENTS
    # =========================================================
    def ensure_recurring_tournaments(self):
        now = int(time.time())
        iso = time.gmtime(now)
        week_tag = time.strftime("%Y-W%W", iso)
        day_tag = time.strftime("%Y-%m-%d", iso)
        month_tag = time.strftime("%Y-%m", iso)
        recurring = [
            (
                f"pub_wk_{week_tag}",
                f"每周公开同种积分赛 · {week_tag}",
                "points_cup",
                "normal",
                4,
                f"CUP-WK-{week_tag}",
                {},
                now - 3600,
                now + 7 * 86400,
            ),
            (
                f"pub_day_{day_tag}",
                f"每日极速淘汰赛（60s）· {day_tag}",
                "knockout",
                "blitz",
                4,
                f"KO-DAY-{day_tag}",
                {"timeLimitSec": 60},
                now - 3600,
                now + 86400,
            ),
            (
                f"pub_mo_{month_tag}",
                f"月度大师 5×5 公开锦标赛 · {month_tag}",
                "championship",
                "master5",
                5,
                f"CHAMP-5X5-{month_tag}",
                {},
                now - 3600,
                now + 30 * 86400,
            ),
        ]
        with DB_LOCK:
            with self._connect() as conn:
                for tid, title, fmt, mk, bsz, seed, rules, st, en in recurring:
                    conn.execute(
                        "INSERT OR IGNORE INTO tournaments "
                        "(id, title, format, mode_key, board_size, seed, rules_json, creator, invite_code, is_public, status, start_at, end_at, created_at) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, '2048 Arena', '', 1, 'active', ?, ?, ?)",
                        (tid, title, fmt, mk, bsz, seed, json.dumps(rules), st, en, now),
                    )
                conn.execute("UPDATE tournaments SET status = 'finished' WHERE status = 'active' AND end_at < ?", (now,))

    def create_tournament(self, title, creator, fmt="async_seed", mode_key="normal", board_size=4, seed="", rules=None, is_public=True, duration_hours=72):
        tid = "trn_" + uuid.uuid4().hex[:8]
        now = int(time.time())
        clean_title = str(title or "").strip()[:36] or "自定义同种锦标赛"
        clean_fmt = fmt if fmt in ("async_seed", "points_cup", "knockout", "championship") else "async_seed"
        clean_mode = str(mode_key or "normal").strip()[:24]
        n = max(3, min(6, int(board_size or 4)))
        clean_seed = str(seed or "").strip()[:40] or f"TRN-{uuid.uuid4().hex[:6].upper()}"
        inv = "" if is_public else uuid.uuid4().hex[:6].upper()
        hrs = max(1, min(720, int(duration_hours or 72)))
        clean_rules = self.sanitize_workshop_rules(rules or {})
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO tournaments "
                    "(id, title, format, mode_key, board_size, seed, rules_json, creator, invite_code, is_public, status, start_at, end_at, created_at) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)",
                    (tid, clean_title, clean_fmt, clean_mode, n, clean_seed, json.dumps(clean_rules), str(creator or "Player")[:16], inv, 1 if is_public else 0, now, now + hrs * 3600, now),
                )
        return self.get_tournament(tid)

    def _hydrate_tournament_row(self, conn, r):
        entries = conn.execute(
            "SELECT player_key, player_name, avatar, score, max_tile, moves, duration_sec, attempts, updated_at "
            "FROM tournament_entries WHERE tournament_id = ? ORDER BY score DESC, max_tile DESC, moves ASC LIMIT 50",
            (r["id"],),
        ).fetchall()
        try:
            rules = json.loads(r["rules_json"] or "{}")
        except Exception:
            rules = {}
        return {
            "id": str(r["id"]),
            "title": str(r["title"]),
            "format": str(r["format"]),
            "modeKey": str(r["mode_key"]),
            "boardSize": int(r["board_size"] or 4),
            "seed": str(r["seed"]),
            "rules": rules,
            "creator": str(r["creator"]),
            "inviteCode": str(r["invite_code"] or ""),
            "isPublic": bool(r["is_public"]),
            "status": str(r["status"]),
            "startAt": int(r["start_at"] or 0),
            "endAt": int(r["end_at"] or 0),
            "entryCount": len(entries),
            "standings": [
                {
                    "rank": idx + 1,
                    "name": str(e["player_name"]),
                    "avatar": str(e["avatar"] or "tile2048"),
                    "score": int(e["score"] or 0),
                    "maxTile": int(e["max_tile"] or 2),
                    "moves": int(e["moves"] or 0),
                    "durationSec": int(e["duration_sec"] or 0),
                    "attempts": int(e["attempts"] or 1),
                    "updatedAt": int(e["updated_at"] or 0),
                }
                for idx, e in enumerate(entries)
            ],
        }

    def get_tournament(self, tournament_id="", invite_code=""):
        self.ensure_recurring_tournaments()
        with DB_LOCK:
            with self._connect() as conn:
                if invite_code:
                    row = conn.execute("SELECT * FROM tournaments WHERE UPPER(invite_code) = ?", (str(invite_code).strip().upper(),)).fetchone()
                else:
                    row = conn.execute("SELECT * FROM tournaments WHERE id = ?", (str(tournament_id).strip()[:32],)).fetchone()
                if not row:
                    return None
                return self._hydrate_tournament_row(conn, row)

    def list_tournaments(self, limit=24):
        self.ensure_recurring_tournaments()
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT * FROM tournaments WHERE is_public = 1 ORDER BY (status = 'active') DESC, end_at ASC LIMIT ?",
                    (max(1, min(50, int(limit or 24))),),
                ).fetchall()
                return [self._hydrate_tournament_row(conn, r) for r in rows]

    def submit_tournament_score(self, tournament_id, player_key, player_name, avatar, score, max_tile, moves, duration_sec=0):
        tid = str(tournament_id or "").strip()[:32]
        pk = str(player_key or "").strip().lower()[:32]
        pn = str(player_name or "").strip()[:16] or pk
        now = int(time.time())
        sc = max(0, int(score or 0))
        mt = max(2, int(max_tile or 2))
        mv = max(0, int(moves or 0))
        dur = max(0, int(duration_sec or 0))
        with DB_LOCK:
            with self._connect() as conn:
                trow = conn.execute("SELECT * FROM tournaments WHERE id = ?", (tid,)).fetchone()
                if not trow:
                    return False, "赛事不存在", None
                if trow["status"] != "active" or int(trow["end_at"] or 0) < now:
                    return False, "该赛事已结束结算", None
                prev = conn.execute(
                    "SELECT score, max_tile, attempts FROM tournament_entries WHERE tournament_id = ? AND player_key = ?",
                    (tid, pk),
                ).fetchone()
                if prev:
                    new_att = int(prev["attempts"] or 1) + 1
                    if sc > int(prev["score"] or 0) or (sc == int(prev["score"] or 0) and mt > int(prev["max_tile"] or 2)):
                        conn.execute(
                            "UPDATE tournament_entries SET player_name=?, avatar=?, score=?, max_tile=?, moves=?, duration_sec=?, attempts=?, updated_at=? "
                            "WHERE tournament_id=? AND player_key=?",
                            (pn, str(avatar or "tile2048"), sc, mt, mv, dur, new_att, now, tid, pk),
                        )
                    else:
                        conn.execute(
                            "UPDATE tournament_entries SET attempts=?, updated_at=? WHERE tournament_id=? AND player_key=?",
                            (new_att, now, tid, pk),
                        )
                else:
                    conn.execute(
                        "INSERT INTO tournament_entries (tournament_id, player_key, player_name, avatar, score, max_tile, moves, duration_sec, attempts, updated_at) "
                        "VALUES (?,?,?,?,?,?,?,?,1,?)",
                        (tid, pk, pn, str(avatar or "tile2048"), sc, mt, mv, dur, now),
                    )
                hydrated = self._hydrate_tournament_row(conn, trow)
        return True, "", hydrated

    def record_mode_score_and_world_record(self, mode_key, board_size, player_name, avatar, score, max_tile, moves, seed=""):
        mk = str(mode_key or "normal").strip().lower()[:24]
        bsz = max(3, min(6, int(board_size or 4)))
        pn = str(player_name or "").strip()[:16] or "Guest"
        pk = pn.lower()
        av = str(avatar or "tile2048")[:128]
        sc = max(0, int(score or 0))
        mt = max(2, int(max_tile or 2))
        mv = max(0, int(moves or 0))
        now = int(time.time())
        month_scope = time.strftime("monthly:%Y-%m", time.localtime(now))
        scopes = ("alltime", month_scope)
        new_wr = False
        with DB_LOCK:
            with self._connect() as conn:
                for sc_key in scopes:
                    prev = conn.execute(
                        "SELECT score FROM mode_leaderboards WHERE scope=? AND mode_key=? AND board_size=? AND player_key=?",
                        (sc_key, mk, bsz, pk),
                    ).fetchone()
                    if not prev or sc > int(prev["score"] or 0):
                        conn.execute(
                            "INSERT OR REPLACE INTO mode_leaderboards (scope, mode_key, board_size, player_key, player_name, avatar, score, max_tile, moves, updated_at) "
                            "VALUES (?,?,?,?,?,?,?,?,?,?)",
                            (sc_key, mk, bsz, pk, pn, av, sc, mt, mv, now),
                        )
                top_wr = conn.execute(
                    "SELECT score FROM world_records WHERE mode_key=? AND board_size=? ORDER BY score DESC LIMIT 1",
                    (mk, bsz),
                ).fetchone()
                if sc > 0 and (not top_wr or sc > int(top_wr["score"] or 0)):
                    conn.execute(
                        "INSERT INTO world_records (mode_key, board_size, player_name, player_key, avatar, score, max_tile, moves, seed, created_at) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?)",
                        (mk, bsz, pn, pk, av, sc, mt, mv, str(seed or "")[:64], now),
                    )
                    new_wr = True
        return new_wr

    def get_mode_leaderboard(self, scope="alltime", mode_key="normal", board_size=4, limit=50):
        sc = str(scope or "alltime").strip()[:24]
        mk = str(mode_key or "normal").strip().lower()[:24]
        bsz = max(3, min(6, int(board_size or 4)))
        lim = max(1, min(100, int(limit or 50)))
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT player_name, avatar, score, max_tile, moves, updated_at "
                    "FROM mode_leaderboards WHERE scope=? AND mode_key=? AND board_size=? ORDER BY score DESC, max_tile DESC LIMIT ?",
                    (sc, mk, bsz, lim),
                ).fetchall()
        return [
            {
                "name": str(r["player_name"]),
                "avatar": str(r["avatar"] or "tile2048"),
                "score": int(r["score"] or 0),
                "maxTile": int(r["max_tile"] or 2),
                "moves": int(r["moves"] or 0),
                "date": time.strftime("%Y-%m-%d %H:%M", time.localtime(int(r["updated_at"] or 0))),
            }
            for r in rows
        ]

    def get_world_records(self, mode_key="", board_size=0):
        with DB_LOCK:
            with self._connect() as conn:
                if mode_key:
                    mk = str(mode_key).strip().lower()[:24]
                    if board_size:
                        rows = conn.execute(
                            "SELECT * FROM world_records WHERE mode_key=? AND board_size=? ORDER BY created_at DESC LIMIT 30",
                            (mk, int(board_size)),
                        ).fetchall()
                    else:
                        rows = conn.execute(
                            "SELECT * FROM world_records WHERE mode_key=? ORDER BY created_at DESC LIMIT 30",
                            (mk,),
                        ).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM world_records ORDER BY score DESC, created_at DESC LIMIT 60").fetchall()
        by_key = {}
        history = []
        for r in rows:
            item = {
                "id": int(r["id"]),
                "modeKey": str(r["mode_key"]),
                "boardSize": int(r["board_size"]),
                "name": str(r["player_name"]),
                "avatar": str(r["avatar"] or "tile2048"),
                "score": int(r["score"]),
                "maxTile": int(r["max_tile"]),
                "moves": int(r["moves"]),
                "seed": str(r["seed"] or ""),
                "createdAt": int(r["created_at"]),
                "date": time.strftime("%Y-%m-%d %H:%M", time.localtime(int(r["created_at"] or 0))),
            }
            history.append(item)
            k = f"{item['modeKey']}:{item['boardSize']}"
            if k not in by_key or item["score"] > by_key[k]["score"]:
                by_key[k] = item
        return {"current": sorted(by_key.values(), key=lambda x: -x["score"]), "history": history[:40]}

    def toggle_follow(self, follower_key, target_key):
        fk = str(follower_key or "").strip().lower()[:32]
        tk = str(target_key or "").strip().lower()[:32]
        if not fk or not tk or fk == tk:
            return False, "不能关注自己"
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                ex = conn.execute("SELECT 1 FROM user_follows WHERE follower_key=? AND target_key=?", (fk, tk)).fetchone()
                if ex:
                    conn.execute("DELETE FROM user_follows WHERE follower_key=? AND target_key=?", (fk, tk))
                    following = False
                else:
                    conn.execute("INSERT INTO user_follows (follower_key, target_key, created_at) VALUES (?,?,?)", (fk, tk, now))
                    following = True
                cnt = conn.execute("SELECT COUNT(*) AS c FROM user_follows WHERE target_key=?", (tk,)).fetchone()["c"]
        return True, {"following": following, "followersCount": int(cnt or 0)}

    def get_follow_stats(self, user_key, viewer_key=""):
        uk = str(user_key or "").strip().lower()[:32]
        vk = str(viewer_key or "").strip().lower()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                followers = conn.execute("SELECT COUNT(*) AS c FROM user_follows WHERE target_key=?", (uk,)).fetchone()["c"]
                following_rows = conn.execute("SELECT target_key FROM user_follows WHERE follower_key=? ORDER BY created_at DESC LIMIT 80", (uk,)).fetchall()
                is_f = False
                if vk and vk != uk:
                    is_f = conn.execute("SELECT 1 FROM user_follows WHERE follower_key=? AND target_key=?", (vk, uk)).fetchone() is not None
        return {
            "followersCount": int(followers or 0),
            "following": [str(r["target_key"]) for r in following_rows],
            "followingCount": len(following_rows),
            "isFollowing": is_f,
        }

    def create_club(self, name, tag, desc, owner_key, owner_name):
        cid = "clb_" + uuid.uuid4().hex[:8]
        now = int(time.time())
        nm = str(name or "").strip()[:24]
        tg = str(tag or "").strip().upper()[:6]
        ds = str(desc or "").strip()[:140]
        if len(nm) < 2:
            return False, "俱乐部名称需 2~24 字", None
        inv = uuid.uuid4().hex[:6].upper()
        wk_seed = f"CLUB-{cid[-4:].upper()}-{time.strftime('%YW%W', time.gmtime(now))}"
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO clubs (id, name, tag, description, owner_key, owner_name, invite_code, weekly_seed, created_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?)",
                    (cid, nm, tg, ds, owner_key.lower(), owner_name[:16], inv, wk_seed, now),
                )
                conn.execute(
                    "INSERT INTO club_members (club_id, user_key, user_name, role, weekly_score, joined_at) VALUES (?,?,?,'owner',0,?)",
                    (cid, owner_key.lower(), owner_name[:16], now),
                )
        return True, "", self.get_club(cid)

    def _hydrate_club_row(self, conn, r):
        mems = conn.execute(
            "SELECT user_key, user_name, role, weekly_score, joined_at FROM club_members WHERE club_id=? ORDER BY weekly_score DESC, joined_at ASC LIMIT 80",
            (r["id"],),
        ).fetchall()
        return {
            "id": str(r["id"]),
            "name": str(r["name"]),
            "tag": str(r["tag"]),
            "description": str(r["description"]),
            "ownerName": str(r["owner_name"]),
            "inviteCode": str(r["invite_code"]),
            "weeklySeed": str(r["weekly_seed"]),
            "memberCount": len(mems),
            "totalWeeklyScore": sum(int(m["weekly_score"] or 0) for m in mems),
            "members": [
                {"key": str(m["user_key"]), "name": str(m["user_name"]), "role": str(m["role"]), "weeklyScore": int(m["weekly_score"] or 0)}
                for m in mems
            ],
        }

    def get_club(self, club_id="", invite_code=""):
        with DB_LOCK:
            with self._connect() as conn:
                if invite_code:
                    r = conn.execute("SELECT * FROM clubs WHERE UPPER(invite_code)=?", (str(invite_code).strip().upper(),)).fetchone()
                else:
                    r = conn.execute("SELECT * FROM clubs WHERE id=?", (str(club_id).strip()[:32],)).fetchone()
                if not r:
                    return None
                return self._hydrate_club_row(conn, r)

    def list_clubs(self, user_key="", limit=30):
        uk = str(user_key or "").strip().lower()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM clubs ORDER BY created_at DESC LIMIT ?", (max(1, min(60, int(limit or 30))),)).fetchall()
                my_ids = set()
                if uk:
                    for mr in conn.execute("SELECT club_id FROM club_members WHERE user_key=?", (uk,)).fetchall():
                        my_ids.add(str(mr["club_id"]))
                out = []
                for r in rows:
                    c = self._hydrate_club_row(conn, r)
                    c["joined"] = c["id"] in my_ids
                    out.append(c)
        out.sort(key=lambda x: (not x.get("joined"), -x["totalWeeklyScore"], -x["memberCount"]))
        return out

    def join_or_leave_club(self, club_id, user_key, user_name, action="join", weekly_score=None):
        cid = str(club_id or "").strip()[:32]
        uk = str(user_key or "").strip().lower()[:32]
        un = str(user_name or "").strip()[:16] or uk
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT id, owner_key FROM clubs WHERE id=?", (cid,)).fetchone()
                if not r:
                    return False, "俱乐部不存在", None
                if action == "leave":
                    conn.execute("DELETE FROM club_members WHERE club_id=? AND user_key=?", (cid, uk))
                elif action == "score" and weekly_score is not None:
                    sc = max(0, int(weekly_score or 0))
                    conn.execute(
                        "UPDATE club_members SET weekly_score = MAX(weekly_score, ?), user_name = ? WHERE club_id=? AND user_key=?",
                        (sc, un, cid, uk),
                    )
                else:
                    conn.execute(
                        "INSERT OR IGNORE INTO club_members (club_id, user_key, user_name, role, weekly_score, joined_at) VALUES (?,?,?,'member',0,?)",
                        (cid, uk, un, now),
                    )
        return True, "", self.get_club(cid)

    def save_ai_experiment(self, author, title, seed, config_obj, results_obj):
        eid = "exp_" + uuid.uuid4().hex[:8]
        now = int(time.time())
        au = str(author or "Researcher").strip()[:16]
        ti = str(title or "AI Benchmark").strip()[:48]
        sd = str(seed or "arena-v14").strip()[:40]
        cj = json.dumps(config_obj if isinstance(config_obj, dict) else {}, ensure_ascii=False)[:4000]
        rj = json.dumps(results_obj if isinstance(results_obj, (list, dict)) else [], ensure_ascii=False)[:16000]
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO ai_experiments (id, author, title, seed, config_json, results_json, likes, created_at) VALUES (?,?,?,?,?,?,0,?)",
                    (eid, au, ti, sd, cj, rj, now),
                )
        return self.get_ai_experiment(eid)

    def get_ai_experiment(self, exp_id):
        eid = str(exp_id or "").strip()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM ai_experiments WHERE id=?", (eid,)).fetchone()
        if not r:
            return None
        return {
            "id": str(r["id"]),
            "author": str(r["author"]),
            "title": str(r["title"]),
            "seed": str(r["seed"]),
            "config": json.loads(r["config_json"] or "{}"),
            "results": json.loads(r["results_json"] or "[]"),
            "likes": int(r["likes"] or 0),
            "createdAt": int(r["created_at"] or 0),
        }

    def list_ai_experiments(self, limit=25):
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM ai_experiments ORDER BY created_at DESC LIMIT ?", (max(1, min(60, int(limit or 25))),)).fetchall()
        out = []
        for r in rows:
            out.append({
                "id": str(r["id"]),
                "author": str(r["author"]),
                "title": str(r["title"]),
                "seed": str(r["seed"]),
                "config": json.loads(r["config_json"] or "{}"),
                "results": json.loads(r["results_json"] or "[]"),
                "likes": int(r["likes"] or 0),
                "createdAt": int(r["created_at"] or 0),
            })
        return out
