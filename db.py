#!/usr/bin/env python3
"""Modular SQLite persistence layer for 2048 telemetry, error logs, and community workshop."""

import contextlib
import json
import math
import os
import re
import secrets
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
        conn.execute("PRAGMA foreign_keys=ON;")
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

                    CREATE TABLE IF NOT EXISTS schema_migrations (
                        version INTEGER PRIMARY KEY,
                        name TEXT NOT NULL,
                        applied_at INTEGER NOT NULL,
                        checksum TEXT NOT NULL DEFAULT ''
                    );

                    CREATE TABLE IF NOT EXISTS idempotency_keys (
                        idem_key TEXT PRIMARY KEY,
                        endpoint TEXT NOT NULL,
                        status_code INTEGER NOT NULL DEFAULT 200,
                        response_json TEXT NOT NULL,
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_idem_time ON idempotency_keys(created_at);

                    CREATE TABLE IF NOT EXISTS verified_replays (
                        id TEXT PRIMARY KEY,
                        user_key TEXT NOT NULL DEFAULT '',
                        user_name TEXT NOT NULL DEFAULT 'Guest',
                        mode_key TEXT NOT NULL DEFAULT 'normal',
                        board_size INTEGER NOT NULL DEFAULT 4,
                        seed TEXT NOT NULL DEFAULT '',
                        score INTEGER NOT NULL DEFAULT 0,
                        max_tile INTEGER NOT NULL DEFAULT 2,
                        moves INTEGER NOT NULL DEFAULT 0,
                        verified INTEGER NOT NULL DEFAULT 0,
                        verify_detail TEXT NOT NULL DEFAULT '',
                        descriptor_json TEXT NOT NULL,
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_vrep_user_time ON verified_replays(user_key, created_at DESC);
                    CREATE INDEX IF NOT EXISTS idx_vrep_mode_score ON verified_replays(mode_key, score DESC);

                    CREATE TABLE IF NOT EXISTS anomaly_audits (
                        id TEXT PRIMARY KEY,
                        user_key TEXT NOT NULL DEFAULT '',
                        user_name TEXT NOT NULL DEFAULT '',
                        board TEXT NOT NULL DEFAULT 'normal',
                        score INTEGER NOT NULL DEFAULT 0,
                        max_tile INTEGER NOT NULL DEFAULT 2,
                        moves INTEGER NOT NULL DEFAULT 0,
                        reason TEXT NOT NULL DEFAULT '',
                        status TEXT NOT NULL DEFAULT 'flagged',
                        reviewer_note TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL,
                        resolved_at INTEGER NOT NULL DEFAULT 0
                    );
                    CREATE INDEX IF NOT EXISTS idx_anom_status ON anomaly_audits(status, created_at DESC);

                    CREATE TABLE IF NOT EXISTS glicko_ratings (
                        user_key TEXT PRIMARY KEY,
                        user_name TEXT NOT NULL DEFAULT '',
                        rating REAL NOT NULL DEFAULT 1500.0,
                        rd REAL NOT NULL DEFAULT 350.0,
                        volatility REAL NOT NULL DEFAULT 0.06,
                        matches_played INTEGER NOT NULL DEFAULT 0,
                        wins INTEGER NOT NULL DEFAULT 0,
                        losses INTEGER NOT NULL DEFAULT 0,
                        draws INTEGER NOT NULL DEFAULT 0,
                        placement_done INTEGER NOT NULL DEFAULT 0,
                        updated_at INTEGER NOT NULL DEFAULT 0
                    );
                    CREATE INDEX IF NOT EXISTS idx_glicko_rank ON glicko_ratings(rating DESC);

                    CREATE TABLE IF NOT EXISTS series_matches (
                        id TEXT PRIMARY KEY,
                        best_of INTEGER NOT NULL DEFAULT 3,
                        player_a TEXT NOT NULL,
                        player_b TEXT NOT NULL,
                        mode_key TEXT NOT NULL DEFAULT 'normal',
                        seeds_json TEXT NOT NULL DEFAULT '[]',
                        wins_a INTEGER NOT NULL DEFAULT 0,
                        wins_b INTEGER NOT NULL DEFAULT 0,
                        games_json TEXT NOT NULL DEFAULT '[]',
                        status TEXT NOT NULL DEFAULT 'active',
                        winner TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_series_status ON series_matches(status, updated_at DESC);

                    CREATE TABLE IF NOT EXISTS tournament_registrations (
                        tournament_id TEXT NOT NULL,
                        player_key TEXT NOT NULL,
                        player_name TEXT NOT NULL,
                        ready INTEGER NOT NULL DEFAULT 0,
                        eligible INTEGER NOT NULL DEFAULT 1,
                        joined_at INTEGER NOT NULL,
                        PRIMARY KEY (tournament_id, player_key),
                        FOREIGN KEY (tournament_id) REFERENCES tournaments(id) ON DELETE CASCADE
                    );

                    CREATE TABLE IF NOT EXISTS club_applications (
                        club_id TEXT NOT NULL,
                        user_key TEXT NOT NULL,
                        user_name TEXT NOT NULL,
                        message TEXT NOT NULL DEFAULT '',
                        status TEXT NOT NULL DEFAULT 'pending',
                        created_at INTEGER NOT NULL,
                        PRIMARY KEY (club_id, user_key),
                        FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE
                    );

                    CREATE TABLE IF NOT EXISTS club_announcements (
                        id TEXT PRIMARY KEY,
                        club_id TEXT NOT NULL,
                        author_name TEXT NOT NULL,
                        content TEXT NOT NULL,
                        pinned INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL,
                        FOREIGN KEY (club_id) REFERENCES clubs(id) ON DELETE CASCADE
                    );
                    CREATE INDEX IF NOT EXISTS idx_clb_ann ON club_announcements(club_id, pinned DESC, created_at DESC);

                    CREATE TABLE IF NOT EXISTS seed_leaderboard (
                        seed TEXT NOT NULL,
                        mode_key TEXT NOT NULL DEFAULT 'normal',
                        player_key TEXT NOT NULL,
                        player_name TEXT NOT NULL,
                        avatar TEXT NOT NULL DEFAULT 'tile2048',
                        score INTEGER NOT NULL DEFAULT 0,
                        max_tile INTEGER NOT NULL DEFAULT 2,
                        moves INTEGER NOT NULL DEFAULT 0,
                        verified INTEGER NOT NULL DEFAULT 0,
                        updated_at INTEGER NOT NULL,
                        PRIMARY KEY (seed, mode_key, player_key)
                    );
                    CREATE INDEX IF NOT EXISTS idx_seedlb_rank ON seed_leaderboard(seed, mode_key, score DESC);

                    CREATE TABLE IF NOT EXISTS community_items (
                        id TEXT PRIMARY KEY,
                        kind TEXT NOT NULL,
                        author_key TEXT NOT NULL DEFAULT '',
                        author_name TEXT NOT NULL DEFAULT 'Guest',
                        title TEXT NOT NULL,
                        summary TEXT NOT NULL DEFAULT '',
                        tags_json TEXT NOT NULL DEFAULT '[]',
                        version INTEGER NOT NULL DEFAULT 1,
                        visibility TEXT NOT NULL DEFAULT 'public',
                        payload_json TEXT NOT NULL DEFAULT '{}',
                        likes INTEGER NOT NULL DEFAULT 0,
                        views INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_comm_kind_time ON community_items(kind, created_at DESC);
                    CREATE INDEX IF NOT EXISTS idx_comm_likes ON community_items(likes DESC, created_at DESC);

                    CREATE TABLE IF NOT EXISTS migrated_profiles (
                        user_key TEXT PRIMARY KEY,
                        display_name TEXT NOT NULL,
                        payload_json TEXT NOT NULL,
                        updated_at INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS migrated_leaderboard_entries (
                        board TEXT NOT NULL,
                        bucket TEXT NOT NULL DEFAULT 'all',
                        player_key TEXT NOT NULL,
                        player_name TEXT NOT NULL,
                        score INTEGER NOT NULL DEFAULT 0,
                        max_tile INTEGER NOT NULL DEFAULT 2,
                        moves INTEGER NOT NULL DEFAULT 0,
                        payload_json TEXT NOT NULL DEFAULT '{}',
                        updated_at INTEGER NOT NULL,
                        PRIMARY KEY (board, bucket, player_key)
                    );
                    CREATE INDEX IF NOT EXISTS idx_miglb_rank ON migrated_leaderboard_entries(board, bucket, score DESC);

                    -- Migration v5: Arena 2.0 (8-Tier Glicko History, Async Ghost Challenges, Configurable Cups, Match Tokens, Appeals, Puzzle Rush)
                    CREATE TABLE IF NOT EXISTS glicko_history (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        user_key TEXT NOT NULL,
                        rating REAL NOT NULL,
                        rd REAL NOT NULL,
                        delta REAL NOT NULL DEFAULT 0,
                        opponent_name TEXT NOT NULL DEFAULT '',
                        result TEXT NOT NULL DEFAULT 'draw',
                        season_id TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_glicko_hist_user ON glicko_history(user_key, created_at DESC);

                    CREATE TABLE IF NOT EXISTS async_challenges (
                        id TEXT PRIMARY KEY,
                        code TEXT NOT NULL UNIQUE,
                        challenger_key TEXT NOT NULL,
                        challenger_name TEXT NOT NULL,
                        opponent_key TEXT NOT NULL DEFAULT '',
                        opponent_name TEXT NOT NULL DEFAULT '',
                        mode_key TEXT NOT NULL DEFAULT 'normal',
                        rule_version TEXT NOT NULL DEFAULT '2.0',
                        format TEXT NOT NULL DEFAULT 'score',
                        seed TEXT NOT NULL,
                        target_tile INTEGER NOT NULL DEFAULT 2048,
                        move_limit INTEGER NOT NULL DEFAULT 0,
                        time_limit_sec INTEGER NOT NULL DEFAULT 0,
                        challenger_score INTEGER NOT NULL DEFAULT 0,
                        challenger_tile INTEGER NOT NULL DEFAULT 2,
                        challenger_moves INTEGER NOT NULL DEFAULT 0,
                        challenger_ghost_json TEXT NOT NULL DEFAULT '[]',
                        challenger_replay_id TEXT NOT NULL DEFAULT '',
                        opponent_score INTEGER NOT NULL DEFAULT 0,
                        opponent_tile INTEGER NOT NULL DEFAULT 2,
                        opponent_moves INTEGER NOT NULL DEFAULT 0,
                        opponent_ghost_json TEXT NOT NULL DEFAULT '[]',
                        opponent_replay_id TEXT NOT NULL DEFAULT '',
                        status TEXT NOT NULL DEFAULT 'open',
                        winner TEXT NOT NULL DEFAULT '',
                        expires_at INTEGER NOT NULL,
                        created_at INTEGER NOT NULL,
                        settled_at INTEGER NOT NULL DEFAULT 0
                    );
                    CREATE INDEX IF NOT EXISTS idx_async_ch_code ON async_challenges(code);
                    CREATE INDEX IF NOT EXISTS idx_async_ch_users ON async_challenges(challenger_key, opponent_key, created_at DESC);

                    CREATE TABLE IF NOT EXISTS cup_configs (
                        id TEXT PRIMARY KEY,
                        cup_type TEXT NOT NULL,
                        title TEXT NOT NULL,
                        mode_key TEXT NOT NULL DEFAULT 'normal',
                        rule_version TEXT NOT NULL DEFAULT '2.0',
                        format TEXT NOT NULL DEFAULT 'points',
                        seed TEXT NOT NULL,
                        config_json TEXT NOT NULL DEFAULT '{}',
                        status TEXT NOT NULL DEFAULT 'active',
                        champion_name TEXT NOT NULL DEFAULT '',
                        champion_score INTEGER NOT NULL DEFAULT 0,
                        starts_at INTEGER NOT NULL,
                        ends_at INTEGER NOT NULL,
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_cups_status ON cup_configs(status, ends_at DESC);

                    CREATE TABLE IF NOT EXISTS match_tokens (
                        token TEXT PRIMARY KEY,
                        user_key TEXT NOT NULL,
                        mode_key TEXT NOT NULL,
                        rule_version TEXT NOT NULL DEFAULT '2.0',
                        seed TEXT NOT NULL,
                        context_id TEXT NOT NULL DEFAULT '',
                        used INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL,
                        expires_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_mtok_exp ON match_tokens(expires_at);

                    CREATE TABLE IF NOT EXISTS appeals (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        user_key TEXT NOT NULL,
                        user_name TEXT NOT NULL,
                        anomaly_id INTEGER NOT NULL DEFAULT 0,
                        replay_id TEXT NOT NULL DEFAULT '',
                        reason TEXT NOT NULL,
                        status TEXT NOT NULL DEFAULT 'pending',
                        reviewer_note TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL,
                        resolved_at INTEGER NOT NULL DEFAULT 0
                    );
                    CREATE INDEX IF NOT EXISTS idx_appeals_status ON appeals(status, created_at DESC);

                    CREATE TABLE IF NOT EXISTS puzzle_rush_scores (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        variant TEXT NOT NULL DEFAULT 'timed_3m',
                        player_key TEXT NOT NULL,
                        player_name TEXT NOT NULL,
                        avatar TEXT NOT NULL DEFAULT '',
                        solved_count INTEGER NOT NULL DEFAULT 0,
                        streak_best INTEGER NOT NULL DEFAULT 0,
                        duration_sec INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_prush_rank ON puzzle_rush_scores(variant, solved_count DESC, duration_sec ASC);

                    -- Migration v6: Notifications, Privacy Visibility & Live Feature Flags
                    CREATE TABLE IF NOT EXISTS notifications (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        user_key TEXT NOT NULL,
                        kind TEXT NOT NULL DEFAULT 'system',
                        title TEXT NOT NULL,
                        body TEXT NOT NULL DEFAULT '',
                        link TEXT NOT NULL DEFAULT '',
                        is_read INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_key, is_read, created_at DESC);

                    CREATE TABLE IF NOT EXISTS user_privacy (
                        user_key TEXT PRIMARY KEY,
                        profile_visibility TEXT NOT NULL DEFAULT 'public',
                        show_online INTEGER NOT NULL DEFAULT 1,
                        allow_challenges INTEGER NOT NULL DEFAULT 1,
                        updated_at INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS feature_flags (
                        flag_key TEXT PRIMARY KEY,
                        enabled INTEGER NOT NULL DEFAULT 1,
                        description TEXT NOT NULL DEFAULT '',
                        updated_at INTEGER NOT NULL
                    );

                    -- Migration v7: Arena 3.0 Multi-Ruleset Glicko-2 & Match Settlement Idempotency
                    CREATE TABLE IF NOT EXISTS glicko_ruleset_ratings (
                        user_key TEXT NOT NULL,
                        ruleset TEXT NOT NULL DEFAULT 'classic_4x4',
                        user_name TEXT NOT NULL DEFAULT '',
                        rating REAL NOT NULL DEFAULT 1500.0,
                        rd REAL NOT NULL DEFAULT 350.0,
                        volatility REAL NOT NULL DEFAULT 0.06,
                        peak_rating REAL NOT NULL DEFAULT 1500.0,
                        opponent_rating_sum REAL NOT NULL DEFAULT 0.0,
                        matches_played INTEGER NOT NULL DEFAULT 0,
                        wins INTEGER NOT NULL DEFAULT 0,
                        losses INTEGER NOT NULL DEFAULT 0,
                        draws INTEGER NOT NULL DEFAULT 0,
                        placement_done INTEGER NOT NULL DEFAULT 0,
                        season_id TEXT NOT NULL DEFAULT '',
                        last_match_at INTEGER NOT NULL DEFAULT 0,
                        updated_at INTEGER NOT NULL DEFAULT 0,
                        PRIMARY KEY (user_key, ruleset)
                    );
                    CREATE INDEX IF NOT EXISTS idx_glicko_rs_rank ON glicko_ruleset_ratings(ruleset, placement_done DESC, rating DESC);

                    CREATE TABLE IF NOT EXISTS settled_matches (
                        match_id TEXT PRIMARY KEY,
                        ruleset TEXT NOT NULL DEFAULT 'classic_4x4',
                        player_a TEXT NOT NULL,
                        player_b TEXT NOT NULL,
                        score_a REAL NOT NULL,
                        settled_at INTEGER NOT NULL
                    );

                    -- Migration v8: Expedition 3.0, Workshop 3.0 Declarative Rules, AI Tournaments & Player Growth
                    CREATE TABLE IF NOT EXISTS expedition_runs (
                        id TEXT PRIMARY KEY,
                        user_key TEXT NOT NULL DEFAULT '',
                        player_name TEXT NOT NULL,
                        mode TEXT NOT NULL DEFAULT 'standard',
                        ascension INTEGER NOT NULL DEFAULT 0,
                        seed TEXT NOT NULL DEFAULT '',
                        score INTEGER NOT NULL DEFAULT 0,
                        victory INTEGER NOT NULL DEFAULT 0,
                        archetype TEXT NOT NULL DEFAULT 'hybrid',
                        bosses_defeated INTEGER NOT NULL DEFAULT 0,
                        relics_json TEXT NOT NULL DEFAULT '[]',
                        failure_cause TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_exp_runs_board ON expedition_runs(mode, ascension, victory DESC, score DESC);

                    CREATE TABLE IF NOT EXISTS workshop_rules_v3 (
                        id TEXT PRIMARY KEY,
                        author_key TEXT NOT NULL,
                        author_name TEXT NOT NULL,
                        title TEXT NOT NULL,
                        summary TEXT NOT NULL DEFAULT '',
                        version INTEGER NOT NULL DEFAULT 1,
                        parent_id TEXT NOT NULL DEFAULT '',
                        rule_spec_json TEXT NOT NULL,
                        ai_playtest_json TEXT NOT NULL DEFAULT '{}',
                        tags_json TEXT NOT NULL DEFAULT '[]',
                        rating_sum INTEGER NOT NULL DEFAULT 0,
                        rating_count INTEGER NOT NULL DEFAULT 0,
                        subscribers INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_ws3_created ON workshop_rules_v3(updated_at DESC);

                    CREATE TABLE IF NOT EXISTS workshop_ratings_v3 (
                        rule_id TEXT NOT NULL,
                        user_key TEXT NOT NULL,
                        stars INTEGER NOT NULL,
                        created_at INTEGER NOT NULL,
                        PRIMARY KEY (rule_id, user_key)
                    );

                    CREATE TABLE IF NOT EXISTS workshop_subscriptions_v3 (
                        rule_id TEXT NOT NULL,
                        user_key TEXT NOT NULL,
                        created_at INTEGER NOT NULL,
                        PRIMARY KEY (rule_id, user_key)
                    );

                    CREATE TABLE IF NOT EXISTS ai_tournament_records (
                        id TEXT PRIMARY KEY,
                        title TEXT NOT NULL,
                        format TEXT NOT NULL DEFAULT 'round_robin',
                        budget_group TEXT NOT NULL DEFAULT 'balanced',
                        ruleset TEXT NOT NULL DEFAULT 'classic_4x4',
                        seeds_json TEXT NOT NULL DEFAULT '[]',
                        standings_json TEXT NOT NULL DEFAULT '[]',
                        report_json TEXT NOT NULL DEFAULT '{}',
                        created_at INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS player_growth_v3 (
                        user_key TEXT PRIMARY KEY,
                        user_name TEXT NOT NULL DEFAULT '',
                        xp INTEGER NOT NULL DEFAULT 0,
                        level INTEGER NOT NULL DEFAULT 1,
                        bio TEXT NOT NULL DEFAULT '',
                        showcase_json TEXT NOT NULL DEFAULT '{}',
                        mastery_json TEXT NOT NULL DEFAULT '{}',
                        skill_snapshot_json TEXT NOT NULL DEFAULT '{}',
                        updated_at INTEGER NOT NULL DEFAULT 0
                    );

                    -- Migration v9: Strategic Horizons v4.0 (Nexus, Tactics Turn-Based REST & Dynamic Worlds)
                    CREATE TABLE IF NOT EXISTS nexus_runs_v4 (
                        id TEXT PRIMARY KEY,
                        user_key TEXT NOT NULL DEFAULT '',
                        player_name TEXT NOT NULL,
                        preset_id TEXT NOT NULL DEFAULT 'dual_conduit',
                        seed TEXT NOT NULL DEFAULT '',
                        score INTEGER NOT NULL DEFAULT 0,
                        max_tile INTEGER NOT NULL DEFAULT 2,
                        cross_merges INTEGER NOT NULL DEFAULT 0,
                        victory INTEGER NOT NULL DEFAULT 0,
                        replay_hash TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_nexus_v4_lb ON nexus_runs_v4(preset_id, victory DESC, score DESC);

                    CREATE TABLE IF NOT EXISTS tactics_matches_v4 (
                        id TEXT PRIMARY KEY,
                        invite_code TEXT NOT NULL DEFAULT '',
                        match_type TEXT NOT NULL DEFAULT 'async',
                        p1_key TEXT NOT NULL,
                        p1_name TEXT NOT NULL,
                        p2_key TEXT NOT NULL DEFAULT '',
                        p2_name TEXT NOT NULL DEFAULT '',
                        seed TEXT NOT NULL,
                        state_json TEXT NOT NULL,
                        turn_seq INTEGER NOT NULL DEFAULT 0,
                        active_player INTEGER NOT NULL DEFAULT 0,
                        status TEXT NOT NULL DEFAULT 'waiting',
                        winner INTEGER NOT NULL DEFAULT -1,
                        timeout_sec INTEGER NOT NULL DEFAULT 300,
                        last_move_at INTEGER NOT NULL,
                        created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_tactics_v4_code ON tactics_matches_v4(invite_code);
                    CREATE INDEX IF NOT EXISTS idx_tactics_v4_status ON tactics_matches_v4(status, updated_at DESC);

                    -- Migration v10: Arena 4.0 Tournaments, Delayed Spectator, Club Clashes & Puzzle Foundry
                    CREATE TABLE IF NOT EXISTS tournaments_v4 (
                        id TEXT PRIMARY KEY,
                        creator_key TEXT NOT NULL DEFAULT '',
                        title TEXT NOT NULL,
                        format TEXT NOT NULL DEFAULT 'swiss',
                        ruleset TEXT NOT NULL DEFAULT 'classic_4x4',
                        status TEXT NOT NULL DEFAULT 'registration',
                        state_json TEXT NOT NULL,
                        audit_digest TEXT NOT NULL DEFAULT '',
                        created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_tourn_v4_status ON tournaments_v4(status, updated_at DESC);

                    CREATE TABLE IF NOT EXISTS spectator_feeds_v4 (
                        match_id TEXT PRIMARY KEY,
                        delay_sec INTEGER NOT NULL DEFAULT 15,
                        frames_json TEXT NOT NULL DEFAULT '[]',
                        updated_at INTEGER NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS club_challenges_v4 (
                        id TEXT PRIMARY KEY,
                        club_id TEXT NOT NULL,
                        opponent_club_id TEXT NOT NULL DEFAULT '',
                        kind TEXT NOT NULL DEFAULT 'internal',
                        title TEXT NOT NULL,
                        seed TEXT NOT NULL DEFAULT '',
                        target_score INTEGER NOT NULL DEFAULT 2048,
                        status TEXT NOT NULL DEFAULT 'active',
                        scores_json TEXT NOT NULL DEFAULT '{}',
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_club_ch_v4 ON club_challenges_v4(club_id, created_at DESC);

                    CREATE TABLE IF NOT EXISTS puzzle_foundry_v4 (
                        id TEXT PRIMARY KEY,
                        author_key TEXT NOT NULL DEFAULT '',
                        author_name TEXT NOT NULL DEFAULT 'Foundry',
                        archetype TEXT NOT NULL DEFAULT 'min_moves_optimal',
                        title TEXT NOT NULL,
                        rule_version TEXT NOT NULL DEFAULT '4.0',
                        canonical_hash_d4 TEXT NOT NULL,
                        verification_status TEXT NOT NULL DEFAULT 'statistical_estimate',
                        difficulty_basis TEXT NOT NULL DEFAULT 'algorithm_estimated',
                        difficulty_tier TEXT NOT NULL DEFAULT 'Intermediate',
                        puzzle_json TEXT NOT NULL,
                        attempts INTEGER NOT NULL DEFAULT 0,
                        solves INTEGER NOT NULL DEFAULT 0,
                        created_at INTEGER NOT NULL
                    );
                    CREATE UNIQUE INDEX IF NOT EXISTS idx_foundry_d4_hash ON puzzle_foundry_v4(canonical_hash_d4);

                    -- Migration v11: Arena Rule Language (ARL 4.0), Safe AI Model Registry & Fairness Research
                    CREATE TABLE IF NOT EXISTS arl_rules_v4 (
                        id TEXT PRIMARY KEY,
                        author_key TEXT NOT NULL,
                        author_name TEXT NOT NULL,
                        title TEXT NOT NULL,
                        version INTEGER NOT NULL DEFAULT 1,
                        parent_id TEXT NOT NULL DEFAULT '',
                        arl_json TEXT NOT NULL,
                        playtest_json TEXT NOT NULL DEFAULT '{}',
                        created_at INTEGER NOT NULL,
                        updated_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_arl_v4_updated ON arl_rules_v4(updated_at DESC);

                    CREATE TABLE IF NOT EXISTS ai_models_v4 (
                        id TEXT PRIMARY KEY,
                        owner_key TEXT NOT NULL DEFAULT '',
                        owner_name TEXT NOT NULL DEFAULT 'Researcher',
                        name TEXT NOT NULL,
                        version INTEGER NOT NULL DEFAULT 1,
                        arch TEXT NOT NULL DEFAULT 'light_4x4',
                        algorithm TEXT NOT NULL DEFAULT 'tc',
                        episodes INTEGER NOT NULL DEFAULT 0,
                        model_hash TEXT NOT NULL,
                        meta_json TEXT NOT NULL,
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_models_v4_created ON ai_models_v4(created_at DESC);

                    CREATE TABLE IF NOT EXISTS fairness_telemetry_v4 (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        mode TEXT NOT NULL DEFAULT 'tactics',
                        seed TEXT NOT NULL DEFAULT '',
                        winner INTEGER NOT NULL DEFAULT -1,
                        rating_a REAL NOT NULL DEFAULT 1500.0,
                        rating_b REAL NOT NULL DEFAULT 1500.0,
                        disconnected INTEGER NOT NULL DEFAULT 0,
                        device TEXT NOT NULL DEFAULT 'desktop',
                        input_latency_ms REAL NOT NULL DEFAULT 0.0,
                        skills_json TEXT NOT NULL DEFAULT '[]',
                        created_at INTEGER NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_fair_v4_mode ON fairness_telemetry_v4(mode, created_at DESC);
                    """
                )
                # Safe non-destructive migrations for existing databases
                for alter_sql in (
                    "ALTER TABLE workshop_levels ADD COLUMN likes INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE telemetry_events ADD COLUMN env TEXT NOT NULL DEFAULT 'prod'",
                    "ALTER TABLE telemetry_events ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE auth_sessions ADD COLUMN device_label TEXT NOT NULL DEFAULT 'Web Browser'",
                    "ALTER TABLE workshop_levels ADD COLUMN rules_json TEXT NOT NULL DEFAULT '{}'",
                    "ALTER TABLE workshop_levels ADD COLUMN category TEXT NOT NULL DEFAULT 'puzzle'",
                    "ALTER TABLE workshop_levels ADD COLUMN tags_json TEXT NOT NULL DEFAULT '[]'",
                    "ALTER TABLE workshop_levels ADD COLUMN version INTEGER NOT NULL DEFAULT 1",
                    "ALTER TABLE workshop_levels ADD COLUMN parent_id TEXT NOT NULL DEFAULT ''",
                    "ALTER TABLE workshop_levels ADD COLUMN rating_sum INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE workshop_levels ADD COLUMN rating_count INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE workshop_levels ADD COLUMN featured INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE workshop_levels ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE tournaments ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE tournaments ADD COLUMN min_elo INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE tournaments ADD COLUMN settled_at INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE tournaments ADD COLUMN archived_at INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE tournament_entries ADD COLUMN verified INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE tournament_entries ADD COLUMN replay_id TEXT NOT NULL DEFAULT ''",
                    "ALTER TABLE clubs ADD COLUMN join_policy TEXT NOT NULL DEFAULT 'open'",
                    "ALTER TABLE clubs ADD COLUMN internal_tournament_id TEXT NOT NULL DEFAULT ''",
                    "ALTER TABLE clubs ADD COLUMN history_json TEXT NOT NULL DEFAULT '[]'",
                    "ALTER TABLE async_challenges ADD COLUMN challenge_type TEXT NOT NULL DEFAULT 'seed'",
                    "ALTER TABLE async_challenges ADD COLUMN series_best_of INTEGER NOT NULL DEFAULT 1",
                    "ALTER TABLE async_challenges ADD COLUMN ruleset_json TEXT NOT NULL DEFAULT '{}'",
                    "ALTER TABLE user_privacy ADD COLUMN analytics_opt_out INTEGER NOT NULL DEFAULT 0",
                    "ALTER TABLE appeals ADD COLUMN anomaly_ref TEXT NOT NULL DEFAULT ''",
                    "ALTER TABLE glicko_history ADD COLUMN ruleset TEXT NOT NULL DEFAULT 'classic_4x4'",
                ):
                    try:
                        conn.execute(alter_sql)
                    except sqlite3.OperationalError:
                        pass
                # Record schema migrations explicitly
                now_ts = int(time.time())
                for ver, mname in (
                    (1, "core_tables_and_auth_identities"),
                    (2, "ecosystem_tournaments_clubs_workshop_v2"),
                    (3, "platform_v2_glicko2_verified_replays_anomalies_series"),
                    (4, "platform_v2_community_hub_seed_lb_club_governance_json_mirror"),
                    (5, "evolution_v2_8tier_glicko_async_ghost_cups_tokens_appeals_puzzlerush"),
                    (6, "evolution_v2_notifications_privacy_devices_feature_flags_retention"),
                    (7, "mastery_v3_multiruleset_glicko_idempotency_async_types"),
                    (8, "mastery_v3_expedition_workshop_rules_ai_tournaments_growth"),
                    (9, "horizons_v4_nexus_tactics_turn_rest_dynamic_worlds"),
                    (10, "horizons_v4_tournaments_spectator_club_clashes_puzzle_foundry"),
                    (11, "horizons_v4_arl_safe_model_registry_fairness_telemetry"),
                ):
                    conn.execute(
                        "INSERT OR IGNORE INTO schema_migrations (version, name, applied_at, checksum) VALUES (?,?,?,?)",
                        (ver, mname, now_ts, f"v{ver}_{len(mname)}"),
                    )
                # Seed default v2.0.0 & v3.0.0 feature flags (idempotent)
                for fk, fdef, fdesc in (
                    ("wasmEngine", 1, "Enable WebAssembly + SIMD v128 AI acceleration"),
                    ("proNTuple120k", 1, "Enable 120k-episode lossless Pro-5Tuple model download"),
                    ("campaignMode", 1, "Enable 5-Chapter 20-Stage Single-Player Campaign"),
                    ("puzzleRush", 1, "Enable Timed/Survival Puzzle Rush & leaderboard"),
                    ("asyncChallenges", 1, "Enable Async Same-Seed Ghost Challenges"),
                    ("roguelike2", 1, "Enable Roguelike 2.0 branching Boss map"),
                    ("sandboxMode", 1, "Enable Unranked Advanced Sandbox"),
                    ("aiCoach", 1, "Enable Real-Time AI Coach & Post-Game Analysis"),
                    ("expeditionV3", 1, "Enable Expedition 3.0 (44 Relics, 6 Bosses, Branching Map)"),
                    ("replayStudio3", 1, "Enable Replay Studio 3.0 (6-Tier Move Quality & Curves)"),
                    ("academySkill8", 1, "Enable Academy 3.0 8-Dimension Explainable Skill Model"),
                    ("workshopV3", 1, "Enable Workshop 3.0 Declarative Visual Rule Creator"),
                    ("aiTournament3", 1, "Enable AI Lab 3.0 Benchmark Studio & AI League"),
                ):
                    conn.execute(
                        "INSERT OR IGNORE INTO feature_flags (flag_key, enabled, description, updated_at) VALUES (?,?,?,?)",
                        (fk, fdef, fdesc, now_ts),
                    )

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

    def record_telemetry(self, event_type, category="", label="", value_num=0.0, session_id="", env="prod", is_bot=False):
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
                    "INSERT INTO telemetry_events (event_type, category, label, value_num, session_id, created_at, env, is_bot) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (et, cat, lbl, vnum, sid, now, env_s, 1 if is_bot else 0),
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

    # =========================================================
    # PLATFORM V2: SCHEMA MIGRATIONS, IDEMPOTENCY, BACKUP VERIFY
    # =========================================================
    def get_schema_migrations(self):
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT version, name, applied_at, checksum FROM schema_migrations ORDER BY version ASC").fetchall()
        return [dict(r) for r in rows]

    def get_idempotent_response(self, idem_key, endpoint):
        k = str(idem_key or "").strip()[:80]
        ep = str(endpoint or "").strip()[:80]
        if not k:
            return None
        cutoff = int(time.time()) - 86400
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute("DELETE FROM idempotency_keys WHERE created_at < ?", (cutoff,))
                r = conn.execute(
                    "SELECT status_code, response_json FROM idempotency_keys WHERE idem_key=? AND endpoint=?",
                    (k, ep),
                ).fetchone()
        if not r:
            return None
        try:
            return int(r["status_code"]), json.loads(r["response_json"])
        except Exception:
            return None

    def save_idempotent_response(self, idem_key, endpoint, status_code, payload):
        k = str(idem_key or "").strip()[:80]
        ep = str(endpoint or "").strip()[:80]
        if not k:
            return
        now = int(time.time())
        raw = json.dumps(payload, ensure_ascii=False)[:16000]
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT OR REPLACE INTO idempotency_keys (idem_key, endpoint, status_code, response_json, created_at) VALUES (?,?,?,?,?)",
                    (k, ep, int(status_code or 200), raw, now),
                )

    def migrate_legacy_json_to_sqlite(self, base_dir=BASE_DIR):
        """Idempotently mirror legacy JSON profiles & leaderboards into SQLite without deleting JSON files."""
        migrated_profiles = 0
        migrated_lb = 0
        now = int(time.time())
        prof_path = os.path.join(base_dir, "profiles.json")
        lb_files = [
            ("normal", os.path.join(base_dir, "leaderboard.json"), False),
            ("speeddeath", os.path.join(base_dir, "leaderboard_speeddeath.json"), False),
            ("blitz", os.path.join(base_dir, "leaderboard_blitz.json"), False),
            ("daily", os.path.join(base_dir, "leaderboard_daily.json"), True),
            ("weekly", os.path.join(base_dir, "leaderboard_weekly.json"), True),
        ]
        with DB_LOCK:
            with self._connect() as conn:
                if os.path.exists(prof_path):
                    try:
                        with open(prof_path, "r", encoding="utf-8") as f:
                            pdata = json.load(f)
                        if isinstance(pdata, dict):
                            for uk, rec in pdata.items():
                                if not isinstance(rec, dict):
                                    continue
                                clean_k = str(uk).strip().lower()[:32]
                                dname = str(rec.get("name") or clean_k)[:24]
                                # Strip secrets before mirroring if ever exported; keep full compatible payload internally
                                conn.execute(
                                    "INSERT OR REPLACE INTO migrated_profiles (user_key, display_name, payload_json, updated_at) VALUES (?,?,?,?)",
                                    (clean_k, dname, json.dumps(rec, ensure_ascii=False), now),
                                )
                                migrated_profiles += 1
                    except Exception:
                        pass
                for bname, path, is_map in lb_files:
                    if not os.path.exists(path):
                        continue
                    try:
                        with open(path, "r", encoding="utf-8") as f:
                            ldata = json.load(f)
                        buckets = ldata.items() if (is_map and isinstance(ldata, dict)) else [("all", ldata if isinstance(ldata, list) else [])]
                        for bkey, entries in buckets:
                            if not isinstance(entries, list):
                                continue
                            for e in entries:
                                if not isinstance(e, dict):
                                    continue
                                pn = str(e.get("name") or "").strip()[:24]
                                if not pn:
                                    continue
                                conn.execute(
                                    "INSERT OR REPLACE INTO migrated_leaderboard_entries "
                                    "(board, bucket, player_key, player_name, score, max_tile, moves, payload_json, updated_at) "
                                    "VALUES (?,?,?,?,?,?,?,?,?)",
                                    (
                                        bname,
                                        str(bkey)[:24],
                                        pn.lower(),
                                        pn,
                                        int(e.get("score") or 0),
                                        int(e.get("maxTile") or 2),
                                        int(e.get("moves") or 0),
                                        json.dumps(e, ensure_ascii=False),
                                        now,
                                    ),
                                )
                                migrated_lb += 1
                    except Exception:
                        pass
        return {"migratedProfiles": migrated_profiles, "migratedLeaderboardEntries": migrated_lb}

    def verify_backup_restore(self, backup_path):
        """Create an atomic SQLite online backup and run PRAGMA integrity_check on the backup copy."""
        os.makedirs(os.path.dirname(os.path.abspath(backup_path)), exist_ok=True)
        with DB_LOCK:
            src = sqlite3.connect(self.db_path, timeout=10.0, check_same_thread=False)
            dst = sqlite3.connect(backup_path, timeout=10.0, check_same_thread=False)
            try:
                src.backup(dst)
                chk = dst.execute("PRAGMA integrity_check;").fetchone()
                mig_cnt = dst.execute("SELECT COUNT(*) FROM schema_migrations;").fetchone()[0]
                ok = bool(chk and str(chk[0]).lower() == "ok")
            finally:
                dst.close()
                src.close()
        return {"ok": ok, "backupPath": backup_path, "migrationsCount": int(mig_cnt or 0)}

    # =========================================================
    # SERVER-AUTHORITATIVE DETERMINISTIC REPLAY VERIFIER (Sec 13.3)
    # =========================================================
    @staticmethod
    def _imul32(a, b):
        return ((a & 0xFFFFFFFF) * (b & 0xFFFFFFFF)) & 0xFFFFFFFF

    @classmethod
    def _make_mulberry32(cls, seed_str):
        h = 2166136261
        for ch in str(seed_str or "2048"):
            h ^= ord(ch)
            h = cls._imul32(h, 16777619)
        state = [h & 0xFFFFFFFF]

        def rng_exact():
            a = (state[0] + 0x6D2B79F5) & 0xFFFFFFFF
            state[0] = a
            t = cls._imul32(a ^ (a >> 15), 1 | a)
            inner = cls._imul32(t ^ (t >> 7), 61 | t)
            t = ((t + inner) & 0xFFFFFFFF) ^ t
            return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0

        return rng_exact

    @staticmethod
    def _move_matrix_server(mat, direction, mode="normal"):
        n = len(mat)
        g = [row[:] for row in mat]
        vecs = ((-1, 0), (1, 0), (0, -1), (0, 1))
        if direction not in (0, 1, 2, 3):
            return g, False, 0
        dr, dc = vecs[direction]
        r_ord = range(n - 1, -1, -1) if dr == 1 else range(n)
        c_ord = range(n - 1, -1, -1) if dc == 1 else range(n)
        merged = [[False] * n for _ in range(n)]
        fib_seq = [1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597, 2584, 4181, 6765, 10946, 17711, 28657, 46368, 75025, 121393, 196418, 317811, 514229]
        fib_idx = {v: i for i, v in enumerate(fib_seq)}
        moved = False
        gained = 0
        for r in r_ord:
            for c in c_ord:
                v = g[r][c]
                if v <= 0 and v != -3:
                    continue
                nr, nc = r, c
                while True:
                    tr, tc = nr + dr, nc + dc
                    if tr < 0 or tr >= n or tc < 0 or tc >= n or g[tr][tc] != 0:
                        break
                    nr, nc = tr, tc
                xr, xc = nr + dr, nc + dc
                mv = 0
                if 0 <= xr < n and 0 <= xc < n and not merged[xr][xc]:
                    tv = g[xr][xc]
                    if v == -3 or tv == -3:
                        if v == -3 and tv == -3:
                            mv = 64
                        elif v == -3 and 0 < tv <= 512:
                            mv = tv * 2
                        elif tv == -3 and 0 < v <= 512:
                            mv = v * 2
                    elif v > 0 and tv > 0:
                        if mode == "fibonacci":
                            if v == 1 and tv == 1:
                                mv = 2
                            elif v in fib_idx and tv in fib_idx and abs(fib_idx[v] - fib_idx[tv]) == 1:
                                mv = v + tv
                        elif v == tv:
                            mv = v * 2
                if mv > 0:
                    g[r][c] = 0
                    g[xr][xc] = mv
                    merged[xr][xc] = True
                    gained += mv
                    moved = True
                elif nr != r or nc != c:
                    g[r][c] = 0
                    g[nr][nc] = v
                    moved = True
        return g, moved, gained

    def verify_replay_descriptor(self, desc):
        """Server-authoritative deterministic replay verification (checks legality, spawns & final score)."""
        if not isinstance(desc, dict):
            return False, "Descriptor must be a JSON object", {}
        mode = str(desc.get("mode") or "normal").strip().lower()[:24]
        board_size = max(3, min(6, int(desc.get("boardSize") or 4)))
        seed = str(desc.get("seed") or "").strip()[:120]
        is_competitive = bool(desc.get("competitive")) or mode in ("daily", "weekly", "blitz", "ranked")
        if is_competitive and (desc.get("customStart") or not seed):
            return False, "Competitive replay requires a non-empty seed and forbids customStart", {}
        events = desc.get("events")
        if not isinstance(events, list) or len(events) > 25000:
            return False, "Missing or oversized events list (max 25,000)", {}
        prob4 = max(0.0, min(0.5, float((desc.get("rules") or {}).get("spawnProb4", desc.get("spawnProb4", 0.1)))))
        rng = self._make_mulberry32(seed) if seed else None

        init_board = desc.get("initialBoard")
        if is_competitive and isinstance(init_board, list) and not rng:
            return False, "Competitive replay cannot rely on arbitrary initialBoard without seed", {}
        if (not is_competitive) and isinstance(init_board, list) and len(init_board) == board_size and all(isinstance(r, list) and len(r) == board_size for r in init_board):
            grid = [[int(cell) for cell in r] for r in init_board]
            # Advance PRNG cursor if requested
            skip = max(0, min(50000, int(desc.get("rngCursorStart") or 0)))
            if rng:
                for _ in range(skip):
                    rng()
        elif rng:
            grid = [[0] * board_size for _ in range(board_size)]
            for _ in range(2):
                emp = [(r, c) for r in range(board_size) for c in range(board_size) if grid[r][c] == 0]
                if emp:
                    rr, cc = emp[int(rng() * len(emp))]
                    grid[rr][cc] = 4 if rng() < prob4 else 2
        else:
            return False, "Either initialBoard or seed must be provided", {}

        score = 0
        moves = 0
        max_tile = max(max(row) for row in grid) if grid else 2
        for ev in events:
            if not isinstance(ev, dict) or ev.get("t") != "move":
                continue
            d = int(ev.get("d", -1))
            grid, moved, gained = self._move_matrix_server(grid, d, mode)
            if not moved:
                return False, f"Illegal move dir={d} at step {moves + 1}", {"moves": moves, "score": score}
            score += gained
            moves += 1
            sp = ev.get("sp")
            if isinstance(sp, list) and len(sp) == 3:
                sr, sc, sv = int(sp[0]), int(sp[1]), int(sp[2])
                if not (0 <= sr < board_size and 0 <= sc < board_size) or grid[sr][sc] != 0:
                    return False, f"Invalid recorded spawn at step {moves}", {"moves": moves, "score": score}
                if sv not in (1, 2, 3, 4, -3):
                    return False, f"Illegal spawned tile value {sv} at step {moves}", {"moves": moves, "score": score}
                if rng and not desc.get("customStart"):
                    emp = [(r, c) for r in range(board_size) for c in range(board_size) if grid[r][c] == 0]
                    if emp:
                        exp_r, exp_c = emp[int(rng() * len(emp))]
                        exp_v = 4 if rng() < prob4 else 2
                        if (sr, sc, sv) != (exp_r, exp_c, exp_v):
                            return False, f"Forged seeded spawn at step {moves}: got {(sr, sc, sv)}, expected {(exp_r, exp_c, exp_v)}", {"moves": moves, "score": score}
                grid[sr][sc] = sv
            elif rng:
                emp = [(r, c) for r in range(board_size) for c in range(board_size) if grid[r][c] == 0]
                if emp:
                    rr, cc = emp[int(rng() * len(emp))]
                    grid[rr][cc] = 4 if rng() < prob4 else 2
            cur_max = max(max(row) for row in grid)
            if cur_max > max_tile:
                max_tile = cur_max

        claimed_score = desc.get("finalScore")
        claimed_max = desc.get("finalMaxTile")
        if claimed_score is not None and int(claimed_score) != score:
            return False, f"Score mismatch: replayed {score} != claimed {claimed_score}", {"score": score, "maxTile": max_tile, "moves": moves}
        if claimed_max is not None and int(claimed_max) != max_tile:
            return False, f"MaxTile mismatch: replayed {max_tile} != claimed {claimed_max}", {"score": score, "maxTile": max_tile, "moves": moves}
        return True, "ok", {"score": score, "maxTile": max_tile, "moves": moves, "mode": mode, "boardSize": board_size, "seed": seed}

    def store_verified_replay(self, user_key, user_name, desc):
        ok, detail, stats = self.verify_replay_descriptor(desc)
        rid = "vrep_" + uuid.uuid4().hex[:10]
        now = int(time.time())
        raw_json = json.dumps(desc, ensure_ascii=False, separators=(",", ":"))
        if len(raw_json.encode("utf-8")) > 512000:
            return False, "Replay payload exceeds 512KB limit", None
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO verified_replays (id, user_key, user_name, mode_key, board_size, seed, score, max_tile, moves, verified, verify_detail, descriptor_json, created_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        rid,
                        str(user_key or "").strip().lower()[:32],
                        str(user_name or "Guest").strip()[:24],
                        str(stats.get("mode") or desc.get("mode") or "normal")[:24],
                        int(stats.get("boardSize") or desc.get("boardSize") or 4),
                        str(stats.get("seed") or desc.get("seed") or "")[:80],
                        int(stats.get("score") or 0),
                        int(stats.get("maxTile") or 2),
                        int(stats.get("moves") or 0),
                        1 if ok else 0,
                        str(detail)[:200],
                        raw_json,
                        now,
                    ),
                )
        return ok, detail, {
            "id": rid,
            "verified": ok,
            "detail": detail,
            "score": int(stats.get("score") or 0),
            "maxTile": int(stats.get("maxTile") or 2),
            "moves": int(stats.get("moves") or 0),
            "createdAt": now,
        }

    def get_verified_replay(self, replay_id):
        rid = str(replay_id or "").strip()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM verified_replays WHERE id=?", (rid,)).fetchone()
        if not r:
            return None
        return {
            "id": str(r["id"]),
            "userName": str(r["user_name"]),
            "modeKey": str(r["mode_key"]),
            "boardSize": int(r["board_size"]),
            "seed": str(r["seed"]),
            "score": int(r["score"]),
            "maxTile": int(r["max_tile"]),
            "moves": int(r["moves"]),
            "verified": bool(r["verified"]),
            "detail": str(r["verify_detail"]),
            "descriptor": json.loads(r["descriptor_json"] or "{}"),
            "createdAt": int(r["created_at"]),
        }

    # =========================================================
    # NON-AUTO-BAN ANOMALY AUDIT QUEUE (Sec 13.3)
    # =========================================================
    def flag_score_anomaly(self, user_key, user_name, board, score, max_tile, moves, reason):
        aid = "anom_" + uuid.uuid4().hex[:10]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO anomaly_audits (id, user_key, user_name, board, score, max_tile, moves, reason, status, created_at) "
                    "VALUES (?,?,?,?,?,?,?,?,'flagged',?)",
                    (aid, str(user_key or "").lower()[:32], str(user_name or "")[:24], str(board or "normal")[:24], int(score or 0), int(max_tile or 2), int(moves or 0), str(reason or "")[:200], now),
                )
        return aid

    def list_anomaly_audits(self, status="flagged", limit=50):
        lim = max(1, min(100, int(limit or 50)))
        with DB_LOCK:
            with self._connect() as conn:
                if status in ("flagged", "approved", "rejected"):
                    rows = conn.execute("SELECT * FROM anomaly_audits WHERE status=? ORDER BY created_at DESC LIMIT ?", (status, lim)).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM anomaly_audits ORDER BY created_at DESC LIMIT ?", (lim,)).fetchall()
        return [dict(r) for r in rows]

    def resolve_anomaly_audit(self, audit_id, status="approved", note=""):
        st = "rejected" if status == "rejected" else "approved"
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                cur = conn.execute(
                    "UPDATE anomaly_audits SET status=?, reviewer_note=?, resolved_at=? WHERE id=?",
                    (st, str(note or "")[:200], now, str(audit_id or "")[:32]),
                )
                return cur.rowcount > 0

    # =========================================================
    # GLICKO-2 RATING ENGINE (Sec 13.2 — suited for low-activity pools)
    # =========================================================
    @staticmethod
    def _glicko2_step(rating, rd, vol, opp_rating, opp_rd, score, tau=0.5):
        scale = 173.7178
        mu = (rating - 1500.0) / scale
        phi = rd / scale
        mu_j = (opp_rating - 1500.0) / scale
        phi_j = opp_rd / scale

        g_j = 1.0 / math.sqrt(1.0 + 3.0 * (phi_j ** 2) / (math.pi ** 2))
        e_j = 1.0 / (1.0 + math.exp(-g_j * (mu - mu_j)))
        v = 1.0 / max(1e-9, (g_j ** 2) * e_j * (1.0 - e_j))
        delta = v * g_j * (score - e_j)

        a = math.log(max(1e-6, vol ** 2))

        def f(x):
            ex = math.exp(x)
            num = ex * (delta ** 2 - phi ** 2 - v - ex)
            den = 2.0 * ((phi ** 2 + v + ex) ** 2)
            return (num / den) - ((x - a) / (tau ** 2))

        A = a
        if delta ** 2 > phi ** 2 + v:
            B = math.log(delta ** 2 - phi ** 2 - v)
        else:
            k = 1
            while f(a - k * tau) < 0 and k < 20:
                k += 1
            B = a - k * tau

        fA, fB = f(A), f(B)
        for _ in range(30):
            if abs(B - A) < 1e-6:
                break
            C = A + (A - B) * fA / (fB - fA) if abs(fB - fA) > 1e-12 else (A + B) / 2.0
            fC = f(C)
            if fC * fB <= 0:
                A, fA = B, fB
            else:
                fA /= 2.0
            B, fB = C, fC
        new_vol = max(0.02, min(0.15, math.exp(A / 2.0)))
        phi_star = math.sqrt(phi ** 2 + new_vol ** 2)
        new_phi = 1.0 / math.sqrt((1.0 / (phi_star ** 2)) + (1.0 / v))
        new_mu = mu + (new_phi ** 2) * g_j * (score - e_j)
        new_rating = max(400.0, min(3200.0, 1500.0 + scale * new_mu))
        new_rd = max(35.0, min(350.0, scale * new_phi))
        return round(new_rating, 1), round(new_rd, 1), round(new_vol, 5)

    RANK_TIERS_8 = (
        (2150, "Legend", "传奇", "#f59e0b"),
        (2000, "Grandmaster", "宗师", "#dc2626"),
        (1850, "Master", "大师", "#9333ea"),
        (1700, "Diamond", "钻石", "#2563eb"),
        (1550, "Platinum", "铂金", "#0891b2"),
        (1400, "Gold", "黄金", "#ca8a04"),
        (1250, "Silver", "白银", "#64748b"),
        (0, "Bronze", "青铜", "#92400e"),
    )

    @classmethod
    def get_rank_tier(cls, rating, placement_done=True):
        r = float(rating or 1500.0)
        for thr, en, zh, color in cls.RANK_TIERS_8:
            if r >= thr:
                return {"id": en.lower(), "en": en, "zh": zh, "color": color, "provisional": not bool(placement_done)}
        return {"id": "bronze", "en": "Bronze", "zh": "青铜", "color": "#92400e", "provisional": not bool(placement_done)}

    def get_glicko_rating(self, user_key, user_name=""):
        uk = str(user_key or "").strip().lower()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM glicko_ratings WHERE user_key=?", (uk,)).fetchone()
        if not r:
            return {
                "userKey": uk,
                "name": user_name or uk,
                "rating": 1500.0,
                "rd": 350.0,
                "volatility": 0.06,
                "matchesPlayed": 0,
                "wins": 0,
                "losses": 0,
                "draws": 0,
                "placementDone": False,
                "placementRemaining": 5,
                "tier": self.get_rank_tier(1500.0, False),
            }
        mp = int(r["matches_played"] or 0)
        pd = bool(r["placement_done"] or mp >= 5)
        rt = float(r["rating"])
        return {
            "userKey": str(r["user_key"]),
            "name": str(r["user_name"] or uk),
            "rating": rt,
            "rd": float(r["rd"]),
            "volatility": float(r["volatility"]),
            "matchesPlayed": mp,
            "wins": int(r["wins"] or 0),
            "losses": int(r["losses"] or 0),
            "draws": int(r["draws"] or 0),
            "placementDone": pd,
            "placementRemaining": max(0, 5 - mp),
            "tier": self.get_rank_tier(rt, pd),
        }

    def update_glicko2_match(self, key_a, name_a, key_b, name_b, score_a):
        """Record a ranked match result (score_a in {1.0, 0.5, 0.0}) and update both players' Glicko-2 ratings + history."""
        ka = str(key_a or "").strip().lower()[:32]
        kb = str(key_b or "").strip().lower()[:32]
        if not ka or not kb or ka == kb:
            return None
        sa = 1.0 if score_a > 0.75 else (0.0 if score_a < 0.25 else 0.5)
        sb = 1.0 - sa
        now = int(time.time())
        season_id = time.strftime("S%Y-%m", time.gmtime(now))
        with DB_LOCK:
            with self._connect() as conn:
                ra = conn.execute("SELECT * FROM glicko_ratings WHERE user_key=?", (ka,)).fetchone()
                rb = conn.execute("SELECT * FROM glicko_ratings WHERE user_key=?", (kb,)).fetchone()
                cur_a = (float(ra["rating"]), float(ra["rd"]), float(ra["volatility"]), int(ra["matches_played"]), int(ra["wins"]), int(ra["losses"]), int(ra["draws"])) if ra else (1500.0, 350.0, 0.06, 0, 0, 0, 0)
                cur_b = (float(rb["rating"]), float(rb["rd"]), float(rb["volatility"]), int(rb["matches_played"]), int(rb["wins"]), int(rb["losses"]), int(rb["draws"])) if rb else (1500.0, 350.0, 0.06, 0, 0, 0, 0)

                na_r, na_rd, na_v = self._glicko2_step(cur_a[0], cur_a[1], cur_a[2], cur_b[0], cur_b[1], sa)
                nb_r, nb_rd, nb_v = self._glicko2_step(cur_b[0], cur_b[1], cur_b[2], cur_a[0], cur_a[1], sb)

                mp_a, mp_b = cur_a[3] + 1, cur_b[3] + 1
                wa, la, da = cur_a[4] + (1 if sa == 1.0 else 0), cur_a[5] + (1 if sa == 0.0 else 0), cur_a[6] + (1 if sa == 0.5 else 0)
                wb, lb, db_cnt = cur_b[4] + (1 if sb == 1.0 else 0), cur_b[5] + (1 if sb == 0.0 else 0), cur_b[6] + (1 if sb == 0.5 else 0)
                da_val = round(na_r - cur_a[0], 1)
                db_val = round(nb_r - cur_b[0], 1)

                conn.execute(
                    "INSERT OR REPLACE INTO glicko_ratings (user_key, user_name, rating, rd, volatility, matches_played, wins, losses, draws, placement_done, updated_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (ka, str(name_a or ka)[:24], na_r, na_rd, na_v, mp_a, wa, la, da, 1 if mp_a >= 5 else 0, now),
                )
                conn.execute(
                    "INSERT OR REPLACE INTO glicko_ratings (user_key, user_name, rating, rd, volatility, matches_played, wins, losses, draws, placement_done, updated_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (kb, str(name_b or kb)[:24], nb_r, nb_rd, nb_v, mp_b, wb, lb, db_cnt, 1 if mp_b >= 5 else 0, now),
                )
                conn.execute(
                    "INSERT INTO glicko_history (user_key, rating, rd, delta, opponent_name, result, season_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
                    (ka, na_r, na_rd, da_val, str(name_b or kb)[:24], "win" if sa == 1.0 else ("loss" if sa == 0.0 else "draw"), season_id, now),
                )
                conn.execute(
                    "INSERT INTO glicko_history (user_key, rating, rd, delta, opponent_name, result, season_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
                    (kb, nb_r, nb_rd, db_val, str(name_a or ka)[:24], "win" if sb == 1.0 else ("loss" if sb == 0.0 else "draw"), season_id, now),
                )
        return {
            "playerA": {"rating": na_r, "rd": na_rd, "delta": da_val, "matchesPlayed": mp_a, "placementDone": mp_a >= 5, "tier": self.get_rank_tier(na_r, mp_a >= 5)},
            "playerB": {"rating": nb_r, "rd": nb_rd, "delta": db_val, "matchesPlayed": mp_b, "placementDone": mp_b >= 5, "tier": self.get_rank_tier(nb_r, mp_b >= 5)},
        }

    def get_glicko_history(self, user_key, limit=40):
        uk = str(user_key or "").strip().lower()[:32]
        lim = max(1, min(100, int(limit or 40)))
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT rating, rd, delta, opponent_name, result, season_id, created_at FROM glicko_history WHERE user_key=? ORDER BY created_at DESC LIMIT ?",
                    (uk, lim),
                ).fetchall()
        return [
            {"rating": round(float(r["rating"]), 1), "rd": round(float(r["rd"]), 1), "delta": round(float(r["delta"]), 1), "opponent": str(r["opponent_name"]), "result": str(r["result"]), "seasonId": str(r["season_id"]), "createdAt": int(r["created_at"])}
            for r in rows
        ]

    def soft_reset_glicko_season(self, compression=0.75, rd_boost=60.0):
        """Apply seasonal Glicko-2 soft reset pulling extreme ratings 25% toward 1500 & raising RD."""
        now = int(time.time())
        season_id = time.strftime("S%Y-%m", time.gmtime(now))
        updated = 0
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT user_key, rating, rd FROM glicko_ratings").fetchall()
                for r in rows:
                    old_r = float(r["rating"])
                    new_r = round(1500.0 + (old_r - 1500.0) * float(compression), 1)
                    new_rd = round(min(260.0, float(r["rd"]) + float(rd_boost)), 1)
                    conn.execute("UPDATE glicko_ratings SET rating=?, rd=?, updated_at=? WHERE user_key=?", (new_r, new_rd, now, r["user_key"]))
                    conn.execute(
                        "INSERT INTO glicko_history (user_key, rating, rd, delta, opponent_name, result, season_id, created_at) VALUES (?,?,?,?,?,?,?,?)",
                        (r["user_key"], new_r, new_rd, round(new_r - old_r, 1), "Season Reset", "reset", season_id, now),
                    )
                    updated += 1
        return {"ok": True, "seasonId": season_id, "playersReset": updated}

    def list_glicko_leaderboard(self, limit=50):
        lim = max(1, min(100, int(limit or 50)))
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT * FROM glicko_ratings ORDER BY placement_done DESC, rating DESC LIMIT ?",
                    (lim,),
                ).fetchall()
        return [
            {
                "name": str(r["user_name"] or r["user_key"]),
                "rating": round(float(r["rating"]), 1),
                "rd": round(float(r["rd"]), 1),
                "matchesPlayed": int(r["matches_played"]),
                "wins": int(r["wins"]),
                "losses": int(r["losses"]),
                "draws": int(r["draws"]),
                "placementDone": bool(r["placement_done"]),
                "tier": self.get_rank_tier(float(r["rating"]), bool(r["placement_done"])),
            }
            for r in rows
        ]

    # =========================================================
    # BO3 / BO5 MULTI-GAME FIXED-SEED SERIES MATCHES (Sec 13.1)
    # =========================================================
    def create_series_match(self, player_a, player_b, best_of=3, mode_key="normal", seeds=None):
        sid = "ser_" + uuid.uuid4().hex[:8]
        bo = 5 if int(best_of or 3) >= 5 else 3
        mk = str(mode_key or "normal").strip()[:24]
        pa = str(player_a or "PlayerA").strip()[:24]
        pb = str(player_b or "PlayerB").strip()[:24]
        seed_list = []
        if isinstance(seeds, list) and len(seeds) >= bo:
            seed_list = [str(s).strip()[:40] for s in seeds[:bo]]
        else:
            for i in range(bo):
                seed_list.append(f"SER-{sid[-4:].upper()}-G{i+1}")
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO series_matches (id, best_of, player_a, player_b, mode_key, seeds_json, wins_a, wins_b, games_json, status, winner, created_at, updated_at) "
                    "VALUES (?,?,?,?,?,?,0,0,'[]','active','',?,?)",
                    (sid, bo, pa, pb, mk, json.dumps(seed_list), now, now),
                )
        return self.get_series_match(sid)

    def get_series_match(self, series_id):
        sid = str(series_id or "").strip()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM series_matches WHERE id=?", (sid,)).fetchone()
        if not r:
            return None
        return {
            "id": str(r["id"]),
            "bestOf": int(r["best_of"]),
            "neededWins": (int(r["best_of"]) // 2) + 1,
            "playerA": str(r["player_a"]),
            "playerB": str(r["player_b"]),
            "modeKey": str(r["mode_key"]),
            "seeds": json.loads(r["seeds_json"] or "[]"),
            "winsA": int(r["wins_a"]),
            "winsB": int(r["wins_b"]),
            "games": json.loads(r["games_json"] or "[]"),
            "status": str(r["status"]),
            "winner": str(r["winner"]),
            "createdAt": int(r["created_at"]),
            "updatedAt": int(r["updated_at"]),
        }

    def record_series_game(self, series_id, score_a, score_b, max_a=2, max_b=2):
        sid = str(series_id or "").strip()[:32]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM series_matches WHERE id=?", (sid,)).fetchone()
                if not r:
                    return False, "系列赛不存在", None
                if r["status"] != "active":
                    return False, "系列赛已结束", None
                games = json.loads(r["games_json"] or "[]")
                seeds = json.loads(r["seeds_json"] or "[]")
                bo = int(r["best_of"])
                needed = (bo // 2) + 1
                sa, sb = int(score_a or 0), int(score_b or 0)
                wa, wb = int(r["wins_a"]), int(r["wins_b"])
                g_win = "A" if sa > sb else ("B" if sb > sa else "draw")
                if g_win == "A":
                    wa += 1
                elif g_win == "B":
                    wb += 1
                game_idx = len(games) + 1
                games.append({
                    "game": game_idx,
                    "seed": seeds[game_idx - 1] if game_idx - 1 < len(seeds) else f"G{game_idx}",
                    "scoreA": sa,
                    "scoreB": sb,
                    "maxA": int(max_a or 2),
                    "maxB": int(max_b or 2),
                    "winner": g_win,
                    "ts": now,
                })
                status = "active"
                winner = ""
                if wa >= needed:
                    status = "finished"
                    winner = str(r["player_a"])
                elif wb >= needed:
                    status = "finished"
                    winner = str(r["player_b"])
                elif len(games) >= bo:
                    status = "finished"
                    winner = str(r["player_a"]) if wa > wb else (str(r["player_b"]) if wb > wa else "draw")
                conn.execute(
                    "UPDATE series_matches SET wins_a=?, wins_b=?, games_json=?, status=?, winner=?, updated_at=? WHERE id=?",
                    (wa, wb, json.dumps(games), status, winner, now, sid),
                )
        return True, "", self.get_series_match(sid)

    # =========================================================
    # TOURNAMENT LIFECYCLE (REGISTER -> READY -> ACTIVE -> SETTLE -> ARCHIVE)
    # =========================================================
    def register_tournament_player(self, tournament_id, player_key, player_name, player_elo=1200):
        tid = str(tournament_id or "").strip()[:32]
        pk = str(player_key or "").strip().lower()[:32]
        pn = str(player_name or pk).strip()[:24]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                t = conn.execute("SELECT status, min_elo, end_at FROM tournaments WHERE id=?", (tid,)).fetchone()
                if not t:
                    return False, "赛事不存在"
                if t["status"] in ("settled", "archived") or int(t["end_at"] or 0) < now:
                    return False, "赛事已结束报名"
                min_elo = int(t["min_elo"] or 0)
                if min_elo > 0 and int(player_elo or 0) < min_elo:
                    return False, f"参赛资格不满足：需排位分 ≥ {min_elo}"
                conn.execute(
                    "INSERT OR REPLACE INTO tournament_registrations (tournament_id, player_key, player_name, ready, eligible, joined_at) VALUES (?,?,?,1,1,?)",
                    (tid, pk, pn, now),
                )
        return True, ""

    def settle_or_archive_tournament(self, tournament_id, target_status="settled"):
        tid = str(tournament_id or "").strip()[:32]
        st = "archived" if target_status == "archived" else "settled"
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                t = conn.execute("SELECT * FROM tournaments WHERE id=?", (tid,)).fetchone()
                if not t:
                    return False, "赛事不存在", None
                if st == "settled":
                    conn.execute("UPDATE tournaments SET status='settled', settled_at=? WHERE id=?", (now, tid))
                else:
                    conn.execute("UPDATE tournaments SET status='archived', archived_at=? WHERE id=?", (now, tid))
                t2 = conn.execute("SELECT * FROM tournaments WHERE id=?", (tid,)).fetchone()
                hydrated = self._hydrate_tournament_row(conn, t2)
        return True, "", hydrated

    # =========================================================
    # CLUB GOVERNANCE (ROLES, APPLICATIONS, ANNOUNCEMENTS) (Sec 19)
    # =========================================================
    def set_club_member_role(self, club_id, actor_key, target_key, new_role):
        cid = str(club_id or "").strip()[:32]
        ak = str(actor_key or "").strip().lower()[:32]
        tk = str(target_key or "").strip().lower()[:32]
        role = str(new_role or "member").strip().lower()
        if role not in ("officer", "member"):
            return False, "角色只能为 officer 或 member"
        with DB_LOCK:
            with self._connect() as conn:
                actor = conn.execute("SELECT role FROM club_members WHERE club_id=? AND user_key=?", (cid, ak)).fetchone()
                if not actor or str(actor["role"]) != "owner":
                    return False, "仅战队创始人可调整成员职位"
                target = conn.execute("SELECT role FROM club_members WHERE club_id=? AND user_key=?", (cid, tk)).fetchone()
                if not target:
                    return False, "目标成员不在战队中"
                if str(target["role"]) == "owner":
                    return False, "不能修改创始人角色"
                conn.execute("UPDATE club_members SET role=? WHERE club_id=? AND user_key=?", (role, cid, tk))
        return True, ""

    def apply_to_club(self, club_id, user_key, user_name, message=""):
        cid = str(club_id or "").strip()[:32]
        uk = str(user_key or "").strip().lower()[:32]
        un = str(user_name or uk).strip()[:24]
        msg = str(message or "").strip()[:160]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                if not conn.execute("SELECT 1 FROM clubs WHERE id=?", (cid,)).fetchone():
                    return False, "战队不存在"
                if conn.execute("SELECT 1 FROM club_members WHERE club_id=? AND user_key=?", (cid, uk)).fetchone():
                    return False, "你已是该战队成员"
                conn.execute(
                    "INSERT OR REPLACE INTO club_applications (club_id, user_key, user_name, message, status, created_at) VALUES (?,?,?,?,'pending',?)",
                    (cid, uk, un, msg, now),
                )
        return True, ""

    def review_club_application(self, club_id, actor_key, applicant_key, approve=True):
        cid = str(club_id or "").strip()[:32]
        ak = str(actor_key or "").strip().lower()[:32]
        tk = str(applicant_key or "").strip().lower()[:32]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                actor = conn.execute("SELECT role FROM club_members WHERE club_id=? AND user_key=?", (cid, ak)).fetchone()
                if not actor or str(actor["role"]) not in ("owner", "officer"):
                    return False, "需要队长或管理员权限"
                app = conn.execute("SELECT user_name FROM club_applications WHERE club_id=? AND user_key=? AND status='pending'", (cid, tk)).fetchone()
                if not app:
                    return False, "未找到待审批申请"
                new_st = "approved" if approve else "rejected"
                conn.execute("UPDATE club_applications SET status=? WHERE club_id=? AND user_key=?", (new_st, cid, tk))
                if approve:
                    conn.execute(
                        "INSERT OR IGNORE INTO club_members (club_id, user_key, user_name, role, weekly_score, joined_at) VALUES (?,?,?,'member',0,?)",
                        (cid, tk, str(app["user_name"]), now),
                    )
        return True, ""

    def list_club_applications(self, club_id, actor_key):
        cid = str(club_id or "").strip()[:32]
        ak = str(actor_key or "").strip().lower()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                actor = conn.execute("SELECT role FROM club_members WHERE club_id=? AND user_key=?", (cid, ak)).fetchone()
                if not actor or str(actor["role"]) not in ("owner", "officer"):
                    return False, "权限不足", []
                rows = conn.execute(
                    "SELECT user_key, user_name, message, status, created_at FROM club_applications WHERE club_id=? AND status='pending' ORDER BY created_at DESC LIMIT 50",
                    (cid,),
                ).fetchall()
        return True, "", [dict(r) for r in rows]

    def post_club_announcement(self, club_id, actor_key, actor_name, content, pinned=False):
        cid = str(club_id or "").strip()[:32]
        ak = str(actor_key or "").strip().lower()[:32]
        txt = str(content or "").strip()[:300]
        if not txt:
            return False, "公告内容不能为空", None
        aid = "ann_" + uuid.uuid4().hex[:8]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                actor = conn.execute("SELECT role FROM club_members WHERE club_id=? AND user_key=?", (cid, ak)).fetchone()
                if not actor or str(actor["role"]) not in ("owner", "officer"):
                    return False, "仅队长或管理员可发布战队公告", None
                conn.execute(
                    "INSERT INTO club_announcements (id, club_id, author_name, content, pinned, created_at) VALUES (?,?,?,?,?,?)",
                    (aid, cid, str(actor_name or ak)[:24], txt, 1 if pinned else 0, now),
                )
        return True, "", {"id": aid, "clubId": cid, "author": actor_name, "content": txt, "pinned": bool(pinned), "createdAt": now}

    def list_club_announcements(self, club_id, limit=20):
        cid = str(club_id or "").strip()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT id, author_name, content, pinned, created_at FROM club_announcements WHERE club_id=? ORDER BY pinned DESC, created_at DESC LIMIT ?",
                    (cid, max(1, min(50, int(limit or 20)))),
                ).fetchall()
        return [{"id": str(r["id"]), "author": str(r["author_name"]), "content": str(r["content"]), "pinned": bool(r["pinned"]), "createdAt": int(r["created_at"])} for r in rows]

    # =========================================================
    # SEED CHALLENGE LEADERBOARD & UNIFIED COMMUNITY CONTENT HUB
    # =========================================================
    def submit_seed_score(self, seed, mode_key, player_key, player_name, avatar, score, max_tile, moves, verified=False):
        sd = str(seed or "").strip()[:120]
        if not sd:
            return False, "种子不能为空"
        mk = str(mode_key or "normal").strip().lower()[:24]
        pk = str(player_key or player_name or "guest").strip().lower()[:32]
        pn = str(player_name or "Guest").strip()[:24]
        sc = max(0, int(score or 0))
        mt = max(2, int(max_tile or 2))
        mv = max(0, int(moves or 0))
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                prev = conn.execute(
                    "SELECT score, verified FROM seed_leaderboard WHERE seed=? AND mode_key=? AND player_key=?",
                    (sd, mk, pk),
                ).fetchone()
                if not prev or sc > int(prev["score"] or 0) or (verified and not prev["verified"]):
                    conn.execute(
                        "INSERT OR REPLACE INTO seed_leaderboard (seed, mode_key, player_key, player_name, avatar, score, max_tile, moves, verified, updated_at) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?)",
                        (sd, mk, pk, pn, str(avatar or "tile2048")[:128], sc, mt, mv, 1 if verified else 0, now),
                    )
        return True, ""

    def get_seed_leaderboard(self, seed, mode_key="normal", limit=30):
        sd = str(seed or "").strip()[:120]
        mk = str(mode_key or "normal").strip().lower()[:24]
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT player_name, avatar, score, max_tile, moves, verified, updated_at FROM seed_leaderboard "
                    "WHERE seed=? AND mode_key=? ORDER BY score DESC, max_tile DESC, moves ASC LIMIT ?",
                    (sd, mk, max(1, min(100, int(limit or 30)))),
                ).fetchall()
        return [
            {
                "rank": idx + 1,
                "name": str(r["player_name"]),
                "avatar": str(r["avatar"]),
                "score": int(r["score"]),
                "maxTile": int(r["max_tile"]),
                "moves": int(r["moves"]),
                "verified": bool(r["verified"]),
                "updatedAt": int(r["updated_at"]),
            }
            for idx, r in enumerate(rows)
        ]

    VALID_COMMUNITY_KINDS = ("ruleset", "endgame", "seed", "replay", "ai_dna", "ai_model", "experiment", "challenge", "tournament", "theme")

    def create_community_item(self, kind, author_key, author_name, title, summary="", tags=None, payload=None, visibility="public"):
        kd = str(kind or "").strip().lower()
        if kd not in self.VALID_COMMUNITY_KINDS:
            return False, "不支持的内容类型", None
        ti = str(title or "").strip()[:60]
        if len(ti) < 2:
            return False, "标题至少需要 2 个字符", None
        sm = str(summary or "").strip()[:240]
        vis = "unlisted" if visibility == "unlisted" else "public"
        clean_tags = [str(t).strip()[:16] for t in (tags or [])[:8] if str(t).strip()] if isinstance(tags, list) else []
        pjson = json.dumps(payload if isinstance(payload, (dict, list)) else {}, ensure_ascii=False, separators=(",", ":"))
        if len(pjson.encode("utf-8")) > 128000:
            return False, "内容体积超过 128KB 安全上限", None
        cid = "hub_" + uuid.uuid4().hex[:10]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO community_items (id, kind, author_key, author_name, title, summary, tags_json, version, visibility, payload_json, likes, views, created_at, updated_at) "
                    "VALUES (?,?,?,?,?,?,?,1,?,?,0,0,?,?)",
                    (cid, kd, str(author_key or "").lower()[:32], str(author_name or "Guest")[:24], ti, sm, json.dumps(clean_tags, ensure_ascii=False), vis, pjson, now, now),
                )
        return True, "", self.get_community_item(cid)

    def get_community_item(self, item_id):
        cid = str(item_id or "").strip()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM community_items WHERE id=?", (cid,)).fetchone()
        if not r:
            return None
        return {
            "id": str(r["id"]),
            "kind": str(r["kind"]),
            "author": str(r["author_name"]),
            "title": str(r["title"]),
            "summary": str(r["summary"]),
            "tags": json.loads(r["tags_json"] or "[]"),
            "version": int(r["version"]),
            "visibility": str(r["visibility"]),
            "payload": json.loads(r["payload_json"] or "{}"),
            "likes": int(r["likes"]),
            "views": int(r["views"]),
            "createdAt": int(r["created_at"]),
            "updatedAt": int(r["updated_at"]),
        }

    def list_community_items(self, kind="all", query="", sort="new", page=1, page_size=24):
        kd = str(kind or "all").strip().lower()
        q = str(query or "").strip().lower()
        pg = max(1, int(page or 1))
        ps = max(1, min(60, int(page_size or 24)))
        where = ["visibility = 'public'"]
        params = []
        if kd in self.VALID_COMMUNITY_KINDS:
            where.append("kind = ?")
            params.append(kd)
        if q:
            where.append("(LOWER(title) LIKE ? OR LOWER(summary) LIKE ? OR LOWER(author_name) LIKE ? OR LOWER(tags_json) LIKE ?)")
            like = f"%{q}%"
            params.extend([like, like, like, like])
        order_sql = "likes DESC, views DESC, created_at DESC" if sort == "hot" else "created_at DESC"
        where_sql = "WHERE " + " AND ".join(where)
        with DB_LOCK:
            with self._connect() as conn:
                total = conn.execute(f"SELECT COUNT(*) AS c FROM community_items {where_sql}", tuple(params)).fetchone()["c"]
                rows = conn.execute(
                    f"SELECT id, kind, author_name, title, summary, tags_json, version, likes, views, created_at, updated_at "
                    f"FROM community_items {where_sql} ORDER BY {order_sql} LIMIT ? OFFSET ?",
                    tuple(params) + (ps, (pg - 1) * ps),
                ).fetchall()
        return {
            "total": int(total or 0),
            "page": pg,
            "pageSize": ps,
            "items": [
                {
                    "id": str(r["id"]),
                    "kind": str(r["kind"]),
                    "author": str(r["author_name"]),
                    "title": str(r["title"]),
                    "summary": str(r["summary"]),
                    "tags": json.loads(r["tags_json"] or "[]"),
                    "version": int(r["version"]),
                    "likes": int(r["likes"]),
                    "views": int(r["views"]),
                    "createdAt": int(r["created_at"]),
                }
                for r in rows
            ],
        }

    def like_community_item(self, item_id):
        cid = str(item_id or "").strip()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                cur = conn.execute("UPDATE community_items SET likes = likes + 1 WHERE id=?", (cid,))
                if cur.rowcount <= 0:
                    return False, 0
                row = conn.execute("SELECT likes FROM community_items WHERE id=?", (cid,)).fetchone()
        return True, int(row["likes"]) if row else 0

    # =========================================================
    # ARENA EVOLUTION v2.0.0: ASYNC GHOST CHALLENGES (Sec 4.3)
    # =========================================================
    @staticmethod
    def _sanitize_ghost_timeline(raw_tl):
        """Keep strictly non-spoiling milestone progress [{move, score, maxTile, elapsedSec}] — zero future spawn info!"""
        if not isinstance(raw_tl, list):
            return []
        out = []
        for pt in raw_tl[:120]:
            if not isinstance(pt, dict):
                continue
            out.append({
                "move": max(0, min(50000, int(pt.get("move") or 0))),
                "score": max(0, min(50000000, int(pt.get("score") or 0))),
                "maxTile": max(2, min(131072, int(pt.get("maxTile") or 2))),
                "elapsedSec": max(0, min(86400, int(pt.get("elapsedSec") or 0))),
            })
        return out

    def _row_to_challenge(self, r):
        now = int(time.time())
        st = str(r["status"])
        if st == "open" and int(r["expires_at"]) < now:
            st = "expired"
        return {
            "id": str(r["id"]),
            "code": str(r["code"]),
            "challenger": str(r["challenger_name"]),
            "opponent": str(r["opponent_name"]),
            "modeKey": str(r["mode_key"]),
            "ruleVersion": str(r["rule_version"]),
            "format": str(r["format"]),
            "seed": str(r["seed"]),
            "targetTile": int(r["target_tile"]),
            "moveLimit": int(r["move_limit"]),
            "timeLimitSec": int(r["time_limit_sec"]),
            "challengerScore": int(r["challenger_score"]),
            "challengerTile": int(r["challenger_tile"]),
            "challengerMoves": int(r["challenger_moves"]),
            "challengerGhost": json.loads(r["challenger_ghost_json"] or "[]"),
            "challengerReplayId": str(r["challenger_replay_id"]),
            "opponentScore": int(r["opponent_score"]),
            "opponentTile": int(r["opponent_tile"]),
            "opponentMoves": int(r["opponent_moves"]),
            "opponentGhost": json.loads(r["opponent_ghost_json"] or "[]"),
            "opponentReplayId": str(r["opponent_replay_id"]),
            "status": st,
            "winner": str(r["winner"]),
            "expiresAt": int(r["expires_at"]),
            "createdAt": int(r["created_at"]),
            "settledAt": int(r["settled_at"]),
        }

    def create_async_challenge(
        self, challenger_key, challenger_name, seed, mode_key="normal", fmt="score",
        score=0, max_tile=2, moves=0, ghost_timeline=None, replay_id="",
        target_tile=2048, move_limit=0, time_limit_sec=0, ttl_hours=72, opponent_name=""
    ):
        cid = "ach_" + uuid.uuid4().hex[:10]
        code = ("CH" + uuid.uuid4().hex[:6]).upper()
        now = int(time.time())
        exp = now + max(1, min(336, int(ttl_hours or 72))) * 3600
        ghost = self._sanitize_ghost_timeline(ghost_timeline)
        valid_fmt = fmt if fmt in ("score", "target_tile", "fixed_moves", "fixed_time", "endgame") else "score"
        ck = str(challenger_key or challenger_name or "guest").strip().lower()[:32]
        cn = str(challenger_name or "Challenger").strip()[:24]
        on = str(opponent_name or "").strip()[:24]
        ok = on.lower() if on else ""
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO async_challenges (id, code, challenger_key, challenger_name, opponent_key, opponent_name, mode_key, rule_version, format, seed, target_tile, move_limit, time_limit_sec, challenger_score, challenger_tile, challenger_moves, challenger_ghost_json, challenger_replay_id, status, expires_at, created_at) "
                    "VALUES (?,?,?,?,?,?,?,'2.0',?,?,?,?,?,?,?,?,?,?,'open',?,?)",
                    (cid, code, ck, cn, ok, on, str(mode_key or "normal")[:24], valid_fmt, str(seed or "2048")[:80], int(target_tile or 2048), int(move_limit or 0), int(time_limit_sec or 0), max(0, int(score or 0)), max(2, int(max_tile or 2)), max(0, int(moves or 0)), json.dumps(ghost, separators=(",", ":")), str(replay_id or "")[:32], exp, now),
                )
        if ok and ok != ck:
            self.create_notification(ok, "challenge", f"{cn} challenged you!", f"Same-seed {mode_key} duel (Code {code})", f"/?challenge={code}")
        return self.get_async_challenge(code=code)

    def get_async_challenge(self, code="", challenge_id=""):
        with DB_LOCK:
            with self._connect() as conn:
                if code:
                    r = conn.execute("SELECT * FROM async_challenges WHERE code=?", (str(code).strip().upper()[:16],)).fetchone()
                else:
                    r = conn.execute("SELECT * FROM async_challenges WHERE id=?", (str(challenge_id).strip()[:32],)).fetchone()
        return self._row_to_challenge(r) if r else None

    def list_async_challenges(self, user_key="", limit=25):
        uk = str(user_key or "").strip().lower()[:32]
        lim = max(1, min(60, int(limit or 25)))
        with DB_LOCK:
            with self._connect() as conn:
                if uk:
                    rows = conn.execute(
                        "SELECT * FROM async_challenges WHERE challenger_key=? OR opponent_key=? ORDER BY created_at DESC LIMIT ?",
                        (uk, uk, lim),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        "SELECT * FROM async_challenges ORDER BY created_at DESC LIMIT ?",
                        (lim,),
                    ).fetchall()
        return [self._row_to_challenge(r) for r in rows]

    def complete_async_challenge(self, code, opponent_key, opponent_name, score, max_tile, moves, ghost_timeline=None, replay_id=""):
        cd = str(code or "").strip().upper()[:16]
        ok = str(opponent_key or opponent_name or "guest").strip().lower()[:32]
        on = str(opponent_name or "Opponent").strip()[:24]
        now = int(time.time())
        ghost = self._sanitize_ghost_timeline(ghost_timeline)
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM async_challenges WHERE code=?", (cd,)).fetchone()
                if not r:
                    return False, "Challenge not found", None
                if str(r["status"]) != "open":
                    return False, f"Challenge already {r['status']}", None
                if int(r["expires_at"]) < now:
                    conn.execute("UPDATE async_challenges SET status='expired' WHERE id=?", (r["id"],))
                    return False, "Challenge expired", None
                if str(r["challenger_key"]) == ok:
                    return False, "Cannot complete your own challenge", None
                c_sc, o_sc = int(r["challenger_score"]), max(0, int(score or 0))
                c_mv, o_mv = int(r["challenger_moves"]), max(0, int(moves or 0))
                fmt = str(r["format"])
                if fmt == "target_tile":
                    # Fewest moves to reach target tile wins; fallback to higher tile/score
                    c_hit = int(r["challenger_tile"]) >= int(r["target_tile"])
                    o_hit = int(max_tile or 2) >= int(r["target_tile"])
                    if c_hit and not o_hit:
                        winner = "challenger"
                    elif o_hit and not c_hit:
                        winner = "opponent"
                    elif c_hit and o_hit:
                        winner = "challenger" if c_mv < o_mv else ("opponent" if o_mv < c_mv else "draw")
                    else:
                        winner = "challenger" if c_sc > o_sc else ("opponent" if o_sc > c_sc else "draw")
                else:
                    winner = "challenger" if c_sc > o_sc else ("opponent" if o_sc > c_sc else "draw")
                conn.execute(
                    "UPDATE async_challenges SET opponent_key=?, opponent_name=?, opponent_score=?, opponent_tile=?, opponent_moves=?, opponent_ghost_json=?, opponent_replay_id=?, status='settled', winner=?, settled_at=? WHERE id=?",
                    (ok, on, o_sc, max(2, int(max_tile or 2)), o_mv, json.dumps(ghost, separators=(",", ":")), str(replay_id or "")[:32], winner, now, r["id"]),
                )
        ch = self.get_async_challenge(code=cd)
        if ch:
            ck = str(r["challenger_key"])
            is_ai_ghost = ck == "__seed_benchmark__" or ok == "__seed_benchmark__"
            if not is_ai_ghost:
                sa = 1.0 if winner == "challenger" else (0.0 if winner == "opponent" else 0.5)
                self.update_glicko2_match(ck, str(r["challenger_name"]), ok, on, sa)
            self.create_notification(
                ck,
                "challenge_settled",
                f"Challenge {cd} settled vs {on}",
                f"{ch['challengerScore']} vs {ch['opponentScore']} · Winner: {winner}",
                f"/?challenge={cd}",
            )
        return True, "", ch

    # =========================================================
    # CONFIGURABLE CUPS (Daily / Weekly / Monthly / Community, Sec 4.5)
    # =========================================================
    def ensure_default_cups(self):
        now = int(time.time())
        day_str = time.strftime("%Y-%m-%d", time.gmtime(now))
        wk_str = time.strftime("%Y-W%W", time.gmtime(now))
        mo_str = time.strftime("%Y-%m", time.gmtime(now))
        defaults = [
            (f"cup_daily_{day_str}", "daily", f"Daily Cup · {day_str}", "normal", "points", f"DAILY-CUP-{day_str}", now + 86400),
            (f"cup_weekly_{wk_str}", "weekly", f"Weekly Championship · {wk_str}", "normal", "points", f"WEEKLY-CUP-{wk_str}", now + 7 * 86400),
            (f"cup_monthly_{mo_str}", "monthly", f"Monthly Tournament · {mo_str}", "normal", "elimination", f"MONTHLY-CUP-{mo_str}", now + 30 * 86400),
        ]
        with DB_LOCK:
            with self._connect() as conn:
                for cid, ctype, title, mk, fmt, seed, ends in defaults:
                    conn.execute(
                        "INSERT OR IGNORE INTO cup_configs (id, cup_type, title, mode_key, rule_version, format, seed, config_json, status, starts_at, ends_at, created_at) "
                        "VALUES (?,?,?,?,'2.0',?,?,'{}','active',?,?,?)",
                        (cid, ctype, title, mk, fmt, seed, now, ends, now),
                    )

    def list_cups(self, status="all", limit=24):
        self.ensure_default_cups()
        lim = max(1, min(60, int(limit or 24)))
        with DB_LOCK:
            with self._connect() as conn:
                if status in ("active", "settled", "archived"):
                    rows = conn.execute("SELECT * FROM cup_configs WHERE status=? ORDER BY created_at DESC LIMIT ?", (status, lim)).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM cup_configs ORDER BY created_at DESC LIMIT ?", (lim,)).fetchall()
        return [
            {
                "id": str(r["id"]),
                "cupType": str(r["cup_type"]),
                "title": str(r["title"]),
                "modeKey": str(r["mode_key"]),
                "ruleVersion": str(r["rule_version"]),
                "format": str(r["format"]),
                "seed": str(r["seed"]),
                "config": json.loads(r["config_json"] or "{}"),
                "status": str(r["status"]),
                "champion": str(r["champion_name"]),
                "championScore": int(r["champion_score"]),
                "startsAt": int(r["starts_at"]),
                "endsAt": int(r["ends_at"]),
            }
            for r in rows
        ]

    def create_cup_config(self, cup_type, title, mode_key="normal", fmt="points", seed="", duration_hours=72, config=None):
        cid = "cup_" + uuid.uuid4().hex[:10]
        now = int(time.time())
        ct = cup_type if cup_type in ("daily", "weekly", "monthly", "community") else "community"
        ti = str(title or "Community Cup").strip()[:60]
        sd = str(seed or f"CUP-{uuid.uuid4().hex[:6].upper()}")[:64]
        ends = now + max(1, min(720, int(duration_hours or 72))) * 3600
        cfg_json = json.dumps(config if isinstance(config, dict) else {}, ensure_ascii=False)
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO cup_configs (id, cup_type, title, mode_key, rule_version, format, seed, config_json, status, starts_at, ends_at, created_at) "
                    "VALUES (?,?,?,?,'2.0',?,?,?,'active',?,?,?)",
                    (cid, ct, ti, str(mode_key or "normal")[:24], str(fmt or "points")[:24], sd, cfg_json, now, ends, now),
                )
                row = conn.execute("SELECT * FROM cup_configs WHERE id=?", (cid,)).fetchone()
        if row:
            return {
                "id": str(row["id"]), "cupType": str(row["cup_type"]), "title": str(row["title"]),
                "modeKey": str(row["mode_key"]), "ruleVersion": str(row["rule_version"]), "format": str(row["format"]),
                "seed": str(row["seed"]), "config": json.loads(row["config_json"] or "{}"), "status": str(row["status"]),
                "startsAt": int(row["starts_at"]), "endsAt": int(row["ends_at"]), "championName": str(row["champion_name"] or ""),
                "championScore": int(row["champion_score"] or 0), "createdAt": int(row["created_at"]),
            }
        return self.list_cups("all", 30)[0]

    def settle_cup_config(self, cup_id, champion_name="", champion_score=0):
        cid = str(cup_id or "").strip()[:48]
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM cup_configs WHERE id=?", (cid,)).fetchone()
                if not r:
                    return False, "Cup not found"
                # If no explicit champion passed, pull top verified entry from seed_leaderboard
                champ = str(champion_name or "").strip()[:24]
                csc = int(champion_score or 0)
                if not champ:
                    top = conn.execute(
                        "SELECT player_name, score FROM seed_leaderboard WHERE seed=? AND mode_key=? ORDER BY score DESC LIMIT 1",
                        (r["seed"], r["mode_key"]),
                    ).fetchone()
                    if top:
                        champ = str(top["player_name"])
                        csc = int(top["score"])
                conn.execute(
                    "UPDATE cup_configs SET status='settled', champion_name=?, champion_score=? WHERE id=?",
                    (champ, csc, cid),
                )
        return True, ""

    # =========================================================
    # MATCH TOKENS (TTL) & COMPETITIVE APPEALS (Sec 4.6)
    # =========================================================
    def issue_match_token(self, user_key, mode_key, seed, context_id="", ttl_sec=3600):
        tok = "mtk_" + secrets.token_urlsafe(18)
        now = int(time.time())
        exp = now + max(60, min(86400, int(ttl_sec or 3600)))
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute("DELETE FROM match_tokens WHERE expires_at < ?", (now,))
                conn.execute(
                    "INSERT INTO match_tokens (token, user_key, mode_key, rule_version, seed, context_id, used, created_at, expires_at) VALUES (?,?,?,'2.0',?,?,0,?,?)",
                    (tok, str(user_key or "guest").lower()[:32], str(mode_key or "normal")[:24], str(seed or "2048")[:80], str(context_id or "")[:48], now, exp),
                )
        return {"token": tok, "ruleVersion": "2.0", "expiresAt": exp}

    def consume_match_token(self, token, user_key, seed=""):
        t = str(token or "").strip()[:64]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM match_tokens WHERE token=?", (t,)).fetchone()
                if not r:
                    return False, "Invalid match token"
                if int(r["used"]) != 0:
                    return False, "Match token already consumed"
                if int(r["expires_at"]) < now:
                    return False, "Match token expired"
                if str(r["user_key"]) != str(user_key or "guest").lower()[:32]:
                    return False, "Match token belongs to another user"
                if seed and str(r["seed"]) != str(seed)[:80]:
                    return False, "Seed mismatch for match token"
                conn.execute("UPDATE match_tokens SET used=1 WHERE token=?", (t,))
        return True, ""

    def submit_appeal(self, user_key, user_name, reason, anomaly_id=0, replay_id=""):
        uk = str(user_key or "").strip().lower()[:32]
        un = str(user_name or uk)[:24]
        rs = str(reason or "").strip()[:600]
        if len(rs) < 5:
            return False, "Appeal reason must be at least 5 characters", None
        now = int(time.time())
        anom_str = str(anomaly_id or "").strip()[:48]
        try:
            anom_int = int(anom_str) if anom_str.isdigit() else 0
        except Exception:
            anom_int = 0
        with DB_LOCK:
            with self._connect() as conn:
                cur = conn.execute(
                    "INSERT INTO appeals (user_key, user_name, anomaly_id, anomaly_ref, replay_id, reason, status, created_at) VALUES (?,?,?,?,?,?,'pending',?)",
                    (uk, un, anom_int, anom_str, str(replay_id or "")[:32], rs, now),
                )
                aid = int(cur.lastrowid)
        return True, "", {"id": aid, "status": "pending", "anomalyRef": anom_str, "createdAt": now}

    def list_appeals(self, status="all", limit=50):
        lim = max(1, min(100, int(limit or 50)))
        with DB_LOCK:
            with self._connect() as conn:
                if status in ("pending", "approved", "rejected"):
                    rows = conn.execute("SELECT * FROM appeals WHERE status=? ORDER BY created_at DESC LIMIT ?", (status, lim)).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM appeals ORDER BY created_at DESC LIMIT ?", (lim,)).fetchall()
        return [
            {
                "id": int(r["id"]),
                "userKey": str(r["user_key"]),
                "userName": str(r["user_name"]),
                "anomalyId": str(r["anomaly_ref"] or r["anomaly_id"] or ""),
                "replayId": str(r["replay_id"]),
                "reason": str(r["reason"]),
                "status": str(r["status"]),
                "reviewerNote": str(r["reviewer_note"]),
                "createdAt": int(r["created_at"]),
                "resolvedAt": int(r["resolved_at"]),
            }
            for r in rows
        ]

    def resolve_appeal(self, appeal_id, status, reviewer_note=""):
        st = "approved" if status == "approved" else "rejected"
        now = int(time.time())
        try:
            aid = int(appeal_id)
        except (TypeError, ValueError):
            return False
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM appeals WHERE id=?", (aid,)).fetchone()
                if not r:
                    return False
                conn.execute(
                    "UPDATE appeals SET status=?, reviewer_note=?, resolved_at=? WHERE id=?",
                    (st, str(reviewer_note or "")[:240], now, aid),
                )
                aref = str(r["anomaly_ref"] or "").strip() or (str(r["anomaly_id"]) if int(r["anomaly_id"] or 0) > 0 else "")
                if st == "approved" and aref:
                    conn.execute(
                        "UPDATE anomaly_audits SET status='cleared', reviewer_note=?, resolved_at=? WHERE id=?",
                        (f"Cleared via appeal #{aid}", now, aref),
                    )
        self.create_notification(str(r["user_key"]), "appeal", f"Appeal #{aid} {st}", str(reviewer_note or f"Your appeal was {st}."), "")
        return True

    # =========================================================
    # PUZZLE RUSH LEADERBOARD (Sec 8.3 & v3.0 5 Formats)
    # =========================================================
    VALID_PUZZLE_RUSH_VARIANTS = ("timed_3m", "timed_5m", "survival_3lives", "untimed", "daily_endgame")

    def submit_puzzle_rush(self, variant, player_key, player_name, solved_count, streak_best=0, duration_sec=0, avatar=""):
        var = variant if variant in self.VALID_PUZZLE_RUSH_VARIANTS else "timed_3m"
        pk = str(player_key or player_name or "guest").strip().lower()[:32]
        pn = str(player_name or "Guest").strip()[:24]
        sc = max(0, min(500, int(solved_count or 0)))
        sb = max(0, min(500, int(streak_best or sc)))
        dur = max(1, min(3600, int(duration_sec or 1)))
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO puzzle_rush_scores (variant, player_key, player_name, avatar, solved_count, streak_best, duration_sec, created_at) VALUES (?,?,?,?,?,?,?,?)",
                    (var, pk, pn, str(avatar or "")[:32], sc, sb, dur, now),
                )
        return True

    def list_puzzle_rush_leaderboard(self, variant="timed_3m", limit=30):
        var = variant if variant in self.VALID_PUZZLE_RUSH_VARIANTS else "timed_3m"
        lim = max(1, min(100, int(limit or 30)))
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT p1.player_key, p1.player_name, p1.avatar, p1.solved_count AS solved, p1.streak_best AS streak, p1.duration_sec AS dur, p1.created_at AS ts "
                    "FROM puzzle_rush_scores p1 WHERE p1.variant=? "
                    "ORDER BY p1.solved_count DESC, p1.duration_sec ASC, p1.created_at DESC",
                    (var,),
                ).fetchall()
        seen = set()
        best_rows = []
        for r in rows:
            pk = str(r["player_key"])
            if pk in seen:
                continue
            seen.add(pk)
            best_rows.append(r)
            if len(best_rows) >= lim:
                break
        return [
            {"rank": i + 1, "name": str(r["player_name"]), "avatar": str(r["avatar"]), "solved": int(r["solved"]), "streak": int(r["streak"]), "durationSec": int(r["dur"]), "createdAt": int(r["ts"])}
            for i, r in enumerate(best_rows)
        ]

    # =========================================================
    # NOTIFICATIONS, PRIVACY, SESSION DEVICES & FEATURE FLAGS (Sec 10, 18, 20)
    # =========================================================
    def create_notification(self, user_key, kind, title, body="", link=""):
        uk = str(user_key or "").strip().lower()[:32]
        if not uk:
            return None
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                cur = conn.execute(
                    "INSERT INTO notifications (user_key, kind, title, body, link, is_read, created_at) VALUES (?,?,?,?,?,0,?)",
                    (uk, str(kind or "system")[:24], str(title or "")[:100], str(body or "")[:300], str(link or "")[:180], now),
                )
                return int(cur.lastrowid)

    def list_notifications(self, user_key, limit=30):
        uk = str(user_key or "").strip().lower()[:32]
        lim = max(1, min(100, int(limit or 30)))
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT id, kind, title, body, link, is_read, created_at FROM notifications WHERE user_key=? ORDER BY created_at DESC LIMIT ?",
                    (uk, lim),
                ).fetchall()
                unread = conn.execute("SELECT COUNT(*) AS c FROM notifications WHERE user_key=? AND is_read=0", (uk,)).fetchone()["c"]
        return {
            "unread": int(unread or 0),
            "items": [
                {"id": int(r["id"]), "kind": str(r["kind"]), "title": str(r["title"]), "body": str(r["body"]), "link": str(r["link"]), "isRead": bool(r["is_read"]), "createdAt": int(r["created_at"])}
                for r in rows
            ],
        }

    def mark_notifications_read(self, user_key, notif_id=0):
        uk = str(user_key or "").strip().lower()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                if int(notif_id or 0) > 0:
                    conn.execute("UPDATE notifications SET is_read=1 WHERE user_key=? AND id=?", (uk, int(notif_id)))
                else:
                    conn.execute("UPDATE notifications SET is_read=1 WHERE user_key=?", (uk,))

    def get_user_privacy(self, user_key):
        uk = str(user_key or "").strip().lower()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM user_privacy WHERE user_key=?", (uk,)).fetchone()
        if not r:
            return {"profileVisibility": "public", "showOnline": True, "allowChallenges": True, "analyticsOptOut": False}
        return {
            "profileVisibility": str(r["profile_visibility"] or "public"),
            "showOnline": bool(r["show_online"]),
            "allowChallenges": bool(r["allow_challenges"]),
            "analyticsOptOut": bool(r["analytics_opt_out"]) if "analytics_opt_out" in r.keys() else False,
        }

    def set_user_privacy(self, user_key, visibility="public", show_online=True, allow_challenges=True, analytics_opt_out=False):
        uk = str(user_key or "").strip().lower()[:32]
        vis = visibility if visibility in ("public", "friends", "private") else "public"
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO user_privacy (user_key, profile_visibility, show_online, allow_challenges, analytics_opt_out, updated_at) VALUES (?,?,?,?,?,?) "
                    "ON CONFLICT(user_key) DO UPDATE SET profile_visibility=excluded.profile_visibility, show_online=excluded.show_online, allow_challenges=excluded.allow_challenges, analytics_opt_out=excluded.analytics_opt_out, updated_at=excluded.updated_at",
                    (uk, vis, 1 if show_online else 0, 1 if allow_challenges else 0, 1 if analytics_opt_out else 0, now),
                )
        return self.get_user_privacy(uk)

    def list_user_sessions(self, user_key, current_token_hash=""):
        uk = str(user_key or "").strip().lower()[:32]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    "SELECT token_hash, device_label, created_at, expires_at FROM auth_sessions WHERE user_key=? AND expires_at > ? ORDER BY created_at DESC",
                    (uk, now),
                ).fetchall()
        return [
            {
                "sessionId": str(r["token_hash"])[:12],
                "deviceLabel": str(r["device_label"] or "Web Browser"),
                "createdAt": int(r["created_at"]),
                "expiresAt": int(r["expires_at"]),
                "isCurrent": bool(current_token_hash and str(r["token_hash"]) == str(current_token_hash)),
            }
            for r in rows
        ]

    def revoke_session_by_prefix(self, user_key, session_prefix):
        uk = str(user_key or "").strip().lower()[:32]
        pref = str(session_prefix or "").strip()[:16]
        if len(pref) < 8:
            return False
        with DB_LOCK:
            with self._connect() as conn:
                cur = conn.execute("DELETE FROM auth_sessions WHERE user_key=? AND token_hash LIKE ?", (uk, pref + "%"))
                return cur.rowcount > 0

    def get_feature_flags(self):
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT flag_key, enabled, description, updated_at FROM feature_flags ORDER BY flag_key ASC").fetchall()
        return {
            str(r["flag_key"]): {"enabled": bool(r["enabled"]), "description": str(r["description"]), "updatedAt": int(r["updated_at"])}
            for r in rows
        }

    def set_feature_flag(self, flag_key, enabled, description=None):
        fk = re.sub(r"[^a-zA-Z0-9_]", "", str(flag_key or ""))[:40]
        if not fk:
            return False
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                if description is not None:
                    conn.execute(
                        "INSERT INTO feature_flags (flag_key, enabled, description, updated_at) VALUES (?,?,?,?) "
                        "ON CONFLICT(flag_key) DO UPDATE SET enabled=excluded.enabled, description=excluded.description, updated_at=excluded.updated_at",
                        (fk, 1 if enabled else 0, str(description)[:180], now),
                    )
                else:
                    conn.execute(
                        "INSERT INTO feature_flags (flag_key, enabled, description, updated_at) VALUES (?,?,'',?) "
                        "ON CONFLICT(flag_key) DO UPDATE SET enabled=excluded.enabled, updated_at=excluded.updated_at",
                        (fk, 1 if enabled else 0, now),
                    )
        return True

    def compute_retention_and_ops_metrics(self, days=30, env="prod"):
        """Compute honest D1/D7/D30 retention, first-game completion & second-game start rate strictly excluding bots & dev test events."""
        now = int(time.time())
        since = now - max(1, min(365, int(days or 30))) * 86400
        env_clause = "AND env = ?" if env in ("prod", "dev") else ""
        params = [since] + ([env] if env in ("prod", "dev") else [])
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute(
                    f"SELECT session_id, event_type, created_at FROM telemetry_events WHERE created_at >= ? AND is_bot = 0 {env_clause} ORDER BY created_at ASC",
                    tuple(params),
                ).fetchall()
                err_cnt = conn.execute("SELECT COUNT(*) AS c FROM client_errors WHERE created_at >= ?", (since,)).fetchone()["c"]
                pending_appeals = conn.execute("SELECT COUNT(*) AS c FROM appeals WHERE status='pending'").fetchone()["c"]
                flagged_anoms = conn.execute("SELECT COUNT(*) AS c FROM anomaly_audits WHERE status='flagged'").fetchone()["c"]
                total_replays = conn.execute("SELECT COUNT(*) AS c FROM verified_replays").fetchone()["c"]
                total_challenges = conn.execute("SELECT COUNT(*) AS c FROM async_challenges").fetchone()["c"]

        by_user = {}
        for r in rows:
            sid = str(r["session_id"] or "")
            if not sid:
                continue
            u = by_user.setdefault(sid, {"first": int(r["created_at"]), "days": set(), "starts": 0, "ends": 0})
            day_off = (int(r["created_at"]) - u["first"]) // 86400
            u["days"].add(day_off)
            et = str(r["event_type"] or "")
            if et == "game_start":
                u["starts"] += 1
            elif et == "game_end":
                u["ends"] += 1

        total_users = len(by_user)
        def ret_pct(target_day):
            eligible = [u for u in by_user.values() if (now - u["first"]) >= target_day * 86400]
            if not eligible:
                return None
            retained = sum(1 for u in eligible if any(d >= target_day for d in u["days"]))
            return round((retained / len(eligible)) * 100, 1)

        started_1 = sum(1 for u in by_user.values() if u["starts"] >= 1)
        finished_1 = sum(1 for u in by_user.values() if u["starts"] >= 1 and u["ends"] >= 1)
        started_2 = sum(1 for u in by_user.values() if u["starts"] >= 2)
        db_bytes = os.path.getsize(self.db_path) if os.path.isfile(self.db_path) else 0
        return {
            "windowDays": int(days or 30),
            "env": env,
            "realUniqueSessions": total_users,
            "d1RetentionPct": ret_pct(1),
            "d7RetentionPct": ret_pct(7),
            "d30RetentionPct": ret_pct(30),
            "firstGameCompletionPct": round((finished_1 / started_1) * 100, 1) if started_1 else 0.0,
            "secondGameStartPct": round((started_2 / started_1) * 100, 1) if started_1 else 0.0,
            "clientErrorsCount": int(err_cnt or 0),
            "pendingAppeals": int(pending_appeals or 0),
            "flaggedAnomalies": int(flagged_anoms or 0),
            "verifiedReplaysCount": int(total_replays or 0),
            "asyncChallengesCount": int(total_challenges or 0),
            "dbSizeKB": round(db_bytes / 1024, 1),
        }

    # =========================================================================
    # v3.0.0 MASTERY & COMPETITION — MULTI-RULESET GLICKO-2, IDEMPOTENT SETTLEMENT,
    # IMPOSSIBLE-STATE VALIDATION, EXPEDITION, WORKSHOP v3, AI LEAGUE & GROWTH
    # =========================================================================
    VALID_GLICKO_RULESETS = (
        "classic_4x4", "daily_seed", "timed_60s", "fixed_moves", "puzzle_rush", "expedition_daily",
        "tactics_duel", "nexus_ranked", "dynamic_worlds",
    )

    def apply_glicko_inactivity_decay(self, rd, vol, days_inactive):
        """Standard Glicko-2 RD inflation across inactive rating periods (capped at 350.0)."""
        days = max(0.0, float(days_inactive or 0.0))
        if days < 7.0:
            return round(min(350.0, max(30.0, float(rd))), 1)
        periods = days / 7.0
        phi = float(rd) / 173.7178
        phi_new = math.sqrt(phi * phi + periods * (float(vol) ** 2))
        return round(min(350.0, max(30.0, phi_new * 173.7178)), 1)

    def update_ruleset_glicko2_match(self, match_id, ruleset, key_a, name_a, key_b, name_b, score_a, now_override=None):
        """Idempotent per-ruleset Glicko-2 settlement with inactivity decay, clamping & duplicate-settlement guard."""
        mid = str(match_id or "").strip()[:64]
        rs = ruleset if ruleset in self.VALID_GLICKO_RULESETS else "classic_4x4"
        ka = str(key_a or "").strip().lower()[:32]
        kb = str(key_b or "").strip().lower()[:32]
        if not ka or not kb or ka == kb:
            return {"ok": False, "error": "Invalid distinct player keys"}
        now = int(now_override if now_override is not None else time.time())
        sa = 1.0 if float(score_a) > 0.75 else (0.0 if float(score_a) < 0.25 else 0.5)
        sb = 1.0 - sa
        season_id = time.strftime("S%Y-%m", time.gmtime(now))

        with DB_LOCK:
            with self._connect() as conn:
                if mid:
                    dup = conn.execute("SELECT match_id FROM settled_matches WHERE match_id=?", (mid,)).fetchone()
                    if dup:
                        return {"ok": False, "duplicate": True, "error": "Match already settled"}
                ra = conn.execute("SELECT * FROM glicko_ruleset_ratings WHERE user_key=? AND ruleset=?", (ka, rs)).fetchone()
                rb = conn.execute("SELECT * FROM glicko_ruleset_ratings WHERE user_key=? AND ruleset=?", (kb, rs)).fetchone()

                def unpack(row):
                    if not row:
                        return (1500.0, 350.0, 0.06, 1500.0, 0.0, 0, 0, 0, 0, now)
                    days_gap = max(0.0, (now - int(row["last_match_at"] or now)) / 86400.0)
                    decayed_rd = self.apply_glicko_inactivity_decay(float(row["rd"]), float(row["volatility"]), days_gap)
                    return (
                        float(row["rating"]), decayed_rd, float(row["volatility"]),
                        float(row["peak_rating"] or row["rating"]), float(row["opponent_rating_sum"] or 0.0),
                        int(row["matches_played"] or 0), int(row["wins"] or 0), int(row["losses"] or 0), int(row["draws"] or 0),
                        int(row["last_match_at"] or now),
                    )

                ca = unpack(ra)
                cb = unpack(rb)
                na_r, na_rd, na_v = self._glicko2_step(ca[0], ca[1], ca[2], cb[0], cb[1], sa)
                nb_r, nb_rd, nb_v = self._glicko2_step(cb[0], cb[1], cb[2], ca[0], ca[1], sb)
                na_r = round(max(100.0, min(3500.0, na_r)), 1)
                nb_r = round(max(100.0, min(3500.0, nb_r)), 1)

                mpa, mpb = ca[5] + 1, cb[5] + 1
                peak_a = max(ca[3], na_r)
                peak_b = max(cb[3], nb_r)
                opp_sum_a = ca[4] + cb[0]
                opp_sum_b = cb[4] + ca[0]

                conn.execute(
                    "INSERT OR REPLACE INTO glicko_ruleset_ratings "
                    "(user_key, ruleset, user_name, rating, rd, volatility, peak_rating, opponent_rating_sum, matches_played, wins, losses, draws, placement_done, season_id, last_match_at, updated_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (ka, rs, str(name_a or ka)[:24], na_r, na_rd, na_v, peak_a, opp_sum_a, mpa, ca[6] + (1 if sa == 1 else 0), ca[7] + (1 if sa == 0 else 0), ca[8] + (1 if sa == 0.5 else 0), 1 if mpa >= 5 else 0, season_id, now, now),
                )
                conn.execute(
                    "INSERT OR REPLACE INTO glicko_ruleset_ratings "
                    "(user_key, ruleset, user_name, rating, rd, volatility, peak_rating, opponent_rating_sum, matches_played, wins, losses, draws, placement_done, season_id, last_match_at, updated_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (kb, rs, str(name_b or kb)[:24], nb_r, nb_rd, nb_v, peak_b, opp_sum_b, mpb, cb[6] + (1 if sb == 1 else 0), cb[7] + (1 if sb == 0 else 0), cb[8] + (1 if sb == 0.5 else 0), 1 if mpb >= 5 else 0, season_id, now, now),
                )
                conn.execute(
                    "INSERT INTO glicko_history (user_key, ruleset, rating, rd, delta, opponent_name, result, season_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                    (ka, rs, na_r, na_rd, round(na_r - ca[0], 1), f"{str(name_b or kb)[:18]} ({rs})", "win" if sa == 1 else ("loss" if sa == 0 else "draw"), season_id, now),
                )
                conn.execute(
                    "INSERT INTO glicko_history (user_key, ruleset, rating, rd, delta, opponent_name, result, season_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                    (kb, rs, nb_r, nb_rd, round(nb_r - cb[0], 1), f"{str(name_a or ka)[:18]} ({rs})", "win" if sb == 1 else ("loss" if sb == 0 else "draw"), season_id, now),
                )
                if mid:
                    conn.execute(
                        "INSERT INTO settled_matches (match_id, ruleset, player_a, player_b, score_a, settled_at) VALUES (?,?,?,?,?,?)",
                        (mid, rs, ka, kb, sa, now),
                    )
        exp_a = round(1.0 / (1.0 + 10.0 ** ((cb[0] - ca[0]) / 400.0)), 3)
        exp_b = round(1.0 - exp_a, 3)
        return {
            "ok": True,
            "ruleset": rs,
            "matchId": mid,
            "playerA": {
                "rating": na_r, "rd": na_rd, "delta": round(na_r - ca[0], 1), "rdDelta": round(na_rd - ca[1], 1),
                "expectedScore": exp_a, "opponentRating": round(cb[0], 1), "opponentRd": round(cb[1], 1),
                "peakRating": peak_a, "opponentAvgRating": round(opp_sum_a / mpa, 1), "tier": self.get_rank_tier(na_r, mpa >= 5),
            },
            "playerB": {
                "rating": nb_r, "rd": nb_rd, "delta": round(nb_r - cb[0], 1), "rdDelta": round(nb_rd - cb[1], 1),
                "expectedScore": exp_b, "opponentRating": round(ca[0], 1), "opponentRd": round(ca[1], 1),
                "peakRating": peak_b, "opponentAvgRating": round(opp_sum_b / mpb, 1), "tier": self.get_rank_tier(nb_r, mpb >= 5),
            },
        }

    def get_glicko_profile_full(self, user_key, ruleset="classic_4x4", now_override=None):
        uk = str(user_key or "").strip().lower()[:32]
        rs = ruleset if ruleset in self.VALID_GLICKO_RULESETS else "classic_4x4"
        now = int(now_override if now_override is not None else time.time())
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM glicko_ruleset_ratings WHERE user_key=? AND ruleset=?", (uk, rs)).fetchone()
                total_rs = conn.execute("SELECT COUNT(*) AS c FROM glicko_ruleset_ratings WHERE ruleset=?", (rs,)).fetchone()["c"]
                higher_rs = 0
                if r:
                    higher_rs = conn.execute("SELECT COUNT(*) AS c FROM glicko_ruleset_ratings WHERE ruleset=? AND rating > ?", (rs, float(r["rating"]))).fetchone()["c"]
                hist = conn.execute(
                    "SELECT rating, rd, delta, opponent_name, result, season_id, created_at FROM glicko_history WHERE user_key=? ORDER BY created_at DESC LIMIT 30",
                    (uk,),
                ).fetchall()
        if not r:
            return {
                "userKey": uk, "ruleset": rs, "rating": 1500.0, "rd": 350.0, "effectiveRd": 350.0,
                "volatility": 0.06, "peakRating": 1500.0, "opponentAvgRating": None,
                "matchesPlayed": 0, "wins": 0, "losses": 0, "draws": 0,
                "placementDone": False, "placementRemaining": 5, "seasonPercentile": None,
                "tier": self.get_rank_tier(1500.0, False), "history": [],
            }
        days_gap = max(0.0, (now - int(r["last_match_at"] or now)) / 86400.0)
        eff_rd = self.apply_glicko_inactivity_decay(float(r["rd"]), float(r["volatility"]), days_gap)
        mp = int(r["matches_played"] or 0)
        pd = bool(r["placement_done"] or mp >= 5)
        pct = round(max(1.0, (1.0 - higher_rs / max(1, total_rs)) * 100.0), 1) if total_rs > 0 else None
        return {
            "userKey": uk, "ruleset": rs, "name": str(r["user_name"] or uk),
            "rating": round(float(r["rating"]), 1), "rd": round(float(r["rd"]), 1), "effectiveRd": eff_rd,
            "volatility": round(float(r["volatility"]), 4), "peakRating": round(float(r["peak_rating"]), 1),
            "opponentAvgRating": round(float(r["opponent_rating_sum"]) / mp, 1) if mp > 0 else None,
            "matchesPlayed": mp, "wins": int(r["wins"]), "losses": int(r["losses"]), "draws": int(r["draws"]),
            "placementDone": pd, "placementRemaining": max(0, 5 - mp), "seasonPercentile": pct,
            "tier": self.get_rank_tier(float(r["rating"]), pd),
            "history": [{"rating": round(float(h["rating"]), 1), "rd": round(float(h["rd"]), 1), "delta": round(float(h["delta"]), 1), "opponent": str(h["opponent_name"]), "result": str(h["result"]), "createdAt": int(h["created_at"])} for h in hist],
        }

    def match_async_random_opponent(self, user_key, challenge_type="random", mode_key="normal", fmt="score"):
        """Zero-online-player async matchmaking: pairs player with an open challenge from another player or creates a clean Daily/Historical Seed Ghost challenge."""
        uk = str(user_key or "").strip().lower()[:32]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute(
                    "SELECT * FROM async_challenges WHERE status='open' AND expires_at > ? AND challenger_key != ? AND mode_key = ? ORDER BY created_at DESC LIMIT 1",
                    (now, uk, str(mode_key or "normal")[:24]),
                ).fetchone()
        if r:
            ch = self.get_async_challenge(challenge_id=r["id"])
            return {"ok": True, "matched": "open_human_challenge", "challenge": ch}
        # Zero open human challenges -> create a clean, honestly labeled Seed Benchmark Ghost (never disguised as a live human!)
        day_seed = f"ASYNC-{time.strftime('%Y%m%d', time.gmtime(now))}-{secrets.token_hex(2).upper()}"
        bench_ghost = [
            {"move": 40, "score": 1200, "maxTile": 128, "elapsedSec": 28},
            {"move": 110, "score": 4200, "maxTile": 256, "elapsedSec": 76},
            {"move": 220, "score": 9800, "maxTile": 512, "elapsedSec": 152},
        ]
        ch = self.create_async_challenge(
            challenger_key="__seed_benchmark__",
            challenger_name="Seed Benchmark Ghost (AI)",
            seed=day_seed,
            mode_key=mode_key,
            fmt=fmt,
            score=9800,
            max_tile=512,
            moves=220,
            ghost_timeline=bench_ghost,
        )
        return {"ok": True, "matched": "seed_benchmark_ghost", "challenge": ch}

    def validate_impossible_board_state(self, grid, score, moves, mode_key="normal"):
        """Authoritative server mathematical legality validator (distinct from external AI heuristic detection)."""
        reasons = []
        if not isinstance(grid, list) or len(grid) < 3 or len(grid) > 6:
            return {"valid": False, "reasons": ["INVALID_BOARD_DIMENSIONS"], "disclosure": "Mathematical legality check only; cannot prove absence of external AI."}
        n = len(grid)
        tile_sum = 0
        max_tile = 0
        for row in grid:
            if not isinstance(row, list) or len(row) != n:
                reasons.append("ROW_DIMENSION_MISMATCH")
                break
            for val in row:
                try:
                    v = int(val)
                except (TypeError, ValueError):
                    reasons.append("NON_INTEGER_TILE")
                    continue
                if v < 0:
                    if v not in (-1, -2, -3, -9):
                        reasons.append(f"INVALID_NEGATIVE_TILE:{v}")
                    continue
                if v > 0:
                    tile_sum += v
                    if v > max_tile:
                        max_tile = v
                    if mode_key in ("normal", "daily", "blitz", "speeddeath") and (v < 2 or (v & (v - 1)) != 0):
                        reasons.append(f"NON_POWER_OF_TWO:{v}")
        mv = max(0, int(moves or 0))
        sc = max(0, int(score or 0))
        if mode_key in ("normal", "daily", "blitz", "speeddeath"):
            max_sum = (2 + mv) * 4
            if tile_sum > max_sum:
                reasons.append(f"TILE_SUM_IMPOSSIBLE:{tile_sum}>{max_sum}")
            max_th_score = 0
            for row in grid:
                for val in row:
                    try:
                        vi = int(val)
                    except (TypeError, ValueError):
                        vi = 0
                    if vi >= 4:
                        max_th_score += int(vi * (math.log2(vi) - 1))
            if sc > max(4000, int(max_th_score * 2.5) + mv * 16):
                reasons.append(f"SCORE_EXCEEDS_MATHEMATICAL_BOUND:{sc}")
        return {
            "valid": len(reasons) == 0,
            "reasons": reasons,
            "tileSum": tile_sum,
            "maxTile": max_tile,
            "disclosure": "Server checks mathematical legality & deterministic replay integrity only; it does not auto-ban or claim proof of human-only input.",
        }

    def submit_expedition_run(self, user_key, player_name, mode="standard", ascension=0, seed="", score=0, victory=False, archetype="hybrid", bosses_defeated=0, relics=None, failure_cause=""):
        rid = f"exp_{secrets.token_hex(6)}"
        now = int(time.time())
        md = mode if mode in ("standard", "daily", "weekly") else "standard"
        asc = max(0, min(5, int(ascension or 0)))
        sc = max(0, min(5000000, int(score or 0)))
        rel_list = [str(x)[:32] for x in (relics if isinstance(relics, list) else [])[:24]]
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO expedition_runs (id, user_key, player_name, mode, ascension, seed, score, victory, archetype, bosses_defeated, relics_json, failure_cause, created_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (rid, str(user_key or "")[:32], str(player_name or "Guest")[:24], md, asc, str(seed or "")[:64], sc, 1 if victory else 0, str(archetype or "hybrid")[:24], max(0, min(3, int(bosses_defeated or 0))), json.dumps(rel_list), str(failure_cause or "")[:40], now),
                )
        return {"id": rid, "mode": md, "ascension": asc, "score": sc, "victory": bool(victory)}

    def list_expedition_leaderboard(self, mode="standard", ascension=-1, limit=30):
        md = mode if mode in ("standard", "daily", "weekly") else "standard"
        lim = max(1, min(100, int(limit or 30)))
        with DB_LOCK:
            with self._connect() as conn:
                if int(ascension) >= 0:
                    rows = conn.execute(
                        "SELECT * FROM expedition_runs WHERE mode=? AND ascension=? ORDER BY victory DESC, score DESC, created_at ASC LIMIT ?",
                        (md, int(ascension), lim),
                    ).fetchall()
                else:
                    rows = conn.execute(
                        "SELECT * FROM expedition_runs WHERE mode=? ORDER BY victory DESC, ascension DESC, score DESC LIMIT ?",
                        (md, lim),
                    ).fetchall()
        return [
            {
                "rank": idx + 1, "id": str(r["id"]), "name": str(r["player_name"]), "mode": str(r["mode"]),
                "ascension": int(r["ascension"]), "seed": str(r["seed"]), "score": int(r["score"]),
                "victory": bool(r["victory"]), "archetype": str(r["archetype"]), "bossesDefeated": int(r["bosses_defeated"]),
                "relics": json.loads(r["relics_json"] or "[]"), "createdAt": int(r["created_at"]),
            }
            for idx, r in enumerate(rows)
        ]

    def publish_workshop_rule_v3(self, author_key, author_name, title, summary, rule_spec, ai_playtest=None, tags=None, parent_id="", rule_id=""):
        """Strictly declarative rule storage — rejects any executable JS or script injection patterns."""
        raw_json = json.dumps(rule_spec if isinstance(rule_spec, dict) else {}, ensure_ascii=False)
        if len(raw_json) > 16384:
            return {"ok": False, "error": "Rule spec exceeds 16KB cap"}
        lowered = raw_json.lower()
        for bad in ("<script", "javascript:", "eval(", "new function", "__proto__", "constructor"):
            if bad in lowered:
                return {"ok": False, "error": f"Executable/unsafe pattern rejected: {bad}"}
        now = int(time.time())
        rid = str(rule_id or "").strip()[:32] or f"wr3_{secrets.token_hex(5)}"
        tag_list = [str(t)[:20] for t in (tags if isinstance(tags, list) else [])[:8]]
        with DB_LOCK:
            with self._connect() as conn:
                existing = conn.execute("SELECT version, author_key FROM workshop_rules_v3 WHERE id=?", (rid,)).fetchone()
                if existing:
                    if str(existing["author_key"]) != str(author_key):
                        return {"ok": False, "error": "Forbidden: only author can publish new version"}
                    ver = int(existing["version"]) + 1
                    conn.execute(
                        "UPDATE workshop_rules_v3 SET title=?, summary=?, version=?, rule_spec_json=?, ai_playtest_json=?, tags_json=?, updated_at=? WHERE id=?",
                        (str(title)[:60], str(summary)[:200], ver, raw_json, json.dumps(ai_playtest or {}), json.dumps(tag_list), now, rid),
                    )
                else:
                    ver = 1
                    conn.execute(
                        "INSERT INTO workshop_rules_v3 (id, author_key, author_name, title, summary, version, parent_id, rule_spec_json, ai_playtest_json, tags_json, created_at, updated_at) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                        (rid, str(author_key)[:32], str(author_name)[:24], str(title)[:60], str(summary)[:200], ver, str(parent_id or "")[:32], raw_json, json.dumps(ai_playtest or {}), json.dumps(tag_list), now, now),
                    )
        return {"ok": True, "id": rid, "version": ver}

    def list_workshop_rules_v3(self, query="", limit=30):
        q = str(query or "").strip().lower()[:60]
        lim = max(1, min(100, int(limit or 30)))
        with DB_LOCK:
            with self._connect() as conn:
                if q:
                    like = f"%{q}%"
                    rows = conn.execute(
                        "SELECT * FROM workshop_rules_v3 WHERE lower(title) LIKE ? OR lower(summary) LIKE ? OR lower(tags_json) LIKE ? ORDER BY subscribers DESC, updated_at DESC LIMIT ?",
                        (like, like, like, lim),
                    ).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM workshop_rules_v3 ORDER BY subscribers DESC, updated_at DESC LIMIT ?", (lim,)).fetchall()
        return [
            {
                "id": str(r["id"]), "author": str(r["author_name"]), "title": str(r["title"]), "summary": str(r["summary"]),
                "version": int(r["version"]), "parentId": str(r["parent_id"]),
                "ruleSpec": json.loads(r["rule_spec_json"] or "{}"), "aiPlaytest": json.loads(r["ai_playtest_json"] or "{}"),
                "tags": json.loads(r["tags_json"] or "[]"),
                "avgRating": round(float(r["rating_sum"]) / r["rating_count"], 2) if int(r["rating_count"]) > 0 else 0.0,
                "ratingCount": int(r["rating_count"]), "subscribers": int(r["subscribers"]), "updatedAt": int(r["updated_at"]),
            }
            for r in rows
        ]

    def rate_workshop_rule_v3(self, rule_id, user_key, stars):
        st = max(1, min(5, int(stars or 5)))
        now = int(time.time())
        rid = str(rule_id)[:32]
        with DB_LOCK:
            with self._connect() as conn:
                if not conn.execute("SELECT 1 FROM workshop_rules_v3 WHERE id=?", (rid,)).fetchone():
                    return {"ok": False, "error": "Rule not found"}
                conn.execute(
                    "INSERT OR REPLACE INTO workshop_ratings_v3 (rule_id, user_key, stars, created_at) VALUES (?,?,?,?)",
                    (rid, str(user_key)[:32], st, now),
                )
                agg = conn.execute("SELECT COALESCE(SUM(stars),0) AS s, COUNT(*) AS c FROM workshop_ratings_v3 WHERE rule_id=?", (rid,)).fetchone()
                conn.execute("UPDATE workshop_rules_v3 SET rating_sum=?, rating_count=? WHERE id=?", (int(agg["s"]), int(agg["c"]), rid))
        return {"ok": True, "avgRating": round(float(agg["s"]) / max(1, int(agg["c"])), 2), "ratingCount": int(agg["c"])}

    def subscribe_workshop_rule_v3(self, rule_id, user_key, subscribe=True):
        now = int(time.time())
        rid = str(rule_id)[:32]
        uk = str(user_key)[:32]
        with DB_LOCK:
            with self._connect() as conn:
                if not conn.execute("SELECT 1 FROM workshop_rules_v3 WHERE id=?", (rid,)).fetchone():
                    return {"ok": False, "error": "Rule not found"}
                if subscribe:
                    conn.execute("INSERT OR IGNORE INTO workshop_subscriptions_v3 (rule_id, user_key, created_at) VALUES (?,?,?)", (rid, uk, now))
                else:
                    conn.execute("DELETE FROM workshop_subscriptions_v3 WHERE rule_id=? AND user_key=?", (rid, uk))
                cnt = conn.execute("SELECT COUNT(*) AS c FROM workshop_subscriptions_v3 WHERE rule_id=?", (rid,)).fetchone()["c"]
                conn.execute("UPDATE workshop_rules_v3 SET subscribers=? WHERE id=?", (int(cnt), rid))
        return {"ok": True, "subscribers": int(cnt)}

    def delete_user_all_v2_v3_data(self, user_key):
        """Complete GDPR / Play Store permanent account deletion cascade across ALL SQLite user tables."""
        uk = str(user_key or "").strip().lower()[:32]
        if not uk:
            return False
        tables_cols = [
            ("glicko_ratings", "user_key"),
            ("glicko_ruleset_ratings", "user_key"),
            ("glicko_history", "user_key"),
            ("player_growth_v3", "user_key"),
            ("notifications", "user_key"),
            ("user_privacy", "user_key"),
            ("expedition_runs", "user_key"),
            ("workshop_rules_v3", "author_key"),
            ("workshop_ratings_v3", "user_key"),
            ("workshop_subscriptions_v3", "user_key"),
            ("workshop_reviews", "user_key"),
            ("workshop_bookmarks", "user_key"),
            ("clubs", "owner_key"),
            ("club_members", "user_key"),
            ("club_applications", "user_key"),
            ("user_follows", "follower_key"),
            ("user_follows", "target_key"),
            ("appeals", "user_key"),
            ("verified_replays", "user_key"),
            ("anomaly_audits", "user_key"),
            ("puzzle_rush_scores", "player_key"),
            ("nexus_runs_v4", "user_key"),
            ("tactics_matches_v4", "p1_key"),
            ("tactics_matches_v4", "p2_key"),
            ("async_challenges", "challenger_key"),
            ("async_challenges", "opponent_key"),
            ("community_items", "author_key"),
            ("world_records", "player_key"),
            ("mode_leaderboards", "player_key"),
            ("seed_leaderboard", "player_key"),
            ("migrated_leaderboard_entries", "player_key"),
            ("puzzle_foundry_v4", "author_key"),
            ("arl_rules_v4", "author_key"),
            ("ai_models_v4", "owner_key"),
            ("tournaments_v4", "creator_key"),
            ("tournament_registrations", "player_key"),
            ("migrated_profiles", "user_key"),
            ("match_tokens", "user_key"),
        ]
        case_insensitive_cols = [
            ("workshop_levels", "author"),
            ("mode_leaderboards", "player_name"),
            ("seed_leaderboard", "player_name"),
            ("tournament_entries", "player_name"),
            ("migrated_leaderboard_entries", "player_name"),
            ("world_records", "player_name"),
            ("anomaly_audits", "user_name"),
            ("ai_experiments", "author"),
            ("club_announcements", "author_name"),
            ("series_matches", "player_a"),
            ("series_matches", "player_b"),
            ("ugc_reports", "reporter"),
            ("ugc_reports", "target_author"),
            ("issue_inbox", "reporter"),
        ]
        with DB_LOCK:
            with self._connect() as conn:
                # Delete OTP rows tied to any email linked to this account before identities are purged
                try:
                    conn.execute(
                        "DELETE FROM auth_email_otps WHERE LOWER(email) IN (SELECT LOWER(email) FROM auth_identities WHERE user_key=? AND email!='')",
                        (uk,),
                    )
                except sqlite3.OperationalError:
                    pass
                for tbl, col in tables_cols:
                    try:
                        conn.execute(f"DELETE FROM {tbl} WHERE {col}=?", (uk,))
                    except sqlite3.OperationalError:
                        pass
                for tbl, col in case_insensitive_cols:
                    try:
                        conn.execute(f"DELETE FROM {tbl} WHERE LOWER({col})=?", (uk,))
                    except sqlite3.OperationalError:
                        pass
        return True

    def rename_user_all_tables(self, old_key, new_key, new_name=""):
        """Atomically migrate old_key -> new_key across all v2/v3/v4 SQLite tables to prevent key-reuse hijack."""
        ok_k = str(old_key or "").strip().lower()[:32]
        nk_k = str(new_key or "").strip().lower()[:32]
        nn = str(new_name or new_key)[:24]
        if not ok_k or not nk_k or ok_k == nk_k:
            return False
        key_cols = [
            ("glicko_ratings", "user_key"),
            ("glicko_ruleset_ratings", "user_key"),
            ("glicko_history", "user_key"),
            ("player_growth_v3", "user_key"),
            ("notifications", "user_key"),
            ("user_privacy", "user_key"),
            ("expedition_runs", "user_key"),
            ("workshop_rules_v3", "author_key"),
            ("workshop_ratings_v3", "user_key"),
            ("workshop_subscriptions_v3", "user_key"),
            ("workshop_reviews", "user_key"),
            ("workshop_bookmarks", "user_key"),
            ("club_members", "user_key"),
            ("club_applications", "user_key"),
            ("user_follows", "follower_key"),
            ("user_follows", "target_key"),
            ("appeals", "user_key"),
            ("verified_replays", "user_key"),
            ("puzzle_rush_scores", "player_key"),
            ("nexus_runs_v4", "user_key"),
            ("puzzle_foundry_v4", "author_key"),
            ("arl_rules_v4", "author_key"),
            ("ai_models_v4", "owner_key"),
            ("tournaments_v4", "creator_key"),
            ("tactics_matches_v4", "p1_key"),
            ("tactics_matches_v4", "p2_key"),
        ]
        with DB_LOCK:
            with self._connect() as conn:
                for tbl, col in key_cols:
                    try:
                        conn.execute(f"UPDATE OR IGNORE {tbl} SET {col}=? WHERE {col}=?", (nk_k, ok_k))
                    except sqlite3.OperationalError:
                        pass
                for tbl, col in (("player_growth_v3", "user_name"), ("glicko_ruleset_ratings", "user_name")):
                    try:
                        conn.execute(f"UPDATE {tbl} SET {col}=? WHERE user_key=?", (nn, nk_k))
                    except sqlite3.OperationalError:
                        pass
        return True

    def list_season_archives(self, limit=12):
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM season_archives WHERE status != 'active' ORDER BY end_at DESC LIMIT ?", (max(1, min(24, int(limit or 12))),)).fetchall()
        out = []
        for r in rows:
            top = json.loads(r["standings_json"] or "[]") if "standings_json" in r.keys() else []
            out.append({
                "id": str(r["season_id"]),
                "title": str(r["title"] or r["season_id"]),
                "champion": str(top[0].get("name", "")) if top and isinstance(top[0], dict) else "",
                "topElo": int(top[0].get("rating", 1500)) if top and isinstance(top[0], dict) else 0,
                "participants": len(top),
                "archivedAt": int(r["end_at"] or 0),
            })
        return out

    def get_ops_overview_v5(self, days=30, min_sample=20):
        """Real privacy-respecting ops & product analytics (returns insufficient_data when n < min_sample)."""
        since = int(time.time()) - max(1, min(365, int(days or 30))) * 86400
        with DB_LOCK:
            with self._connect() as conn:
                ev_total = int(conn.execute("SELECT COUNT(*) AS c FROM telemetry_events WHERE created_at>=? AND COALESCE(is_bot,0)=0", (since,)).fetchone()["c"] or 0)
                sessions = int(conn.execute("SELECT COUNT(DISTINCT session_id) AS c FROM telemetry_events WHERE created_at>=? AND COALESCE(is_bot,0)=0 AND session_id!=''", (since,)).fetchone()["c"] or 0)
                starts = int(conn.execute("SELECT COUNT(*) AS c FROM telemetry_events WHERE created_at>=? AND COALESCE(is_bot,0)=0 AND event_type='game_start'", (since,)).fetchone()["c"] or 0)
                completes = int(conn.execute("SELECT COUNT(*) AS c FROM telemetry_events WHERE created_at>=? AND COALESCE(is_bot,0)=0 AND event_type='game_end'", (since,)).fetchone()["c"] or 0)
                daily_plays = int(conn.execute("SELECT COUNT(*) AS c FROM telemetry_events WHERE created_at>=? AND COALESCE(is_bot,0)=0 AND label='daily'", (since,)).fetchone()["c"] or 0)
                err_cnt = int(conn.execute("SELECT COUNT(*) AS c FROM client_errors WHERE created_at>=?", (since,)).fetchone()["c"] or 0)
                mode_rows = conn.execute("SELECT label, COUNT(*) AS c FROM telemetry_events WHERE created_at>=? AND COALESCE(is_bot,0)=0 AND event_type='game_start' GROUP BY label ORDER BY c DESC LIMIT 12", (since,)).fetchall()
                ws_cnt = int(conn.execute("SELECT COUNT(*) AS c FROM arl_rules_v4").fetchone()["c"] or 0)
                mdl_cnt = int(conn.execute("SELECT COUNT(*) AS c FROM ai_models_v4").fetchone()["c"] or 0)
        sufficient = sessions >= int(min_sample)
        return {
            "windowDays": int(days or 30),
            "status": "ready" if sufficient else "insufficient_data",
            "minSampleRequired": int(min_sample),
            "realSessions": sessions,
            "realEvents": ev_total,
            "gameStarts": starts,
            "gameCompletes": completes,
            "completionRatePct": round(completes / starts * 100, 1) if starts >= int(min_sample) else None,
            "dailyParticipation": daily_plays,
            "clientErrors": err_cnt,
            "modeUsage": [{"mode": str(r["label"]), "starts": int(r["c"])} for r in mode_rows],
            "workshopRulesPublished": ws_cnt,
            "aiModelsRegistered": mdl_cnt,
            "retentionNote": "Insufficient real multi-day cohort sample for D1/D7/D30 percentages." if not sufficient else "Computed strictly from non-bot consented sessions.",
        }

    def save_ai_tournament_record(self, title, fmt="round_robin", budget_group="balanced", ruleset="classic_4x4", seeds=None, standings=None, report=None):
        tid = f"ait_{secrets.token_hex(5)}"
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO ai_tournament_records (id, title, format, budget_group, ruleset, seeds_json, standings_json, report_json, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
                    (tid, str(title or "AI League")[:64], str(fmt)[:24], str(budget_group)[:24], str(ruleset)[:24], json.dumps(seeds or []), json.dumps(standings or []), json.dumps(report or {}), now),
                )
        return {"ok": True, "id": tid}

    def list_ai_tournament_records(self, limit=20):
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM ai_tournament_records ORDER BY created_at DESC LIMIT ?", (max(1, min(50, int(limit or 20))),)).fetchall()
        return [
            {
                "id": str(r["id"]), "title": str(r["title"]), "format": str(r["format"]),
                "budgetGroup": str(r["budget_group"]), "ruleset": str(r["ruleset"]),
                "seeds": json.loads(r["seeds_json"] or "[]"), "standings": json.loads(r["standings_json"] or "[]"),
                "report": json.loads(r["report_json"] or "{}"), "createdAt": int(r["created_at"]),
            }
            for r in rows
        ]

    def sync_player_growth_v3(self, user_key, user_name, xp=0, level=1, bio="", showcase=None, mastery=None, skill_snapshot=None):
        uk = str(user_key or "").strip().lower()[:32]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT OR REPLACE INTO player_growth_v3 (user_key, user_name, xp, level, bio, showcase_json, mastery_json, skill_snapshot_json, updated_at) "
                    "VALUES (?,?,?,?,?,?,?,?,?)",
                    (uk, str(user_name or uk)[:24], max(0, int(xp or 0)), max(1, int(level or 1)), str(bio or "")[:180], json.dumps(showcase or {}), json.dumps(mastery or {}), json.dumps(skill_snapshot or {}), now),
                )
        return {"ok": True, "userKey": uk, "xp": max(0, int(xp or 0)), "level": max(1, int(level or 1))}

    def get_public_profile_v3(self, user_key, viewer_key=""):
        uk = str(user_key or "").strip().lower()[:32]
        vk = str(viewer_key or "").strip().lower()[:32]
        priv = self.get_user_privacy(uk)
        if priv["profileVisibility"] == "private" and vk != uk:
            return {"ok": False, "private": True, "error": "This profile is private"}
        with DB_LOCK:
            with self._connect() as conn:
                g = conn.execute("SELECT * FROM player_growth_v3 WHERE user_key=?", (uk,)).fetchone()
                exp_cnt = conn.execute("SELECT COUNT(*) AS c, COALESCE(SUM(victory),0) AS w FROM expedition_runs WHERE user_key=?", (uk,)).fetchone()
        glicko_classic = self.get_glicko_profile_full(uk, "classic_4x4")
        return {
            "ok": True,
            "userKey": uk,
            "name": str(g["user_name"]) if g else uk,
            "participation": {"xp": int(g["xp"]) if g else 0, "level": int(g["level"]) if g else 1, "note": "Participation experience only — strictly separate from Glicko-2 competitive skill."},
            "competitive": glicko_classic,
            "bio": str(g["bio"]) if g else "",
            "showcase": json.loads(g["showcase_json"] or "{}") if g else {},
            "modeMastery": json.loads(g["mastery_json"] or "{}") if g else {},
            "skillSnapshot": json.loads(g["skill_snapshot_json"] or "{}") if g else {},
            "expeditionSummary": {"runs": int(exp_cnt["c"] or 0), "victories": int(exp_cnt["w"] or 0)},
            "privacy": priv,
        }

    # =========================================================================
    # STRATEGIC HORIZONS v4.0 PERSISTENCE (Migrations v9–v11)
    # =========================================================================
    FORBIDDEN_V4_TOKENS = (
        "<script", "javascript:", "eval(", "new function", "function(", "__proto__",
        "constructor", "prototype", "import(", "require(", "child_process",
        "=>", "fetch(", "xmlhttprequest", "document.", "window.", "globalthis", "process.",
    )

    def _has_forbidden_code_token(self, text):
        low = str(text or "").lower()
        return any(tok in low for tok in self.FORBIDDEN_V4_TOKENS)

    def submit_nexus_run_v4(self, user_key, player_name, preset_id="dual_conduit", seed="", score=0, max_tile=2, cross_merges=0, victory=False, replay_hash=""):
        rid = f"nx4_{secrets.token_hex(5)}"
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO nexus_runs_v4 (id, user_key, player_name, preset_id, seed, score, max_tile, cross_merges, victory, replay_hash, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (rid, str(user_key or "")[:32], str(player_name or "Guest")[:24], str(preset_id or "dual_conduit")[:32], str(seed or "")[:64], max(0, int(score or 0)), max(2, int(max_tile or 2)), max(0, int(cross_merges or 0)), 1 if victory else 0, str(replay_hash or "")[:32], now),
                )
        return {"id": rid, "score": max(0, int(score or 0)), "presetId": str(preset_id)[:32], "victory": bool(victory)}

    def list_nexus_leaderboard_v4(self, preset_id="all", limit=25):
        lim = max(1, min(100, int(limit or 25)))
        with DB_LOCK:
            with self._connect() as conn:
                if preset_id and preset_id != "all":
                    rows = conn.execute("SELECT * FROM nexus_runs_v4 WHERE preset_id=? ORDER BY victory DESC, score DESC, created_at ASC LIMIT ?", (str(preset_id)[:32], lim)).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM nexus_runs_v4 ORDER BY victory DESC, score DESC, created_at ASC LIMIT ?", (lim,)).fetchall()
        return [
            {"id": str(r["id"]), "name": str(r["player_name"]), "presetId": str(r["preset_id"]), "seed": str(r["seed"]), "score": int(r["score"]), "maxTile": int(r["max_tile"]), "crossMerges": int(r["cross_merges"]), "victory": bool(r["victory"]), "replayHash": str(r["replay_hash"]), "createdAt": int(r["created_at"])}
            for r in rows
        ]

    # --- Server-Authoritative Turn-Based Tactics Rooms (REST + Reconnect + Timeout + Idempotency) ---
    def create_tactics_match_v4(self, p1_key, p1_name, seed, initial_state, match_type="async", timeout_sec=300):
        mid = f"tac4_{secrets.token_hex(5)}"
        code = f"T4{secrets.token_hex(3).upper()}"
        now = int(time.time())
        raw_st = json.dumps(initial_state if isinstance(initial_state, dict) else {}, ensure_ascii=False)
        if len(raw_st) > 65536:
            return {"ok": False, "error": "Initial tactics state exceeds 64KB"}
        with DB_LOCK:
            with self._connect() as conn:
                conn.execute(
                    "INSERT INTO tactics_matches_v4 (id, invite_code, match_type, p1_key, p1_name, seed, state_json, turn_seq, active_player, status, winner, timeout_sec, last_move_at, created_at, updated_at) "
                    "VALUES (?,?,?,?,?,?,?,0,0,'waiting',-1,?,?,?,?)",
                    (mid, code, str(match_type or "async")[:24], str(p1_key)[:32], str(p1_name)[:24], str(seed or "TAC")[:64], raw_st, max(30, min(86400, int(timeout_sec or 300))), now, now, now),
                )
        return {"ok": True, "matchId": mid, "inviteCode": code, "status": "waiting", "turnSeq": 0}

    def join_tactics_match_v4(self, invite_or_id, p2_key, p2_name):
        tok = str(invite_or_id or "").strip()
        pk = str(p2_key or "").strip().lower()[:32]
        pn = str(p2_name or pk)[:24]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM tactics_matches_v4 WHERE id=? OR invite_code=?", (tok, tok.upper())).fetchone()
                if not r:
                    return {"ok": False, "error": "Match not found"}
                if str(r["p1_key"]) == pk:
                    return {"ok": False, "error": "Cannot join your own match"}
                if str(r["status"]) != "waiting":
                    return {"ok": False, "error": "Match is no longer waiting"}
                conn.execute(
                    "UPDATE tactics_matches_v4 SET p2_key=?, p2_name=?, status='active', last_move_at=?, updated_at=? WHERE id=?",
                    (pk, pn, now, now, r["id"]),
                )
                return {"ok": True, "matchId": str(r["id"]), "inviteCode": str(r["invite_code"]), "status": "active", "turnSeq": int(r["turn_seq"])}

    def submit_tactics_turn_v4(self, match_id, actor_key, expected_turn_seq, next_state, next_active_player=0, status="active", winner=-1, skills_used=None, device="desktop"):
        mid = str(match_id or "").strip()[:32]
        ak = str(actor_key or "").strip().lower()[:32]
        now = int(time.time())
        raw_st = json.dumps(next_state if isinstance(next_state, dict) else {}, ensure_ascii=False)
        if len(raw_st) > 65536:
            return {"ok": False, "error": "State payload exceeds 64KB"}
        settle_glicko = None
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM tactics_matches_v4 WHERE id=?", (mid,)).fetchone()
                if not r:
                    return {"ok": False, "error": "Match not found"}
                if str(r["status"]) not in ("active", "waiting"):
                    return {"ok": False, "error": "Match already finished", "status": str(r["status"])}
                if ak not in (str(r["p1_key"]), str(r["p2_key"])):
                    return {"ok": False, "error": "Not a match participant"}
                expected_actor = str(r["p1_key"]) if int(r["active_player"]) == 0 else str(r["p2_key"])
                if expected_actor and ak != expected_actor:
                    return {"ok": False, "error": "Not your turn"}
                if int(expected_turn_seq) != int(r["turn_seq"]):
                    return {"ok": False, "conflict": True, "error": "Turn sequence conflict", "currentTurnSeq": int(r["turn_seq"])}
                # Check turn timeout forfeiture
                if str(r["status"]) == "active" and (now - int(r["last_move_at"])) > int(r["timeout_sec"]):
                    forfeit_winner = 1 if int(r["active_player"]) == 0 else 0
                    conn.execute("UPDATE tactics_matches_v4 SET status='timeout_forfeit', winner=?, updated_at=? WHERE id=?", (forfeit_winner, now, mid))
                    return {"ok": False, "timeout": True, "winner": forfeit_winner, "error": "Turn timed out"}

                new_seq = int(r["turn_seq"]) + 1
                new_status = status if status in ("active", "won", "draw") else "active"
                new_winner = int(winner) if new_status != "active" else -1
                # Authoritative anti-cheat guard: forbid turn-0 instant-win forgery without an actual multi-turn match
                if new_status == "won" and int(r["turn_seq"]) == 0:
                    return {"ok": False, "error": "Authoritative check rejected turn-0 instant win claim"}
                conn.execute(
                    "UPDATE tactics_matches_v4 SET state_json=?, turn_seq=?, active_player=?, status=?, winner=?, last_move_at=?, updated_at=? WHERE id=?",
                    (raw_st, new_seq, int(next_active_player) & 1, new_status, new_winner, now, now, mid),
                )
                if new_status in ("won", "draw") and str(r["p2_key"]):
                    settle_glicko = (mid, str(r["p1_key"]), str(r["p1_name"]), str(r["p2_key"]), str(r["p2_name"]), 1.0 if new_winner == 0 else (0.0 if new_winner == 1 else 0.5))
                    conn.execute(
                        "INSERT INTO fairness_telemetry_v4 (mode, seed, winner, device, skills_json, created_at) VALUES ('tactics',?,?,?,?,?)",
                        (str(r["seed"]), new_winner, str(device or "desktop")[:16], json.dumps(skills_used or []), now),
                    )
        if settle_glicko:
            self.update_ruleset_glicko2_match(settle_glicko[0], "tactics_duel", settle_glicko[1], settle_glicko[2], settle_glicko[3], settle_glicko[4], settle_glicko[5])
        return {"ok": True, "matchId": mid, "turnSeq": new_seq, "status": new_status, "winner": new_winner}

    def get_tactics_match_v4(self, match_id_or_code):
        tok = str(match_id_or_code or "").strip()
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM tactics_matches_v4 WHERE id=? OR invite_code=?", (tok, tok.upper())).fetchone()
        if not r:
            return None
        return {
            "id": str(r["id"]), "inviteCode": str(r["invite_code"]), "matchType": str(r["match_type"]),
            "p1Key": str(r["p1_key"]), "p1Name": str(r["p1_name"]), "p2Key": str(r["p2_key"]), "p2Name": str(r["p2_name"]),
            "seed": str(r["seed"]), "state": json.loads(r["state_json"] or "{}"), "turnSeq": int(r["turn_seq"]),
            "activePlayer": int(r["active_player"]), "status": str(r["status"]), "winner": int(r["winner"]),
            "timeoutSec": int(r["timeout_sec"]), "lastMoveAt": int(r["last_move_at"]), "updatedAt": int(r["updated_at"]),
        }

    # --- Recoverable Tournaments v4 (Strict Ownership Enforcement) ---
    def save_tournament_v4(self, creator_key, tourn_state):
        if not isinstance(tourn_state, dict):
            return {"ok": False, "error": "Invalid tournament object"}
        tid = str(tourn_state.get("id") or f"t4_{secrets.token_hex(4)}")[:32]
        ck = str(creator_key or "").strip().lower()[:32]
        raw = json.dumps(tourn_state, ensure_ascii=False)
        if len(raw) > 131072:
            return {"ok": False, "error": "Tournament state too large"}
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                ex = conn.execute("SELECT creator_key FROM tournaments_v4 WHERE id=?", (tid,)).fetchone()
                if ex and str(ex["creator_key"]).lower() != ck:
                    return {"ok": False, "forbidden": True, "error": "Only the tournament creator may modify this tournament"}
                conn.execute(
                    "INSERT INTO tournaments_v4 (id, creator_key, title, format, ruleset, status, state_json, audit_digest, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) "
                    "ON CONFLICT(id) DO UPDATE SET status=excluded.status, state_json=excluded.state_json, audit_digest=excluded.audit_digest, updated_at=excluded.updated_at",
                    (tid, ck, str(tourn_state.get("title") or "Tournament")[:64], str(tourn_state.get("format") or "swiss")[:24], str(tourn_state.get("ruleset") or "classic_4x4")[:32], str(tourn_state.get("status") or "registration")[:24], raw, str(tourn_state.get("auditDigest") or "")[:32], now, now),
                )
        return {"ok": True, "id": tid, "status": str(tourn_state.get("status") or "registration"), "auditDigest": str(tourn_state.get("auditDigest") or "")}

    def list_tournaments_v4(self, limit=20):
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM tournaments_v4 ORDER BY updated_at DESC LIMIT ?", (max(1, min(50, int(limit or 20))),)).fetchall()
        return [
            {"id": str(r["id"]), "title": str(r["title"]), "format": str(r["format"]), "ruleset": str(r["ruleset"]), "status": str(r["status"]), "auditDigest": str(r["audit_digest"]), "state": json.loads(r["state_json"] or "{}"), "updatedAt": int(r["updated_at"])}
            for r in rows
        ]

    # --- Delayed Non-Spoiling Spectator Feed v4 (Owner-Bound) ---
    def push_spectator_frame_v4(self, match_id, frame, delay_sec=15, owner_key=""):
        mid = str(match_id or "").strip()[:48]
        ok_owner = str(owner_key or "").strip().lower()[:32]
        if not mid or not isinstance(frame, dict):
            return {"ok": False, "error": "Invalid spectator frame"}
        clean = {
            "ts": int(frame.get("ts") or int(time.time() * 1000)),
            "turn": int(frame.get("turn") or 0),
            "boards": frame.get("boards") if isinstance(frame.get("boards"), list) else [],
            "telegraphedPublic": frame.get("telegraphedPublic") if isinstance(frame.get("telegraphedPublic"), list) else [],
            "note": str(frame.get("note") or "")[:120],
            "_owner": ok_owner,
        }
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT frames_json, delay_sec FROM spectator_feeds_v4 WHERE match_id=?", (mid,)).fetchone()
                frames = json.loads(r["frames_json"] or "[]") if r else []
                if frames and ok_owner:
                    existing_owner = str(frames[0].get("_owner") or "").strip().lower()
                    if existing_owner and existing_owner != ok_owner:
                        return {"ok": False, "forbidden": True, "error": "Only the match broadcaster may push spectator frames"}
                d_sec = int(r["delay_sec"]) if r else max(0, min(120, int(delay_sec or 15)))
                frames.append(clean)
                frames = frames[-80:]
                conn.execute(
                    "INSERT INTO spectator_feeds_v4 (match_id, delay_sec, frames_json, updated_at) VALUES (?,?,?,?) "
                    "ON CONFLICT(match_id) DO UPDATE SET frames_json=excluded.frames_json, updated_at=excluded.updated_at",
                    (mid, d_sec, json.dumps(frames, ensure_ascii=False), now),
                )
        return {"ok": True, "matchId": mid, "framesBuffered": len(frames), "delaySec": d_sec}

    def get_spectator_view_v4(self, match_id, now_ms_override=None):
        mid = str(match_id or "").strip()[:48]
        with DB_LOCK:
            with self._connect() as conn:
                r = conn.execute("SELECT * FROM spectator_feeds_v4 WHERE match_id=?", (mid,)).fetchone()
        if not r:
            return {"ok": False, "error": "Spectator feed not found"}
        frames = json.loads(r["frames_json"] or "[]")
        delay_sec = int(r["delay_sec"] or 15)
        now_ms = int(now_ms_override if now_ms_override is not None else time.time() * 1000)
        cutoff = now_ms - delay_sec * 1000
        eligible = [f for f in frames if int(f.get("ts") or 0) <= cutoff]
        return {
            "ok": True, "matchId": mid, "delaySec": delay_sec,
            "available": len(eligible) > 0, "frame": eligible[-1] if eligible else None,
            "eligibleCount": len(eligible), "totalBuffered": len(frames),
        }

    # --- Club Internal Challenges & Clashes v4 (Membership RBAC) ---
    def create_club_challenge_v4(self, club_id, title, kind="internal", opponent_club_id="", seed="", target_score=2048, actor_key=""):
        cid = f"cc4_{secrets.token_hex(5)}"
        cb_id = str(club_id or "").strip()[:32]
        ak = str(actor_key or "").strip().lower()[:32]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                club_row = conn.execute("SELECT id, owner_key FROM clubs WHERE id=?", (cb_id,)).fetchone()
                if club_row and ak:
                    mem = conn.execute("SELECT role FROM club_members WHERE club_id=? AND user_key=?", (cb_id, ak)).fetchone()
                    if str(club_row["owner_key"] or "").lower() != ak and (not mem or str(mem["role"] or "") not in ("owner", "officer")):
                        return {"ok": False, "forbidden": True, "error": "Only club owners or officers can create club challenges"}
                conn.execute(
                    "INSERT INTO club_challenges_v4 (id, club_id, opponent_club_id, kind, title, seed, target_score, status, scores_json, created_at) VALUES (?,?,?,?,?,?,?,'active','{}',?)",
                    (cid, cb_id, str(opponent_club_id or "")[:32], str(kind if kind in ("internal", "club_clash", "team_quest") else "internal"), str(title or "Club Challenge")[:64], str(seed or f"CC-{cid[-4:].upper()}")[:64], max(128, int(target_score or 2048)), now),
                )
        return {"ok": True, "id": cid, "clubId": cb_id, "kind": kind}

    def list_club_challenges_v4(self, club_id=""):
        with DB_LOCK:
            with self._connect() as conn:
                if club_id:
                    rows = conn.execute("SELECT * FROM club_challenges_v4 WHERE club_id=? OR opponent_club_id=? ORDER BY created_at DESC LIMIT 30", (str(club_id)[:32], str(club_id)[:32])).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM club_challenges_v4 ORDER BY created_at DESC LIMIT 30").fetchall()
        return [
            {"id": str(r["id"]), "clubId": str(r["club_id"]), "opponentClubId": str(r["opponent_club_id"]), "kind": str(r["kind"]), "title": str(r["title"]), "seed": str(r["seed"]), "targetScore": int(r["target_score"]), "status": str(r["status"]), "createdAt": int(r["created_at"])}
            for r in rows
        ]

    # --- Puzzle Foundry v4 (D4 Canonical Deduplication) ---
    def publish_foundry_puzzle_v4(self, author_key, author_name, payload):
        if not isinstance(payload, dict):
            return {"ok": False, "error": "Invalid puzzle payload"}
        d4_hash = str(payload.get("canonicalHashD4") or "").strip()[:32]
        if not d4_hash:
            return {"ok": False, "error": "Missing canonicalHashD4"}
        raw = json.dumps(payload, ensure_ascii=False)
        if len(raw) > 24576 or self._has_forbidden_code_token(raw):
            return {"ok": False, "error": "Unsafe or oversized puzzle payload"}
        pid = f"pf4_{secrets.token_hex(5)}"
        now = int(time.time())
        try:
            with DB_LOCK:
                with self._connect() as conn:
                    conn.execute(
                        "INSERT INTO puzzle_foundry_v4 (id, author_key, author_name, archetype, title, rule_version, canonical_hash_d4, verification_status, difficulty_basis, difficulty_tier, puzzle_json, created_at) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                        (pid, str(author_key or "")[:32], str(author_name or "Player")[:24], str(payload.get("archetype") or "min_moves_optimal")[:32], str(payload.get("title") or "Foundry Puzzle")[:64], str(payload.get("ruleVersion") or "4.0")[:16], d4_hash, str(payload.get("verification", {}).get("verificationStatus") or "statistical_estimate")[:32], str(payload.get("difficulty", {}).get("difficultyBasis") or "algorithm_estimated")[:32], str(payload.get("difficulty", {}).get("tier") or "Intermediate")[:24], raw, now),
                    )
        except sqlite3.IntegrityError:
            return {"ok": False, "duplicate": True, "error": "Equivalent D4 rotation/mirror puzzle already exists"}
        return {"ok": True, "id": pid, "canonicalHashD4": d4_hash}

    def list_foundry_puzzles_v4(self, archetype="all", limit=30):
        lim = max(1, min(80, int(limit or 30)))
        with DB_LOCK:
            with self._connect() as conn:
                if archetype and archetype != "all":
                    rows = conn.execute("SELECT * FROM puzzle_foundry_v4 WHERE archetype=? ORDER BY created_at DESC LIMIT ?", (str(archetype)[:32], lim)).fetchall()
                else:
                    rows = conn.execute("SELECT * FROM puzzle_foundry_v4 ORDER BY created_at DESC LIMIT ?", (lim,)).fetchall()
        return [
            {"id": str(r["id"]), "author": str(r["author_name"]), "archetype": str(r["archetype"]), "title": str(r["title"]), "canonicalHashD4": str(r["canonical_hash_d4"]), "verificationStatus": str(r["verification_status"]), "difficultyBasis": str(r["difficulty_basis"]), "difficultyTier": str(r["difficulty_tier"]), "puzzle": json.loads(r["puzzle_json"] or "{}"), "attempts": int(r["attempts"]), "solves": int(r["solves"])}
            for r in rows
        ]

    # --- Arena Rule Language (ARL 4.0/5.0) Sandboxed Storage & Strict Schema Check ---
    def publish_arl_rule_v4(self, author_key, author_name, title, arl_doc, playtest=None, parent_id="", rule_id=""):
        if not isinstance(arl_doc, dict):
            return {"ok": False, "error": "ARL document must be a JSON object"}
        raw = json.dumps(arl_doc, ensure_ascii=False)
        raw_pt = json.dumps(playtest if isinstance(playtest, dict) else {}, ensure_ascii=False)
        if len(raw) > 24576 or len(raw_pt) > 8192 or self._has_forbidden_code_token(raw) or self._has_forbidden_code_token(raw_pt) or self._has_forbidden_code_token(title):
            return {"ok": False, "error": "ARL document rejected by server security sandbox"}
        rules_list = arl_doc.get("rules")
        if rules_list is not None and (not isinstance(rules_list, list) or len(rules_list) > 24):
            return {"ok": False, "error": "ARL rules must be an array of at most 24 rules"}
        board_cfg = arl_doc.get("board")
        if isinstance(board_cfg, dict):
            rr = int(board_cfg.get("rows", 4) or 4)
            cc = int(board_cfg.get("cols", 4) or 4)
            if not (2 <= rr <= 8 and 2 <= cc <= 8):
                return {"ok": False, "error": "Board dimensions must be between 2 and 8"}
        now = int(time.time())
        rid = str(rule_id or "").strip()[:32]
        with DB_LOCK:
            with self._connect() as conn:
                if rid:
                    ex = conn.execute("SELECT author_key, version FROM arl_rules_v4 WHERE id=?", (rid,)).fetchone()
                    if ex and str(ex["author_key"]) == str(author_key):
                        ver = int(ex["version"]) + 1
                        conn.execute("UPDATE arl_rules_v4 SET title=?, version=?, arl_json=?, playtest_json=?, updated_at=? WHERE id=?", (str(title)[:64], ver, raw, raw_pt, now, rid))
                        return {"ok": True, "id": rid, "version": ver}
                    elif ex:
                        return {"ok": False, "forbidden": True, "error": "Only the rule author may update this ARL rule"}
                rid = f"arl4_{secrets.token_hex(5)}"
                conn.execute(
                    "INSERT INTO arl_rules_v4 (id, author_key, author_name, title, version, parent_id, arl_json, playtest_json, created_at, updated_at) VALUES (?,?,?, ?,1,?,?,?,?,?)",
                    (rid, str(author_key)[:32], str(author_name)[:24], str(title)[:64], str(parent_id or "")[:32], raw, raw_pt, now, now),
                )
        return {"ok": True, "id": rid, "version": 1}

    def list_arl_rules_v4(self, limit=30):
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM arl_rules_v4 ORDER BY updated_at DESC LIMIT ?", (max(1, min(60, int(limit or 30))),)).fetchall()
        return [
            {"id": str(r["id"]), "author": str(r["author_name"]), "title": str(r["title"]), "version": int(r["version"]), "parentId": str(r["parent_id"]), "arl": json.loads(r["arl_json"] or "{}"), "playtest": json.loads(r["playtest_json"] or "{}"), "updatedAt": int(r["updated_at"])}
            for r in rows
        ]

    # --- Safe AI Model Registry v4/v5 (Strict Ownership & Allowlist Validation) ---
    def register_ai_model_v4(self, owner_key, owner_name, model_meta):
        if not isinstance(model_meta, dict):
            return {"ok": False, "error": "Invalid model metadata"}
        raw = json.dumps(model_meta, ensure_ascii=False)
        if len(raw) > 131072 or self._has_forbidden_code_token(raw):
            return {"ok": False, "error": "Unsafe or oversized model metadata rejected"}
        mh = str(model_meta.get("modelHash") or "").strip()[:64]
        if not mh:
            return {"ok": False, "error": "Missing modelHash integrity digest"}
        arch = str(model_meta.get("arch") or "light_4x4")[:24]
        algo = str(model_meta.get("algorithm") or "tc")[:24]
        if arch not in ("light_4x4", "standard_6x4", "pro_5tuple", "custom_lut"):
            return {"ok": False, "error": "Unsupported model architecture"}
        if algo not in ("td0", "td_lambda", "tc", "hybrid", "expectimax"):
            return {"ok": False, "error": "Unsupported model algorithm"}
        mid = str(model_meta.get("id") or f"mdl4_{secrets.token_hex(5)}")[:48]
        ok_k = str(owner_key or "").strip().lower()[:32]
        now = int(time.time())
        with DB_LOCK:
            with self._connect() as conn:
                ex = conn.execute("SELECT owner_key FROM ai_models_v4 WHERE id=?", (mid,)).fetchone()
                if ex and str(ex["owner_key"]).lower() != ok_k:
                    return {"ok": False, "forbidden": True, "error": "Only the model owner may overwrite this model ID"}
                conn.execute(
                    "INSERT OR REPLACE INTO ai_models_v4 (id, owner_key, owner_name, name, version, arch, algorithm, episodes, model_hash, meta_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (mid, ok_k, str(owner_name or "Researcher")[:24], str(model_meta.get("name") or "Model")[:48], max(1, int(model_meta.get("version") or 1)), arch, algo, max(0, int(model_meta.get("episodes") or 0)), mh, raw, now),
                )
        return {"ok": True, "id": mid, "modelHash": mh}

    def list_ai_models_v4(self, limit=30):
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM ai_models_v4 ORDER BY created_at DESC LIMIT ?", (max(1, min(60, int(limit or 30))),)).fetchall()
        return [
            {"id": str(r["id"]), "owner": str(r["owner_name"]), "name": str(r["name"]), "version": int(r["version"]), "arch": str(r["arch"]), "algorithm": str(r["algorithm"]), "episodes": int(r["episodes"]), "modelHash": str(r["model_hash"]), "meta": json.loads(r["meta_json"] or "{}"), "createdAt": int(r["created_at"])}
            for r in rows
        ]

    # --- Sample-Gated Fairness Report v4 ---
    def get_fairness_report_v4(self, mode="tactics", min_sample=30):
        with DB_LOCK:
            with self._connect() as conn:
                rows = conn.execute("SELECT * FROM fairness_telemetry_v4 WHERE mode=? ORDER BY created_at DESC LIMIT 500", (str(mode or "tactics")[:24],)).fetchall()
        n = len(rows)
        p1_w = sum(1 for r in rows if int(r["winner"]) == 0)
        p2_w = sum(1 for r in rows if int(r["winner"]) == 1)
        decisive = p1_w + p2_w
        powered = n >= int(min_sample)
        return {
            "mode": str(mode or "tactics"),
            "sampleSize": n,
            "minSampleRequired": int(min_sample),
            "conclusionStatus": "statistically_powered" if powered else "insufficient_sample",
            "firstPlayerWinRate": round(p1_w / decisive, 3) if decisive else 0.5,
            "conclusion": "Powered sample evaluated." if powered else f"Insufficient sample (n={n} < {min_sample}); withholding global fairness verdict.",
        }
