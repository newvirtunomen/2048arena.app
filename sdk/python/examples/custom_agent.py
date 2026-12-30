"""Example: Running a custom heuristic policy on 2048 Arena Python Gymnasium Env."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from arena2048_env import Arena2048Env
from arena2048_env.env import apply_board_move


def main():
    env = Arena2048Env({"modeId": "normal", "competitive": True})
    obs, info = env.reset(seed="PY-SDK-DEMO-1")
    for _ in range(200):
        legals = env.legal_directions()
        if not legals:
            break
        best_d = max(
            legals,
            key=lambda d: (
                apply_board_move(obs, d, env.rules)[1]
                + sum(row.count(0) for row in apply_board_move(obs, d, env.rules)[0]) * 32
            ),
        )
        obs, reward, terminated, truncated, info = env.step(best_d)
        if terminated or truncated:
            break
    print(f"Finished: score={info['score']} maxTile={info['maxTile']} moves={info['moves']} hash={info['stateHash']}")


if __name__ == "__main__":
    main()
