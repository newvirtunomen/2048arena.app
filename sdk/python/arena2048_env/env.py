"""
2048 Arena v5.0 — Cross-Language Bit-Exact Python & Gymnasium Environment.

Implements the exact same Mulberry32 PRNG, Dual-FNV1a 64-bit state hashing,
tile slide/merge/blackhole/toroidal/portal/Fibonacci/Threes rules as js/engine_v5.js.
Compatible with Gymnasium when installed, and runnable zero-dependency standalone.
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

try:
    import numpy as _np  # type: ignore
    _HAS_NUMPY = True
except Exception:
    _np = None
    _HAS_NUMPY = False

try:
    import gymnasium as gym  # type: ignore
    from gymnasium import spaces  # type: ignore
    _HAS_GYM = True
except Exception:
    gym = None
    spaces = None
    _HAS_GYM = False

ENGINE_VERSION = "6.0.0"
RULES_VERSION = "6.0"

FIB_SEQ = (
    1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610, 987, 1597,
    2584, 4181, 6765, 10946, 17711, 28657, 46368, 75025, 121393, 196418,
    317811, 514229, 832040, 1346269,
)
FIB_INDEX = {v: i for i, v in enumerate(FIB_SEQ)}

MODE_ALIASES = {
    "classic": "normal",
    "classic_4x4": "normal",
    "masked_cross": "cross_mask",
    "finite_seq": "finite_deck",
    "dynamic_world": "dynamic_worlds",
    "puzzle_foundry": "foundry",
}


def normalize_mode_id(mode_id: str) -> str:
    raw = str(mode_id or "normal").strip().lower()
    return MODE_ALIASES.get(raw, raw or "normal")


def _u32(x: int) -> int:
    return x & 0xFFFFFFFF


def _imul32(a: int, b: int) -> int:
    return _u32(_u32(a) * _u32(b))


def hash_seed_32(seed: Any) -> int:
    if isinstance(seed, (int, float)) and not isinstance(seed, bool):
        v = _u32(int(seed))
        return v if v != 0 else 0x9E3779B9
    s = "2048-arena-v5" if seed is None else str(seed)
    h = 2166136261
    for ch in s:
        h ^= ord(ch)
        h = _imul32(h, 16777619)
    return h if h != 0 else 0x9E3779B9


def mulberry32_step(state_u32: int) -> Tuple[int, float]:
    nxt = _u32(state_u32 + 0x6D2B79F5)
    t = nxt
    t = _imul32(t ^ (t >> 15), t | 1)
    t = _u32(t ^ _u32(t + _imul32(t ^ (t >> 7), t | 61)))
    val = _u32(t ^ (t >> 14)) / 4294967296.0
    return nxt, val


def hash_string_64(s: str) -> str:
    h1 = 0x811C9DC5
    h2 = 0x811C9DC5
    for i, ch in enumerate(str(s)):
        code = ord(ch)
        h1 ^= code
        h1 = _imul32(h1, 0x01000193)
        h2 ^= (code ^ ((i * 31) & 0xFF))
        h2 = _imul32(h2, 0x01000193)
    return f"{h1:08x}{h2:08x}"


@dataclass
class RuleSetV5:
    mode_id: str = "normal"
    rows: int = 4
    cols: int = 4
    topology: str = "rect"
    merge_rule: str = "standard"
    spawn_prob4: float = 0.1
    goal_tile: int = 2048
    move_limit: int = 0
    endless_after_goal: bool = True
    competitive: bool = True
    obstacles: List[Tuple[int, int]] = field(default_factory=list)
    blackholes: List[Tuple[int, int]] = field(default_factory=list)
    portals: List[Dict[str, Any]] = field(default_factory=list)
    finite_deck: Optional[List[int]] = None
    rule_version: str = RULES_VERSION

    @classmethod
    def from_config(cls, cfg: Optional[Dict[str, Any]] = None) -> "RuleSetV5":
        c = cfg or {}
        mode_id = normalize_mode_id(c.get("modeId") or c.get("mode_id") or c.get("mode") or "normal")
        default_sz = 3 if mode_id == "3x3" else (5 if mode_id == "5x5" else (6 if mode_id == "6x6" else 4))
        rows = max(2, min(8, int(c.get("rows") or c.get("boardSize") or default_sz)))
        cols = max(2, min(8, int(c.get("cols") or c.get("boardSize") or rows)))
        merge_rule = c.get("mergeRule") or c.get("merge_rule") or (
            "fibonacci" if mode_id == "fibonacci" else ("threes" if mode_id == "threes" else "standard")
        )
        topology = c.get("topology") or (
            "toroidal" if mode_id == "toroidal" else ("hex6" if mode_id == "hex6" else ("portal" if mode_id == "portal" else "rect"))
        )
        spawn_prob4 = float(c.get("spawnProb4", c.get("spawn_prob4", 0.15 if merge_rule == "fibonacci" else 0.1)))
        goal_tile = int(c.get("goalTile", c.get("goal_tile", 2584 if merge_rule == "fibonacci" else (1536 if merge_rule == "threes" else 2048))))
        move_limit = int(c.get("moveLimit", c.get("move_limit", 150 if mode_id == "move_limit" else 0)))
        return cls(
            mode_id=mode_id,
            rows=rows,
            cols=cols,
            topology=topology,
            merge_rule=merge_rule,
            spawn_prob4=max(0.0, min(1.0, spawn_prob4)),
            goal_tile=max(0, goal_tile),
            move_limit=max(0, move_limit),
            endless_after_goal=bool(c.get("endlessAfterGoal", c.get("endless_after_goal", True))),
            competitive=bool(c.get("competitive", True)),
            obstacles=[tuple(p) for p in c.get("obstacles", [])],
            blackholes=[tuple(p) for p in c.get("blackholes", [])],
            portals=[dict(p) for p in c.get("portals", [])],
            finite_deck=list(c["finiteDeck"]) if c.get("finiteDeck") else None,
        )


def can_pair_merge(a: int, b: int, merge_rule: str) -> bool:
    if a <= 0 or b <= 0:
        return False
    if merge_rule == "fibonacci":
        if a == 1 and b == 1:
            return True
        ia, ib = FIB_INDEX.get(a), FIB_INDEX.get(b)
        return ia is not None and ib is not None and abs(ia - ib) == 1
    if merge_rule == "threes":
        if (a == 1 and b == 2) or (a == 2 and b == 1):
            return True
        return a >= 3 and a == b
    return a == b


def slide_line(line: List[int], merge_rule: str) -> Tuple[List[int], int, int, bool]:
    n = len(line)
    out = list(line)
    gained = 0
    merges = 0
    changed = False
    seg_start = 0
    while seg_start < n:
        while seg_start < n and out[seg_start] in (-1, -9, -2):
            seg_start += 1
        if seg_start >= n:
            break
        seg_end = seg_start
        while seg_end < n and out[seg_end] not in (-1, -9, -2):
            seg_end += 1
        has_bh = seg_start > 0 and out[seg_start - 1] == -2
        vals = [out[i] for i in range(seg_start, seg_end) if out[i] > 0]
        start_idx = 1 if (has_bh and vals and vals[0] < 64) else 0
        merged: List[int] = []
        i = start_idx
        while i < len(vals):
            if i + 1 < len(vals) and can_pair_merge(vals[i], vals[i + 1], merge_rule):
                mv = vals[i] + vals[i + 1]
                merged.append(mv)
                gained += mv
                merges += 1
                i += 2
            else:
                merged.append(vals[i])
                i += 1
        for k in range(seg_start, seg_end):
            nv = merged[k - seg_start] if (k - seg_start) < len(merged) else 0
            if out[k] != nv:
                changed = True
            out[k] = nv
        seg_start = seg_end
    return out, gained, merges, changed


def slide_line_toroidal(line: List[int], merge_rule: str) -> Tuple[List[int], int, int, bool]:
    if any(v < 0 for v in line):
        return slide_line(line, merge_rule)
    n = len(line)
    work = [v for v in line if v > 0]
    if not work:
        return list(line), 0, 0, False
    gained = 0
    merges = 0
    if len(work) >= 2 and can_pair_merge(work[0], work[-1], merge_rule) and line[0] > 0 and line[-1] > 0:
        mv = work[0] + work[-1]
        work[0] = mv
        work.pop()
        gained += mv
        merges += 1
    merged: List[int] = []
    i = 0
    while i < len(work):
        if i + 1 < len(work) and can_pair_merge(work[i], work[i + 1], merge_rule):
            mv = work[i] + work[i + 1]
            merged.append(mv)
            gained += mv
            merges += 1
            i += 2
        else:
            merged.append(work[i])
            i += 1
    out = [merged[k] if k < len(merged) else 0 for k in range(n)]
    changed = any(out[k] != line[k] for k in range(n))
    return out, gained, merges, changed


def apply_board_move(grid: List[List[int]], direction: int, rules: RuleSetV5) -> Tuple[List[List[int]], int, int, bool]:
    R, C = len(grid), len(grid[0])
    nxt = [row[:] for row in grid]
    fn = slide_line_toroidal if rules.topology == "toroidal" else slide_line
    gained = 0
    merges = 0
    changed = False

    if direction in (2, 3):
        for r in range(R):
            line = nxt[r][:] if direction == 2 else nxt[r][::-1]
            res_l, g, m, ch = fn(line, rules.merge_rule)
            nxt[r] = res_l if direction == 2 else res_l[::-1]
            gained += g
            merges += m
            if ch:
                changed = True
    elif direction in (0, 1):
        for c in range(C):
            col = [nxt[r][c] for r in range(R)]
            line = col if direction == 0 else col[::-1]
            res_l, g, m, ch = fn(line, rules.merge_rule)
            final_col = res_l if direction == 0 else res_l[::-1]
            for r in range(R):
                nxt[r][c] = final_col[r]
            gained += g
            merges += m
            if ch:
                changed = True
    else:
        return nxt, 0, 0, False

    if changed and rules.portals:
        for p in rules.portals:
            fr, fc = p["from"]
            tr, tc = p["to"]
            if 0 <= fr < R and 0 <= fc < C and 0 <= tr < R and 0 <= tc < C:
                if nxt[fr][fc] > 0 and nxt[tr][tc] == 0:
                    nxt[tr][tc] = nxt[fr][fc]
                    nxt[fr][fc] = 0
    return nxt, gained, merges, changed


def _spawn_tile(grid: List[List[int]], rng_state: int, rules: RuleSetV5, deck_cursor: int) -> Tuple[int, int]:
    empties = [(r, c) for r in range(len(grid)) for c in range(len(grid[r])) if grid[r][c] == 0]
    if not empties:
        return rng_state, deck_cursor
    cur_rng, u_pos = mulberry32_step(rng_state)
    r, c = empties[int(u_pos * len(empties))]
    nxt_deck = deck_cursor
    if rules.finite_deck:
        if nxt_deck >= len(rules.finite_deck):
            return cur_rng, nxt_deck
        val = int(rules.finite_deck[nxt_deck])
        nxt_deck += 1
    elif rules.merge_rule == "fibonacci":
        cur_rng, u_val = mulberry32_step(cur_rng)
        val = 2 if u_val < rules.spawn_prob4 else 1
    elif rules.merge_rule == "threes":
        cur_rng, u_val = mulberry32_step(cur_rng)
        val = 1 if u_val < 0.34 else (2 if u_val < 0.68 else 3)
    else:
        cur_rng, u_val = mulberry32_step(cur_rng)
        val = 4 if u_val < rules.spawn_prob4 else 2
    grid[r][c] = val
    return cur_rng, nxt_deck


_BaseEnv = gym.Env if _HAS_GYM else object


class Arena2048Env(_BaseEnv):
    """Gymnasium-compatible environment with bit-exact parity to js/engine_v5.js."""

    metadata = {"render_modes": ["ansi"]}

    def __init__(self, config: Optional[Dict[str, Any]] = None, render_mode: Optional[str] = None):
        super().__init__()
        self.rules = RuleSetV5.from_config(config)
        self.render_mode = render_mode
        if _HAS_GYM:
            self.action_space = spaces.Discrete(4)
            self.observation_space = spaces.Box(low=-9, high=1 << 20, shape=(self.rules.rows, self.rules.cols), dtype=int)
        else:
            self.action_space = {"n": 4}
            self.observation_space = {"shape": (self.rules.rows, self.rules.cols)}
        self.grid: List[List[int]] = []
        self.seed_val: str = "PY-V5"
        self.rng_state: int = 0
        self.deck_cursor: int = 0
        self.score: int = 0
        self.max_tile: int = 0
        self.moves: int = 0
        self.goal_reached: bool = False
        self.status: str = "active"

    def compute_state_hash(self) -> str:
        payload = json.dumps(
            {
                "rv": self.rules.rule_version,
                "m": self.rules.mode_id,
                "g": self.grid,
                "s": self.score,
                "mv": self.moves,
                "r": _u32(self.rng_state),
                "st": self.status,
            },
            separators=(",", ":"),
        )
        return hash_string_64(payload)

    def legal_directions(self) -> List[int]:
        if self.status != "active":
            return []
        return [d for d in range(4) if apply_board_move(self.grid, d, self.rules)[3]]

    def action_masks(self) -> List[int]:
        legals = set(self.legal_directions())
        return [1 if d in legals else 0 for d in range(4)]

    def _obs(self) -> Any:
        if _HAS_GYM and _HAS_NUMPY and _np is not None:
            return _np.array(self.grid, dtype=_np.int32)
        return [row[:] for row in self.grid]

    @property
    def state_hash(self) -> str:
        return self.compute_state_hash()

    def reset(self, seed: Optional[Any] = None, options: Optional[Dict[str, Any]] = None) -> Tuple[Any, Dict[str, Any]]:
        self.seed_val = str(seed) if seed is not None else self.seed_val
        self.rng_state = hash_seed_32(seed if seed is not None else self.seed_val)
        self.deck_cursor = 0
        self.grid = [[0 for _ in range(self.rules.cols)] for _ in range(self.rules.rows)]
        for r, c in self.rules.obstacles:
            if 0 <= r < self.rules.rows and 0 <= c < self.rules.cols:
                self.grid[r][c] = -1
        for r, c in self.rules.blackholes:
            if 0 <= r < self.rules.rows and 0 <= c < self.rules.cols:
                self.grid[r][c] = -2
        for _ in range(2):
            self.rng_state, self.deck_cursor = _spawn_tile(self.grid, self.rng_state, self.rules, self.deck_cursor)
        self.score = 0
        self.max_tile = max(max(row) for row in self.grid)
        self.moves = 0
        self.goal_reached = False
        self.status = "active" if self.legal_directions() else "lost"
        return self._obs(), self._info()

    def step(self, action: int) -> Tuple[Any, float, bool, bool, Dict[str, Any]]:
        if self.status != "active":
            return self._obs(), 0.0, True, False, self._info(ok=False)
        nxt, gained, merges, changed = apply_board_move(self.grid, int(action), self.rules)
        if not changed:
            return self._obs(), 0.0, False, False, self._info(ok=False)
        self.grid = nxt
        self.score += gained
        self.moves += 1
        self.rng_state, self.deck_cursor = _spawn_tile(self.grid, self.rng_state, self.rules, self.deck_cursor)
        self.max_tile = max(max(row) for row in self.grid)
        if self.rules.goal_tile > 0 and self.max_tile >= self.rules.goal_tile and not self.goal_reached:
            self.goal_reached = True
            if not self.rules.endless_after_goal:
                self.status = "won"
        if self.status == "active" and self.rules.move_limit > 0 and self.moves >= self.rules.move_limit:
            self.status = "won" if self.goal_reached else "lost"
        if self.status == "active" and not self.legal_directions():
            self.status = "won" if self.goal_reached else "lost"
        terminated = self.status in ("won", "lost")
        return self._obs(), float(gained), terminated, False, self._info(ok=True, merges=merges)

    def _info(self, ok: bool = True, merges: int = 0) -> Dict[str, Any]:
        return {
            "ok": ok,
            "score": self.score,
            "maxTile": self.max_tile,
            "moves": self.moves,
            "merges": merges,
            "status": self.status,
            "actionMask": self.action_masks(),
            "stateHash": self.compute_state_hash(),
        }

    def render(self) -> str:
        return "\n".join(" ".join(f"{v:5d}" for v in row) for row in self.grid)

    def close(self) -> None:
        pass
