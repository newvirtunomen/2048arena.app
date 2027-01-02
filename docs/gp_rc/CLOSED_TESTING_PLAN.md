# 2048 Arena — Google Play Closed Testing Plan (14-Day Track)

## 1. Entry Requirements (Google Play Personal Developer Account)
- Upload `2048-Arena-v6.0.0-b600-playStore-release.aab` to **Closed testing** track in Google Play Console.
- Recruit at least **12 opt-in testers** continuously opted in for **14 consecutive days** before applying for Production access.
- Ensure **Data Safety** form matches `https://2048arena.app/privacy` (v6.0.0 disclosures) and **Account Deletion URL** is set to `https://2048arena.app/privacy#deletion`.

## 2. Mandatory Physical Device Verification Matrix
Complete these checks on real Android devices (covers `GP-016`):
- [ ] **Cold Start & Splash**: Launch on Android 12, 14, 15/16 (small phone 360dp, large phone 412dp, 10" tablet). Verify no white flash and Edge-to-Edge status/nav bar padding.
- [ ] **Offline Airplane Mode**: Enable Airplane Mode → launch app → play Classic, Expedition, Puzzles, switch between `en`, `zh`, `ar` (RTL), `he` (RTL) → verify board stays LTR and moves/saves work 100% offline.
- [ ] **Back Gesture & Lifecycle**: Test Android predictive back gesture inside modals, sub-portals, and double-back to exit; background app for 5 minutes and resume without losing board state.
- [ ] **Google Sign-In (Credential Manager)**: Verify native Sign in with Google flow, session persistence across cold restart, cloud save upload/pull, and account deletion flow.
- [ ] **Accessibility**: Enable Android system font scale `130%` and TalkBack; verify controls remain clickable and readable.
- [ ] **Play Store Hygiene**: Confirm zero external payment links, zero APK self-update prompts, and offline Privacy/Terms/License modals open cleanly.

## 3. Exit Criteria for Production Promotion
- 0 unresolved P0/P1 crashes in Android Vitals (crash-free sessions ≥ 99.5%, ANR rate < 0.47%).
- All 6 physical device verification checkboxes above signed off.
- Any tester-reported localization or layout issues triaged and patched in a subsequent RC build if needed.
