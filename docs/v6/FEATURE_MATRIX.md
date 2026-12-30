# 2048 Arena v6.0.0 — Feature & Gap Audit Matrix (Baseline v5.0.0 -> v6.0.0)

Status taxonomy: `Planned` | `In Progress` | `Implemented` | `Verified` | `Blocked` | `Deferred`

| Area | Feature / Module | v5.0.0 Baseline Reality | v6.0.0 Target Action | Priority | Status |
|---|---|---|---|---|---|
| **Design System** | OLED `#000000` & `system` Theme | `dark` is `#18181b`; `system` CSS exists but not selectable | Add `oled` + `system` themes + independent Board Theme | P1 | `Planned` |
| **Design System** | Colorblind & High-Contrast Parity | `cb-mode` broken on `.h4-cell`; `hc-mode` mismatch with `[data-a11y]` | Unify tokens so Colorblind & High-Contrast work on all 10 portals | P1 | `Planned` |
| **Design System** | Unified SVG Icon System | 7/8 sub-portals & `portal_nav.js` have 0 SVGs (raw emojis) | Add `P.icon()` SVG registry across topbar, switcher, settings & Ctrl+K | P1 | `Planned` |
| **Navigation** | Global `Ctrl+K` Command Palette | Missing everywhere | Implement cross-portal search (10 portals, 41 modes, 11 AIs, themes, actions) | P1 | `Planned` |
| **A11y & States** | `aria-live`, Focus Trap, Offline Banner, Retry/Skeleton | Only on `index.html`; 0 `aria-live` on sub-portals | Add shared announcer, focus trap, offline bar & empty/error/skeleton helpers in `portal_nav.js` | P1 | `Planned` |
| **i18n** | 6-Language Sub-Portal Shell | Sub-portals only did binary `zh`/`en` | Add 6-lang (`zh`, `zh-TW`, `en`, `ja`, `ko`, `es`) shell + RTL CSS support | P1 | `Planned` |
| **Engine 6.0** | New Distinct Strategy Modes | 38 modes (incl. Threes, Hex, Toroidal, Portal, Pure Logic) | Add `conveyor`, `fog`, `bomb` with real rules & determinism tests | P1 | `Planned` |
| **Expedition** | Roguelike Spire of Numerals | Fixed moves HUD, Shield tempo rescue, 44-relic Codex, secret Boss, defeat clearing | Preserve & verify end-to-end in v6 test suite | P1 | `Verified` |
| **AI Lab 6.0** | Non-Blocking Benchmarks/Training & Playground | Ran synchronously on main thread; static board; ephemeral registry | Async chunked/Worker execution with Cancel, persistent Model Registry, editable interactive Playground + Research index | P1 | `Planned` |
| **Workshop 6.0** | Remix & Level Studio Persistence | Remix ignored `item.arl`; Level Studio had no reload/publish | Load full `item.arl` graph on Remix; add Draft Reload & Community Publish | P1 | `Planned` |
| **Arena 6.0** | Real Tournament Persistence | `arena.html` used mock `Alpha..Delta` random scores | Replace with real `/api/v4/tournaments` creation/listing & honest empty state | P0 | `Planned` |
| **Developer** | Developer & SDK Portal | No dedicated developer portal | Create `developer.html` (`/developer` & `developer.2048arena.app`) | P1 | `Planned` |
| **Security** | Glicko-2 / Replay / Rate Limit / PBKDF2 / Lockout | Direct client Glicko mutation; 27 unrated POST routes; replay reuse; 120k PBKDF2 never upgraded; volatile lockout | Close all 5 P0 security gaps + `backend/security.py` + `tests/test_security_v6.py` | P0 | `Planned` |
| **SDK** | Installable Python & JS SDKs | Missing `pyproject.toml`, `package.json`; Gymnasium `ndarray` mismatch | Add `pyproject.toml` + NumPy ndarray return + `package.json` + parity tests | P1 | `Planned` |
| **Backend Split** | Full JSON -> SQLite & ASGI WebSocket Rewrite | 10 legacy JSON files + 62 SQLite tables on stdlib `ThreadingHTTPServer` | Modularize security & replay verifier into `backend/`; full JSON retirement & ASGI WebSocket migration **Deferred** to v6.1 to avoid risking live data compatibility | P2 | `Deferred` |
