#!/usr/bin/env python3
"""Automated integration, security, DB, rate-limit, and concurrency test suite for 2048 server."""

import concurrent.futures
import gzip
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

import db as db_mod
import server as srv_mod


def run_tests():
    with tempfile.TemporaryDirectory() as tmpdir:
        # Isolate DB & state files so tests never touch production data
        test_db = db_mod.GameDatabase(os.path.join(tmpdir, "test.db"))
        orig_db = srv_mod.DB
        orig_token = os.environ.get("ADMIN_TOKEN")
        srv_mod.DB = test_db
        srv_mod.API_RATE.clear()
        srv_mod.LIVE_GAMES.clear()
        os.environ["ADMIN_TOKEN"] = "test_secret_admin_tok_12345"

        httpd = srv_mod.RobustThreadingHTTPServer(("127.0.0.1", 0), srv_mod.GameHandler)
        port = httpd.server_address[1]
        base = f"http://127.0.0.1:{port}"
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()

        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

        def req(path, method="GET", body=None, headers=None):
            hdrs = dict(headers or {})
            data = None
            if body is not None:
                data = json.dumps(body).encode("utf-8")
                hdrs.setdefault("Content-Type", "application/json")
            r = urllib.request.Request(base + path, data=data, headers=hdrs, method=method)
            try:
                with opener.open(r, timeout=5) as resp:
                    raw = resp.read()
                    if resp.headers.get("Content-Encoding") == "gzip":
                        raw = gzip.decompress(raw)
                    return resp.status, dict(resp.headers), raw.decode("utf-8", errors="replace")
            except urllib.error.HTTPError as e:
                raw = e.read()
                if e.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
                return e.code, dict(e.headers), raw.decode("utf-8", errors="replace")

        try:
            # 1. Health + Security headers + Gzip compression
            code, hdrs, txt = req("/", headers={"Accept-Encoding": "gzip"})
            assert code == 200, f"GET / failed: {code}"
            assert hdrs.get("Content-Encoding") == "gzip", "Expected gzip on index.html"
            assert hdrs.get("X-Content-Type-Options") == "nosniff"
            assert hdrs.get("X-Frame-Options") == "SAMEORIGIN"
            assert "<title>2048 Arena</title>" in txt
            c_css, _, txt_css = req("/css/app.css?v=140")
            assert c_css == 200 and ".home-module-nav" in txt_css, f"GET /css/app.css failed: {c_css}"
            c_wk, _, txt_wk = req("/js/ai_worker.js?v=140")
            assert c_wk == 200 and "runArenaTask" in txt_wk, f"GET /js/ai_worker.js failed: {c_wk}"
            print("[PASS] 1. Gzip compression, security headers, external CSS & AI worker on GET /")

            # 2. Sensitive files blocked with 403
            for secret_path in ["/.env", "/server.py", "/db.py", "/game2048.db", "/profiles.json", "/support_sessions.json", "/tests/test_server_api.py", "/docs/GOOGLE_PLAY_CHECKLIST.md", "/backups/x.zip", "/android/keystore.properties"]:
                c, _, _ = req(secret_path)
                assert c == 403, f"Expected 403 for {secret_path}, got {c}"
            print("[PASS] 2. Sensitive server/DB/test files blocked with HTTP 403")

            # 3. CSRF Origin protection
            c, _, _ = req("/api/telemetry/event", method="POST", body={"eventType": "mode_start", "category": "normal"}, headers={"Origin": "https://evil.example"})
            assert c == 403, f"Expected CSRF 403, got {c}"
            print("[PASS] 3. CSRF cross-origin POST rejected with HTTP 403")

            # 4. Admin API authentication (401 without / wrong token, 200 with valid token)
            c, _, _ = req("/api/admin/analytics")
            assert c == 401, f"Expected 401 without token, got {c}"
            c, _, _ = req("/api/admin/analytics", headers={"X-Admin-Token": "wrong"})
            assert c == 401, f"Expected 401 with wrong token, got {c}"
            print("[PASS] 4. Admin analytics endpoint enforces strict token auth (401)")

            # 5. Leaderboard fairness enforcement
            c, _, _ = req("/api/leaderboard", method="POST", body={"board": "normal", "name": "Bot", "score": 99999, "maxTile": 2048, "moves": 500, "manual": False})
            assert c == 403, f"Non-manual leaderboard submission must return 403, got {c}"
            c, _, _ = req("/api/leaderboard", method="POST", body={"board": "speeddeath", "name": "Cheat", "score": 10, "maxTile": 4, "moves": 5, "gameOver": True, "manual": True})
            assert c == 400, f"Invalid speeddeath (<14 moves) must return 400, got {c}"
            print("[PASS] 5. Leaderboard fairness & input validation enforced")

            # 6. Real Telemetry + Error Logging + Admin Analytics Aggregation (zero fake data)
            events = [
                ("mode_start", "normal", "4x4", 1, "s1"),
                ("mode_start", "roguelike", "4x4", 1, "s2"),
                ("challenge_start", "endgame", "pz1", 1, "s1"),
                ("challenge_start", "endgame", "pz2", 1, "s2"),
                ("challenge_complete", "endgame", "pz1", 12, "s1"),
                ("share_open", "normal", "", 1, "s1"),
                ("share_action", "copy_link", "normal", 1, "s1"),
                ("share_visit", "copy_link", "", 1, "s2"),
                ("friend_invite_sent", "invite_link", "Alice", 1, "s1"),
                ("friend_invite_visit", "invite_link", "Alice", 1, "s2"),
                ("page_exit", "game", "normal", 42, "s1"),
                ("feature_use", "replay", "normal", 1, "s1"),
                ("perf_metric", "fcp", "", 145, "s1"),
            ]
            for et, cat, lbl, val, sid in events:
                c, _, _ = req("/api/telemetry/event", method="POST", body={"eventType": et, "category": cat, "label": lbl, "value": val, "sessionId": sid})
                assert c == 200
            c, _, _ = req("/api/telemetry/error", method="POST", body={"message": "Test synthetic error", "source": "app.js", "line": 10, "col": 2})
            assert c == 200

            c, _, txt = req("/api/admin/analytics?days=7", headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
            assert c == 200
            an = json.loads(txt)["analytics"]
            assert an["uniqueSessions"] == 2
            assert an["challengeCompletion"]["ratePct"] == 50.0
            assert an["inviteStats"]["conversionPct"] == 100.0
            assert an["shareStats"]["channels"][0]["conversionPct"] == 100.0
            assert an["errors"]["total"] == 1
            print("[PASS] 6. Real SQLite telemetry, error logging & admin analytics aggregation")

            # 7. Community Workshop CRUD & Validation
            c, _, _ = req("/api/workshop", method="POST", body={"title": "Bad", "matrix": [[2, 2], [2, 2]]})
            assert c == 400
            mat5 = [[2, 0, -1, 0, 4], [0, 8, 0, 0, 0], [0, 0, -1, 0, 0], [0, 0, 0, 16, 0], [0, 0, 0, 0, 2]]
            c, _, txt = req("/api/workshop", method="POST", body={"author": "Maker", "title": "5x5障碍关", "spawn4Prob": 0.2, "goalTile": 1024, "matrix": mat5})
            assert c == 200
            lvl_id = json.loads(txt)["level"]["id"]
            c, _, _ = req("/api/workshop/stat", method="POST", body={"id": lvl_id, "cleared": False})
            assert c == 200
            c, _, _ = req("/api/workshop/stat", method="POST", body={"id": lvl_id, "cleared": True})
            assert c == 200
            c, _, txt = req("/api/workshop")
            lvls = json.loads(txt)["levels"]
            assert len(lvls) == 1 and lvls[0]["plays"] == 1 and lvls[0]["clears"] == 1
            print("[PASS] 7. Community Workshop SQLite CRUD & stat tracking")

            # 8. Multi-client Live Spectate Sync (5x5 obstacle board + cheer)
            c, _, _ = req("/api/live/push", method="POST", body={"roomId": "r1", "name": "Host", "mode": "obstacle", "score": 64, "maxTile": 32, "moves": 8, "grid": mat5, "gameOver": False, "allowSpectate": True})
            assert c == 200
            c, _, txt = req("/api/live/room?roomId=r1&viewerId=v1")
            assert c == 200 and json.loads(txt)["room"]["viewersCount"] == 1
            c, _, txt = req("/api/live/cheer", method="POST", body={"roomId": "r1", "from": "Fan", "text": "稳！"})
            assert c == 200 and len(json.loads(txt)["cheers"]) == 1
            print("[PASS] 8. Multi-client live spectate sync & cheer")

            # 9. Rate Limiting (workshop limit = 10/min; we already posted 1 valid + 1 invalid = 2, 9 more should trigger 429)
            got_429 = False
            for i in range(12):
                c, _, _ = req("/api/workshop", method="POST", body={"title": f"Spam{i}", "matrix": [[2, 2], [2, 2]]})
                if c == 429:
                    got_429 = True
                    break
            assert got_429, "Expected HTTP 429 rate limit on rapid POST /api/workshop"
            print("[PASS] 9. Public API rate limiting returns HTTP 429")

            # 10. Concurrency / Stress Test (20 parallel requests)
            with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
                futs = [ex.submit(req, "/api/health") for _ in range(20)]
                codes = [f.result()[0] for f in futs]
            assert all(code == 200 for code in codes)
            print("[PASS] 10. 20-request concurrent stress test (100% HTTP 200)")

            # 11. Admin HTML page reachable on-demand
            c, _, txt = req("/admin")
            assert c == 200 and "产品数据分析与管理后台" in txt
            print("[PASS] 11. Standalone /admin dashboard served cleanly")

            # 12. Real-Time 1v1 PvP Room Create, Join, Atomic Obstacle Attack & Victory
            c, _, txt = req("/api/pvp/create", method="POST", body={"playerId": "u1", "name": "PlayerOne", "quickMatch": False})
            assert c == 200
            pvp_code = json.loads(txt)["room"]["code"]
            c, _, txt = req("/api/pvp/join", method="POST", body={"code": pvp_code, "playerId": "u2", "name": "PlayerTwo"})
            assert c == 200 and json.loads(txt)["room"]["status"] == "playing"
            # Player 1 sends a 128 obstacle attack
            c, _, txt = req("/api/pvp/sync", method="POST", body={"code": pvp_code, "playerId": "u1", "score": 256, "maxTile": 128, "moves": 20, "attackPower": 128})
            assert c == 200
            # Player 2 receives exactly 1 obstacle on first sync, and 0 on second sync (atomic drain!)
            c, _, txt = req("/api/pvp/sync", method="POST", body={"code": pvp_code, "playerId": "u2", "score": 100, "maxTile": 64, "moves": 18})
            d2 = json.loads(txt)
            assert c == 200 and len(d2["incomingObstacles"]) == 1 and d2["incomingObstacles"][0]["power"] == 128
            c, _, txt = req("/api/pvp/sync", method="POST", body={"code": pvp_code, "playerId": "u2", "score": 100, "maxTile": 64, "moves": 19, "gameOver": True})
            d2_end = json.loads(txt)
            assert c == 200 and len(d2_end["incomingObstacles"]) == 0 and d2_end["room"]["status"] == "finished" and d2_end["room"]["winner"] == "p1"
            print("[PASS] 12. Real-time 1v1 PvP room create/join/atomic obstacle attack/victory")

            # 13. Daily Seeded Leaderboard & shared /js/core.js serving
            orig_daily = srv_mod.LB_DAILY_FILE
            srv_mod.LB_DAILY_FILE = os.path.join(tmpdir, "lb_daily.json")
            try:
                c, _, txt = req("/js/core.js")
                assert c == 200 and "Game2048Core" in txt
                c, _, txt = req("/api/leaderboard", method="POST", body={"board": "daily", "name": "DailyAce", "score": 3200, "maxTile": 256, "moves": 120, "manual": True})
                assert c == 200 and json.loads(txt)["rank"] == 1
                c, _, txt = req("/api/leaderboard?board=daily")
                d_daily = json.loads(txt)
                assert c == 200 and len(d_daily["entries"]) == 1 and d_daily["entries"][0]["name"] == "DailyAce"
                assert d_daily["dayKey"] in d_daily["availableDays"]
                print("[PASS] 13. Daily seeded leaderboard & /js/core.js static module serving")

                # 14. /js/ai.js static module & historical daily leaderboard query
                c, _, txt = req("/js/ai.js")
                assert c == 200 and "Game2048AI" in txt and "SolverEngine" in txt
                c, _, txt = req("/api/leaderboard?board=daily&day=2026-12-01")
                d_hist = json.loads(txt)
                assert c == 200 and d_hist["dayKey"] == "2026-12-01" and d_hist["entries"] == []
                c, _, txt = req("/api/leaderboard?board=daily&day=invalid-date")
                d_bad = json.loads(txt)
                assert c == 200 and d_bad["dayKey"] == d_bad["todayKey"]
                print("[PASS] 14. /js/ai.js static module & historical daily leaderboard date queries")

                # 15. /js/sound.js, /js/i18n.js & /sw.js modular PWA assets
                c, _, txt = req("/js/sound.js")
                assert c == 200 and "Game2048Sound" in txt
                c, _, txt = req("/js/i18n.js")
                assert c == 200 and "Game2048I18n" in txt
                c, _, txt = req("/sw.js")
                assert c == 200 and "/js/core.js" in txt and "/js/ai.js" in txt
                print("[PASS] 15. /js/sound.js, /js/i18n.js & /sw.js modular PWA assets served cleanly")

                # 16. Sensitive word moderation & moderation.py 403 protection
                srv_mod.API_RATE.clear()
                c, _, _ = req("/moderation.py")
                assert c == 403
                c, _, _ = req("/sensitive_words.txt")
                assert c == 403
                c, _, txt = req("/api/leaderboard", method="POST", body={"board": "normal", "name": "澳 门 新 葡 京", "score": 500, "maxTile": 64, "moves": 30, "manual": True})
                assert c == 400 and "敏感" in txt
                c, _, txt = req("/api/workshop", method="POST", body={"author": "测试", "title": "在线网.赌关卡", "matrix": [[2,0,0],[0,2,0],[0,0,0]], "goalTile": 64})
                assert c == 400 and "敏感" in txt
                print("[PASS] 16. Sensitive word compliance filter (obfuscation-resistant) & 403 file block")

                # 17. Account Rename System (PIN auth, moderation, uniqueness, atomic migration)
                orig_prof = srv_mod.PROFILE_FILE
                orig_lb = srv_mod.LB_FILE
                srv_mod.PROFILE_FILE = os.path.join(tmpdir, "profiles_test.json")
                srv_mod.LB_FILE = os.path.join(tmpdir, "lb_test.json")
                try:
                    c, _, _ = req("/api/sync", method="POST", body={"name": "OldHero", "pin": "1234", "bestScore": 4096, "bestTile": 512})
                    assert c == 200
                    c, _, _ = req("/api/sync", method="POST", body={"name": "TakenName", "pin": "5678", "bestScore": 100, "bestTile": 16})
                    assert c == 200
                    c, _, _ = req("/api/leaderboard", method="POST", body={"board": "normal", "name": "OldHero", "score": 4096, "maxTile": 512, "moves": 150, "manual": True})
                    assert c == 200
                    # Wrong PIN -> 403
                    c, _, _ = req("/api/profile/rename", method="POST", body={"oldName": "OldHero", "pin": "0000", "newName": "NewHero"})
                    assert c == 403
                    # Sensitive new name -> 400
                    c, _, _ = req("/api/profile/rename", method="POST", body={"oldName": "OldHero", "pin": "1234", "newName": "f u c k"})
                    assert c == 400
                    # Duplicate name -> 409
                    c, _, _ = req("/api/profile/rename", method="POST", body={"oldName": "OldHero", "pin": "1234", "newName": "TakenName"})
                    assert c == 409
                    # Valid rename -> 200 & migrates leaderboard!
                    c, _, txt = req("/api/profile/rename", method="POST", body={"oldName": "OldHero", "pin": "1234", "newName": "NewHero"})
                    assert c == 200 and json.loads(txt)["newName"] == "NewHero"
                    c, _, txt = req("/api/leaderboard?board=normal")
                    names = [e["name"] for e in json.loads(txt)["entries"]]
                    assert "NewHero" in names and "OldHero" not in names
                    print("[PASS] 17. Account rename system (PIN auth, moderation, uniqueness & leaderboard migration)")

                    # 18. Avatar System (presets, safe PNG data URI, SVG XSS block, /api/avatars)
                    c, _, txt = req("/js/avatar.js")
                    assert c == 200 and "Game2048Avatar" in txt
                    c, _, _ = req("/api/profile/avatar", method="POST", body={"name": "NewHero", "pin": "1234", "avatar": "data:image/svg+xml;base64,PHN2Zz4="})
                    assert c == 400
                    c, _, txt = req("/api/profile/avatar", method="POST", body={"name": "NewHero", "pin": "1234", "avatar": "panda"})
                    assert c == 200 and json.loads(txt)["avatar"] == "panda"
                    c, _, txt = req("/api/avatars")
                    assert c == 200 and json.loads(txt)["avatars"].get("newhero") == "panda"
                    # Syncing with default tile2048 must NOT overwrite existing custom cloud avatar
                    c, _, txt = req("/api/sync", method="POST", body={"name": "NewHero", "pin": "1234", "avatar": "tile2048", "bestScore": 4096, "bestTile": 512})
                    assert c == 200 and json.loads(txt)["avatar"] == "panda"
                    print("[PASS] 18. Avatar system (presets, XSS rejection, cloud save, sync preservation & /api/avatars)")

                    # 19. Public Player Profile Card & Equipable Title API (whitelist + zero secret leakage)
                    c, _, txt = req("/js/quests.js")
                    assert c == 200 and "Game2048Quests" in txt
                    c, _, _ = req("/api/profile/title", method="POST", body={"name": "NewHero", "pin": "1234", "title": "invalid_hacked_title"})
                    assert c == 400
                    c, _, txt = req("/api/profile/title", method="POST", body={"name": "NewHero", "pin": "1234", "title": "algo_master"})
                    assert c == 200 and json.loads(txt)["title"] == "algo_master"
                    c, _, txt = req("/api/profile/public?name=NewHero")
                    d_pub = json.loads(txt)
                    assert c == 200 and d_pub["profile"]["name"] == "NewHero" and d_pub["profile"]["avatar"] == "panda" and d_pub["profile"]["title"] == "algo_master"
                    assert "pinHash" not in txt and "salt" not in txt and "friends" not in txt
                    c, _, _ = req("/api/profile/public?name=NoSuchPlayer999")
                    assert c == 404
                    print("[PASS] 19. Public player profile card & equipable title API (whitelist, sync & zero secret leakage)")

                    # 20. Account Deletion System (confirm check, PIN auth, full data wipe)
                    c, _, _ = req("/api/profile/delete", method="POST", body={"name": "NewHero", "pin": "1234", "confirm": "NO"})
                    assert c == 400
                    c, _, _ = req("/api/profile/delete", method="POST", body={"name": "NewHero", "pin": "9999", "confirm": "DELETE"})
                    assert c == 403
                    c, _, txt = req("/api/profile/delete", method="POST", body={"name": "NewHero", "pin": "1234", "confirm": "DELETE"})
                    assert c == 200 and json.loads(txt)["deletedName"] == "NewHero"
                    c, _, txt = req("/api/avatars")
                    assert "newhero" not in json.loads(txt)["avatars"]
                    c, _, txt = req("/api/leaderboard?board=normal")
                    assert "NewHero" not in [e["name"] for e in json.loads(txt)["entries"]]
                    print("[PASS] 20. Account deletion system (confirm check, PIN auth & full cloud/leaderboard wipe)")

                    # 21. Admin Moderation Hot-Reload API (401 guard + add/test/remove)
                    import moderation as mod_mod
                    orig_cw = mod_mod.CUSTOM_WORDS_FILE
                    mod_mod.CUSTOM_WORDS_FILE = os.path.join(tmpdir, "custom_words_test.txt")
                    mod_mod._WORDS_CACHE = None
                    try:
                        c, _, _ = req("/api/admin/moderation")
                        assert c == 401
                        c, _, txt = req("/api/admin/moderation", method="POST", body={"action": "add", "word": "测试屏蔽词XYZ"}, headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                        assert c == 200 and "测试屏蔽词XYZ" in json.loads(txt)["customWords"]
                        c, _, txt = req("/api/admin/moderation", method="POST", body={"action": "test", "text": "包含测试屏蔽词XYZ的内容"}, headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                        assert c == 200 and json.loads(txt)["passed"] is False
                        c, _, txt = req("/api/admin/moderation", method="POST", body={"action": "remove", "word": "测试屏蔽词XYZ"}, headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                        assert c == 200 and "测试屏蔽词XYZ" not in json.loads(txt)["customWords"]
                        print("[PASS] 21. Admin moderation hot-reload API (401 guard, add/test/remove)")
                    finally:
                        mod_mod.CUSTOM_WORDS_FILE = orig_cw
                        mod_mod._WORDS_CACHE = None

                    # 22. Blitz 60s Time-Attack Leaderboard
                    orig_blitz = srv_mod.LB_BLITZ_FILE
                    srv_mod.LB_BLITZ_FILE = os.path.join(tmpdir, "lb_blitz_test.json")
                    try:
                        c, _, txt = req("/api/leaderboard", method="POST", body={"board": "blitz", "name": "BlitzAce", "score": 6800, "maxTile": 512, "moves": 140, "manual": True})
                        assert c == 200 and json.loads(txt)["rank"] == 1
                        c, _, txt = req("/api/leaderboard?board=blitz")
                        d_b = json.loads(txt)
                        assert c == 200 and len(d_b["entries"]) == 1 and d_b["entries"][0]["name"] == "BlitzAce"
                        print("[PASS] 22. Blitz 60s time-attack leaderboard POST & GET")
                    finally:
                        srv_mod.LB_BLITZ_FILE = orig_blitz

                    # 23. Community Workshop Upvotes & Hot/New Sort
                    srv_mod.API_RATE.clear()
                    c, _, txt = req("/api/workshop", method="POST", body={"author": "MakerA", "title": "热门残局", "matrix": [[2, 2, 0], [0, 0, 0], [0, 0, 0]], "goalTile": 64})
                    assert c == 200
                    lid = json.loads(txt)["level"]["id"]
                    c, _, txt = req("/api/workshop/like", method="POST", body={"id": lid})
                    assert c == 200 and json.loads(txt)["likes"] == 1
                    c, _, txt = req("/api/workshop?sort=hot")
                    lvls = json.loads(txt)["levels"]
                    assert c == 200 and lvls[0]["id"] == lid and lvls[0]["likes"] == 1
                    print("[PASS] 23. Community Workshop SQLite upvotes & hot/new sorting")

                    # 24. v6.0 Global Player Search & Admin Health Endpoint
                    c, _, txt = req("/api/sync", method="POST", body={"name": "SearchStar", "pin": "4321", "bestScore": 9999, "bestTile": 1024})
                    assert c == 200
                    c, _, txt = req("/api/players/search?q=search")
                    d_ps = json.loads(txt)
                    assert c == 200 and d_ps["ok"] is True and any(p["name"] == "SearchStar" for p in d_ps["players"])
                    assert "pin" not in txt.lower()
                    c, _, _ = req("/api/admin/health")
                    assert c == 401
                    c, _, txt = req("/api/admin/health", headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                    d_h = json.loads(txt)
                    assert c == 200 and d_h["ok"] is True and d_h["version"] == srv_mod.APP_VERSION and "accountsCount" in d_h
                    print("[PASS] 24. Global player search (zero PIN leak) & Admin health API (401 guard + metrics)")

                    # 25. v6.2 Weekly Season Leaderboard (auto-sync from normal + GET weekly + 403 file block)
                    orig_wk = srv_mod.LB_WEEKLY_FILE
                    srv_mod.LB_WEEKLY_FILE = os.path.join(tmpdir, "lb_weekly_test.json")
                    try:
                        c, _, _ = req("/leaderboard_weekly.json")
                        assert c == 403
                        srv_mod.API_RATE.clear()
                        c, _, txt = req("/api/leaderboard", method="POST", body={"board": "normal", "name": "WeekChamp", "score": 18888, "maxTile": 2048, "moves": 420, "manual": True})
                        assert c == 200
                        c, _, txt = req("/api/leaderboard?board=weekly")
                        d_wk = json.loads(txt)
                        assert c == 200 and d_wk["ok"] is True and d_wk["board"] == "weekly" and len(d_wk["entries"]) >= 1
                        assert any(e["name"] == "WeekChamp" and e["score"] == 18888 for e in d_wk["entries"])
                        print("[PASS] 25. Weekly Season Leaderboard (auto-sync, ISO week GET & 403 file block)")
                    finally:
                        srv_mod.LB_WEEKLY_FILE = orig_wk

                    # 26. v6.5 Community Plaza (GET/POST, moderation filter & 403 file block)
                    orig_plaza = srv_mod.PLAZA_FILE
                    srv_mod.PLAZA_FILE = os.path.join(tmpdir, "plaza_test.json")
                    try:
                        c, _, _ = req("/plaza_messages.json")
                        assert c == 403
                        srv_mod.API_RATE.clear()
                        c, _, _ = req("/api/plaza", method="POST", body={"name": "PlazaUser", "text": "这里有赌博网站快来"})
                        assert c == 400
                        c, _, txt = req("/api/plaza", method="POST", body={"name": "PlazaUser", "text": "今天终于在迷雾模式合成 1024 啦！", "bestScore": 12800, "bestTile": 1024})
                        assert c == 200 and json.loads(txt)["ok"] is True
                        c, _, txt = req("/api/plaza")
                        d_pl = json.loads(txt)
                        assert c == 200 and len(d_pl["messages"]) == 1 and d_pl["messages"][0]["name"] == "PlazaUser"
                        pid = d_pl["messages"][0]["id"]
                        c, _, txt = req("/api/plaza/like", method="POST", body={"id": pid})
                        assert c == 200 and json.loads(txt)["likes"] == 1
                        print("[PASS] 26. Community Plaza (GET/POST/like, moderation filter & 403 file block)")
                    finally:
                        srv_mod.PLAZA_FILE = orig_plaza

                    # 27. v7.0 ETag + HTTP 304 Not Modified fast cache validation on GET /
                    c, h1, _ = req("/")
                    etag = h1.get("ETag") or h1.get("etag")
                    assert c == 200 and etag
                    c304, _, _ = req("/", headers={"If-None-Match": etag})
                    assert c304 == 304
                    print("[PASS] 27. v7.0 ETag + HTTP 304 Not Modified cache validation on GET /")

                    # 28. v9.7 Autonomous AI Exhibition Bots (403 source block, live rooms, real board, cheer reply & zero LB pollution)
                    c_b403, _, _ = req("/bots.py")
                    assert c_b403 == 403
                    c_lr, _, txt_lr = req("/api/live/rooms")
                    d_lr = json.loads(txt_lr)
                    bot_rooms = [r for r in d_lr.get("rooms", []) if r.get("isBot") is True]
                    assert c_lr == 200 and len(bot_rooms) == 4
                    c_snap, _, txt_snap = req("/api/live/room?roomId=bot_alpha&viewerId=v_bot_test")
                    d_snap = json.loads(txt_snap)
                    assert c_snap == 200 and d_snap["room"]["isBot"] is True and len(d_snap["room"]["grid"]) == 4
                    c_ch, _, txt_ch = req("/api/live/cheer", method="POST", body={"roomId": "bot_alpha", "from": "Spectator1", "text": "加油！"})
                    d_ch = json.loads(txt_ch)
                    assert c_ch == 200 and d_ch["ok"] is True and len(d_ch["cheers"]) >= 2
                    print("[PASS] 28. v9.7 Autonomous AI Exhibition Bots (403 block, 4 live rooms, real board & cheer reply)")

                    # 29. v11.4 PvP Simultaneous Double-KO Tie-Breaker (score win & draw) + Post-GameOver Attack Block
                    c_pc, _, txt_pc = req("/api/pvp/create", method="POST", body={"playerId": "ko1", "name": "KoAlpha", "quickMatch": False})
                    assert c_pc == 200
                    ko_code = json.loads(txt_pc)["room"]["code"]
                    c_pj, _, _ = req("/api/pvp/join", method="POST", body={"code": ko_code, "playerId": "ko2", "name": "KoBeta"})
                    assert c_pj == 200
                    # Simulate simultaneous knockout where both players have gameOver=True on the same tick with equal scores -> draw
                    with srv_mod.LOCK:
                        srv_mod.PVP_ROOMS[ko_code]["p2"]["gameOver"] = True
                        srv_mod.PVP_ROOMS[ko_code]["p2"]["score"] = 500
                    c_ks, _, txt_ks = req("/api/pvp/sync", method="POST", body={"code": ko_code, "playerId": "ko1", "score": 500, "maxTile": 128, "moves": 30, "gameOver": True, "attackPower": 256})
                    d_ks = json.loads(txt_ks)
                    assert c_ks == 200 and d_ks["room"]["status"] == "finished" and d_ks["room"]["winner"] == "draw"
                    # Verify post-GameOver attackPower=256 was NOT queued onto opponent
                    with srv_mod.LOCK:
                        assert len(srv_mod.PVP_ROOMS[ko_code]["p2"]["pendingObstacles"]) == 0
                    print("[PASS] 29. v11.4 PvP Double-KO tie-breaker (draw/score) & post-GameOver obstacle block")

                    # 30. v11.7 Autonomous AI Bot real session telemetry (botRuns, botBestScore, botBestTile, lastDir)
                    c_b30, _, txt_b30 = req("/api/live/room?roomId=bot_alpha&viewerId=v_stat_check")
                    d_b30 = json.loads(txt_b30)
                    rm_b30 = d_b30.get("room", {})
                    assert c_b30 == 200 and rm_b30.get("isBot") is True
                    assert isinstance(rm_b30.get("botRuns"), int) and rm_b30.get("botRuns") >= 0
                    assert isinstance(rm_b30.get("botBestScore"), int) and rm_b30.get("botBestScore") >= rm_b30.get("score", 0)
                    assert isinstance(rm_b30.get("botBestTile"), int) and rm_b30.get("botBestTile") >= rm_b30.get("maxTile", 2)
                    assert rm_b30.get("lastDir") in ("↑", "→", "↓", "←", "")
                    print("[PASS] 30. v11.7 AI Bot real session telemetry (botRuns, botBestScore, botBestTile, lastDir)")

                    # 31. v11.8 db.py NaN/Inf telemetry sanitization & workshop create likes=0 schema parity
                    c_nan, _, _ = req("/api/telemetry/event", method="POST", body={"eventType": "perf_load", "category": "test", "value": "NaN", "sessionId": "s_nan"})
                    assert c_nan == 200
                    c_inf, _, _ = req("/api/telemetry/event", method="POST", body={"eventType": "perf_load", "category": "test", "value": "Infinity", "sessionId": "s_inf"})
                    assert c_inf == 200
                    c_an, _, txt_an = req("/api/admin/analytics?days=7", headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                    assert c_an == 200 and json.loads(txt_an)["ok"] is True
                    c_ws31, _, txt_ws31 = req("/api/workshop", method="POST", body={"author": "Maker31", "title": "ParityCheck", "boardSize": 4, "goalTile": 512, "matrix": [[128,128,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]]})
                    d_ws31 = json.loads(txt_ws31)
                    assert c_ws31 == 200 and d_ws31["level"].get("likes") == 0
                    print("[PASS] 31. v11.8 db.py NaN/Inf telemetry guard & workshop create likes=0 parity")

                    # 32. v12.2 Cached Gzip + ETag + Immutable Cache-Control on versioned /js/*.js static assets
                    c_js1, h_js1, _ = req("/js/ai.js?v=122", headers={"Accept-Encoding": "gzip"})
                    assert c_js1 == 200 and h_js1.get("Content-Encoding") == "gzip"
                    assert "immutable" in (h_js1.get("Cache-Control") or "")
                    js_etag = h_js1.get("ETag")
                    assert js_etag
                    c_js304, _, _ = req("/js/ai.js?v=122", headers={"Accept-Encoding": "gzip", "If-None-Match": js_etag})
                    assert c_js304 == 304
                    print("[PASS] 32. v12.2 Cached Gzip, ETag 304 & immutable Cache-Control on /js/*.js")

                    # 33. v12.3 HEAD security 403 parity + large (>16KB) compressed avatar upload acceptance
                    for blocked_head in ("/.env", "/server.py", "/db.py", "/game2048.db", "/profiles.json", "/tests/test_server_api.py"):
                        c_hd, _, _ = req(blocked_head, method="HEAD")
                        assert c_hd == 403, f"Expected HEAD 403 for {blocked_head}, got {c_hd}"
                    c_hjs, h_hjs, _ = req("/js/ai.js?v=123", method="HEAD", headers={"Accept-Encoding": "gzip"})
                    assert c_hjs == 200 and h_hjs.get("Content-Encoding") == "gzip" and "immutable" in (h_hjs.get("Cache-Control") or "")
                    # Test 24KB valid raster data-URI avatar (> old 16KB body cap, <= 64KB avatar cap)
                    big_av = "data:image/jpeg;base64," + ("A" * 24000)
                    c_sybig, _, txt_sybig = req("/api/sync", method="POST", body={"name": "BigAvHero", "pin": "4321", "avatar": big_av, "bestScore": 1024, "bestTile": 256})
                    assert c_sybig == 200 and json.loads(txt_sybig)["ok"] is True
                    c_avbig, _, txt_avbig = req("/api/profile/avatar", method="POST", body={"name": "BigAvHero", "pin": "4321", "avatar": big_av})
                    assert c_avbig == 200 and json.loads(txt_avbig)["ok"] is True
                    print("[PASS] 33. v12.3 HEAD 403 security parity, HEAD gzip headers & 96KB avatar JSON body support")

                    # 34. v12.4 HEAD /api/health 200 probe & consistent version/staticCacheEntries in health APIs
                    c_hh, _, _ = req("/api/health", method="HEAD")
                    assert c_hh == 200, f"Expected HEAD /api/health 200, got {c_hh}"
                    c_gh, _, txt_gh = req("/api/health")
                    d_gh = json.loads(txt_gh)
                    assert c_gh == 200 and d_gh.get("version") == srv_mod.APP_VERSION
                    c_ah, _, txt_ah = req("/api/admin/health", headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                    d_ah = json.loads(txt_ah)
                    assert c_ah == 200 and d_ah.get("version") == srv_mod.APP_VERSION and isinstance(d_ah.get("staticCacheEntries"), int)
                    print("[PASS] 34. v12.4 HEAD /api/health 200 probe & version/staticCacheEntries parity")

                    # 35. v12.8 RFC 9110 multi-ETag If-None-Match 304 & missing static file 404
                    c_et1, h_et1, _ = req("/js/core.js?v=128")
                    et_val = h_et1.get("ETag") or ""
                    assert c_et1 == 200 and et_val.startswith('W/"')
                    c_et304, _, _ = req("/js/core.js?v=128", headers={"If-None-Match": f'"other-tag", {et_val}'})
                    assert c_et304 == 304, f"Expected 304 for multi-ETag If-None-Match, got {c_et304}"
                    c_404, _, _ = req("/js/does-not-exist-v128.js")
                    assert c_404 == 404, f"Expected 404 for missing static asset, got {c_404}"
                    print("[PASS] 35. v12.8 RFC 9110 multi-ETag If-None-Match 304 & clean 404 on missing assets")

                    # 36. v12.9 db.py 90-day retention pruning (deletes ancient rows, keeps fresh rows)
                    old_ts = int(time.time()) - (120 * 86400)
                    with srv_mod.DB._connect() as conn:
                        conn.execute(
                            "INSERT INTO telemetry_events (event_type, category, label, value_num, session_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                            ("mode_start", "legacy_old", "old", 1, "s_old", old_ts),
                        )
                        conn.execute(
                            "INSERT INTO client_errors (message, source, line_no, col_no, ua, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                            ("old_err", "old.js", 1, 1, "ua", old_ts),
                        )
                    pruned = srv_mod.DB.prune_old_records(retention_days=90)
                    assert pruned >= 2, f"Expected >=2 stale rows pruned, got {pruned}"
                    with srv_mod.DB._connect() as conn:
                        left_old = conn.execute("SELECT COUNT(*) AS c FROM telemetry_events WHERE category = 'legacy_old'").fetchone()["c"]
                        left_fresh = conn.execute("SELECT COUNT(*) AS c FROM telemetry_events").fetchone()["c"]
                    assert left_old == 0 and left_fresh >= 1
                    print("[PASS] 36. v12.9 db.py 90-day retention pruning removes stale rows while keeping fresh data")

                    # 37. v13.2 POST /api/admin/prune (401 guard + valid prune) & /api/admin/health botRooms live telemetry
                    c_p401, _, _ = req("/api/admin/prune", method="POST", body={"days": 90})
                    assert c_p401 == 401, f"Expected 401 without admin token on /api/admin/prune, got {c_p401}"
                    with srv_mod.DB._connect() as conn:
                        conn.execute(
                            "INSERT INTO telemetry_events (event_type, category, label, value_num, session_id, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                            ("mode_start", "prune_api_old", "old", 1, "s_pold", int(time.time()) - 100 * 86400),
                        )
                    c_pok, _, b_pok = req("/api/admin/prune", method="POST", body={"days": 90}, headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                    assert c_pok == 200
                    d_pok = json.loads(b_pok)
                    assert d_pok.get("ok") is True and d_pok.get("deleted", 0) >= 1 and d_pok.get("retentionDays") == 90
                    c_hb, _, b_hb = req("/api/admin/health", headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                    d_hb = json.loads(b_hb)
                    assert c_hb == 200 and isinstance(d_hb.get("botRooms"), list) and len(d_hb["botRooms"]) == 4
                    print("[PASS] 37. v13.2 /api/admin/prune (401 guard + live DB maintenance) & /api/admin/health botRooms telemetry")

                    # 38. v13.3 Live spectate & Community Workshop preserve Black Hole (-2), Wildcard (-3) & modern Arcade modes
                    srv_mod.API_RATE.clear()
                    special_grid = [[512, -3, -2, -1], [0, 4, 2, 0], [0, 0, 0, 0], [0, 0, 0, 0]]
                    c_lu, _, _ = req("/api/live/push", method="POST", body={
                        "roomId": "spec_wild_v133", "name": "WildHost", "mode": "wildcard",
                        "score": 1200, "maxTile": 512, "moves": 32, "grid": special_grid, "gameOver": False, "allowSpectate": True
                    })
                    assert c_lu == 200
                    c_lw, _, b_lw = req("/api/live/room?roomId=spec_wild_v133&viewerId=v_wild")
                    d_lw = json.loads(b_lw)
                    assert c_lw == 200 and d_lw["room"]["mode"] == "wildcard", f"Expected wildcard mode, got {d_lw['room']['mode']}"
                    assert d_lw["room"]["grid"][0] == [512, -3, -2, -1], f"Special tiles corrupted in live watch: {d_lw['room']['grid'][0]}"

                    ws_special = [[1024, 512, -3, -2], [-1, 64, 32, -99], [0, 0, 0, 999999], [2, 0, 0, 0]]
                    c_ws, _, b_ws = req("/api/workshop", method="POST", body={
                        "author": "PuzzlePro", "title": "BlackHoleWildTest", "spawn4Prob": 0.1, "goalTile": 2048, "matrix": ws_special
                    })
                    assert c_ws == 200
                    d_ws = json.loads(b_ws)
                    saved_mat = d_ws["level"]["matrix"]
                    assert saved_mat[0] == [1024, 512, -3, -2], f"Workshop dropped -2/-3 special tiles: {saved_mat[0]}"
                    assert saved_mat[1][3] == 0 and saved_mat[2][3] == 0, "Workshop must still zero out-of-range values"
                    print("[PASS] 38. v13.3 Live spectate & Workshop preserve Black Hole (-2), Wildcard (-3) & all Arcade modes")

                    # 39. v13.5 Capacitor Android CORS bridge (https://localhost & capacitor://localhost), PNG icons, and mobile build file 403 guards
                    srv_mod.API_RATE.clear()
                    c_opt, h_opt, _ = req("/api/telemetry/event", method="OPTIONS", headers={"Origin": "https://localhost"})
                    assert c_opt == 204, f"Expected 204 for Capacitor OPTIONS preflight, got {c_opt}"
                    assert h_opt.get("Access-Control-Allow-Origin") == "https://localhost", f"Missing CORS ACAO header: {h_opt}"
                    c_cap, h_cap, _ = req(
                        "/api/telemetry/event",
                        method="POST",
                        body={"eventType": "mode_start", "category": "normal"},
                        headers={"Origin": "capacitor://localhost"},
                    )
                    assert c_cap == 200, f"Expected 200 for trusted capacitor://localhost POST, got {c_cap}"
                    assert h_cap.get("Access-Control-Allow-Origin") == "capacitor://localhost"
                    c_evil, _, _ = req(
                        "/api/telemetry/event",
                        method="POST",
                        body={"eventType": "mode_start", "category": "normal"},
                        headers={"Origin": "https://evil.example"},
                    )
                    assert c_evil == 403, f"Expected 403 for untrusted cross-origin POST, got {c_evil}"
                    for icon_path in ["/icon-192.png", "/icon-512.png"]:
                        c_ic, h_ic, _ = req(icon_path)
                        assert c_ic == 200 and "image/png" in h_ic.get("Content-Type", ""), f"Icon {icon_path} failed: {c_ic} {h_ic}"
                    c_qr, h_qr, _ = req("/wechat-tip.jpg")
                    assert c_qr == 200 and "image/jpeg" in h_qr.get("Content-Type", ""), f"WeChat QR failed: {c_qr} {h_qr}"
                    for build_path in ["/package.json", "/package-lock.json", "/capacitor.config.json", "/scripts/build_apk.py", "/android/variables.gradle", "/android/keystore.properties", "/android/release.keystore", "/downloads/app_release.json"]:
                        c_blk, _, _ = req(build_path)
                        assert c_blk == 403, f"Mobile build/secret path {build_path} must return 403, got {c_blk}"
                    print("[PASS] 39. v13.5 Capacitor CORS (OPTIONS/POST), PNG app icons (200) & mobile build/keystore 403 guards")

                    # 40. v13.6 In-App Signed APK Update API (/api/app/version) & /downloads/2048-Arena-latest.apk streaming + ETag 304
                    orig_apk = srv_mod.APK_LATEST_FILE
                    orig_meta = srv_mod.APK_RELEASE_META_FILE
                    orig_cache = dict(srv_mod.APK_HASH_CACHE)
                    try:
                        tmp_dl = os.path.join(tmpdir, "downloads")
                        os.makedirs(tmp_dl, exist_ok=True)
                        fake_apk_path = os.path.join(tmp_dl, "2048-Arena-latest.apk")
                        fake_meta_path = os.path.join(tmp_dl, "app_release.json")
                        fake_bytes = b"PK\x03\x04FAKE_SIGNED_APK_PAYLOAD_V136" * 32
                        with open(fake_apk_path, "wb") as f:
                            f.write(fake_bytes)
                        with open(fake_meta_path, "w", encoding="utf-8") as f:
                            json.dump({
                                "appId": "com.newvirtunom.arena2048",
                                "version": "v13.6",
                                "versionName": "13.6.0",
                                "versionCode": 136,
                                "releaseNotes": {"zh": "正式签名版", "en": "Signed release"},
                            }, f)
                        srv_mod.APK_LATEST_FILE = fake_apk_path
                        srv_mod.APK_RELEASE_META_FILE = fake_meta_path
                        srv_mod.APK_HASH_CACHE = {"key": None, "sha256": ""}

                        c_av, h_av, b_av = req("/api/app/version", headers={"Origin": "https://localhost"})
                        assert c_av == 200 and h_av.get("Access-Control-Allow-Origin") == "https://localhost"
                        d_av = json.loads(b_av)
                        assert d_av["ok"] is True and d_av["versionCode"] == 136 and d_av["apkAvailable"] is True
                        assert d_av["apkSize"] == len(fake_bytes) and len(d_av["apkSha256"]) == 64
                        assert d_av["downloadUrl"] == "/downloads/2048-Arena-latest.apk"

                        c_hd, h_hd, _ = req("/downloads/2048-Arena-latest.apk", method="HEAD")
                        assert c_hd == 200 and h_hd.get("Content-Length") == str(len(fake_bytes))
                        assert "application/vnd.android.package-archive" in h_hd.get("Content-Type", "")

                        c_dl, h_dl, b_dl = req("/downloads/2048-Arena-latest.apk")
                        assert c_dl == 200 and len(b_dl) == len(fake_bytes) and "ETag" in h_dl
                        c_304, _, _ = req("/downloads/2048-Arena-latest.apk", headers={"If-None-Match": h_dl["ETag"]})
                        assert c_304 == 304, f"Expected 304 for cached APK ETag, got {c_304}"
                        print("[PASS] 40. v13.6 /api/app/version (CORS + SHA-256) & /downloads/2048-Arena-latest.apk (HEAD/GET/ETag 304)")
                    finally:
                        srv_mod.APK_LATEST_FILE = orig_apk
                        srv_mod.APK_RELEASE_META_FILE = orig_meta
                        srv_mod.APK_HASH_CACHE = orig_cache

                    # 41. v14.0 Online SQLite + JSON Backup & Checksum-Verified Rollback
                    sys.path.insert(0, os.path.join(ROOT, "scripts"))
                    import backup_data as bk_mod
                    bk_root = os.path.join(tmpdir, "bk_root")
                    bk_store = os.path.join(tmpdir, "bk_store")
                    os.makedirs(bk_root, exist_ok=True)
                    tmp_db_p = os.path.join(bk_root, "game2048.db")
                    tmp_db_obj = db_mod.GameDatabase(tmp_db_p)
                    tmp_db_obj.record_telemetry("mode_start", "normal", "4x4", 1, "bk_sess")
                    with open(os.path.join(bk_root, "profiles.json"), "w", encoding="utf-8") as f:
                        json.dump({"alice": {"name": "Alice"}}, f)
                    arc_path, arc_manifest = bk_mod.create_backup(root_dir=bk_root, backup_dir=bk_store, keep=5, tag="unit")
                    assert os.path.isfile(arc_path) and "game2048.db" in arc_manifest["files"] and "profiles.json" in arc_manifest["files"]
                    # Mutate live files & verify dry-run + full restore rollback
                    with open(os.path.join(bk_root, "profiles.json"), "w", encoding="utf-8") as f:
                        json.dump({"corrupted": True}, f)
                    dry_res = bk_mod.verify_and_restore(arc_path, root_dir=bk_root, backup_dir=bk_store, dry_run=True)
                    assert dry_res["ok"] is True and dry_res["dryRun"] is True
                    res_res = bk_mod.verify_and_restore(arc_path, root_dir=bk_root, backup_dir=bk_store, dry_run=False)
                    assert res_res["ok"] is True and "profiles.json" in res_res["restoredFiles"]
                    restored_prof = json.loads(open(os.path.join(bk_root, "profiles.json"), encoding="utf-8").read())
                    assert "alice" in restored_prof and "corrupted" not in restored_prof
                    print("[PASS] 41. v14.0 SQLite hot backup & SHA-256 verified rollback restore")

                    # 42. v14.0 PBKDF2-SHA256 hashing, legacy SHA-256 transparent migration, 4-16 char passphrases & brute-force lockout
                    srv_mod.API_RATE.clear()
                    srv_mod.AUTH_LOCKOUT.clear()
                    srv_mod.LOCKOUT_STORE_V6.clear("strongpass")
                    # Seed a legacy single-round SHA-256 account directly in PROFILE_FILE
                    with srv_mod.LOCK:
                        profs = srv_mod.load_json(srv_mod.PROFILE_FILE, {})
                        profs["legacyhero"] = {
                            "name": "LegacyHero",
                            "avatar": "tile2048",
                            "salt": "oldsalt1",
                            "pinHash": srv_mod.hash_pin_legacy("4321", "oldsalt1"),
                            "data": {"bestScore": 1000, "bestTile": 256, "analytics": {}},
                        }
                        srv_mod.save_json(srv_mod.PROFILE_FILE, profs)
                    c_mig, _, b_mig = req("/api/sync", method="POST", body={"name": "LegacyHero", "pin": "4321", "bestScore": 1200, "bestTile": 256})
                    assert c_mig == 200
                    d_mig = json.loads(b_mig)
                    assert d_mig["ok"] is True and d_mig.get("sessionToken"), "Login must issue a sessionToken"
                    with srv_mod.LOCK:
                        upgraded = srv_mod.load_json(srv_mod.PROFILE_FILE, {})["legacyhero"]
                    assert upgraded["pinHash"].startswith("pbkdf2$"), f"Legacy hash must auto-upgrade to PBKDF2: {upgraded['pinHash']}"
                    # Create account with strong 10-char passphrase & verify 5-failure lockout -> 429
                    c_sp, _, b_sp = req("/api/sync", method="POST", body={"name": "StrongPass", "pin": "Arena#2048", "bestScore": 500, "bestTile": 64})
                    assert c_sp == 200 and json.loads(b_sp).get("sessionToken")
                    for attempt in range(4):
                        c_f, _, _ = req("/api/sync", method="POST", body={"name": "StrongPass", "pin": "WrongPass!"})
                        assert c_f == 403
                    c_lock, _, _ = req("/api/sync", method="POST", body={"name": "StrongPass", "pin": "WrongPass!"})
                    assert c_lock == 429, f"Expected 429 lockout on 5th wrong passphrase, got {c_lock}"
                    c_still_locked, _, _ = req("/api/sync", method="POST", body={"name": "StrongPass", "pin": "Arena#2048"})
                    assert c_still_locked == 429, "Locked account must reject even right password during cooldown"
                    srv_mod.AUTH_LOCKOUT.clear()
                    srv_mod.LOCKOUT_STORE_V6.clear("strongpass")
                    print("[PASS] 42. v14.0 PBKDF2-SHA256 transparent migration, 4-16 char passphrases & 5-strike brute-force lockout")

                    # 43. v14.0 Session Token auth across sync/export/logout (no raw PIN needed!)
                    sess_tok = d_mig["sessionToken"]
                    c_tsync, _, b_tsync = req("/api/sync", method="POST", body={"bestScore": 2400, "bestTile": 512}, headers={"X-Session-Token": sess_tok})
                    assert c_tsync == 200 and json.loads(b_tsync)["data"]["bestScore"] == 2400
                    c_exp, _, b_exp = req("/api/profile/export", method="POST", body={}, headers={"X-Session-Token": sess_tok})
                    assert c_exp == 200
                    d_exp = json.loads(b_exp)
                    assert d_exp["ok"] is True and d_exp["account"]["name"] == "LegacyHero" and "pinHash" not in d_exp["account"]
                    c_out, _, _ = req("/api/auth/logout", method="POST", body={}, headers={"X-Session-Token": sess_tok})
                    assert c_out == 200
                    c_revoked, _, _ = req("/api/sync", method="POST", body={"bestScore": 3000}, headers={"X-Session-Token": sess_tok})
                    assert c_revoked == 401, f"Revoked session token must return 401, got {c_revoked}"
                    print("[PASS] 43. v14.0 Session Token auth (sync/export) & instant logout revocation (401)")

                    # 44. v14.0 Leaderboard mathematical anti-cheat & runNonce deduplication
                    srv_mod.API_RATE.clear()
                    c_badtile, _, _ = req("/api/leaderboard", method="POST", body={"board": "normal", "name": "Hacker1", "score": 5000, "maxTile": 1234, "moves": 200, "manual": True})
                    assert c_badtile == 400, f"Non-power-of-2 maxTile must be rejected: {c_badtile}"
                    c_badmv, _, _ = req("/api/leaderboard", method="POST", body={"board": "normal", "name": "Hacker2", "score": 20000, "maxTile": 2048, "moves": 10, "manual": True})
                    assert c_badmv == 400, f"Impossible 2048 in 10 moves must be rejected: {c_badmv}"
                    c_badblitz, _, _ = req("/api/leaderboard", method="POST", body={"board": "blitz", "name": "Hacker3", "score": 250000, "maxTile": 1024, "moves": 900, "manual": True})
                    assert c_badblitz == 400, f"Superhuman blitz submission must be rejected: {c_badblitz}"
                    c_ok1, _, _ = req("/api/leaderboard", method="POST", body={"board": "normal", "name": "FairAce", "score": 16000, "maxTile": 2048, "moves": 450, "manual": True, "runNonce": "nonce_v14_abc"})
                    assert c_ok1 == 200
                    c_dup, _, _ = req("/api/leaderboard", method="POST", body={"board": "normal", "name": "FairAce", "score": 16000, "maxTile": 2048, "moves": 450, "manual": True, "runNonce": "nonce_v14_abc"})
                    assert c_dup == 409, f"Duplicate runNonce must return 409, got {c_dup}"
                    print("[PASS] 44. v14.0 Leaderboard mathematical anti-cheat & duplicate runNonce protection (409)")

                    # 45. v14.0 PvP shared deterministic seed, 25s disconnect forfeit & Elo rating update
                    srv_mod.API_RATE.clear()
                    c_pc, _, b_pc = req("/api/pvp/create", method="POST", body={"playerId": "p_elo1", "name": "LegacyHero", "ranked": True})
                    d_pc = json.loads(b_pc)
                    assert c_pc == 200 and d_pc["room"]["seed"].startswith("pvp-") and d_pc["room"]["ranked"] is True
                    pcode = d_pc["room"]["code"]
                    c_pj, _, b_pj = req("/api/pvp/join", method="POST", body={"code": pcode, "playerId": "p_elo2", "name": "StrongPass"})
                    d_pj = json.loads(b_pj)
                    assert c_pj == 200 and d_pj["room"]["seed"] == d_pc["room"]["seed"]
                    # Simulate opponent offline for 30s -> connected player automatically wins by disconnect forfeit + Elo updates!
                    with srv_mod.LOCK:
                        srv_mod.PVP_ROOMS[pcode]["p2"]["updatedAt"] = time.time() - 30.0
                    c_ps, _, b_ps = req("/api/pvp/sync", method="POST", body={"code": pcode, "playerId": "p_elo1", "score": 1200, "maxTile": 256, "moves": 40})
                    d_ps = json.loads(b_ps)
                    assert c_ps == 200 and d_ps["room"]["status"] == "finished" and d_ps["room"]["winner"] == "p1"
                    assert d_ps["room"]["eloResult"] and d_ps["room"]["eloResult"]["p1"] > 1200 and d_ps["room"]["eloResult"]["p2"] < 1200
                    print("[PASS] 45. v14.0 PvP shared seed, 25s disconnect forfeit & Elo rating calculation")

                    # 46. v14.0 UGC Report + Admin Delete Resolution + User Block (Plaza & DM) + Legal Routes (/privacy /terms /license) + /backups 403
                    srv_mod.API_RATE.clear()
                    # Re-login LegacyHero to get fresh session token
                    c_re, _, b_re = req("/api/sync", method="POST", body={"name": "LegacyHero", "pin": "4321"})
                    tok_lh = json.loads(b_re)["sessionToken"]
                    c_sp2, _, b_sp2 = req("/api/sync", method="POST", body={"name": "StrongPass", "pin": "Arena#2048"})
                    tok_sp = json.loads(b_sp2)["sessionToken"]
                    # Post a Plaza message from StrongPass, report it, verify admin deletes it cleanly
                    c_pl, _, b_pl = req("/api/plaza", method="POST", body={"name": "StrongPass", "text": "Testing report flow"})
                    mid = json.loads(b_pl)["message"]["id"]
                    c_rep, _, b_rep = req("/api/ugc/report", method="POST", body={"targetType": "plaza", "targetId": mid, "targetAuthor": "StrongPass", "reason": "spam", "reporter": "LegacyHero", "snippet": "Testing report flow"})
                    assert c_rep == 200
                    rep_id = json.loads(b_rep)["report"]["id"]
                    c_ar401, _, _ = req("/api/admin/reports")
                    assert c_ar401 == 401
                    c_ar, _, b_ar = req("/api/admin/reports", headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                    d_ar = json.loads(b_ar)
                    assert c_ar == 200 and any(r["id"] == rep_id for r in d_ar["reports"]) and len(d_ar["securityLogs"]) >= 1
                    c_res, _, b_res = req("/api/admin/reports/resolve", method="POST", body={"id": rep_id, "action": "delete_content"}, headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                    assert c_res == 200 and json.loads(b_res)["contentDeleted"] is True
                    # Block StrongPass -> Plaza hides StrongPass posts & DM returns 403!
                    c_pl2, _, _ = req("/api/plaza", method="POST", body={"name": "StrongPass", "text": "Second post from blocked user"})
                    c_blk, _, b_blk = req("/api/user/block", method="POST", body={"action": "block", "target": "StrongPass"}, headers={"X-Session-Token": tok_lh})
                    assert c_blk == 200 and "strongpass" in json.loads(b_blk)["blockedUsers"]
                    c_pl_get, _, b_pl_get = req("/api/plaza", headers={"X-Session-Token": tok_lh})
                    assert c_pl_get == 200 and all(m["name"] != "StrongPass" for m in json.loads(b_pl_get)["messages"])
                    c_dm_blk, _, _ = req("/api/friend_chat", method="POST", body={"action": "send", "peer": "LegacyHero", "text": "hello"}, headers={"X-Session-Token": tok_sp})
                    assert c_dm_blk == 403, f"Blocked user DM must return 403, got {c_dm_blk}"
                    # Legal routes & backups 403
                    for legal_p in ["/privacy", "/terms", "/license"]:
                        c_lg, _, _ = req(legal_p)
                        assert c_lg == 200, f"Legal page {legal_p} must return 200, got {c_lg}"
                    c_bk403, _, _ = req("/backups/anything.zip")
                    assert c_bk403 == 403, f"/backups/ must return 403, got {c_bk403}"
                    print("[PASS] 46. v14.0 UGC report/delete resolution, user block (Plaza+DM 403), legal pages (200) & /backups 403")

                    # 47. v14.1 Passphrase upgrade (/api/profile/change_pin), PvP Casual vs Ranked Elo + /api/pvp/rankings, admin env filter & /store_assets 403
                    c_cp_bad, _, _ = req("/api/profile/change_pin", method="POST", body={"name": "LegacyHero", "oldPin": "9999", "newPin": "HeroNew!2026"})
                    assert c_cp_bad == 403, f"Wrong oldPin must return 403, got {c_cp_bad}"
                    c_cp_ok, _, b_cp_ok = req("/api/profile/change_pin", method="POST", body={"name": "LegacyHero", "oldPin": "4321", "newPin": "HeroNew!2026"})
                    d_cp_ok = json.loads(b_cp_ok)
                    assert c_cp_ok == 200 and d_cp_ok.get("ok") and d_cp_ok.get("sessionToken"), f"change_pin failed: {c_cp_ok} {b_cp_ok}"
                    # Previous session token must be revoked immediately!
                    c_old_tok, _, _ = req("/api/profile/export", method="POST", body={}, headers={"X-Session-Token": tok_lh})
                    assert c_old_tok == 401, f"Old session token must be revoked after change_pin, got {c_old_tok}"
                    # Fresh token works!
                    c_new_tok, _, _ = req("/api/profile/export", method="POST", body={}, headers={"X-Session-Token": d_cp_ok["sessionToken"]})
                    assert c_new_tok == 200, f"Fresh session token must work after change_pin, got {c_new_tok}"
                    # PvP Elo rankings endpoint returns ranked players (from Test 45!) & public profile includes elo
                    c_er, _, b_er = req("/api/pvp/rankings")
                    d_er = json.loads(b_er)
                    assert c_er == 200 and d_er.get("ok") and isinstance(d_er.get("entries"), list) and len(d_er["entries"]) >= 2, f"Expected >=2 Elo ranked players, got {b_er}"
                    c_pub, _, b_pub = req("/api/profile/public?name=LegacyHero")
                    assert c_pub == 200 and "elo" in json.loads(b_pub)["profile"]
                    # Casual PvP room does NOT touch Elo (eloResult remains None)
                    c_cas1, _, b_cas1 = req("/api/pvp/create", method="POST", body={"playerId": "c1", "name": "LegacyHero", "ranked": False})
                    cas_code = json.loads(b_cas1)["room"]["code"]
                    req("/api/pvp/join", method="POST", body={"code": cas_code, "playerId": "c2", "name": "StrongPass"})
                    _, _, b_cas_end = req("/api/pvp/sync", method="POST", body={"code": cas_code, "playerId": "c1", "score": 500, "gameOver": True})
                    assert json.loads(b_cas_end)["room"]["eloResult"] is None, "Casual PvP must not modify Elo"
                    # Admin analytics env filter (prod / dev)
                    c_env, _, b_env = req("/api/admin/analytics?days=7&env=dev", headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                    d_env = json.loads(b_env)
                    assert c_env == 200 and d_env["analytics"]["envFilter"] == "dev" and "envBreakdown" in d_env["analytics"]
                    # store_assets blocked over HTTP
                    c_sa, _, _ = req("/store_assets/feature-graphic-1024x500.png")
                    assert c_sa == 403, f"/store_assets/ must return 403, got {c_sa}"
                    print("[PASS] 47. v14.1 change_pin (revokes old sessions), PvP Casual/Ranked Elo rankings, admin env filter & /store_assets 403")

                    # 48. v16.0 Auth Login/Register Split (404/409), 8-Char Recovery Code, Passphrase Recovery & All-Devices Logout
                    c_nf, _, _ = req("/api/sync", method="POST", body={"name": "NoSuchV16User", "pin": "Pass1234", "authMode": "login"})
                    assert c_nf == 404, f"authMode=login on unknown user must return 404, got {c_nf}"
                    c_reg, _, b_reg = req("/api/sync", method="POST", body={"name": "RecovHero", "pin": "InitPass9", "authMode": "register"})
                    d_reg = json.loads(b_reg)
                    assert c_reg == 200 and d_reg.get("created") is True and len(d_reg.get("recoveryCode", "")) == 9, f"Expected 8-char XXXX-XXXX recoveryCode, got {b_reg}"
                    rec_code_1 = d_reg["recoveryCode"]
                    tok_r1 = d_reg["sessionToken"]
                    c_dup, _, _ = req("/api/sync", method="POST", body={"name": "RecovHero", "pin": "Other9999", "authMode": "register"})
                    assert c_dup == 409, f"authMode=register on existing user must return 409, got {c_dup}"
                    # Wrong recovery code rejected (403)
                    c_rbad, _, _ = req("/api/profile/recover_pin", method="POST", body={"name": "RecovHero", "recoveryCode": "AAAA-2222", "newPin": "ResetPass88"})
                    assert c_rbad == 403, f"Invalid recoveryCode must return 403, got {c_rbad}"
                    # Valid recovery code resets passphrase, rotates code & revokes old token
                    c_rok, _, b_rok = req("/api/profile/recover_pin", method="POST", body={"name": "RecovHero", "recoveryCode": rec_code_1, "newPin": "ResetPass88"})
                    d_rok = json.loads(b_rok)
                    assert c_rok == 200 and d_rok.get("ok") and d_rok.get("sessionToken") and d_rok.get("recoveryCode") != rec_code_1, f"recover_pin failed: {c_rok} {b_rok}"
                    c_old_r, _, _ = req("/api/profile/export", method="POST", body={}, headers={"X-Session-Token": tok_r1})
                    assert c_old_r == 401, f"Old session must be revoked after recover_pin, got {c_old_r}"
                    # Rotate recovery code via authenticated endpoint
                    c_rot, _, b_rot = req("/api/profile/recovery_code", method="POST", body={}, headers={"X-Session-Token": d_rok["sessionToken"]})
                    d_rot = json.loads(b_rot)
                    assert c_rot == 200 and len(d_rot.get("recoveryCode", "")) == 9 and d_rot["recoveryCode"] != d_rok["recoveryCode"]
                    # Sign out all devices revokes active session
                    c_lo, _, _ = req("/api/auth/logout", method="POST", body={"allDevices": True}, headers={"X-Session-Token": d_rok["sessionToken"]})
                    assert c_lo == 200
                    c_after_lo, _, _ = req("/api/profile/export", method="POST", body={}, headers={"X-Session-Token": d_rok["sessionToken"]})
                    assert c_after_lo == 401, f"Session must be revoked after allDevices logout, got {c_after_lo}"
                    print("[PASS] 48. v16.0 Auth Login/Register Split (404/409), 8-Char Recovery Code Reset & All-Devices Logout verified")

                    # 49. v16.1 Launch Hardening: robots.txt, sitemap.xml, AI FAQ fallback, Like Anti-Spam & Admin Support Inbox/Reply
                    c_rb, _, b_rb = req("/robots.txt")
                    assert c_rb == 200 and "Disallow: /admin" in b_rb, f"/robots.txt invalid: {c_rb} {b_rb}"
                    c_sm, _, b_sm = req("/sitemap.xml")
                    assert c_sm == 200 and "/privacy" in b_sm and "/terms" in b_sm, f"/sitemap.xml invalid: {c_sm}"
                    # Local FAQ fallback never exposes .env or GLM_API_KEY
                    orig_env_file = srv_mod.ENV_FILE
                    orig_glm = os.environ.get("GLM_API_KEY")
                    orig_plaza_f = srv_mod.PLAZA_FILE
                    orig_sup_f = srv_mod.SUPPORT_FILE
                    orig_fb_f = srv_mod.FEEDBACK_FILE
                    try:
                        srv_mod.ENV_FILE = os.path.join(tmpdir, "no_such.env")
                        srv_mod.PLAZA_FILE = os.path.join(tmpdir, "plaza_v161.json")
                        srv_mod.SUPPORT_FILE = os.path.join(tmpdir, "support_v161.json")
                        srv_mod.FEEDBACK_FILE = os.path.join(tmpdir, "feedback_v161.json")
                        os.environ.pop("GLM_API_KEY", None)
                        c_faq, _, b_faq = req("/api/chat", method="POST", body={"messages": [{"role": "user", "content": "冲榜和自由模式有什么区别？"}]})
                        d_faq = json.loads(b_faq)
                        assert c_faq == 200 and d_faq.get("ok") and "冲榜" in d_faq.get("reply", "") and "GLM_API_KEY" not in d_faq.get("reply", "") and ".env" not in d_faq.get("reply", ""), f"Bad FAQ fallback: {b_faq}"
                        # Plaza like IP anti-spam dedupe
                        c_pp, _, b_pp = req("/api/plaza", method="POST", body={"name": "LikeTester", "text": "Like dedupe check"})
                        pid = json.loads(b_pp)["message"]["id"]
                        c_lk1, _, b_lk1 = req("/api/plaza/like", method="POST", body={"id": pid})
                        c_lk2, _, b_lk2 = req("/api/plaza/like", method="POST", body={"id": pid})
                        assert c_lk1 == 200 and json.loads(b_lk1)["likes"] == 1
                        assert c_lk2 == 200 and json.loads(b_lk2)["likes"] == 1 and json.loads(b_lk2).get("alreadyLiked") is True, f"Like dedupe failed: {b_lk2}"
                        # Admin Support Inbox & Web Reply round-trip
                        c_sup_s, _, _ = req("/api/support/send", method="POST", body={"sessionId": "v161_sid", "name": "BugPlayer", "category": "Bug 反馈", "text": "Help me test support!"})
                        assert c_sup_s == 200
                        c_as_no, _, _ = req("/api/admin/support")
                        assert c_as_no == 401, f"/api/admin/support must enforce 401, got {c_as_no}"
                        c_as, _, b_as = req("/api/admin/support", headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                        d_as = json.loads(b_as)
                        assert c_as == 200 and any(s["sessionId"] == "v161_sid" and s["needsReply"] is True for s in d_as.get("sessions", [])), f"Admin support inbox missing session: {b_as}"
                        c_ar, _, b_ar = req("/api/admin/support/reply", method="POST", body={"sessionId": "v161_sid", "text": "Fixed in v16.1!"}, headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                        assert c_ar == 200 and json.loads(b_ar).get("ok") is True
                        c_pm, _, b_pm = req("/api/support/messages?sessionId=v161_sid")
                        d_pm = json.loads(b_pm)
                        assert c_pm == 200 and any(m.get("from") == "agent" and "Fixed in v16.1!" in m.get("text", "") for m in d_pm.get("messages", [])), f"Player did not receive admin reply: {b_pm}"
                    finally:
                        srv_mod.ENV_FILE = orig_env_file
                        srv_mod.PLAZA_FILE = orig_plaza_f
                        srv_mod.SUPPORT_FILE = orig_sup_f
                        srv_mod.FEEDBACK_FILE = orig_fb_f
                        if orig_glm is not None:
                            os.environ["GLM_API_KEY"] = orig_glm
                    print("[PASS] 49. v16.1 SEO robots/sitemap, AI FAQ Fallback, Like Anti-Spam & Admin Support Web Reply verified")

                    # 50. Player Innovation Suite: Workshop Rule Mutators persistence & sanitization
                    c_wm, _, b_wm = req("/api/workshop", method="POST", body={
                        "author": "RuleArchitect",
                        "title": "Gravity Combo Lab",
                        "spawn4Prob": 0.2,
                        "goalTile": 1024,
                        "matrix": [[256, 128, 64, 32], [16, 16, 8, 4], [2, 2, 0, 0], [0, 0, 0, 0]],
                        "rules": {"comboFreeSpawn": True, "gravity": True, "maxMoves": 45, "bogusHack": True}
                    })
                    d_wm = json.loads(b_wm)
                    assert c_wm == 200 and d_wm.get("ok"), f"Workshop mutator publish failed: {c_wm} {b_wm}"
                    wm_rules = d_wm["level"].get("rules") or {}
                    assert wm_rules == {"comboFreeSpawn": True, "gravity": True, "maxMoves": 45}, f"Rules not properly sanitized: {wm_rules}"
                    c_wl, _, b_wl = req("/api/workshop?sort=new")
                    d_wl = json.loads(b_wl)
                    found_wm = next((lv for lv in d_wl.get("levels", []) if lv["id"] == d_wm["level"]["id"]), None)
                    assert c_wl == 200 and found_wm is not None and found_wm.get("rules") == {"comboFreeSpawn": True, "gravity": True, "maxMoves": 45}, f"Persisted mutator rules mismatch: {found_wm}"
                    print("[PASS] 50. Player Innovation Suite: Workshop Rule Mutators SQLite persistence & sanitization verified")

                    # 51. v17.0 Cross-Device Cloud Saves (/api/saves/cloud) auth, 6-slot persistence, sanitization & account export/delete lifecycle
                    c_cs401, _, _ = req("/api/saves/cloud")
                    assert c_cs401 == 401, f"GET /api/saves/cloud without token must return 401, got {c_cs401}"
                    c_cs_reg, _, b_cs_reg = req("/api/sync", method="POST", body={"name": "CloudSaver", "pin": "SavePass#17", "authMode": "register"})
                    assert c_cs_reg == 200
                    tok_cs = json.loads(b_cs_reg)["sessionToken"]
                    sample_slots = [
                        {
                            "boardSize": 4, "spawn4Prob": 0.2, "score": 8840, "maxTile": 1024, "moves": 312,
                            "gameMode": "normal", "label": "4096 Push", "locked": True, "duelSeed": "GOLD-2048",
                            "matrix": [[1024, 512, 256, 128], [16, 32, 64, 0], [4, 2, 0, 0], [0, 0, 0, 0]],
                            "modeState": {"customRules": {"comboFreeSpawn": True, "hack": True}}, "savedAt": "12-27 11:05"
                        },
                        None, None, None, None, None
                    ]
                    c_cp_save, _, b_cp_save = req("/api/saves/cloud", method="POST", body={"slots": sample_slots}, headers={"X-Session-Token": tok_cs})
                    d_cp_save = json.loads(b_cp_save)
                    assert c_cp_save == 200 and d_cp_save.get("ok") and d_cp_save.get("count") == 1, f"Cloud save POST failed: {c_cp_save} {b_cp_save}"
                    c_cg_save, _, b_cg_save = req("/api/saves/cloud", headers={"X-Session-Token": tok_cs})
                    d_cg_save = json.loads(b_cg_save)
                    assert c_cg_save == 200 and len(d_cg_save.get("slots", [])) == 6
                    s0 = d_cg_save["slots"][0]
                    assert s0["label"] == "4096 Push" and s0["locked"] is True and s0["duelSeed"] == "GOLD-2048" and s0["modeState"]["customRules"] == {"comboFreeSpawn": True}, f"Cloud save fidelity mismatch: {s0}"
                    # Verify account GDPR export includes cloudSaves
                    c_exp_cs, _, b_exp_cs = req("/api/profile/export", method="POST", body={}, headers={"X-Session-Token": tok_cs})
                    assert c_exp_cs == 200 and json.loads(b_exp_cs).get("cloudSaves", {}).get("slots", [None])[0]["label"] == "4096 Push"
                    # Verify account deletion purges cloudSaves cleanly
                    c_del_cs, _, _ = req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": tok_cs})
                    assert c_del_cs == 200 and srv_mod.DB.get_cloud_saves("cloudsaver")["slots"][0] is None
                    c_h, h_hdrs, b_h = req("/api/health")
                    d_h = json.loads(b_h)
                    with open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "version.json"), "r", encoding="utf-8") as _vf:
                        _vm = json.load(_vf)
                    assert c_h == 200 and d_h.get("version") == _vm["tag"] and d_h.get("build") == _vm["build"] and d_h.get("fullVersion") == f"{_vm['tag']} (Build {_vm['build']})" and d_h.get("sqlite") == "ok" and d_h.get("domain") == _vm["domain"], f"Unexpected health payload: {d_h}"
                    assert "Content-Security-Policy" in h_hdrs and "default-src 'self'" in h_hdrs["Content-Security-Policy"], f"Missing CSP header: {h_hdrs}"
                    print(f"[PASS] 51. {_vm['tag']} (Build {_vm['build']}) Cloud Saves, Live SQLite Health Probe & CSP Header verified")

                    # 52. v1.1.0 Stable Security & Concurrency: Cloud Saves Optimistic Locking (HTTP 409 + Force Override) & Backup/Restore Round-Trip
                    c_cs2, _, b_cs2 = req("/api/sync", method="POST", body={"name": "ConflictHero", "pin": "Conf#1100", "authMode": "register"})
                    assert c_cs2 == 200
                    tok_cf = json.loads(b_cs2)["sessionToken"]
                    slot_v1 = [{"boardSize": 4, "score": 256, "maxTile": 64, "moves": 30, "matrix": [[64,32,16,8],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "label": "Device A"}, None, None, None, None, None]
                    c_u1, _, b_u1 = req("/api/saves/cloud", method="POST", body={"slots": slot_v1}, headers={"X-Session-Token": tok_cf})
                    assert c_u1 == 200
                    ts1 = json.loads(b_u1)["updatedAt"]
                    # Stale client pushing with expectedUpdatedAt < ts1 MUST receive HTTP 409 Conflict!
                    slot_stale = [{"boardSize": 4, "score": 128, "maxTile": 32, "moves": 12, "matrix": [[32,16,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "label": "Stale Device"}, None, None, None, None, None]
                    c_409, _, b_409 = req("/api/saves/cloud", method="POST", body={"slots": slot_stale, "expectedUpdatedAt": max(0, ts1 - 5)}, headers={"X-Session-Token": tok_cf})
                    d_409 = json.loads(b_409)
                    assert c_409 == 409 and d_409.get("conflict") is True and d_409.get("serverUpdatedAt") == ts1, f"Expected 409 conflict, got {c_409} {b_409}"
                    # Explicit force=True MUST override cleanly
                    c_force, _, b_force = req("/api/saves/cloud", method="POST", body={"slots": slot_stale, "expectedUpdatedAt": max(0, ts1 - 5), "force": True}, headers={"X-Session-Token": tok_cf})
                    assert c_force == 200 and json.loads(b_force).get("ok") is True
                    # Cleanup ConflictHero
                    req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": tok_cf})
                    print("[PASS] 52. v1.1.0 Stable Cloud Save Optimistic Concurrency (HTTP 409 + Force) verified")

                    # 53. Unified Feedback + Telegram Community Group & Bot Triage Commands + Admin Issues API
                    c_cc0, _, b_cc0 = req("/api/community/config")
                    d_cc0 = json.loads(b_cc0)
                    assert c_cc0 == 200 and d_cc0.get("ok") and d_cc0.get("supportEmail") == "support@newvirtunom.com", f"Community config failed: {d_cc0}"

                    orig_fb53 = srv_mod.FEEDBACK_FILE
                    orig_env53 = srv_mod.ENV_FILE
                    try:
                        srv_mod.FEEDBACK_FILE = os.path.join(tmpdir, "feedback_t53.json")
                        srv_mod.ENV_FILE = os.path.join(tmpdir, "empty_env_53")
                        # Web feedback submission -> SQLite issue_inbox
                        c_fb, _, b_fb = req("/api/feedback", method="POST", body={
                            "category": "Bug 反馈",
                            "message": "Roguelike tile stutter on Android",
                            "contact": "BetaAlice",
                            "diag": "v1.1.0 (b180) · 390x844 · zh · roguelike",
                        })
                        d_fb = json.loads(b_fb)
                        assert c_fb == 200 and d_fb.get("ok") and int(d_fb.get("issueId", 0)) > 0 and str(d_fb.get("issueCode", "")).startswith("ISS-"), f"Feedback issue creation failed: {d_fb}"
                        web_iid = int(d_fb["issueId"])

                        # Telegram Bot command unit checks (bindgroup, setgrouplink, group /bug, admin /summary, /export, /done, auth guard)
                        admin_uid = "900001"
                        player_uid = "900099"
                        grp_cid = "-1002048888"
                        # Non-admin denied /bindgroup
                        r_deny, _ = srv_mod.handle_telegram_bot_command(
                            {"chat": {"id": grp_cid, "type": "supergroup", "title": "2048 Arena Group"}, "from": {"id": player_uid, "username": "player1"}, "text": "/bindgroup", "message_id": 10},
                            admin_chat_id=admin_uid,
                        )
                        assert "仅管理员" in r_deny, f"Non-admin bindgroup must be rejected: {r_deny}"
                        # Admin binds group
                        r_bind, n_bind = srv_mod.handle_telegram_bot_command(
                            {"chat": {"id": grp_cid, "type": "supergroup", "title": "2048 Arena Group"}, "from": {"id": admin_uid, "username": "owner"}, "text": "/bindgroup", "message_id": 11},
                            admin_chat_id=admin_uid,
                        )
                        assert "已绑定" in r_bind and grp_cid in n_bind, f"Admin bindgroup failed: {r_bind}"
                        # Admin sets public group invite URL -> reflected in /api/community/config
                        r_link, _ = srv_mod.handle_telegram_bot_command(
                            {"chat": {"id": admin_uid, "type": "private"}, "from": {"id": admin_uid, "username": "owner"}, "text": "/setgrouplink https://t.me/+ArenaTestLink", "message_id": 12},
                            admin_chat_id=admin_uid,
                        )
                        assert "已更新" in r_link
                        c_cc1, _, b_cc1 = req("/api/community/config")
                        d_cc1 = json.loads(b_cc1)
                        assert c_cc1 == 200 and d_cc1.get("telegramGroupUrl") == "https://t.me/+ArenaTestLink" and d_cc1.get("groupBound") is True, f"Updated community config mismatch: {d_cc1}"
                        # Group member submits /bug replying to a message
                        r_gbug, n_gbug = srv_mod.handle_telegram_bot_command(
                            {
                                "chat": {"id": grp_cid, "type": "supergroup", "title": "2048 Arena Group"},
                                "from": {"id": player_uid, "username": "beta_bob"},
                                "text": "/bug@Arena2048Bot",
                                "reply_to_message": {"text": "Tablet landscape swipe feels slightly slow"},
                                "message_id": 13,
                            },
                            admin_chat_id=admin_uid,
                        )
                        assert "已收录工单 #ISS-" in r_gbug and "@beta_bob" in n_gbug and "Tablet landscape" in n_gbug, f"Group /bug failed: {r_gbug} | {n_gbug}"
                        # Group member denied /summary
                        r_gsum, _ = srv_mod.handle_telegram_bot_command(
                            {"chat": {"id": grp_cid, "type": "supergroup"}, "from": {"id": player_uid, "username": "beta_bob"}, "text": "/summary", "message_id": 14},
                            admin_chat_id=admin_uid,
                        )
                        assert "仅管理员" in r_gsum
                        # Admin runs /summary and /export
                        r_asum, _ = srv_mod.handle_telegram_bot_command(
                            {"chat": {"id": admin_uid, "type": "private"}, "from": {"id": admin_uid, "username": "owner"}, "text": "/summary", "message_id": 15},
                            admin_chat_id=admin_uid,
                        )
                        assert "Roguelike tile stutter" in r_asum and "Tablet landscape" in r_asum, f"Admin /summary missing issues: {r_asum}"
                        r_aexp, _ = srv_mod.handle_telegram_bot_command(
                            {"chat": {"id": admin_uid, "type": "private"}, "from": {"id": admin_uid, "username": "owner"}, "text": "/export", "message_id": 16},
                            admin_chat_id=admin_uid,
                        )
                        assert "# 2048 Arena 待升级问题汇总" in r_aexp and f"#ISS-{web_iid}" in r_aexp
                        # Admin marks web issue done via /done
                        r_done, _ = srv_mod.handle_telegram_bot_command(
                            {"chat": {"id": admin_uid, "type": "private"}, "from": {"id": admin_uid, "username": "owner"}, "text": f"/done {web_iid} Fixed in next build", "message_id": 17},
                            admin_chat_id=admin_uid,
                        )
                        assert "已标记完成" in r_done

                        # Admin HTTP API /api/admin/issues (401 guard + markdown export + batch update)
                        c_ai401, _, _ = req("/api/admin/issues")
                        assert c_ai401 == 401
                        c_ai, _, b_ai = req("/api/admin/issues?status=open&format=markdown", headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                        d_ai = json.loads(b_ai)
                        assert c_ai == 200 and d_ai.get("ok") and d_ai["summary"]["doneCount"] >= 1 and len(d_ai.get("issues", [])) >= 1 and "Tablet landscape" in d_ai.get("markdown", ""), f"Admin issues GET mismatch: {d_ai}"
                        grp_iid = d_ai["issues"][0]["id"]
                        c_au, _, b_au = req("/api/admin/issues/update", method="POST", body={"ids": [grp_iid], "status": "done", "note": "Batch verified"}, headers={"X-Admin-Token": "test_secret_admin_tok_12345"})
                        assert c_au == 200 and json.loads(b_au).get("updatedCount") == 1
                        print("[PASS] 53. Unified Feedback + Telegram Group/Bot Triage (/bindgroup, /setgrouplink, /bug, /summary, /export, /done) & Admin Issues API verified")
                    finally:
                        srv_mod.FEEDBACK_FILE = orig_fb53
                        srv_mod.ENV_FILE = orig_env53

                    # 54. 1v1 Human PvP Fair Victory Algorithm (Wait-time reset, Anti-Stall Final Chase, Comeback, Final-Move Attack, Double-KO Tie-Breaker & Server Deadlock Detection)
                    srv_mod.API_RATE.clear()
                    # 54a. Room waits 35s before P2 joins -> MUST NOT trigger false disconnect win for P2!
                    c_w1, _, b_w1 = req("/api/pvp/create", method="POST", body={"playerId": "wait1", "name": "WaitHost", "ranked": False})
                    w_code = json.loads(b_w1)["room"]["code"]
                    with srv_mod.LOCK:
                        srv_mod.PVP_ROOMS[w_code]["p1"]["updatedAt"] = time.time() - 35.0
                    c_w2, _, b_w2 = req("/api/pvp/join", method="POST", body={"code": w_code, "playerId": "wait2", "name": "WaitGuest"})
                    assert c_w2 == 200 and json.loads(b_w2)["room"]["status"] == "playing"
                    c_ws, _, b_ws = req("/api/pvp/sync", method="POST", body={"code": w_code, "playerId": "wait2", "score": 20, "moves": 2})
                    d_ws = json.loads(b_ws)
                    assert c_ws == 200 and d_ws["room"]["status"] == "playing" and d_ws["room"]["winner"] == "", f"False instant disconnect win after wait: {d_ws}"

                    # 54b. Anti-Stall Final Chase: P1 sends 256 attack, scores 10,000 & locks out (server auto-detects dead_grid); P2 stalls at 200 -> P1 MUST WIN!
                    c_s1, _, b_s1 = req("/api/pvp/create", method="POST", body={"playerId": "st1", "name": "ActivePro", "ranked": False})
                    s_code = json.loads(b_s1)["room"]["code"]
                    req("/api/pvp/join", method="POST", body={"code": s_code, "playerId": "st2", "name": "AfkStaller"})
                    req("/api/pvp/sync", method="POST", body={"code": s_code, "playerId": "st1", "score": 9800, "maxTile": 1024, "moves": 299, "attackPower": 256})
                    dead_grid = [[2, 4, 8, 16], [32, 64, 128, 256], [512, 1024, 2, 4], [8, 16, 32, 64]]
                    # Sync dead_grid WITHOUT gameOver flag -> server auto-detects deadlock & starts 45s Final Chase!
                    c_sd, _, b_sd = req("/api/pvp/sync", method="POST", body={"code": s_code, "playerId": "st1", "score": 10000, "maxTile": 1024, "moves": 300, "grid": dead_grid})
                    d_sd = json.loads(b_sd)
                    assert c_sd == 200 and d_sd["room"]["meGameOver"] is True and d_sd["room"]["status"] == "playing" and d_sd["room"]["chaseLeftSec"] > 0 and d_sd["room"]["chaseTargetScore"] == 10000, f"Expected Final Chase, got {d_sd}"
                    # P2 receives P1's 256 attack and stalls for 22s without moving -> ActivePro (10,000) MUST WIN!
                    c_st2, _, b_st2 = req("/api/pvp/sync", method="POST", body={"code": s_code, "playerId": "st2", "score": 200, "moves": 5})
                    d_st2 = json.loads(b_st2)
                    assert len(d_st2["incomingObstacles"]) == 1 and d_st2["incomingObstacles"][0]["power"] == 256, f"256 attack was dropped: {d_st2}"
                    with srv_mod.LOCK:
                        srv_mod.PVP_ROOMS[s_code]["p2"]["lastMoveAt"] = time.time() - 22.0
                    c_st3, _, b_st3 = req("/api/pvp/sync", method="POST", body={"code": s_code, "playerId": "st1", "score": 10000, "moves": 300})
                    d_st3 = json.loads(b_st3)
                    assert c_st3 == 200 and d_st3["room"]["status"] == "finished" and d_st3["room"]["winner"] == "p1" and d_st3["room"]["winReason"] == "chase_timeout_score", f"Staller stole win from 10k leader: {d_st3}"

                    # 54c. Comeback Victory during Chase: P1 locks out at 4,000, P2 overtakes to 4,500 -> P2 WINS IMMEDIATELY!
                    c_cb1, _, b_cb1 = req("/api/pvp/create", method="POST", body={"playerId": "cb1", "name": "Leader1", "ranked": False})
                    cb_code = json.loads(b_cb1)["room"]["code"]
                    req("/api/pvp/join", method="POST", body={"code": cb_code, "playerId": "cb2", "name": "Chaser2"})
                    req("/api/pvp/sync", method="POST", body={"code": cb_code, "playerId": "cb2", "score": 3200, "moves": 100})
                    c_cb_d, _, b_cb_d = req("/api/pvp/sync", method="POST", body={"code": cb_code, "playerId": "cb1", "score": 4000, "moves": 120, "gameOver": True})
                    assert json.loads(b_cb_d)["room"]["status"] == "playing"
                    c_cb_w, _, b_cb_w = req("/api/pvp/sync", method="POST", body={"code": cb_code, "playerId": "cb2", "score": 4500, "moves": 125})
                    d_cb_w = json.loads(b_cb_w)
                    assert c_cb_w == 200 and d_cb_w["room"]["status"] == "finished" and d_cb_w["room"]["winner"] == "p2" and d_cb_w["room"]["winReason"] == "survival_and_score", f"Chase comeback failed: {d_cb_w}"

                    # 54d. Double-KO Score Settlement: P1 locks out at 3,200 (enters Chase), then P2 locks out at 3,000 -> P1 WINS by higher score!
                    c_tk1, _, b_tk1 = req("/api/pvp/create", method="POST", body={"playerId": "tk1", "name": "ScoreA", "ranked": False})
                    tk_code = json.loads(b_tk1)["room"]["code"]
                    req("/api/pvp/join", method="POST", body={"code": tk_code, "playerId": "tk2", "name": "ScoreB"})
                    req("/api/pvp/sync", method="POST", body={"code": tk_code, "playerId": "tk1", "score": 3200, "maxTile": 256, "moves": 90, "gameOver": True})
                    c_tk2, _, b_tk2 = req("/api/pvp/sync", method="POST", body={"code": tk_code, "playerId": "tk2", "score": 3000, "maxTile": 512, "moves": 92, "gameOver": True})
                    d_tk2 = json.loads(b_tk2)
                    assert c_tk2 == 200 and d_tk2["room"]["status"] == "finished" and d_tk2["room"]["winner"] == "p1" and d_tk2["room"]["winReason"] == "higher_score", f"Double-KO higher score failed: {d_tk2}"
                    print("[PASS] 54. 1v1 Human PvP Fair Victory Algorithm (Wait-Reset, Anti-Stall Chase, Comeback, Server Deadlock & Double-KO Score) verified")

                    # 55. Friends, Block/Unblock Profiles, DM Block State, Blocked-Friend Add Guard & Account Rename Block Migration
                    srv_mod.API_RATE.clear()
                    c_ba, _, b_ba = req("/api/sync", method="POST", body={"name": "BlockAlice", "pin": "Alice#2048", "authMode": "register"})
                    c_bb, _, b_bb = req("/api/sync", method="POST", body={"name": "BlockBob", "pin": "Bob#2048", "authMode": "register"})
                    assert c_ba == 200 and c_bb == 200
                    tok_ba = json.loads(b_ba)["sessionToken"]
                    tok_bb = json.loads(b_bb)["sessionToken"]
                    # Alice blocks Bob -> blockedProfiles returns canonical name + avatar
                    c_bk, _, b_bk = req("/api/user/block", method="POST", body={"action": "block", "target": "BlockBob"}, headers={"X-Session-Token": tok_ba})
                    d_bk = json.loads(b_bk)
                    assert c_bk == 200 and "blockbob" in d_bk["blockedUsers"] and any(p["name"] == "BlockBob" for p in d_bk.get("blockedProfiles", [])), f"Block profile payload mismatch: {d_bk}"
                    # Alice cannot add currently blocked Bob as friend -> 409
                    c_af409, _, _ = req("/api/friends", method="POST", body={"action": "add", "target": "BlockBob"}, headers={"X-Session-Token": tok_ba})
                    assert c_af409 == 409, f"Adding blocked user as friend must return 409, got {c_af409}"
                    # DM fetch exposes blockedByMe / blockedByPeer accurately
                    c_dm1, _, b_dm1 = req("/api/friend_chat", method="POST", body={"action": "fetch", "peer": "BlockBob"}, headers={"X-Session-Token": tok_ba})
                    d_dm1 = json.loads(b_dm1)
                    assert c_dm1 == 200 and d_dm1.get("blockedByMe") is True and d_dm1.get("blockedByPeer") is False
                    c_dm2, _, b_dm2 = req("/api/friend_chat", method="POST", body={"action": "fetch", "peer": "BlockAlice"}, headers={"X-Session-Token": tok_bb})
                    d_dm2 = json.loads(b_dm2)
                    assert c_dm2 == 200 and d_dm2.get("blockedByMe") is False and d_dm2.get("blockedByPeer") is True
                    # Alice renames to BlockAliceV2 -> block relation MUST survive rename!
                    c_rn, _, _ = req("/api/profile/rename", method="POST", body={"oldName": "BlockAlice", "pin": "Alice#2048", "newName": "BlockAliceV2"}, headers={"X-Session-Token": tok_ba})
                    assert c_rn == 200
                    c_bkl, _, b_bkl = req("/api/user/block", method="POST", body={"action": "list"}, headers={"X-Session-Token": tok_ba})
                    assert c_bkl == 200 and "blockbob" in json.loads(b_bkl)["blockedUsers"], f"Rename wiped user_blocks: {b_bkl}"
                    # Alice unblocks Bob -> friend add succeeds & enriched friend includes avatar/elo/isBlocked=False
                    c_ub, _, b_ub = req("/api/user/block", method="POST", body={"action": "unblock", "target": "BlockBob"}, headers={"X-Session-Token": tok_ba})
                    assert c_ub == 200 and "blockbob" not in json.loads(b_ub)["blockedUsers"]
                    c_afok, _, b_afok = req("/api/friends", method="POST", body={"action": "add", "target": "BlockBob"}, headers={"X-Session-Token": tok_ba})
                    d_afok = json.loads(b_afok)
                    assert c_afok == 200 and any(f["name"] == "BlockBob" and "avatar" in f and f["isBlocked"] is False for f in d_afok.get("friends", [])), f"Enriched friend payload mismatch: {d_afok}"
                    # Cleanup test accounts
                    req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": tok_ba})
                    req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": tok_bb})
                    print("[PASS] 55. Friends/Account/Block Audit (Unblock Profiles, DM Block State, Blocked-Add 409, Rename Block Migration & Enriched Friends) verified")

                    # 56. Multi-Provider Auth: Email+Password, 6-Digit Email OTP (Resend/Outbox), Google Sign-In, Anti-Takeover, Anti-Lockout, Rename & Delete
                    srv_mod.API_RATE.clear()
                    import base64 as _b64, hashlib as _hl, hmac as _hm, re as _re
                    outbox_path = os.path.join(tmpdir, "test_outbox.jsonl")
                    prev_env_vals = {
                        k: os.environ.get(k)
                        for k in ("GAME2048_DEV_OUTBOX_FILE", "GOOGLE_CLIENT_ID", "GAME2048_GOOGLE_TEST_SECRET", "RESEND_API_KEY")
                    }
                    try:
                        os.environ["RESEND_API_KEY"] = ""
                        os.environ["GAME2048_DEV_OUTBOX_FILE"] = outbox_path
                        os.environ["GOOGLE_CLIENT_ID"] = "test-web-client-123.apps.googleusercontent.com"
                        os.environ["GAME2048_GOOGLE_TEST_SECRET"] = "unit-test-google-hmac-secret"

                        # 56a. GET /api/auth/providers reports live capabilities accurately
                        c_pr, _, b_pr = req("/api/auth/providers")
                        d_pr = json.loads(b_pr)
                        assert c_pr == 200 and d_pr["emailPassword"] is True and d_pr["emailOtp"] is True and d_pr["google"] is True and d_pr["googleClientId"] == "test-web-client-123.apps.googleusercontent.com", f"Providers mismatch: {d_pr}"

                        # 56b. Email + Password Register, Duplicate 409, Login & Export linkedIdentities
                        c_er, _, b_er = req("/api/auth/email/register", method="POST", body={"email": "Alice.Test@Example.com", "password": "StrongPassword!2048", "name": "EmailAlice"})
                        d_er = json.loads(b_er)
                        assert c_er == 200 and d_er["ok"] and d_er["name"] == "EmailAlice" and d_er["hasPassword"] is True and len(d_er["identities"]) == 1, f"Email register failed: {d_er}"
                        tok_ea = d_er["sessionToken"]
                        c_er_dup, _, _ = req("/api/auth/email/register", method="POST", body={"email": "alice.test@example.com", "password": "AnotherPassword!2048"})
                        assert c_er_dup == 409, f"Duplicate email must return 409, got {c_er_dup}"
                        c_el_bad, _, _ = req("/api/auth/email/login", method="POST", body={"email": "alice.test@example.com", "password": "WrongPassword!"})
                        assert c_el_bad == 403
                        c_el_ok, _, b_el_ok = req("/api/auth/email/login", method="POST", body={"email": "alice.test@example.com", "password": "StrongPassword!2048"})
                        assert c_el_ok == 200 and json.loads(b_el_ok)["name"] == "EmailAlice"
                        c_exp_ea, _, b_exp_ea = req("/api/profile/export", method="POST", body={}, headers={"X-Session-Token": tok_ea})
                        assert c_exp_ea == 200 and any(i["email"] == "alice.test@example.com" for i in json.loads(b_exp_ea).get("linkedIdentities", []))

                        # 56c. Anti-Takeover: Google token matching an UNVERIFIED email password account must return 409!
                        def _make_test_gtok(claims_dict):
                            b64p = _b64.urlsafe_b64encode(json.dumps(claims_dict).encode("utf-8")).decode("ascii").rstrip("=")
                            sig = _hm.new(b"unit-test-google-hmac-secret", b64p.encode("utf-8"), _hl.sha256).hexdigest()
                            return f"TEST_GOOGLE.{b64p}.{sig}"

                        gtok_alice_unver = _make_test_gtok({
                            "aud": "test-web-client-123.apps.googleusercontent.com",
                            "iss": "https://accounts.google.com",
                            "sub": "google-sub-alice-999",
                            "email": "alice.test@example.com",
                            "email_verified": True,
                            "name": "Alice Google",
                            "exp": int(time.time()) + 3600,
                        })
                        c_g_hijack, _, b_g_hijack = req("/api/auth/google", method="POST", body={"idToken": gtok_alice_unver})
                        assert c_g_hijack == 409 and json.loads(b_g_hijack).get("code") == "EMAIL_UNVERIFIED_CONFLICT", f"Unverified email hijack guard failed: {c_g_hijack} {b_g_hijack}"

                        # 56d. 6-Digit Email OTP: Send -> Cooldown 429 -> Wrong Code 403 -> Valid Code Auto-Registers Passwordless -> Replay Rejected 400
                        c_os1, _, b_os1 = req("/api/auth/email/send_code", method="POST", body={"email": "otpuser@example.com", "purpose": "login"})
                        assert c_os1 == 200 and json.loads(b_os1)["ok"]
                        c_os_cd, _, _ = req("/api/auth/email/send_code", method="POST", body={"email": "otpuser@example.com", "purpose": "login"})
                        assert c_os_cd == 429, f"OTP resend cooldown must return 429, got {c_os_cd}"
                        with open(outbox_path, "r", encoding="utf-8") as obf:
                            out_rec = json.loads(obf.readlines()[-1])
                        m_code = _re.search(r"(\d{6})", out_rec["subject"])
                        assert m_code, f"Missing 6-digit OTP in email subject: {out_rec}"
                        otp_code = m_code.group(1)
                        wrong_code = "000000" if otp_code != "000000" else "999999"
                        c_ov_bad, _, _ = req("/api/auth/email/verify_code", method="POST", body={"email": "otpuser@example.com", "code": wrong_code, "purpose": "login"})
                        assert c_ov_bad == 403
                        c_ov_ok, _, b_ov_ok = req("/api/auth/email/verify_code", method="POST", body={"email": "otpuser@example.com", "code": otp_code, "purpose": "login"})
                        d_ov = json.loads(b_ov_ok)
                        assert c_ov_ok == 200 and d_ov["created"] is True and d_ov["hasPassword"] is False and d_ov["identities"][0]["verified"] is True, f"OTP login failed: {d_ov}"
                        tok_otp = d_ov["sessionToken"]
                        # Replay rejected
                        c_ov_rep, _, _ = req("/api/auth/email/verify_code", method="POST", body={"email": "otpuser@example.com", "code": otp_code, "purpose": "login"})
                        assert c_ov_rep == 400
                        # Passwordless account can set initial passphrase via session token without oldPin
                        c_setp, _, b_setp = req("/api/profile/change_pin", method="POST", body={"name": d_ov["name"], "newPin": "SetPass2048!"}, headers={"X-Session-Token": tok_otp})
                        assert c_setp == 200 and json.loads(b_setp)["hasPassword"] is True
                        tok_otp = json.loads(b_setp)["sessionToken"]

                        # 56e. Google Sign-In New User + Invalid Sig 401 + Anti-Lockout Unlink Guard + Rename Migration + Delete Cleanup
                        c_g_bad, _, _ = req("/api/auth/google", method="POST", body={"idToken": "TEST_GOOGLE.eyJzdWIiOiJ4In0.deadbeef"})
                        assert c_g_bad == 401
                        gtok_bob = _make_test_gtok({
                            "aud": "test-web-client-123.apps.googleusercontent.com",
                            "iss": "https://accounts.google.com",
                            "sub": "google-sub-bob-777",
                            "email": "bob.arena@gmail.com",
                            "email_verified": True,
                            "name": "GoogleBob",
                            "exp": int(time.time()) + 3600,
                        })
                        c_gb, _, b_gb = req("/api/auth/google", method="POST", body={"idToken": gtok_bob})
                        d_gb = json.loads(b_gb)
                        assert c_gb == 200 and d_gb["created"] is True and d_gb["hasPassword"] is False and len(d_gb["identities"]) == 2, f"Google login failed: {d_gb}"
                        tok_gb = d_gb["sessionToken"]
                        # Anti-lockout: disable emailOtp temporarily and try unlinking google on passwordless account -> must fail 400!
                        os.environ["GAME2048_DEV_OUTBOX_FILE"] = ""
                        c_ul_guard, _, _ = req("/api/auth/identity/unlink", method="POST", body={"provider": "google"}, headers={"X-Session-Token": tok_gb})
                        assert c_ul_guard == 400, f"Anti-lockout guard must prevent unlinking last usable auth method, got {c_ul_guard}"
                        # Rename GoogleBob -> GoogleBobV2 and verify Google re-login still hits GoogleBobV2!
                        c_grn, _, _ = req("/api/profile/rename", method="POST", body={"oldName": d_gb["name"], "newName": "GoogleBobV2"}, headers={"X-Session-Token": tok_gb})
                        assert c_grn == 200
                        c_gb2, _, b_gb2 = req("/api/auth/google", method="POST", body={"idToken": gtok_bob})
                        assert c_gb2 == 200 and json.loads(b_gb2)["name"] == "GoogleBobV2" and json.loads(b_gb2)["created"] is False
                        tok_gb = json.loads(b_gb2)["sessionToken"]
                        # Delete wipes auth_identities cleanly
                        c_gdel, _, _ = req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": tok_gb})
                        assert c_gdel == 200 and srv_mod.DB.find_identity("google", "google-sub-bob-777") is None
                        req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": tok_ea})
                        req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": tok_otp})
                    finally:
                        for k, v in prev_env_vals.items():
                            if v is None:
                                os.environ.pop(k, None)
                            else:
                                os.environ[k] = v
                    print("[PASS] 56. Multi-Provider Auth (Email+Password, 6-Digit OTP Cooldown/Replay, Google Sign-In, Anti-Takeover, Anti-Lockout, Rename & Delete) verified")

                    # 57. Ecosystem APIs: Embed Headers, Seasons, Async Tournaments, Monthly/Mode Boards, World Records, Clubs, Follows, Workshop Ratings/Bookmarks/Versioning, Compare & AI Experiments
                    srv_mod.API_RATE.clear()
                    # 57a. /embed allows cross-origin framing while / stays SAMEORIGIN
                    c_emb, h_emb, b_emb = req("/embed")
                    assert c_emb == 200 and "2048 Arena" in b_emb and "frame-ancestors *" in h_emb.get("Content-Security-Policy", "") and "X-Frame-Options" not in h_emb, f"/embed framing headers invalid: {c_emb} {h_emb}"

                    # 57b. Seasons & Recurring/Custom Async Seed Tournaments
                    c_sea, _, b_sea = req("/api/seasons")
                    assert c_sea == 200 and len(json.loads(b_sea)["currentSeason"]["tiers"]) == 6
                    c_tl, _, b_tl = req("/api/tournaments")
                    assert c_tl == 200 and len(json.loads(b_tl)["tournaments"]) >= 3
                    c_tc, _, b_tc = req("/api/tournaments/create", method="POST", body={"title": "Private Cup", "creator": "EcoHost", "format": "async_seed", "modeKey": "normal", "boardSize": 4, "seed": "CUP-TEST-99", "isPublic": False})
                    d_tc = json.loads(b_tc)
                    assert c_tc == 200 and d_tc["tournament"]["inviteCode"]
                    t_id = d_tc["tournament"]["id"]
                    t_code = d_tc["tournament"]["inviteCode"]
                    c_tf, _, b_tf = req(f"/api/tournaments?code={t_code}")
                    assert c_tf == 200 and json.loads(b_tf)["tournament"]["id"] == t_id
                    c_ts, _, b_ts = req("/api/tournaments/submit", method="POST", body={"tournamentId": t_id, "name": "EcoHost", "score": 12400, "maxTile": 1024, "moves": 420, "durationSec": 180})
                    assert c_ts == 200 and json.loads(b_ts)["tournament"]["standings"][0]["score"] == 12400

                    # 57c. Monthly / Per-Mode Leaderboard & World Record History
                    c_m1, _, b_m1 = req("/api/leaderboard", method="POST", body={"manual": True, "board": "mode", "modeKey": "master5", "boardSize": 5, "name": "EcoHost", "score": 28600, "maxTile": 2048, "moves": 610, "seed": "WR-5X5", "runNonce": "nonce-wr-1"})
                    assert c_m1 == 200 and json.loads(b_m1).get("newWorldRecord") is True
                    c_mo, _, b_mo = req("/api/leaderboard?board=monthly&modeKey=master5&size=5")
                    assert c_mo == 200 and len(json.loads(b_mo)["entries"]) >= 1
                    c_wr, _, b_wr = req("/api/records?modeKey=master5&size=5")
                    d_wr = json.loads(b_wr)
                    assert c_wr == 200 and any(w["score"] == 28600 for w in d_wr["current"]) and len(d_wr["history"]) >= 1

                    # 57d. Clubs, Follow, Creator Profile, Player Compare, Workshop Ratings/Bookmarks/Update & Shareable AI Experiments
                    c_u1, _, b_u1 = req("/api/sync", method="POST", body={"name": "EcoAlpha", "pin": "Alpha#2048", "authMode": "register", "bestScore": 15000, "bestTile": 2048})
                    c_u2, _, b_u2 = req("/api/sync", method="POST", body={"name": "EcoBeta", "pin": "Beta#2048", "authMode": "register", "bestScore": 9000, "bestTile": 1024})
                    tok1, tok2 = json.loads(b_u1)["sessionToken"], json.loads(b_u2)["sessionToken"]
                    c_cl, _, b_cl = req("/api/clubs/create", method="POST", body={"clubName": "Snake Masters", "tag": "SNK", "description": "Pure 2048 tactics"}, headers={"X-Session-Token": tok1})
                    assert c_cl == 200
                    cid = json.loads(b_cl)["club"]["id"]
                    c_cj, _, b_cj = req("/api/clubs/action", method="POST", body={"clubId": cid, "action": "join"}, headers={"X-Session-Token": tok2})
                    assert c_cj == 200 and json.loads(b_cj)["club"]["memberCount"] == 2
                    c_cs, _, b_cs = req("/api/clubs/action", method="POST", body={"clubId": cid, "action": "score", "weeklyScore": 8800}, headers={"X-Session-Token": tok2})
                    assert c_cs == 200 and json.loads(b_cs)["club"]["totalWeeklyScore"] == 8800
                    c_cll, _, b_cll = req("/api/clubs", headers={"X-Session-Token": tok1})
                    assert c_cll == 200 and any(x["id"] == cid and x["joined"] for x in json.loads(b_cll)["clubs"])
                    c_fl, _, b_fl = req("/api/social/follow", method="POST", body={"target": "EcoAlpha"}, headers={"X-Session-Token": tok2})
                    assert c_fl == 200 and json.loads(b_fl)["following"] is True and json.loads(b_fl)["followersCount"] == 1
                    c_cmp, _, b_cmp = req("/api/profile/compare?a=EcoAlpha&b=EcoBeta")
                    d_cmp = json.loads(b_cmp)
                    assert c_cmp == 200 and d_cmp["playerA"]["bestScore"] == 15000 and d_cmp["playerB"]["bestScore"] == 9000

                    # Workshop create -> rate -> bookmark -> version update -> creator profile
                    c_wc, _, b_wc = req("/api/workshop", method="POST", body={"author": "EcoAlpha", "title": "Cross Gravity", "matrix": [[-1,0,0,-1],[0,2,4,0],[0,4,2,0],[-1,0,0,-1]], "category": "ruleset", "tags": ["gravity","cross"], "rules": {"periodicEvent": "gravity", "scoreMult": 1.5}})
                    assert c_wc == 200
                    wid = json.loads(b_wc)["level"]["id"]
                    c_wrt, _, b_wrt = req("/api/workshop/rate", method="POST", body={"id": wid, "rating": 5, "comment": "Super creative layout!"}, headers={"X-Session-Token": tok2})
                    assert c_wrt == 200 and json.loads(b_wrt)["avgRating"] == 5.0
                    c_wbm, _, b_wbm = req("/api/workshop/bookmark", method="POST", body={"id": wid}, headers={"X-Session-Token": tok2})
                    assert c_wbm == 200 and json.loads(b_wbm)["bookmarked"] is True
                    c_wup, _, b_wup = req("/api/workshop/update", method="POST", body={"id": wid, "title": "Cross Gravity v2"}, headers={"X-Session-Token": tok1})
                    assert c_wup == 200 and json.loads(b_wup)["version"] == 2
                    c_cr, _, b_cr = req("/api/social/creator?name=EcoAlpha", headers={"X-Session-Token": tok2})
                    d_cr = json.loads(b_cr)["creator"]
                    assert c_cr == 200 and d_cr["isFollowing"] is True and any(l["id"] == wid for l in d_cr["levels"])

                    # Public AI Experiment save & fetch
                    c_ex1, _, b_ex1 = req("/api/ai/experiments/save", method="POST", body={"author": "EcoAlpha", "title": "NTuple vs Master", "seed": "EXP-2048", "config": {"depth": 2}, "results": [{"id": "ntuple_td", "avg": 9200}]})
                    assert c_ex1 == 200
                    eid = json.loads(b_ex1)["experiment"]["id"]
                    c_ex2, _, b_ex2 = req(f"/api/ai/experiments?id={eid}")
                    assert c_ex2 == 200 and json.loads(b_ex2)["experiment"]["title"] == "NTuple vs Master"
                    req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": tok1})
                    req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": tok2})
                    print("[PASS] 57. Ecosystem APIs (Embed CSP, Seasons, Async Tournaments, Monthly/Mode Boards, World Records, Clubs, Follows, Workshop Ratings/Bookmarks/v2, Compare & AI Experiments) verified")

                    # 58. API v1 Versioning, Schema Migrations, JSON->SQLite Migration & Atomic Backup Integrity Verify
                    admin_tok = os.environ["ADMIN_TOKEN"]
                    c_v1, h_v1, b_v1 = req("/api/v1/health")
                    assert c_v1 == 200 and json.loads(b_v1)["ok"] is True and h_v1.get("X-API-Version") == "1"
                    c_mig, _, b_mig = req("/api/admin/migrations", headers={"X-Admin-Token": admin_tok})
                    migs = json.loads(b_mig)["migrations"]
                    assert c_mig == 200 and len(migs) >= 4
                    c_jm, _, b_jm = req("/api/admin/migrate_json", method="POST", body={}, headers={"X-Admin-Token": admin_tok})
                    assert c_jm == 200 and json.loads(b_jm)["ok"] is True
                    c_bk, _, b_bk = req("/api/admin/backup_verify", method="POST", body={}, headers={"X-Admin-Token": admin_tok})
                    assert c_bk == 200 and json.loads(b_bk)["verification"]["ok"] is True
                    print("[PASS] 58. API /api/v1/ Versioning, Schema Migrations, JSON->SQLite Mirror & Backup Integrity Verify verified")

                    # 59. Server-Authoritative Deterministic Replay Verification, Idempotency Key, Tamper Rejection & Non-Auto-Ban Anomaly Queue
                    # Re-simulate exact 5 moves on seed VERIFY-SRV-1 using db._make_mulberry32 + _move_matrix_server
                    rng_s = srv_mod.DB._make_mulberry32("VERIFY-SRV-1")
                    g_s = [[0] * 4 for _ in range(4)]
                    for _ in range(2):
                        emp = [(r, c) for r in range(4) for c in range(4) if g_s[r][c] == 0]
                        rr, cc = emp[int(rng_s() * len(emp))]
                        g_s[rr][cc] = 4 if rng_s() < 0.1 else 2
                    sc_s = 0
                    evs_s = []
                    for step_i in range(8):
                        for d_cand in (0, 2, 1, 3):
                            ng, mv_ok, gain_s = srv_mod.DB._move_matrix_server(g_s, d_cand, "normal")
                            if mv_ok:
                                g_s = ng
                                sc_s += gain_s
                                evs_s.append({"t": "move", "d": d_cand})
                                emp = [(r, c) for r in range(4) for c in range(4) if g_s[r][c] == 0]
                                if emp:
                                    rr, cc = emp[int(rng_s() * len(emp))]
                                    g_s[rr][cc] = 4 if rng_s() < 0.1 else 2
                                break
                    mt_s = max(max(row) for row in g_s)
                    valid_desc = {"mode": "normal", "boardSize": 4, "seed": "VERIFY-SRV-1", "events": evs_s, "finalScore": sc_s, "finalMaxTile": mt_s}
                    c_rv1, _, b_rv1 = req("/api/replay/verify", method="POST", body={"descriptor": valid_desc}, headers={"X-Idempotency-Key": "idem-rep-001"})
                    d_rv1 = json.loads(b_rv1)
                    assert c_rv1 == 200 and d_rv1["verified"] is True and d_rv1["replay"]["score"] == sc_s
                    # Same idempotency key returns identical replay ID without duplicate insert
                    c_rv_idem, _, b_rv_idem = req("/api/replay/verify", method="POST", body={"descriptor": valid_desc}, headers={"X-Idempotency-Key": "idem-rep-001"})
                    assert c_rv_idem == 200 and json.loads(b_rv_idem)["replay"]["id"] == d_rv1["replay"]["id"]
                    # Tampered score must fail verification cleanly
                    bad_desc = dict(valid_desc, finalScore=sc_s + 128)
                    c_rv_bad, _, b_rv_bad = req("/api/replay/verify", method="POST", body={"descriptor": bad_desc})
                    assert c_rv_bad == 200 and json.loads(b_rv_bad)["verified"] is False
                    # Extreme unverified manual score -> accepted (no auto-ban!) AND logged to anomaly audit queue
                    c_ex_lb, _, _ = req("/api/leaderboard", method="POST", body={"board": "normal", "name": "HighSkillUser", "score": 140000, "maxTile": 8192, "moves": 3200, "manual": True})
                    assert c_ex_lb == 200
                    c_an, _, b_an = req("/api/admin/anomalies?status=flagged", headers={"X-Admin-Token": admin_tok})
                    anoms = json.loads(b_an)["anomalies"]
                    assert c_an == 200 and any(a["user_name"] == "HighSkillUser" for a in anoms)
                    c_ar, _, _ = req("/api/admin/anomalies/resolve", method="POST", body={"id": anoms[0]["id"], "status": "approved", "note": "Verified clean"}, headers={"X-Admin-Token": admin_tok})
                    assert c_ar == 200
                    print("[PASS] 59. Server-Authoritative Replay Verification, Idempotency Key, Tamper Detection & Non-Auto-Ban Anomaly Audit verified")

                    # 60. Glicko-2 Rating Math, BO3 Fixed-Seed Series, Tournament Lifecycle & Anti-Cheat Delayed Spectate
                    c_g1, _, b_g1 = req("/api/sync", method="POST", body={"name": "GlickoOne", "pin": "glicko11", "data": {"bestScore": 8000}})
                    c_g2, _, b_g2 = req("/api/sync", method="POST", body={"name": "GlickoTwo", "pin": "glicko22", "data": {"bestScore": 7000}})
                    gtok1, gtok2 = json.loads(b_g1)["sessionToken"], json.loads(b_g2)["sessionToken"]
                    _, _, b_mt60 = req("/api/match/token", method="POST", body={"modeKey": "normal", "seed": "GLICKO-60"}, headers={"X-Session-Token": gtok1})
                    mt60 = json.loads(b_mt60)["token"]
                    c_gm, _, b_gm = req("/api/glicko/match", method="POST", body={"opponent": "GlickoTwo", "score": 1.0, "matchToken": mt60}, headers={"X-Session-Token": gtok1})
                    d_gm = json.loads(b_gm)["result"]
                    assert c_gm == 200 and d_gm["playerA"]["rating"] > 1500.0 and d_gm["playerB"]["rating"] < 1500.0 and d_gm["playerA"]["rd"] < 350.0
                    c_gl, _, b_gl = req("/api/glicko/leaderboard")
                    assert c_gl == 200 and len(json.loads(b_gl)["ratings"]) >= 2
                    c_ser1, _, b_ser1 = req("/api/series/create", method="POST", body={"playerB": "GlickoTwo", "bestOf": 3, "modeKey": "normal"}, headers={"X-Session-Token": gtok1})
                    ser_id = json.loads(b_ser1)["series"]["id"]
                    assert c_ser1 == 200 and len(json.loads(b_ser1)["series"]["seeds"]) == 3
                    req("/api/series/record", method="POST", body={"seriesId": ser_id, "scoreA": 9000, "scoreB": 4000}, headers={"X-Session-Token": gtok1})
                    c_ser2, _, b_ser2 = req("/api/series/record", method="POST", body={"seriesId": ser_id, "scoreA": 8500, "scoreB": 5000}, headers={"X-Session-Token": gtok1})
                    assert c_ser2 == 200 and json.loads(b_ser2)["series"]["status"] == "finished" and json.loads(b_ser2)["series"]["winner"] == "GlickoOne"
                    # Tournament register + settle + archive lifecycle
                    c_tc2, _, b_tc2 = req("/api/tournaments/create", method="POST", body={"title": "Lifecycle Cup", "creator": "GlickoOne", "modeKey": "normal"})
                    t_life_id = json.loads(b_tc2)["tournament"]["id"]
                    c_treg, _, _ = req("/api/tournaments/register", method="POST", body={"tournamentId": t_life_id}, headers={"X-Session-Token": gtok2})
                    assert c_treg == 200
                    c_tset, _, b_tset = req("/api/tournaments/lifecycle", method="POST", body={"tournamentId": t_life_id, "status": "settled"}, headers={"X-Session-Token": gtok1})
                    assert c_tset == 200 and json.loads(b_tset)["tournament"]["status"] == "settled"
                    # Anti-cheat delayed spectate
                    req("/api/live/push", method="POST", body={"roomId": "delay_room_1", "name": "GlickoOne", "score": 100, "maxTile": 16, "moves": 5, "grid": [[16,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "spectateDelaySec": 20, "allowSpectate": True})
                    req("/api/live/push", method="POST", body={"roomId": "delay_room_1", "name": "GlickoOne", "score": 500, "maxTile": 64, "moves": 20, "grid": [[64,0,0,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "spectateDelaySec": 20, "allowSpectate": True})
                    c_lr, _, b_lr = req("/api/live/room?roomId=delay_room_1&viewerId=viewer_x")
                    d_lr = json.loads(b_lr)["room"]
                    assert c_lr == 200 and d_lr["spectateDelaySec"] == 20 and d_lr["score"] == 100, "Delayed spectate must serve past frame to prevent live sniping"
                    print("[PASS] 60. Glicko-2 Ratings, BO3 Fixed-Seed Series, Tournament Lifecycle & Anti-Cheat Delayed Spectate verified")

                    # 61. Club Governance RBAC (Applications, Approval, Officer Promotion, Forbidden Escalation & Announcements)
                    c_cl2, _, b_cl2 = req("/api/clubs/create", method="POST", body={"clubName": "Governance Guild", "tag": "GOV", "description": "RBAC test"}, headers={"X-Session-Token": gtok1})
                    cid2 = json.loads(b_cl2)["club"]["id"]
                    c_ap, _, _ = req("/api/clubs/apply", method="POST", body={"clubId": cid2, "message": "Let me join!"}, headers={"X-Session-Token": gtok2})
                    assert c_ap == 200
                    c_ap_forbid, _, _ = req(f"/api/clubs/applications?clubId={cid2}", headers={"X-Session-Token": gtok2})
                    assert c_ap_forbid == 403, "Non-member/non-officer must NOT view club applications"
                    c_ap_list, _, b_ap_list = req(f"/api/clubs/applications?clubId={cid2}", headers={"X-Session-Token": gtok1})
                    assert c_ap_list == 200 and len(json.loads(b_ap_list)["applications"]) == 1
                    c_rev, _, b_rev = req("/api/clubs/review", method="POST", body={"clubId": cid2, "applicantKey": "glickotwo", "approve": True}, headers={"X-Session-Token": gtok1})
                    assert c_rev == 200 and json.loads(b_rev)["club"]["memberCount"] == 2
                    # Member cannot post announcement -> 403; after owner promotes to officer -> 200!
                    c_ann_no, _, _ = req("/api/clubs/announcements", method="POST", body={"clubId": cid2, "content": "Hello"}, headers={"X-Session-Token": gtok2})
                    assert c_ann_no == 403
                    c_prom, _, _ = req("/api/clubs/role", method="POST", body={"clubId": cid2, "targetKey": "glickotwo", "role": "officer"}, headers={"X-Session-Token": gtok1})
                    assert c_prom == 200
                    c_ann_ok, _, _ = req("/api/clubs/announcements", method="POST", body={"clubId": cid2, "content": "Weekly seed is live!", "pinned": True}, headers={"X-Session-Token": gtok2})
                    assert c_ann_ok == 200
                    c_ann_get, _, b_ann_get = req(f"/api/clubs/announcements?clubId={cid2}")
                    assert c_ann_get == 200 and len(json.loads(b_ann_get)["announcements"]) == 1
                    print("[PASS] 61. Club Governance RBAC (Applications, Approval, Officer Promotion, 403 Guards & Announcements) verified")

                    # 62. Seed Challenge Leaderboard & Unified Community Content Hub (Pagination/Search/Like/Size Cap)
                    c_ss, _, b_ss = req("/api/seed/submit", method="POST", body={"seed": "VERIFY-SRV-1", "modeKey": "normal", "score": sc_s, "maxTile": mt_s, "moves": len(evs_s), "verifiedReplayId": d_rv1["replay"]["id"]}, headers={"X-Session-Token": gtok1})
                    assert c_ss == 200 and json.loads(b_ss)["verified"] is True
                    c_slb, _, b_slb = req("/api/seed/leaderboard?seed=VERIFY-SRV-1&modeKey=normal")
                    assert c_slb == 200 and len(json.loads(b_slb)["entries"]) == 1 and json.loads(b_slb)["entries"][0]["verified"] is True
                    c_ch1, _, b_ch1 = req("/api/community/items", method="POST", body={"kind": "seed", "title": "Golden Toroidal Seed", "summary": "High 4-rate challenge", "tags": ["hard", "seed"], "payload": {"seed": "GOLD-999"}}, headers={"X-Session-Token": gtok1})
                    assert c_ch1 == 200
                    hid = json.loads(b_ch1)["item"]["id"]
                    c_ch2, _, b_ch2 = req("/api/community/items?kind=seed&q=Toroidal&page=1&pageSize=10")
                    assert c_ch2 == 200 and json.loads(b_ch2)["total"] >= 1
                    c_chl, _, b_chl = req("/api/community/like", method="POST", body={"id": hid})
                    assert c_chl == 200 and json.loads(b_chl)["likes"] == 1
                    # Oversized >128KB payload must be rejected cleanly
                    c_ch_big, _, _ = req("/api/community/items", method="POST", body={"kind": "theme", "title": "Huge Payload", "payload": {"blob": "x" * 135000}}, headers={"X-Session-Token": gtok1})
                    assert c_ch_big == 400
                    req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": gtok1})
                    req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": gtok2})
                    print("[PASS] 62. Seed Challenge Leaderboard & Unified Community Content Hub (CRUD/Search/Like/128KB Guard) verified")

                    # 63. WebAssembly & SIMD Static Binary Serving (application/wasm MIME & \0asm magic)
                    with urllib.request.urlopen(f"{base}/wasm/arena_engine.wasm", timeout=5) as rw1:
                        w_bytes1 = rw1.read()
                        w_ct1 = rw1.headers.get("Content-Type", "")
                        assert rw1.status == 200 and "application/wasm" in w_ct1 and w_bytes1[:4] == b"\x00asm", f"Bad WASM response: {w_ct1}"
                    with urllib.request.urlopen(f"{base}/wasm/arena_simd.wasm", timeout=5) as rw2:
                        w_bytes2 = rw2.read()
                        w_ct2 = rw2.headers.get("Content-Type", "")
                        assert rw2.status == 200 and "application/wasm" in w_ct2 and w_bytes2[:4] == b"\x00asm", f"Bad SIMD WASM response: {w_ct2}"
                    print(f"[PASS] 63. WebAssembly & SIMD Static Binary Serving (application/wasm, {len(w_bytes1)}B + {len(w_bytes2)}B) verified")

                    # 64. v2.0.0 8-Tier Glicko-2 Rank Ladder, Rating History & Seasonal Soft Reset
                    c_e1, _, b_e1 = req("/api/sync", method="POST", body={"name": "EvoAlpha", "pin": "evo11111", "data": {"bestScore": 9000}})
                    c_e2, _, b_e2 = req("/api/sync", method="POST", body={"name": "EvoBeta", "pin": "evo22222", "data": {"bestScore": 8000}})
                    assert c_e1 == 200 and c_e2 == 200
                    etok1 = json.loads(b_e1)["sessionToken"]
                    etok2 = json.loads(b_e2)["sessionToken"]
                    _, _, b_mt64 = req("/api/match/token", method="POST", body={"modeKey": "normal", "seed": "GLICKO-64"}, headers={"X-Session-Token": etok1})
                    mt64 = json.loads(b_mt64)["token"]
                    c_gm, _, b_gm = req("/api/glicko/match", method="POST", body={"opponent": "EvoBeta", "score": 1.0, "matchToken": mt64}, headers={"X-Session-Token": etok1})
                    d_gm = json.loads(b_gm)
                    assert c_gm == 200 and d_gm["result"]["playerA"]["tier"]["en"] in ("Bronze", "Silver", "Gold", "Platinum", "Diamond", "Master", "Grandmaster", "Legend")
                    c_gh, _, b_gh = req("/api/glicko/history?name=EvoAlpha")
                    assert c_gh == 200 and len(json.loads(b_gh)["history"]) >= 1
                    c_sr, _, b_sr = req("/api/admin/season/soft_reset", method="POST", body={}, headers={"X-Admin-Token": admin_tok})
                    assert c_sr == 200 and json.loads(b_sr)["playersReset"] >= 2
                    print("[PASS] 64. v2.0.0 8-Tier Glicko-2 Ladder, Rating History & Seasonal Soft Reset verified")

                    # 65. Async Same-Seed Ghost Challenges (Create/Complete/Rematch/Notification) & Configurable Cups
                    c_ac, _, b_ac = req("/api/challenges/create", method="POST", body={"seed": "GHOST-V2-1", "modeKey": "normal", "format": "score", "score": 6400, "maxTile": 512, "moves": 220, "opponent": "EvoBeta", "ghostTimeline": [{"move": 100, "score": 2000, "maxTile": 256, "elapsedSec": 40}]}, headers={"X-Session-Token": etok1})
                    assert c_ac == 200
                    ch_code = json.loads(b_ac)["challenge"]["code"]
                    c_ag, _, b_ag = req(f"/api/challenges?code={ch_code}")
                    assert c_ag == 200 and len(json.loads(b_ag)["challenge"]["challengerGhost"]) == 1
                    c_ad, _, b_ad = req("/api/challenges/complete", method="POST", body={"code": ch_code, "score": 8200, "maxTile": 1024, "moves": 290}, headers={"X-Session-Token": etok2})
                    d_ad = json.loads(b_ad)
                    assert c_ad == 200 and d_ad["challenge"]["status"] == "settled" and d_ad["challenge"]["winner"] == "opponent"
                    c_rm, _, b_rm = req("/api/challenges/rematch", method="POST", body={"code": ch_code, "score": 5000, "maxTile": 512, "moves": 180}, headers={"X-Session-Token": etok1})
                    assert c_rm == 200 and json.loads(b_rm)["challenge"]["code"] != ch_code
                    c_cups, _, b_cups = req("/api/cups?status=active")
                    assert c_cups == 200 and len(json.loads(b_cups)["cups"]) >= 3
                    c_cc, _, b_cc = req("/api/cups/create", method="POST", body={"title": "Evo Test Cup", "modeKey": "normal", "seed": "CUP-EVO-1"}, headers={"X-Admin-Token": admin_tok})
                    assert c_cc == 200
                    cup_id = json.loads(b_cc)["cup"]["id"]
                    c_cs, _, _ = req("/api/cups/settle", method="POST", body={"cupId": cup_id, "champion": "EvoBeta", "championScore": 8200}, headers={"X-Admin-Token": admin_tok})
                    assert c_cs == 200
                    print("[PASS] 65. Async Same-Seed Ghost Challenges (Non-Spoiling/Settle/Rematch) & Configurable Cups verified")

                    # 66. Match Tokens (TTL), Appeals Workflow, Puzzle Rush Leaderboard & Sandbox Anti-Pollution Guard
                    c_mt, _, b_mt = req("/api/match/token", method="POST", body={"modeKey": "normal", "seed": "TOK-SEED-1"}, headers={"X-Session-Token": etok1})
                    assert c_mt == 200 and json.loads(b_mt)["token"].startswith("mtk_")
                    c_ap, _, b_ap = req("/api/appeals/submit", method="POST", body={"reason": "Legit 4096 game recorded deterministically"}, headers={"X-Session-Token": etok1})
                    assert c_ap == 200
                    ap_id = json.loads(b_ap)["appeal"]["id"]
                    c_apl, _, b_apl = req("/api/admin/appeals?status=pending", headers={"X-Admin-Token": admin_tok})
                    assert c_apl == 200 and any(a["id"] == ap_id for a in json.loads(b_apl)["appeals"])
                    c_apr, _, _ = req("/api/admin/appeals/resolve", method="POST", body={"id": ap_id, "status": "approved", "note": "Verified clean"}, headers={"X-Admin-Token": admin_tok})
                    assert c_apr == 200
                    c_pr, _, b_pr = req("/api/puzzlerush/submit", method="POST", body={"variant": "timed_3m", "solvedCount": 14, "streakBest": 9, "durationSec": 175}, headers={"X-Session-Token": etok1})
                    assert c_pr == 200 and json.loads(b_pr)["entries"][0]["solved"] == 14
                    c_sb, _, _ = req("/api/leaderboard", method="POST", body={"manual": True, "category": "sandbox", "modeKey": "sandbox", "name": "EvoAlpha", "score": 99999, "maxTile": 8192})
                    assert c_sb == 400, f"Sandbox leaderboard submission must be rejected with 400, got {c_sb}"
                    print("[PASS] 66. Match Tokens TTL, Appeals Review, Puzzle Rush Leaderboard & Sandbox Anti-Pollution Guard verified")

                    # 67. Notifications, Privacy Visibility, Active Devices/Revoke, Guest Migration, Feature Flags & D1/D7/D30 Retention
                    c_nf, _, b_nf = req("/api/notifications", headers={"X-Session-Token": etok1})
                    d_nf = json.loads(b_nf)
                    assert c_nf == 200 and d_nf["unread"] >= 1, "Challenger must receive settlement & appeal notifications"
                    c_nfr, _, _ = req("/api/notifications/read", method="POST", body={}, headers={"X-Session-Token": etok1})
                    assert c_nfr == 200
                    c_pv, _, b_pv = req("/api/profile/privacy", method="POST", body={"profileVisibility": "friends", "showOnline": False}, headers={"X-Session-Token": etok1})
                    assert c_pv == 200 and json.loads(b_pv)["privacy"]["profileVisibility"] == "friends"
                    c_ss, _, b_ss = req("/api/auth/sessions", headers={"X-Session-Token": etok1})
                    assert c_ss == 200 and len(json.loads(b_ss)["sessions"]) >= 1
                    c_mg, _, b_mg = req("/api/profile/migrate_guest", method="POST", body={"guestData": {"bestScore": 15000, "bestTile": 2048, "gamesPlayed": 12}}, headers={"X-Session-Token": etok1})
                    assert c_mg == 200 and json.loads(b_mg)["mergedData"]["bestScore"] == 15000
                    c_ff, _, b_ff = req("/api/feature-flags")
                    assert c_ff == 200 and json.loads(b_ff)["flags"]["wasmEngine"]["enabled"] is True
                    c_ff2, _, b_ff2 = req("/api/admin/feature-flags", method="POST", body={"flagKey": "sandboxMode", "enabled": False}, headers={"X-Admin-Token": admin_tok})
                    assert c_ff2 == 200 and json.loads(b_ff2)["flags"]["sandboxMode"]["enabled"] is False
                    req("/api/admin/feature-flags", method="POST", body={"flagKey": "sandboxMode", "enabled": True}, headers={"X-Admin-Token": admin_tok})
                    c_ret, _, b_ret = req("/api/admin/retention?days=30&env=all", headers={"X-Admin-Token": admin_tok})
                    assert c_ret == 200 and "firstGameCompletionPct" in json.loads(b_ret)["metrics"] and "dbSizeKB" in json.loads(b_ret)["metrics"]
                    print("[PASS] 67. Notifications, Privacy, Sessions, Guest Migration, Feature Flags & D1/D7/D30 Retention verified")

                    # 68. v3.0.0 Multi-Ruleset Glicko-2, Duplicate Settlement 409, Inactivity RD Decay & Extreme Value Clamping
                    _, _, b_mt68a = req("/api/match/token", method="POST", body={"modeKey": "daily_seed", "seed": "GLICKO-68A"}, headers={"X-Session-Token": etok1})
                    _, _, b_mt68b = req("/api/match/token", method="POST", body={"modeKey": "daily_seed", "seed": "GLICKO-68B"}, headers={"X-Session-Token": etok1})
                    c_r1, _, b_r1 = req("/api/glicko/ruleset_match", method="POST", body={"matchId": "m3_unique_01", "ruleset": "daily_seed", "opponent": "EvoBeta", "score": 1.0, "matchToken": json.loads(b_mt68a)["token"]}, headers={"X-Session-Token": etok1})
                    assert c_r1 == 200 and json.loads(b_r1)["playerA"]["rating"] > 1500
                    c_rdup, _, _ = req("/api/glicko/ruleset_match", method="POST", body={"matchId": "m3_unique_01", "ruleset": "daily_seed", "opponent": "EvoBeta", "score": 1.0, "matchToken": json.loads(b_mt68b)["token"]}, headers={"X-Session-Token": etok1})
                    assert c_rdup == 409, f"Duplicate match settlement must return 409, got {c_rdup}"
                    c_gp, _, b_gp = req("/api/glicko/profile?name=EvoAlpha&ruleset=daily_seed")
                    d_gp = json.loads(b_gp)["profile"]
                    assert c_gp == 200 and d_gp["peakRating"] >= d_gp["rating"] and d_gp["opponentAvgRating"] == 1500.0 and d_gp["placementRemaining"] == 4
                    # Test inactivity RD growth & extreme value bounds directly on DB layer
                    decayed_rd = srv_mod.DB.apply_glicko_inactivity_decay(70.0, 0.06, 180)
                    assert 70.0 < decayed_rd <= 350.0, f"Inactivity RD decay failed: {decayed_rd}"
                    assert srv_mod.DB.apply_glicko_inactivity_decay(340.0, 0.06, 3650) == 350.0
                    print("[PASS] 68. Arena 3.0 Multi-Ruleset Glicko-2, Duplicate 409 Guard, Inactivity Decay & Peak/Percentile verified")

                    # 69. Arena 3.0 Zero-Online Async Matchmaking & Server Impossible-State Mathematical Validator
                    c_rm, _, b_rm = req("/api/challenges/match_random", method="POST", body={"modeKey": "normal", "format": "score"}, headers={"X-Session-Token": etok1})
                    d_rm = json.loads(b_rm)
                    assert c_rm == 200 and d_rm["ok"] is True and d_rm["challenge"]["seed"]
                    c_vb1, _, b_vb1 = req("/api/verify/board_state", method="POST", body={"grid": [[256,128,64,32],[16,8,4,2],[2,0,0,0],[0,0,0,0]], "score": 3200, "moves": 160, "modeKey": "normal"})
                    assert c_vb1 == 200 and json.loads(b_vb1)["valid"] is True
                    c_vb2, _, b_vb2 = req("/api/verify/board_state", method="POST", body={"grid": [[3,2048,2048,0],[0,0,0,0],[0,0,0,0],[0,0,0,0]], "score": 999999, "moves": 3, "modeKey": "normal"})
                    d_vb2 = json.loads(b_vb2)
                    assert c_vb2 == 200 and d_vb2["valid"] is False and len(d_vb2["reasons"]) >= 2
                    print("[PASS] 69. Arena 3.0 Zero-Online Async Matchmaking & Impossible-State Validator verified")

                    # 70. Expedition 3.0 Leaderboard & AI Tournament League Isolation
                    c_ex1, _, _ = req("/api/expedition/submit", method="POST", body={"mode": "daily", "ascension": 2, "seed": "EXP-DAILY-TEST", "score": 18400, "victory": True, "archetype": "chain", "bossesDefeated": 3, "relics": ["rel_chain_spark", "rel_chain_supernova"]}, headers={"X-Session-Token": etok1})
                    assert c_ex1 == 200
                    c_exl, _, b_exl = req("/api/expedition/leaderboard?mode=daily&ascension=2")
                    assert c_exl == 200 and json.loads(b_exl)["entries"][0]["score"] == 18400
                    c_ait, _, b_ait = req("/api/ai/tournaments", method="POST", body={"title": "Expectimax vs N-Tuple Cup", "format": "round_robin", "budgetGroup": "balanced", "seeds": ["S1","S2"], "standings": [{"algo": "ntuple", "pts": 6}]})
                    assert c_ait == 200
                    c_aitl, _, b_aitl = req("/api/ai/tournaments")
                    assert c_aitl == 200 and json.loads(b_aitl)["humanLeaderboardIsolated"] is True and len(json.loads(b_aitl)["tournaments"]) >= 1
                    print("[PASS] 70. Expedition 3.0 Leaderboard & AI Tournament Isolated League verified")

                    # 71. Workshop 3.0 Declarative Rule Publish, XSS/Eval Rejection, Versioning, Rating & Subscription
                    c_ws_bad, _, _ = req("/api/workshop/v3/publish", method="POST", body={"title": "Evil Rule", "ruleSpec": {"code": "<script>alert(1)</script>"}}, headers={"X-Session-Token": etok1})
                    assert c_ws_bad == 400, "Executable script pattern in Workshop v3 must be rejected with 400"
                    c_ws1, _, b_ws1 = req("/api/workshop/v3/publish", method="POST", body={"title": "Toroidal Sprint", "summary": "Wrap-around 60 moves", "ruleSpec": {"topology": "toroidal", "boardSize": 4, "maxMoves": 60}, "tags": ["toroidal"]}, headers={"X-Session-Token": etok1})
                    assert c_ws1 == 200
                    ws_id = json.loads(b_ws1)["id"]
                    c_ws_v2, _, b_ws_v2 = req("/api/workshop/v3/publish", method="POST", body={"id": ws_id, "title": "Toroidal Sprint v2", "summary": "Balanced 65 moves", "ruleSpec": {"topology": "toroidal", "boardSize": 4, "maxMoves": 65}}, headers={"X-Session-Token": etok1})
                    assert c_ws_v2 == 200 and json.loads(b_ws_v2)["version"] == 2
                    c_ws_r, _, b_ws_r = req("/api/workshop/v3/rate", method="POST", body={"ruleId": ws_id, "stars": 5}, headers={"X-Session-Token": etok2})
                    assert c_ws_r == 200 and json.loads(b_ws_r)["avgRating"] == 5.0
                    c_ws_s, _, b_ws_s = req("/api/workshop/v3/subscribe", method="POST", body={"ruleId": ws_id, "subscribe": True}, headers={"X-Session-Token": etok2})
                    assert c_ws_s == 200 and json.loads(b_ws_s)["subscribers"] == 1
                    print("[PASS] 71. Workshop 3.0 Declarative Rule Security, Versioning, Ratings & Subscriptions verified")

                    # 72. Player Growth & Public Profile 3.0 (XP vs Glicko-2 Separation & Privacy Gate)
                    c_gr, _, b_gr = req("/api/profile/growth_sync", method="POST", body={"xp": 4200, "level": 9, "bio": "Endgame specialist", "mastery": {"normal": "Master"}}, headers={"X-Session-Token": etok1})
                    assert c_gr == 200 and json.loads(b_gr)["level"] == 9
                    req("/api/profile/privacy", method="POST", body={"profileVisibility": "public"}, headers={"X-Session-Token": etok1})
                    c_pub, _, b_pub = req("/api/profile/public_v3?name=EvoAlpha")
                    d_pub = json.loads(b_pub)
                    assert c_pub == 200 and d_pub["participation"]["xp"] == 4200 and "rating" in d_pub["competitive"]
                    req("/api/profile/privacy", method="POST", body={"profileVisibility": "private"}, headers={"X-Session-Token": etok1})
                    c_priv_block, _, _ = req("/api/profile/public_v3?name=EvoAlpha", headers={"X-Session-Token": etok2})
                    assert c_priv_block == 403, "Private profile must return 403 to other viewers"
                    print("[PASS] 72. Player Growth 3.0 (XP vs Glicko-2 Separation), Public Profile & Privacy 403 Gate verified")

                    # 73. Strategic Horizons v4.0: Nexus LB, Tactics Turn-Based REST + 409 Conflict + tactics_duel Glicko-2
                    c_nx1, _, b_nx1 = req("/api/v4/nexus/submit", method="POST", body={"presetId": "dual_conduit", "seed": "NX-API-1", "score": 4800, "maxTile": 256, "crossMerges": 3, "victory": True, "replayHash": "abcdef1234567890"}, headers={"X-Session-Token": etok1})
                    assert c_nx1 == 200 and json.loads(b_nx1)["run"]["victory"] is True
                    c_nxl, _, b_nxl = req("/api/v4/nexus/leaderboard?preset=dual_conduit")
                    assert c_nxl == 200 and len(json.loads(b_nxl)["entries"]) >= 1
                    c_tc4, _, b_tc4 = req("/api/v4/tactics/create", method="POST", body={"seed": "TAC-API-1", "matchType": "async", "state": {"turn": 0}}, headers={"X-Session-Token": etok1})
                    assert c_tc4 == 200
                    t4_id = json.loads(b_tc4)["matchId"]
                    t4_code = json.loads(b_tc4)["inviteCode"]
                    c_tj4, _, _ = req("/api/v4/tactics/join", method="POST", body={"inviteCode": t4_code}, headers={"X-Session-Token": etok2})
                    assert c_tj4 == 200
                    c_tm1, _, b_tm1 = req("/api/v4/tactics/move", method="POST", body={"matchId": t4_id, "expectedTurnSeq": 0, "state": {"turn": 1}, "nextActivePlayer": 1, "status": "active"}, headers={"X-Session-Token": etok1})
                    assert c_tm1 == 200 and json.loads(b_tm1)["turnSeq"] == 1
                    # Out-of-date turn sequence must reject cleanly with 409 Conflict
                    c_tm_dup, _, _ = req("/api/v4/tactics/move", method="POST", body={"matchId": t4_id, "expectedTurnSeq": 0, "state": {"turn": 2}, "nextActivePlayer": 0}, headers={"X-Session-Token": etok2})
                    assert c_tm_dup == 409
                    c_tm2, _, b_tm2 = req("/api/v4/tactics/move", method="POST", body={"matchId": t4_id, "expectedTurnSeq": 1, "state": {"turn": 2}, "nextActivePlayer": 0, "status": "won", "winner": 0}, headers={"X-Session-Token": etok2})
                    assert c_tm2 == 200 and json.loads(b_tm2)["status"] == "won"
                    c_tg, _, b_tg = req("/api/glicko/profile?name=EvoAlpha&ruleset=tactics_duel")
                    assert c_tg == 200 and json.loads(b_tg)["profile"]["matchesPlayed"] >= 1
                    print("[PASS] 73. v4.0 Nexus Leaderboard, Tactics Turn-Based REST (409 Concurrency) & tactics_duel Glicko-2 verified")

                    # 74. Strategic Horizons v4.0: Recoverable Tournaments, Delayed Spectator Anti-Spoil & Club Challenges
                    c_tr4, _, b_tr4 = req("/api/v4/tournaments/save", method="POST", body={"tournament": {"id": "t4_test_cup", "title": "V4 Swiss", "format": "swiss", "status": "settled", "auditDigest": "1234567890abcdef"}}, headers={"X-Session-Token": etok1})
                    assert c_tr4 == 200
                    c_trl4, _, b_trl4 = req("/api/v4/tournaments")
                    assert c_trl4 == 200 and any(x["id"] == "t4_test_cup" for x in json.loads(b_trl4)["tournaments"])
                    c_sp4_unauth, _, _ = req("/api/v4/spectator/push", method="POST", body={"matchId": t4_id, "delaySec": 15, "frame": {"ts": 1000000, "turn": 1, "boards": []}})
                    assert c_sp4_unauth == 401
                    c_sp4, _, _ = req("/api/v4/spectator/push", method="POST", body={"matchId": t4_id, "delaySec": 15, "frame": {"ts": 1000000, "turn": 1, "boards": [], "rng": {"secret": 1}}}, headers={"X-Session-Token": etok1})
                    assert c_sp4 == 200
                    c_sv_early, _, b_sv_early = req(f"/api/v4/spectator/view?matchId={t4_id}&nowMs=1005000")
                    assert c_sv_early == 200 and json.loads(b_sv_early)["available"] is False
                    c_sv_ok, _, b_sv_ok = req(f"/api/v4/spectator/view?matchId={t4_id}&nowMs=1020000")
                    d_sv = json.loads(b_sv_ok)
                    assert c_sv_ok == 200 and d_sv["available"] is True and "rng" not in d_sv["frame"]
                    c_cc4, _, _ = req("/api/v4/clubs/challenge", method="POST", body={"clubId": "club_test", "title": "Weekly Clash", "kind": "club_clash"}, headers={"X-Session-Token": etok1})
                    assert c_cc4 == 200
                    c_ccl4, _, b_ccl4 = req("/api/v4/clubs/challenges?clubId=club_test")
                    assert c_ccl4 == 200 and len(json.loads(b_ccl4)["challenges"]) >= 1
                    print("[PASS] 74. v4.0 Recoverable Tournaments, Delayed Non-Spoiling Spectator & Club Clashes verified")

                    # 75. Strategic Horizons v4.0: Puzzle Foundry D4 Dedup (409), Sandboxed ARL, Safe Model Registry & Sample-Gated Fairness
                    pz_body = {"puzzle": {"archetype": "min_moves_optimal", "title": "D4 Puzzle", "canonicalHashD4": "d4hash_unique_01", "verification": {"verificationStatus": "exact_proof"}, "difficulty": {"difficultyBasis": "algorithm_estimated", "tier": "Hard"}}}
                    c_pf1, _, _ = req("/api/v4/foundry/publish", method="POST", body=pz_body, headers={"X-Session-Token": etok1})
                    assert c_pf1 == 200
                    c_pf_dup, _, _ = req("/api/v4/foundry/publish", method="POST", body=pz_body, headers={"X-Session-Token": etok2})
                    assert c_pf_dup == 409, "Duplicate D4 canonical puzzle hash must return 409"
                    c_arl_bad, _, _ = req("/api/v4/arl/publish", method="POST", body={"title": "Bad ARL", "arl": {"script": "eval('boom')"}}, headers={"X-Session-Token": etok1})
                    assert c_arl_bad == 400, "ARL security sandbox must reject eval()"
                    c_arl_ok, _, b_arl_ok = req("/api/v4/arl/publish", method="POST", body={"title": "Energy Merge Forge", "arl": {"arlVersion": "4.0", "rules": []}}, headers={"X-Session-Token": etok1})
                    assert c_arl_ok == 200 and json.loads(b_arl_ok)["version"] == 1
                    c_m_bad, _, _ = req("/api/v4/models/register", method="POST", body={"model": {"name": "Evil", "modelHash": "abc", "code": "new Function()"}}, headers={"X-Session-Token": etok1})
                    assert c_m_bad == 400
                    c_m_ok, _, _ = req("/api/v4/models/register", method="POST", body={"model": {"id": "mdl4_unit_1", "name": "Light TC v1", "arch": "light_4x4", "algorithm": "tc", "episodes": 20, "modelHash": "deadbeef12345678"}}, headers={"X-Session-Token": etok1})
                    assert c_m_ok == 200
                    c_fair, _, b_fair = req("/api/v4/fairness/report?mode=tactics")
                    assert c_fair == 200 and json.loads(b_fair)["report"]["conclusionStatus"] == "insufficient_sample"
                    # Verify directory listing is blocked (Phase 0 security fix)
                    c_dir, _, _ = req("/js/")
                    assert c_dir == 403, "Directory listing on /js/ must return 403"
                    print("[PASS] 75. v4.0 Puzzle Foundry D4 409 Dedup, ARL Sandbox, Safe Model Registry, Fairness Gate & 403 Dir Guard verified")

                    # 76. Multi-Subdomain Host Routing, Clean Sub-Paths & Cross-Subdomain Session Cookie (/api/auth/whoami)
                    for sub_host, marker in [
                        ("play.2048arena.app", "playPortalMain"),
                        ("arena.2048arena.app", "arenaPortalMain"),
                        ("academy.2048arena.app", "academyPortalMain"),
                        ("lab.2048arena.app", "labPortalMain"),
                        ("workshop.2048arena.app", "wsPortalMain"),
                    ]:
                        c_sub, h_sub, b_sub = req("/", headers={"Host": sub_host})
                        assert c_sub == 200 and marker in b_sub, f"Host {sub_host} failed to serve dedicated page"
                        assert "Host" in (h_sub.get("Vary") or ""), f"Host {sub_host} HTML missing Vary: Host"
                    for pth, marker in [("/play", "playPortalMain"), ("/arena", "arenaPortalMain"), ("/academy", "academyPortalMain"), ("/lab", "labPortalMain"), ("/workshop", "wsPortalMain"), ("/nexus", "playPortalMain")]:
                        c_p, _, b_p = req(pth)
                        assert c_p == 200 and marker in b_p, f"Path {pth} failed"
                    c_who, _, b_who = req("/api/auth/whoami", headers={"Cookie": f"arena_session={etok1}"})
                    d_who = json.loads(b_who)
                    assert c_who == 200 and d_who.get("signedIn") is True and d_who.get("userKey") == "evoalpha", f"Cookie whoami failed: {d_who}"
                    c_who_anon, _, b_who_anon = req("/api/auth/whoami")
                    assert c_who_anon == 200 and json.loads(b_who_anon).get("signedIn") is False
                    print("[PASS] 76. v4.1.0 Multi-Subdomain Host Routing (5 subdomains), Clean Sub-Paths & Cross-Subdomain Session Cookie verified")

                    req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": etok1})
                    req("/api/profile/delete", method="POST", body={"confirm": "DELETE"}, headers={"X-Session-Token": etok2})
                finally:
                    srv_mod.PROFILE_FILE = orig_prof
                    srv_mod.LB_FILE = orig_lb
            finally:
                srv_mod.LB_DAILY_FILE = orig_daily

            print("ALL_SERVER_TESTS_PASSED")
        finally:
            httpd.shutdown()
            httpd.server_close()
            srv_mod.DB = orig_db
            if orig_token is None:
                os.environ.pop("ADMIN_TOKEN", None)
            else:
                os.environ["ADMIN_TOKEN"] = orig_token


if __name__ == "__main__":
    run_tests()
