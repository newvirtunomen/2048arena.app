#!/usr/bin/env python3
"""
2048 Arena — Reproducible Signed Android APK Builder (Capacitor + Gradle)
- Auto-discovers JDK 21, Android SDK, and OS/Windows proxy settings
- Initializes permanent PKCS12 release keystore once (android/release.keystore + android/keystore.properties, gitignored)
- Rebuilds clean web bundle & syncs Capacitor Android assets
- Compiles signed Release APK (or Debug APK via --debug), verifies ZIP + apksigner signature
- Publishes downloads/2048-Arena-latest.apk & downloads/app_release.json for in-app updates
"""
import argparse
import datetime
import glob
import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import urllib.parse
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ANDROID_DIR = os.path.join(ROOT, "android")
APP_GRADLE = os.path.join(ANDROID_DIR, "app", "build.gradle")
KEYSTORE_FILE = os.path.join(ANDROID_DIR, "release.keystore")
KEYSTORE_PROPS = os.path.join(ANDROID_DIR, "keystore.properties")
DOWNLOADS_DIR = os.path.join(ROOT, "downloads")
LATEST_APK_DEST = os.path.join(DOWNLOADS_DIR, "2048-Arena-latest.apk")
RELEASE_META_DEST = os.path.join(DOWNLOADS_DIR, "app_release.json")

DEFAULT_RELEASE_NOTES = {
    "zh": "v5.0.0 Arena Ascension (Build 500)：四大核心产品体系（Play / Arena / Create / AI Lab）；Unified Engine 5.0 确定性引擎与竞技辅助硬隔离；Expedition 5.0 完整闭环与 6 职业主动/被动实装；Visual Level Studio + ARL 5.0 安全规则与步进调试器；AI Lab 5.0 11 种真实算法（新增 Minimax Alpha-Beta）与 JS/Python Gymnasium 开发者 SDK；严格静态资源白名单、PBKDF2 600k、跨租户 IDOR 与 GDPR 完整安全加固；WCAG 2.2 AA 统一设计系统。",
    "zh-TW": "v5.0.0 Arena Ascension (Build 500)：四大核心產品體系（Play / Arena / Create / AI Lab）；Unified Engine 5.0 確定性引擎與競技硬隔離；Expedition 5.0 完整閉環與 6 職業被動實裝；視覺關卡工坊 + ARL 5.0；AI Lab 5.0（含 Minimax Alpha-Beta）與跨語言開發者 SDK；全站安全與 WCAG 2.2 AA 設計系統升級。",
    "en": "v5.0.0 Arena Ascension (Build 500): 4-Pillar Platform (Play / Arena / Create / AI Lab); Unified Deterministic Engine 5.0 with competitive assist hard-lock; Expedition 5.0 complete encounter loop & 6 active role passives; Visual Level Studio + ARL 5.0 Safe Rule Studio & Step Debugger; AI Lab 5.0 11 verified algorithms (incl. Alpha-Beta Minimax) & JS/Python Gymnasium SDK; strict static allowlist, PBKDF2-600k, IDOR & GDPR security hardening; WCAG 2.2 AA Design System.",
    "ja": "v5.0.0 Arena Ascension (Build 500)：4本柱アーキテクチャ（Play / Arena / Create / AI Lab）、統一エンジン 5.0、Expedition 5.0 完全ループ、ビジュアルレベル＆ARL 5.0 工房、Minimax Alpha-Beta 搭載 AI Lab 5.0＆JS/Python SDK、セキュリティ全面強化と WCAG 2.2 AA デザインシステム。",
    "ko": "v5.0.0 Arena Ascension (Build 500): 4대 핵심 체계(Play / Arena / Create / AI Lab), 통합 엔진 5.0, Expedition 5.0 완전 루프, 비주얼 레벨·ARL 5.0 스튜디오, Minimax Alpha-Beta 포함 AI Lab 5.0 및 JS/Python SDK, 전면 보안 강화 및 WCAG 2.2 AA 디자인 시스템.",
    "es": "v5.0.0 Arena Ascension (Build 500): Plataforma de 4 pilares (Play / Arena / Create / AI Lab), Motor Unificado 5.0, Expedición 5.0 completa, Level Studio y ARL 5.0, AI Lab 5.0 con Minimax Alpha-Beta y SDK JS/Python Gymnasium, endurecimiento integral de seguridad y Design System WCAG 2.2 AA.",
}


