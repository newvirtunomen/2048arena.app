# 2048 Arena — Release & Rollback Runbook

## 1. Keystore & Signing Safety
- Release keystore: `android/release.keystore` (NEVER commit to Git; verify `.gitignore` excludes `*.keystore` and `keystore.properties`).
- **Before Play Console Upload**: Maintain at least 2 encrypted offline backups of `release.keystore` and `keystore.properties` (Google Play App Signing uses this as the upload key).

## 2. Production Rollout Procedure (After User Approval)
1. **Merge & Tag**:
   - Merge `release/v6.0.1-gp-rc` into `main` after verifying `npm test` and `npm run test:e2e`.
   - Tag release cleanly (`git tag v6.0.1-gp-rc`).
2. **Web Production Deploy (`2048arena.app`)**:
   - Back up SQLite database (`game2048.db`) before restarting service.
   - Pull latest `main`, restart systemd service, and verify `/api/health`, `/privacy`, `/js/locales/ar.json`, and all sub-portals.
3. **Google Play Staged Rollout**:
   - Upload `2048-Arena-v6.0.0-b600-playStore-release.aab` to Internal → Closed Testing (14 days) → Production staged rollout: **5% → 20% → 50% → 100%** over 7 days while monitoring Android Vitals.

## 3. Emergency Rollback Procedure
- **Google Play**: Halt staged rollout immediately in Play Console (`Release → Halt rollout`) and promote the previous verified `versionCode` release if a critical regression appears.
- **Web / Backend**: Restore previous git commit (`git checkout <prev_sha>`), restore pre-deploy `game2048.db` snapshot if schema/data was affected, restart service, and verify `/api/health`.
- **Direct APK**: Repoint `downloads/2048-Arena-latest.apk` and `downloads/app_release.json` to the last known-good APK build.
