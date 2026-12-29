# 2048 Arena v2.0.0 — Arena Evolution Release Notes

**Version**: `v2.0.0 (Build 200)` · **Codename**: `Arena Evolution` · **Date**: 2026-12-29

## Highlights
- **6-Module Product Architecture**: Cleanly organized into **Home**, **Play** (33+ modes across 7 categories), **Arena** (8-Tier Glicko-2 & Async Ghost Duels), **Academy** (Campaign, Puzzle Rush, 12 Lessons, 20 Verified Endgames), **Lab** (WASM+SIMD, 4 Performance Tiers, AI Coach, 120k N-Tuple), **Workshop** (No-Code Rules & Interactive Endgame Editor), plus a unified **Account Center**.
- **WebAssembly + SIMD (`v128`) AI Engine**: 2.67 KB native WASM Expectimax reaches **32.63M nodes/sec** (5.62× faster than pure JS) with transparent automatic fallback.
- **120,000-Episode N-Tuple RL Models**: Built-in browser checkpoint reaches **100% 2048 / 70% 4096** on 30 unseen seeds; optional 3.32 MB lossless `Pro-5Tuple-TC-120k` reaches **100% 2048 / 87% 4096 / 23% 8192** (max score 147,420).
- **Campaign Mode, Puzzle Rush, Roguelike 2.0 & Sandbox**: 5-Chapter 20-Stage single-player campaign, timed/survival Puzzle Rush with dedicated leaderboard, branching Roguelike Boss Map, and strictly unranked Advanced Sandbox.
- **Arena 2.0 Integrity & Async Ghost Duels**: 8 competitive rank tiers (`Bronze`→`Legend`), configurable Daily/Weekly/Monthly Cups, non-spoiling Ghost Challenges, Match Tokens, Server Replay Verification, and Player Appeals.
- **Full Replay Studio 2.0, Data Center 2.0 & Offline Sync**: `0.25×`–`8×` replays with SVG score curves & AI move diff, pure SVG personal analytics isolated by play category, and IndexedDB offline mutation queue with conflict diffing.
- **6-Language Localization**: 825 keys × 6 languages (`zh`, `zh-TW`, `en`, `ja`, `ko`, `es`) with 0 missing strings.
