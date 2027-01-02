#!/usr/bin/env python3
"""Lightweight static + JSON leaderboard & PIN-sync server for 2048 (Python stdlib only)."""

import base64
import datetime
from email.message import EmailMessage
import gzip
import hashlib
import hmac
import json
import os
import posixpath
import re
import secrets
import smtplib
import socket
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlparse

from db import CloudSaveConflictError, GameDatabase
from backend.security import (
    AuthLockoutStore,
    ReplayConsumptionStore,
    evaluate_pbkdf2_upgrade,
)
import moderation
import bots

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB = GameDatabase(os.path.join(BASE_DIR, "game2048.db"))
LOCKOUT_STORE_V6 = AuthLockoutStore(DB.db_path, max_fails=5, lockout_sec=300)
REPLAY_CONSUME_STORE_V6 = ReplayConsumptionStore(DB.db_path)
BOT_ARENA = bots.BotArenaManager()
LB_FILE = os.path.join(BASE_DIR, "leaderboard.json")
LB_SPEEDDEATH_FILE = os.path.join(BASE_DIR, "leaderboard_speeddeath.json")
LB_DAILY_FILE = os.path.join(BASE_DIR, "leaderboard_daily.json")
LB_WEEKLY_FILE = os.path.join(BASE_DIR, "leaderboard_weekly.json")
LB_BLITZ_FILE = os.path.join(BASE_DIR, "leaderboard_blitz.json")
PROFILE_FILE = os.path.join(BASE_DIR, "profiles.json")
FEEDBACK_FILE = os.path.join(BASE_DIR, "feedback.json")
FRIEND_MSG_FILE = os.path.join(BASE_DIR, "friend_messages.json")
PLAZA_FILE = os.path.join(BASE_DIR, "plaza_messages.json")
SUPPORT_FILE = os.path.join(BASE_DIR, "support_sessions.json")
ENV_FILE = os.path.join(BASE_DIR, ".env")
LOG_FILE = os.path.join(BASE_DIR, "server.log")
MAX_LOG_BYTES = 2 * 1024 * 1024
MAX_ENTRIES = 50
MILESTONE_KEYS = ["256", "512", "1024", "2048", "4096", "8192"]
LOCK = threading.Lock()
LOG_LOCK = threading.Lock()
CHAT_RATE = {}
API_RATE = {}
CACHED_TG_CHAT_ID = ""
LIVE_GAMES = {}
LIVE_ROOM_TTL = 40.0
LIVE_VIEWER_TTL = 12.0
MAX_LIVE_ROOMS = 120
PVP_ROOMS = {}
PVP_ROOM_TTL = 120.0
MAX_PVP_ROOMS = 80
def _load_version_manifest():
    try:
        with open(os.path.join(BASE_DIR, "version.json"), "r", encoding="utf-8") as vf:
            d = json.load(vf)
            if isinstance(d, dict) and d.get("version"):
                return d
    except Exception:
        pass
    return {"version": "6.0.0", "tag": "v6.0.0", "codename": "Beyond the Grid", "build": 600, "domain": "2048arena.app"}


_VER = _load_version_manifest()
APP_VERSION = str(_VER.get("tag") or f"v{_VER.get('version', '6.0.0')}")
APP_VERSION_NAME = str(_VER.get("version") or "6.0.0")
APP_VERSION_CODE = int(_VER.get("build") or 600)
APP_CODENAME = str(_VER.get("codename") or "Beyond the Grid")
APP_BUILD_LABEL = f"{APP_VERSION} (Build {APP_VERSION_CODE})"
APP_PRIMARY_ORIGIN = f"https://{_VER.get('domain', '2048arena.app')}"
SUBDOMAIN_PAGE_MAP = {
    "play.2048arena.app": "play.html",
    "expedition.2048arena.app": "expedition.html",
    "puzzles.2048arena.app": "puzzles.html",
    "arena.2048arena.app": "arena.html",
    "academy.2048arena.app": "academy.html",
    "lab.2048arena.app": "lab.html",
    "workshop.2048arena.app": "workshop.html",
    "create.2048arena.app": "workshop.html",
    "profile.2048arena.app": "profile.html",
    "developer.2048arena.app": "developer.html",
}
CLEAN_PATH_PAGE_MAP = {
    "/play": "play.html",
    "/play.html": "play.html",
    "/nexus": "play.html",
    "/tactics": "play.html",
    "/worlds": "play.html",
    "/expedition": "expedition.html",
    "/expedition.html": "expedition.html",
    "/puzzles": "puzzles.html",
    "/puzzles.html": "puzzles.html",
    "/arena": "arena.html",
    "/arena.html": "arena.html",
    "/academy": "academy.html",
    "/academy.html": "academy.html",
    "/lab": "lab.html",
    "/lab.html": "lab.html",
    "/workshop": "workshop.html",
    "/workshop.html": "workshop.html",
    "/create": "workshop.html",
    "/profile": "profile.html",
    "/profile.html": "profile.html",
    "/developer": "developer.html",
    "/developer.html": "developer.html",
    "/explore": "explore.html",
    "/explore.html": "explore.html",
    "/community": "community.html",
    "/community.html": "community.html",
    "/mode": "mode.html",
    "/mode.html": "mode.html",
}
TRUSTED_WEB_HOSTS = {
    "2048arena.app",
    "www.2048arena.app",
    "2048.terrier-adder.ts.net",
    "play.2048arena.app",
    "expedition.2048arena.app",
    "puzzles.2048arena.app",
    "arena.2048arena.app",
    "academy.2048arena.app",
    "lab.2048arena.app",
    "workshop.2048arena.app",
    "create.2048arena.app",
    "profile.2048arena.app",
    "developer.2048arena.app",
}
LIKE_DEDUPE = {}
LIKE_DEDUPE_MAX = 8000
DOWNLOADS_DIR = os.path.join(BASE_DIR, "downloads")
APK_LATEST_FILE = os.path.join(DOWNLOADS_DIR, "2048-Arena-latest.apk")
APK_RELEASE_META_FILE = os.path.join(DOWNLOADS_DIR, "app_release.json")
APK_HASH_CACHE = {"key": None, "sha256": ""}
AUTH_LOCKOUT = {}
AUTH_MAX_FAILS = 5
AUTH_LOCKOUT_SEC = 900
RECENT_LB_NONCES = {}
PVP_DISCONNECT_TIMEOUT = 25.0
PVP_CHASE_DURATION = 45.0
PVP_CHASE_IDLE_TIMEOUT = 20.0
STARTED_AT = time.time()

DEFAULT_APP_RELEASE_NOTES = {
    "zh": "v4.0.0 Strategic Horizons (Build 400)：推出 Engine 4.0 通用策略引擎与增量 Delta Replay v4，新增 Nexus 多棋盘联动（6 类传送门/共享资源）、Dynamic Worlds（10 类地形/7 种变形）、Tactics 24 技能回合博弈（强制预告+反制）、Expedition 4.0 六职业/进化/无尽、6 区域 24 关战役、Puzzle Foundry（D4 去重+精确求解）、ARL 4.0 安全规则沙盒、AI Lab 4.0 训练与进化台、8 赛制赛事引擎、延迟观战及 Analytics 4.0 研究工作台。",
    "zh-TW": "v4.0.0 Strategic Horizons (Build 400)：推出 Engine 4.0 通用策略引擎與增量 Delta Replay v4，新增 Nexus 多棋盤聯動、Dynamic Worlds（10 地形/7 變形）、Tactics 24 技能回合對抗、Expedition 4.0 六職業/進化/無盡、6 區域 24 關戰役、Puzzle Foundry、ARL 4.0 規則沙盒、AI Lab 4.0 訓練與進化台、8 賽制賽事引擎及 Analytics 4.0 研究工作台。",
    "en": "v4.0.0 Strategic Horizons (Build 400): Universal Strategy Engine 4.0 & Delta Replay v4, Nexus multi-board linked strategy (6 portal types, shared energy), Dynamic Worlds (10 terrains, 7 board morphs), Tactics 24-skill turn-based duel (mandatory telegraphs + counters), Expedition 4.0 (6 roles, evolutions, endless), 6-region Campaign, Puzzle Foundry (D4 dedup + exact solvers), sandboxed ARL 4.0, AI Lab 4.0 Training/Registry/Evolution, 8-format Tournament Engine, Delayed Spectator & Analytics 4.0 Workbench.",
    "ja": "v4.0.0 Strategic Horizons (Build 400)：汎用戦略エンジン4.0とDelta Replay v4、ネクサス多盤面連動、ダイナミック世界（10地形/7変形）、タクティクス24スキル対戦、遠征4.0（6職業/進化/無限）、6地域キャンペーン、パズル工房、ARL 4.0安全サンドボックス、AIラボ4.0学習・進化、8形式大会エンジン・遅延観戦・分析4.0を搭載。",
    "ko": "v4.0.0 Strategic Horizons (Build 400): 전략 엔진 4.0 & Delta Replay v4, 넥서스 멀티보드, 다이내믹 월드(10 지형/7 변형), 택틱스 24스킬 턴제 대전, 원정대 4.0(6직업/진화/무한), 6지역 캠페인, 퍼즐 파운드리, ARL 4.0 안전 샌드박스, AI 연구소 4.0 학습/진화, 8형식 토너먼트, 지연 관전 및 분석 4.0 출시.",
    "es": "v4.0.0 Strategic Horizons (Build 400): Motor Estratégico 4.0 y Replay v4, Nexus multi-tablero, Mundos Dinámicos (10 terrenos/7 morfosis), Tácticas (24 habilidades por turnos con avisos y contrajuego), Expedición 4.0 (6 roles/evoluciones/infinito), Campaña de 6 regiones, Forja de Puzzles, ARL 4.0 seguro, AI Lab 4.0, Torneos de 8 formatos y Analítica 4.0.",
}


def get_app_release_info():
    """Return signed Android APK release metadata for in-app automatic update checks."""
    meta = load_json(APK_RELEASE_META_FILE, {})
    if not isinstance(meta, dict):
        meta = {}
    apk_exists = os.path.isfile(APK_LATEST_FILE)
    apk_size = 0
    apk_sha256 = str(meta.get("apkSha256") or "")
    if apk_exists:
        try:
            st = os.stat(APK_LATEST_FILE)
            apk_size = int(st.st_size)
            cache_key = (st.st_mtime_ns, apk_size)
            with LOCK:
                if APK_HASH_CACHE["key"] == cache_key and APK_HASH_CACHE["sha256"]:
                    apk_sha256 = APK_HASH_CACHE["sha256"]
                else:
                    h = hashlib.sha256()
                    with open(APK_LATEST_FILE, "rb") as f:
                        for chunk in iter(lambda: f.read(65536), b""):
                            h.update(chunk)
                    apk_sha256 = h.hexdigest()
                    APK_HASH_CACHE["key"] = cache_key
                    APK_HASH_CACHE["sha256"] = apk_sha256
        except OSError:
            apk_exists = False
            apk_size = 0
            apk_sha256 = ""
    else:
        apk_sha256 = ""

    raw_notes = meta.get("releaseNotes")
    notes = raw_notes if isinstance(raw_notes, dict) and raw_notes else DEFAULT_APP_RELEASE_NOTES
    try:
        ver_code = int(meta.get("versionCode") or APP_VERSION_CODE)
    except (TypeError, ValueError):
        ver_code = APP_VERSION_CODE
    ver_short = str(meta.get("version") or APP_VERSION)
    ver_name = str(meta.get("versionName") or APP_VERSION_NAME)
    return {
        "ok": True,
        "appId": str(meta.get("appId") or "com.newvirtunom.arena2048"),
        "version": ver_short,
        "versionName": ver_name,
        "versionCode": ver_code,
        "build": ver_code,
        "fullVersion": str(meta.get("fullVersion") or f"{ver_short} (Build {ver_code})"),
        "apkAvailable": apk_exists,
        "apkFile": "2048-Arena-latest.apk",
        "downloadUrl": "/downloads/2048-Arena-latest.apk",
        "apkSize": apk_size,
        "apkSha256": apk_sha256,
        "builtAt": str(meta.get("builtAt") or ""),
        "releaseNotes": notes,
    }

BLOCKED_HTTP_FILES = {
    "server.py", "db.py", "moderation.py", "bots.py", "sensitive_words.txt",
    "watchdog.pyw", "watchdog.py", "test_telegram.py",
    "start_server.bat", "stop_server.bat",
    ".env", ".env.example", "profiles.json", "feedback.json",
    "leaderboard.json", "leaderboard_speeddeath.json", "leaderboard_daily.json", "leaderboard_weekly.json", "leaderboard_blitz.json", "friend_messages.json", "plaza_messages.json",
    "support_sessions.json", "game2048.db", "game2048.db-wal", "game2048.db-shm",
    "server.log", "server.log.1", "watchdog.log", "watchdog.lock", "watchdog.stop",
}

GLM_ENDPOINT = "https://open.bigmodel.cn/api/paas/v4/chat/completions"
SUPPORT_SYSTEM_PROMPT = (
    "你是「2048 Arena」游戏平台的官方智能客服，语气友好简洁、回答准确（尽量控制在 150 字以内）。"
    "你熟悉本游戏的全部功能：\n"
    "1. 模式与冲榜中心：设有专属「冲榜中心」（一键直达经典4×4冲榜、每日同种子挑战、60s闪电冲刺、极速死局、1v1真人排位赛）；还包含大师模式（3×3/5×5/6×6）、障碍模式、残局与社区工坊（8大官方关卡+玩家自制）、自定义模式，以及创意工坊 18 大扩展玩法（含已深度平衡的肉鸽24遗物与12大道具模式）。\n"
    "2. 账号与安全：支持游客免登录畅玩，或注册/登录「昵称 + 4~16 位口令」（PBKDF2-SHA256 哈希 + 会话令牌 + 8位一次性恢复码找回 + 一键退出全部设备），支持数据导出与永久注销；支持 6 国语言切换。\n"
    "3. 排行榜与 AI：五大榜单仅纯手打对局可提交，经服务端反作弊校验；允许辅助模式时可点工具栏「AI 助手」或点「2048」标题呼出置换表 Expectimax 大师 AI（带四方向评分条与目标自动暂停）；AI 实验室在独立 Web Worker 运行。\n"
    "4. 社区与无障碍：支持 15 套皮肤、色觉辅助、高对比度、无动画与 5 套音效包；广场、工坊、私聊与名片均内置「举报」与「拉黑」，且可在「账号管理 → 屏蔽名单」随时解除屏蔽。\n"
    "5. 隐私与联系：隐私政策见 /privacy，服务条款见 /terms，开源许可见 /license；如需提交 Bug 反馈、功能建议或加入玩家讨论，请直接使用本窗口下方的「提交反馈 / 建议（Bot 自动汇总）」表单、加入官方 Telegram 交流群，或发邮件至 support@newvirtunom.com。\n"
)


def build_local_faq_reply(user_text):
    """Resilient built-in bilingual FAQ fallback when external LLM is unconfigured or unavailable."""
    raw = str(user_text or "").strip()
    low = raw.lower()
    is_en = bool(raw) and not re.search(r"[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]", raw)

    if any(k in low for k in ("冲榜", "自由", "纯手打", "排行", "leaderboard", "ranked", "assist", "manual", "cheat")):
        return (
            "Ranked Arena modes (Classic Ranked, Daily Seed, 60s Blitz, Speed-Death & 1v1 Ranked) disable Undo, Hints & AI so every score is pure-manual and verified server-side. Free/Assist modes unlock Undo, AI Assist (click the 'AI Assist' button or the '2048' heading), and all 18 Arcade modes."
            if is_en else
            "「冲榜中心」下的纯手打模式（经典冲榜、每日挑战、60s闪电、极速死局、1v1排位）会禁用撤销、提示与 AI 辅助，成绩经服务端反作弊校验实时上榜；自由/辅助模式可使用撤销、道具、AI 助手（点「AI 助手」按钮或点「2048」标题开关）与 18 大创意玩法，但不计入官方冲榜。"
        )
    if any(k in low for k in ("同步", "账号", "登录", "注册", "密码", "口令", "恢复码", "注销", "sync", "account", "login", "register", "passphrase", "pin", "recovery", "delete")):
        return (
            "Tap Account / Sign In to register with a Nickname + 4–16 char Passphrase (no email required) — your best scores, stats, avatars, and friends sync across devices. Save your 8-char recovery code to reset a forgotten passphrase anytime, or manage export, all-device sign-out, and permanent deletion under Account → Manage."
            if is_en else
            "点击顶部「登录 / 切换」→「注册新账号」，设置「昵称 + 4~16 位口令」即可免邮箱跨设备云同步战绩、头像与好友；注册后会发放 8 位一次性恢复码用于忘记口令时自助找回。在「头像与管理」内也可导出数据、退出全部设备或永久注销账号。"
        )
    if any(k in low for k in ("肉鸽", "遗物", "道具", "凤凰", "roguelike", "relic", "item", "phoenix")):
        return (
            "In Roguelike mode (24 relics), relic drafts trigger from raw unmultiplied merge points with a 15-move cooldown so pacing stays balanced (mult cap ×2.50, min spawn cap 16). Click your Phoenix Shield in the HUD or press X anytime to clear 4 small tiles & sort, or keep it for auto-revive!"
            if is_en else
            "肉鸽模式（24 遗物）按纯净合并净分触发三选一，并有 15 步选卡冷却（倍率上限 ×2.50，最低出块上限 16）；凤凰盾可随时在 HUD 点击或按 X 主动清 4 小块+蛇形重排，也可留着死局自动保命。道具模式按快捷键 1–9 / 0 / - / = 可快速释放全部 12 枚战术道具。"
        )
    if any(k in low for k in ("ai", "算法", "自动", "大师", "彩蛋", "expectimax", "mcts", "lab", "worker")):
        return (
            "In any Assist-enabled mode, click the 'AI Assist' button on the toolbar (or click the '2048' title) to open the AI panel featuring Transposition-Table Expectimax Master (Depth 3–5), 4-direction live ratings, and auto-stop targets. Open the AI Lab tab for reproducible Web Worker benchmarks and endgame probability solving."
            if is_en else
            "在允许辅助的模式中，点击工具栏「AI 助手」按钮或点击棋盘上方的「2048」标题即可开关 AI 面板，内置带置换表的 Expectimax 大师（Depth 3-5）、四方向实时评分条与目标方块自动暂停；大厅「AI 实验室」支持 Web Worker 固定种子算法评测与残局概率求解。"
        )
    if any(k in low for k in ("举报", "拉黑", "屏蔽", "广场", "私聊", "好友", "report", "block", "unblock", "plaza", "friend", "dm")):
        return (
            "You can report inappropriate content or block users directly in Community Plaza, Workshop levels, Friend DMs, and Player Profile Cards. Signed-in users can view or unblock anyone anytime under Account → Manage → Blocked Users."
            if is_en else
            "社区广场、残局工坊、好友私聊与玩家名片均提供一键「举报」与「拉黑」按钮；登录账号后，可随时前往「头像与管理 → 屏蔽名单」查看或解除屏蔽。"
        )
    if any(k in low for k in ("安卓", "apk", "app", "下载", "更新", "android", "download", "update")):
        return (
            "2048 Arena is completely free and ad-free on Web/PWA and Android! Open the 'Me' tab → 'Android App / Update' to check the latest signed APK release or install directly as a PWA to your home screen."
            if is_en else
            "2048 Arena 免费无广告，支持网页 PWA 离线安装与官方安卓正式版 APK！在首页「个人中心 → 安卓 App / 更新」即可一键检查并下载最新签名 APK。"
        )
    if any(k in low for k in ("bug", "报错", "反馈", "作者", "联系", "建议", "群", "telegram", "feedback", "contact", "author", "help", "group", "community")):
        return (
            "You can submit a bug report or feature idea directly in the Feedback box below (tick the diagnostic checkbox for bugs — our Telegram Bot automatically logs and summarizes it for upcoming updates), join our Telegram Community Group, or email support@newvirtunom.com."
            if is_en else
            "你可以在本窗口下方直接提交 Bug 反馈或功能建议（反馈 Bug 建议勾选附带诊断信息，Telegram Bot 会自动归档汇总用于后续版本升级），也可以加入官方 Telegram 交流群一起讨论，或发邮件至 support@newvirtunom.com。"
        )
    return (
        "Thanks for asking! You can ask me about Ranked Arena vs Free modes, Cloud Sync & Recovery Codes, Roguelike/Items, AI Assistant, Community safety (Report/Block), or Android App — or submit feedback via the Bot form below / join our Telegram Community Group."
        if is_en else
        "收到你的提问！你可以问我关于「冲榜与自由模式区别」「跨设备同步与恢复码」「肉鸽/道具玩法」「AI 助手与实验室」「举报/屏蔽管理」或「安卓 App 下载」的问题；如需提交 Bug 或建议，直接填下方反馈表（Bot 自动汇总）或加入官方 Telegram 交流群~"
    )


def is_public_plaza_enabled():
    file_cfg = load_env_config()
    raw = os.environ.get("ENABLE_PUBLIC_PLAZA")
    if raw is None:
        raw = file_cfg.get("ENABLE_PUBLIC_PLAZA", "1")
    return str(raw).strip().lower() not in ("0", "false", "no", "off")


