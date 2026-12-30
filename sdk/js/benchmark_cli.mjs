#!/usr/bin/env node
/**
 * 2048 Arena v5.0 — Reproducible AI Benchmark CLI
 * Usage:
 *   node sdk/js/benchmark_cli.mjs --algo=heuristic --mode=normal --games=8 --seed=CLI-V5 --maxMoves=250 --format=json
 */
import { runBenchmark, AIAgentV5 } from "./index.mjs";

function parseArgs(argv) {
  const out = {};
  for (const a of argv) {
    if (a.startsWith("--") && a.includes("=")) {
      const [k, v] = a.slice(2).split("=");
      out[k] = v;
    } else if (a === "--list") {
      out.list = true;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.list) {
  console.log(JSON.stringify(AIAgentV5.AGENTS_V5.map((a) => ({ id: a.id, category: a.category, rules: a.supportedRules })), null, 2));
  process.exit(0);
}

const res = runBenchmark({
  agentId: args.algo || "heuristic",
  modeId: args.mode || "normal",
  games: Number(args.games || 6),
  seedPrefix: args.seed || "V5-BENCH-TEST",
  maxMoves: Number(args.maxMoves || 250),
  budget: {
    depth: args.depth ? Number(args.depth) : undefined,
    maxNodes: args.maxNodes ? Number(args.maxNodes) : undefined,
  },
});

if (!res.ok) {
  console.error(JSON.stringify(res, null, 2));
  process.exit(1);
}

if (args.format === "csv") {
  console.log("seed,score,maxTile,moves,status,hash");
  for (const g of res.perGame) {
    console.log(`${g.seed},${g.score},${g.maxTile},${g.moves},${g.status},${g.hash}`);
  }
} else {
  console.log(JSON.stringify({
    agentId: res.agentId,
    modeId: res.modeId,
    games: res.games,
    scoreStats: res.scoreStats,
    tileAchievementRates: res.tileAchievementRates,
    avgLatencyMs: res.avgLatencyMs,
    p95LatencyMs: res.p95LatencyMs,
    nodesPerSec: res.nodesPerSec,
    elapsedMs: res.elapsedMs,
    epistemicNote: res.epistemicNote,
  }, null, 2));
}
