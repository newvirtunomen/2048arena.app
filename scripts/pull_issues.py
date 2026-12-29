#!/usr/bin/env python3
"""Pull and summarize open issues from 2048 Arena (Web feedback + Telegram Group/Bot + UGC reports).

Usage:
  python scripts/pull_issues.py                             # Reads from local/prod server via .env
  python scripts/pull_issues.py --url https://2048arena.app # Pull from live server
  python scripts/pull_issues.py --mark-done 1,2,3 --note "Fixed in v1.1.1"
  python scripts/pull_issues.py --push-digest               # Trigger Telegram summary digest
"""

import argparse
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENV_PATH = os.path.join(ROOT_DIR, ".env")


def load_env():
    cfg = {}
    if os.path.exists(ENV_PATH):
        with open(ENV_PATH, "r", encoding="utf-8") as f:
            for line in f:
                s = line.strip()
                if not s or s.startswith("#") or "=" not in s:
                    continue
                k, v = s.split("=", 1)
                cfg[k.strip()] = v.strip().strip('"').strip("'")
    return cfg


def api_request(base_url, path, token, method="GET", body=None):
    url = base_url.rstrip("/") + path
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    headers = {
        "Accept": "application/json",
        "User-Agent": "Arena2048-IssueTriageCLI/1.1.0",
        "X-Admin-Token": token,
    }
    if data is not None:
        headers["Content-Type"] = "application/json; charset=utf-8"
        headers["Origin"] = base_url.rstrip("/")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    parser = argparse.ArgumentParser(description="Pull & manage 2048 Arena Telegram/Web issue triage inbox")
    parser.add_argument("--url", default="", help="Server base URL (default: http://127.0.0.1:8248 or https://2048arena.app)")
    parser.add_argument("--token", default="", help="Admin token (defaults to ADMIN_TOKEN in env/.env)")
    parser.add_argument("--status", default="open", choices=("open", "done", "ignored", "all"))
    parser.add_argument("--category", default="all", help="Filter category: all|bug|idea|beta|report|question|other")
    parser.add_argument("--out", default="", help="Optional path to save Markdown summary")
    parser.add_argument("--mark-done", default="", help="Comma-separated issue IDs to mark done (e.g. 1,2,5)")
    parser.add_argument("--mark-ignored", default="", help="Comma-separated issue IDs to mark ignored")
    parser.add_argument("--note", default="", help="Resolution note when marking issues done/ignored")
    parser.add_argument("--push-digest", action="store_true", help="Push immediate summary digest to admin Telegram")
    args = parser.parse_args()

    cfg = load_env()
    token = (args.token or os.environ.get("ADMIN_TOKEN") or cfg.get("ADMIN_TOKEN") or "").strip()
    if not token:
        print("ERROR: Missing ADMIN_TOKEN (pass --token or set ADMIN_TOKEN in .env).", file=sys.stderr)
        return 2

    base_url = (args.url or os.environ.get("ARENA_ADMIN_URL") or "https://2048arena.app").strip()

    try:
        if args.mark_done:
            ids = [x.strip() for x in args.mark_done.split(",") if x.strip()]
            res = api_request(base_url, "/api/admin/issues/update", token, method="POST", body={"ids": ids, "status": "done", "note": args.note})
            print(f"Marked {res.get('updatedCount', 0)} issue(s) as DONE.")
            return 0

        if args.mark_ignored:
            ids = [x.strip() for x in args.mark_ignored.split(",") if x.strip()]
            res = api_request(base_url, "/api/admin/issues/update", token, method="POST", body={"ids": ids, "status": "ignored", "note": args.note})
            print(f"Marked {res.get('updatedCount', 0)} issue(s) as IGNORED.")
            return 0

        if args.push_digest:
            res = api_request(base_url, "/api/admin/issues/digest", token, method="POST", body={})
            print(f"Digest pushed={res.get('sent')}:\n\n{res.get('summaryText', '')}")
            return 0

        qs = urllib.parse.urlencode({"status": args.status, "category": args.category, "format": "markdown"})
        res = api_request(base_url, f"/api/admin/issues?{qs}", token, method="GET")
        md = res.get("markdown", "")
        if args.out:
            with open(args.out, "w", encoding="utf-8") as f:
                f.write(md)
            print(f"Saved issue summary to {args.out} ({len(res.get('issues', []))} items)")
        else:
            print(md)
        return 0
    except urllib.error.HTTPError as exc:
        print(f"HTTP {exc.code}: {exc.read().decode('utf-8', errors='replace')}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
