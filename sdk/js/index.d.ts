export interface RuleSetV5Options {
  modeId?: string;
  rows?: number;
  cols?: number;
  topology?: "rect" | "toroidal" | "portal" | "hex6";
  mergeRule?: "standard" | "fibonacci" | "threes";
  spawnProb4?: number;
  goalTile?: number;
  moveLimit?: number;
  competitive?: boolean;
  obstacles?: [number, number][];
  blackholes?: [number, number][];
  portals?: { from: [number, number]; to: [number, number] }[];
  seed?: string | number;
}

export interface AgentObservationV5 {
  engineVersion: string;
  ruleVersion: string;
  modeId: string;
  topology: string;
  mergeRule: string;
  rows: number;
  cols: number;
  grid: number[][];
  score: number;
  maxTile: number;
  emptyCount: number;
  moves: number;
  status: "active" | "won" | "lost" | "aborted";
  legalDirections: number[];
  actionMask: [number, number, number, number];
  stateHash: string;
}

export interface StepResult {
  observation: AgentObservationV5;
  reward: number;
  terminated: boolean;
  truncated: boolean;
  info: {
    ok: boolean;
    error: string | null;
    merges: number;
    score: number;
    maxTile: number;
    moves: number;
    status: string;
    stateHash: string;
  };
}

export class Arena2048Env {
  constructor(options?: RuleSetV5Options);
  reset(seed?: string | number | null): { observation: AgentObservationV5; info: Record<string, unknown> };
  actionMasks(): [number, number, number, number];
  step(actionDir: 0 | 1 | 2 | 3): StepResult;
  exportReplay(): Record<string, unknown>;
}

export function createCustomAgent(spec: {
  id?: string;
  supportedRules?: string[];
  policy: (obs: AgentObservationV5) => 0 | 1 | 2 | 3;
}): { id: string; supportedRules: string[]; reset(): void; act(obs: AgentObservationV5): { ok: boolean; agentId: string; action: number } };

export function runBenchmark(opts?: {
  agentId?: string;
  modeId?: string;
  games?: number;
  seedPrefix?: string;
  maxMoves?: number;
  budget?: { depth?: number; maxNodes?: number; timeBudgetMs?: number };
}): Record<string, unknown>;
