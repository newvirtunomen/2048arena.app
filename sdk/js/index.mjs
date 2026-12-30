/**
 * 2048 Arena v5.0 — Official JavaScript / TypeScript Developer SDK
 * Wraps the canonical UI-free Engine 5.0 & Standardized AI Agent 5.0 APIs.
 */
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
globalThis.window = globalThis;

export const Core = require("../../js/core.js");
export const Engine = require("../../js/engine.js");
export const EngineV4 = require("../../js/engine_v4.js");
export const EngineV5 = require("../../js/engine_v5.js");
export const AI = require("../../js/ai.js");
export const NTuplePretrained = require("../../js/ntuple_pretrained.js");
export const NTuple = require("../../js/ntuple.js");
export const AIAgentV5 = require("../../js/ai_agent_v5.js");

export class Arena2048Env {
  constructor(options = {}) {
    this.options = Object.assign({ modeId: "normal", competitive: true }, options);
    this.session = null;
  }

  reset(seed = null) {
    const s = seed != null ? seed : (this.options.seed || "SDK-DEFAULT");
    this.session = EngineV5.createSession({ seed: s, rules: this.options });
    return {
      observation: EngineV5.createAgentObservation(this.session),
      info: { seed: this.session.seed, stateHash: this.session.stateHash, rules: this.session.rules },
    };
  }

  actionMasks() {
    if (!this.session) throw new Error("Call reset() before actionMasks()");
    return EngineV5.createAgentObservation(this.session).actionMask;
  }

  step(actionDir) {
    if (!this.session) throw new Error("Call reset() before step()");
    const res = EngineV5.applyAction(this.session, { type: "move", dir: Number(actionDir) });
    const obs = EngineV5.createAgentObservation(this.session);
    const terminated = this.session.status === "won" || this.session.status === "lost";
    return {
      observation: obs,
      reward: res.ok ? res.gained : 0,
      terminated,
      truncated: false,
      info: {
        ok: res.ok,
        error: res.error || null,
        merges: res.merges || 0,
        score: this.session.score,
        maxTile: this.session.maxTile,
        moves: this.session.moves,
        status: this.session.status,
        stateHash: this.session.stateHash,
      },
    };
  }

  exportReplay() {
    if (!this.session) throw new Error("Call reset() before exportReplay()");
    return EngineV5.exportReplayEnvelope(this.session);
  }
}

export function createCustomAgent({ id = "custom", supportedRules = ["normal"], policy }) {
  if (typeof policy !== "function") throw new Error("createCustomAgent requires a policy(observation) function");
  return {
    id,
    supportedRules,
    reset() {},
    act(observation) {
      const action = policy(observation);
      return { ok: Number.isInteger(action) && action >= 0 && action <= 3, agentId: id, action };
    },
  };
}

export const runBenchmark = AIAgentV5.runBenchmarkV5;