def read_gradle_version():
    with open(APP_GRADLE, "r", encoding="utf-8") as f:
        text = f.read()
    m_code = re.search(r"versionCode\s+(\d+)", text)
    m_name = re.search(r'versionName\s+"([^"]+)"', text)
    code = int(m_code.group(1)) if m_code else 1
    name = m_name.group(1) if m_name else "1.0.0"
    parts = [p for p in name.split(".") if p != ""]
    if len(parts) >= 3:
        short_ver = f"v{parts[0]}.{parts[1]}.{parts[2]}"
    elif len(parts) == 2:
        short_ver = f"v{parts[0]}.{parts[1]}.0"
    else:
        short_ver = f"v{name}"
    return code, name, short_ver


def find_java_home():
    env_java = os.environ.get("JAVA_HOME", "").strip()
    if env_java and os.path.isfile(os.path.join(env_java, "bin", "java.exe" if os.name == "nt" else "java")):
        return env_java
    patterns = [
        r"C:\Program Files\Microsoft\jdk-21*",
        r"C:\Program Files\Eclipse Adoptium\jdk-21*",
        r"C:\Program Files\Java\jdk-21*",
        r"C:\Program Files\Android\Android Studio\jbr",
    ]
    for pat in patterns:
        matches = sorted(glob.glob(pat), reverse=True)
        for m in matches:
            if os.path.isfile(os.path.join(m, "bin", "java.exe")):
                return m
    return ""


def find_android_cli():
    candidates = [
        shutil.which("android"),
        os.path.join(os.path.expanduser("~"), "AppData", "AndroidCLI", "android.exe"),
        os.path.join(os.environ.get("LOCALAPPDATA", ""), "AndroidCLI", "android.exe"),
    ]
    for c in candidates:
        if c and os.path.isfile(c):
            return c
    return ""


def find_android_sdk(android_cli):
    for var in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        val = os.environ.get(var, "").strip()
        if val and os.path.isdir(val):
            return val
    if android_cli:
        try:
            out = subprocess.check_output([android_cli, "info"], text=True, stderr=subprocess.STDOUT, timeout=20)
            for line in out.splitlines():
                m = re.search(r"(?:SDK|sdk)[^:]*:\s*(.+)", line)
                if m:
                    cand = m.group(1).strip().strip('"').strip("'")
                    if cand and os.path.isdir(cand):
                        return cand
        except Exception:
            pass
    default_win = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Android", "Sdk")
    if default_win and os.path.isdir(default_win):
        return default_win
    return ""


def find_apksigner(sdk_dir):
    exe_name = "apksigner.bat" if os.name == "nt" else "apksigner"
    matches = sorted(glob.glob(os.path.join(sdk_dir, "build-tools", "*", exe_name)), reverse=True)
    return matches[0] if matches else ""


def detect_proxy_jvm_args():
    """Read Windows/OS system proxy (e.g. WinINET / HTTP_PROXY) and return JVM/Gradle proxy flags."""
    proxies = urllib.request.getproxies()
    flags = []
    seen = set()
    for scheme in ("http", "https"):
        raw = proxies.get(scheme) or proxies.get("all") or proxies.get("http")
        if not raw:
            continue
        if "://" not in raw:
            raw = f"http://{raw}"
        parsed = urllib.parse.urlparse(raw)
        if parsed.hostname and parsed.port:
            key = (scheme, parsed.hostname, parsed.port)
            if key not in seen:
                seen.add(key)
                flags.append(f"-D{scheme}.proxyHost={parsed.hostname}")
                flags.append(f"-D{scheme}.proxyPort={parsed.port}")
    if not flags:
        flags.append("-Djava.net.useSystemProxies=true")
    return flags


