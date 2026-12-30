# 2048 Arena v5.0.0 — System Architecture

## 1. Current Baseline (`v4.1.0`) vs Target Architecture (`v5.0.0`)

```mermaid
flowchart TB
  subgraph Clients["Multi-Platform Clients (Shared Design System & Core)"]
    WEB["Web Multi-Subdomain Portals\n2048arena.app (Home)\nplay / arena / workshop(create) / lab / academy"]
    PWA["PWA Offline Shell (sw.js)\nFault-tolerant asset cache"]
    AND["Android Capacitor 7.4.3\nDirect APK & Play Store AAB"]
    EXT["Chrome Extension MV3\nSynced core + AI"]
    SDK["Developer SDK (v5.0)\nJS/TS SDK + Python Gymnasium Env"]
  end

  subgraph EngineLayer["Unified Engine 5.0 (Deterministic, UI-Free)"]
    EV5["js/engine_v5.js\nCanonical Session / Action / Event / StateHash / ReplayV5"]
    CORE["js/core.js + js/engine.js + js/engine_v4.js\nBitboard/Rect/Hex/Toroidal/Portal/Terrain/ScopedRNG"]
    MODES["Play Modes\nClassic / Variants / Nexus / Tactics / DynamicWorlds / Expedition 5.0 / Campaign / PuzzleFoundry"]
    ARL["ARL 5.0 Safe Sandbox\nZero-eval Declarative Rule Compiler + Step Debugger"]
  end

  subgraph AILayer["AI Lab 5.0 (Worker-Offloaded)"]
    AGENT["js/ai_agent_v5.js\nUnified AIAgentV5 Registry (11 Real Algos incl. Minimax Alpha-Beta)"]
    WORKER["js/ai_worker.js + WASM Engine\nBenchmark / Training / Evolution / Replay Analysis"]
    NTUPLE["js/ntuple.js + Pro 5-Tuple Model\nTD(0) / TD(λ) / TC + Safe Hash Registry"]
  end

  subgraph Backend["Authoritative Python Backend (server.py + db.py)"]
    STATIC["Strict Allowlist Static Server\n(No super().do_GET, unquote+realpath containment)"]
    SEC["Security Middleware\nCSRF (Reject Origin:null) / Strict Prod CORS / Rate Limits / PBKDF2-600k / RBAC"]
    VERIFY["Authoritative Competitive Verifier\nServer Seeds / Rule Version Lock / Replay + StateHash + Tactics Step Verifier"]
    OPS["Privacy-Respecting Analytics 5.0\nOpt-out Enforced / Real Cohorts / Honest Sample Gating"]
    DB[("SQLite WAL (game2048.db)\nPRAGMA user_version Transactional Migrations + Verified Backups")]
  end

  Clients --> EngineLayer
  Clients --> AILayer
  Clients -->|HTTPS / SameSite=Lax HttpOnly Cookie / Session Token| Backend
  EngineLayer -.->|Shared Spec & Bit-Exact Parity| SDK
  VERIFY --> DB
  OPS --> DB
```

## 2. Four-Pillar Portal Mapping (Backward-Compatible Subdomains)
| Pillar | Primary Route / Subdomain | Backward-Compatible Aliases | Core Modules |
| :--- | :--- | :--- | :--- |
| **Home** | `https://2048arena.app/` (`/`) | `/index.html` | Fast Classic Play, Continue Card, Daily Challenge, 4-Pillar Entry |
| **Play** | `https://play.2048arena.app/` (`/play`) | `/nexus`, `/tactics`, `/worlds`, `/expedition`, `/academy` (`academy.2048arena.app`) | Classic, Categorized Variants, Nexus, Expedition 5.0, Campaign, Puzzle Foundry |
| **Arena** | `https://arena.2048arena.app/` (`/arena`) | — | Same-Seed / Timed / Move-Limited, Async & Live Duel, Authoritative Tactics, 8-Format Tournaments, Consolidated Glicko-2, Fairness |
| **Create** | `https://workshop.2048arena.app/` (`/create`, `/workshop`) | `create.2048arena.app` (alias) | Visual Level Studio, ARL 5.0 Visual + Code Rule Studio, Community Workshop |
| **AI Lab** | `https://lab.2048arena.app/` (`/lab`) | — | Unified 11-Algo Sandbox, Worker Benchmark Studio, N-Tuple Training Studio & Model Registry, Strategy Explorer, Analytics & SDK Docs |

## 3. Data & Storage Architecture
- **Client Persistence**: `js/storage_idb.js` (IndexedDB `queryRunHistory`, `saves`, `replays`, `model_registry`, `arl_rules`) with automatic localStorage migration fallback.
- **Server Persistence**: SQLite WAL (`game2048.db`, schema managed via versioned transactional `scripts/migrate_v5.py` with `PRAGMA user_version`, real SHA-256 checksums, pre-migration backup, and verified `--rollback`).
- **Static File Serving**: Strict allowlist (`ALLOWED_STATIC_FILES` + `ALLOWED_STATIC_DIRS`) with percent-decoding, path normalization, `os.path.realpath` containment, and explicit `403`/`404` on any non-allowlisted file (`.env`, `.db`, `.json` stores, `backups/`, `android/`, `.py`, `.zip`).
