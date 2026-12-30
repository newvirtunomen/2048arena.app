#!/usr/bin/env python3
"""
2048 Arena v5.0 — Cross-Language Bit-Exact Parity Test (100 Seeded Games)
Runs identical rule configs, seeds, and deterministic action sequences in BOTH:
  - sdk/js/index.mjs (Node.js EngineV5)
  - sdk/python/arena2048_env (Python Gymnasium Arena2048Env)
and asserts bit-for-bit identical grids, scores, maxTiles, moves, statuses & 64-bit stateHashes.
"""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "sdk", "python"))
from arena2048_env import Arena2048Env, hash_seed_32, mulberry32_step

CONFIGS = [
    {"modeId": "normal", "rows": 4, "cols": 4},
    {"modeId": "5x5", "rows": 5, "cols": 5},
    {"modeId": "3x3", "rows": 3, "cols": 3},
    {"modeId": "fibonacci", "rows": 4, "cols": 4},
    {"modeId": "threes", "rows": 4, "cols": 4},
    {"modeId": "toroidal", "rows": 4, "cols": 4},
    {"modeId": "normal", "rows": 4, "cols": 4, "obstacles": [[1, 1]], "blackholes": [[2, 2]]},
    {"modeId": "portal", "rows": 4, "cols": 4, "portals": [{"from": [0, 0], "to": [3, 3]}]},
]

JS_RUNNER = r"""
import { Arena2048Env, EngineV5 } from "./sdk/js/index.mjs";
const configs = JSON.parse(process.argv[1]);
const results = [];
let actRng = EngineV5.hashSeed32("PARITY-ACTIONS-100");
for (let i = 0; i < 100; i++) {
  const cfg = configs[i % configs.length];
  const env = new Arena2048Env(cfg);
  let { observation } = env.reset(`PARITY-SEED-${i}`);
  for (let step = 0; step < 30 && observation.status === "active"; step++) {
    const legals = observation.legalDirections;
    if (!legals.length) break;
    const r = EngineV5.mulberry32Step(actRng);
    actRng = r.state;
    const dir = legals[Math.floor(r.value * legals.length)];
    observation = env.step(dir).observation;
  }
  results.push({
    i,
    score: observation.score,
    maxTile: observation.maxTile,
    moves: observation.moves,
    status: observation.status,
    stateHash: observation.stateHash,
    grid: observation.grid,
  });
}
console.log(JSON.stringify(results));
"""


def main():
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", JS_RUNNER, json.dumps(CONFIGS)],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    js_results = json.loads(proc.stdout)
    assert len(js_results) == 100

    act_rng = hash_seed_32("PARITY-ACTIONS-100")
    total_moves = 0
    for i in range(100):
        cfg = CONFIGS[i % len(CONFIGS)]
        env = Arena2048Env(cfg)
        obs, info = env.reset(seed=f"PARITY-SEED-{i}")
        for _ in range(30):
            if info["status"] != "active":
                break
            legals = env.legal_directions()
            if not legals:
                break
            act_rng, u = mulberry32_step(act_rng)
            direction = legals[int(u * len(legals))]
            obs, _, terminated, _, info = env.step(direction)
            total_moves += 1
            if terminated:
                break
        js_r = js_results[i]
        assert info["score"] == js_r["score"], f"Game {i} score mismatch: py={info['score']} js={js_r['score']}"
        assert info["maxTile"] == js_r["maxTile"], f"Game {i} maxTile mismatch"
        assert info["moves"] == js_r["moves"], f"Game {i} moves mismatch"
        assert info["status"] == js_r["status"], f"Game {i} status mismatch"
        assert obs == js_r["grid"], f"Game {i} grid mismatch:\npy={obs}\njs={js_r['grid']}"
        assert info["stateHash"] == js_r["stateHash"], f"Game {i} stateHash mismatch: py={info['stateHash']} js={js_r['stateHash']}"

    print(f"[PASS] JS <-> Python SDK 100-game bit-exact parity verified ({total_moves} moves, 8 rulesets, 100/100 identical 64-bit hashes)")
    print("ALL_SDK_PARITY_TESTS_PASSED")


if __name__ == "__main__":
    main()
