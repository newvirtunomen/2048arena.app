# 2048 Arena v6.0.0 — Beyond the Grid: Master Plan

- **Repository**: https://github.com/newvirtunomen/2048arena.app
- **Production**: https://2048arena.app
- **Baseline**: `v5.0.0 Arena Ascension` (`main @ 581fe08`)
- **Target**: `v6.0.0 Beyond the Grid` (Build `600`, `assetRev: 600`, branch `feat/v6.0.0-beyond-the-grid`)
- **Product Principles**: Free, Ad-Free, Open-Source, Guest-First, Privacy-Respecting, Deterministic & Verifiable, Zero Mock/Fake Data.

## Phase Roadmap & Dependencies

| Phase | Scope | Key Deliverables | Status |
|---|---|---|---|
| **Phase 0** | Full Audit & Baseline | Backend/Security/SDK audit, Frontend/Engine/AI audit, live 10-domain probe, `docs/v6/*` | `Verified` |
| **Phase 1** | Design System 6.0 & Global UX | OLED `#000000` + `system` theme, independent Board Theme, Colorblind sub-portal parity, High-Contrast fix, shared SVG icon registry, `Ctrl+K` Command Palette, global Offline banner, `aria-live` announcer, modal focus trap, 6-language portal shell | `In Progress` |
| **Phase 2** | Unified Engine 6.0 & Strategy Modes | 3 real strategy modes (`conveyor`, `fog`, `bomb`), state export/import & branch-from-history, mode registry & Play portal integration | `Planned` |
| **Phase 3** | AI Lab 6.0, Workshop 6.0, Arena 6.0 & Developer Portal | Non-blocking chunked/Worker AI benchmarks & training with Cancel, persistent Model Registry, Interactive AI Playground (editable board + multi-algo comparison), Workshop Remix fix + Level Studio reload/publish, Arena real `/api/v4/tournaments` wiring (zero mock players), new `developer.html` portal | `Planned` |
| **Phase 4** | Backend Security P0, Modular `backend/` & Installable SDKs | `backend/security.py` & `backend/replay_verifier.py`, close Glicko/PvP forgery, single-use user/mode-bound `verifiedReplayId`, global POST rate limiter, PBKDF2 600k upgrade fix, SQLite-persisted `AUTH_LOCKOUT`, `sdk/python/pyproject.toml` + NumPy Gymnasium parity, `sdk/js/package.json` | `Planned` |
| **Phase 5** | Cross-Platform, i18n, SEO & Version Sync | `version.json` -> `v6.0.0` (Build 600), `sw.js`, `sitemap.xml`, `robots.txt`, `.env.example`, CI updates | `Planned` |
| **Phase 6** | 3-Round Independent Verification & Release Docs | Pass 1 (Logic/Unit/API/Security), Pass 2 (Visual/Responsive/A11y Browser E2E across 320px–1440px), Pass 3 (Architecture/Perf/Migration/Release Checklist) | `Planned` |