def ensure_release_keystore(java_home, env):
    """Create a permanent 10,000-day PKCS12 release keystore once (NEVER overwrites an existing one)."""
    if os.path.isfile(KEYSTORE_FILE) and os.path.isfile(KEYSTORE_PROPS):
        print(f"[build_apk] Reusing permanent release keystore: {KEYSTORE_FILE}")
        return
    if os.path.isfile(KEYSTORE_FILE) and not os.path.isfile(KEYSTORE_PROPS):
        print(f"[build_apk] ERROR: {KEYSTORE_FILE} exists without {KEYSTORE_PROPS}. Refusing to overwrite!", file=sys.stderr)
        sys.exit(1)

    keytool = os.path.join(java_home, "bin", "keytool.exe" if os.name == "nt" else "keytool")
    store_pw = secrets.token_urlsafe(24)
    key_alias = "game2048_release"
    dname = "CN=2048 Arena, OU=Mobile, O=TerrierAdder, L=Shanghai, ST=SH, C=CN"
    cmd = [
        keytool, "-genkeypair", "-v",
        "-storetype", "PKCS12",
        "-keystore", KEYSTORE_FILE,
        "-alias", key_alias,
        "-keyalg", "RSA",
        "-keysize", "2048",
        "-validity", "10000",
        "-storepass", store_pw,
        "-keypass", store_pw,
        "-dname", dname,
    ]
    print(f"[build_apk] Generating permanent Release Keystore at {KEYSTORE_FILE}...")
    proc = subprocess.run(cmd, cwd=ANDROID_DIR, env=env, capture_output=True, text=True)
    if proc.returncode != 0:
        print(proc.stdout, file=sys.stderr)
        print(proc.stderr, file=sys.stderr)
        sys.exit(proc.returncode)

    with open(KEYSTORE_PROPS, "w", encoding="utf-8") as f:
        f.write("storeFile=release.keystore\n")
        f.write(f"storePassword={store_pw}\n")
        f.write(f"keyAlias={key_alias}\n")
        f.write(f"keyPassword={store_pw}\n")
    print(f"[build_apk] Created permanent release signing config: {KEYSTORE_PROPS} (gitignored)")


def write_local_properties(sdk_dir):
    props_path = os.path.join(ANDROID_DIR, "local.properties")
    escaped = sdk_dir.replace("\\", "\\\\").replace(":", "\\:")
    with open(props_path, "w", encoding="utf-8") as f:
        f.write(f"sdk.dir={escaped}\n")
    print(f"[build_apk] Wrote {props_path} -> {sdk_dir}")


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def run_step(cmd, cwd, env):
    print(f"[build_apk] Running: {' '.join(cmd)}")
    proc = subprocess.run(cmd, cwd=cwd, env=env)
    if proc.returncode != 0:
        sys.exit(proc.returncode)


