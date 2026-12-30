# 2048 Arena v6.0.0 — Technical Decisions Log (ADR)

## ADR-001: Modular Monolith over Microservices / Heavy Frameworks
- **Decision**: Retain zero-build vanilla JS + Python stdlib `ThreadingHTTPServer` + SQLite WAL, while extracting reusable backend domain modules into `backend/` (`backend/security.py`, `backend/replay_verifier.py`).
- **Rationale**: Keeps deployment cost minimal on a single personal VPS, preserves 100% compatibility with existing SQLite + JSON archives, and allows incremental modularization without risky full rewrites.

## ADR-002: Unified 10-Portal Architecture (`developer.html` added)
- **Decision**: Retain the fast, zero-scroll dedicated portal architecture (`index`, `play`, `expedition`, `puzzles`, `arena`, `academy`, `lab`, `workshop`, `profile`, plus new `developer.html`), unified by `js/portal_nav.js` (SVG icons, `Ctrl+K` Command Palette, 6-lang shell, OLED/System/Board themes, Offline bar, `aria-live`).
- **Rationale**: Keeps each studio focused and fast while eliminating navigation fragmentation via cross-subdomain cookies and `Ctrl+K` instant jump.

## ADR-003: Deferred Items (Honest Scope Boundaries)
- **Full JSON-to-SQLite Retirement**: Deferred to v6.1 to avoid irreversible production migration risk during v6.0.0.
- **Native WebSocket / ASGI Migration**: Deferred to v6.1; existing HTTP polling + server-authoritative async arenas/tournaments operate reliably on the single VPS.
- **Nonce-only Strict CSP (removing `'unsafe-inline'`)**: Deferred to v6.1 after extracting `index.html`'s legacy inline script block.
