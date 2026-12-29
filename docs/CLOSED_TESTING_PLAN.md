# 2048 Arena — Google Play Closed Testing Plan & Feedback Log Template

For personal Google Play developer accounts created after Nov 2023, Google Play requires **at least 12 real testers opted into a Closed Testing track continuously for 14 consecutive days** before applying for Production access. **Never fabricate testers or feedback.**

## 1. Closed Test Release Setup
1. Upload `2048-Arena-v1.1.0-b180-playStore-release.aab` to **Play Console → Testing → Closed testing**.
2. Create an opt-in email list (or Google Group) of **15–20 real testers** (buffer above 12 in case someone opts out) across varied Android versions (Android 10–16) and screen sizes (standard phone, notch/cutout phone, tablet/foldable).
3. Share the Play Console Web opt-in URL and ask each tester to install from Google Play and keep the app installed for all 14 days.

## 2. Guided Test Checklist for Testers
Ask testers to check and report on:
- [ ] **Cold Start & Splash**: Smooth launch with dark obsidian 2048 Arena splash (no white flash or clipped icon).
- [ ] **Safe Area & Navigation**: Top status bar/notch and bottom gesture bar do not cover buttons or bottom tabs.
- [ ] **Touch & Swiping**: Fast continuous swipes in Classic & Blitz feel responsive with zero accidental page scroll or zoom.
- [ ] **Hardware Back Gesture**: Closes modals → pauses active game → returns to Play tab → double-tap exits cleanly.
- [ ] **Background / Resume**: Switching away mid-Blitz pauses countdown and saves progress accurately.
- [ ] **Airplane Mode (Offline)**: Playing Classic, Seed Studio (`SEQ-`), Save Slots, AI Lab, and opening Privacy Policy / Terms / License all work cleanly offline.
- [ ] **Online Features**: Optional account creation, Cloud Save upload/pull, Daily Challenge leaderboard, Workshop browse/play, and Account Deletion flow.
- [ ] **Accessibility & Language**: Switching between 简体中文 / English / 日本語 / 한국어 / Español and toggling Colorblind / Dark themes.

## 3. Real Tester Feedback Log Template
*(Record actual feedback received during the 14-day window — required when answering Google Play's Production Access questionnaire.)*

| Date | Tester (Alias) | Device & Android Ver | Build | Area | Observed Issue / Suggestion | Fix Applied (Commit / Build) | Status |
|---|---|---|---|---|---|---|---|
| YYYY-MM-DD | Tester-01 | e.g. Pixel 8 / Android 16 | b180 | | | | |
| YYYY-MM-DD | Tester-02 | e.g. Galaxy S23 / Android 15 | b180 | | | | |

## 4. Production Access Questionnaire Preparation
After 14 continuous days with ≥12 opted-in testers:
- Summarize how testers were recruited (friends/community players genuinely playing on diverse Android devices).
- Document real bugs fixed or UX tweaks shipped in a follow-up closed-test build (e.g. `b181`) based on tester feedback.
- Verify Android Vitals in Play Console show Crash Rate `< 1.09%` and ANR Rate `< 0.47%`.