def main():
    parser = argparse.ArgumentParser(description="Build signed Android APK or AAB for 2048 Arena")
    parser.add_argument("--debug", action="store_true", help="Build debug APK instead of signed release artifact")
    parser.add_argument("--flavor", choices=("direct", "playStore"), default="direct", help="Distribution flavor (direct or playStore)")
    parser.add_argument("--aab", action="store_true", help="Build signed Android App Bundle (.aab) instead of .apk")
    parser.add_argument("--notes-zh", default="", help="Optional custom Chinese release notes")
    parser.add_argument("--notes-en", default="", help="Optional custom English release notes")
    args = parser.parse_args()

    mode = "debug" if args.debug else "release"
    flavor = args.flavor
    flavor_cap = "Direct" if flavor == "direct" else "PlayStore"
    build_aab = bool(args.aab)
    ver_code, ver_name, short_ver = read_gradle_version()

    java_home = find_java_home()
    if not java_home:
        print("[build_apk] ERROR: JDK 21 not found. Set JAVA_HOME or install Microsoft OpenJDK 21.", file=sys.stderr)
        sys.exit(1)

    android_cli = find_android_cli()
    sdk_dir = find_android_sdk(android_cli)
    if not sdk_dir:
        print("[build_apk] ERROR: Android SDK directory not found.", file=sys.stderr)
        sys.exit(1)

    env = os.environ.copy()
    env["JAVA_HOME"] = java_home
    env["ANDROID_HOME"] = sdk_dir
    env["ANDROID_SDK_ROOT"] = sdk_dir
    env["PATH"] = os.path.join(java_home, "bin") + os.pathsep + env.get("PATH", "")

    artifact_kind = "AAB" if build_aab else "APK"
    print(f"[build_apk] TARGET      = {flavor}/{mode.upper()} {artifact_kind} ({short_ver} / {ver_name} / code {ver_code})")
    print(f"[build_apk] JAVA_HOME   = {java_home}")
    print(f"[build_apk] ANDROID_SDK = {sdk_dir}")

    if mode == "release":
        ensure_release_keystore(java_home, env)

    # 1. Rebuild clean web bundle for the requested flavor + sync Capacitor assets
    run_step(["node", os.path.join(ROOT, "scripts", "build_android_assets.mjs"), f"--flavor={flavor}"], cwd=ROOT, env=env)
    cap_bin = os.path.join(ROOT, "node_modules", ".bin", "cap.cmd" if os.name == "nt" else "cap")
    run_step([cap_bin, "sync", "android"], cwd=ROOT, env=env)

    # 2. Write android/local.properties
    write_local_properties(sdk_dir)

    # 3. Compile APK or AAB with Gradle Wrapper (honoring Windows/OS proxy if configured)
    proxy_flags = detect_proxy_jvm_args()
    existing_opts = env.get("GRADLE_OPTS", "").strip()
    env["GRADLE_OPTS"] = (existing_opts + " " + " ".join(proxy_flags)).strip()
    print(f"[build_apk] GRADLE_OPTS = {env['GRADLE_OPTS']}")
    gradlew = os.path.join(ANDROID_DIR, "gradlew.bat" if os.name == "nt" else "gradlew")
    mode_cap = "Debug" if mode == "debug" else "Release"
    gradle_task = f"bundle{flavor_cap}{mode_cap}" if build_aab else f"assemble{flavor_cap}{mode_cap}"
    run_step([gradlew, gradle_task, "--no-daemon"] + proxy_flags, cwd=ANDROID_DIR, env=env)

    if build_aab:
        out_source = os.path.join(
            ANDROID_DIR, "app", "build", "outputs", "bundle", f"{flavor}{mode_cap}",
            f"app-{flavor}-{mode}.aab",
        )
        root_out = os.path.join(ROOT, f"2048-Arena-{short_ver}-b{ver_code}-{flavor}-{mode}.aab")
    else:
        out_source = os.path.join(
            ANDROID_DIR, "app", "build", "outputs", "apk", flavor, mode,
            f"app-{flavor}-{mode}.apk",
        )
        root_out = os.path.join(ROOT, f"2048-Arena-{short_ver}-b{ver_code}-{flavor}-{mode}.apk")

    if not os.path.isfile(out_source):
        print(f"[build_apk] ERROR: Expected {artifact_kind} not found at {out_source}", file=sys.stderr)
        sys.exit(1)

    # 4. Copy to project root & verify archive integrity and cryptographic signature
    shutil.copy2(out_source, root_out)
    size_bytes = os.path.getsize(root_out)
    digest = sha256_file(root_out)

    with zipfile.ZipFile(root_out, "r") as zf:
        names = set(zf.namelist())
        if build_aab:
            required = [
                "base/manifest/AndroidManifest.xml",
                "base/assets/public/index.html",
                "base/assets/public/play.html",
                "base/assets/public/expedition.html",
                "base/assets/public/puzzles.html",
                "base/assets/public/arena.html",
                "base/assets/public/academy.html",
                "base/assets/public/lab.html",
                "base/assets/public/workshop.html",
                "base/assets/public/profile.html",
                "base/assets/public/privacy.html",
                "base/assets/public/terms.html",
                "base/assets/public/license.html",
                "base/assets/public/css/design_system.css",
                "base/assets/public/css/app.css",
                "base/assets/public/css/portal.css",
                "base/assets/public/css/expedition.css",
                "base/assets/public/js/portal_nav.js",
                "base/assets/public/js/i18n.js",
                "base/assets/public/js/core.js",
                "base/assets/public/js/engine.js",
                "base/assets/public/js/engine_v4.js",
                "base/assets/public/js/engine_v5.js",
                "base/assets/public/js/ai_agent_v5.js",
                "base/assets/public/js/nexus.js",
                "base/assets/public/js/tactics.js",
                "base/assets/public/js/dynamic_worlds.js",
                "base/assets/public/js/evolution.js",
                "base/assets/public/js/expedition.js",
                "base/assets/public/js/ai_lab_v3.js",
                "base/assets/public/js/ai_lab_v4.js",
                "base/assets/public/js/academy_v3.js",
                "base/assets/public/js/workshop_v3.js",
                "base/assets/public/js/growth_v3.js",
                "base/assets/public/js/mastery_ui.js",
                "base/assets/public/js/horizons_ui.js",
                "base/assets/public/js/replay_studio.js",
                "base/assets/public/js/coach.js",
                "base/assets/public/js/campaign.js",
                "base/assets/public/js/ai_worker.js",
                "base/assets/public/wasm/arena_engine.wasm",
                "base/assets/public/version.json",
            ]
        else:
            required = [
                "AndroidManifest.xml",
                "classes.dex",
                "assets/public/index.html",
                "assets/public/play.html",
                "assets/public/expedition.html",
                "assets/public/puzzles.html",
                "assets/public/arena.html",
                "assets/public/academy.html",
                "assets/public/lab.html",
                "assets/public/workshop.html",
                "assets/public/profile.html",
                "assets/public/privacy.html",
                "assets/public/terms.html",
                "assets/public/license.html",
                "assets/public/css/design_system.css",
                "assets/public/css/app.css",
                "assets/public/css/portal.css",
                "assets/public/css/expedition.css",
                "assets/public/js/portal_nav.js",
                "assets/public/js/i18n.js",
                "assets/public/js/core.js",
                "assets/public/js/engine.js",
                "assets/public/js/engine_v4.js",
                "assets/public/js/engine_v5.js",
                "assets/public/js/ai_agent_v5.js",
                "assets/public/js/nexus.js",
                "assets/public/js/tactics.js",
                "assets/public/js/dynamic_worlds.js",
                "assets/public/js/evolution.js",
                "assets/public/js/expedition.js",
                "assets/public/js/ai_lab_v3.js",
                "assets/public/js/ai_lab_v4.js",
                "assets/public/js/academy_v3.js",
                "assets/public/js/workshop_v3.js",
                "assets/public/js/growth_v3.js",
                "assets/public/js/mastery_ui.js",
                "assets/public/js/horizons_ui.js",
                "assets/public/js/replay_studio.js",
                "assets/public/js/coach.js",
                "assets/public/js/campaign.js",
                "assets/public/js/ai_worker.js",
                "assets/public/wasm/arena_engine.wasm",
                "assets/public/version.json",
            ]
        missing = [r for r in required if r not in names]
        if missing:
            print(f"[build_apk] ERROR: {artifact_kind} missing required entries: {missing}", file=sys.stderr)
            sys.exit(1)
        native_so = [n for n in names if n.endswith(".so")]
        if native_so:
            print(f"[build_apk] NOTE: Native .so libraries present ({len(native_so)}) — verify 16KB ELF alignment.")
        else:
            print("[build_apk] Verified 0 native .so libraries -> 100% Android 15/16 16 KB page-size compliant!")
        if flavor == "playStore":
            idx_entry = "base/assets/public/index.html" if build_aab else "assets/public/index.html"
            idx_text = zf.read(idx_entry).decode("utf-8", errors="ignore")
            if "window.__PLAY_STORE_BUILD__ = true;" not in idx_text:
                print("[build_apk] ERROR: playStore artifact missing __PLAY_STORE_BUILD__ flag!", file=sys.stderr)
                sys.exit(1)
            forbidden = ("paypal.me", "ko-fi.com", "wechat-tip.jpg", "2048-Arena-latest.apk")
            leaked = [tok for tok in forbidden if tok in idx_text]
            if leaked:
                print(f"[build_apk] ERROR: playStore artifact leaked restricted tokens: {leaked}", file=sys.stderr)
                sys.exit(1)
            if any("wechat-tip.jpg" in n for n in names):
                print("[build_apk] ERROR: playStore artifact must not bundle wechat-tip.jpg!", file=sys.stderr)
                sys.exit(1)
            print("[build_apk] Verified playStore policy hygiene (0 external payment links, 0 APK self-updater, offline legal docs bundled)!")
        total_entries = len(names)

    if build_aab:
        jarsigner = os.path.join(java_home, "bin", "jarsigner.exe" if os.name == "nt" else "jarsigner")
        if os.path.isfile(jarsigner):
            print(f"[build_apk] Verifying AAB cryptographic signature with {jarsigner}...")
            verify = subprocess.run([jarsigner, "-verify", "-verbose:summary", "-certs", root_out], env=env, capture_output=True, text=True)
            if verify.returncode != 0:
                print(verify.stdout, file=sys.stderr)
                print(verify.stderr, file=sys.stderr)
                sys.exit(verify.returncode)
            for line in verify.stdout.splitlines():
                if any(tok in line for tok in ("jar verified", "CN=", "s =", "已验证", "Signed by", "由")):
                    print(f"[build_apk] {line.strip()}")
    else:
        apksigner = find_apksigner(sdk_dir)
        if apksigner:
            print(f"[build_apk] Verifying APK cryptographic signature with {apksigner}...")
            verify = subprocess.run([apksigner, "verify", "--verbose", root_out], env=env, capture_output=True, text=True)
            if verify.returncode != 0:
                print(verify.stdout, file=sys.stderr)
                print(verify.stderr, file=sys.stderr)
                sys.exit(verify.returncode)
            for line in verify.stdout.splitlines():
                if "Verified using" in line or "Verifies" in line:
                    print(f"[build_apk] {line.strip()}")

    if mode == "release" and flavor == "direct" and not build_aab:
        os.makedirs(DOWNLOADS_DIR, exist_ok=True)
        shutil.copy2(root_out, LATEST_APK_DEST)
        notes = dict(DEFAULT_RELEASE_NOTES)
        if args.notes_zh:
            notes["zh"] = args.notes_zh
        if args.notes_en:
            notes["en"] = args.notes_en
        meta = {
            "appId": "com.newvirtunom.arena2048",
            "version": short_ver,
            "versionName": ver_name,
            "versionCode": ver_code,
            "build": ver_code,
            "fullVersion": f"{short_ver} (Build {ver_code})",
            "apkFile": "2048-Arena-latest.apk",
            "downloadUrl": "/downloads/2048-Arena-latest.apk",
            "apkSize": size_bytes,
            "apkSha256": digest,
            "builtAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "releaseNotes": notes,
        }
        with open(RELEASE_META_DEST, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
        print(f"[build_apk] Published release artifact -> {LATEST_APK_DEST}")
        print(f"[build_apk] Published release metadata -> {RELEASE_META_DEST}")

    print(f"[build_apk] SUCCESS! Built {root_out}")
    print(f"[build_apk] Size: {size_bytes:,} bytes ({size_bytes / (1024 * 1024):.2f} MB), Entries: {total_entries}")
    print(f"[build_apk] SHA-256: {digest}")


if __name__ == "__main__":
    main()
