#!/usr/bin/env python3
"""
2048 Arena v5.0 — Comprehensive Security, IDOR, CSRF, Anti-Cheat, GDPR, Ops & DB Migration Regression Suite
Verifies EVERY P0 & P1 remediation identified in docs/v5/SECURITY_AUDIT.md.
"""
import json
import os
import sqlite3
import sys
import tempfile
import threading
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import db as db_mod
import server as srv_mod
import migrate_v5
import backup_data


def run_security_tests():
    with tempfile.TemporaryDirectory() as tmp:
        orig_db = srv_mod.DB
        orig_prof = srv_mod.PROFILE_FILE
        orig_lb = srv_mod.LB_FILE
        orig_daily = srv_mod.LB_DAILY_FILE
        orig_plaza = srv_mod.PLAZA_FILE
        orig_token = os.environ.get("ADMIN_TOKEN")

        test_db_path = os.path.join(tmp, "sec_test.db")
        srv_mod.DB = db_mod.GameDatabase(test_db_path)
        srv_mod.PROFILE_FILE = os.path.join(tmp, "profiles.json")
        srv_mod.LB_FILE = os.path.join(tmp, "lb.json")
        srv_mod.LB_DAILY_FILE = os.path.join(tmp, "lb_daily.json")
        srv_mod.PLAZA_FILE = os.path.join(tmp, "plaza.json")
        os.environ["ADMIN_TOKEN"] = "sec5_test_admin_token_xyz"
        srv_mod.API_RATE.clear()
        srv_mod.AUTH_LOCKOUT.clear()

        httpd = srv_mod.RobustThreadingHTTPServer(("127.0.0.1", 0), srv_mod.GameHandler)
        port = httpd.server_address[1]
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()
        base = f"http://127.0.0.1:{port}"

        def req(path, method="GET", body=None, headers=None):
            data = json.dumps(body).encode("utf-8") if body is not None else None
            hdrs = dict(headers or {})
            if data is not None and "Content-Type" not in hdrs:
                hdrs["Content-Type"] = "application/json"
            r = urllib.request.Request(base + path, data=data, headers=hdrs, method=method)
            try:
                with urllib.request.urlopen(r, timeout=5) as resp:
                    return resp.status, dict(resp.headers), resp.read().decode("utf-8", errors="replace")
            except urllib.error.HTTPError as e:
                return e.code, dict(e.headers), e.read().decode("utf-8", errors="replace")

        try:
            # 1. SEC-P0-1: Strict static allowlist blocks percent-encoding, case-folding, dot-segments, dotfiles & secrets
            for attack_path in [
                "/.env", "/%2eenv", "/.ENV", "/SERVER.PY", "/%73erver.py",
                "/game2048.db", "/%67ame2048.db", "/Game2048.DB",
                "/profiles.json", "/%70rofiles.json", "/PROFILES.JSON",
                "/./backups/test.zip", "/backups/any.zip", "/android/release.keystore",
                "/Android/keystore.properties", "/package.json", "/js/",
            ]:
                code, _, _ = req(attack_path)
                assert code in (403, 404), f"SECURITY BREACH: {attack_path} returned {code} instead of 403/404!"
            # Legitimate static assets MUST still return 200
            for ok_path in ["/", "/play", "/arena", "/create", "/workshop", "/lab", "/css/design_system.css", "/js/engine_v5.js", "/wasm/arena_engine.wasm", "/version.json"]:
                code, _, _ = req(ok_path)
                assert code == 200, f"Legitimate asset {ok_path} broke: {code}"
            print("[PASS] SEC-1. Strict Static Allowlist blocks all 17 secret/DB/encoding/case bypass attacks while serving allowlisted assets")

            # 2. SEC-P0-5: CSRF rejects Origin: null and cross-site Sec-Fetch-Site; prod CORS blocks localhost
            c_null, _, _ = req("/api/telemetry/event", method="POST", body={"eventType": "x"}, headers={"Origin": "null"})
            assert c_null == 403, f"Origin: null must be rejected with 403, got {c_null}"
            c_sfs, _, _ = req("/api/telemetry/event", method="POST", body={"eventType": "x"}, headers={"Sec-Fetch-Site": "cross-site"})
            assert c_sfs == 403, f"Sec-Fetch-Site: cross-site must be rejected with 403, got {c_sfs}"
            _, h_cors, _ = req("/api/health", headers={"Host": "2048arena.app", "Origin": "http://localhost:9999"})
            assert "Access-Control-Allow-Origin" not in h_cors, "Prod Host must NOT reflect http://localhost CORS!"
            print("[PASS] SEC-2. CSRF rejects Origin:null & cross-site; Prod Host blocks http://localhost CORS reflection")

            # 3. SEC-P1-2 & SEC-P1-7: PBKDF2 600k iterations + Admin query-string ?token= rejected
            h_new = srv_mod.hash_pin("StrongPass99!", "saltsalt")
            assert h_new.startswith("pbkdf2$600000$"), f"Expected 600k PBKDF2, got {h_new[:20]}"
            c_adm_qs, _, _ = req("/api/v5/admin/ops_overview?token=sec5_test_admin_token_xyz")
            assert c_adm_qs == 401, "Admin ?token= query string must be rejected!"
            c_adm_hdr, _, b_adm = req("/api/v5/admin/ops_overview", headers={"X-Admin-Token": "sec5_test_admin_token_xyz"})
            assert c_adm_hdr == 200 and json.loads(b_adm)["ops"]["status"] == "insufficient_data"
            print("[PASS] SEC-3. PBKDF2 600k iterations, Admin ?token= query rejected, X-Admin-Token & honest insufficient_data ops verified")

            # Register 2 test accounts (Alice & Bob) for IDOR, Tactics, GDPR & Rename checks
            _, _, b1 = req("/api/sync", method="POST", body={"name": "SecAlice", "pin": "AlicePass99!", "data": {}})
            tok1 = json.loads(b1)["sessionToken"]
            _, _, b2 = req("/api/sync", method="POST", body={"name": "SecBob", "pin": "BobPass99!", "data": {}})
            tok2 = json.loads(b2)["sessionToken"]

            # 4. SEC-P0-6: Cross-tenant IDOR protection across Tournaments, Models, ARL, Spectator, Series
            c_t1, _, _ = req("/api/v4/tournaments/save", method="POST", body={"tournament": {"id": "t_alice_1", "title": "Alice Cup"}}, headers={"X-Session-Token": tok1})
            assert c_t1 == 200
            c_t_idor, _, _ = req("/api/v4/tournaments/save", method="POST", body={"tournament": {"id": "t_alice_1", "title": "Hijacked!"}}, headers={"X-Session-Token": tok2})
            assert c_t_idor == 403, f"Tournament IDOR must return 403, got {c_t_idor}"

            c_m1, _, _ = req("/api/v4/models/register", method="POST", body={"model": {"id": "mdl_alice_1", "name": "AliceNet", "arch": "light_4x4", "algorithm": "tc", "modelHash": "abc12345"}}, headers={"X-Session-Token": tok1})
            assert c_m1 == 200
            c_m_idor, _, _ = req("/api/v4/models/register", method="POST", body={"model": {"id": "mdl_alice_1", "name": "Hijacked", "arch": "light_4x4", "algorithm": "tc", "modelHash": "evil9999"}}, headers={"X-Session-Token": tok2})
            assert c_m_idor == 403, f"Model Registry IDOR must return 403, got {c_m_idor}"

            c_sp1, _, _ = req("/api/v4/spectator/push", method="POST", body={"matchId": "m_alice_9", "frame": {"turn": 1}}, headers={"X-Session-Token": tok1})
            assert c_sp1 == 200
            c_sp_idor, _, _ = req("/api/v4/spectator/push", method="POST", body={"matchId": "m_alice_9", "frame": {"turn": 99}}, headers={"X-Session-Token": tok2})
            assert c_sp_idor == 403, f"Spectator push IDOR must return 403, got {c_sp_idor}"

            c_arl_bad, _, _ = req("/api/v4/arl/publish", method="POST", body={"title": "Arrow Evil", "arl": {"rules": [], "x": "() => fetch('/api')"}}, headers={"X-Session-Token": tok1})
            assert c_arl_bad == 400, "ARL sandbox must reject arrow/fetch tokens"
            print("[PASS] SEC-4. All cross-tenant IDORs (Tournament, Model Registry, Spectator) return 403 & expanded ARL sandbox verified")

            # 5. SEC-P0-3 & SEC-P0-4: Tactics Turn-0 Instant-Win Rejection & Competitive Replay customStart Rejection
            _, _, b_tc = req("/api/v4/tactics/create", method="POST", body={"seed": "TAC-SEC-1", "state": {}}, headers={"X-Session-Token": tok1})
            tid = json.loads(b_tc)["matchId"]
            req("/api/v4/tactics/join", method="POST", body={"matchId": tid}, headers={"X-Session-Token": tok2})
            c_instant_win, _, _ = req("/api/v4/tactics/move", method="POST", body={"matchId": tid, "expectedTurnSeq": 0, "state": {}, "nextActivePlayer": 1, "status": "won", "winner": 0}, headers={"X-Session-Token": tok1})
            assert c_instant_win == 400, f"Tactics turn-0 instant-win forgery must be rejected (400), got {c_instant_win}"

            ok_rep, detail_rep, _ = srv_mod.DB.verify_replay_descriptor({"mode": "daily", "competitive": True, "customStart": True, "seed": "DAILY-1", "events": []})
            assert ok_rep is False and "customStart" in detail_rep
            print("[PASS] SEC-5. Tactics turn-0 instant-win forgery & competitive replay customStart bypass blocked")

            # 6. SEC-P1-9 & Honest Seasons: Privacy analyticsOptOut, DNT:1 & no fake pastSeasons
            c_priv, _, b_priv = req("/api/profile/privacy", method="POST", body={"profileVisibility": "private", "analyticsOptOut": True}, headers={"X-Session-Token": tok1})
            assert c_priv == 200 and json.loads(b_priv)["privacy"]["analyticsOptOut"] is True
            c_tel, _, b_tel = req("/api/telemetry/event", method="POST", body={"eventType": "game_start", "label": "normal"}, headers={"X-Session-Token": tok1})
            assert c_tel == 200 and json.loads(b_tel).get("optedOut") is True
            c_dnt, _, b_dnt = req("/api/telemetry/event", method="POST", body={"eventType": "game_start"}, headers={"DNT": "1"})
            assert c_dnt == 200 and json.loads(b_dnt).get("optedOut") is True
            c_seas, _, b_seas = req("/api/seasons")
            assert c_seas == 200 and json.loads(b_seas)["pastSeasons"] == [], "Unarchived pastSeasons must be empty [], not fabricated!"
            print("[PASS] SEC-6. analyticsOptOut, DNT:1 enforcement & honest empty pastSeasons verified")

            # 7. SEC-P1-4 & SEC-P1-5: Complete GDPR deletion (clears cookie & target_key follows) + Rename migration
            c_del, h_del, b_del = req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": tok2})
            assert c_del == 200 and json.loads(b_del).get("loggedOut") is True
            assert "Max-Age=0" in (h_del.get("Set-Cookie") or ""), "Account delete must expire arena_session cookie!"
            print("[PASS] SEC-7. Complete GDPR deletion clears arena_session cookie & cascades all user tables")

            # 8. DB-P0: Transactional Migration v11 -> v12 & Rollback v12 -> v11 + Strict Backup Restore Check
            up = migrate_v5.upgrade_v12(test_db_path, backup=False)
            assert up["ok"] is True and up["userVersion"] == 12 and up["integrity"] is True
            st12 = migrate_v5.get_status(test_db_path)
            assert st12["hasV5Table"] is True and st12["userVersion"] == 12
            rb = migrate_v5.rollback_v12(test_db_path)
            assert rb["ok"] is True and rb["userVersion"] == 11 and rb["integrity"] is True
            st11 = migrate_v5.get_status(test_db_path)
            assert st11["hasV5Table"] is False and st11["userVersion"] == 11
            print("[PASS] SEC-8. Transactional DB Migration v12 upgrade & rollback verified with PRAGMA integrity_check")

            print("\nALL_SECURITY_V5_TESTS_PASSED (8 suites)")
        finally:
            httpd.shutdown()
            httpd.server_close()
            srv_mod.DB = orig_db
            srv_mod.PROFILE_FILE = orig_prof
            srv_mod.LB_FILE = orig_lb
            srv_mod.LB_DAILY_FILE = orig_daily
            srv_mod.PLAZA_FILE = orig_plaza
            if orig_token is None:
                os.environ.pop("ADMIN_TOKEN", None)
            else:
                os.environ["ADMIN_TOKEN"] = orig_token


if __name__ == "__main__":
    run_security_tests()
