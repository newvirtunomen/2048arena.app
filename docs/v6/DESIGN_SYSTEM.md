# 2048 Arena v6.0.0 — Design System Specification

- **Source of Truth**: `css/design_system.css`, `css/portal.css`, `css/app.css`, `css/expedition.css`.
- **Platform Themes (17)**: `system` (auto OS dark/light), `oled` (`#000000` pure black), `classic`, `minimal`, `sage`, `dark`, `cyber`, `aurora`, `sunset`, `sakura`, `obsidian`, `ocean`, `matcha`, `amber`, `lavender`, `nord`, `espresso`.
- **Independent Board Themes (4)**: `classic`, `minimal`, `high-contrast`, `neon` (`data-board-theme`), decoupled from Platform Theme.
- **Accessibility (WCAG 2.2 AA)**:
  - Unified High-Contrast (`[data-a11y="high-contrast"]` + `body.hc-mode`) across all 10 portals.
  - Okabe-Ito Colorblind-Safe Palette (`body.cb-mode`) applied to both Classic `.tile-inner` AND sub-portal `.h4-cell[data-v="2".."2048"]`.
  - Skip links, `focus-visible` rings, `prefers-reduced-motion`, shared `aria-live="polite"` announcer (`P.announce()`), `dir="rtl"` readiness.
- **Unified SVG Iconography**: `P.icon(name)` inline 15×15 stroke SVG registry across topbar, switcher, settings, and `Ctrl+K` Command Palette.
- **Feedback States**: `.ds-skeleton`, `.ds-empty`, `.ds-error` (with retry button), `.ds-offline-banner`, `.ds-cmd-palette`.