def load_env_config():
    cfg = {}
    if os.path.exists(ENV_FILE):
        try:
            with open(ENV_FILE, "r", encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    cfg[k.strip()] = v.strip().strip('"').strip("'")
        except Exception:
            pass
    return cfg


def get_glm_config():
    file_cfg = load_env_config()
    api_key = os.environ.get("GLM_API_KEY") or file_cfg.get("GLM_API_KEY") or ""
    model = os.environ.get("GLM_MODEL") or file_cfg.get("GLM_MODEL") or "glm-4-flash"
    return api_key.strip(), model.strip()


def get_telegram_config():
    file_cfg = load_env_config()
    bot_token = os.environ.get("TELEGRAM_BOT_TOKEN") or file_cfg.get("TELEGRAM_BOT_TOKEN") or ""
    chat_id = os.environ.get("TELEGRAM_CHAT_ID") or file_cfg.get("TELEGRAM_CHAT_ID") or ""
    proxy = os.environ.get("TELEGRAM_PROXY") or file_cfg.get("TELEGRAM_PROXY") or ""
    return bot_token.strip(), chat_id.strip(), proxy.strip()


def get_telegram_community_config():
    file_cfg = load_env_config()
    group_id = (
        os.environ.get("TELEGRAM_GROUP_ID")
        or file_cfg.get("TELEGRAM_GROUP_ID")
        or DB.get_bot_setting("tg_group_id", "")
        or ""
    ).strip()
    group_url = (
        os.environ.get("TELEGRAM_GROUP_INVITE_URL")
        or file_cfg.get("TELEGRAM_GROUP_INVITE_URL")
        or DB.get_bot_setting("tg_group_invite_url", "")
        or ""
    ).strip()
    if group_url and not (group_url.startswith("https://t.me/") or group_url.startswith("https://telegram.me/")):
        group_url = ""
    bot_username = (
        os.environ.get("TELEGRAM_BOT_USERNAME")
        or file_cfg.get("TELEGRAM_BOT_USERNAME")
        or DB.get_bot_setting("tg_bot_username", "")
        or ""
    ).strip().lstrip("@")
    raw_admins = (
        os.environ.get("TELEGRAM_ADMIN_USER_IDS")
        or file_cfg.get("TELEGRAM_ADMIN_USER_IDS")
        or ""
    ).strip()
    admin_ids = {x.strip() for x in raw_admins.split(",") if x.strip()}
    _, admin_chat_id, _ = get_telegram_config()
    if admin_chat_id and not admin_chat_id.startswith("-") and not admin_chat_id.startswith("你的"):
        admin_ids.add(admin_chat_id)
    try:
        digest_hour = int(os.environ.get("TELEGRAM_DIGEST_HOUR") or file_cfg.get("TELEGRAM_DIGEST_HOUR") or "21")
    except ValueError:
        digest_hour = 21
    fwd_raw = os.environ.get("TELEGRAM_FORWARD_WEB_TO_GROUP")
    if fwd_raw is None:
        fwd_raw = file_cfg.get("TELEGRAM_FORWARD_WEB_TO_GROUP", "0")
    forward_web_to_group = str(fwd_raw).strip().lower() in ("1", "true", "yes", "on")
    return {
        "groupId": group_id,
        "groupInviteUrl": group_url,
        "botUsername": bot_username,
        "botUrl": f"https://t.me/{bot_username}" if bot_username else "",
        "adminUserIds": admin_ids,
        "digestHour": digest_hour,
        "forwardWebToGroup": forward_web_to_group,
    }


def is_telegram_admin(sender_chat_id, sender_user_id, admin_chat_id="", admin_user_ids=None):
    cid = str(sender_chat_id or "").strip()
    uid = str(sender_user_id or "").strip()
    acid = str(admin_chat_id or "").strip()
    admins = set(admin_user_ids or set())
    if acid and cid == acid:
        return True
    if uid and (uid == acid or uid in admins):
        return True
    return False


def fetch_and_cache_bot_username(bot_token, opener):
    cached = DB.get_bot_setting("tg_bot_username", "").strip().lstrip("@")
    if cached:
        return cached
    try:
        req = urllib.request.Request(f"https://api.telegram.org/bot{bot_token}/getMe", method="GET")
        with opener.open(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        uname = str(((data.get("result") or {}).get("username")) or "").strip().lstrip("@")
        if uname:
            DB.set_bot_setting("tg_bot_username", uname)
            return uname
    except Exception:
        pass
    return ""


def _parse_tg_command(raw_text, bot_username=""):
    text = str(raw_text or "").strip()
    if not text.startswith("/"):
        return "", ""
    parts = text.split(None, 1)
    head = parts[0][1:]
    arg = parts[1].strip() if len(parts) > 1 else ""
    if "@" in head:
        cmd, target_bot = head.split("@", 1)
        if bot_username and target_bot.strip().lower() != bot_username.strip().lower():
            return "", ""
        head = cmd
    return head.strip().lower(), arg


def handle_telegram_bot_command(msg, admin_chat_id="", community_cfg=None):
    """Process a single Telegram Bot message in admin DM or community group.
    Returns (reply_text, admin_notify_text) — either may be empty string.
    """
    if not isinstance(msg, dict):
        return "", ""
    chat = msg.get("chat") or {}
    chat_id = str(chat.get("id") or "").strip()
    chat_type = str(chat.get("type") or "private").strip().lower()
    chat_title = str(chat.get("title") or "").strip()
    sender = msg.get("from") or {}
    sender_id = str(sender.get("id") or "").strip()
    sender_name = (
        str(sender.get("username") or "").strip()
        or " ".join(x for x in (str(sender.get("first_name") or "").strip(), str(sender.get("last_name") or "").strip()) if x)
        or "TelegramUser"
    )
    if sender.get("username"):
        sender_name = "@" + str(sender["username"]).strip()

    cfg = community_cfg if isinstance(community_cfg, dict) else get_telegram_community_config()
    bound_group_id = str(cfg.get("groupId") or "").strip()
    bot_username = str(cfg.get("botUsername") or "").strip()
    admin_ids = set(cfg.get("adminUserIds") or set())
    is_admin = is_telegram_admin(chat_id, sender_id, admin_chat_id=admin_chat_id, admin_user_ids=admin_ids)
    is_group = chat_type in ("group", "supergroup")
    is_allowed_chat = is_admin or (is_group and bound_group_id and chat_id == bound_group_id)

    raw_text = str(msg.get("text") or msg.get("caption") or "").strip()
    cmd, arg = _parse_tg_command(raw_text, bot_username=bot_username)

    if not cmd:
        return "", ""

    # Admin can bind any group the bot was added to
    if cmd == "bindgroup":
        if not is_admin:
            return "⛔ 仅管理员可执行 /bindgroup 绑定交流群。", ""
        if not is_group:
            return "ℹ️ 请先把 Bot 拉入你的 Telegram 交流群，再在群里发送 /bindgroup。", ""
        DB.set_bot_setting("tg_group_id", chat_id)
        if chat_title:
            DB.set_bot_setting("tg_group_title", chat_title[:80])
        return (
            f"✅ 已绑定 2048 Arena 官方交流反馈群「{chat_title or chat_id}」！\n"
            f"群内玩家现在可直接发送：\n"
            f"• /bug <问题描述> — 上报 Bug\n"
            f"• /idea <建议内容> — 提交优化建议\n"
            f"• /beta <封测反馈> — 提交封测体验\n"
            f"管理员可在私聊发 /summary 查看全局汇总，或发 /setgrouplink <群邀请链接> 将本群展示到游戏内反馈中心。"
        ), f"🔗 已绑定交流群：{chat_title or chat_id} (`{chat_id}`)"

    if not is_allowed_chat:
        if cmd in ("start", "help") and not is_group:
            return (
                "👋 欢迎使用 2048 Arena 反馈机器人！\n"
                "请加入官方交流群并在群内使用 /bug、/idea、/beta 提交反馈，或直接在游戏内「AI 客服与反馈」提交。"
            ), ""
        return "", ""

    if cmd in ("start", "help"):
        if is_admin and not is_group:
            return (
                "🤖 2048 Arena 反馈与升级汇总 Bot（管理员模式）\n"
                "━━━━━━━━━━━━━━\n"
                "【记录问题】\n"
                "• /bug <描述> — 记录 Bug 缺陷\n"
                "• /idea <描述> — 记录功能建议\n"
                "• /beta <描述> — 记录封测体验\n"
                "【汇总与管理】\n"
                "• /summary — 实时汇总全部未解决问题（游戏内 + 交流群 + 举报）\n"
                "• /list [open|done|bug|idea] — 查看工单明细\n"
                "• /done <编号> [备注] — 标记已修复\n"
                "• /ignore <编号> [备注] — 标记忽略\n"
                "• /reopen <编号> — 重新打开工单\n"
                "• /export — 生成 Markdown 待升级清单\n"
                "【交流群配置】\n"
                "• 在交流群内发送 /bindgroup — 自动绑定该群\n"
                "• /setgrouplink https://t.me/... — 配置游戏内展示的交流群邀请链接"
            ), ""
        return (
            "👋 欢迎使用 2048 Arena 交流群反馈 Bot！\n"
            "• /bug <问题描述> — 提交 Bug（也可直接回复某条消息再发 /bug）\n"
            "• /idea <优化建议> — 提交玩法或界面建议\n"
            "• /beta <封测体验> — 提交安卓封测反馈\n"
            "所有有效反馈都会自动汇总入库，纳入后续版本升级清单！"
        ), ""

    if cmd == "setgrouplink":
        if not is_admin:
            return "⛔ 仅管理员可配置交流群链接。", ""
        link = arg.strip()
        if link.lower() in ("clear", "none", "off"):
            DB.set_bot_setting("tg_group_invite_url", "")
            return "✅ 已清空游戏内展示的 Telegram 交流群链接。", ""
        if not (link.startswith("https://t.me/") or link.startswith("https://telegram.me/")):
            return "❌ 链接格式无效，请以 https://t.me/ 开头（例如 /setgrouplink https://t.me/+xxxx ）。", ""
        DB.set_bot_setting("tg_group_invite_url", link[:200])
        return f"✅ 已更新游戏内「加入 Telegram 交流群」链接：\n{link}\n无需重新部署，游戏前端刷新即生效！", ""

    if cmd in ("bug", "idea", "beta", "feedback"):
        replied = msg.get("reply_to_message") if isinstance(msg.get("reply_to_message"), dict) else None
        replied_text = str((replied or {}).get("text") or (replied or {}).get("caption") or "").strip() if replied else ""
        body_text = arg or replied_text
        if not body_text:
            return f"ℹ️ 用法：/{cmd} <具体描述>（也可以回复群里的一条消息后直接发 /{cmd}）", ""
        if arg and replied_text:
            body_text = f"{arg}（引用：{replied_text[:180]}）"
        ok_m, err_m = moderation.check_text(body_text)
        if not ok_m:
            return f"⚠️ 内容未通过安全过滤：{err_m}", ""
        cat_map = {"bug": "bug", "idea": "idea", "beta": "beta", "feedback": "other"}
        cat_zh = {"bug": "🐞Bug 缺陷", "idea": "💡功能建议", "beta": "🧪封测体验", "feedback": "📝综合反馈"}[cmd]
        src = "tg_group" if is_group else "tg_dm"
        issue = DB.create_issue(
            source=src,
            category=cat_map[cmd],
            message=body_text[:1000],
            reporter=sender_name[:64],
            tg_chat_id=chat_id,
            tg_msg_id=int(msg.get("message_id") or 0),
        )
        if not issue:
            return "❌ 工单保存失败，请稍后重试。", ""
        reply = (
            f"✅ 已收录工单 #{issue['code']}（{cat_zh}）\n"
            f"提交人：{sender_name}\n"
            f"已自动加入待升级汇总库，感谢反馈！"
        )
        notify = ""
        if is_group and admin_chat_id and chat_id != str(admin_chat_id):
            notify = (
                f"📣 交流群新工单 #{issue['code']} [{cat_zh}]\n"
                f"• 来自：{sender_name}（{chat_title or '交流群'}）\n"
                f"• 内容：{issue['message'][:320]}\n"
                f"发送 /summary 查看全部待处理汇总"
            )
        return reply, notify

    # Admin-only triage & summary commands
    if cmd in ("summary", "triage"):
        if not is_admin:
            return "⛔ 仅管理员可查看全局问题汇总。", ""
        return DB.format_issue_summary_text(max_items=15), ""

    if cmd == "list":
        if not is_admin:
            return "⛔ 仅管理员可查看工单明细。", ""
        tok = arg.lower().strip()
        st = "open"
        cat = ""
        if tok in ("open", "done", "ignored", "all"):
            st = tok
        elif tok in ("bug", "idea", "beta", "report", "question", "other"):
            cat = tok
        items = DB.list_issues(status=st, category=cat, limit=15)
        if not items:
            return f"📭 当前没有符合条件的工单（status={st}{', cat=' + cat if cat else ''}）。", ""
        lines = [f"📋 工单列表（status={st}{', cat=' + cat if cat else ''} · 共 {len(items)} 条）："]
        for it in items:
            lines.append(f"• #{it['code']} [{it['category']}·{it['status']}] {it['reporter']}: {it['message'].replace(chr(10), ' ')[:85]}")
        return "\n".join(lines)[:3850], ""

    if cmd in ("done", "ignore", "reopen"):
        if not is_admin:
            return "⛔ 仅管理员可修改工单状态。", ""
        parts = arg.split(None, 1)
        if not parts:
            return f"ℹ️ 用法：/{cmd} <工单编号> [备注]，例如 /{cmd} 12 已在 v1.1.1 修复", ""
        target_id = parts[0]
        note = parts[1].strip() if len(parts) > 1 else ""
        new_st = "open" if cmd == "reopen" else cmd
        updated = DB.update_issue_status(target_id, new_st, note=note)
        if not updated:
            return f"❌ 未找到工单 {target_id}。", ""
        icon = {"done": "✅ 已标记完成", "ignored": "🗑️ 已忽略", "open": "🔄 已重新打开"}[new_st]
        return f"{icon}：#{updated['code']}（{updated['message'][:60]}）", ""

    if cmd == "export":
        if not is_admin:
            return "⛔ 仅管理员可导出升级清单。", ""
        return DB.format_issue_export_markdown(max_items=35)[:3850], ""

    return "", ""


def get_support_upstream_url():
    file_cfg = load_env_config()
    url = (os.environ.get("SUPPORT_UPSTREAM_URL") or file_cfg.get("SUPPORT_UPSTREAM_URL") or "").strip().rstrip("/")
    return url


def proxy_support_upstream(method, path_with_query, body_obj=None):
    upstream = get_support_upstream_url()
    if not upstream:
        return None
    target_url = f"{upstream}{path_with_query}"
    data = json.dumps(body_obj, ensure_ascii=False).encode("utf-8") if body_obj is not None else None
    headers = {"Accept": "application/json", "Origin": upstream}
    if data is not None:
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(target_url, data=data, headers=headers, method=method)
    opener = urllib.request.build_opener()
    with opener.open(req, timeout=10) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        return resp.status, json.loads(raw)


def get_telegram_poll_enabled():
    file_cfg = load_env_config()
    raw = os.environ.get("TELEGRAM_POLL_REPLIES")
    if raw is None:
        raw = file_cfg.get("TELEGRAM_POLL_REPLIES", "1")
    return str(raw).strip().lower() not in ("0", "false", "no", "off")


def get_or_init_admin_token():
    file_cfg = load_env_config()
    tok = (os.environ.get("ADMIN_TOKEN") or file_cfg.get("ADMIN_TOKEN") or "").strip()
    if tok:
        return tok
    tok = secrets.token_hex(16)
    try:
        with open(ENV_FILE, "a", encoding="utf-8") as f:
            f.write(f"\n# 管理后台鉴权令牌（仅限服务端保存，切勿泄露给客户端）\nADMIN_TOKEN={tok}\n")
    except OSError:
        pass
    return tok


def load_support_store_locked():
    raw = load_json(SUPPORT_FILE, {})
    if not isinstance(raw, dict):
        raw = {}
    return {
        "sessions": raw.get("sessions") if isinstance(raw.get("sessions"), dict) else {},
        "tgMsgMap": raw.get("tgMsgMap") if isinstance(raw.get("tgMsgMap"), dict) else {},
        "lastSessionId": str(raw.get("lastSessionId") or ""),
        "tgUpdateOffset": int(raw.get("tgUpdateOffset") or 0),
    }


def save_support_store_locked(store):
    # Cap sessions & tgMsgMap so file stays compact
    sessions = store.get("sessions") or {}
    if len(sessions) > 80:
        ordered = sorted(sessions.items(), key=lambda kv: kv[1].get("updatedTs", 0))
        for sid, _ in ordered[:len(sessions) - 80]:
            sessions.pop(sid, None)
    tg_map = store.get("tgMsgMap") or {}
    if len(tg_map) > 200:
        keys = list(tg_map.keys())
        for k in keys[:len(keys) - 200]:
            tg_map.pop(k, None)
    save_json(SUPPORT_FILE, store)


def tg_send_message(bot_token, opener, chat_id, text, reply_to_message_id=None):
    payload = {
        "chat_id": chat_id,
        "text": text,
        "disable_web_page_preview": True,
    }
    if reply_to_message_id:
        payload["reply_to_message_id"] = reply_to_message_id
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{bot_token}/sendMessage",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with opener.open(req, timeout=12) as resp:
        return json.loads(resp.read().decode("utf-8"))


def push_support_to_telegram(session_id, name, category, text, msg_time):
    bot_token, chat_id, proxy_url = get_telegram_config()
    if not bot_token or bot_token.startswith("你的"):
        return
    opener = build_tg_opener(proxy_url)
    try:
        target_chat_id = chat_id if (chat_id and not chat_id.startswith("你的")) else discover_telegram_chat_id(bot_token, opener)
        if not target_chat_id:
            write_log("[Telegram] Missing TELEGRAM_CHAT_ID for human support message.")
            return
        body_text = (
            f"💬 2048 真人客服 / 反馈 [#{session_id}]\n"
            f"━━━━━━━━━━━━━━\n"
            f"• 玩家：{name}\n"
            f"• 类型：{category}\n"
            f"• 时间：{msg_time}\n\n"
            f"{text}\n\n"
            f"↩️ 在 Telegram 直接「回复」本条消息即可实时发给该玩家"
        )
        res_data = tg_send_message(bot_token, opener, target_chat_id, body_text)
        if res_data.get("ok"):
            tg_mid = (res_data.get("result") or {}).get("message_id")
            if tg_mid is not None:
                with LOCK:
                    store = load_support_store_locked()
                    store["tgMsgMap"][str(tg_mid)] = session_id
                    store["lastSessionId"] = session_id
                    save_support_store_locked(store)
            write_log(f"[Telegram] Forwarded support #{session_id} (tg_mid={tg_mid})")
    except Exception as exc:
        safe_err = str(exc).replace(bot_token, "***")
        write_log(f"[Telegram] Failed to forward support #{session_id}: {safe_err}")


def telegram_reply_poller():
    write_log("[Telegram] Unified Feedback & Community Group Bot poller thread started.")
    backoff_sec = 10.0
    while True:
        try:
            if not get_telegram_poll_enabled():
                time.sleep(10.0)
                continue
            bot_token, chat_id, proxy_url = get_telegram_config()
            if not bot_token or bot_token.startswith("你的"):
                time.sleep(10.0)
                continue
            opener = build_tg_opener(proxy_url)
            fetch_and_cache_bot_username(bot_token, opener)
            with LOCK:
                store = load_support_store_locked()
                offset = store["tgUpdateOffset"]
            url = f"https://api.telegram.org/bot{bot_token}/getUpdates?timeout=25&offset={offset}&allowed_updates=%5B%22message%22%5D"
            req = urllib.request.Request(url, method="GET")
            with opener.open(req, timeout=35) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            backoff_sec = 10.0
            if not data.get("ok"):
                time.sleep(8.0)
                continue
            updates = data.get("result") or []
            if not updates:
                time.sleep(2.0)
                continue

            max_uid = offset
            comm_cfg = get_telegram_community_config()
            for upd in updates:
                uid = int(upd.get("update_id", 0))
                if uid + 1 > max_uid:
                    max_uid = uid + 1
                msg = upd.get("message")
                if not isinstance(msg, dict):
                    continue
                sender_chat_id = str((msg.get("chat") or {}).get("id") or "")
                reply_text = str(msg.get("text") or msg.get("caption") or "").strip()
                if not reply_text:
                    continue

                # 1. Handle unified Bot commands (/bug, /idea, /beta, /summary, /done, /bindgroup, /setgrouplink, /export, /help)
                if reply_text.startswith("/"):
                    bot_reply, admin_notify = handle_telegram_bot_command(
                        msg,
                        admin_chat_id=chat_id,
                        community_cfg=comm_cfg,
                    )
                    if bot_reply and sender_chat_id:
                        try:
                            tg_send_message(
                                bot_token,
                                opener,
                                sender_chat_id,
                                bot_reply,
                                reply_to_message_id=msg.get("message_id"),
                            )
                        except Exception as exc:
                            safe_err = str(exc).replace(bot_token, "***")
                            write_log(f"[Telegram] Failed command reply: {safe_err}")
                    if admin_notify and chat_id and not chat_id.startswith("你的") and str(chat_id) != sender_chat_id:
                        try:
                            tg_send_message(bot_token, opener, chat_id, admin_notify)
                        except Exception:
                            pass
                    # Refresh community config in case /bindgroup or /setgrouplink mutated it
                    comm_cfg = get_telegram_community_config()
                    continue

                # 2. Legacy admin DM reply compatibility (only in private admin chat when replying to an existing [#sid])
                if not chat_id or chat_id.startswith("你的") or sender_chat_id != str(chat_id):
                    continue

                target_sid = ""
                replied = msg.get("reply_to_message")
                with LOCK:
                    store = load_support_store_locked()
                    if isinstance(replied, dict):
                        rmid = str(replied.get("message_id") or "")
                        target_sid = store["tgMsgMap"].get(rmid, "")
                        if not target_sid:
                            rtxt = str(replied.get("text") or replied.get("caption") or "")
                            if "[#" in rtxt and "]" in rtxt:
                                cand = rtxt.split("[#", 1)[1].split("]", 1)[0].strip()[:24]
                                if cand and cand in store["sessions"]:
                                    target_sid = cand

                    if target_sid and target_sid in store["sessions"]:
                        sess = store["sessions"][target_sid]
                        now_str = datetime.datetime.now().strftime("%m-%d %H:%M")
                        sess.setdefault("messages", []).append({
                            "id": uuid.uuid4().hex[:10],
                            "from": "agent",
                            "senderName": "作者",
                            "text": reply_text[:600],
                            "time": now_str,
                        })
                        sess["messages"] = sess["messages"][-50:]
                        sess["updatedTs"] = time.time()
                        store["tgUpdateOffset"] = max_uid
                        save_support_store_locked(store)
                        player_name = sess.get("name", "玩家")
                    else:
                        store["tgUpdateOffset"] = max_uid
                        save_support_store_locked(store)
                        player_name = ""

                if target_sid and player_name:
                    try:
                        tg_send_message(
                            bot_token,
                            opener,
                            chat_id,
                            f"✅ 已回复旧会话「{player_name}」[#{target_sid}]",
                            reply_to_message_id=msg.get("message_id"),
                        )
                    except Exception:
                        pass
                else:
                    try:
                        tg_send_message(
                            bot_token,
                            opener,
                            chat_id,
                            "💡 提示：发送 /bug <描述> 或 /idea <描述> 记录待升级工单，发送 /summary 查看实时问题汇总，发送 /help 查看全部指令。",
                            reply_to_message_id=msg.get("message_id"),
                        )
                    except Exception:
                        pass

            with LOCK:
                store = load_support_store_locked()
                if max_uid > store["tgUpdateOffset"]:
                    store["tgUpdateOffset"] = max_uid
                    save_support_store_locked(store)
        except urllib.error.HTTPError as exc:
            tok = get_telegram_config()[0]
            safe_err = str(exc).replace(tok, "***") if tok else str(exc)
            retry_after = 0.0
            if exc.code == 429:
                try:
                    retry_after = float(exc.headers.get("Retry-After") or 0)
                except (TypeError, ValueError):
                    retry_after = 0.0
            sleep_for = max(backoff_sec, retry_after + 2.0) if retry_after > 0 else backoff_sec
            write_log(f"[Telegram] Reply poller error: {safe_err} (backoff {int(sleep_for)}s)")
            time.sleep(sleep_for)
            backoff_sec = min(120.0, backoff_sec * 2.0)
        except Exception as exc:
            tok = get_telegram_config()[0]
            safe_err = str(exc).replace(tok, "***") if tok else str(exc)
            write_log(f"[Telegram] Reply poller error: {safe_err} (backoff {int(backoff_sec)}s)")
            time.sleep(backoff_sec)
            backoff_sec = min(120.0, backoff_sec * 2.0)


def push_telegram_daily_digest(force=False):
    bot_token, chat_id, proxy_url = get_telegram_config()
    if not bot_token or bot_token.startswith("你的"):
        return False
    opener = build_tg_opener(proxy_url)
    target_chat_id = chat_id if (chat_id and not chat_id.startswith("你的")) else discover_telegram_chat_id(bot_token, opener)
    if not target_chat_id:
        return False
    summary = DB.summarize_issues(max_items=15)
    if not force and summary["openCount"] == 0 and summary["recentClientErrors24h"] == 0:
        return False
    text = DB.format_issue_summary_text(max_items=15)
    try:
        res = tg_send_message(bot_token, opener, target_chat_id, text)
        return bool(res.get("ok"))
    except Exception as exc:
        safe_err = str(exc).replace(bot_token, "***")
        write_log(f"[Telegram] Daily digest failed: {safe_err}")
        return False


def telegram_digest_loop():
    while True:
        try:
            time.sleep(600)
            cfg = get_telegram_community_config()
            hour = cfg.get("digestHour", 21)
            if hour < 0 or hour > 23:
                continue
            now = datetime.datetime.now()
            today = now.strftime("%Y-%m-%d")
            if now.hour == hour and DB.get_bot_setting("last_digest_date", "") != today:
                if push_telegram_daily_digest(force=False):
                    DB.set_bot_setting("last_digest_date", today)
                    write_log(f"[Telegram] Sent daily issue digest for {today}")
        except Exception:
            pass


def build_tg_opener(proxy_url):
    if proxy_url:
        return urllib.request.build_opener(
            urllib.request.ProxyHandler({"http": proxy_url, "https": proxy_url})
        )
    # Default opener respects system/OS proxy settings automatically on Windows
    return urllib.request.build_opener()


def discover_telegram_chat_id(bot_token, opener):
    global CACHED_TG_CHAT_ID
    if CACHED_TG_CHAT_ID:
        return CACHED_TG_CHAT_ID
    url = f"https://api.telegram.org/bot{bot_token}/getUpdates?limit=10"
    req = urllib.request.Request(url, method="GET")
    with opener.open(req, timeout=10) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    results = data.get("result") or []
    for upd in reversed(results):
        for key in ("message", "edited_message", "channel_post", "my_chat_member"):
            obj = upd.get(key)
            if isinstance(obj, dict) and isinstance(obj.get("chat"), dict):
                cid = obj["chat"].get("id")
                if cid is not None:
                    CACHED_TG_CHAT_ID = str(cid)
                    write_log(f"[Telegram] Auto-discovered TELEGRAM_CHAT_ID={CACHED_TG_CHAT_ID}")
                    return CACHED_TG_CHAT_ID
    return ""


def push_feedback_to_telegram(item):
    bot_token, chat_id, proxy_url = get_telegram_config()
    if not bot_token or bot_token.startswith("你的"):
        return
    opener = build_tg_opener(proxy_url)
    try:
        target_chat_id = chat_id if (chat_id and not chat_id.startswith("你的")) else discover_telegram_chat_id(bot_token, opener)
        if not target_chat_id:
            write_log("[Telegram] TELEGRAM_CHAT_ID is empty and no recent /start message found in getUpdates.")
            return

        contact_str = item.get("contact") or "未填写"
        code_str = item.get("issueCode") or f"#{item.get('id', '')}"
        diag_line = f"\n• 诊断：{item.get('diag')}" if item.get("diag") else ""
        text = (
            f"📩 2048 收到新玩家反馈 [{code_str}]\n"
            f"━━━━━━━━━━━━━━\n"
            f"• 类型：{item.get('category', '建议')}\n"
            f"• 称呼/联系：{contact_str}\n"
            f"• 时间：{item.get('date', '')}{diag_line}\n\n"
            f"💬 内容：\n{item.get('message', '')}\n\n"
            f"💡 发送 /summary 查看全部待升级汇总，/done {item.get('issueId', '')} 结单"
        )
        res_data = tg_send_message(bot_token, opener, target_chat_id, text)
        if res_data.get("ok"):
            write_log(f"[Telegram] Pushed feedback {code_str} to admin chat {target_chat_id}")
        else:
            write_log(f"[Telegram] API returned ok=false for feedback {code_str}")

        # Optional privacy-safe anonymized forward into bound community group (omits personal contact)
        comm_cfg = get_telegram_community_config()
        grp_id = comm_cfg.get("groupId", "")
        if comm_cfg.get("forwardWebToGroup") and grp_id and grp_id != str(target_chat_id):
            anon_text = (
                f"📮 游戏内新反馈 [{code_str}]（{item.get('category', '反馈')}）\n"
                f"{str(item.get('message', ''))[:260]}"
            )
            try:
                tg_send_message(bot_token, opener, grp_id, anon_text)
            except Exception:
                pass
    except Exception as exc:
        safe_err = str(exc).replace(bot_token, "***")
        write_log(f"[Telegram] Failed to push feedback #{item.get('id')}: {safe_err}")


def push_ugc_report_to_telegram(rep, issue=None):
    bot_token, chat_id, proxy_url = get_telegram_config()
    if not bot_token or bot_token.startswith("你的"):
        return
    opener = build_tg_opener(proxy_url)
    try:
        target_chat_id = chat_id if (chat_id and not chat_id.startswith("你的")) else discover_telegram_chat_id(bot_token, opener)
        if not target_chat_id:
            return
        code_str = f"#{issue['code']}" if isinstance(issue, dict) and issue.get("code") else f"#{rep.get('id', '')}"
        text = (
            f"🚨 2048 收到社区违规举报 [{code_str}]\n"
            f"━━━━━━━━━━━━━━\n"
            f"• 目标：{rep.get('targetType')} / {rep.get('targetId')}（作者：{rep.get('targetAuthor') or '未知'}）\n"
            f"• 原因：{rep.get('reason')}\n"
            f"• 举报人：{rep.get('reporter')}\n"
            f"• 摘录：{str(rep.get('snippet') or '')[:180]}"
        )
        tg_send_message(bot_token, opener, target_chat_id, text)
    except Exception as exc:
        safe_err = str(exc).replace(bot_token, "***")
        write_log(f"[Telegram] Failed to push UGC report: {safe_err}")


def load_json(path, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def write_log(line):
    msg = f"{line}\n"
    with LOG_LOCK:
        try:
            if os.path.exists(LOG_FILE) and os.path.getsize(LOG_FILE) > MAX_LOG_BYTES:
                bak = LOG_FILE + ".1"
                try:
                    os.replace(LOG_FILE, bak)
                except OSError:
                    pass
            with open(LOG_FILE, "a", encoding="utf-8") as lf:
                lf.write(msg)
        except OSError:
            pass
        try:
            if sys.stdout is not None:
                sys.stdout.write(msg)
                sys.stdout.flush()
        except OSError:
            pass


def save_json(path, data):
    tmp = f"{path}.{uuid.uuid4().hex[:6]}.tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.flush()
            try:
                os.fsync(f.fileno())
            except OSError:
                pass
        last_err = None
        for attempt in range(4):
            try:
                os.replace(tmp, path)
                return
            except PermissionError as e:
                last_err = e
                time.sleep(0.03 * (attempt + 1))
        if last_err:
            raise last_err
    finally:
        if os.path.exists(tmp):
            try:
                os.remove(tmp)
            except OSError:
                pass


def hash_pin_legacy(pin, salt):
    return hashlib.sha256(f"{salt}:{pin}".encode("utf-8")).hexdigest()


def hash_pin(pin, salt, iterations=600000):
    dk = hashlib.pbkdf2_hmac("sha256", str(pin).encode("utf-8"), str(salt).encode("utf-8"), iterations)
    return f"pbkdf2${iterations}${dk.hex()}"


def verify_profile_pin(prof, pin):
    """Constant-time PIN/passphrase verification with transparent PBKDF2 upgrade flag."""
    if not isinstance(prof, dict) or not pin:
        return False, False
    stored = str(prof.get("pinHash") or "")
    salt = str(prof.get("salt") or "")
    if not stored:
        return False, False
    if stored.startswith("pbkdf2$"):
        iters, needs_upgrade = evaluate_pbkdf2_upgrade(stored)
        cand = hash_pin(pin, salt, iterations=iters)
        if hmac.compare_digest(cand, stored):
            return True, needs_upgrade
        return False, False
    # Legacy single-round SHA-256 fallback (marks profile for immediate transparent PBKDF2 rehash)
    cand_legacy = hash_pin_legacy(pin, salt)
    if hmac.compare_digest(cand_legacy, stored):
        return True, True
    return False, False


RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_recovery_code():
    raw = "".join(secrets.choice(RECOVERY_ALPHABET) for _ in range(8))
    return f"{raw[:4]}-{raw[4:]}"


def normalize_recovery_code(code):
    return re.sub(r"[^A-Z0-9]", "", str(code or "").upper())


def set_profile_recovery_code(prof):
    code = generate_recovery_code()
    salt = secrets.token_hex(12)
    prof["recoverySalt"] = salt
    prof["recoveryHash"] = hash_pin(normalize_recovery_code(code), salt)
    return code


def verify_profile_recovery_code(prof, code):
    if not isinstance(prof, dict):
        return False
    stored = str(prof.get("recoveryHash") or "")
    salt = str(prof.get("recoverySalt") or "")
    norm = normalize_recovery_code(code)
    if not stored or not salt or len(norm) != 8:
        return False
    if not stored.startswith("pbkdf2$"):
        return False
    parts = stored.split("$")
    if len(parts) != 3:
        return False
    try:
        iters = max(10000, min(600000, int(parts[1])))
    except ValueError:
        return False
    cand = hash_pin(norm, salt, iterations=iters)
    return hmac.compare_digest(cand, stored)


def is_valid_passphrase(pin):
    s = str(pin or "").strip()
    return 4 <= len(s) <= 32 and not any(ch.isspace() or ord(ch) < 32 for ch in s)


EMAIL_RE = re.compile(r"^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$")


def normalize_and_validate_email(raw_email):
    em = str(raw_email or "").strip().lower()
    if not em or len(em) < 5 or len(em) > 120 or any(ch.isspace() or ord(ch) < 32 for ch in em):
        return False, "", "请输入有效的电子邮箱地址"
    if not EMAIL_RE.match(em):
        return False, "", "电子邮箱格式不正确"
    return True, em, ""


def get_email_auth_config():
    file_cfg = load_env_config()
    resend_key = (os.environ["RESEND_API_KEY"] if "RESEND_API_KEY" in os.environ else (file_cfg.get("RESEND_API_KEY") or "")).strip()
    email_from = (os.environ.get("EMAIL_FROM") or file_cfg.get("EMAIL_FROM") or "2048 Arena <noreply@2048arena.app>").strip()
    smtp_host = (os.environ.get("SMTP_HOST") or file_cfg.get("SMTP_HOST") or "").strip()
    smtp_port_raw = (os.environ.get("SMTP_PORT") or file_cfg.get("SMTP_PORT") or "587").strip()
    try:
        smtp_port = int(smtp_port_raw)
    except ValueError:
        smtp_port = 587
    smtp_user = (os.environ.get("SMTP_USER") or file_cfg.get("SMTP_USER") or "").strip()
    smtp_pass = (os.environ.get("SMTP_PASS") or file_cfg.get("SMTP_PASS") or "").strip()
    dev_outbox = (os.environ.get("GAME2048_DEV_OUTBOX_FILE") or "").strip()
    return {
        "resendKey": resend_key,
        "emailFrom": email_from,
        "smtpHost": smtp_host,
        "smtpPort": smtp_port,
        "smtpUser": smtp_user,
        "smtpPass": smtp_pass,
        "devOutbox": dev_outbox,
        "otpEnabled": bool(resend_key or smtp_host or dev_outbox),
    }


def get_google_auth_config():
    file_cfg = load_env_config()
    client_id = (os.environ.get("GOOGLE_CLIENT_ID") or file_cfg.get("GOOGLE_CLIENT_ID") or "").strip()
    extra_raw = (os.environ.get("GOOGLE_ALLOWED_CLIENT_IDS") or file_cfg.get("GOOGLE_ALLOWED_CLIENT_IDS") or "").strip()
    allowed = []
    if client_id:
        allowed.append(client_id)
    for item in extra_raw.split(","):
        cid = item.strip()
        if cid and cid not in allowed:
            allowed.append(cid)
    test_secret = (os.environ.get("GAME2048_GOOGLE_TEST_SECRET") or "").strip()
    return {
        "enabled": bool(client_id),
        "clientId": client_id,
        "allowedClientIds": allowed,
        "testSecret": test_secret,
    }


def build_otp_email_content(code, purpose="login"):
    purpose_zh = {"login": "邮箱快捷登录", "reset": "重置账号密码", "link": "绑定邮箱验证"}.get(purpose, "邮箱验证")
    purpose_en = {"login": "Sign-In Verification", "reset": "Password Reset", "link": "Email Linking"}.get(purpose, "Verification")
    subject = f"[2048 Arena] {code} — {purpose_zh} / {purpose_en}"
    text_body = (
        f"2048 Arena {purpose_zh} ({purpose_en})\n\n"
        f"您的 6 位验证码 / Your 6-digit code: {code}\n\n"
        "该验证码 10 分钟内有效，请勿向他人泄露。如非本人操作，请忽略此邮件。\n"
        "This code expires in 10 minutes. Never share it with anyone.\n"
        "— 2048 Arena (https://2048arena.app)"
    )
    html_body = (
        '<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,PingFang SC,sans-serif;max-width:460px;margin:0 auto;padding:24px;background:#faf8ef;color:#3c3a32;border-radius:14px;border:1px solid #e2dacd;">'
        '<div style="font-size:18px;font-weight:800;letter-spacing:0.3px;">2048 Arena</div>'
        f'<div style="font-size:13px;color:#6f675e;margin-top:4px;">{purpose_zh} · {purpose_en}</div>'
        '<div style="margin:20px 0;padding:16px;text-align:center;background:#1d1a17;color:#f5c542;border-radius:12px;font-size:30px;font-weight:800;letter-spacing:8px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">'
        f'{code}</div>'
        '<p style="font-size:13px;line-height:1.6;margin:0;">验证码 <strong>10 分钟</strong>内有效，请勿向任何人泄露。如非本人操作请忽略本邮件。</p>'
        '<p style="font-size:12px;color:#6f675e;line-height:1.5;margin:8px 0 0;">This verification code expires in 10 minutes. If you did not request this, you can safely ignore it.</p>'
        '</div>'
    )
    return subject, html_body, text_body


def send_transactional_email(to_email, subject, html_body, text_body):
    cfg = get_email_auth_config()
    if cfg["devOutbox"]:
        try:
            rec = {"to": to_email, "subject": subject, "text": text_body, "ts": int(time.time())}
            with open(cfg["devOutbox"], "a", encoding="utf-8") as f:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            return True, ""
        except OSError as e:
            return False, f"Outbox write error: {e}"

    if cfg["resendKey"]:
        body = json.dumps({
            "from": cfg["emailFrom"],
            "to": [to_email],
            "subject": subject,
            "html": html_body,
            "text": text_body,
        }).encode("utf-8")
        req = urllib.request.Request(
            "https://api.resend.com/emails",
            data=body,
            method="POST",
            headers={
                "Authorization": f"Bearer {cfg['resendKey']}",
                "Content-Type": "application/json",
                "User-Agent": "2048Arena-Auth/1.1.0",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                if 200 <= int(getattr(resp, "status", 200)) < 300:
                    return True, ""
                return False, "邮件服务返回异常状态"
        except urllib.error.HTTPError as e:
            err_detail = ""
            try:
                err_detail = e.read().decode("utf-8", "ignore")[:160]
            except Exception:
                pass
            write_log(f"[EMAIL_RESEND_ERR] HTTP {e.code} {err_detail}")
            return False, "邮件发送失败，请稍后重试"
        except Exception as e:
            write_log(f"[EMAIL_RESEND_ERR] {type(e).__name__}: {e}")
            return False, "邮件服务连接失败，请稍后重试"

    if cfg["smtpHost"]:
        try:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = cfg["emailFrom"]
            msg["To"] = to_email
            msg.set_content(text_body)
            msg.add_alternative(html_body, subtype="html")
            with smtplib.SMTP(cfg["smtpHost"], cfg["smtpPort"], timeout=12) as srv:
                srv.ehlo()
                try:
                    srv.starttls()
                    srv.ehlo()
                except smtplib.SMTPException:
                    pass
                if cfg["smtpUser"]:
                    srv.login(cfg["smtpUser"], cfg["smtpPass"])
                srv.send_message(msg)
            return True, ""
        except Exception as e:
            write_log(f"[EMAIL_SMTP_ERR] {type(e).__name__}: {e}")
            return False, "SMTP 邮件发送失败，请稍后重试"

    if cfg["devOutbox"]:
        try:
            rec = {"to": to_email, "subject": subject, "text": text_body, "ts": int(time.time())}
            with open(cfg["devOutbox"], "a", encoding="utf-8") as f:
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")
            return True, ""
        except OSError as e:
            return False, f"Outbox write error: {e}"

    return False, "邮箱验证码服务暂未配置，请先使用邮箱密码或昵称口令登录"


def verify_google_id_token(id_token):
    cfg = get_google_auth_config()
    if not cfg["enabled"]:
        return False, "服务端尚未配置 Google 登录（GOOGLE_CLIENT_ID）"
    tok = str(id_token or "").strip()
    if not tok or len(tok) > 8192:
        return False, "Google 登录凭证无效"

    # Isolated offline test-suite verifier (active ONLY when explicit test secret env var is set)
    if cfg["testSecret"] and tok.startswith("TEST_GOOGLE."):
        parts = tok.split(".")
        if len(parts) != 3:
            return False, "Google 测试凭证格式无效"
        b64_payload, sig_hex = parts[1], parts[2]
        expected_sig = hmac.new(cfg["testSecret"].encode("utf-8"), b64_payload.encode("utf-8"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(expected_sig, sig_hex):
            return False, "Google 凭证签名无效"
        try:
            pad = "=" * (-len(b64_payload) % 4)
            claims = json.loads(base64.urlsafe_b64decode(b64_payload + pad).decode("utf-8"))
        except Exception:
            return False, "Google 凭证解析失败"
    else:
        url = f"https://oauth2.googleapis.com/tokeninfo?id_token={quote(tok, safe='')}"
        req = urllib.request.Request(url, headers={"User-Agent": "2048Arena-Auth/1.1.0"})
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                claims = json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError:
            return False, "Google 登录凭证已过期或无效，请重新授权"
        except Exception as e:
            write_log(f"[GOOGLE_VERIFY_ERR] {type(e).__name__}: {e}")
            return False, "无法连接 Google 认证服务器，请稍后重试"

    if not isinstance(claims, dict):
        return False, "Google 认证响应无效"
    aud = str(claims.get("aud") or "").strip()
    iss = str(claims.get("iss") or "").strip()
    sub = str(claims.get("sub") or "").strip()
    ev = claims.get("email_verified")
    email_verified = ev in (True, "true", "True", 1, "1")
    ok_em, email, _ = normalize_and_validate_email(claims.get("email") or "")
    try:
        exp = int(claims.get("exp") or 0)
    except (TypeError, ValueError):
        exp = 0
    if aud not in cfg["allowedClientIds"]:
        return False, "Google 应用 Client ID 不匹配"
    if iss not in ("accounts.google.com", "https://accounts.google.com"):
        return False, "Google 凭证签发方无效"
    if exp < int(time.time()) - 30:
        return False, "Google 登录凭证已过期，请重试"
    if not sub or not ok_em or not email_verified:
        return False, "该 Google 账号缺少已验证邮箱"
    return True, {
        "sub": sub[:160],
        "email": email,
        "name": str(claims.get("name") or claims.get("given_name") or "").strip()[:40],
        "picture": str(claims.get("picture") or "").strip()[:300],
    }


def generate_unique_nickname_locked(profiles, preferred_raw="", fallback_prefix="Player"):
    raw = str(preferred_raw or "").strip()
    if "@" in raw:
        raw = raw.split("@", 1)[0]
    cleaned = re.sub(r"[^a-zA-Z0-9_\-\u4e00-\u9fff]", "", raw)[:12]
    if len(cleaned) < 2:
        cleaned = fallback_prefix
    ok_n, cand, _ = moderation.validate_nickname(cleaned)
    base = cand if ok_n else fallback_prefix
    if base.lower() not in profiles:
        return base
    for _ in range(30):
        suf = str(secrets.randbelow(9000) + 1000)
        trial = f"{base[:11]}_{suf}"[:16]
        ok_t, clean_t, _ = moderation.validate_nickname(trial)
        if ok_t and clean_t.lower() not in profiles:
            return clean_t
    return f"P_{secrets.token_hex(4)}"


def build_auth_profile_payload(key, prof, session_token=None, created=False, recovery_code=None):
    resp = {
        "ok": True,
        "created": bool(created),
        "name": prof.get("name", key),
        "avatar": prof.get("avatar", "tile2048"),
        "title": prof.get("title", ""),
        "elo": int(prof.get("elo", 1200)),
        "hasPassword": not bool(prof.get("authPasswordless")),
        "hasRecoveryCode": bool(prof.get("recoveryHash")),
        "identities": DB.list_user_identities(key),
        "data": prof.get("data", {}),
        "blockedUsers": DB.list_blocked_users(key),
    }
    if session_token:
        resp["sessionToken"] = session_token
    if recovery_code:
        resp["recoveryCode"] = recovery_code
    return resp


def hash_session_token(raw_token):
    return hashlib.sha256(str(raw_token or "").encode("utf-8")).hexdigest()


def _sync_v6_stores():
    if LOCKOUT_STORE_V6.db_path != DB.db_path:
        LOCKOUT_STORE_V6.db_path = DB.db_path
        LOCKOUT_STORE_V6._init_table()
    if REPLAY_CONSUME_STORE_V6.db_path != DB.db_path:
        REPLAY_CONSUME_STORE_V6.db_path = DB.db_path
        REPLAY_CONSUME_STORE_V6._init_table()


def check_account_lockout_locked(user_key):
    _sync_v6_stores()
    return LOCKOUT_STORE_V6.check(user_key)


def record_auth_failure_locked(user_key, ip=""):
    _sync_v6_stores()
    fails, remaining = LOCKOUT_STORE_V6.record_failure(user_key)
    if remaining > 0:
        DB.record_security_event("auth_lockout", actor=user_key, ip=ip, detail=f"{fails} failed attempts; locked {remaining}s")
    return fails, remaining


def clear_auth_failures_locked(user_key):
    _sync_v6_stores()
    AUTH_LOCKOUT.pop(user_key, None)
    LOCKOUT_STORE_V6.clear(user_key)


def issue_session_token_for_user(user_key):
    raw_tok = secrets.token_urlsafe(32)
    DB.create_session(hash_session_token(raw_tok), user_key)
    return raw_tok


def validate_leaderboard_plausibility(board, score, max_tile, moves):
    """Server-side mathematical plausibility guard against forged leaderboard submissions."""
    if max_tile < 2 or max_tile > 131072 or (max_tile & (max_tile - 1)) != 0:
        return False, "最高方块数值不合法（必须为 2 至 131072 之间的 2 的幂次）"
    if board == "speeddeath":
        if moves < 14 or moves > 200 or score < 0 or score > 4000:
            return False, "极速死局数据超出合理范围"
        return True, ""
    if score <= 0 or score > 4000000 or moves < 0 or moves > 200000:
        return False, "分数或步数超出合法范围"
    # Theoretical minimum moves to forge high tiles on 4x4 (very generous lower bound to avoid false positives)
    min_moves_map = {512: 40, 1024: 100, 2048: 220, 4096: 500, 8192: 1100, 16384: 2400, 32768: 5000}
    for tile_thr, min_mv in min_moves_map.items():
        if max_tile >= tile_thr and moves < min_mv:
            return False, f"达成 {max_tile} 的步数 ({moves}) 低于数学合理下限"
    # Upper bound on score vs moves & max_tile
    if moves > 0 and score > max(8000, moves * max_tile * 2):
        return False, "得分与步数/最大方块比例异常"
    if board == "blitz" and (moves > 650 or score > 150000):
        return False, "60 秒限时冲刺成绩超出物理操作上限"
    return True, ""


def update_all_leaderboards_locked(old_key, action="rename", new_name=None, avatar=None, title=None):
    """Keep all 5 leaderboards (normal, speeddeath, blitz, daily, weekly) atomically synchronized."""
    for lb_file in (LB_FILE, LB_SPEEDDEATH_FILE, LB_BLITZ_FILE):
        entries = load_json(lb_file, [])
        if not isinstance(entries, list):
            continue
        changed = False
        if action == "delete":
            kept = [e for e in entries if not (isinstance(e, dict) and str(e.get("name", "")).lower() == old_key)]
            if len(kept) != len(entries):
                save_json(lb_file, kept)
        else:
            for e in entries:
                if isinstance(e, dict) and str(e.get("name", "")).lower() == old_key:
                    if new_name is not None:
                        e["name"] = new_name
                        changed = True
                    if avatar is not None:
                        e["avatar"] = avatar
                        changed = True
                    if title is not None:
                        e["title"] = title
                        changed = True
            if changed:
                save_json(lb_file, entries)
    for map_file in (LB_DAILY_FILE, LB_WEEKLY_FILE):
        bucket_map = load_json(map_file, {})
        if not isinstance(bucket_map, dict):
            continue
        m_changed = False
        for bk, b_entries in list(bucket_map.items()):
            if not isinstance(b_entries, list):
                continue
            if action == "delete":
                kept = [e for e in b_entries if not (isinstance(e, dict) and str(e.get("name", "")).lower() == old_key)]
                if len(kept) != len(b_entries):
                    bucket_map[bk] = kept
                    m_changed = True
            else:
                for e in b_entries:
                    if isinstance(e, dict) and str(e.get("name", "")).lower() == old_key:
                        if new_name is not None:
                            e["name"] = new_name
                            m_changed = True
                        if avatar is not None:
                            e["avatar"] = avatar
                            m_changed = True
                        if title is not None:
                            e["title"] = title
                            m_changed = True
        if m_changed:
            save_json(map_file, bucket_map)


def update_pvp_elo_locked(p1_name, p2_name, winner_slot):
    """Update lightweight Elo rating (base 1200, K=24) for signed-in PvP players."""
    if winner_slot not in ("p1", "p2", "draw"):
        return None
    profiles = load_json(PROFILE_FILE, {})
    if not isinstance(profiles, dict):
        return None
    k1 = str(p1_name or "").strip().lower()
    k2 = str(p2_name or "").strip().lower()
    if not k1 or not k2 or k1 == k2:
        return None
    prof1 = profiles.get(k1)
    prof2 = profiles.get(k2)
    r1 = int((prof1 or {}).get("elo", 1200))
    r2 = int((prof2 or {}).get("elo", 1200))
    e1 = 1.0 / (1.0 + 10.0 ** ((r2 - r1) / 400.0))
    e2 = 1.0 - e1
    s1 = 1.0 if winner_slot == "p1" else (0.5 if winner_slot == "draw" else 0.0)
    s2 = 1.0 - s1
    n1 = max(100, round(r1 + 24 * (s1 - e1)))
    n2 = max(100, round(r2 + 24 * (s2 - e2)))
    changed = False
    if isinstance(prof1, dict):
        prof1["elo"] = n1
        if winner_slot == "p1":
            prof1["pvpWins"] = int(prof1.get("pvpWins", 0)) + 1
        elif winner_slot == "p2":
            prof1["pvpLosses"] = int(prof1.get("pvpLosses", 0)) + 1
        else:
            prof1["pvpDraws"] = int(prof1.get("pvpDraws", 0)) + 1
        profiles[k1] = prof1
        changed = True
    if isinstance(prof2, dict):
        prof2["elo"] = n2
        if winner_slot == "p2":
            prof2["pvpWins"] = int(prof2.get("pvpWins", 0)) + 1
        elif winner_slot == "p1":
            prof2["pvpLosses"] = int(prof2.get("pvpLosses", 0)) + 1
        else:
            prof2["pvpDraws"] = int(prof2.get("pvpDraws", 0)) + 1
        profiles[k2] = prof2
        changed = True
    if changed:
        save_json(PROFILE_FILE, profiles)
    return {"p1": n1, "p2": n2, "delta1": n1 - r1, "delta2": n2 - r2}


def normalize_analytics(raw):
    raw = raw if isinstance(raw, dict) else {}
    ms_raw = raw.get("milestones") if isinstance(raw.get("milestones"), dict) else {}
    milestones = {}
    for k in MILESTONE_KEYS:
        try:
            milestones[k] = max(0, int(ms_raw.get(k, 0)))
        except (TypeError, ValueError):
            milestones[k] = 0
    def safe_int(v):
        try:
            return max(0, int(v))
        except (TypeError, ValueError):
            return 0
    return {
        "games": safe_int(raw.get("games", 0)),
        "totalScore": safe_int(raw.get("totalScore", 0)),
        "totalMoves": safe_int(raw.get("totalMoves", 0)),
        "milestones": milestones,
    }


def merge_profile_data(cloud, incoming):
    c_an = normalize_analytics(cloud.get("analytics"))
    i_an = normalize_analytics(incoming.get("analytics"))
    merged_ms = {k: max(c_an["milestones"][k], i_an["milestones"][k]) for k in MILESTONE_KEYS}
    return {
        "bestScore": max(int(cloud.get("bestScore", 0)), int(incoming.get("bestScore", 0))),
        "bestTile": max(int(cloud.get("bestTile", 2)), int(incoming.get("bestTile", 2))),
        "analytics": {
            "games": max(c_an["games"], i_an["games"]),
            "totalScore": max(c_an["totalScore"], i_an["totalScore"]),
            "totalMoves": max(c_an["totalMoves"], i_an["totalMoves"]),
            "milestones": merged_ms,
        },
        "updatedAt": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
    }


class GameHandler(SimpleHTTPRequestHandler):
    timeout = 15
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".wasm": "application/wasm",
        ".bin": "application/octet-stream",
        ".mjs": "application/javascript",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def _get_trusted_cors_origin(self):
        origin = (self.headers.get("Origin") or "").strip()
        if not origin or origin.lower() == "null":
            return ""
        low = origin.lower()
        if low in ("https://localhost", "capacitor://localhost", "ionic://localhost"):
            return origin
        req_host = (self.headers.get("Host") or "").split(":")[0].lower()
        is_local_srv = req_host in ("localhost", "127.0.0.1", "") or os.environ.get("DEV_MODE") == "1"
        try:
            u = urlparse(origin)
            host = (u.hostname or "").lower()
            if is_local_srv and host in ("localhost", "127.0.0.1") and u.scheme in ("http", "https", "capacitor"):
                return origin
            if host in TRUSTED_WEB_HOSTS and u.scheme == "https":
                return origin
        except Exception:
            pass
        return ""

    def end_headers(self):
        is_embed = self.path.split("?", 1)[0] in ("/embed", "/embed.html")
        self.send_header("X-Content-Type-Options", "nosniff")
        if not is_embed:
            self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        fa_rule = "frame-ancestors *" if is_embed else "frame-ancestors 'self'"
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client; "
            "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style; "
            "img-src 'self' data: blob: https://lh3.googleusercontent.com; worker-src 'self'; "
            "frame-src 'self' https://accounts.google.com/gsi/; "
            "connect-src 'self' https://2048arena.app https://www.2048arena.app https://*.2048arena.app https://2048.terrier-adder.ts.net https://accounts.google.com/gsi/; "
            f"{fa_rule}; object-src 'none'; base-uri 'self'; form-action 'self'",
        )
        if (self.headers.get("X-Forwarded-Proto") or "").lower() == "https" or (self.headers.get("CF-Visitor") or ""):
            self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        cors_origin = self._get_trusted_cors_origin()
        if cors_origin:
            self.send_header("Access-Control-Allow-Origin", cors_origin)
            self.send_header("Access-Control-Allow-Credentials", "true")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, HEAD, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Admin-Token, X-Session-Token, Idempotency-Key, X-Idempotency-Key")
            self.send_header("Vary", "Origin")
        super().end_headers()

    def get_client_ip(self):
        peer = str(self.client_address[0] if self.client_address else "")
        # Only trust proxy-injected IP headers when connection originates from trusted local reverse proxy (Cloudflare Tunnel / Tailscale Funnel)
        if peer in ("127.0.0.1", "::1", "::ffff:127.0.0.1"):
            cf_ip = (self.headers.get("CF-Connecting-IP") or "").strip()
            if cf_ip and len(cf_ip) <= 64 and "\n" not in cf_ip and "\r" not in cf_ip:
                return cf_ip
            xff = (self.headers.get("X-Forwarded-For") or "").strip()
            if xff:
                parts = [p.strip() for p in xff.split(",") if p.strip()]
                if parts:
                    # Use rightmost entry appended by trusted local proxy to resist client-spoofed prefixes
                    return parts[-1][:64]
        return peer or "unknown"

    def check_rate_limit(self, bucket, limit_per_min):
        ip = self.get_client_ip()
        key = f"{bucket}:{ip}"
        now = time.time()
        with LOCK:
            if len(API_RATE) > 500:
                stale = [k for k, arr in API_RATE.items() if not arr or now - arr[-1] >= 60]
                for k in stale:
                    API_RATE.pop(k, None)
            recent = [t for t in API_RATE.get(key, []) if now - t < 60]
            if len(recent) >= limit_per_min:
                return False
            recent.append(now)
            API_RATE[key] = recent
            return True

    def is_csrf_origin_valid(self):
        origin = (self.headers.get("Origin") or "").strip()
        if origin.lower() == "null":
            return False
        if not origin:
            sfs = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
            if sfs == "cross-site":
                return False
            return True
        try:
            o_host = (urlparse(origin).netloc or "").lower()
            req_host = (self.headers.get("Host") or "").lower()
            if not o_host or not req_host:
                return False
            if o_host == req_host:
                return True
            if self._get_trusted_cors_origin():
                return True
            o_name = o_host.split(":")[0]
            r_name = req_host.split(":")[0]
            if o_name in ("127.0.0.1", "localhost") and r_name in ("127.0.0.1", "localhost"):
                return True
            return False
        except Exception:
            return False

    def send_json(self, code, payload):
        try:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            ae = (self.headers.get("Accept-Encoding") or "").lower()
            use_gz = "gzip" in ae and len(body) > 1024
            if use_gz:
                body = gzip.compress(body, compresslevel=5)
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            if use_gz:
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Vary", "Accept-Encoding")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-API-Version", "1")
            if code == 200 and isinstance(payload, dict):
                req_host = (self.headers.get("Host") or "").split(":")[0].lower()
                is_prod_dom = req_host == "2048arena.app" or req_host.endswith(".2048arena.app")
                is_https = (
                    is_prod_dom
                    or (self.headers.get("X-Forwarded-Proto") or "").lower() == "https"
                    or "https" in (self.headers.get("CF-Visitor") or "").lower()
                )
                dom_attr = "; Domain=.2048arena.app; Secure" if is_prod_dom else ("; Secure" if is_https else "")
                st_tok = str(payload.get("sessionToken") or "").strip()
                req_path = self.path.split("?", 1)[0]
                if st_tok and "\r" not in st_tok and "\n" not in st_tok and ";" not in st_tok:
                    self.send_header("Set-Cookie", f"arena_session={st_tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000{dom_attr}")
                elif req_path in ("/api/auth/logout", "/api/v1/auth/logout") or payload.get("loggedOut") is True:
                    self.send_header("Set-Cookie", f"arena_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{dom_attr}")
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, socket.timeout, OSError):
            pass

    _STATIC_CACHE = {}
    _STATIC_CACHE_LOCK = threading.Lock()

    def send_gzip_static(self, file_path, content_type, cache_control="no-cache", head_only=False):
        try:
            st = os.stat(file_path)
            sig = (st.st_mtime_ns, st.st_size)
            with self._STATIC_CACHE_LOCK:
                entry = self._STATIC_CACHE.get(file_path)
                if entry is None or entry[0] != sig:
                    with open(file_path, "rb") as f:
                        raw = f.read()
                    etag = f'W/"{st.st_mtime_ns:x}-{st.st_size:x}"'
                    gz = gzip.compress(raw, compresslevel=6) if len(raw) > 512 else None
                    entry = (sig, etag, raw, gz)
                    self._STATIC_CACHE[file_path] = entry
            _, etag, raw, gz = entry
            inm = (self.headers.get("If-None-Match") or "").strip()
            inm_tags = [t.strip() for t in inm.split(",")] if inm else []
            etag_strong = etag[2:] if etag.startswith("W/") else etag
            inm_strong = [(t[2:] if t.startswith("W/") else t) for t in inm_tags]
            if inm == "*" or etag in inm_tags or etag_strong in inm_strong:
                self.send_response(304)
                self.send_header("ETag", etag)
                self.send_header("Cache-Control", cache_control)
                self.end_headers()
                return
            ae = (self.headers.get("Accept-Encoding") or "").lower()
            use_gz = "gzip" in ae and gz is not None
            body = gz if use_gz else raw
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("ETag", etag)
            if use_gz:
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Vary", "Accept-Encoding, Host" if content_type.startswith("text/html") else "Accept-Encoding")
            elif content_type.startswith("text/html"):
                self.send_header("Vary", "Host")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", cache_control)
            self.end_headers()
            if not head_only:
                self.wfile.write(body)
        except FileNotFoundError:
            self.send_error(404, "Not Found")
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, socket.timeout, OSError):
            pass

    def send_gzip_html(self, file_path, head_only=False):
        self.send_gzip_static(file_path, "text/html; charset=utf-8", "no-cache", head_only=head_only)

    def list_directory(self, path):
        self.send_error(403, "Directory listing disabled")
        return None

    def read_json_body(self, max_bytes=16384):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > max_bytes:
            return None
        raw = self.rfile.read(length)
        return json.loads(raw.decode("utf-8"))

    def read_json_dict(self, max_bytes=16384):
        data = self.read_json_body(max_bytes=max_bytes)
        if not isinstance(data, dict):
            raise ValueError("JSON body must be an object within size limit")
        return data

    def _is_blocked_http_path(self, parsed_path):
        decoded = unquote(str(parsed_path or "")).replace("\\", "/")
        norm = posixpath.normpath(decoded)
        clean_path = norm.lstrip("/").lower()
        basename = posixpath.basename(norm.rstrip("/")).lower()
        blocked_lower = {f.lower() for f in BLOCKED_HTTP_FILES}
        if ".." in decoded or "/." in decoded or norm.startswith("/."):
            return True
        return (
            basename in blocked_lower
            or basename in ("package.json", "package-lock.json", "capacitor.config.json", "keystore.properties", ".env")
            or basename.startswith(".")
            or basename.endswith((".tmp", ".py", ".pyw", ".db", ".db-wal", ".db-shm", ".keystore", ".jks", ".aab", ".apk", ".zip", ".log", ".bat", ".sh"))
            or clean_path.startswith((
                "tests/", "android/", "dist/", "node_modules/", "scripts/", "downloads/",
                "backups/", "docs/", "store_assets/", "__pycache__/", "sdk/", ".git/", ".github/",
            ))
        )

    def _get_cookie(self, cookie_name):
        raw = self.headers.get("Cookie") or ""
        if not raw:
            return ""
        for part in raw.split(";"):
            k, sep, v = part.strip().partition("=")
            if sep and k.strip() == cookie_name:
                return v.strip()
        return ""

    def _get_request_session_token(self, payload=None):
        hdr = (self.headers.get("X-Session-Token") or "").strip()
        if hdr:
            return hdr
        if isinstance(payload, dict):
            tok = str(payload.get("sessionToken") or "").strip()
            if tok:
                return tok
        return self._get_cookie("arena_session")

    def _authenticate_account_locked(self, profiles, payload, name_field="name"):
        """Authenticate via Session Token (preferred) OR legacy/new passphrase with PBKDF2 & lockout guard.
        Returns (ok, status_code, error_msg, user_key, prof).
        """
        raw_tok = self._get_request_session_token(payload)
        if raw_tok:
            tok_user = DB.lookup_session(hash_session_token(raw_tok))
            if tok_user and tok_user in profiles:
                req_name = str((payload or {}).get(name_field, "")).strip().lower()
                if not req_name or req_name == tok_user:
                    return True, 200, "", tok_user, profiles[tok_user]
            return False, 401, "登录会话已过期，请重新登录", "", None

        raw_name = str((payload or {}).get(name_field, "")).strip()[:16]
        pin = str((payload or {}).get("pin", "")).strip()
        if not raw_name or not is_valid_passphrase(pin):
            return False, 401, "请先使用「昵称 + 4~16 位口令」登录", "", None

        key = raw_name.lower()
        locked, wait_sec = check_account_lockout_locked(key)
        if locked:
            return False, 429, f"口令错误次数过多，该账号已临时锁定（请 {max(1, wait_sec // 60)} 分钟后再试）", key, None

        prof = profiles.get(key)
        if not prof:
            return False, 403, "账号不存在或口令校验失败", key, None

        ok, needs_upgrade = verify_profile_pin(prof, pin)
        if not ok:
            record_auth_failure_locked(key, self.get_client_ip())
            return False, 403, "账号口令校验失败，请重新登录", key, None

        clear_auth_failures_locked(key)
        if needs_upgrade:
            new_salt = secrets.token_hex(12)
            prof["salt"] = new_salt
            prof["pinHash"] = hash_pin(pin, new_salt)
            profiles[key] = prof
            save_json(PROFILE_FILE, profiles)
        return True, 200, "", key, prof

    def _serve_apk_download(self, head_only=False):
        if not os.path.isfile(APK_LATEST_FILE):
            self.send_error(404, "Android APK release not published yet")
            return
        try:
            st = os.stat(APK_LATEST_FILE)
            etag = f'W/"{st.st_size:x}-{st.st_mtime_ns:x}"'
            inm = (self.headers.get("If-None-Match") or "").strip()
            inm_tags = [t.strip() for t in inm.split(",")] if inm else []
            etag_strong = etag[2:] if etag.startswith("W/") else etag
            inm_strong = [(t[2:] if t.startswith("W/") else t) for t in inm_tags]
            if inm == "*" or etag in inm_tags or etag_strong in inm_strong:
                self.send_response(304)
                self.send_header("ETag", etag)
                self.send_header("Cache-Control", "no-cache")
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Content-Type", "application/vnd.android.package-archive")
            self.send_header("Content-Disposition", 'attachment; filename="2048-Arena-latest.apk"')
            self.send_header("Content-Length", str(st.st_size))
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            if not head_only:
                with open(APK_LATEST_FILE, "rb") as f:
                    while True:
                        chunk = f.read(65536)
                        if not chunk:
                            break
                        self.wfile.write(chunk)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, socket.timeout, OSError):
            pass

    def _serve_static_or_guard(self, parsed, head_only=False):
        if parsed.path == "/downloads/2048-Arena-latest.apk":
            self._serve_apk_download(head_only=head_only)
            return True
        if parsed.path in ("/", "/index.html"):
            req_host = (self.headers.get("Host") or "").split(":")[0].lower()
            if parsed.path == "/" and req_host in SUBDOMAIN_PAGE_MAP:
                sub_file = os.path.join(BASE_DIR, SUBDOMAIN_PAGE_MAP[req_host])
                if os.path.isfile(sub_file):
                    self.send_gzip_html(sub_file, head_only=head_only)
                    return True
            self.send_gzip_html(os.path.join(BASE_DIR, "index.html"), head_only=head_only)
            return True
        if parsed.path in CLEAN_PATH_PAGE_MAP:
            pg_file = os.path.join(BASE_DIR, CLEAN_PATH_PAGE_MAP[parsed.path])
            if os.path.isfile(pg_file):
                self.send_gzip_html(pg_file, head_only=head_only)
                return True
        if parsed.path.startswith("/mode/") and re.fullmatch(r"/mode/[a-zA-Z0-9_-]{1,40}", parsed.path):
            mode_file = os.path.join(BASE_DIR, "mode.html")
            if os.path.isfile(mode_file):
                self.send_gzip_html(mode_file, head_only=head_only)
                return True
        if parsed.path in ("/embed", "/embed.html"):
            emb_path = os.path.join(BASE_DIR, "embed.html")
            if os.path.isfile(emb_path):
                self.send_gzip_html(emb_path, head_only=head_only)
                return True
        if parsed.path == "/favicon.ico":
            fav_path = os.path.join(BASE_DIR, "icon-192.png")
            if os.path.isfile(fav_path):
                self.send_gzip_static(fav_path, "image/png", "public, max-age=86400", head_only=head_only)
                return True
        if parsed.path in ("/admin", "/admin.html"):
            admin_path = os.path.join(BASE_DIR, "admin.html")
            if os.path.exists(admin_path):
                self.send_gzip_html(admin_path, head_only=head_only)
            else:
                self.send_error(404, "Admin dashboard not found")
            return True
        if parsed.path in ("/privacy", "/privacy.html"):
            p_path = os.path.join(BASE_DIR, "privacy.html")
            if os.path.isfile(p_path):
                self.send_gzip_html(p_path, head_only=head_only)
                return True
        if parsed.path in ("/terms", "/terms.html"):
            t_path = os.path.join(BASE_DIR, "terms.html")
            if os.path.isfile(t_path):
                self.send_gzip_html(t_path, head_only=head_only)
                return True
        if parsed.path in ("/license", "/license.html"):
            lic_html = os.path.join(BASE_DIR, "license.html")
            if os.path.isfile(lic_html):
                self.send_gzip_html(lic_html, head_only=head_only)
                return True
        if parsed.path == "/LICENSE":
            lic_path = os.path.join(BASE_DIR, "LICENSE")
            if os.path.isfile(lic_path):
                self.send_gzip_static(lic_path, "text/plain; charset=utf-8", "public, max-age=86400", head_only=head_only)
                return True
        if parsed.path.startswith("/css/") and parsed.path.endswith(".css"):
            css_name = os.path.basename(parsed.path)
            css_path = os.path.join(BASE_DIR, "css", css_name)
            if os.path.isfile(css_path) and parsed.path == f"/css/{css_name}":
                cc = "public, max-age=31536000, immutable" if "v=" in parsed.query else "no-cache"
                self.send_gzip_static(css_path, "text/css; charset=utf-8", cc, head_only=head_only)
                return True
        if parsed.path.startswith("/assets/art/") and parsed.path.endswith(".jpg"):
            art_name = os.path.basename(parsed.path)
            if re.match(r"^[a-z0-9_-]+\.jpg$", art_name):
                art_path = os.path.join(BASE_DIR, "assets", "art", art_name)
                if os.path.isfile(art_path) and parsed.path == f"/assets/art/{art_name}":
                    self.send_gzip_static(art_path, "image/jpeg", "public, max-age=31536000, immutable", head_only=head_only)
                    return True
        if parsed.path.startswith("/assets/icons/") and parsed.path.endswith(".svg"):
            m_ic = re.match(r"^/assets/icons/(modes|relics|bosses|achievements)/([a-z0-9_-]+\.svg)$", parsed.path)
            if m_ic:
                ic_path = os.path.join(BASE_DIR, "assets", "icons", m_ic.group(1), m_ic.group(2))
                if os.path.isfile(ic_path):
                    self.send_gzip_static(ic_path, "image/svg+xml; charset=utf-8", "public, max-age=31536000, immutable", head_only=head_only)
                    return True
        if parsed.path.startswith("/assets/wallpapers/") and parsed.path.endswith(".svg"):
            wp_name = os.path.basename(parsed.path)
            if re.match(r"^[a-z0-9_-]+\.svg$", wp_name):
                wp_path = os.path.join(BASE_DIR, "assets", "wallpapers", wp_name)
                if os.path.isfile(wp_path) and parsed.path == f"/assets/wallpapers/{wp_name}":
                    self.send_gzip_static(wp_path, "image/svg+xml; charset=utf-8", "public, max-age=31536000, immutable", head_only=head_only)
                    return True
        if parsed.path.startswith("/js/locales/") and parsed.path.endswith(".json"):
            loc_name = os.path.basename(parsed.path)
            if re.match(r"^[a-z]{2}(?:-[A-Z]{2})?\.json$", loc_name):
                loc_path = os.path.join(BASE_DIR, "js", "locales", loc_name)
                if os.path.isfile(loc_path) and parsed.path == f"/js/locales/{loc_name}":
                    cc = "public, max-age=31536000, immutable" if "v=" in parsed.query else "public, max-age=3600"
                    self.send_gzip_static(loc_path, "application/json; charset=utf-8", cc, head_only=head_only)
                    return True
        if parsed.path.startswith("/js/") and parsed.path.endswith(".js"):
            js_name = os.path.basename(parsed.path)
            js_path = os.path.join(BASE_DIR, "js", js_name)
            if os.path.isfile(js_path) and parsed.path == f"/js/{js_name}":
                cc = "public, max-age=31536000, immutable" if "v=" in parsed.query else "no-cache"
                self.send_gzip_static(js_path, "application/javascript; charset=utf-8", cc, head_only=head_only)
                return True
        if parsed.path == "/sw.js":
            sw_path = os.path.join(BASE_DIR, "sw.js")
            if os.path.isfile(sw_path):
                self.send_gzip_static(sw_path, "application/javascript; charset=utf-8", "no-cache", head_only=head_only)
                return True
        if parsed.path == "/robots.txt":
            rb_path = os.path.join(BASE_DIR, "robots.txt")
            if os.path.isfile(rb_path):
                self.send_gzip_static(rb_path, "text/plain; charset=utf-8", "public, max-age=3600", head_only=head_only)
                return True
        if parsed.path == "/sitemap.xml":
            sm_path = os.path.join(BASE_DIR, "sitemap.xml")
            if os.path.isfile(sm_path):
                self.send_gzip_static(sm_path, "application/xml; charset=utf-8", "public, max-age=3600", head_only=head_only)
                return True
        if parsed.path == "/manifest.json":
            mf_path = os.path.join(BASE_DIR, "manifest.json")
            if os.path.isfile(mf_path):
                self.send_gzip_static(mf_path, "application/manifest+json; charset=utf-8", "public, max-age=3600", head_only=head_only)
                return True
        if parsed.path in ("/icon-192.png", "/icon-512.png"):
            png_path = os.path.join(BASE_DIR, parsed.path.lstrip("/"))
            if os.path.isfile(png_path):
                self.send_gzip_static(png_path, "image/png", "public, max-age=86400", head_only=head_only)
                return True
        if parsed.path == "/wechat-tip.jpg":
            qr_path = os.path.join(BASE_DIR, "wechat-tip.jpg")
            if os.path.isfile(qr_path):
                self.send_gzip_static(qr_path, "image/jpeg", "public, max-age=86400", head_only=head_only)
                return True
        if parsed.path.startswith("/wasm/") and parsed.path.endswith(".wasm"):
            w_name = os.path.basename(unquote(parsed.path))
            w_path = os.path.realpath(os.path.join(BASE_DIR, "wasm", w_name))
            w_root = os.path.realpath(os.path.join(BASE_DIR, "wasm"))
            if w_path.startswith(w_root + os.sep) and os.path.isfile(w_path) and parsed.path == f"/wasm/{w_name}":
                self.send_gzip_static(w_path, "application/wasm", "public, max-age=86400", head_only=head_only)
                return True
        if parsed.path.startswith("/models/") and (parsed.path.endswith(".ntbin.gz") or parsed.path.endswith(".json") or parsed.path.endswith(".bin")):
            m_name = os.path.basename(unquote(parsed.path))
            m_path = os.path.realpath(os.path.join(BASE_DIR, "models", m_name))
            m_root = os.path.realpath(os.path.join(BASE_DIR, "models"))
            if m_path.startswith(m_root + os.sep) and os.path.isfile(m_path) and parsed.path == f"/models/{m_name}":
                ctype = "application/json; charset=utf-8" if m_name.endswith(".json") else "application/octet-stream"
                self.send_gzip_static(m_path, ctype, "public, max-age=86400", head_only=head_only)
                return True
        if parsed.path == "/version.json":
            v_path = os.path.join(BASE_DIR, "version.json")
            if os.path.isfile(v_path):
                self.send_gzip_static(v_path, "application/json; charset=utf-8", "no-cache", head_only=head_only)
                return True
        if parsed.path == "/icon.svg":
            ic_path = os.path.join(BASE_DIR, "icon.svg")
            if os.path.isfile(ic_path):
                self.send_gzip_static(ic_path, "image/svg+xml", "public, max-age=86400", head_only=head_only)
                return True
        if self._is_blocked_http_path(parsed.path):
            self.send_error(403, "Forbidden")
            return True
        # Strict allowlist: reject directory browsing & unknown static paths instead of falling back to SimpleHTTPRequestHandler!
        decoded_p = unquote(parsed.path or "")
        if decoded_p.endswith("/"):
            self.send_error(403, "Directory listing disabled")
            return True
        self.send_error(404, "Not Found")
        return True

    @staticmethod
    def _normalize_api_path(raw_path):
        if raw_path.startswith("/api/v1/"):
            return "/api/" + raw_path[8:]
        return raw_path

    def do_OPTIONS(self):
        parsed = urlparse(self.path)
        npath = self._normalize_api_path(parsed.path)
        if npath.startswith("/api/") and self._get_trusted_cors_origin():
            self.send_response(204)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        self.send_error(403, "Forbidden")

    def do_HEAD(self):
        parsed = urlparse(self.path)
        npath = self._normalize_api_path(parsed.path)
        if npath == "/api/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return
        if npath.startswith("/api/"):
            self.send_response(405)
            self.send_header("Allow", "GET, POST")
            self.end_headers()
            return
        if self._serve_static_or_guard(parsed, head_only=True):
            return
        self.send_error(404, "Not Found")

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/v1/"):
            parsed = parsed._replace(path="/api/" + parsed.path[8:])
        if parsed.path == "/api/health":
            db_ok = DB.ping()
            status_code = 200 if db_ok else 503
            self.send_json(status_code, {
                "ok": db_ok,
                "version": APP_VERSION,
                "versionName": APP_VERSION_NAME,
                "codename": APP_CODENAME,
                "build": APP_VERSION_CODE,
                "fullVersion": APP_BUILD_LABEL,
                "domain": "2048arena.app",
                "subdomains": list(SUBDOMAIN_PAGE_MAP.keys()),
                "sqlite": "ok" if db_ok else "error",
                "liveBots": BOT_ARENA.count(),
                "uptimeSec": int(time.time() - STARTED_AT),
            })
            return

        if parsed.path == "/api/auth/whoami":
            raw_tok = self._get_request_session_token()
            if raw_tok:
                tok_user = DB.lookup_session(hash_session_token(raw_tok))
                if tok_user:
                    with LOCK:
                        profiles = load_json(PROFILE_FILE, {})
                        prof = profiles.get(tok_user) if isinstance(profiles, dict) else None
                    if isinstance(prof, dict):
                        self.send_json(200, {
                            "ok": True,
                            "signedIn": True,
                            "userKey": tok_user,
                            "name": prof.get("name") or tok_user,
                            "avatarId": prof.get("avatar") or prof.get("avatarId") or "tile2048",
                        })
                        return
            self.send_json(200, {"ok": True, "signedIn": False, "userKey": "", "name": "", "avatarId": ""})
            return

        if parsed.path == "/api/app/version":
            self.send_json(200, get_app_release_info())
            return

        if parsed.path == "/api/leaderboard":
            qs = parse_qs(parsed.query)
            board = (qs.get("board", ["normal"])[0] or "normal").strip()
            if board == "daily":
                today_key = datetime.datetime.now().strftime("%Y-%m-%d")
                req_day = (qs.get("day", [""])[0] or "").strip()
                day_key = req_day if re.fullmatch(r"\d{4}-\d{2}-\d{2}", req_day) else today_key
                with LOCK:
                    daily_map = load_json(LB_DAILY_FILE, {})
                    if not isinstance(daily_map, dict):
                        daily_map = {}
                    entries = daily_map.get(day_key, [])
                    if not isinstance(entries, list):
                        entries = []
                    avail = sorted(set(list(daily_map.keys()) + [today_key]), reverse=True)[:30]
                self.send_json(200, {
                    "ok": True,
                    "mode": "online",
                    "board": "daily",
                    "dayKey": day_key,
                    "todayKey": today_key,
                    "availableDays": avail,
                    "entries": entries,
                })
                return
            if board == "weekly":
                iso = datetime.datetime.now().isocalendar()
                cur_week = f"{iso[0]}-W{iso[1]:02d}"
                req_week = (qs.get("week", [""])[0] or "").strip()[:10]
                week_key = req_week if re.fullmatch(r"\d{4}-W\d{2}", req_week) else cur_week
                with LOCK:
                    wk_map = load_json(LB_WEEKLY_FILE, {})
                    if not isinstance(wk_map, dict):
                        wk_map = {}
                    entries = wk_map.get(week_key, [])
                    if not isinstance(entries, list):
                        entries = []
                    avail = sorted(set(list(wk_map.keys()) + [cur_week]), reverse=True)[:12]
                self.send_json(200, {
                    "ok": True,
                    "mode": "online",
                    "board": "weekly",
                    "weekKey": week_key,
                    "currentWeek": cur_week,
                    "availableWeeks": avail,
                    "entries": entries,
                })
                return
            if board == "monthly":
                cur_month = datetime.datetime.now().strftime("%Y-%m")
                req_month = (qs.get("month", [""])[0] or "").strip()[:7]
                m_key = req_month if re.fullmatch(r"\d{4}-\d{2}", req_month) else cur_month
                mk = (qs.get("modeKey", ["normal"])[0] or "normal").strip().lower()[:24]
                try:
                    bsz = max(3, min(6, int((qs.get("size", ["4"])[0] or "4"))))
                except ValueError:
                    bsz = 4
                entries = DB.get_mode_leaderboard(scope=f"monthly:{m_key}", mode_key=mk, board_size=bsz, limit=50)
                self.send_json(200, {
                    "ok": True, "mode": "online", "board": "monthly", "monthKey": m_key, "modeKey": mk, "boardSize": bsz, "entries": entries
                })
                return
            if board == "mode":
                mk = (qs.get("modeKey", ["normal"])[0] or "normal").strip().lower()[:24]
                try:
                    bsz = max(3, min(6, int((qs.get("size", ["4"])[0] or "4"))))
                except ValueError:
                    bsz = 4
                entries = DB.get_mode_leaderboard(scope="alltime", mode_key=mk, board_size=bsz, limit=50)
                self.send_json(200, {
                    "ok": True, "mode": "online", "board": "mode", "modeKey": mk, "boardSize": bsz, "entries": entries
                })
                return
            target_file = LB_SPEEDDEATH_FILE if board == "speeddeath" else (LB_BLITZ_FILE if board == "blitz" else LB_FILE)
            with LOCK:
                entries = load_json(target_file, [])
                if not isinstance(entries, list):
                    entries = []
            self.send_json(200, {"ok": True, "mode": "online", "board": board, "entries": entries})
            return

        if parsed.path == "/api/live/rooms":
            self.handle_live_rooms_get()
            return

        if parsed.path == "/api/live/room":
            qs = parse_qs(parsed.query)
            room_id = (qs.get("roomId", [""])[0] or "").strip()[:32]
            viewer_id = (qs.get("viewerId", [""])[0] or "").strip()[:32]
            self.handle_live_room_get(room_id, viewer_id)
            return

        if parsed.path == "/api/support/messages":
            qs = parse_qs(parsed.query)
            sid = (qs.get("sessionId", [""])[0] or "").strip()[:24]
            self.handle_support_messages_get(sid)
            return

        if parsed.path == "/api/avatars":
            self.handle_avatars_get()
            return

        if parsed.path == "/api/profile/public":
            qs = parse_qs(parsed.query)
            req_name = (qs.get("name", [""])[0] or "").strip()[:16]
            self.handle_profile_public_get(req_name)
            return

        if parsed.path == "/api/players/search":
            qs = parse_qs(parsed.query)
            q = (qs.get("q", [""])[0] or "").strip()[:16]
            self.handle_players_search_get(q)
            return

        if parsed.path == "/api/workshop":
            qs = parse_qs(parsed.query)
            sort_by = (qs.get("sort", ["new"])[0] or "new").strip().lower()
            cat = (qs.get("category", [""])[0] or "").strip().lower()
            tag = (qs.get("tag", [""])[0] or "").strip()
            author = (qs.get("author", [""])[0] or "").strip()
            bm_only = (qs.get("bookmarked", ["0"])[0] or "0").strip() in ("1", "true")
            lvl_id = (qs.get("id", [""])[0] or "").strip()[:32]
            raw_tok = self._get_request_session_token()
            viewer_key = DB.lookup_session(hash_session_token(raw_tok)) if raw_tok else ""
            bm_ids = DB.list_user_bookmark_ids(viewer_key) if viewer_key else []
            levels = DB.list_workshop_levels(
                60, sort=sort_by, category=cat, tag=tag, author=author,
                bookmarked_by=(viewer_key if bm_only and viewer_key else ""),
            )
            extra = {"ok": True, "levels": levels, "bookmarkedIds": bm_ids}
            if lvl_id:
                extra["reviews"] = DB.list_workshop_reviews(lvl_id)
            self.send_json(200, extra)
            return

        if parsed.path == "/api/records":
            qs = parse_qs(parsed.query)
            mk = (qs.get("modeKey", [""])[0] or "").strip().lower()[:24]
            try:
                bsz = int((qs.get("size", ["0"])[0] or "0"))
            except ValueError:
                bsz = 0
            self.send_json(200, {"ok": True, **DB.get_world_records(mode_key=mk, board_size=bsz)})
            return

        if parsed.path == "/api/seasons":
            self.handle_seasons_get()
            return

        if parsed.path == "/api/tournaments":
            qs = parse_qs(parsed.query)
            tid = (qs.get("id", [""])[0] or "").strip()[:32]
            code = (qs.get("code", [""])[0] or "").strip()[:16]
            if tid or code:
                t = DB.get_tournament(tournament_id=tid, invite_code=code)
                if not t:
                    self.send_json(404, {"ok": False, "error": "未找到对应赛事或邀请码无效"})
                    return
                self.send_json(200, {"ok": True, "tournament": t})
            else:
                self.send_json(200, {"ok": True, "tournaments": DB.list_tournaments(24)})
            return

        if parsed.path == "/api/clubs":
            qs = parse_qs(parsed.query)
            cid = (qs.get("id", [""])[0] or "").strip()[:32]
            code = (qs.get("code", [""])[0] or "").strip()[:16]
            raw_tok = self._get_request_session_token()
            viewer_key = DB.lookup_session(hash_session_token(raw_tok)) if raw_tok else ""
            if cid or code:
                c = DB.get_club(club_id=cid, invite_code=code)
                if not c:
                    self.send_json(404, {"ok": False, "error": "未找到对应俱乐部"})
                    return
                self.send_json(200, {"ok": True, "club": c})
            else:
                self.send_json(200, {"ok": True, "clubs": DB.list_clubs(user_key=viewer_key, limit=30)})
            return

        if parsed.path == "/api/social/creator":
            qs = parse_qs(parsed.query)
            req_name = (qs.get("name", [""])[0] or "").strip()[:16]
            self.handle_creator_profile_get(req_name)
            return

        if parsed.path == "/api/profile/compare":
            qs = parse_qs(parsed.query)
            a_name = (qs.get("a", [""])[0] or "").strip()[:16]
            b_name = (qs.get("b", [""])[0] or "").strip()[:16]
            self.handle_profile_compare_get(a_name, b_name)
            return

        if parsed.path == "/api/ai/experiments":
            qs = parse_qs(parsed.query)
            eid = (qs.get("id", [""])[0] or "").strip()[:32]
            if eid:
                exp = DB.get_ai_experiment(eid)
                if not exp:
                    self.send_json(404, {"ok": False, "error": "实验记录不存在"})
                    return
                self.send_json(200, {"ok": True, "experiment": exp})
            else:
                self.send_json(200, {"ok": True, "experiments": DB.list_ai_experiments(25)})
            return

        if parsed.path == "/api/plaza":
            self.handle_plaza_get(parsed)
            return

        if parsed.path == "/api/pvp/rankings":
            self.handle_pvp_rankings_get()
            return

        if parsed.path == "/api/saves/cloud":
            self.handle_cloud_saves_get()
            return

        if parsed.path == "/api/community/config":
            self.handle_community_config_get()
            return

        if parsed.path == "/api/auth/providers":
            self.handle_auth_providers_get()
            return

        if parsed.path == "/api/auth/identities":
            self.handle_auth_identities_get()
            return

        if parsed.path == "/api/admin/analytics":
            self.handle_admin_analytics_get(parsed)
            return

        if parsed.path == "/api/admin/moderation":
            self.handle_admin_moderation_get(parsed)
            return

        if parsed.path == "/api/admin/reports":
            self.handle_admin_reports_get(parsed)
            return

        if parsed.path == "/api/admin/support":
            self.handle_admin_support_get(parsed)
            return

        if parsed.path == "/api/admin/issues":
            self.handle_admin_issues_get(parsed)
            return

        if parsed.path == "/api/admin/health":
            self.handle_admin_health_get(parsed)
            return

        if parsed.path == "/api/replay/verified":
            qs = parse_qs(parsed.query)
            rid = (qs.get("id", [""])[0] or "").strip()[:32]
            rep = DB.get_verified_replay(rid)
            if not rep:
                self.send_json(404, {"ok": False, "error": "未找到该回放记录"})
                return
            self.send_json(200, {"ok": True, "replay": rep})
            return

        if parsed.path == "/api/glicko/leaderboard":
            self.send_json(200, {"ok": True, "ratings": DB.list_glicko_leaderboard(50)})
            return

        if parsed.path == "/api/glicko/player":
            qs = parse_qs(parsed.query)
            nm = (qs.get("name", [""])[0] or "").strip()[:24]
            self.send_json(200, {"ok": True, "glicko": DB.get_glicko_rating(nm.lower(), nm)})
            return

        if parsed.path == "/api/series":
            qs = parse_qs(parsed.query)
            sid = (qs.get("id", [""])[0] or "").strip()[:32]
            ser = DB.get_series_match(sid)
            if not ser:
                self.send_json(404, {"ok": False, "error": "系列赛不存在"})
                return
            self.send_json(200, {"ok": True, "series": ser})
            return

        if parsed.path == "/api/clubs/applications":
            self.handle_club_applications_get(parsed)
            return

        if parsed.path == "/api/clubs/announcements":
            qs = parse_qs(parsed.query)
            cid = (qs.get("clubId", [""])[0] or "").strip()[:32]
            self.send_json(200, {"ok": True, "announcements": DB.list_club_announcements(cid)})
            return

        if parsed.path == "/api/seed/leaderboard":
            qs = parse_qs(parsed.query)
            sd = (qs.get("seed", [""])[0] or "").strip()[:120]
            mk = (qs.get("modeKey", ["normal"])[0] or "normal").strip()[:24]
            self.send_json(200, {"ok": True, "seed": sd, "modeKey": mk, "entries": DB.get_seed_leaderboard(sd, mk)})
            return

        if parsed.path == "/api/community/items":
            qs = parse_qs(parsed.query)
            kind = (qs.get("kind", ["all"])[0] or "all").strip()
            q = (qs.get("q", [""])[0] or "").strip()[:48]
            sort_by = (qs.get("sort", ["new"])[0] or "new").strip()
            try:
                page = int((qs.get("page", ["1"])[0] or "1"))
                ps = int((qs.get("pageSize", ["24"])[0] or "24"))
            except ValueError:
                page, ps = 1, 24
            self.send_json(200, {"ok": True, **DB.list_community_items(kind=kind, query=q, sort=sort_by, page=page, page_size=ps)})
            return

        if parsed.path == "/api/community/item":
            qs = parse_qs(parsed.query)
            iid = (qs.get("id", [""])[0] or "").strip()[:32]
            it = DB.get_community_item(iid)
            if not it:
                self.send_json(404, {"ok": False, "error": "社区内容不存在"})
                return
            self.send_json(200, {"ok": True, "item": it})
            return

        if parsed.path == "/api/admin/migrations":
            if not self._is_admin_authed(parsed):
                self.send_json(401, {"ok": False, "error": "Unauthorized"})
                return
            self.send_json(200, {"ok": True, "migrations": DB.get_schema_migrations()})
            return

        if parsed.path == "/api/admin/anomalies":
            if not self._is_admin_authed(parsed):
                self.send_json(401, {"ok": False, "error": "Unauthorized"})
                return
            qs = parse_qs(parsed.query)
            st = (qs.get("status", ["flagged"])[0] or "flagged").strip()
            self.send_json(200, {"ok": True, "anomalies": DB.list_anomaly_audits(status=st)})
            return

        if parsed.path == "/api/feature-flags":
            self.send_json(200, {"ok": True, "flags": DB.get_feature_flags()})
            return

        if parsed.path == "/api/glicko/history":
            qs = parse_qs(parsed.query)
            nm = (qs.get("name", [""])[0] or "").strip()[:24]
            self.send_json(200, {"ok": True, "name": nm, "history": DB.get_glicko_history(nm.lower())})
            return

        if parsed.path == "/api/glicko/profile":
            qs = parse_qs(parsed.query)
            nm = (qs.get("name", [""])[0] or "").strip()[:24]
            rs = (qs.get("ruleset", ["classic_4x4"])[0] or "classic_4x4").strip()
            self.send_json(200, {"ok": True, "profile": DB.get_glicko_profile_full(nm.lower(), rs)})
            return

        if parsed.path == "/api/expedition/leaderboard":
            qs = parse_qs(parsed.query)
            md = (qs.get("mode", ["standard"])[0] or "standard").strip()
            try:
                asc = int((qs.get("ascension", ["-1"])[0] or "-1").strip())
            except ValueError:
                asc = -1
            self.send_json(200, {"ok": True, "mode": md, "entries": DB.list_expedition_leaderboard(mode=md, ascension=asc)})
            return

        if parsed.path == "/api/workshop/v3/rules":
            qs = parse_qs(parsed.query)
            q = (qs.get("q", [""])[0] or "").strip()
            self.send_json(200, {"ok": True, "rules": DB.list_workshop_rules_v3(query=q)})
            return

        if parsed.path == "/api/ai/tournaments":
            self.send_json(200, {"ok": True, "tournaments": DB.list_ai_tournament_records(), "humanLeaderboardIsolated": True})
            return

        if parsed.path == "/api/profile/public_v3":
            qs = parse_qs(parsed.query)
            nm = (qs.get("name", [""])[0] or "").strip()[:24]
            vk = self._require_authed_user_key() or ""
            res = DB.get_public_profile_v3(nm.lower(), viewer_key=vk)
            self.send_json(200 if res.get("ok") else 403, res)
            return

        # --- Strategic Horizons v4.0 GET Routes ---
        if parsed.path == "/api/v4/nexus/leaderboard":
            qs = parse_qs(parsed.query)
            pr = (qs.get("preset", ["all"])[0] or "all").strip()
            self.send_json(200, {"ok": True, "entries": DB.list_nexus_leaderboard_v4(preset_id=pr)})
            return

        if parsed.path == "/api/v4/tactics/match":
            qs = parse_qs(parsed.query)
            mid = (qs.get("id", [""])[0] or qs.get("code", [""])[0] or "").strip()
            m = DB.get_tactics_match_v4(mid)
            if not m:
                self.send_json(404, {"ok": False, "error": "Match not found"})
                return
            self.send_json(200, {"ok": True, "match": m})
            return

        if parsed.path == "/api/v4/tournaments":
            self.send_json(200, {"ok": True, "tournaments": DB.list_tournaments_v4()})
            return

        if parsed.path == "/api/v4/spectator/view":
            qs = parse_qs(parsed.query)
            mid = (qs.get("matchId", [""])[0] or "").strip()
            now_ov = qs.get("nowMs", [None])[0]
            try:
                now_ms = int(now_ov) if now_ov is not None else None
            except ValueError:
                now_ms = None
            res = DB.get_spectator_view_v4(mid, now_ms_override=now_ms)
            self.send_json(200 if res.get("ok") else 404, res)
            return

        if parsed.path == "/api/v4/clubs/challenges":
            qs = parse_qs(parsed.query)
            cid = (qs.get("clubId", [""])[0] or "").strip()
            self.send_json(200, {"ok": True, "challenges": DB.list_club_challenges_v4(club_id=cid)})
            return

        if parsed.path == "/api/v4/foundry/puzzles":
            qs = parse_qs(parsed.query)
            arch = (qs.get("archetype", ["all"])[0] or "all").strip()
            self.send_json(200, {"ok": True, "puzzles": DB.list_foundry_puzzles_v4(archetype=arch)})
            return

        if parsed.path in ("/api/v4/arl/rules", "/api/v4/arl/list"):
            self.send_json(200, {"ok": True, "rules": DB.list_arl_rules_v4()})
            return

        if parsed.path == "/api/v4/models":
            self.send_json(200, {"ok": True, "models": DB.list_ai_models_v4()})
            return

        if parsed.path == "/api/v4/fairness/report":
            qs = parse_qs(parsed.query)
            md = (qs.get("mode", ["tactics"])[0] or "tactics").strip()
            self.send_json(200, {"ok": True, "report": DB.get_fairness_report_v4(mode=md)})
            return

        if parsed.path == "/api/challenges":
            qs = parse_qs(parsed.query)
            cd = (qs.get("code", [""])[0] or "").strip().upper()[:16]
            if cd:
                ch = DB.get_async_challenge(code=cd)
                if not ch:
                    self.send_json(404, {"ok": False, "error": "Challenge not found"})
                    return
                self.send_json(200, {"ok": True, "challenge": ch})
                return
            usr = (qs.get("user", [""])[0] or "").strip().lower()[:32]
            self.send_json(200, {"ok": True, "challenges": DB.list_async_challenges(user_key=usr)})
            return

        if parsed.path == "/api/cups":
            qs = parse_qs(parsed.query)
            st = (qs.get("status", ["all"])[0] or "all").strip()
            self.send_json(200, {"ok": True, "cups": DB.list_cups(status=st)})
            return

        if parsed.path == "/api/puzzlerush/leaderboard":
            qs = parse_qs(parsed.query)
            var = (qs.get("variant", ["timed_3m"])[0] or "timed_3m").strip()
            self.send_json(200, {"ok": True, "variant": var, "entries": DB.list_puzzle_rush_leaderboard(variant=var)})
            return

        if parsed.path == "/api/notifications":
            uk = self._require_authed_user_key()
            if not uk:
                self.send_json(401, {"ok": False, "error": "请先登录"})
                return
            self.send_json(200, {"ok": True, **DB.list_notifications(uk)})
            return

        if parsed.path == "/api/profile/privacy":
            uk = self._require_authed_user_key()
            if not uk:
                self.send_json(401, {"ok": False, "error": "请先登录"})
                return
            self.send_json(200, {"ok": True, "privacy": DB.get_user_privacy(uk)})
            return

        if parsed.path == "/api/auth/sessions":
            uk = self._require_authed_user_key()
            if not uk:
                self.send_json(401, {"ok": False, "error": "请先登录"})
                return
            raw_tok = self._get_request_session_token(None)
            cur_h = hash_session_token(raw_tok) if raw_tok else ""
            self.send_json(200, {"ok": True, "sessions": DB.list_user_sessions(uk, current_token_hash=cur_h)})
            return

        if parsed.path == "/api/admin/appeals":
            if not self._is_admin_authed(parsed):
                self.send_json(401, {"ok": False, "error": "Unauthorized"})
                return
            qs = parse_qs(parsed.query)
            st = (qs.get("status", ["all"])[0] or "all").strip()
            self.send_json(200, {"ok": True, "appeals": DB.list_appeals(status=st)})
            return

        if parsed.path == "/api/admin/retention":
            if not self._is_admin_authed(parsed):
                self.send_json(401, {"ok": False, "error": "Unauthorized"})
                return
            qs = parse_qs(parsed.query)
            try:
                days = int((qs.get("days", ["30"])[0] or "30"))
            except ValueError:
                days = 30
            env = (qs.get("env", ["prod"])[0] or "prod").strip()
            self.send_json(200, {"ok": True, "metrics": DB.compute_retention_and_ops_metrics(days=days, env=env)})
            return

        if parsed.path == "/api/v5/admin/ops_overview":
            if not self._is_admin_authed(parsed):
                self.send_json(401, {"ok": False, "error": "Unauthorized"})
                return
            qs = parse_qs(parsed.query)
            try:
                days = int((qs.get("days", ["30"])[0] or "30"))
            except ValueError:
                days = 30
            self.send_json(200, {"ok": True, "ops": DB.get_ops_overview_v5(days=days), "uptimeSec": int(time.time() - STARTED_AT)})
            return

        if self._serve_static_or_guard(parsed, head_only=False):
            return
        self.send_error(404, "Not Found")

    def do_POST(self):
        if not self.is_csrf_origin_valid():
            self.send_json(403, {"ok": False, "error": "Invalid Origin"})
            return
        path = self._normalize_api_path(self.path.split("?", 1)[0])
        # Global default POST rate-limiting guard (SEC-V6-03: covers all POST routes incl. /api/admin/* & /api/match/token)
        global_limit = 30 if (path.startswith("/api/admin/") or path == "/api/match/token") else 120
        if not self.check_rate_limit(f"post:{path}", global_limit):
            self.send_json(429, {"ok": False, "error": "请求过于频繁，请稍后再试"})
            return
        if path == "/api/leaderboard":
            if not self.check_rate_limit("lb", 20):
                self.send_json(429, {"ok": False, "error": "请求过于频繁，请稍后再试"})
                return
            self.handle_leaderboard_post()
        elif path == "/api/sync":
            if not self.check_rate_limit("sync", 40):
                self.send_json(429, {"ok": False, "error": "同步过于频繁，请稍后再试"})
                return
            self.handle_sync_post()
        elif path == "/api/profile/rename":
            if not self.check_rate_limit("rename", 10):
                self.send_json(429, {"ok": False, "error": "改名过于频繁，请稍后再试"})
                return
            self.handle_profile_rename_post()
        elif path == "/api/profile/avatar":
            if not self.check_rate_limit("avatar", 20):
                self.send_json(429, {"ok": False, "error": "更换头像过于频繁，请稍后再试"})
                return
            self.handle_profile_avatar_post()
        elif path == "/api/profile/title":
            if not self.check_rate_limit("title", 20):
                self.send_json(429, {"ok": False, "error": "更换称号过于频繁，请稍后再试"})
                return
            self.handle_profile_title_post()
        elif path == "/api/profile/delete":
            if not self.check_rate_limit("delete_acct", 6):
                self.send_json(429, {"ok": False, "error": "操作过于频繁，请稍后再试"})
                return
            self.handle_profile_delete_post()
        elif path == "/api/profile/export":
            if not self.check_rate_limit("export_acct", 6):
                self.send_json(429, {"ok": False, "error": "导出过于频繁，请稍后再试"})
                return
            self.handle_profile_export_post()
        elif path == "/api/profile/change_pin":
            if not self.check_rate_limit("change_pin", 8):
                self.send_json(429, {"ok": False, "error": "修改口令过于频繁，请稍后再试"})
                return
            self.handle_profile_change_pin_post()
        elif path == "/api/profile/recovery_code":
            if not self.check_rate_limit("recovery_gen", 8):
                self.send_json(429, {"ok": False, "error": "生成恢复码过于频繁，请稍后再试"})
                return
            self.handle_profile_recovery_code_post()
        elif path == "/api/profile/recover_pin":
            if not self.check_rate_limit("recover_pin", 8):
                self.send_json(429, {"ok": False, "error": "找回尝试过于频繁，请稍后再试"})
                return
            self.handle_profile_recover_pin_post()
        elif path == "/api/auth/logout":
            if not self.check_rate_limit("auth_logout", 20):
                self.send_json(429, {"ok": False, "error": "操作过于频繁，请稍后再试"})
                return
            self.handle_auth_logout_post()
        elif path == "/api/auth/email/register":
            if not self.check_rate_limit("auth_email_reg", 10):
                self.send_json(429, {"ok": False, "error": "注册过于频繁，请稍后再试"})
                return
            self.handle_auth_email_register_post()
        elif path == "/api/auth/email/login":
            if not self.check_rate_limit("auth_email_login", 15):
                self.send_json(429, {"ok": False, "error": "登录尝试过于频繁，请稍后再试"})
                return
            self.handle_auth_email_login_post()
        elif path == "/api/auth/email/send_code":
            if not self.check_rate_limit("auth_email_otp_send", 6):
                self.send_json(429, {"ok": False, "error": "验证码发送过于频繁，请稍后再试"})
                return
            self.handle_auth_email_send_code_post()
        elif path == "/api/auth/email/verify_code":
            if not self.check_rate_limit("auth_email_otp_verify", 15):
                self.send_json(429, {"ok": False, "error": "验证尝试过于频繁，请稍后再试"})
                return
            self.handle_auth_email_verify_code_post()
        elif path == "/api/auth/google":
            if not self.check_rate_limit("auth_google", 15):
                self.send_json(429, {"ok": False, "error": "授权请求过于频繁，请稍后再试"})
                return
            self.handle_auth_google_post()
        elif path == "/api/auth/identity/link_email":
            if not self.check_rate_limit("auth_link", 10):
                self.send_json(429, {"ok": False, "error": "绑定操作过于频繁，请稍后再试"})
                return
            self.handle_auth_link_email_post()
        elif path == "/api/auth/identity/unlink":
            if not self.check_rate_limit("auth_unlink", 10):
                self.send_json(429, {"ok": False, "error": "解绑操作过于频繁，请稍后再试"})
                return
            self.handle_auth_unlink_identity_post()
        elif path == "/api/saves/cloud":
            if not self.check_rate_limit("cloud_saves", 20):
                self.send_json(429, {"ok": False, "error": "云存档同步过于频繁，请稍后再试"})
                return
            self.handle_cloud_saves_post()
        elif path == "/api/ugc/report":
            if not self.check_rate_limit("ugc_report", 12):
                self.send_json(429, {"ok": False, "error": "举报过于频繁，请稍后再试"})
                return
            self.handle_ugc_report_post()
        elif path == "/api/user/block":
            if not self.check_rate_limit("user_block", 30):
                self.send_json(429, {"ok": False, "error": "操作过于频繁，请稍后再试"})
                return
            self.handle_user_block_post()
        elif path == "/api/feedback":
            if not self.check_rate_limit("fb", 12):
                self.send_json(429, {"ok": False, "error": "提交过于频繁，请稍后再试"})
                return
            self.handle_feedback_post()
        elif path == "/api/chat":
            if not self.check_rate_limit("ai_chat", 30):
                self.send_json(429, {"ok": False, "error": "提问过于频繁，请稍后再试"})
                return
            self.handle_chat_post()
        elif path == "/api/friends":
            if not self.check_rate_limit("friends", 60):
                self.send_json(429, {"ok": False, "error": "操作过于频繁，请稍后再试"})
                return
            self.handle_friends_post()
        elif path == "/api/friend_chat":
            if not self.check_rate_limit("fchat", 80):
                self.send_json(429, {"ok": False, "error": "消息太快啦，请稍后再试"})
                return
            self.handle_friend_chat_post()
        elif path == "/api/live/push":
            self.handle_live_push_post()
        elif path == "/api/live/cheer":
            if not self.check_rate_limit("cheer", 40):
                self.send_json(429, {"ok": False, "error": "喝彩太快啦，请稍后再试"})
                return
            self.handle_live_cheer_post()
        elif path == "/api/support/send":
            if not self.check_rate_limit("support", 20):
                self.send_json(429, {"ok": False, "error": "发送太快啦，请稍后再试"})
                return
            self.handle_support_send_post()
        elif path == "/api/telemetry/event":
            if not self.check_rate_limit("telemetry", 180):
                self.send_json(429, {"ok": False, "error": "Rate limited"})
                return
            self.handle_telemetry_event_post()
        elif path == "/api/telemetry/error":
            if not self.check_rate_limit("errlog", 30):
                self.send_json(429, {"ok": False, "error": "Rate limited"})
                return
            self.handle_telemetry_error_post()
        elif path == "/api/workshop":
            if not self.check_rate_limit("workshop", 10):
                self.send_json(429, {"ok": False, "error": "发布过于频繁，请稍后再试"})
                return
            self.handle_workshop_create_post()
        elif path == "/api/workshop/stat":
            if not self.check_rate_limit("ws_stat", 60):
                self.send_json(429, {"ok": False, "error": "Rate limited"})
                return
            self.handle_workshop_stat_post()
        elif path == "/api/workshop/like":
            if not self.check_rate_limit("ws_like", 30):
                self.send_json(429, {"ok": False, "error": "点赞过于频繁，请稍后再试"})
                return
            self.handle_workshop_like_post()
        elif path == "/api/workshop/update":
            if not self.check_rate_limit("ws_upd", 12):
                self.send_json(429, {"ok": False, "error": "更新过于频繁，请稍后再试"})
                return
            self.handle_workshop_update_post()
        elif path == "/api/workshop/rate":
            if not self.check_rate_limit("ws_rate", 20):
                self.send_json(429, {"ok": False, "error": "评分过于频繁，请稍后再试"})
                return
            self.handle_workshop_rate_post()
        elif path == "/api/workshop/bookmark":
            if not self.check_rate_limit("ws_bm", 40):
                self.send_json(429, {"ok": False, "error": "操作过于频繁，请稍后再试"})
                return
            self.handle_workshop_bookmark_post()
        elif path == "/api/tournaments/create":
            if not self.check_rate_limit("trn_create", 8):
                self.send_json(429, {"ok": False, "error": "创建赛事过于频繁，请稍后再试"})
                return
            self.handle_tournament_create_post()
        elif path == "/api/tournaments/submit":
            if not self.check_rate_limit("trn_sub", 30):
                self.send_json(429, {"ok": False, "error": "提交成绩过于频繁，请稍后再试"})
                return
            self.handle_tournament_submit_post()
        elif path == "/api/social/follow":
            if not self.check_rate_limit("follow", 40):
                self.send_json(429, {"ok": False, "error": "操作过于频繁，请稍后再试"})
                return
            self.handle_social_follow_post()
        elif path == "/api/clubs/create":
            if not self.check_rate_limit("club_create", 6):
                self.send_json(429, {"ok": False, "error": "创建俱乐部过于频繁，请稍后再试"})
                return
            self.handle_club_create_post()
        elif path == "/api/clubs/action":
            if not self.check_rate_limit("club_act", 30):
                self.send_json(429, {"ok": False, "error": "操作过于频繁，请稍后再试"})
                return
            self.handle_club_action_post()
        elif path == "/api/ai/experiments/save":
            if not self.check_rate_limit("ai_exp", 12):
                self.send_json(429, {"ok": False, "error": "保存实验过于频繁，请稍后再试"})
                return
            self.handle_ai_experiment_save_post()
        elif path == "/api/plaza":
            if not self.check_rate_limit("plaza", 12):
                self.send_json(429, {"ok": False, "error": "发言过于频繁，请稍后再试"})
                return
            self.handle_plaza_post()
        elif path == "/api/plaza/like":
            if not self.check_rate_limit("plaza_like", 30):
                self.send_json(429, {"ok": False, "error": "点赞过于频繁，请稍后再试"})
                return
            self.handle_plaza_like_post()
        elif path == "/api/pvp/create":
            if not self.check_rate_limit("pvp_create", 25):
                self.send_json(429, {"ok": False, "error": "创建房间太频繁，请稍后再试"})
                return
            self.handle_pvp_create_post()
        elif path == "/api/pvp/join":
            if not self.check_rate_limit("pvp_join", 30):
                self.send_json(429, {"ok": False, "error": "加入太频繁，请稍后再试"})
                return
            self.handle_pvp_join_post()
        elif path == "/api/pvp/sync":
            self.handle_pvp_sync_post()
        elif path == "/api/admin/moderation":
            self.handle_admin_moderation_post()
        elif path == "/api/admin/reports/resolve":
            self.handle_admin_report_resolve_post()
        elif path == "/api/admin/support/reply":
            self.handle_admin_support_reply_post()
        elif path == "/api/admin/issues/update":
            self.handle_admin_issues_update_post()
        elif path == "/api/admin/issues/digest":
            self.handle_admin_issues_digest_post()
        elif path == "/api/admin/prune":
            self.handle_admin_prune_post()
        elif path == "/api/replay/verify":
            if not self.check_rate_limit("replay_verify", 20):
                self.send_json(429, {"ok": False, "error": "验证请求过于频繁"})
                return
            self.handle_replay_verify_post()
        elif path == "/api/glicko/match":
            if not self.check_rate_limit("glicko_match", 20):
                self.send_json(429, {"ok": False, "error": "请求过于频繁"})
                return
            self.handle_glicko_match_post()
        elif path == "/api/series/create":
            if not self.check_rate_limit("series_create", 15):
                self.send_json(429, {"ok": False, "error": "创建过于频繁"})
                return
            self.handle_series_create_post()
        elif path == "/api/series/record":
            if not self.check_rate_limit("series_record", 30):
                self.send_json(429, {"ok": False, "error": "记录过于频繁"})
                return
            self.handle_series_record_post()
        elif path == "/api/tournaments/register":
            if not self.check_rate_limit("trn_reg", 25):
                self.send_json(429, {"ok": False, "error": "报名过于频繁"})
                return
            self.handle_tournament_register_post()
        elif path == "/api/tournaments/lifecycle":
            self.handle_tournament_lifecycle_post()
        elif path == "/api/clubs/role":
            self.handle_club_role_post()
        elif path == "/api/clubs/apply":
            self.handle_club_apply_post()
        elif path == "/api/clubs/review":
            self.handle_club_review_post()
        elif path == "/api/clubs/announcements":
            self.handle_club_announcement_post()
        elif path == "/api/seed/submit":
            if not self.check_rate_limit("seed_sub", 30):
                self.send_json(429, {"ok": False, "error": "提交过于频繁"})
                return
            self.handle_seed_submit_post()
        elif path == "/api/community/items":
            if not self.check_rate_limit("comm_create", 12):
                self.send_json(429, {"ok": False, "error": "发布过于频繁"})
                return
            self.handle_community_item_create_post()
        elif path == "/api/community/like":
            if not self.check_rate_limit("comm_like", 30):
                self.send_json(429, {"ok": False, "error": "点赞过于频繁"})
                return
            self.handle_community_item_like_post()
        elif path == "/api/admin/migrate_json":
            self.handle_admin_migrate_json_post()
        elif path == "/api/admin/backup_verify":
            self.handle_admin_backup_verify_post()
        elif path == "/api/admin/anomalies/resolve":
            self.handle_admin_anomaly_resolve_post()
        elif path == "/api/challenges/create":
            if not self.check_rate_limit("ch_create", 20):
                self.send_json(429, {"ok": False, "error": "创建挑战过于频繁"})
                return
            self.handle_challenge_create_post()
        elif path == "/api/challenges/complete":
            if not self.check_rate_limit("ch_done", 30):
                self.send_json(429, {"ok": False, "error": "提交过于频繁"})
                return
            self.handle_challenge_complete_post()
        elif path == "/api/challenges/rematch":
            self.handle_challenge_rematch_post()
        elif path == "/api/cups/create":
            self.handle_cup_create_post()
        elif path == "/api/cups/settle":
            self.handle_cup_settle_post()
        elif path == "/api/match/token":
            self.handle_match_token_post()
        elif path == "/api/appeals/submit":
            if not self.check_rate_limit("appeal_sub", 10):
                self.send_json(429, {"ok": False, "error": "申诉过于频繁"})
                return
            self.handle_appeal_submit_post()
        elif path == "/api/puzzlerush/submit":
            if not self.check_rate_limit("prush_sub", 30):
                self.send_json(429, {"ok": False, "error": "提交过于频繁"})
                return
            self.handle_puzzle_rush_submit_post()
        elif path == "/api/notifications/read":
            self.handle_notifications_read_post()
        elif path == "/api/profile/privacy":
            self.handle_profile_privacy_post()
        elif path == "/api/profile/migrate_guest":
            self.handle_profile_migrate_guest_post()
        elif path == "/api/auth/sessions/revoke":
            self.handle_session_revoke_post()
        elif path == "/api/admin/appeals/resolve":
            self.handle_admin_appeal_resolve_post()
        elif path == "/api/admin/feature-flags":
            self.handle_admin_feature_flags_post()
        elif path == "/api/admin/season/soft_reset":
            self.handle_admin_season_soft_reset_post()
        elif path == "/api/glicko/ruleset_match":
            self.handle_glicko_ruleset_match_post()
        elif path == "/api/challenges/match_random":
            self.handle_challenge_match_random_post()
        elif path == "/api/verify/board_state":
            self.handle_verify_board_state_post()
        elif path == "/api/expedition/submit":
            self.handle_expedition_submit_post()
        elif path == "/api/workshop/v3/publish":
            self.handle_workshop_v3_publish_post()
        elif path == "/api/workshop/v3/rate":
            self.handle_workshop_v3_rate_post()
        elif path == "/api/workshop/v3/subscribe":
            self.handle_workshop_v3_subscribe_post()
        elif path == "/api/ai/tournaments":
            self.handle_ai_tournament_post()
        elif path == "/api/profile/growth_sync":
            self.handle_profile_growth_sync_post()
        # --- Strategic Horizons v4.0 POST Routes ---
        elif path == "/api/v4/nexus/submit":
            self.handle_v4_nexus_submit_post()
        elif path == "/api/v4/tactics/create":
            self.handle_v4_tactics_create_post()
        elif path == "/api/v4/tactics/join":
            self.handle_v4_tactics_join_post()
        elif path == "/api/v4/tactics/move":
            self.handle_v4_tactics_move_post()
        elif path == "/api/v4/tournaments/save":
            self.handle_v4_tournament_save_post()
        elif path == "/api/v4/spectator/push":
            self.handle_v4_spectator_push_post()
        elif path == "/api/v4/clubs/challenge":
            self.handle_v4_club_challenge_post()
        elif path == "/api/v4/foundry/publish":
            self.handle_v4_foundry_publish_post()
        elif path == "/api/v4/arl/publish":
            self.handle_v4_arl_publish_post()
        elif path == "/api/v4/models/register":
            self.handle_v4_model_register_post()
        else:
            self.send_json(404, {"ok": False, "error": "Not found"})

    def handle_leaderboard_post(self):
        try:
            payload = self.read_json_body(max_bytes=98304)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return

        if payload.get("manual") is not True:
            self.send_json(403, {"ok": False, "error": "仅限纯手动对局可上榜"})
            return

        if str(payload.get("category") or "").strip().lower() == "sandbox" or str(payload.get("modeKey") or "").strip().lower() == "sandbox" or str(payload.get("board") or "").strip().lower() == "sandbox":
            self.send_json(400, {"ok": False, "error": "沙盒模式成绩禁止进入正式竞技排行榜"})
            return

        board = str(payload.get("board", "normal")).strip()
        is_speeddeath = board == "speeddeath"
        is_daily = board == "daily"
        is_weekly = board == "weekly"
        is_blitz = board == "blitz"
        raw_name = str(payload.get("name", "")).strip() or "匿名玩家"
        ok_name, name, err_name = moderation.validate_nickname(raw_name)
        if not ok_name:
            self.send_json(400, {"ok": False, "error": err_name})
            return
        raw_avatar = str(payload.get("avatar", "")).strip()
        ok_av, avatar_val, _ = moderation.validate_avatar(raw_avatar)
        if not ok_av:
            avatar_val = "tile2048"
        ok_ti, title_val, _ = moderation.validate_title_id(str(payload.get("title", "")))
        if not ok_ti:
            title_val = ""
        try:
            score = int(payload.get("score", 0))
            max_tile = int(payload.get("maxTile", 2))
            moves = int(payload.get("moves", 0))
        except (TypeError, ValueError):
            self.send_json(400, {"ok": False, "error": "Invalid numeric fields"})
            return

        if is_speeddeath:
            if payload.get("gameOver") is not True:
                self.send_json(400, {"ok": False, "error": "极速死局需真正走入死局后方可提交"})
                return
            if moves < 14 or score < 0 or max_tile < 2:
                self.send_json(400, {"ok": False, "error": "步数数据异常（4x4 棋盘死局至少 14 步）"})
                return
        else:
            if score <= 0 or max_tile < 2 or moves < 0:
                self.send_json(400, {"ok": False, "error": "Score must be positive"})
                return

        ok_plaus, err_plaus = validate_leaderboard_plausibility(board, score, max_tile, moves)
        if not ok_plaus:
            DB.record_security_event("lb_anomaly", actor=name, ip=self.get_client_ip(), detail=f"board={board} score={score} max={max_tile} moves={moves}: {err_plaus}")
            self.send_json(400, {"ok": False, "error": err_plaus})
            return

        run_nonce = str(payload.get("runNonce", "")).strip()[:40]
        if run_nonce:
            now_ts = time.time()
            with LOCK:
                if len(RECENT_LB_NONCES) > 1000:
                    stale_n = [k for k, ts in RECENT_LB_NONCES.items() if now_ts - ts > 1800]
                    for k in stale_n:
                        RECENT_LB_NONCES.pop(k, None)
                nonce_key = f"{board}:{run_nonce}"
                if nonce_key in RECENT_LB_NONCES:
                    self.send_json(409, {"ok": False, "error": "该对局成绩已提交过，请勿重复提交"})
                    return
                RECENT_LB_NONCES[nonce_key] = now_ts

        # Non-auto-ban anomaly audit flagging + single-use user/mode-bound verifiedReplayId consumption (SEC-V6-02)
        verified_replay_id = str(payload.get("verifiedReplayId", "")).strip()[:32]
        is_verified_replay = False
        if verified_replay_id:
            vrep = DB.get_verified_replay(verified_replay_id)
            submitter_key = (self._require_authed_user_key() or name.lower())
            rep_owner = str((vrep or {}).get("userKey") or (vrep or {}).get("user_key") or "").lower()
            rep_mode = str((vrep or {}).get("modeKey") or (vrep or {}).get("mode_key") or "").lower()
            owner_ok = (not rep_owner) or (rep_owner == submitter_key) or (rep_owner == "guest")
            mode_ok = (not rep_mode) or (rep_mode == board.lower()) or (board.lower() in ("normal", "daily", "weekly") and rep_mode == "normal")
            if vrep and vrep.get("verified") and owner_ok and mode_ok and int(vrep.get("score") or 0) == score and int(vrep.get("maxTile") or 0) == max_tile:
                _sync_v6_stores()
                if REPLAY_CONSUME_STORE_V6.try_consume(verified_replay_id, submitter_key, board):
                    is_verified_replay = True
        if not is_verified_replay and not is_speeddeath and (score >= 120000 or max_tile >= 8192):
            DB.flag_score_anomaly(name.lower(), name, board, score, max_tile, moves, "Extreme score submitted without deterministic replay verification")

        entry = {
            "id": uuid.uuid4().hex[:10],
            "name": name,
            "avatar": avatar_val,
            "title": title_val,
            "score": score,
            "maxTile": max_tile,
            "moves": moves,
            "verified": is_verified_replay,
            "date": datetime.datetime.now().strftime("%m-%d %H:%M"),
        }

        def _upsert_daily_locked(day_key, item):
            daily_map = load_json(LB_DAILY_FILE, {})
            if not isinstance(daily_map, dict):
                daily_map = {}
            d_entries = daily_map.get(day_key, [])
            if not isinstance(d_entries, list):
                d_entries = []
            nm_lower = str(item.get("name", "")).strip().lower()
            replaced = False
            kept = []
            best_item = item
            for old in d_entries:
                if isinstance(old, dict) and str(old.get("name", "")).strip().lower() == nm_lower:
                    old_key = (int(old.get("score", 0)), int(old.get("maxTile", 0)))
                    new_key = (int(item.get("score", 0)), int(item.get("maxTile", 0)))
                    if old_key >= new_key:
                        best_item = old
                    replaced = True
                else:
                    kept.append(old)
            kept.append(best_item)
            kept.sort(key=lambda e: (-int(e.get("score", 0)), -int(e.get("maxTile", 0))))
            kept = kept[:MAX_ENTRIES]
            daily_map[day_key] = kept
            for old_k in sorted(daily_map.keys())[:-30]:
                daily_map.pop(old_k, None)
            save_json(LB_DAILY_FILE, daily_map)
            d_rank = next((i + 1 for i, e in enumerate(kept) if str(e.get("name", "")).strip().lower() == nm_lower), None)
            return kept, d_rank, best_item

        def _upsert_weekly_locked(week_key, item):
            wk_map = load_json(LB_WEEKLY_FILE, {})
            if not isinstance(wk_map, dict):
                wk_map = {}
            w_entries = wk_map.get(week_key, [])
            if not isinstance(w_entries, list):
                w_entries = []
            nm_lower = str(item.get("name", "")).strip().lower()
            kept = []
            best_item = item
            for old in w_entries:
                if isinstance(old, dict) and str(old.get("name", "")).strip().lower() == nm_lower:
                    if (int(old.get("score", 0)), int(old.get("maxTile", 0))) >= (int(item.get("score", 0)), int(item.get("maxTile", 0))):
                        best_item = old
                else:
                    kept.append(old)
            kept.append(best_item)
            kept.sort(key=lambda e: (-int(e.get("score", 0)), -int(e.get("maxTile", 0))))
            kept = kept[:MAX_ENTRIES]
            wk_map[week_key] = kept
            for old_k in sorted(wk_map.keys())[:-12]:
                wk_map.pop(old_k, None)
            save_json(LB_WEEKLY_FILE, wk_map)
            w_rank = next((i + 1 for i, e in enumerate(kept) if str(e.get("name", "")).strip().lower() == nm_lower), None)
            return kept, w_rank, best_item

        today_key = datetime.datetime.now().strftime("%Y-%m-%d")
        iso_now = datetime.datetime.now().isocalendar()
        week_key = f"{iso_now[0]}-W{iso_now[1]:02d}"
        mode_key_rec = str(payload.get("modeKey") or board or "normal").strip().lower()[:24]
        try:
            board_size_rec = max(3, min(6, int(payload.get("boardSize") or 4)))
        except (TypeError, ValueError):
            board_size_rec = 4
        seed_rec = str(payload.get("seed") or "").strip()[:64]
        new_wr = DB.record_mode_score_and_world_record(
            mode_key_rec, board_size_rec, entry["name"], entry.get("avatar", "tile2048"),
            entry["score"], entry["maxTile"], entry["moves"], seed=seed_rec
        )

        if board == "mode":
            m_entries = DB.get_mode_leaderboard("alltime", mode_key_rec, board_size_rec, 50)
            m_rank = next((i + 1 for i, e in enumerate(m_entries) if e["name"].lower() == entry["name"].lower()), None)
            self.send_json(200, {
                "ok": True, "mode": "online", "board": "mode", "modeKey": mode_key_rec, "boardSize": board_size_rec,
                "rank": m_rank, "newWorldRecord": new_wr, "entry": entry, "entries": m_entries
            })
            return

        if is_daily:
            with LOCK:
                entries, rank, saved_entry = _upsert_daily_locked(today_key, entry)
                _upsert_weekly_locked(week_key, dict(entry))
            self.send_json(200, {"ok": True, "mode": "online", "board": "daily", "dayKey": today_key, "rank": rank, "newWorldRecord": new_wr, "entry": saved_entry, "entries": entries})
            return

        if is_weekly:
            with LOCK:
                entries, rank, saved_entry = _upsert_weekly_locked(week_key, entry)
            self.send_json(200, {"ok": True, "mode": "online", "board": "weekly", "weekKey": week_key, "rank": rank, "entry": saved_entry, "entries": entries})
            return

        target_file = LB_SPEEDDEATH_FILE if is_speeddeath else (LB_BLITZ_FILE if is_blitz else LB_FILE)
        with LOCK:
            entries = load_json(target_file, [])
            if not isinstance(entries, list):
                entries = []
            entries.append(entry)
            if is_speeddeath:
                entries.sort(key=lambda e: (int(e.get("moves", 999999)), int(e.get("score", 999999))))
            else:
                entries.sort(key=lambda e: (-int(e.get("score", 0)), -int(e.get("maxTile", 0))))
            entries = entries[:MAX_ENTRIES]
            save_json(target_file, entries)
            rank = next((i + 1 for i, e in enumerate(entries) if e["id"] == entry["id"]), None)
            # Also auto-sync today's classic/normal match into today's daily & weekly season boards!
            if not is_speeddeath and not is_blitz:
                _upsert_daily_locked(today_key, dict(entry))
                _upsert_weekly_locked(week_key, dict(entry))

        self.send_json(200, {"ok": True, "mode": "online", "board": board, "rank": rank, "entry": entry, "entries": entries})

    def handle_sync_post(self):
        try:
            payload = self.read_json_body(max_bytes=98304)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        raw_name = str(payload.get("name", "")).strip()
        pin = str(payload.get("pin", "")).strip()
        raw_tok = self._get_request_session_token(payload)
        auth_mode = str(payload.get("authMode", "auto")).strip().lower()
        if auth_mode not in ("auto", "login", "register"):
            auth_mode = "auto"

        req_avatar = payload.get("avatar")
        avatar_to_set = None
        if req_avatar is not None and str(req_avatar).strip():
            ok_av, clean_av, err_av = moderation.validate_avatar(str(req_avatar))
            if not ok_av:
                self.send_json(400, {"ok": False, "error": err_av})
                return
            avatar_to_set = clean_av

        try:
            incoming = {
                "bestScore": max(0, int(payload.get("bestScore", 0))),
                "bestTile": max(2, int(payload.get("bestTile", 2))),
                "analytics": normalize_analytics(payload.get("analytics")),
            }
        except (TypeError, ValueError):
            self.send_json(400, {"ok": False, "error": "数据格式无效"})
            return

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}

            # Session-token sync path (preferred: no raw PIN needed)
            if raw_tok and not pin:
                tok_user = DB.lookup_session(hash_session_token(raw_tok))
                if not tok_user or tok_user not in profiles:
                    self.send_json(401, {"ok": False, "error": "登录会话已过期，请重新登录"})
                    return
                existing = profiles[tok_user]
                merged = merge_profile_data(existing.get("data", {}), incoming)
                existing["data"] = merged
                if not existing.get("avatar"):
                    existing["avatar"] = avatar_to_set or "tile2048"
                elif avatar_to_set and avatar_to_set != "tile2048" and existing.get("avatar") == "tile2048":
                    existing["avatar"] = avatar_to_set
                profiles[tok_user] = existing
                save_json(PROFILE_FILE, profiles)
                self.send_json(200, build_auth_profile_payload(tok_user, existing, created=False))
                return

            ok_name, name, err_name = moderation.validate_nickname(raw_name)
            if not ok_name:
                self.send_json(400, {"ok": False, "error": err_name})
                return
            if not is_valid_passphrase(pin):
                self.send_json(400, {"ok": False, "error": "请输入 4~16 位口令或密码（不含空格）"})
                return

            key = name.lower()
            locked, wait_sec = check_account_lockout_locked(key)
            if locked:
                self.send_json(429, {"ok": False, "error": f"口令错误次数过多，账号已临时锁定（请 {max(1, wait_sec // 60)} 分钟后再试）"})
                return

            existing = profiles.get(key)
            if existing is None:
                if auth_mode == "login":
                    self.send_json(404, {"ok": False, "code": "NOT_FOUND", "error": "该昵称尚未注册，请检查拼写或切换到「注册新账号」"})
                    return
                salt = secrets.token_hex(12)
                merged = merge_profile_data({}, incoming)
                new_prof = {
                    "name": name,
                    "avatar": avatar_to_set or "tile2048",
                    "salt": salt,
                    "pinHash": hash_pin(pin, salt),
                    "elo": 1200,
                    "data": merged,
                }
                rec_code = set_profile_recovery_code(new_prof)
                profiles[key] = new_prof
                save_json(PROFILE_FILE, profiles)
                sess_tok = issue_session_token_for_user(key)
                DB.record_security_event("account_registered", actor=name, ip=self.get_client_ip(), detail=f"len={len(pin)}")
                self.send_json(200, build_auth_profile_payload(key, profiles[key], session_token=sess_tok, created=True, recovery_code=rec_code))
                return

            if auth_mode == "register":
                self.send_json(409, {"ok": False, "code": "EXISTS", "error": "该昵称已被注册，请更换昵称或切换到「登录已有账号」"})
                return

            if existing.get("authPasswordless"):
                self.send_json(403, {"ok": False, "error": "该账号通过 Google 或邮箱验证码创建，请使用原方式登录（登录后可在账号管理中设置口令）"})
                return

            ok_pin, needs_upgrade = verify_profile_pin(existing, pin)
            if not ok_pin:
                fails, lock_s = record_auth_failure_locked(key, self.get_client_ip())
                msg = f"口令错误过多，账号已锁定 {max(1, lock_s // 60)} 分钟" if lock_s > 0 else "该昵称已存在且口令不匹配"
                self.send_json(429 if lock_s > 0 else 403, {"ok": False, "error": msg})
                return

            clear_auth_failures_locked(key)
            if needs_upgrade:
                new_salt = secrets.token_hex(12)
                existing["salt"] = new_salt
                existing["pinHash"] = hash_pin(pin, new_salt)

            merged = merge_profile_data(existing.get("data", {}), incoming)
            existing["data"] = merged
            if not existing.get("avatar"):
                existing["avatar"] = avatar_to_set or "tile2048"
            elif avatar_to_set and avatar_to_set != "tile2048" and existing.get("avatar") == "tile2048":
                existing["avatar"] = avatar_to_set
            profiles[key] = existing
            save_json(PROFILE_FILE, profiles)
            sess_tok = issue_session_token_for_user(key)
            self.send_json(200, build_auth_profile_payload(key, existing, session_token=sess_tok, created=False))

    def handle_avatars_get(self):
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            avatar_map = {}
            for k, prof in profiles.items():
                if isinstance(prof, dict) and prof.get("avatar"):
                    avatar_map[k] = prof["avatar"]
        self.send_json(200, {"ok": True, "avatars": avatar_map})

    def handle_profile_public_get(self, req_name):
        if not req_name:
            self.send_json(400, {"ok": False, "error": "缺少玩家昵称"})
            return
        key = req_name.lower()
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            prof = profiles.get(key)
            lb_norm = load_json(LB_FILE, [])
            lb_spd = load_json(LB_SPEEDDEATH_FILE, [])

            best_score = 0
            best_tile = 2
            games = 0
            total_moves = 0
            daily_days = 0
            avatar = "tile2048"
            title_id = ""
            display_name = req_name
            has_account = False
            elo = 1200
            pvp_wins = 0
            pvp_losses = 0
            pvp_draws = 0

            if isinstance(prof, dict):
                has_account = True
                display_name = prof.get("name") or req_name
                avatar = prof.get("avatar") or "tile2048"
                title_id = prof.get("title") or ""
                elo = int(prof.get("elo", 1200))
                pvp_wins = int(prof.get("pvpWins", 0))
                pvp_losses = int(prof.get("pvpLosses", 0))
                pvp_draws = int(prof.get("pvpDraws", 0))
                pdata = prof.get("data") or {}
                best_score = max(best_score, int(pdata.get("bestScore", 0)))
                best_tile = max(best_tile, int(pdata.get("bestTile", 2)))
                an = pdata.get("analytics") or {}
                games = int(an.get("games", 0))
                total_moves = int(an.get("totalMoves", 0))
                dh = an.get("dailyHistory")
                if isinstance(dh, dict):
                    daily_days = len(dh)

            found_lb = False
            if isinstance(lb_norm, list):
                for e in lb_norm:
                    if isinstance(e, dict) and str(e.get("name", "")).strip().lower() == key:
                        found_lb = True
                        if not has_account:
                            display_name = e.get("name") or display_name
                            if e.get("avatar"):
                                avatar = e["avatar"]
                        best_score = max(best_score, int(e.get("score", 0)))
                        best_tile = max(best_tile, int(e.get("maxTile", 2)))

            best_speed_moves = None
            if isinstance(lb_spd, list):
                for e in lb_spd:
                    if isinstance(e, dict) and str(e.get("name", "")).strip().lower() == key:
                        found_lb = True
                        mv = int(e.get("moves", 999999))
                        if best_speed_moves is None or mv < best_speed_moves:
                            best_speed_moves = mv

        if not has_account and not found_lb:
            self.send_json(404, {"ok": False, "error": "未找到该玩家档案"})
            return

        self.send_json(200, {
            "ok": True,
            "profile": {
                "name": display_name,
                "avatar": avatar,
                "title": title_id,
                "bestScore": best_score,
                "bestTile": best_tile,
                "games": games,
                "totalMoves": total_moves,
                "bestSpeedMoves": best_speed_moves,
                "dailyDays": daily_days,
                "elo": elo,
                "pvpWins": pvp_wins,
                "pvpLosses": pvp_losses,
                "pvpDraws": pvp_draws,
                "hasAccount": has_account,
            },
        })

    def handle_profile_avatar_post(self):
        try:
            payload = self.read_json_body(max_bytes=98304)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        name = str(payload.get("name", "")).strip()[:16]
        pin = str(payload.get("pin", "")).strip()
        raw_avatar = str(payload.get("avatar", "")).strip()
        ok_av, clean_av, err_av = moderation.validate_avatar(raw_avatar)
        if not ok_av:
            self.send_json(400, {"ok": False, "error": err_av})
            return

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
            prof["avatar"] = clean_av
            profiles[key] = prof
            save_json(PROFILE_FILE, profiles)
            update_all_leaderboards_locked(key, action="update", avatar=clean_av)
        self.send_json(200, {"ok": True, "name": prof.get("name", name), "avatar": clean_av})

    def handle_profile_title_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        name = str(payload.get("name", "")).strip()[:16]
        ok_t, clean_t, err_t = moderation.validate_title_id(str(payload.get("title", "")))
        if not ok_t:
            self.send_json(400, {"ok": False, "error": err_t})
            return

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
            prof["title"] = clean_t
            profiles[key] = prof
            save_json(PROFILE_FILE, profiles)
            update_all_leaderboards_locked(key, action="update", title=clean_t)
        self.send_json(200, {"ok": True, "name": prof.get("name", name), "title": clean_t})

    def handle_profile_rename_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        raw_new = str(payload.get("newName", "")).strip()
        ok_name, new_name, err_name = moderation.validate_nickname(raw_new)
        if not ok_name:
            self.send_json(400, {"ok": False, "error": err_name})
            return

        new_key = new_name.lower()

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, old_key, prof = self._authenticate_account_locked(profiles, payload, "oldName")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return

            if new_key != old_key and new_key in profiles:
                self.send_json(409, {"ok": False, "error": "该昵称已被其他玩家使用，请换一个"})
                return

            actual_old = prof.get("name", old_key)
            prof["name"] = new_name
            prof["renamedAt"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
            if new_key != old_key:
                profiles.pop(old_key, None)
            profiles[new_key] = prof

            for pk, pdata in profiles.items():
                if not isinstance(pdata, dict):
                    continue
                fl = pdata.get("friends")
                if isinstance(fl, list):
                    updated_fl = []
                    seen_fl = set()
                    for fn in fl:
                        mapped = new_name if str(fn).lower() == old_key else fn
                        if str(mapped).lower() not in seen_fl:
                            seen_fl.add(str(mapped).lower())
                            updated_fl.append(mapped)
                    pdata["friends"] = updated_fl
            save_json(PROFILE_FILE, profiles)

            update_all_leaderboards_locked(old_key, action="rename", new_name=new_name)
            if old_key != new_key:
                DB.rename_session_user(old_key, new_key)
                DB.rename_cloud_saves(old_key, new_key)
                DB.rename_user_blocks(old_key, new_key)
                DB.rename_identity_user(old_key, new_key)
                DB.rename_user_all_tables(old_key, new_key, new_name)

            # Migrate friend chat threads & sender names
            all_threads = load_json(FRIEND_MSG_FILE, {})
            if isinstance(all_threads, dict) and old_key != new_key:
                new_threads = {}
                t_changed = False
                for tk, msgs in all_threads.items():
                    parts = str(tk).split("::")
                    if len(parts) == 2 and old_key in parts:
                        other = parts[1] if parts[0] == old_key else parts[0]
                        ntk = "::".join(sorted([new_key, other]))
                        t_changed = True
                    else:
                        ntk = tk
                    if isinstance(msgs, list):
                        for m in msgs:
                            if isinstance(m, dict) and str(m.get("from", "")).lower() == old_key:
                                m["from"] = new_name
                                t_changed = True
                        existing_msgs = new_threads.get(ntk, [])
                        new_threads[ntk] = (existing_msgs + msgs)[-80:]
                if t_changed:
                    save_json(FRIEND_MSG_FILE, new_threads)

        self.send_json(200, {
            "ok": True,
            "oldName": actual_old,
            "newName": new_name,
            "avatar": prof.get("avatar", "tile2048"),
        })

    def handle_profile_delete_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        confirm = str(payload.get("confirm", "")).strip().upper()
        if confirm != "DELETE":
            self.send_json(400, {"ok": False, "error": "缺少注销确认标记"})
            return

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return

            deleted_name = prof.get("name", key)
            profiles.pop(key, None)
            for pk, pdata in profiles.items():
                if isinstance(pdata, dict) and isinstance(pdata.get("friends"), list):
                    pdata["friends"] = [fn for fn in pdata["friends"] if str(fn).lower() != key]
            save_json(PROFILE_FILE, profiles)

            update_all_leaderboards_locked(key, action="delete")
            DB.revoke_session(user_key=key)
            DB.delete_user_blocks(key)
            DB.delete_cloud_saves(key)
            DB.delete_user_identities(key)
            DB.delete_user_all_v2_v3_data(key)
            DB.record_security_event("account_deleted", actor=deleted_name, ip=self.get_client_ip(), detail="User-initiated permanent deletion")

            all_threads = load_json(FRIEND_MSG_FILE, {})
            if isinstance(all_threads, dict):
                kept_threads = {
                    tk: msgs for tk, msgs in all_threads.items()
                    if key not in str(tk).split("::")
                }
                if len(kept_threads) != len(all_threads):
                    save_json(FRIEND_MSG_FILE, kept_threads)

            plaza = load_json(PLAZA_FILE, [])
            if isinstance(plaza, list):
                kept_plaza = [m for m in plaza if not (isinstance(m, dict) and str(m.get("name", "")).lower() == key)]
                if len(kept_plaza) != len(plaza):
                    save_json(PLAZA_FILE, kept_plaza)

        self.send_json(200, {"ok": True, "deletedName": deleted_name, "loggedOut": True})

    def handle_profile_export_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                payload = {}
        except Exception:
            payload = {}

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
            export_prof = {
                "name": prof.get("name", key),
                "avatar": prof.get("avatar", "tile2048"),
                "title": prof.get("title", ""),
                "elo": int(prof.get("elo", 1200)),
                "friends": prof.get("friends", []),
                "data": prof.get("data", {}),
            }
            my_dms = {}
            all_threads = load_json(FRIEND_MSG_FILE, {})
            if isinstance(all_threads, dict):
                for tk, msgs in all_threads.items():
                    if key in str(tk).split("::"):
                        my_dms[tk] = msgs
            my_lbs = {}
            for label, lbf in (("normal", LB_FILE), ("speeddeath", LB_SPEEDDEATH_FILE), ("blitz", LB_BLITZ_FILE)):
                arr = load_json(lbf, [])
                if isinstance(arr, list):
                    my_lbs[label] = [e for e in arr if isinstance(e, dict) and str(e.get("name", "")).lower() == key]
            blocks = DB.list_blocked_users(key)
            cloud_saves = DB.get_cloud_saves(key)
            identities = DB.list_user_identities(key)
        self.send_json(200, {
            "ok": True,
            "exportedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "account": export_prof,
            "linkedIdentities": identities,
            "blockedUsers": blocks,
            "cloudSaves": cloud_saves,
            "leaderboards": my_lbs,
            "directMessages": my_dms,
        })

    def handle_cloud_saves_get(self):
        raw_tok = self._get_request_session_token()
        if not raw_tok:
            self.send_json(401, {"ok": False, "error": "请先登录账号后再使用云存档"})
            return
        user_key = DB.lookup_session(hash_session_token(raw_tok))
        if not user_key:
            self.send_json(401, {"ok": False, "error": "登录会话已过期，请重新登录"})
            return
        data = DB.get_cloud_saves(user_key)
        self.send_json(200, {"ok": True, "slots": data["slots"], "updatedAt": data["updatedAt"]})

    def handle_cloud_saves_post(self):
        try:
            payload = self.read_json_body(max_bytes=160000)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "云存档数据格式无效或超出大小限制"})
            return

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, key, _ = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return

        slots = payload.get("slots")
        if not isinstance(slots, list):
            self.send_json(400, {"ok": False, "error": "缺少 slots 存档列表"})
            return
        raw_expected = payload.get("expectedUpdatedAt")
        expected_ts = None
        if raw_expected is not None and raw_expected != "":
            try:
                expected_ts = int(raw_expected)
            except (TypeError, ValueError):
                expected_ts = None
        force_overwrite = bool(payload.get("force", False))
        try:
            saved = DB.upsert_cloud_saves(key, slots, expected_updated_at=expected_ts, force=force_overwrite)
        except CloudSaveConflictError as conflict_exc:
            cur = conflict_exc.current_data or {}
            self.send_json(409, {
                "ok": False,
                "conflict": True,
                "error": "云端存在较新存档，请先拉取合并或确认覆盖",
                "serverUpdatedAt": int(cur.get("updatedAt") or 0),
                "slots": cur.get("slots") or [None] * 6,
            })
            return
        except ValueError as exc:
            self.send_json(400, {"ok": False, "error": str(exc)})
            return
        self.send_json(200, {
            "ok": True,
            "slots": saved["slots"],
            "updatedAt": saved["updatedAt"],
            "count": sum(1 for s in saved["slots"] if s is not None),
        })

    def handle_profile_change_pin_post(self):
        """Upgrade/change passphrase with current-passphrase verification, full session revocation & fresh token."""
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        name = str(payload.get("name", "")).strip()[:16]
        old_pin = str(payload.get("oldPin", "")).strip()
        new_pin = str(payload.get("newPin", "")).strip()
        raw_tok = self._get_request_session_token(payload)
        if not is_valid_passphrase(new_pin):
            self.send_json(400, {"ok": False, "error": "新口令需为 4~32 位不含空格的字符"})
            return

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            key = ""
            if raw_tok:
                tok_user = DB.lookup_session(hash_session_token(raw_tok))
                if tok_user and tok_user in profiles:
                    key = tok_user
            if not key and name:
                key = name.lower()
            if not key or key not in profiles or not isinstance(profiles.get(key), dict):
                self.send_json(404, {"ok": False, "error": "账号不存在"})
                return
            locked, retry_after = check_account_lockout_locked(key)
            if locked:
                self.send_json(429, {"ok": False, "error": f"密码尝试过多，请在 {max(1, retry_after // 60)} 分钟后重试"})
                return
            prof = profiles[key]
            is_passwordless = bool(prof.get("authPasswordless"))
            if is_passwordless:
                if not raw_tok or DB.lookup_session(hash_session_token(raw_tok)) != key:
                    self.send_json(401, {"ok": False, "error": "请先通过原登录方式认证后再设置密码"})
                    return
            else:
                if not old_pin:
                    self.send_json(400, {"ok": False, "error": "请提供当前原口令"})
                    return
                if old_pin == new_pin:
                    self.send_json(400, {"ok": False, "error": "新口令不能与原口令相同"})
                    return
                ok_v, _ = verify_profile_pin(prof, old_pin)
                if not ok_v:
                    record_auth_failure_locked(key, self.get_client_ip())
                    self.send_json(403, {"ok": False, "error": "原口令校验失败"})
                    return
            clear_auth_failures_locked(key)
            new_salt = secrets.token_hex(12)
            prof["salt"] = new_salt
            prof["pinHash"] = hash_pin(new_pin, new_salt)
            prof.pop("authPasswordless", None)
            profiles[key] = prof
            save_json(PROFILE_FILE, profiles)
            DB.revoke_session(user_key=key)
            fresh_tok = secrets.token_urlsafe(32)
            DB.create_session(hash_session_token(fresh_tok), key)
            DB.record_security_event("passphrase_changed", actor=prof.get("name", key), ip=self.get_client_ip(), detail=f"len={len(new_pin)}")

        self.send_json(200, {"ok": True, "name": prof.get("name", key), "hasPassword": True, "sessionToken": fresh_tok})

    def handle_pvp_rankings_get(self):
        """Return top 30 human registered accounts ranked by 1v1 PvP Elo (strictly excluding bots)."""
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            rows = []
            for p in profiles.values():
                if not isinstance(p, dict):
                    continue
                nm = str(p.get("name", "")).strip()
                if not nm:
                    continue
                wins = int(p.get("pvpWins", 0))
                losses = int(p.get("pvpLosses", 0))
                draws = int(p.get("pvpDraws", 0))
                elo = int(p.get("elo", 1200))
                played = wins + losses + draws
                if played <= 0 and elo == 1200:
                    continue
                rows.append({
                    "name": nm,
                    "avatar": p.get("avatar") or "tile2048",
                    "title": p.get("title") or "",
                    "elo": elo,
                    "wins": wins,
                    "losses": losses,
                    "draws": draws,
                    "played": played,
                })
        rows.sort(key=lambda r: (-r["elo"], -r["wins"], r["losses"]))
        self.send_json(200, {"ok": True, "entries": rows[:30]})

    def handle_profile_recovery_code_post(self):
        """Generate or rotate a one-time 8-char recovery code (hashed at rest with PBKDF2-SHA256)."""
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        raw_name = str(payload.get("name", "")).strip()[:16]
        pin = str(payload.get("pin", "")).strip()
        raw_tok = self._get_request_session_token(payload)

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
            code = set_profile_recovery_code(prof)
            profiles[key] = prof
            save_json(PROFILE_FILE, profiles)
            DB.record_security_event("recovery_code_rotated", actor=prof.get("name", key), ip=self.get_client_ip())

        self.send_json(200, {"ok": True, "name": prof.get("name", key), "recoveryCode": code})

    def handle_profile_recover_pin_post(self):
        """Reset a forgotten passphrase using the one-time 8-char recovery code (revokes all old sessions)."""
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        name = str(payload.get("name", "")).strip()[:16]
        rec_code = str(payload.get("recoveryCode", "")).strip()
        new_pin = str(payload.get("newPin", "")).strip()
        if not name or not rec_code:
            self.send_json(400, {"ok": False, "error": "请输入昵称与 8 位恢复码"})
            return
        if not is_valid_passphrase(new_pin):
            self.send_json(400, {"ok": False, "error": "新口令需为 4~16 位不含空格的字符"})
            return

        key = name.lower()
        with LOCK:
            locked, retry_after = check_account_lockout_locked(key)
            if locked:
                self.send_json(429, {"ok": False, "error": f"校验错误过多，请在 {max(1, retry_after // 60)} 分钟后重试"})
                return
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict) or key not in profiles or not isinstance(profiles.get(key), dict):
                self.send_json(404, {"ok": False, "error": "账号不存在"})
                return
            prof = profiles[key]
            if not prof.get("recoveryHash"):
                self.send_json(400, {"ok": False, "error": "该旧账号尚未生成恢复码，请使用原口令登录后在「账号管理」生成"})
                return
            if not verify_profile_recovery_code(prof, rec_code):
                record_auth_failure_locked(key, self.get_client_ip())
                self.send_json(403, {"ok": False, "error": "恢复码错误，请核对后重试"})
                return
            clear_auth_failures_locked(key)
            new_salt = secrets.token_hex(12)
            prof["salt"] = new_salt
            prof["pinHash"] = hash_pin(new_pin, new_salt)
            next_code = set_profile_recovery_code(prof)
            profiles[key] = prof
            save_json(PROFILE_FILE, profiles)
            DB.revoke_session(user_key=key)
            fresh_tok = issue_session_token_for_user(key)
            DB.record_security_event("passphrase_recovered", actor=prof.get("name", name), ip=self.get_client_ip(), detail=f"len={len(new_pin)}")

        self.send_json(200, {
            "ok": True,
            "name": prof.get("name", name),
            "avatar": prof.get("avatar", "tile2048"),
            "sessionToken": fresh_tok,
            "recoveryCode": next_code,
            "data": prof.get("data", {}),
        })

    def handle_auth_logout_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                payload = {}
        except Exception:
            payload = {}
        raw_tok = self._get_request_session_token(payload)
        all_devices = bool(payload.get("allDevices"))
        if raw_tok:
            tok_hash = hash_session_token(raw_tok)
            if all_devices:
                u = DB.lookup_session(tok_hash)
                if u:
                    DB.revoke_session(user_key=u)
                    DB.record_security_event("logout_all_devices", actor=u, ip=self.get_client_ip())
            else:
                DB.revoke_session(token_hash=tok_hash)
        self.send_json(200, {"ok": True})

    def handle_auth_providers_get(self):
        em_cfg = get_email_auth_config()
        g_cfg = get_google_auth_config()
        self.send_json(200, {
            "ok": True,
            "passphrase": True,
            "emailPassword": True,
            "emailOtp": bool(em_cfg["otpEnabled"]),
            "google": bool(g_cfg["enabled"]),
            "googleClientId": g_cfg["clientId"] if g_cfg["enabled"] else "",
            "apple": False,
            "phone": False,
        })

    def handle_auth_identities_get(self):
        raw_tok = self._get_request_session_token()
        if not raw_tok:
            self.send_json(401, {"ok": False, "error": "请先登录账号"})
            return
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            tok_user = DB.lookup_session(hash_session_token(raw_tok))
            if not tok_user or tok_user not in profiles:
                self.send_json(401, {"ok": False, "error": "登录会话已过期，请重新登录"})
                return
            prof = profiles[tok_user]
            idents = DB.list_user_identities(tok_user)
        self.send_json(200, {
            "ok": True,
            "name": prof.get("name", tok_user),
            "hasPassword": not bool(prof.get("authPasswordless")),
            "identities": idents,
        })

    def handle_auth_email_register_post(self):
        try:
            payload = self.read_json_body(max_bytes=98304)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        ok_em, email, err_em = normalize_and_validate_email(payload.get("email"))
        if not ok_em:
            self.send_json(400, {"ok": False, "error": err_em})
            return
        pin = str(payload.get("password") or payload.get("pin") or "").strip()
        if not is_valid_passphrase(pin) or len(pin) < 6:
            self.send_json(400, {"ok": False, "error": "邮箱注册密码需为 6~32 位不含空格的字符"})
            return

        raw_name = str(payload.get("name") or "").strip()
        req_avatar = payload.get("avatar")
        avatar_to_set = "tile2048"
        if req_avatar is not None and str(req_avatar).strip():
            ok_av, clean_av, err_av = moderation.validate_avatar(str(req_avatar))
            if not ok_av:
                self.send_json(400, {"ok": False, "error": err_av})
                return
            avatar_to_set = clean_av

        try:
            incoming = {
                "bestScore": max(0, int(payload.get("bestScore", 0))),
                "bestTile": max(2, int(payload.get("bestTile", 2))),
                "analytics": normalize_analytics(payload.get("analytics")),
            }
        except (TypeError, ValueError):
            incoming = {"bestScore": 0, "bestTile": 2, "analytics": normalize_analytics(None)}

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            if DB.find_identity("email", email):
                self.send_json(409, {"ok": False, "code": "EMAIL_EXISTS", "error": "该邮箱已注册，请直接登录或使用验证码找回密码"})
                return
            if raw_name:
                ok_n, clean_name, err_n = moderation.validate_nickname(raw_name)
                if not ok_n:
                    self.send_json(400, {"ok": False, "error": err_n})
                    return
                if clean_name.lower() in profiles:
                    self.send_json(409, {"ok": False, "code": "NAME_EXISTS", "error": "该昵称已被使用，请换一个昵称或留空自动生成"})
                    return
                name = clean_name
            else:
                name = generate_unique_nickname_locked(profiles, email)

            key = name.lower()
            salt = secrets.token_hex(12)
            merged = merge_profile_data({}, incoming)
            new_prof = {
                "name": name,
                "avatar": avatar_to_set,
                "salt": salt,
                "pinHash": hash_pin(pin, salt),
                "elo": 1200,
                "data": merged,
            }
            rec_code = set_profile_recovery_code(new_prof)
            ok_link, err_link = DB.link_identity("email", email, key, email=email, display_name=name, verified=0)
            if not ok_link:
                self.send_json(409, {"ok": False, "error": err_link})
                return
            profiles[key] = new_prof
            save_json(PROFILE_FILE, profiles)
            sess_tok = issue_session_token_for_user(key)
            DB.record_security_event("email_registered", actor=name, ip=self.get_client_ip(), detail=email)

        self.send_json(200, build_auth_profile_payload(key, new_prof, session_token=sess_tok, created=True, recovery_code=rec_code))

    def handle_auth_email_login_post(self):
        try:
            payload = self.read_json_body(max_bytes=98304)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        ok_em, email, err_em = normalize_and_validate_email(payload.get("email"))
        if not ok_em:
            self.send_json(400, {"ok": False, "error": err_em})
            return
        pin = str(payload.get("password") or payload.get("pin") or "").strip()
        if not is_valid_passphrase(pin):
            self.send_json(400, {"ok": False, "error": "请输入有效的登录密码"})
            return

        try:
            incoming = {
                "bestScore": max(0, int(payload.get("bestScore", 0))),
                "bestTile": max(2, int(payload.get("bestTile", 2))),
                "analytics": normalize_analytics(payload.get("analytics")),
            }
        except (TypeError, ValueError):
            incoming = None

        with LOCK:
            ident = DB.find_identity("email", email)
            if not ident:
                self.send_json(404, {"ok": False, "code": "NOT_FOUND", "error": "该邮箱尚未注册，请切换到「邮箱注册」或使用「邮箱验证码」登录"})
                return
            key = ident["user_key"]
            locked, wait_sec = check_account_lockout_locked(key)
            if locked:
                self.send_json(429, {"ok": False, "error": f"密码错误过多，账号已锁定（请 {max(1, wait_sec // 60)} 分钟后再试）"})
                return
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict) or key not in profiles:
                self.send_json(404, {"ok": False, "error": "关联账号不存在"})
                return
            prof = profiles[key]
            if prof.get("authPasswordless"):
                self.send_json(403, {"ok": False, "error": "该账号尚未设置密码，请使用「Google 登录」或「邮箱验证码」登录"})
                return
            ok_v, needs_upgrade = verify_profile_pin(prof, pin)
            if not ok_v:
                fails, lock_s = record_auth_failure_locked(key, self.get_client_ip())
                msg = f"密码错误过多，账号已锁定 {max(1, lock_s // 60)} 分钟" if lock_s > 0 else "邮箱或密码不正确"
                self.send_json(429 if lock_s > 0 else 403, {"ok": False, "error": msg})
                return
            clear_auth_failures_locked(key)
            if needs_upgrade:
                ns = secrets.token_hex(12)
                prof["salt"] = ns
                prof["pinHash"] = hash_pin(pin, ns)
            if incoming:
                prof["data"] = merge_profile_data(prof.get("data", {}), incoming)
            profiles[key] = prof
            save_json(PROFILE_FILE, profiles)
            sess_tok = issue_session_token_for_user(key)
            DB.record_security_event("email_login", actor=prof.get("name", key), ip=self.get_client_ip())

        self.send_json(200, build_auth_profile_payload(key, prof, session_token=sess_tok, created=False))

    def handle_auth_email_send_code_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        em_cfg = get_email_auth_config()
        if not em_cfg["otpEnabled"]:
            self.send_json(503, {"ok": False, "error": "邮箱验证码发信服务暂未启用，请先使用「邮箱 + 密码」登录"})
            return

        ok_em, email, err_em = normalize_and_validate_email(payload.get("email"))
        if not ok_em:
            self.send_json(400, {"ok": False, "error": err_em})
            return
        purpose = str(payload.get("purpose") or "login").strip().lower()
        if purpose not in ("login", "reset", "link"):
            purpose = "login"

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            if purpose == "reset":
                ident = DB.find_identity("email", email)
                if not ident or ident["user_key"] not in profiles:
                    self.send_json(404, {"ok": False, "error": "该邮箱未绑定任何 2048 Arena 账号"})
                    return
            elif purpose == "link":
                raw_tok = self._get_request_session_token(payload)
                tok_user = DB.lookup_session(hash_session_token(raw_tok)) if raw_tok else None
                if not tok_user or tok_user not in profiles:
                    self.send_json(401, {"ok": False, "error": "请先登录账号后再绑定邮箱"})
                    return
                ident = DB.find_identity("email", email)
                if ident and ident["user_key"] != tok_user:
                    self.send_json(409, {"ok": False, "error": "该邮箱已绑定到其他账号"})
                    return

            code = f"{secrets.randbelow(1000000):06d}"
            salt = secrets.token_hex(12)
            code_hash = hash_pin(code, salt, iterations=60000)
            ok_store, retry_after = DB.store_email_otp(
                email, purpose, code_hash, salt, ttl_seconds=600, cooldown_seconds=45, ip=self.get_client_ip()
            )
            if not ok_store:
                self.send_json(429, {"ok": False, "retryAfter": retry_after, "error": f"验证码已发送，请 {retry_after} 秒后再重新获取"})
                return

        subject, html_body, text_body = build_otp_email_content(code, purpose)
        ok_send, err_send = send_transactional_email(email, subject, html_body, text_body)
        if not ok_send:
            DB.consume_email_otp(email, purpose)
            self.send_json(502, {"ok": False, "error": err_send})
            return

        DB.record_security_event("email_otp_sent", actor=email, ip=self.get_client_ip(), detail=f"purpose={purpose}")
        self.send_json(200, {"ok": True, "email": email, "purpose": purpose, "expiresIn": 600, "cooldown": 45})

    def handle_auth_email_verify_code_post(self):
        try:
            payload = self.read_json_body(max_bytes=98304)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        ok_em, email, err_em = normalize_and_validate_email(payload.get("email"))
        if not ok_em:
            self.send_json(400, {"ok": False, "error": err_em})
            return
        code = re.sub(r"\s+", "", str(payload.get("code") or ""))
        if not re.fullmatch(r"\d{6}", code):
            self.send_json(400, {"ok": False, "error": "请输入 6 位数字验证码"})
            return
        purpose = str(payload.get("purpose") or "login").strip().lower()
        if purpose not in ("login", "reset", "link"):
            purpose = "login"

        otp_row = DB.get_email_otp(email, purpose)
        if not otp_row:
            self.send_json(400, {"ok": False, "error": "验证码不存在或已过期，请重新获取"})
            return
        parts = str(otp_row.get("code_hash") or "").split("$")
        iters = int(parts[1]) if len(parts) == 3 and parts[0] == "pbkdf2" and parts[1].isdigit() else 60000
        cand = hash_pin(code, otp_row["salt"], iterations=iters)
        if not hmac.compare_digest(cand, otp_row["code_hash"]):
            _, exhausted = DB.increment_email_otp_attempts(email, purpose)
            msg = "验证码错误次数过多已作废，请重新获取" if exhausted else "验证码不正确，请核对后重试"
            self.send_json(403, {"ok": False, "error": msg})
            return

        if purpose == "reset":
            new_pin = str(payload.get("newPin") or payload.get("password") or "").strip()
            if not is_valid_passphrase(new_pin) or len(new_pin) < 6:
                self.send_json(400, {"ok": False, "error": "新密码需为 6~32 位不含空格的字符"})
                return
            with LOCK:
                profiles = load_json(PROFILE_FILE, {})
                if not isinstance(profiles, dict):
                    profiles = {}
                ident = DB.find_identity("email", email)
                if not ident or ident["user_key"] not in profiles:
                    self.send_json(404, {"ok": False, "error": "该邮箱未绑定账号"})
                    return
                key = ident["user_key"]
                prof = profiles[key]
                ns = secrets.token_hex(12)
                prof["salt"] = ns
                prof["pinHash"] = hash_pin(new_pin, ns)
                prof.pop("authPasswordless", None)
                profiles[key] = prof
                save_json(PROFILE_FILE, profiles)
                DB.consume_email_otp(email, purpose)
                DB.link_identity("email", email, key, email=email, display_name=prof.get("name", key), verified=1)
                clear_auth_failures_locked(key)
                DB.revoke_session(user_key=key)
                sess_tok = issue_session_token_for_user(key)
                DB.record_security_event("email_password_reset", actor=prof.get("name", key), ip=self.get_client_ip())
            self.send_json(200, build_auth_profile_payload(key, prof, session_token=sess_tok, created=False))
            return

        if purpose == "link":
            raw_tok = self._get_request_session_token(payload)
            with LOCK:
                profiles = load_json(PROFILE_FILE, {})
                if not isinstance(profiles, dict):
                    profiles = {}
                tok_user = DB.lookup_session(hash_session_token(raw_tok)) if raw_tok else None
                if not tok_user or tok_user not in profiles:
                    self.send_json(401, {"ok": False, "error": "登录会话已过期，请重新登录"})
                    return
                ok_link, err_link = DB.link_identity(
                    "email", email, tok_user, email=email, display_name=profiles[tok_user].get("name", tok_user), verified=1
                )
                if not ok_link:
                    self.send_json(409, {"ok": False, "error": err_link})
                    return
                DB.consume_email_otp(email, purpose)
                DB.record_security_event("email_linked", actor=profiles[tok_user].get("name", tok_user), ip=self.get_client_ip(), detail=email)
            self.send_json(200, {"ok": True, "email": email, "verified": True, "identities": DB.list_user_identities(tok_user)})
            return

        # purpose == "login" (passwordless login OR auto-create account)
        try:
            incoming = {
                "bestScore": max(0, int(payload.get("bestScore", 0))),
                "bestTile": max(2, int(payload.get("bestTile", 2))),
                "analytics": normalize_analytics(payload.get("analytics")),
            }
        except (TypeError, ValueError):
            incoming = {"bestScore": 0, "bestTile": 2, "analytics": normalize_analytics(None)}

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ident = DB.find_identity("email", email)
            created = False
            rec_code = None
            if ident and ident["user_key"] in profiles:
                key = ident["user_key"]
                prof = profiles[key]
                prof["data"] = merge_profile_data(prof.get("data", {}), incoming)
                profiles[key] = prof
                save_json(PROFILE_FILE, profiles)
                DB.link_identity("email", email, key, email=email, display_name=prof.get("name", key), verified=1)
            else:
                raw_name = str(payload.get("name") or "").strip()
                if raw_name:
                    ok_n, clean_n, _ = moderation.validate_nickname(raw_name)
                    name = clean_n if (ok_n and clean_n.lower() not in profiles) else generate_unique_nickname_locked(profiles, email)
                else:
                    name = generate_unique_nickname_locked(profiles, email)
                key = name.lower()
                salt = secrets.token_hex(12)
                prof = {
                    "name": name,
                    "avatar": "tile2048",
                    "salt": salt,
                    "pinHash": hash_pin(secrets.token_urlsafe(24), salt),
                    "authPasswordless": True,
                    "elo": 1200,
                    "data": merge_profile_data({}, incoming),
                }
                rec_code = set_profile_recovery_code(prof)
                ok_link, err_link = DB.link_identity("email", email, key, email=email, display_name=name, verified=1)
                if not ok_link:
                    self.send_json(409, {"ok": False, "error": err_link})
                    return
                profiles[key] = prof
                save_json(PROFILE_FILE, profiles)
                created = True
            DB.consume_email_otp(email, purpose)
            clear_auth_failures_locked(key)
            sess_tok = issue_session_token_for_user(key)
            DB.record_security_event("email_otp_login", actor=prof.get("name", key), ip=self.get_client_ip(), detail=f"created={created}")

        self.send_json(200, build_auth_profile_payload(key, prof, session_token=sess_tok, created=created, recovery_code=rec_code))

    def handle_auth_google_post(self):
        try:
            payload = self.read_json_body(max_bytes=98304)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        id_token = str(payload.get("idToken") or payload.get("credential") or "").strip()
        mode = str(payload.get("mode") or "login").strip().lower()
        if mode not in ("login", "link"):
            mode = "login"

        ok_tok, claims = verify_google_id_token(id_token)
        if not ok_tok:
            self.send_json(401, {"ok": False, "error": str(claims)})
            return

        sub = claims["sub"]
        email = claims["email"]
        g_name = claims.get("name") or ""

        if mode == "link":
            raw_tok = self._get_request_session_token(payload)
            with LOCK:
                profiles = load_json(PROFILE_FILE, {})
                if not isinstance(profiles, dict):
                    profiles = {}
                tok_user = DB.lookup_session(hash_session_token(raw_tok)) if raw_tok else None
                if not tok_user or tok_user not in profiles:
                    self.send_json(401, {"ok": False, "error": "登录会话已过期，请重新登录"})
                    return
                ok_g, err_g = DB.link_identity("google", sub, tok_user, email=email, display_name=g_name, verified=1)
                if not ok_g:
                    self.send_json(409, {"ok": False, "error": err_g})
                    return
                # Also attach verified email if not owned by another user
                existing_em = DB.find_identity("email", email)
                if not existing_em or existing_em["user_key"] == tok_user:
                    DB.link_identity("email", email, tok_user, email=email, display_name=profiles[tok_user].get("name", tok_user), verified=1)
                DB.record_security_event("google_linked", actor=profiles[tok_user].get("name", tok_user), ip=self.get_client_ip(), detail=email)
            self.send_json(200, {"ok": True, "email": email, "identities": DB.list_user_identities(tok_user)})
            return

        try:
            incoming = {
                "bestScore": max(0, int(payload.get("bestScore", 0))),
                "bestTile": max(2, int(payload.get("bestTile", 2))),
                "analytics": normalize_analytics(payload.get("analytics")),
            }
        except (TypeError, ValueError):
            incoming = {"bestScore": 0, "bestTile": 2, "analytics": normalize_analytics(None)}

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            g_ident = DB.find_identity("google", sub)
            created = False
            rec_code = None
            key = ""
            if g_ident and g_ident["user_key"] in profiles:
                key = g_ident["user_key"]
                DB.link_identity("google", sub, key, email=email, display_name=g_name, verified=1)
            else:
                em_ident = DB.find_identity("email", email)
                if em_ident and em_ident["user_key"] in profiles:
                    if em_ident.get("verified"):
                        # Safe verified-email auto-link
                        key = em_ident["user_key"]
                        DB.link_identity("google", sub, key, email=email, display_name=g_name, verified=1)
                    else:
                        # Prevent account takeover on unverified email password accounts
                        self.send_json(409, {
                            "ok": False,
                            "code": "EMAIL_UNVERIFIED_CONFLICT",
                            "error": "该邮箱已存在未验证密码账号，请先用邮箱密码登录并在「账号管理」中绑定 Google",
                        })
                        return

            if key:
                prof = profiles[key]
                prof["data"] = merge_profile_data(prof.get("data", {}), incoming)
                profiles[key] = prof
                save_json(PROFILE_FILE, profiles)
            else:
                name = generate_unique_nickname_locked(profiles, g_name or email, fallback_prefix="Arena")
                key = name.lower()
                salt = secrets.token_hex(12)
                prof = {
                    "name": name,
                    "avatar": "tile2048",
                    "salt": salt,
                    "pinHash": hash_pin(secrets.token_urlsafe(24), salt),
                    "authPasswordless": True,
                    "elo": 1200,
                    "data": merge_profile_data({}, incoming),
                }
                rec_code = set_profile_recovery_code(prof)
                ok_g, err_g = DB.link_identity("google", sub, key, email=email, display_name=g_name, verified=1)
                if not ok_g:
                    self.send_json(409, {"ok": False, "error": err_g})
                    return
                DB.link_identity("email", email, key, email=email, display_name=name, verified=1)
                profiles[key] = prof
                save_json(PROFILE_FILE, profiles)
                created = True

            clear_auth_failures_locked(key)
            sess_tok = issue_session_token_for_user(key)
            DB.record_security_event("google_login", actor=prof.get("name", key), ip=self.get_client_ip(), detail=f"created={created}")

        self.send_json(200, build_auth_profile_payload(key, prof, session_token=sess_tok, created=created, recovery_code=rec_code))

    def handle_auth_link_email_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        ok_em, email, err_em = normalize_and_validate_email(payload.get("email"))
        if not ok_em:
            self.send_json(400, {"ok": False, "error": err_em})
            return

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
            em_cfg = get_email_auth_config()
            verified = 0
            if em_cfg["otpEnabled"]:
                code = re.sub(r"\s+", "", str(payload.get("code") or ""))
                if not re.fullmatch(r"\d{6}", code):
                    self.send_json(400, {"ok": False, "error": "请先获取并输入 6 位邮箱验证码完成绑定"})
                    return
                otp_row = DB.get_email_otp(email, "link")
                if not otp_row:
                    self.send_json(400, {"ok": False, "error": "验证码不存在或已过期，请重新发送"})
                    return
                parts = str(otp_row.get("code_hash") or "").split("$")
                iters = int(parts[1]) if len(parts) == 3 and parts[0] == "pbkdf2" and parts[1].isdigit() else 60000
                cand = hash_pin(code, otp_row["salt"], iterations=iters)
                if not hmac.compare_digest(cand, otp_row["code_hash"]):
                    DB.increment_email_otp_attempts(email, "link")
                    self.send_json(403, {"ok": False, "error": "验证码不正确"})
                    return
                verified = 1
            ok_link, err_link = DB.link_identity("email", email, key, email=email, display_name=prof.get("name", key), verified=verified)
            if not ok_link:
                self.send_json(409, {"ok": False, "error": err_link})
                return
            if verified:
                DB.consume_email_otp(email, "link")
            DB.record_security_event("email_linked", actor=prof.get("name", key), ip=self.get_client_ip(), detail=f"verified={verified}")

        self.send_json(200, {"ok": True, "email": email, "verified": bool(verified), "identities": DB.list_user_identities(key)})

    def handle_auth_unlink_identity_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        provider = str(payload.get("provider") or "").strip().lower()
        if provider not in ("email", "google", "apple", "phone"):
            self.send_json(400, {"ok": False, "error": "不支持的登录方式类型"})
            return

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
            has_password = not bool(prof.get("authPasswordless"))
            idents = DB.list_user_identities(key)
            remaining = [i for i in idents if i["provider"] != provider]
            em_cfg = get_email_auth_config()
            g_cfg = get_google_auth_config()
            usable_remaining = [
                i for i in remaining
                if (i["provider"] == "google" and g_cfg["enabled"])
                or (i["provider"] == "email" and em_cfg["otpEnabled"])
            ]
            # Anti-lockout guard: never leave user with zero usable ways to sign back in
            if not has_password and len(usable_remaining) == 0:
                self.send_json(400, {"ok": False, "error": "这是你当前唯一可用的登录方式，请先在下方设置登录口令后再解绑"})
                return
            removed = DB.unlink_identity(provider, key)
            if not removed:
                self.send_json(404, {"ok": False, "error": "该登录方式尚未绑定"})
                return
            DB.record_security_event("identity_unlinked", actor=prof.get("name", key), ip=self.get_client_ip(), detail=provider)

        self.send_json(200, {"ok": True, "provider": provider, "identities": DB.list_user_identities(key)})

    def handle_ugc_report_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        rep = DB.create_ugc_report(
            payload.get("targetType", ""),
            payload.get("targetId", ""),
            payload.get("targetAuthor", ""),
            payload.get("reason", "inappropriate"),
            payload.get("reporter", "guest"),
            payload.get("snippet", ""),
        )
        if not rep:
            self.send_json(400, {"ok": False, "error": "举报类型无效"})
            return
        DB.record_security_event("ugc_report", actor=str(payload.get("reporter", "guest"))[:32], ip=self.get_client_ip(), detail=f"{rep['targetType']}:{rep['targetId']} ({rep['reason']})")
        issue = DB.create_issue(
            source="ugc_report",
            category="report",
            message=f"[{rep['targetType']}:{rep['targetId']}] {rep['reason']} · {str(rep.get('snippet') or '')[:240]}",
            reporter=str(payload.get("reporter", "guest"))[:48],
            priority="high",
        )
        threading.Thread(target=push_ugc_report_to_telegram, args=(rep, issue), daemon=True).start()
        self.send_json(200, {"ok": True, "report": rep})

    def handle_user_block_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        action = str(payload.get("action", "block")).strip().lower()
        target = str(payload.get("target", "")).strip()[:16]
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, key, _ = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
        if action in ("block", "unblock"):
            if not target or target.lower() == key:
                self.send_json(400, {"ok": False, "error": "屏蔽目标无效"})
                return
            DB.set_user_block(key, target.lower(), blocked=(action == "block"))
        blocked_keys = DB.list_blocked_users(key)
        blocked_profiles = []
        with LOCK:
            profs_map = load_json(PROFILE_FILE, {})
            if not isinstance(profs_map, dict):
                profs_map = {}
            for bk in blocked_keys:
                pr = profs_map.get(bk) if isinstance(profs_map.get(bk), dict) else None
                blocked_profiles.append({
                    "key": bk,
                    "name": (pr.get("name") if pr else "") or bk,
                    "avatar": (pr.get("avatar") if pr else "") or "tile2048",
                })
        self.send_json(200, {
            "ok": True,
            "blockedUsers": blocked_keys,
            "blockedProfiles": blocked_profiles,
        })

    def handle_feedback_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        category = str(payload.get("category", "建议")).strip()[:20] or "建议"
        message = str(payload.get("message", "")).strip()[:600]
        contact = str(payload.get("contact", "")).strip()[:80]
        diag = str(payload.get("diag", "")).strip()[:240]
        if not message:
            self.send_json(400, {"ok": False, "error": "请填写反馈内容"})
            return
        ok_m, err_m = moderation.check_text(message + " " + contact)
        if not ok_m:
            self.send_json(400, {"ok": False, "error": "反馈内容" + err_m})
            return

        issue = DB.create_issue(
            source="web_feedback",
            category=category,
            message=message,
            reporter=contact or "匿名玩家",
            diag=diag,
        )
        item = {
            "id": uuid.uuid4().hex[:10],
            "issueId": issue["id"] if issue else 0,
            "issueCode": f"#{issue['code']}" if issue else "",
            "category": category,
            "message": message,
            "contact": contact,
            "diag": diag,
            "date": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
        }

        with LOCK:
            items = load_json(FEEDBACK_FILE, [])
            if not isinstance(items, list):
                items = []
            items.insert(0, item)
            save_json(FEEDBACK_FILE, items[:200])

        threading.Thread(target=push_feedback_to_telegram, args=(item,), daemon=True).start()
        self.send_json(200, {
            "ok": True,
            "id": item["id"],
            "issueId": item["issueId"],
            "issueCode": issue["code"] if issue else "",
        })

    def handle_chat_post(self):
        client_ip = self.get_client_ip()
        now = time.time()
        with LOCK:
            if len(CHAT_RATE) > 200:
                stale_ips = [ip for ip, ts_list in CHAT_RATE.items() if not ts_list or now - ts_list[-1] >= 60]
                for ip in stale_ips:
                    CHAT_RATE.pop(ip, None)
            recent = [t for t in CHAT_RATE.get(client_ip, []) if now - t < 60]
            if len(recent) >= 15:
                self.send_json(429, {"ok": False, "error": "提问太快啦，请稍等一分钟再试~"})
                return
            recent.append(now)
            CHAT_RATE[client_ip] = recent

        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        raw_msgs = payload.get("messages")
        if not isinstance(raw_msgs, list) or not raw_msgs:
            self.send_json(400, {"ok": False, "error": "消息不能为空"})
            return

        cleaned = [{"role": "system", "content": SUPPORT_SYSTEM_PROMPT}]
        for m in raw_msgs[-8:]:
            if not isinstance(m, dict):
                continue
            role = m.get("role")
            if role not in ("user", "assistant"):
                continue
            content = str(m.get("content", "")).strip()[:500]
            if content:
                cleaned.append({"role": role, "content": content})

        if len(cleaned) <= 1:
            self.send_json(400, {"ok": False, "error": "消息不能为空"})
            return

        api_key, model = get_glm_config()
        last_user_msg = cleaned[-1]["content"] if cleaned else ""
        if not api_key:
            self.send_json(200, {
                "ok": True,
                "configured": False,
                "fallback": "local_faq",
                "reply": build_local_faq_reply(last_user_msg),
            })
            return

        req_body = json.dumps({
            "model": model,
            "messages": cleaned,
            "temperature": 0.6,
            "max_tokens": 350,
        }, ensure_ascii=False).encode("utf-8")

        req = urllib.request.Request(
            GLM_ENDPOINT,
            data=req_body,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            method="POST",
        )

        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            reply = (
                data.get("choices", [{}])[0]
                .get("message", {})
                .get("content", "")
                .strip()
            )
            if not reply:
                reply = build_local_faq_reply(last_user_msg)
            self.send_json(200, {"ok": True, "configured": True, "reply": reply})
        except Exception:
            self.send_json(200, {
                "ok": True,
                "configured": True,
                "fallback": "local_faq",
                "reply": build_local_faq_reply(last_user_msg),
            })

    def enrich_friends_list(self, friend_names, profiles, lb_entries, blocked_set=None):
        blocked_lower = set(blocked_set or set())
        now = time.time()
        online_keys = set()
        for r in LIVE_GAMES.values():
            if now - float(r.get("updatedAt", 0)) <= LIVE_ROOM_TTL:
                rn = str(r.get("name", "")).strip().lower()
                if rn:
                    online_keys.add(rn)
        lb_best = {}
        for e in lb_entries:
            k = str(e.get("name", "")).strip().lower()
            if not k:
                continue
            sc = int(e.get("score", 0))
            mt = int(e.get("maxTile", 2))
            if k not in lb_best or sc > lb_best[k]["bestScore"]:
                lb_best[k] = {"name": e.get("name", ""), "bestScore": sc, "bestTile": mt}

        result = []
        seen = set()
        for raw_name in friend_names:
            fname = str(raw_name).strip()[:16]
            key = fname.lower()
            if not key or key in seen:
                continue
            seen.add(key)
            prof = profiles.get(key)
            lb = lb_best.get(key)
            best_score = 0
            best_tile = 2
            display_name = fname
            games = 0
            avatar = "tile2048"
            elo = 1200
            if prof:
                display_name = prof.get("name", fname)
                avatar = prof.get("avatar", "tile2048") or "tile2048"
                elo = int(prof.get("elo", 1200) or 1200)
                pdata = prof.get("data", {})
                best_score = max(best_score, int(pdata.get("bestScore", 0)))
                best_tile = max(best_tile, int(pdata.get("bestTile", 2)))
                games = int(pdata.get("analytics", {}).get("games", 0))
            if lb:
                if not prof:
                    display_name = lb["name"] or fname
                best_score = max(best_score, lb["bestScore"])
                best_tile = max(best_tile, lb["bestTile"])
            result.append({
                "name": display_name,
                "avatar": avatar,
                "bestScore": best_score,
                "bestTile": best_tile,
                "games": games,
                "elo": elo,
                "online": key in online_keys,
                "isBlocked": key in blocked_lower,
                "hasAccount": bool(prof),
            })
        result.sort(key=lambda x: (int(x["isBlocked"]), -int(x["online"]), -x["bestScore"], -x["bestTile"]))
        return result

    def handle_friends_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        action = str(payload.get("action", "list")).strip()
        name = str(payload.get("name", "")).strip()[:16]
        pin = str(payload.get("pin", "")).strip()
        target = str(payload.get("target", "")).strip()[:16]

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            lb_entries = load_json(LB_FILE, [])
            if not isinstance(lb_entries, list):
                lb_entries = []

            # Guest lookup mode: enrich a client-supplied local friend list
            raw_tok = self._get_request_session_token(payload)
            if not raw_tok and (not name or not pin):
                local_list = payload.get("localFriends")
                if not isinstance(local_list, list):
                    local_list = []
                enriched = self.enrich_friends_list(local_list[:50], profiles, lb_entries)
                self.send_json(200, {"ok": True, "mode": "guest", "friends": enriched})
                return

            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return

            friends = prof.get("friends")
            if not isinstance(friends, list):
                friends = []
            my_blocked = set(DB.list_blocked_users(key))

            if action == "add":
                if not target:
                    self.send_json(400, {"ok": False, "error": "请输入好友昵称"})
                    return
                ok_tn, clean_target, err_tn = moderation.validate_nickname(target)
                if not ok_tn:
                    self.send_json(400, {"ok": False, "error": err_tn})
                    return
                target = clean_target
                if target.lower() == key:
                    self.send_json(400, {"ok": False, "error": "不能添加自己为好友哦"})
                    return
                if target.lower() in my_blocked:
                    self.send_json(409, {"ok": False, "error": "你已拉黑该玩家，请先在屏蔽名单中解除拉黑再添加好友"})
                    return
                if all(str(f).lower() != target.lower() for f in friends):
                    friends.append(target)
                    prof["friends"] = friends[:50]
                    profiles[key] = prof
                    save_json(PROFILE_FILE, profiles)
            elif action == "remove":
                friends = [f for f in friends if str(f).lower() != target.lower()]
                prof["friends"] = friends
                profiles[key] = prof
                save_json(PROFILE_FILE, profiles)

            enriched = self.enrich_friends_list(friends, profiles, lb_entries, blocked_set=my_blocked)
            self.send_json(200, {
                "ok": True,
                "mode": "account",
                "friends": enriched,
                "blockedUsers": sorted(my_blocked),
            })

    def handle_friend_chat_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        action = str(payload.get("action", "fetch")).strip()
        name = str(payload.get("name", "")).strip()[:16]
        pin = str(payload.get("pin", "")).strip()
        peer = str(payload.get("peer", "")).strip()[:16]
        if not peer:
            self.send_json(400, {"ok": False, "error": "缺少好友昵称"})
            return

        peer_key = peer.lower()

        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
            thread_key = "::".join(sorted([key, peer_key]))

            all_threads = load_json(FRIEND_MSG_FILE, {})
            if not isinstance(all_threads, dict):
                all_threads = {}
            msgs = all_threads.get(thread_key, [])
            if not isinstance(msgs, list):
                msgs = []

            if action == "send":
                if DB.is_blocked_between(key, peer_key):
                    self.send_json(403, {"ok": False, "error": "双方存在屏蔽关系，无法发送私聊消息"})
                    return
                text = str(payload.get("text", "")).strip()[:300]
                if not text:
                    self.send_json(400, {"ok": False, "error": "消息不能为空"})
                    return
                ok_t, err_t = moderation.check_text(text)
                if not ok_t:
                    self.send_json(400, {"ok": False, "error": "消息" + err_t})
                    return
                msg = {
                    "id": uuid.uuid4().hex[:10],
                    "from": prof.get("name", name),
                    "text": text,
                    "time": datetime.datetime.now().strftime("%m-%d %H:%M"),
                }
                msgs.append(msg)
                msgs = msgs[-100:]
                all_threads[thread_key] = msgs
                save_json(FRIEND_MSG_FILE, all_threads)

            blocked_by_me = peer_key in set(DB.list_blocked_users(key))
            blocked_by_peer = key in set(DB.list_blocked_users(peer_key))
            self.send_json(200, {
                "ok": True,
                "peer": peer,
                "messages": msgs[-80:],
                "blockedByMe": blocked_by_me,
                "blockedByPeer": blocked_by_peer,
            })

    def prune_live_games_locked(self, now):
        expired = [rid for rid, r in LIVE_GAMES.items() if now - r["updatedAt"] > LIVE_ROOM_TTL]
        for rid in expired:
            LIVE_GAMES.pop(rid, None)
        for room in LIVE_GAMES.values():
            viewers = room.get("viewers") or {}
            stale_v = [vid for vid, ts in viewers.items() if now - ts > LIVE_VIEWER_TTL]
            for vid in stale_v:
                viewers.pop(vid, None)
        if len(LIVE_GAMES) > MAX_LIVE_ROOMS:
            oldest = sorted(LIVE_GAMES.items(), key=lambda kv: kv[1]["updatedAt"])
            for rid, _ in oldest[:len(LIVE_GAMES) - MAX_LIVE_ROOMS]:
                LIVE_GAMES.pop(rid, None)

    def handle_live_rooms_get(self):
        now = time.time()
        with LOCK:
            self.prune_live_games_locked(now)
            rooms = []
            for r in LIVE_GAMES.values():
                rooms.append({
                    "roomId": r["roomId"],
                    "name": r["name"],
                    "mode": r["mode"],
                    "isEndgame": r["isEndgame"],
                    "isBot": False,
                    "score": r["score"],
                    "maxTile": r["maxTile"],
                    "moves": r["moves"],
                    "gameOver": r["gameOver"],
                    "viewersCount": len(r["viewers"]),
                    "agoSec": max(0, int(now - r["updatedAt"])),
                })
        rooms.extend(BOT_ARENA.get_room_summaries(now))
        rooms.sort(key=lambda x: (bool(x.get("isBot", False)), -x["viewersCount"], -x["score"], x["agoSec"]))
        self.send_json(200, {"ok": True, "rooms": rooms})

    def handle_live_room_get(self, room_id, viewer_id):
        if not room_id:
            self.send_json(400, {"ok": False, "error": "缺少房间号"})
            return
        now = time.time()
        if BOT_ARENA.has_room(room_id):
            snap = BOT_ARENA.get_room_snapshot(room_id, viewer_id, now)
            if snap:
                self.send_json(200, {"ok": True, "room": snap})
                return
        with LOCK:
            self.prune_live_games_locked(now)
            room = LIVE_GAMES.get(room_id)
            if not room:
                self.send_json(404, {"ok": False, "error": "该对局已结束或主播已关闭观战"})
                return
            if viewer_id and viewer_id != room_id:
                room["viewers"][viewer_id] = now
            delay_sec = int(room.get("spectateDelaySec") or 0)
            chosen_state = room
            if delay_sec > 0 and viewer_id != room_id and room.get("history"):
                cutoff = now - delay_sec
                past = [h for h in room["history"] if h["ts"] <= cutoff]
                if past:
                    chosen_state = past[-1]
                else:
                    chosen_state = room["history"][0]
            snapshot = {
                "roomId": room["roomId"],
                "name": room["name"],
                "mode": room["mode"],
                "isEndgame": room["isEndgame"],
                "isBot": False,
                "score": chosen_state["score"],
                "maxTile": chosen_state["maxTile"],
                "moves": chosen_state["moves"],
                "grid": chosen_state["grid"],
                "gameOver": chosen_state["gameOver"],
                "spectateDelaySec": delay_sec,
                "viewersCount": len(room["viewers"]),
                "cheers": room["cheers"][-10:],
                "agoSec": max(0, int(now - room["updatedAt"])),
            }
        self.send_json(200, {"ok": True, "room": snapshot})

    def handle_live_push_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return

        room_id = str(payload.get("roomId", "")).strip()[:32]
        if not room_id:
            self.send_json(400, {"ok": False, "error": "Missing roomId"})
            return

        allow = payload.get("allowSpectate", True)
        now = time.time()
        with LOCK:
            self.prune_live_games_locked(now)
            if not allow:
                LIVE_GAMES.pop(room_id, None)
                self.send_json(200, {"ok": True, "live": False, "viewersCount": 0, "cheers": []})
                return

            raw_grid = payload.get("grid")
            if not isinstance(raw_grid, list) or not (3 <= len(raw_grid) <= 6):
                self.send_json(400, {"ok": False, "error": "Invalid grid"})
                return
            gsize = len(raw_grid)
            clean_grid = []
            for row in raw_grid:
                if not isinstance(row, list) or len(row) != gsize:
                    self.send_json(400, {"ok": False, "error": "Invalid grid row"})
                    return
                clean_row = []
                for v in row:
                    try:
                        iv = max(-3, min(514229, int(v)))
                    except (TypeError, ValueError):
                        iv = 0
                    clean_row.append(iv)
                clean_grid.append(clean_row)

            name = str(payload.get("name", "")).strip()[:16] or "匿名玩家"
            mode = str(payload.get("mode", "normal")).strip()[:16]
            if mode not in (
                "normal", "ranked", "speeddeath", "master", "obstacle", "endgame", "custom", "daily", "blitz",
                "roguelike", "items", "gravity", "goal", "fibonacci", "fog", "fever", "mirror", "icemelt",
                "blackhole", "chainsurge", "goldenrush", "quantum", "magnet", "wildcard", "dual", "battle", "pvp", "cube3d"
            ):
                mode = "normal"
            try:
                score = max(0, int(payload.get("score", 0)))
                max_tile = max(2, int(payload.get("maxTile", 2)))
                moves = max(0, int(payload.get("moves", 0)))
            except (TypeError, ValueError):
                score, max_tile, moves = 0, 2, 0

            existing = LIVE_GAMES.get(room_id)
            viewers = existing["viewers"] if existing else {}
            cheers = existing["cheers"] if existing else []
            history = existing.get("history", []) if existing else []
            try:
                delay_sec = max(0, min(60, int(payload.get("spectateDelaySec", 0) or 0)))
            except (TypeError, ValueError):
                delay_sec = 0
            history.append({
                "ts": now,
                "score": score,
                "maxTile": max_tile,
                "moves": moves,
                "grid": clean_grid,
                "gameOver": bool(payload.get("gameOver", False)),
            })
            history = [h for h in history if now - h["ts"] <= 75][-40:]

            LIVE_GAMES[room_id] = {
                "roomId": room_id,
                "name": name,
                "mode": mode,
                "isEndgame": bool(payload.get("isEndgame", False)),
                "score": score,
                "maxTile": max_tile,
                "moves": moves,
                "grid": clean_grid,
                "gameOver": bool(payload.get("gameOver", False)),
                "spectateDelaySec": delay_sec,
                "history": history,
                "updatedAt": now,
                "viewers": viewers,
                "cheers": cheers,
            }
            v_count = len(viewers)
            recent_cheers = cheers[-5:]

        self.send_json(200, {"ok": True, "live": True, "viewersCount": v_count, "cheers": recent_cheers})

    def handle_live_cheer_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return

        room_id = str(payload.get("roomId", "")).strip()[:32]
        sender = str(payload.get("from", "")).strip()[:16] or "观战观众"
        text = str(payload.get("text", "")).strip()[:24]
        if not room_id or not text:
            self.send_json(400, {"ok": False, "error": "内容不能为空"})
            return
        ok_c, err_c = moderation.check_text(sender + " " + text)
        if not ok_c:
            self.send_json(400, {"ok": False, "error": err_c})
            return

        now = time.time()
        if BOT_ARENA.has_room(room_id):
            cheers = BOT_ARENA.add_cheer(room_id, sender, text, now)
            if cheers is not None:
                self.send_json(200, {"ok": True, "cheers": cheers})
                return
        with LOCK:
            self.prune_live_games_locked(now)
            room = LIVE_GAMES.get(room_id)
            if not room:
                self.send_json(404, {"ok": False, "error": "该对局已结束"})
                return
            room["cheers"].append({
                "id": uuid.uuid4().hex[:8],
                "from": sender,
                "text": text,
                "time": datetime.datetime.now().strftime("%H:%M:%S"),
            })
            room["cheers"] = room["cheers"][-12:]
            cheers = list(room["cheers"][-10:])

        self.send_json(200, {"ok": True, "cheers": cheers})

    def handle_support_messages_get(self, session_id):
        if not session_id:
            self.send_json(200, {"ok": True, "sessionId": "", "messages": []})
            return
        if get_support_upstream_url() and not get_telegram_poll_enabled():
            try:
                st, data = proxy_support_upstream("GET", f"/api/support/messages?sessionId={quote(session_id)}")
                self.send_json(st, data)
                return
            except Exception as exc:
                write_log(f"[Support] Upstream GET fallback: {exc}")
        with LOCK:
            store = load_support_store_locked()
            sess = store["sessions"].get(session_id)
            msgs = list(sess.get("messages", [])) if isinstance(sess, dict) else []
        self.send_json(200, {"ok": True, "sessionId": session_id, "messages": msgs[-50:]})

    def handle_support_send_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "请求格式无效"})
            return

        if get_support_upstream_url() and not get_telegram_poll_enabled():
            try:
                st, data = proxy_support_upstream("POST", "/api/support/send", payload)
                self.send_json(st, data)
                return
            except Exception as exc:
                write_log(f"[Support] Upstream POST fallback: {exc}")

        session_id = str(payload.get("sessionId", "")).strip()[:24]
        if not session_id:
            session_id = uuid.uuid4().hex[:8]
        name = str(payload.get("name", "")).strip()[:24] or "匿名玩家"
        category = str(payload.get("category", "在线咨询")).strip()[:16] or "在线咨询"
        text = str(payload.get("text", "")).strip()[:600]
        if not text:
            self.send_json(400, {"ok": False, "error": "请输入消息或反馈内容"})
            return
        ok_s, err_s = moderation.check_text(name + " " + text)
        if not ok_s:
            self.send_json(400, {"ok": False, "error": err_s})
            return

        now_str = datetime.datetime.now().strftime("%m-%d %H:%M")
        msg = {
            "id": uuid.uuid4().hex[:10],
            "from": "user",
            "senderName": name,
            "category": category,
            "text": text,
            "time": now_str,
        }

        with LOCK:
            store = load_support_store_locked()
            sess = store["sessions"].get(session_id)
            if not isinstance(sess, dict):
                sess = {"name": name, "category": category, "messages": [], "updatedTs": time.time()}
            sess["name"] = name
            sess["category"] = category
            sess["updatedTs"] = time.time()
            sess.setdefault("messages", []).append(msg)
            sess["messages"] = sess["messages"][-50:]
            store["sessions"][session_id] = sess
            store["lastSessionId"] = session_id
            save_support_store_locked(store)

            # Also mirror into feedback.json so all player reports stay archived together
            fb_items = load_json(FEEDBACK_FILE, [])
            if not isinstance(fb_items, list):
                fb_items = []
            fb_items.insert(0, {
                "id": msg["id"],
                "sessionId": session_id,
                "category": category,
                "message": text,
                "contact": name,
                "date": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
            })
            save_json(FEEDBACK_FILE, fb_items[:200])
            msgs_out = list(sess["messages"])

        DB.create_issue(
            source="legacy_support",
            category=category,
            message=text,
            reporter=name,
        )
        threading.Thread(
            target=push_support_to_telegram,
            args=(session_id, name, category, text, now_str),
            daemon=True,
        ).start()
        self.send_json(200, {"ok": True, "sessionId": session_id, "messages": msgs_out})

    def handle_telemetry_event_post(self):
        if (self.headers.get("DNT") or "").strip() == "1" or (self.headers.get("Sec-GPC") or "").strip() == "1":
            self.send_json(200, {"ok": True, "optedOut": True})
            return
        uk = self._require_authed_user_key()
        if uk and DB.get_user_privacy(uk).get("analyticsOptOut"):
            self.send_json(200, {"ok": True, "optedOut": True})
            return
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        host_hdr = (self.headers.get("Host") or "").lower()
        # Derive env strictly from server host (never trust client-supplied env)
        inferred_env = "dev" if ("127.0.0.1" in host_hdr or "localhost" in host_hdr) else "prod"
        ua_low = (self.headers.get("User-Agent") or "").lower()
        is_bot = any(tok in ua_low for tok in ("bot", "crawler", "spider", "headless", "curl/", "wget/"))
        ok = DB.record_telemetry(
            payload.get("eventType", ""),
            payload.get("category", ""),
            payload.get("label", ""),
            payload.get("value", 0),
            payload.get("sessionId", ""),
            env=inferred_env,
            is_bot=is_bot,
        )
        self.send_json(200 if ok else 400, {"ok": ok})

    def handle_telemetry_error_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        ua = self.headers.get("User-Agent", "")
        ok = DB.record_client_error(
            payload.get("message", ""),
            payload.get("source", ""),
            payload.get("line", 0),
            payload.get("col", 0),
            ua,
        )
        self.send_json(200 if ok else 400, {"ok": ok})

    def handle_workshop_create_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        raw_grid = payload.get("matrix")
        if not isinstance(raw_grid, list) or not (3 <= len(raw_grid) <= 6):
            self.send_json(400, {"ok": False, "error": "棋盘尺寸需在 3x3 至 6x6 之间"})
            return
        n = len(raw_grid)
        clean_mat = []
        for row in raw_grid:
            if not isinstance(row, list) or len(row) != n:
                self.send_json(400, {"ok": False, "error": "棋盘行数据格式无效"})
                return
            clean_row = []
            for v in row:
                try:
                    iv = int(v)
                except (TypeError, ValueError):
                    iv = 0
                if iv < -9 or iv > 131072:
                    iv = 0
                clean_row.append(iv)
            clean_mat.append(clean_row)
        ws_author = str(payload.get("author", "")).strip() or "匿名创作者"
        ws_title = str(payload.get("title", "")).strip() or "自定义残局"
        ok_w, err_w = moderation.check_text(ws_author + " " + ws_title)
        if not ok_w:
            self.send_json(400, {"ok": False, "error": "关卡标题或作者名" + err_w})
            return
        lvl = DB.create_workshop_level(
            ws_author,
            ws_title,
            n,
            payload.get("spawn4Prob", 0.1),
            payload.get("goalTile", 2048),
            clean_mat,
            rules=payload.get("rules"),
            category=payload.get("category", "puzzle"),
            tags=payload.get("tags"),
            parent_id=payload.get("parentId", ""),
        )
        self.send_json(200, {"ok": True, "level": lvl})

    def handle_workshop_update_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "author")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
        ok_u, res_u = DB.update_workshop_level(
            payload.get("id", ""),
            prof.get("name", key),
            title=payload.get("title"),
            matrix=payload.get("matrix"),
            rules=payload.get("rules"),
            spawn4_prob=payload.get("spawn4Prob"),
            goal_tile=payload.get("goalTile"),
            category=payload.get("category"),
            tags=payload.get("tags"),
        )
        if not ok_u:
            self.send_json(403, {"ok": False, "error": str(res_u)})
            return
        self.send_json(200, {"ok": True, "version": res_u})

    def handle_workshop_rate_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
        comment = str(payload.get("comment") or "").strip()[:200]
        if comment:
            ok_c, err_c = moderation.check_text(comment)
            if not ok_c:
                self.send_json(400, {"ok": False, "error": "评论内容" + err_c})
                return
        ok_r, err_r, res = DB.rate_workshop_level(
            payload.get("id", ""), key, prof.get("name", key), payload.get("rating", 5), comment=comment
        )
        if not ok_r:
            self.send_json(404, {"ok": False, "error": err_r})
            return
        self.send_json(200, {"ok": True, **res})

    def handle_workshop_bookmark_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
        bookmarked = DB.toggle_workshop_bookmark(key, payload.get("id", ""))
        self.send_json(200, {"ok": True, "bookmarked": bookmarked, "bookmarkedIds": DB.list_user_bookmark_ids(key)})

    def handle_seasons_get(self):
        def _elo_tier(elo):
            e = int(elo or 1200)
            if e >= 1800: return {"id": "grandmaster", "zh": "传奇宗师", "en": "Grandmaster", "min": 1800}
            if e >= 1600: return {"id": "diamond", "zh": "钻石大师", "en": "Diamond", "min": 1600}
            if e >= 1400: return {"id": "platinum", "zh": "铂金高手", "en": "Platinum", "min": 1400}
            if e >= 1250: return {"id": "gold", "zh": "黄金棋手", "en": "Gold", "min": 1250}
            if e >= 1100: return {"id": "silver", "zh": "白银新锐", "en": "Silver", "min": 1100}
            return {"id": "bronze", "zh": "青铜启航", "en": "Bronze", "min": 0}
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            rows = []
            for p in profiles.values():
                if not isinstance(p, dict) or not str(p.get("name", "")).strip():
                    continue
                wins, losses, draws = int(p.get("pvpWins", 0)), int(p.get("pvpLosses", 0)), int(p.get("pvpDraws", 0))
                elo = int(p.get("elo", 1200))
                if wins + losses + draws <= 0 and elo == 1200:
                    continue
                rows.append({
                    "name": str(p["name"]), "avatar": p.get("avatar") or "tile2048", "title": p.get("title") or "",
                    "elo": elo, "tier": _elo_tier(elo), "wins": wins, "losses": losses, "draws": draws,
                    "winRate": round(wins / max(1, wins + losses + draws) * 100, 1),
                })
        rows.sort(key=lambda r: (-r["elo"], -r["wins"]))
        now_dt = datetime.datetime.now(datetime.timezone.utc)
        q = (now_dt.month - 1) // 3 + 1
        season_id = f"S{now_dt.year}Q{q}"
        self.send_json(200, {
            "ok": True,
            "currentSeason": {
                "id": season_id,
                "title": f"{now_dt.year} Q{q} 排位赛季 · 几何荣耀",
                "titleEn": f"{now_dt.year} Q{q} Ranked Season · Geometric Glory",
                "tiers": [
                    {"id": "bronze", "zh": "青铜启航", "en": "Bronze", "min": 0},
                    {"id": "silver", "zh": "白银新锐", "en": "Silver", "min": 1100},
                    {"id": "gold", "zh": "黄金棋手", "en": "Gold", "min": 1250},
                    {"id": "platinum", "zh": "铂金高手", "en": "Platinum", "min": 1400},
                    {"id": "diamond", "zh": "钻石大师", "en": "Diamond", "min": 1600},
                    {"id": "grandmaster", "zh": "传奇宗师", "en": "Grandmaster", "min": 1800},
                ],
                "standings": rows[:30],
            },
            "pastSeasons": DB.list_season_archives(),
        })

    def handle_tournament_create_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        title = str(payload.get("title") or "").strip() or "玩家自定义同种赛"
        creator = str(payload.get("creator") or "Player").strip()[:16]
        ok_t, err_t = moderation.check_text(title + " " + creator)
        if not ok_t:
            self.send_json(400, {"ok": False, "error": "赛事标题" + err_t})
            return
        t = DB.create_tournament(
            title=title,
            creator=creator,
            fmt=str(payload.get("format") or "async_seed"),
            mode_key=str(payload.get("modeKey") or "normal"),
            board_size=payload.get("boardSize", 4),
            seed=str(payload.get("seed") or ""),
            rules=payload.get("rules"),
            is_public=bool(payload.get("isPublic", True)),
            duration_hours=payload.get("durationHours", 72),
        )
        self.send_json(200, {"ok": True, "tournament": t})

    def handle_tournament_submit_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        tid = str(payload.get("tournamentId") or "").strip()[:32]
        name = str(payload.get("name") or "").strip()[:16]
        ok_n, clean_name, err_n = moderation.validate_nickname(name)
        if not ok_n:
            self.send_json(400, {"ok": False, "error": err_n})
            return
        try:
            score = max(0, int(payload.get("score") or 0))
            max_tile = max(2, int(payload.get("maxTile") or 2))
            moves = max(0, int(payload.get("moves") or 0))
            dur = max(0, int(payload.get("durationSec") or 0))
        except (TypeError, ValueError):
            self.send_json(400, {"ok": False, "error": "成绩格式无效"})
            return
        if score > 2500000 or (score > 400 and moves <= 0) or (moves > 0 and score > moves * 1200 + max_tile * 16):
            self.send_json(400, {"ok": False, "error": "成绩校验异常"})
            return
        ok_s, err_s, trn = DB.submit_tournament_score(
            tid, clean_name.lower(), clean_name, str(payload.get("avatar") or "tile2048"), score, max_tile, moves, dur
        )
        if not ok_s:
            self.send_json(400, {"ok": False, "error": err_s})
            return
        self.send_json(200, {"ok": True, "tournament": trn})

    def handle_social_follow_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        target = str(payload.get("target") or "").strip()[:16]
        if not target:
            self.send_json(400, {"ok": False, "error": "缺少关注目标"})
            return
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            ok_a, code_a, err_a, key, _ = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
        ok_f, res_f = DB.toggle_follow(key, target)
        if not ok_f:
            self.send_json(400, {"ok": False, "error": str(res_f)})
            return
        self.send_json(200, {"ok": True, **res_f})

    def handle_creator_profile_get(self, req_name):
        if not req_name:
            self.send_json(400, {"ok": False, "error": "缺少玩家名称"})
            return
        key = req_name.lower()
        raw_tok = self._get_request_session_token()
        viewer = DB.lookup_session(hash_session_token(raw_tok)) if raw_tok else ""
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            prof = profiles.get(key) if isinstance(profiles, dict) else None
        levels = DB.list_workshop_levels(40, sort="hot", author=req_name)
        fstats = DB.get_follow_stats(key, viewer_key=viewer)
        wrs = [w for w in DB.get_world_records()["current"] if w["name"].lower() == key]
        p_data = (prof or {}).get("data", {}) if isinstance(prof, dict) else {}
        self.send_json(200, {
            "ok": True,
            "creator": {
                "name": (prof or {}).get("name", req_name) if isinstance(prof, dict) else req_name,
                "avatar": (prof or {}).get("avatar", "tile2048") if isinstance(prof, dict) else "tile2048",
                "title": (prof or {}).get("title", "") if isinstance(prof, dict) else "",
                "elo": int((prof or {}).get("elo", 1200)) if isinstance(prof, dict) else 1200,
                "bestScore": int(p_data.get("bestScore", 0)),
                "bestTile": int(p_data.get("bestTile", 2)),
                "games": int((p_data.get("analytics") or {}).get("games", 0)),
                "followersCount": fstats["followersCount"],
                "followingCount": fstats["followingCount"],
                "isFollowing": fstats["isFollowing"],
                "totalPlays": sum(int(l.get("plays", 0)) for l in levels),
                "totalLikes": sum(int(l.get("likes", 0)) for l in levels),
                "worldRecords": wrs,
                "levels": levels,
            },
        })

    def handle_profile_compare_get(self, a_name, b_name):
        if not a_name or not b_name:
            self.send_json(400, {"ok": False, "error": "请提供两位对比玩家昵称"})
            return
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            def _pack(nm):
                p = profiles.get(nm.lower())
                if not isinstance(p, dict):
                    return {"name": nm, "exists": False, "avatar": "tile2048", "elo": 1200, "bestScore": 0, "bestTile": 2, "games": 0, "avgScore": 0, "pvpWins": 0, "pvpLosses": 0, "milestones": {}}
                d = p.get("data", {}) if isinstance(p.get("data"), dict) else {}
                an = d.get("analytics", {}) if isinstance(d.get("analytics"), dict) else {}
                g = int(an.get("games", 0))
                ts = int(an.get("totalScore", 0))
                return {
                    "name": p.get("name", nm), "exists": True, "avatar": p.get("avatar", "tile2048"),
                    "title": p.get("title", ""), "elo": int(p.get("elo", 1200)),
                    "bestScore": int(d.get("bestScore", 0)), "bestTile": int(d.get("bestTile", 2)),
                    "games": g, "avgScore": round(ts / g) if g > 0 else 0,
                    "totalMoves": int(an.get("totalMoves", 0)),
                    "pvpWins": int(p.get("pvpWins", 0)), "pvpLosses": int(p.get("pvpLosses", 0)),
                    "milestones": an.get("milestones", {}),
                }
            pa, pb = _pack(a_name), _pack(b_name)
        self.send_json(200, {"ok": True, "playerA": pa, "playerB": pb})

    def handle_club_create_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
        nm = str(payload.get("clubName") or payload.get("title") or "").strip()
        tag = str(payload.get("tag") or "").strip()
        desc = str(payload.get("description") or "").strip()
        ok_m, err_m = moderation.check_text(nm + " " + tag + " " + desc)
        if not ok_m:
            self.send_json(400, {"ok": False, "error": "俱乐部信息" + err_m})
            return
        ok_c, err_c, club = DB.create_club(nm, tag, desc, key, prof.get("name", key))
        if not ok_c:
            self.send_json(400, {"ok": False, "error": err_c})
            return
        self.send_json(200, {"ok": True, "club": club})

    def handle_club_action_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            ok_a, code_a, err_a, key, prof = self._authenticate_account_locked(profiles, payload, "name")
            if not ok_a:
                self.send_json(code_a, {"ok": False, "error": err_a})
                return
        cid = str(payload.get("clubId") or "").strip()[:32]
        code = str(payload.get("inviteCode") or "").strip()[:16]
        if not cid and code:
            found = DB.get_club(invite_code=code)
            if not found:
                self.send_json(404, {"ok": False, "error": "邀请码无效"})
                return
            cid = found["id"]
        act = str(payload.get("action") or "join").strip().lower()
        ok_j, err_j, club = DB.join_or_leave_club(cid, key, prof.get("name", key), action=act, weekly_score=payload.get("weeklyScore"))
        if not ok_j:
            self.send_json(404, {"ok": False, "error": err_j})
            return
        self.send_json(200, {"ok": True, "club": club})

    def handle_ai_experiment_save_post(self):
        try:
            payload = self.read_json_body(max_bytes=65536)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        title = str(payload.get("title") or "AI League Experiment").strip()[:48]
        author = str(payload.get("author") or "AI Researcher").strip()[:16]
        ok_m, err_m = moderation.check_text(title + " " + author)
        if not ok_m:
            self.send_json(400, {"ok": False, "error": "实验标题" + err_m})
            return
        exp = DB.save_ai_experiment(author, title, str(payload.get("seed") or "arena-v14"), payload.get("config"), payload.get("results"))
        self.send_json(200, {"ok": True, "experiment": exp})

    def handle_workshop_stat_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        ok = DB.increment_workshop_stat(payload.get("id", ""), bool(payload.get("cleared", False)))
        self.send_json(200, {"ok": ok})

    def handle_workshop_like_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        lid = str(payload.get("id", "")).strip()[:32]
        if not lid:
            self.send_json(400, {"ok": False, "error": "缺少关卡 ID"})
            return
        dedupe_key = f"ws:{lid}:{self.get_client_ip()}"
        with LOCK:
            if dedupe_key in LIKE_DEDUPE:
                # Idempotent: return current likes without incrementing again
                lvls = DB.list_workshop_levels(sort="new", limit=100)
                cur = next((int(x.get("likes", 0)) for x in lvls if str(x.get("id", "")) == lid), 0)
                self.send_json(200, {"ok": True, "alreadyLiked": True, "likes": cur})
                return
            if len(LIKE_DEDUPE) >= LIKE_DEDUPE_MAX:
                LIKE_DEDUPE.clear()
            LIKE_DEDUPE[dedupe_key] = time.time()
        ok, likes = DB.like_workshop_level(lid)
        self.send_json(200 if ok else 404, {"ok": ok, "likes": likes})

    def prune_pvp_rooms_locked(self, now):
        expired = [code for code, rm in PVP_ROOMS.items() if now - rm["updatedAt"] > PVP_ROOM_TTL]
        for code in expired:
            PVP_ROOMS.pop(code, None)
        if len(PVP_ROOMS) > MAX_PVP_ROOMS:
            oldest = sorted(PVP_ROOMS.items(), key=lambda kv: kv[1]["updatedAt"])
            for code, _ in oldest[:len(PVP_ROOMS) - MAX_PVP_ROOMS]:
                PVP_ROOMS.pop(code, None)

    def _clean_4x4_grid(self, raw_grid):
        if not isinstance(raw_grid, list) or len(raw_grid) != 4:
            return [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]
        out = []
        for row in raw_grid:
            if not isinstance(row, list) or len(row) != 4:
                return [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]
            clean_row = []
            for v in row:
                try:
                    clean_row.append(max(-1, min(131072, int(v))))
                except (TypeError, ValueError):
                    clean_row.append(0)
            out.append(clean_row)
        return out

    @staticmethod
    def _has_4x4_moves(grid):
        if not isinstance(grid, list) or len(grid) != 4:
            return True
        for r in range(4):
            row = grid[r]
            if not isinstance(row, list) or len(row) != 4:
                return True
            for c in range(4):
                v = row[c]
                if v == 0:
                    return True
                if v < 0:
                    continue
                if r < 3 and grid[r + 1][c] == v:
                    return True
                if c < 3 and row[c + 1] == v:
                    return True
        return False

    @staticmethod
    def _compare_pvp_scores(slot_a, pa, slot_b, pb):
        if pa["score"] > pb["score"]:
            return slot_a, "higher_score"
        if pb["score"] > pa["score"]:
            return slot_b, "higher_score"
        return "draw", "draw"

    def _make_pvp_player(self, pid, name, grid=None):
        now = time.time()
        return {
            "playerId": pid,
            "name": name,
            "grid": self._clean_4x4_grid(grid),
            "score": 0,
            "maxTile": 2,
            "moves": 0,
            "gameOver": False,
            "gameOverAt": 0.0,
            "pendingObstacles": [],
            "lastAttackAt": 0.0,
            "lastMoveAt": now,
            "updatedAt": now,
        }

    def _pvp_public_view(self, rm, my_slot):
        opp_slot = "p2" if my_slot == "p1" else "p1"
        me = rm.get(my_slot) or {}
        opp = rm.get(opp_slot)
        now = time.time()
        chase_dl = float(rm.get("chaseDeadline") or 0.0)
        chase_left = max(0, int((chase_dl - now) + 0.999)) if (rm["status"] == "playing" and chase_dl > now) else 0
        return {
            "code": rm["code"],
            "seed": rm.get("seed", ""),
            "ranked": bool(rm.get("ranked", False)),
            "status": rm["status"],
            "winner": rm["winner"],
            "winReason": rm.get("winReason", ""),
            "chaseLeftSec": chase_left,
            "chaseTargetScore": int(rm.get("chaseTargetScore") or 0),
            "chaseSlot": rm.get("chaseSlot", ""),
            "meGameOver": bool(me.get("gameOver", False)),
            "eloResult": rm.get("eloResult"),
            "mySlot": my_slot,
            "opponent": {
                "name": opp["name"],
                "grid": opp["grid"],
                "score": opp["score"],
                "maxTile": opp["maxTile"],
                "moves": opp["moves"],
                "gameOver": opp["gameOver"],
                "offlineSec": max(0, int(now - float(opp.get("updatedAt", now)))),
            } if opp else None,
            "events": rm["events"][-8:],
        }

    def handle_pvp_create_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return

        pid = str(payload.get("playerId", "")).strip()[:32] or ("p_" + uuid.uuid4().hex[:8])
        ok_pn, name, err_pn = moderation.validate_nickname(str(payload.get("name", "")).strip() or "玩家")
        if not ok_pn:
            self.send_json(400, {"ok": False, "error": err_pn})
            return
        quick = bool(payload.get("quickMatch", False))
        ranked = bool(payload.get("ranked", True))
        grid = payload.get("grid")
        now = time.time()

        with LOCK:
            self.prune_pvp_rooms_locked(now)
            if quick:
                for rm in PVP_ROOMS.values():
                    if rm["status"] == "waiting" and rm.get("quickMatch") and bool(rm.get("ranked", True)) == ranked and rm["p1"]["playerId"] != pid:
                        rm["p2"] = self._make_pvp_player(pid, name, grid)
                        rm["status"] = "playing"
                        rm["startedAt"] = now
                        rm["p1"]["updatedAt"] = now
                        rm["p1"]["lastMoveAt"] = now
                        rm["p2"]["updatedAt"] = now
                        rm["p2"]["lastMoveAt"] = now
                        rm["updatedAt"] = now
                        rm["events"].append(f"{name} 加入了{'排位' if ranked else '休闲'}快速匹配，对战开始！")
                        self.send_json(200, {"ok": True, "room": self._pvp_public_view(rm, "p2")})
                        return

            alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
            code = ""
            for _ in range(20):
                cand = "".join(secrets.choice(alphabet) for _ in range(4))
                if cand not in PVP_ROOMS:
                    code = cand
                    break
            if not code:
                self.send_json(503, {"ok": False, "error": "房间已满，请稍后再试"})
                return

            rm = {
                "code": code,
                "seed": "pvp-" + secrets.token_hex(4),
                "ranked": ranked,
                "status": "waiting",
                "startedAt": 0.0,
                "winner": "",
                "winReason": "",
                "chaseDeadline": 0.0,
                "chaseTargetScore": 0,
                "chaseSlot": "",
                "eloResult": None,
                "quickMatch": quick,
                "p1": self._make_pvp_player(pid, name, grid),
                "p2": None,
                "events": [f"{name} 创建了对战房间 {code}，等待对手加入..."],
                "updatedAt": now,
            }
            PVP_ROOMS[code] = rm
            view = self._pvp_public_view(rm, "p1")

        self.send_json(200, {"ok": True, "room": view})

    def handle_pvp_join_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return

        code = str(payload.get("code", "")).strip().upper()[:8]
        pid = str(payload.get("playerId", "")).strip()[:32] or ("p_" + uuid.uuid4().hex[:8])
        ok_pn, name, err_pn = moderation.validate_nickname(str(payload.get("name", "")).strip() or "玩家")
        if not ok_pn:
            self.send_json(400, {"ok": False, "error": err_pn})
            return
        grid = payload.get("grid")
        now = time.time()

        with LOCK:
            self.prune_pvp_rooms_locked(now)
            rm = PVP_ROOMS.get(code)
            if not rm:
                self.send_json(404, {"ok": False, "error": f"房间 {code} 不存在或已过期"})
                return
            if rm["p1"]["playerId"] == pid:
                self.send_json(200, {"ok": True, "room": self._pvp_public_view(rm, "p1")})
                return
            if rm["p2"] is not None and rm["p2"]["playerId"] != pid:
                self.send_json(409, {"ok": False, "error": "该房间已满员（2/2）"})
                return
            if rm["p2"] is None:
                rm["p2"] = self._make_pvp_player(pid, name, grid)
                rm["status"] = "playing"
                rm["startedAt"] = now
                rm["p1"]["updatedAt"] = now
                rm["p1"]["lastMoveAt"] = now
                rm["p2"]["updatedAt"] = now
                rm["p2"]["lastMoveAt"] = now
                rm["events"].append(f"{name} 加入了房间，1v1 对战开始！")
            rm["updatedAt"] = now
            view = self._pvp_public_view(rm, "p2")

        self.send_json(200, {"ok": True, "room": view})

    def handle_pvp_sync_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return

        code = str(payload.get("code", "")).strip().upper()[:8]
        pid = str(payload.get("playerId", "")).strip()[:32]
        now = time.time()

        with LOCK:
            self.prune_pvp_rooms_locked(now)
            rm = PVP_ROOMS.get(code)
            if not rm:
                self.send_json(404, {"ok": False, "error": "对战房间已过期或已关闭"})
                return
            if rm["p1"] and rm["p1"]["playerId"] == pid:
                my_slot, opp_slot = "p1", "p2"
            elif rm["p2"] and rm["p2"]["playerId"] == pid:
                my_slot, opp_slot = "p2", "p1"
            else:
                self.send_json(403, {"ok": False, "error": "你不在该对战房间内"})
                return

            me = rm[my_slot]
            opp = rm.get(opp_slot)
            was_already_over = bool(me["gameOver"])
            prev_moves = int(me["moves"])
            has_grid_update = "grid" in payload
            if has_grid_update:
                me["grid"] = self._clean_4x4_grid(payload.get("grid"))
            try:
                if rm["status"] != "finished":
                    inc_score = max(0, min(50000000, int(payload.get("score", me["score"]))))
                    inc_tile = max(2, min(131072, int(payload.get("maxTile", me["maxTile"]))))
                    inc_moves = max(0, min(500000, int(payload.get("moves", me["moves"]))))
                    me["score"] = max(me["score"], inc_score)
                    grid_max = max((v for row in me["grid"] for v in row if v > 0), default=2)
                    me["maxTile"] = max(me["maxTile"], inc_tile, grid_max)
                    me["moves"] = max(me["moves"], inc_moves)
                    if me["moves"] > prev_moves:
                        me["lastMoveAt"] = now
            except (TypeError, ValueError):
                pass

            # Server-verified deadlock check + explicit client gameOver flag
            board_deadlocked = has_grid_update and me["moves"] > 0 and not self._has_4x4_moves(me["grid"])
            if payload.get("gameOver") or board_deadlocked:
                if not me["gameOver"]:
                    me["gameOver"] = True
                    me["gameOverAt"] = now
            me["updatedAt"] = now
            rm["updatedAt"] = now

            # Queue obstacle attack onto opponent when merging >= 64 (valid power-of-2, cooldown guarded & blocked once gameOver)
            try:
                atk = int(payload.get("attackPower", 0))
            except (TypeError, ValueError):
                atk = 0
            valid_atk = atk >= 64 and atk <= 65536 and (atk & (atk - 1)) == 0
            if valid_atk and not me["gameOver"] and opp and rm["status"] == "playing" and len(opp["pendingObstacles"]) < 20 and (now - float(me.get("lastAttackAt", 0.0))) >= 0.8:
                me["lastAttackAt"] = now
                perm = atk >= 256
                opp["pendingObstacles"].append({"permanent": perm, "power": atk, "from": me["name"]})
                rm["events"].append(f"{me['name']} 合成 {atk} → 向 {opp['name']} 发射 1 块{'永久' if perm else '临时'}障碍！")
                rm["events"] = rm["events"][-12:]

            # Authoritative, anti-stall 1v1 PvP victory settlement:
            # 1) Disconnect forfeit (>25s heartbeat silence from opponent)
            # 2) Double-KO (both locked out) -> higher score > higher maxTile > draw
            # 3) Single lockout -> if survivor already has higher score (and no undelivered final obstacle),
            #    survivor wins immediately; otherwise enter 45s Final Chase (20s idle limit) so stalling
            #    with a lower score can NEVER steal a victory!
            if rm["status"] == "playing" and opp:
                opp_silence = now - float(opp.get("updatedAt", now))
                if opp_silence >= PVP_DISCONNECT_TIMEOUT:
                    rm["status"] = "finished"
                    rm["winner"] = my_slot
                    rm["winReason"] = "disconnect"
                    rm["events"].append(f"{opp['name']} 断线超时，{me['name']} 自动获胜！")
                elif me["gameOver"] and opp["gameOver"]:
                    rm["status"] = "finished"
                    w_slot, w_reason = self._compare_pvp_scores(my_slot, me, opp_slot, opp)
                    rm["winner"] = w_slot
                    rm["winReason"] = w_reason
                    if w_slot == "draw":
                        rm["events"].append(f"双方均已锁死且分数与最大方块相同（{me['score']}），本局平局！")
                    else:
                        w_player = rm[w_slot]
                        l_player = rm[opp_slot if w_slot == my_slot else my_slot]
                        reason_txt = "更高分" if w_reason == "higher_score" else "更大最高方块"
                        rm["events"].append(f"双方锁死结算：{w_player['name']} 凭{reason_txt}（{w_player['score']} vs {l_player['score']}）获胜！")
                elif me["gameOver"] != opp["gameOver"]:
                    dead_slot, dead = (my_slot, me) if me["gameOver"] else (opp_slot, opp)
                    alive_slot, alive = (opp_slot, opp) if me["gameOver"] else (my_slot, me)
                    final_obs_pending = bool(alive["pendingObstacles"]) and (now - float(dead.get("gameOverAt", now))) < 2.0
                    if alive["score"] > dead["score"]:
                        if not final_obs_pending:
                            rm["status"] = "finished"
                            rm["winner"] = alive_slot
                            rm["winReason"] = "survival_and_score"
                            rm["events"].append(
                                f"{dead['name']} 已锁死（{dead['score']} 分），{alive['name']} 凭领先分数（{alive['score']} 分）赢得胜利！"
                            )
                    elif dead["score"] == 0 and alive["score"] == 0 and dead["moves"] == 0:
                        rm["status"] = "finished"
                        rm["winner"] = alive_slot
                        rm["winReason"] = "opponent_lockout"
                        rm["events"].append(f"{dead['name']} 已认输/锁死，{alive['name']} 赢得胜利！")
                    else:
                        # Leader locked out first -> Fair 45s Final Chase (anti-stall 20s idle guard)
                        if float(rm.get("chaseDeadline") or 0.0) <= 0.0:
                            rm["chaseDeadline"] = now + PVP_CHASE_DURATION
                            rm["chaseSlot"] = alive_slot
                            rm["chaseTargetScore"] = dead["score"]
                            alive["lastMoveAt"] = max(float(alive.get("lastMoveAt", 0.0)), now)
                            rm["events"].append(
                                f"{dead['name']} 已定分 {dead['score']}！{alive['name']} 进入 {int(PVP_CHASE_DURATION)} 秒追分决胜（反超即胜，超时按分数结算）！"
                            )
                            rm["events"] = rm["events"][-12:]
                        chase_expired = now >= float(rm["chaseDeadline"])
                        chase_idle = (now - float(alive.get("lastMoveAt", now))) >= PVP_CHASE_IDLE_TIMEOUT
                        if chase_expired or chase_idle:
                            rm["status"] = "finished"
                            if dead["score"] > alive["score"]:
                                rm["winner"] = dead_slot
                                rm["winReason"] = "chase_timeout_score"
                                why = "追分消极挂机" if (chase_idle and not chase_expired) else "追分超时"
                                rm["events"].append(
                                    f"{why}！{dead['name']} 凭更高分（{dead['score']} vs {alive['score']}）赢得胜利！"
                                )
                            else:
                                w_slot, w_reason = self._compare_pvp_scores(alive_slot, alive, dead_slot, dead)
                                if w_slot == "draw":
                                    w_slot, w_reason = alive_slot, "survival_tiebreak"
                                rm["winner"] = w_slot
                                rm["winReason"] = w_reason
                                w_player = rm[w_slot]
                                rm["events"].append(f"追分计时结束，{w_player['name']} 赢得胜利！")

                if rm["status"] == "finished" and rm.get("eloResult") is None and rm.get("ranked", True):
                    rm["eloResult"] = update_pvp_elo_locked(rm["p1"]["name"], rm["p2"]["name"], rm["winner"])

            # Atomically drain incoming obstacles for this player
            incoming = list(me["pendingObstacles"])
            me["pendingObstacles"] = []
            view = self._pvp_public_view(rm, my_slot)

        self.send_json(200, {"ok": True, "room": view, "incomingObstacles": incoming})

    def handle_admin_analytics_get(self, parsed):
        expected = get_or_init_admin_token()
        qs = parse_qs(parsed.query)
        provided = (self.headers.get("X-Admin-Token") or "").strip()
        if not provided or not hmac.compare_digest(provided, expected):
            self.send_json(401, {"ok": False, "error": "Unauthorized: X-Admin-Token header required"})
            return
        try:
            days = max(1, min(365, int((qs.get("days", ["30"])[0] or "30"))))
        except (TypeError, ValueError):
            days = 30
        env_filter = (qs.get("env", ["all"])[0] or "all").strip().lower()
        summary = DB.get_admin_analytics_summary(days, env_filter=env_filter)
        with LOCK:
            lb_n = load_json(LB_FILE, [])
            lb_s = load_json(LB_SPEEDDEATH_FILE, [])
            profs = load_json(PROFILE_FILE, {})
            fbs = load_json(FEEDBACK_FILE, [])
            supp = load_support_store_locked()
            self.prune_live_games_locked(time.time())
            live_rooms = len(LIVE_GAMES)
            self.prune_pvp_rooms_locked(time.time())
            pvp_rooms = len(PVP_ROOMS)
            lb_daily = load_json(LB_DAILY_FILE, {})
        summary["platformTotals"] = {
            "profilesCount": len(profs) if isinstance(profs, dict) else 0,
            "leaderboardNormalCount": len(lb_n) if isinstance(lb_n, list) else 0,
            "leaderboardSpeedCount": len(lb_s) if isinstance(lb_s, list) else 0,
            "dailyDaysCount": len(lb_daily) if isinstance(lb_daily, dict) else 0,
            "feedbackCount": len(fbs) if isinstance(fbs, list) else 0,
            "supportSessionsCount": len(supp.get("sessions") or {}),
            "activeLiveRooms": live_rooms,
            "activeBotRooms": BOT_ARENA.count(),
            "activePvpRooms": pvp_rooms,
            "uptimeSec": int(time.time() - STARTED_AT),
        }
        self.send_json(200, {"ok": True, "analytics": summary})

    def _is_admin_authed(self, parsed=None):
        expected = get_or_init_admin_token()
        provided = (self.headers.get("X-Admin-Token") or "").strip()
        return bool(provided and hmac.compare_digest(provided, expected))

    def _read_custom_words_locked(self):
        path = moderation.CUSTOM_WORDS_FILE
        if not os.path.exists(path):
            return []
        out = []
        try:
            with open(path, "r", encoding="utf-8") as f:
                for line in f:
                    w = line.strip()
                    if w and not w.startswith("#") and w not in out:
                        out.append(w)
        except Exception:
            pass
        return out

    def _write_custom_words_locked(self, words):
        path = moderation.CUSTOM_WORDS_FILE
        with open(path, "w", encoding="utf-8") as f:
            for w in words:
                f.write(w + "\n")
        moderation._WORDS_CACHE = None

    def handle_admin_moderation_get(self, parsed):
        if not self._is_admin_authed(parsed):
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        with LOCK:
            custom = self._read_custom_words_locked()
        self.send_json(200, {
            "ok": True,
            "builtinCount": len(moderation.BUILTIN_WORDS),
            "totalActive": len(moderation.get_words()),
            "customWords": custom,
        })

    def handle_players_search_get(self, q):
        q_low = q.lower()
        now = time.time()
        with LOCK:
            online_names = set()
            for r in LIVE_GAMES.values():
                if now - r.get("updatedAt", 0) <= LIVE_ROOM_TTL:
                    nm = str(r.get("name", "")).strip().lower()
                    if nm:
                        online_names.add(nm)
            profiles = load_json(PROFILE_FILE, {})
            if not isinstance(profiles, dict):
                profiles = {}
            lb_norm = load_json(LB_FILE, [])
            if not isinstance(lb_norm, list):
                lb_norm = []
            lb_spd = load_json(LB_SPEEDDEATH_FILE, [])
            if not isinstance(lb_spd, list):
                lb_spd = []

            merged = {}
            for k, prof in profiles.items():
                if not isinstance(prof, dict):
                    continue
                name = str(prof.get("name") or k).strip()
                if not name:
                    continue
                pdata = prof.get("data") or {}
                merged[name.lower()] = {
                    "name": name,
                    "avatar": prof.get("avatar") or "tile2048",
                    "title": prof.get("title") or "",
                    "bestScore": int(pdata.get("bestScore", 0)),
                    "bestTile": int(pdata.get("bestTile", 2)),
                    "hasAccount": True,
                    "online": name.lower() in online_names,
                }
            for e in lb_norm:
                if not isinstance(e, dict):
                    continue
                name = str(e.get("name", "")).strip()
                if not name:
                    continue
                lk = name.lower()
                sc = int(e.get("score", 0))
                mt = int(e.get("maxTile", 2))
                if lk in merged:
                    merged[lk]["bestScore"] = max(merged[lk]["bestScore"], sc)
                    merged[lk]["bestTile"] = max(merged[lk]["bestTile"], mt)
                else:
                    merged[lk] = {
                        "name": name,
                        "avatar": e.get("avatar") or "tile2048",
                        "title": "",
                        "bestScore": sc,
                        "bestTile": mt,
                        "hasAccount": False,
                        "online": lk in online_names,
                    }
            for e in lb_spd:
                if not isinstance(e, dict):
                    continue
                name = str(e.get("name", "")).strip()
                if not name:
                    continue
                lk = name.lower()
                if lk not in merged:
                    merged[lk] = {
                        "name": name,
                        "avatar": e.get("avatar") or "tile2048",
                        "title": "",
                        "bestScore": int(e.get("score", 0)),
                        "bestTile": int(e.get("maxTile", 2)),
                        "hasAccount": False,
                        "online": lk in online_names,
                    }

        items = []
        for lk, item in merged.items():
            if not q_low or q_low in lk:
                items.append(item)
        items.sort(key=lambda x: (1 if x["online"] else 0, 1 if x["hasAccount"] else 0, x["bestScore"]), reverse=True)
        self.send_json(200, {"ok": True, "players": items[:12], "totalMatched": len(items)})

    def handle_admin_health_get(self, parsed):
        if not self._is_admin_authed(parsed):
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        now = time.time()
        db_path = getattr(DB, "db_path", os.path.join(BASE_DIR, "game2048.db"))
        db_size_kb = round(os.path.getsize(db_path) / 1024.0, 1) if os.path.exists(db_path) else 0.0
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            acc_cnt = len(profiles) if isinstance(profiles, dict) else 0
            live_cnt = sum(1 for r in LIVE_GAMES.values() if now - r.get("updatedAt", 0) <= LIVE_ROOM_TTL)
            pvp_cnt = sum(1 for r in PVP_ROOMS.values() if now - r.get("updatedAt", 0) <= PVP_ROOM_TTL)
            lb_n = load_json(LB_FILE, [])
            lb_s = load_json(LB_SPEEDDEATH_FILE, [])
            lb_d = load_json(LB_DAILY_FILE, {})
            lb_w = load_json(LB_WEEKLY_FILE, {})
            lb_b = load_json(LB_BLITZ_FILE, [])
            daily_cnt = sum(len(v) for v in lb_d.values() if isinstance(v, list)) if isinstance(lb_d, dict) else 0
            weekly_cnt = sum(len(v) for v in lb_w.values() if isinstance(v, list)) if isinstance(lb_w, dict) else 0
        self.send_json(200, {
            "ok": True,
            "version": APP_VERSION,
            "uptimeSec": int(max(0, now - STARTED_AT)),
            "dbSizeKb": db_size_kb,
            "staticCacheEntries": len(self._STATIC_CACHE),
            "accountsCount": acc_cnt,
            "liveRoomsCount": live_cnt,
            "pvpRoomsCount": pvp_cnt,
            "activeSensitiveWords": len(moderation.get_words()),
            "botRooms": BOT_ARENA.get_room_summaries(now),
            "leaderboardCounts": {
                "normal": len(lb_n) if isinstance(lb_n, list) else 0,
                "speeddeath": len(lb_s) if isinstance(lb_s, list) else 0,
                "daily": daily_cnt,
                "weekly": weekly_cnt,
                "blitz": len(lb_b) if isinstance(lb_b, list) else 0,
            },
        })

    def handle_admin_prune_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                payload = {}
        except Exception:
            payload = {}
        try:
            days = int(payload.get("days", 90))
        except Exception:
            days = 90
        days = max(7, min(365, days))
        deleted = DB.prune_old_records(retention_days=days)
        db_path = getattr(DB, "db_path", os.path.join(BASE_DIR, "game2048.db"))
        db_size_kb = round(os.path.getsize(db_path) / 1024.0, 1) if os.path.exists(db_path) else 0.0
        self.send_json(200, {"ok": True, "retentionDays": days, "deleted": int(deleted), "dbSizeKb": db_size_kb})

    def handle_admin_moderation_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return

        action = str(payload.get("action", "")).strip().lower()
        if action == "test":
            sample = str(payload.get("text", "")).strip()
            ok, err = moderation.check_text(sample)
            self.send_json(200, {"ok": True, "passed": ok, "reason": err})
            return

        word = re.sub(r"[\r\n]+", "", str(payload.get("word", ""))).strip()[:40]
        if not word:
            self.send_json(400, {"ok": False, "error": "请输入敏感词"})
            return

        with LOCK:
            custom = self._read_custom_words_locked()
            if action == "add":
                if word not in custom:
                    custom.append(word)
                    self._write_custom_words_locked(custom)
            elif action == "remove":
                custom = [w for w in custom if w != word]
                self._write_custom_words_locked(custom)
            else:
                self.send_json(400, {"ok": False, "error": "未知操作"})
                return
        self.send_json(200, {
            "ok": True,
            "builtinCount": len(moderation.BUILTIN_WORDS),
            "totalActive": len(moderation.get_words()),
            "customWords": custom,
        })

    def handle_admin_reports_get(self, parsed):
        if not self._is_admin_authed(parsed):
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        qs = parse_qs(parsed.query)
        st = (qs.get("status", ["open"])[0] or "open").strip().lower()
        self.send_json(200, {
            "ok": True,
            "reports": DB.list_ugc_reports(status=st, limit=60),
            "securityLogs": DB.list_security_events(limit=40),
        })

    def handle_admin_report_resolve_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        rid = str(payload.get("id", "")).strip()[:32]
        action = str(payload.get("action", "dismiss")).strip().lower()
        new_st = "resolved" if action == "delete_content" else "dismissed"
        rep = DB.resolve_ugc_report(rid, new_status=new_st)
        if not rep:
            self.send_json(404, {"ok": False, "error": "Report not found"})
            return
        content_deleted = False
        if action == "delete_content":
            tt = rep.get("target_type", "")
            tid = rep.get("target_id", "")
            if tt == "workshop" and tid:
                content_deleted = DB.delete_workshop_level(tid)
            elif tt == "plaza" and tid:
                with LOCK:
                    msgs = load_json(PLAZA_FILE, [])
                    if isinstance(msgs, list):
                        kept = [m for m in msgs if not (isinstance(m, dict) and str(m.get("id", "")) == tid)]
                        if len(kept) != len(msgs):
                            save_json(PLAZA_FILE, kept)
                            content_deleted = True
        self.send_json(200, {"ok": True, "id": rid, "status": new_st, "contentDeleted": content_deleted})

    def handle_admin_support_get(self, parsed):
        if not self._is_admin_authed(parsed):
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        with LOCK:
            store = load_support_store_locked()
            raw_sessions = store.get("sessions", {}) if isinstance(store, dict) else {}
            sessions = []
            for sid, sdata in raw_sessions.items():
                if not isinstance(sdata, dict):
                    continue
                msgs = list(sdata.get("messages", []))[-30:]
                last_m = msgs[-1] if msgs else {}
                sessions.append({
                    "sessionId": sid,
                    "name": str(sdata.get("name") or "匿名玩家"),
                    "category": str(sdata.get("category") or "在线咨询"),
                    "updatedTs": float(sdata.get("updatedTs") or 0),
                    "needsReply": bool(last_m and last_m.get("from") == "user"),
                    "messages": msgs,
                })
            sessions.sort(key=lambda x: (-int(x["needsReply"]), -x["updatedTs"]))
            fb_items = load_json(FEEDBACK_FILE, [])
            if not isinstance(fb_items, list):
                fb_items = []
        self.send_json(200, {
            "ok": True,
            "sessions": sessions[:50],
            "feedback": fb_items[:100],
        })

    def handle_admin_support_reply_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        sid = str(payload.get("sessionId", "")).strip()[:24]
        text = str(payload.get("text", "")).strip()[:600]
        if not sid or not text:
            self.send_json(400, {"ok": False, "error": "缺少会话 ID 或回复内容"})
            return
        now_str = datetime.datetime.now().strftime("%m-%d %H:%M")
        reply_msg = {
            "id": uuid.uuid4().hex[:10],
            "from": "agent",
            "senderName": "作者（真人客服）",
            "text": text,
            "time": now_str,
        }
        with LOCK:
            store = load_support_store_locked()
            sess = store.get("sessions", {}).get(sid)
            if not isinstance(sess, dict):
                self.send_json(404, {"ok": False, "error": "未找到该客服会话"})
                return
            sess.setdefault("messages", []).append(reply_msg)
            sess["messages"] = sess["messages"][-50:]
            sess["updatedTs"] = time.time()
            store["sessions"][sid] = sess
            save_support_store_locked(store)
            msgs_out = list(sess["messages"])
        self.send_json(200, {"ok": True, "sessionId": sid, "messages": msgs_out})

    def handle_community_config_get(self):
        cfg = get_telegram_community_config()
        self.send_json(200, {
            "ok": True,
            "supportEmail": "support@newvirtunom.com",
            "telegramGroupUrl": cfg.get("groupInviteUrl", ""),
            "telegramBotUrl": cfg.get("botUrl", ""),
            "telegramBotUsername": cfg.get("botUsername", ""),
            "telegramAuthorUrl": "https://t.me/newvirtunom",
            "groupBound": bool(cfg.get("groupId")),
        })

    def handle_admin_issues_get(self, parsed):
        if not self._is_admin_authed(parsed):
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        qs = parse_qs(parsed.query)
        st = (qs.get("status", ["open"])[0] or "open").strip().lower()
        cat = (qs.get("category", ["all"])[0] or "all").strip().lower()
        fmt = (qs.get("format", ["json"])[0] or "json").strip().lower()
        try:
            lim = max(1, min(200, int((qs.get("limit", ["60"])[0] or "60"))))
        except ValueError:
            lim = 60
        summary = DB.summarize_issues(max_items=lim)
        issues = DB.list_issues(status=st, category=cat, limit=lim)
        out = {
            "ok": True,
            "summary": summary,
            "issues": issues,
        }
        if fmt in ("markdown", "md", "all"):
            out["markdown"] = DB.format_issue_export_markdown(max_items=lim)
            out["telegramText"] = DB.format_issue_summary_text(max_items=15)
        self.send_json(200, out)

    def handle_admin_issues_update_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        raw_ids = payload.get("ids")
        status = str(payload.get("status", "done")).strip().lower()
        note = str(payload.get("note", "")).strip()[:240]
        if status not in ("open", "done", "ignored"):
            self.send_json(400, {"ok": False, "error": "Invalid status"})
            return
        if isinstance(raw_ids, list) and raw_ids:
            updated = []
            for rid in raw_ids[:50]:
                res = DB.update_issue_status(rid, status, note=note)
                if res:
                    updated.append(res)
            self.send_json(200, {"ok": True, "updatedCount": len(updated), "issues": updated})
            return
        iid = payload.get("id")
        res = DB.update_issue_status(iid, status, note=note)
        if not res:
            self.send_json(404, {"ok": False, "error": "Issue not found"})
            return
        self.send_json(200, {"ok": True, "issue": res})

    def handle_admin_issues_digest_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized: invalid admin token"})
            return
        sent = push_telegram_daily_digest(force=True)
        self.send_json(200, {
            "ok": True,
            "sent": sent,
            "summaryText": DB.format_issue_summary_text(max_items=15),
        })

    def handle_plaza_get(self, parsed=None):
        if not is_public_plaza_enabled():
            self.send_json(200, {"ok": True, "disabled": True, "messages": []})
            return
        blocked = set()
        raw_tok = self._get_request_session_token(None)
        if raw_tok:
            uk = DB.lookup_session(hash_session_token(raw_tok))
            if uk:
                blocked = set(DB.list_blocked_users(uk))
        elif parsed is not None:
            viewer = (parse_qs(parsed.query).get("viewer", [""])[0] or "").strip().lower()
            if viewer:
                blocked = set(DB.list_blocked_users(viewer))
        with LOCK:
            msgs = load_json(PLAZA_FILE, [])
            if not isinstance(msgs, list):
                msgs = []
        if blocked:
            msgs = [m for m in msgs if not (isinstance(m, dict) and str(m.get("name", "")).strip().lower() in blocked)]
        self.send_json(200, {"ok": True, "messages": msgs[:40]})

    def handle_plaza_post(self):
        if not is_public_plaza_enabled():
            self.send_json(403, {"ok": False, "error": "当前版本已暂停公开留言广场"})
            return
        try:
            payload = self.read_json_body(max_bytes=98304)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        raw_name = str(payload.get("name", "")).strip() or "匿名玩家"
        ok_n, name, err_n = moderation.validate_nickname(raw_name)
        if not ok_n:
            self.send_json(400, {"ok": False, "error": err_n})
            return
        text = str(payload.get("text", "")).strip()[:140]
        if not text:
            self.send_json(400, {"ok": False, "error": "留言内容不能为空"})
            return
        ok_t, err_t = moderation.check_text(text)
        if not ok_t:
            self.send_json(400, {"ok": False, "error": err_t})
            return
        ok_av, av, _ = moderation.validate_avatar(str(payload.get("avatar", "")))
        if not ok_av:
            av = "tile2048"
        try:
            best_score = max(0, int(payload.get("bestScore", 0)))
            best_tile = max(0, int(payload.get("bestTile", 0)))
        except (TypeError, ValueError):
            best_score, best_tile = 0, 0
        item = {
            "id": uuid.uuid4().hex[:10],
            "name": name,
            "avatar": av,
            "text": text,
            "bestScore": best_score,
            "bestTile": best_tile,
            "likes": 0,
            "time": datetime.datetime.now().strftime("%m-%d %H:%M"),
        }
        with LOCK:
            msgs = load_json(PLAZA_FILE, [])
            if not isinstance(msgs, list):
                msgs = []
            msgs.insert(0, item)
            msgs = msgs[:60]
            save_json(PLAZA_FILE, msgs)
        self.send_json(200, {"ok": True, "message": item, "messages": msgs[:40]})

    def handle_plaza_like_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        mid = str(payload.get("id", "")).strip()[:24]
        if not mid:
            self.send_json(400, {"ok": False, "error": "缺少留言 ID"})
            return
        dedupe_key = f"plaza:{mid}:{self.get_client_ip()}"
        with LOCK:
            msgs = load_json(PLAZA_FILE, [])
            if not isinstance(msgs, list):
                msgs = []
            target = None
            for m in msgs:
                if isinstance(m, dict) and str(m.get("id", "")) == mid:
                    target = m
                    break
            if not target:
                self.send_json(404, {"ok": False, "error": "未找到该留言"})
                return
            if dedupe_key in LIKE_DEDUPE:
                self.send_json(200, {"ok": True, "id": mid, "alreadyLiked": True, "likes": int(target.get("likes", 0))})
                return
            if len(LIKE_DEDUPE) >= LIKE_DEDUPE_MAX:
                LIKE_DEDUPE.clear()
            LIKE_DEDUPE[dedupe_key] = time.time()
            target["likes"] = int(target.get("likes", 0)) + 1
            save_json(PLAZA_FILE, msgs)
        self.send_json(200, {"ok": True, "id": mid, "likes": target["likes"]})

    def _require_authed_user_key(self):
        raw_tok = self._get_request_session_token(None)
        if not raw_tok:
            return None
        return DB.lookup_session(hash_session_token(raw_tok))

    def _get_profile_display_name(self, user_key):
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            if isinstance(profiles, dict) and user_key in profiles and isinstance(profiles[user_key], dict):
                return str(profiles[user_key].get("name") or user_key)
        return user_key

    def handle_replay_verify_post(self):
        idem_key = (self.headers.get("Idempotency-Key") or self.headers.get("X-Idempotency-Key") or "").strip()[:80]
        if idem_key:
            cached = DB.get_idempotent_response(idem_key, "/api/replay/verify")
            if cached:
                self.send_json(cached[0], cached[1])
                return
        try:
            payload = self.read_json_body(max_bytes=524288)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON or replay too large (>512KB)"})
            return
        desc = payload.get("descriptor") if isinstance(payload.get("descriptor"), dict) else payload
        uk = self._require_authed_user_key() or ""
        uname = self._get_profile_display_name(uk) if uk else (str(payload.get("name", "Guest")).strip()[:24] or "Guest")
        ok, detail, rec = DB.store_verified_replay(uk, uname, desc)
        if rec is None:
            self.send_json(400, {"ok": False, "error": detail})
            return
        resp = {"ok": True, "verified": ok, "detail": detail, "replay": rec}
        if idem_key:
            DB.save_idempotent_response(idem_key, "/api/replay/verify", 200, resp)
        self.send_json(200, resp)

    def handle_glicko_match_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录后记录排位赛评分"})
            return
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        opp_name = str(payload.get("opponent", "")).strip()[:24]
        if not opp_name or opp_name.lower() == uk:
            self.send_json(400, {"ok": False, "error": "无效对手"})
            return
        # SEC-V6-01: Require server-issued single-use matchToken to prevent direct client rating forgery
        match_token = str(payload.get("matchToken") or "").strip()
        tok_ok, tok_err = DB.consume_match_token(match_token, uk)
        if not tok_ok:
            self.send_json(403, {"ok": False, "error": f"需要服务端签发的对局令牌：{tok_err}"})
            return
        try:
            score_a = float(payload.get("score", 0.5))
        except (TypeError, ValueError):
            score_a = 0.5
        my_name = self._get_profile_display_name(uk)
        res = DB.update_glicko2_match(uk, my_name, opp_name.lower(), opp_name, score_a)
        self.send_json(200, {"ok": True, "result": res})

    def handle_series_create_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        uk = self._require_authed_user_key()
        pa = self._get_profile_display_name(uk) if uk else str(payload.get("playerA", "PlayerA")).strip()[:24]
        pb = str(payload.get("playerB", "PlayerB")).strip()[:24]
        bo = int(payload.get("bestOf", 3) or 3)
        mk = str(payload.get("modeKey", "normal")).strip()[:24]
        seeds = payload.get("seeds") if isinstance(payload.get("seeds"), list) else None
        ser = DB.create_series_match(pa, pb, best_of=bo, mode_key=mk, seeds=seeds)
        self.send_json(200, {"ok": True, "series": ser})

    def handle_series_record_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "Authentication required to record series game"})
            return
        try:
            payload = self.read_json_dict()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        sid = str(payload.get("seriesId", "")).strip()[:32]
        cur_ser = DB.get_series_match(sid) if hasattr(DB, "get_series_match") else None
        if cur_ser:
            pa_k = str(cur_ser.get("playerA", "")).strip().lower()
            pb_k = str(cur_ser.get("playerB", "")).strip().lower()
            if uk not in (pa_k, pb_k):
                self.send_json(403, {"ok": False, "error": "Only series participants may record games"})
                return
        ok, err, ser = DB.record_series_game(
            sid,
            payload.get("scoreA", 0),
            payload.get("scoreB", 0),
            payload.get("maxA", 2),
            payload.get("maxB", 2),
        )
        if not ok:
            self.send_json(400, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "series": ser})

    def handle_tournament_register_post(self):
        uk = self._require_authed_user_key()
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        tid = str(payload.get("tournamentId", "")).strip()[:32]
        pname = self._get_profile_display_name(uk) if uk else (str(payload.get("name", "Guest")).strip()[:24] or "Guest")
        pkey = uk or pname.lower()
        gl = DB.get_glicko_rating(pkey, pname)
        ok, err = DB.register_tournament_player(tid, pkey, pname, player_elo=int(gl["rating"]))
        if not ok:
            self.send_json(400, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "tournament": DB.get_tournament(tournament_id=tid)})

    def handle_tournament_lifecycle_post(self):
        uk = self._require_authed_user_key()
        is_admin = self._is_admin_authed()
        if not uk and not is_admin:
            self.send_json(401, {"ok": False, "error": "需要管理员或赛事创建者权限"})
            return
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        tid = str(payload.get("tournamentId", "")).strip()[:32]
        target = str(payload.get("status", "settled")).strip().lower()
        t = DB.get_tournament(tournament_id=tid)
        if not t:
            self.send_json(404, {"ok": False, "error": "赛事不存在"})
            return
        if not is_admin:
            creator_name = str(t.get("creator", "")).strip().lower()
            my_name = self._get_profile_display_name(uk).strip().lower()
            if creator_name != uk and creator_name != my_name:
                self.send_json(403, {"ok": False, "error": "仅赛事创建者或管理员可结算/归档"})
                return
        ok, err, updated = DB.settle_or_archive_tournament(tid, target)
        if not ok:
            self.send_json(400, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "tournament": updated})

    def handle_club_role_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        ok, err = DB.set_club_member_role(payload.get("clubId"), uk, payload.get("targetKey"), payload.get("role"))
        if not ok:
            self.send_json(403, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "club": DB.get_club(club_id=payload.get("clubId"))})

    def handle_club_apply_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录后申请加入战队"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        msg = str(payload.get("message", "")).strip()[:160]
        ok_m, err_m = moderation.check_text(msg) if msg else (True, "")
        if not ok_m:
            self.send_json(400, {"ok": False, "error": err_m})
            return
        ok, err = DB.apply_to_club(payload.get("clubId"), uk, self._get_profile_display_name(uk), msg)
        if not ok:
            self.send_json(400, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True})

    def handle_club_applications_get(self, parsed):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        qs = parse_qs(parsed.query)
        cid = (qs.get("clubId", [""])[0] or "").strip()[:32]
        ok, err, apps = DB.list_club_applications(cid, uk)
        if not ok:
            self.send_json(403, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "applications": apps})

    def handle_club_review_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        ok, err = DB.review_club_application(payload.get("clubId"), uk, payload.get("applicantKey"), approve=bool(payload.get("approve", True)))
        if not ok:
            self.send_json(403, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "club": DB.get_club(club_id=payload.get("clubId"))})

    def handle_club_announcement_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        content = str(payload.get("content", "")).strip()[:300]
        ok_t, err_t = moderation.check_text(content)
        if not ok_t:
            self.send_json(400, {"ok": False, "error": err_t})
            return
        ok, err, ann = DB.post_club_announcement(payload.get("clubId"), uk, self._get_profile_display_name(uk), content, pinned=bool(payload.get("pinned", False)))
        if not ok:
            self.send_json(403, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "announcement": ann})

    def handle_seed_submit_post(self):
        try:
            payload = self.read_json_body()
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        uk = self._require_authed_user_key()
        pname = self._get_profile_display_name(uk) if uk else (str(payload.get("name", "Guest")).strip()[:24] or "Guest")
        seed = str(payload.get("seed", "")).strip()[:120]
        mk = str(payload.get("modeKey", "normal")).strip()[:24]
        score = int(payload.get("score", 0) or 0)
        max_tile = int(payload.get("maxTile", 2) or 2)
        moves = int(payload.get("moves", 0) or 0)
        ok_p, err_p = validate_leaderboard_plausibility("normal", score, max_tile, moves)
        if not ok_p:
            self.send_json(400, {"ok": False, "error": err_p})
            return
        verified = False
        vrep_id = str(payload.get("verifiedReplayId", "")).strip()[:32]
        if vrep_id:
            vrep = DB.get_verified_replay(vrep_id)
            if vrep and vrep.get("verified") and vrep.get("seed") == seed and int(vrep.get("score") or 0) == score:
                verified = True
        ok, err = DB.submit_seed_score(seed, mk, uk or pname.lower(), pname, payload.get("avatar", "tile2048"), score, max_tile, moves, verified=verified)
        if not ok:
            self.send_json(400, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "verified": verified, "entries": DB.get_seed_leaderboard(seed, mk)})

    def handle_community_item_create_post(self):
        try:
            payload = self.read_json_body(max_bytes=163840)
            if not isinstance(payload, dict):
                raise ValueError("Invalid body")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON or payload too large"})
            return
        uk = self._require_authed_user_key()
        aname = self._get_profile_display_name(uk) if uk else (str(payload.get("author", "Guest")).strip()[:24] or "Guest")
        title = str(payload.get("title", "")).strip()[:60]
        summary = str(payload.get("summary", "")).strip()[:240]
        ok_t, err_t = moderation.check_text(title + " " + summary)
        if not ok_t:
            self.send_json(400, {"ok": False, "error": err_t})
            return
        ok, err, item = DB.create_community_item(
            kind=payload.get("kind"),
            author_key=uk or aname.lower(),
            author_name=aname,
            title=title,
            summary=summary,
            tags=payload.get("tags"),
            payload=payload.get("payload"),
            visibility=payload.get("visibility", "public"),
        )
        if not ok:
            self.send_json(400, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "item": item})

    def handle_community_item_like_post(self):
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        iid = str(payload.get("id", "")).strip()[:32]
        ok, likes = DB.like_community_item(iid)
        if not ok:
            self.send_json(404, {"ok": False, "error": "内容不存在"})
            return
        self.send_json(200, {"ok": True, "id": iid, "likes": likes})

    def handle_admin_migrate_json_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized"})
            return
        res = DB.migrate_legacy_json_to_sqlite(BASE_DIR)
        self.send_json(200, {"ok": True, **res})

    def handle_admin_backup_verify_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized"})
            return
        bk_dir = os.path.join(BASE_DIR, "backups")
        bk_file = os.path.join(bk_dir, f"verify_{int(time.time())}.db")
        res = DB.verify_backup_restore(bk_file)
        try:
            if os.path.exists(bk_file):
                os.remove(bk_file)
        except Exception:
            pass
        self.send_json(200, {"ok": True, "verification": res})

    def handle_admin_anomaly_resolve_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        ok = DB.resolve_anomaly_audit(payload.get("id"), payload.get("status", "approved"), payload.get("note", ""))
        if not ok:
            self.send_json(404, {"ok": False, "error": "未找到异常复核记录"})
            return
        self.send_json(200, {"ok": True})

    # =========================================================
    # ARENA EVOLUTION v2.0.0 HANDLERS
    # =========================================================
    def handle_challenge_create_post(self):
        try:
            payload = self.read_json_body(max_bytes=49152)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        uk = self._require_authed_user_key()
        uname = self._get_profile_display_name(uk) if uk else str(payload.get("name") or "Guest").strip()[:24]
        ch = DB.create_async_challenge(
            challenger_key=uk or uname.lower(),
            challenger_name=uname,
            seed=payload.get("seed", "2048"),
            mode_key=payload.get("modeKey", "normal"),
            fmt=payload.get("format", "score"),
            score=payload.get("score", 0),
            max_tile=payload.get("maxTile", 2),
            moves=payload.get("moves", 0),
            ghost_timeline=payload.get("ghostTimeline"),
            replay_id=payload.get("replayId", ""),
            target_tile=payload.get("targetTile", 2048),
            move_limit=payload.get("moveLimit", 0),
            time_limit_sec=payload.get("timeLimitSec", 0),
            ttl_hours=payload.get("ttlHours", 72),
            opponent_name=payload.get("opponent", ""),
        )
        self.send_json(200, {"ok": True, "challenge": ch, "shareUrl": f"{APP_PRIMARY_ORIGIN}/?challenge={ch['code']}"})

    def handle_challenge_complete_post(self):
        try:
            payload = self.read_json_body(max_bytes=49152)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        uk = self._require_authed_user_key()
        uname = self._get_profile_display_name(uk) if uk else str(payload.get("name") or "Opponent").strip()[:24]
        ok, err, ch = DB.complete_async_challenge(
            code=payload.get("code", ""),
            opponent_key=uk or uname.lower(),
            opponent_name=uname,
            score=payload.get("score", 0),
            max_tile=payload.get("maxTile", 2),
            moves=payload.get("moves", 0),
            ghost_timeline=payload.get("ghostTimeline"),
            replay_id=payload.get("replayId", ""),
        )
        if not ok:
            self.send_json(400, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "challenge": ch})

    def handle_challenge_rematch_post(self):
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        orig = DB.get_async_challenge(code=payload.get("code", ""))
        if not orig:
            self.send_json(404, {"ok": False, "error": "Original challenge not found"})
            return
        uk = self._require_authed_user_key()
        uname = self._get_profile_display_name(uk) if uk else (orig["opponent"] or orig["challenger"])
        opp = orig["challenger"] if uname.lower() != orig["challenger"].lower() else orig["opponent"]
        new_seed = f"REMATCH-{uuid.uuid4().hex[:6].upper()}"
        ch = DB.create_async_challenge(
            challenger_key=uk or uname.lower(),
            challenger_name=uname,
            seed=new_seed,
            mode_key=orig["modeKey"],
            fmt=orig["format"],
            score=payload.get("score", 0),
            max_tile=payload.get("maxTile", 2),
            moves=payload.get("moves", 0),
            opponent_name=opp,
        )
        self.send_json(200, {"ok": True, "challenge": ch})

    def handle_cup_create_post(self):
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        is_admin = self._is_admin_authed()
        uk = self._require_authed_user_key()
        if not is_admin and not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        ctype = payload.get("cupType", "community") if is_admin else "community"
        cup = DB.create_cup_config(
            cup_type=ctype,
            title=payload.get("title", "Community Cup"),
            mode_key=payload.get("modeKey", "normal"),
            fmt=payload.get("format", "points"),
            seed=payload.get("seed", ""),
            duration_hours=payload.get("durationHours", 72),
            config=payload.get("config"),
        )
        self.send_json(200, {"ok": True, "cup": cup})

    def handle_cup_settle_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        ok, err = DB.settle_cup_config(payload.get("cupId", ""), payload.get("champion", ""), payload.get("championScore", 0))
        if not ok:
            self.send_json(404, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True})

    def handle_match_token_post(self):
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        uk = self._require_authed_user_key() or str(payload.get("name") or "guest").strip().lower()[:32]
        res = DB.issue_match_token(uk, payload.get("modeKey", "normal"), payload.get("seed", "2048"), payload.get("contextId", ""), payload.get("ttlSec", 3600))
        self.send_json(200, {"ok": True, **res})

    def handle_appeal_submit_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        ok, err, rec = DB.submit_appeal(uk, self._get_profile_display_name(uk), payload.get("reason", ""), payload.get("anomalyId", 0), payload.get("replayId", ""))
        if not ok:
            self.send_json(400, {"ok": False, "error": err})
            return
        self.send_json(200, {"ok": True, "appeal": rec})

    def handle_admin_appeal_resolve_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        ok = DB.resolve_appeal(payload.get("id", 0), payload.get("status", "rejected"), payload.get("note", ""))
        if not ok:
            self.send_json(404, {"ok": False, "error": "Appeal not found"})
            return
        self.send_json(200, {"ok": True})

    def handle_puzzle_rush_submit_post(self):
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        uk = self._require_authed_user_key()
        uname = self._get_profile_display_name(uk) if uk else str(payload.get("name") or "Guest").strip()[:24]
        DB.submit_puzzle_rush(
            variant=payload.get("variant", "timed_3m"),
            player_key=uk or uname.lower(),
            player_name=uname,
            solved_count=payload.get("solvedCount", 0),
            streak_best=payload.get("streakBest", 0),
            duration_sec=payload.get("durationSec", 1),
            avatar=payload.get("avatar", ""),
        )
        self.send_json(200, {"ok": True, "entries": DB.list_puzzle_rush_leaderboard(payload.get("variant", "timed_3m"))})

    def handle_notifications_read_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            payload = {}
        DB.mark_notifications_read(uk, payload.get("id", 0))
        self.send_json(200, {"ok": True})

    def handle_profile_privacy_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        priv = DB.set_user_privacy(
            uk,
            payload.get("profileVisibility", "public"),
            payload.get("showOnline", True),
            payload.get("allowChallenges", True),
            analytics_opt_out=bool(payload.get("analyticsOptOut", False)),
        )
        self.send_json(200, {"ok": True, "privacy": priv})

    def handle_profile_migrate_guest_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        guest_data = payload.get("guestData") if isinstance(payload.get("guestData"), dict) else {}
        with LOCK:
            profiles = load_json(PROFILE_FILE, {})
            prof = profiles.get(uk)
            if not isinstance(prof, dict):
                self.send_json(404, {"ok": False, "error": "Account not found"})
                return
            data = prof.get("data") if isinstance(prof.get("data"), dict) else {}
            data["bestScore"] = max(int(data.get("bestScore") or 0), int(guest_data.get("bestScore") or 0))
            data["bestTile"] = max(int(data.get("bestTile") or 2), int(guest_data.get("bestTile") or 2))
            data["gamesPlayed"] = max(int(data.get("gamesPlayed") or 0), int(guest_data.get("gamesPlayed") or 0))
            prof["data"] = data
            prof["updatedAt"] = int(time.time())
            profiles[uk] = prof
            save_json(PROFILE_FILE, profiles)
        self.send_json(200, {"ok": True, "mergedData": data})

    def handle_session_revoke_post(self):
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        ok = DB.revoke_session_by_prefix(uk, payload.get("sessionId", ""))
        self.send_json(200, {"ok": ok})

    def handle_admin_feature_flags_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized"})
            return
        try:
            payload = self.read_json_body()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        ok = DB.set_feature_flag(payload.get("flagKey", ""), bool(payload.get("enabled", True)), payload.get("description"))
        if not ok:
            self.send_json(400, {"ok": False, "error": "Invalid flagKey"})
            return
        self.send_json(200, {"ok": True, "flags": DB.get_feature_flags()})

    def handle_admin_season_soft_reset_post(self):
        if not self._is_admin_authed():
            self.send_json(401, {"ok": False, "error": "Unauthorized"})
            return
        res = DB.soft_reset_glicko_season()
        self.send_json(200, res)

    def handle_glicko_ruleset_match_post(self):
        if not self.check_rate_limit("glicko_rs", 30):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_dict()
            score_val = float(payload.get("score", 0.5))
            if not (0.0 <= score_val <= 1.0):
                raise ValueError("Score out of range")
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON or score"})
            return
        name_a = self._get_profile_display_name(uk)
        name_b = str(payload.get("opponent") or "").strip()[:24]
        if not name_b or name_b.lower() == uk:
            self.send_json(400, {"ok": False, "error": "Invalid opponent"})
            return
        # SEC-V6-01: Require server-issued single-use matchToken to prevent direct client rating forgery
        match_token = str(payload.get("matchToken") or "").strip()
        tok_ok, tok_err = DB.consume_match_token(match_token, uk)
        if not tok_ok:
            self.send_json(403, {"ok": False, "error": f"Match token required: {tok_err}"})
            return
        res = DB.update_ruleset_glicko2_match(
            match_id=payload.get("matchId", ""),
            ruleset=payload.get("ruleset", "classic_4x4"),
            key_a=uk, name_a=name_a,
            key_b=name_b.lower(), name_b=name_b,
            score_a=score_val,
        )
        if res.get("duplicate"):
            self.send_json(409, res)
            return
        self.send_json(200 if res.get("ok") else 400, res)

    def handle_challenge_match_random_post(self):
        if not self.check_rate_limit("challenge_rand", 30):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        try:
            payload = self.read_json_dict()
        except Exception:
            payload = {}
        uk = self._require_authed_user_key() or str(payload.get("guestId") or "guest").strip().lower()[:32]
        res = DB.match_async_random_opponent(
            user_key=uk,
            challenge_type=payload.get("challengeType", "random"),
            mode_key=payload.get("modeKey", "normal"),
            fmt=payload.get("format", "score"),
        )
        self.send_json(200, res)

    def handle_verify_board_state_post(self):
        if not self.check_rate_limit("verify_board", 60):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        try:
            payload = self.read_json_dict()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.validate_impossible_board_state(
            grid=payload.get("grid"),
            score=payload.get("score", 0),
            moves=payload.get("moves", 0),
            mode_key=payload.get("modeKey", "normal"),
        )
        self.send_json(200, {"ok": True, **res})

    def handle_expedition_submit_post(self):
        if not self.check_rate_limit("exp_submit", 25):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        try:
            payload = self.read_json_dict()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        uk = self._require_authed_user_key() or ""
        uname = self._get_profile_display_name(uk) if uk else str(payload.get("name") or "Guest").strip()[:24]
        res = DB.submit_expedition_run(
            user_key=uk or uname.lower(),
            player_name=uname,
            mode=payload.get("mode", "standard"),
            ascension=payload.get("ascension", 0),
            seed=payload.get("seed", ""),
            score=payload.get("score", 0),
            victory=bool(payload.get("victory", False)),
            archetype=payload.get("archetype", "hybrid"),
            bosses_defeated=payload.get("bossesDefeated", 0),
            relics=payload.get("relics", []),
            failure_cause=payload.get("failureCause", ""),
        )
        self.send_json(200, {"ok": True, "run": res})

    def handle_workshop_v3_publish_post(self):
        if not self.check_rate_limit("ws3_pub", 15):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_dict(max_bytes=32768)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        title = str(payload.get("title") or "").strip()
        if len(title) < 2:
            self.send_json(400, {"ok": False, "error": "Title too short"})
            return
        res = DB.publish_workshop_rule_v3(
            author_key=uk,
            author_name=self._get_profile_display_name(uk),
            title=title,
            summary=payload.get("summary", ""),
            rule_spec=payload.get("ruleSpec", {}),
            ai_playtest=payload.get("aiPlaytest", {}),
            tags=payload.get("tags", []),
            parent_id=payload.get("parentId", ""),
            rule_id=payload.get("id", ""),
        )
        self.send_json(200 if res.get("ok") else 400, res)

    def handle_workshop_v3_rate_post(self):
        if not self.check_rate_limit("ws3_rate", 30):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_dict()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.rate_workshop_rule_v3(payload.get("ruleId", ""), uk, payload.get("stars", 5))
        self.send_json(200 if res.get("ok") else 404, res)

    def handle_workshop_v3_subscribe_post(self):
        if not self.check_rate_limit("ws3_sub", 30):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_dict()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.subscribe_workshop_rule_v3(payload.get("ruleId", ""), uk, bool(payload.get("subscribe", True)))
        self.send_json(200 if res.get("ok") else 404, res)

    def handle_ai_tournament_post(self):
        if not self.check_rate_limit("ai_tourn", 15):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        try:
            payload = self.read_json_dict(max_bytes=65536)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.save_ai_tournament_record(
            title=payload.get("title", "AI League"),
            fmt=payload.get("format", "round_robin"),
            budget_group=payload.get("budgetGroup", "balanced"),
            ruleset=payload.get("ruleset", "classic_4x4"),
            seeds=payload.get("seeds", []),
            standings=payload.get("standings", []),
            report=payload.get("report", {}),
        )
        self.send_json(200, res)

    def handle_profile_growth_sync_post(self):
        if not self.check_rate_limit("growth_sync", 30):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "请先登录"})
            return
        try:
            payload = self.read_json_dict()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.sync_player_growth_v3(
            user_key=uk,
            user_name=self._get_profile_display_name(uk),
            xp=payload.get("xp", 0),
            level=payload.get("level", 1),
            bio=payload.get("bio", ""),
            showcase=payload.get("showcase", {}),
            mastery=payload.get("mastery", {}),
            skill_snapshot=payload.get("skillSnapshot", {}),
        )
        self.send_json(200, res)

    # =========================================================================
    # STRATEGIC HORIZONS v4.0 POST HANDLERS (Rate-Limited, Validated, Sandboxed)
    # =========================================================================
    def handle_v4_nexus_submit_post(self):
        if not self.check_rate_limit("v4_nexus", 25):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        try:
            p = self.read_json_dict(max_bytes=32768)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        uk = self._require_authed_user_key() or ""
        uname = self._get_profile_display_name(uk) if uk else str(p.get("name") or "Guest").strip()[:24]
        res = DB.submit_nexus_run_v4(uk or uname.lower(), uname, p.get("presetId", "dual_conduit"), p.get("seed", ""), p.get("score", 0), p.get("maxTile", 2), p.get("crossMerges", 0), bool(p.get("victory", False)), p.get("replayHash", ""))
        self.send_json(200, {"ok": True, "run": res})

    def handle_v4_tactics_create_post(self):
        if not self.check_rate_limit("v4_tac_cr", 20):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "Sign in required for online/async Tactics rooms"})
            return
        try:
            p = self.read_json_dict(max_bytes=65536)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.create_tactics_match_v4(uk, self._get_profile_display_name(uk), p.get("seed", "TAC-V4"), p.get("state", {}), p.get("matchType", "async"), p.get("timeoutSec", 300))
        self.send_json(200 if res.get("ok") else 400, res)

    def handle_v4_tactics_join_post(self):
        if not self.check_rate_limit("v4_tac_jn", 20):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "Sign in required"})
            return
        try:
            p = self.read_json_dict()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.join_tactics_match_v4(p.get("matchId") or p.get("inviteCode") or "", uk, self._get_profile_display_name(uk))
        self.send_json(200 if res.get("ok") else 400, res)

    def handle_v4_tactics_move_post(self):
        if not self.check_rate_limit("v4_tac_mv", 60):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "Sign in required"})
            return
        try:
            p = self.read_json_dict(max_bytes=65536)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.submit_tactics_turn_v4(p.get("matchId", ""), uk, int(p.get("expectedTurnSeq", 0)), p.get("state", {}), int(p.get("nextActivePlayer", 0)), p.get("status", "active"), int(p.get("winner", -1)), p.get("skillsUsed", []), p.get("device", "desktop"))
        code = 200 if res.get("ok") else (409 if res.get("conflict") else 400)
        self.send_json(code, res)

    def handle_v4_tournament_save_post(self):
        if not self.check_rate_limit("v4_tourn", 20):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "Sign in required"})
            return
        try:
            p = self.read_json_dict(max_bytes=131072)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.save_tournament_v4(uk, p.get("tournament") if isinstance(p.get("tournament"), dict) else p)
        self.send_json(200 if res.get("ok") else (403 if res.get("forbidden") else 400), res)

    def handle_v4_spectator_push_post(self):
        if not self.check_rate_limit("v4_spec", 60):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "Sign in required to broadcast spectator frames"})
            return
        try:
            p = self.read_json_dict(max_bytes=32768)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.push_spectator_frame_v4(p.get("matchId", ""), p.get("frame", {}), p.get("delaySec", 15), owner_key=uk)
        self.send_json(200 if res.get("ok") else (403 if res.get("forbidden") else 400), res)

    def handle_v4_club_challenge_post(self):
        if not self.check_rate_limit("v4_club_ch", 15):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "Sign in required"})
            return
        try:
            p = self.read_json_dict()
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.create_club_challenge_v4(p.get("clubId", ""), p.get("title", "Club Challenge"), p.get("kind", "internal"), p.get("opponentClubId", ""), p.get("seed", ""), p.get("targetScore", 2048), actor_key=uk)
        self.send_json(200 if res.get("ok") else (403 if res.get("forbidden") else 400), res)

    def handle_v4_foundry_publish_post(self):
        if not self.check_rate_limit("v4_foundry", 20):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key() or ""
        uname = self._get_profile_display_name(uk) if uk else str("Guest")
        try:
            p = self.read_json_dict(max_bytes=32768)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.publish_foundry_puzzle_v4(uk or "guest", uname, p.get("puzzle") if isinstance(p.get("puzzle"), dict) else p)
        code = 200 if res.get("ok") else (409 if res.get("duplicate") else 400)
        self.send_json(code, res)

    def handle_v4_arl_publish_post(self):
        if not self.check_rate_limit("v4_arl", 15):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "Sign in required"})
            return
        try:
            p = self.read_json_dict(max_bytes=32768)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        title = str(p.get("title") or "").strip()
        if len(title) < 2:
            self.send_json(400, {"ok": False, "error": "Title too short"})
            return
        res = DB.publish_arl_rule_v4(uk, self._get_profile_display_name(uk), title, p.get("arl", {}), p.get("playtest", {}), p.get("parentId", ""), p.get("id", ""))
        self.send_json(200 if res.get("ok") else (403 if res.get("forbidden") else 400), res)

    def handle_v4_model_register_post(self):
        if not self.check_rate_limit("v4_models", 15):
            self.send_json(429, {"ok": False, "error": "Too many requests"})
            return
        uk = self._require_authed_user_key()
        if not uk:
            self.send_json(401, {"ok": False, "error": "Sign in required"})
            return
        try:
            p = self.read_json_dict(max_bytes=131072)
        except Exception:
            self.send_json(400, {"ok": False, "error": "Invalid JSON"})
            return
        res = DB.register_ai_model_v4(uk, self._get_profile_display_name(uk), p.get("model") if isinstance(p.get("model"), dict) else p)
        self.send_json(200 if res.get("ok") else (403 if res.get("forbidden") else 400), res)

    def log_message(self, fmt, *args):
        p = getattr(self, "path", "")
        if "/api/health" in p or "/api/live/" in p or "/api/support/messages" in p or "/api/telemetry/" in p or "/api/pvp/sync" in p:
            return
        line = re.sub(r"(?i)(token|pin|secret|password)=[^&\s]+", r"\1=REDACTED", fmt % args)
        write_log(f"[{self.log_date_time_string()}] {line}")


class RobustThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True
    request_queue_size = 64

    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        if isinstance(exc, (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, socket.timeout, TimeoutError)):
            return
        write_log(f"[ERROR] client={client_address} err={exc!r}")


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8248
    bind = sys.argv[2] if len(sys.argv) > 2 else "127.0.0.1"
    threading.Thread(target=telegram_reply_poller, daemon=True).start()
    threading.Thread(target=telegram_digest_loop, daemon=True).start()
    BOT_ARENA.start_background_loop()
    server = RobustThreadingHTTPServer((bind, port), GameHandler)
    write_log(f"2048 server listening on http://{bind}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
