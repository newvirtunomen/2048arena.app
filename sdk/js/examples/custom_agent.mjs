#!/usr/bin/env node
/**
 * Example: Build and evaluate a custom heuristic agent with 2048 Arena JS SDK v5.0
 */
import { Arena2048Env, EngineV5, createCustomAgent } from "../index.mjs";

const cornerSnakeAgent = createCustomAgent({
  id: "example_corner_snake",
  supportedRules: ["normal"],
  policy(obs) {
    const rules = EngineV5.createRuleSetV5({ modeId: obs.modeId, rows: obs.rows, cols: obs.cols });
    let bestDir = obs.legalDirections[0];
    let bestVal = -Infinity;
    for (const d of obs.legalDirections) {
      const mv = EngineV5.applyBoardMove(obs.grid, d, rules);
      const empty = EngineV5.countEmpty(mv.grid);
      const corner = mv.grid[0][0];
      const val = mv.gained + empty * 32 + corner * 1.5;
      if (val > bestVal) { bestVal = val; bestDir = d; }
    }
    return bestDir;
  },
});

const env = new Arena2048Env({ modeId: "normal", competitive: true });
let { observation } = env.reset("SDK-EXAMPLE-1");
for (let step = 0; step < 200 && observation.status === "active"; step++) {
  const { action } = cornerSnakeAgent.act(observation);
  const res = env.step(action);
  observation = res.observation;
  if (res.terminated) break;
}
const replay = env.exportReplay();
const verify = EngineV5.replayAndVerify(replay);
console.log(JSON.stringify({ score: observation.score, maxTile: observation.maxTile, moves: observation.moves, replayVerified: verify.verified, stateHash: observation.stateHash }));
