/* 2048 Arena v4.0.0 — AI Lab 4.0: Training Studio, Safe Model Registry,
 * Evolution Lab (GA/Grid/Random/Bayesian Surrogate + Held-Out Validation),
 * Strategy Discovery, Generalized Multi-Mode AI Router & Reproducible Research Reports (Sec 7).
 */
(function (root) {
  "use strict";

  const CoreRef = () => root.Game2048Core || (typeof require === "function" ? require("./core.js") : null);
  const EngRef = () => root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
  const V4Ref = () => root.Game2048EngineV4 || (typeof require === "function" ? require("./engine_v4.js") : null);
  const AIRef = () => root.Game2048AI || (typeof require === "function" ? require("./ai.js") : null);
  const NTRef = () => root.Game2048NTuple || (typeof require === "function" ? require("./ntuple.js") : null);
  const Lab3Ref = () => root.Game2048AILabV3 || (typeof require === "function" ? require("./ai_lab_v3.js") : null);
  const NexusRef = () => root.Game2048Nexus || (typeof require === "function" ? require("./nexus.js") : null);
  const DwRef = () => root.Game2048DynamicWorlds || (typeof require === "function" ? require("./dynamic_worlds.js") : null);
  const TacRef = () => root.Game2048Tactics || (typeof require === "function" ? require("./tactics.js") : null);

  function nowMs() {
    return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
  }

  function meanStdCI95(vals) {
    if (!vals.length) return { n: 0, mean: 0, std: 0, ci95Low: 0, ci95High: 0 };
    const n = vals.length;
    const mean = vals.reduce((a, b) => a + b, 0) / n;
    const variance = n > 1 ? vals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (n - 1) : 0;
    const std = Math.sqrt(variance);
    const half = n > 1 ? 1.96 * (std / Math.sqrt(n)) : 0;
    return { n, mean: Number(mean.toFixed(1)), std: Number(std.toFixed(1)), ci95Low: Number((mean - half).toFixed(1)), ci95High: Number((mean + half).toFixed(1)) };
  }

  // =========================================================================
  // 1. TRAINING STUDIO (Real N-Tuple TD0 / TD(lambda) / TC + Replay Buffer + Pause/Cancel)
  // =========================================================================
  function computeScheduledLR(baseLr, step, totalSteps, schedule = "cosine_anneal") {
    const p = Math.max(0, Math.min(1, step / Math.max(1, totalSteps)));
    if (schedule === "constant") return baseLr;
    if (schedule === "linear_decay") return Math.max(baseLr * 0.1, baseLr * (1 - 0.9 * p));
    // cosine_anneal
    return Math.max(baseLr * 0.08, baseLr * (0.08 + 0.92 * 0.5 * (1 + Math.cos(Math.PI * p))));
  }

  function createTrainingSession(config = {}) {
    const NT = NTRef();
    const arch = ["light_4x4", "standard_6x4", "pro_5tuple"].includes(config.arch) ? config.arch : "light_4x4";
    const totalEpisodes = Math.max(5, Math.min(20000, Math.floor(Number(config.episodes || 30))));
    const baseLr = Math.max(0.005, Math.min(0.5, Number(config.lr ?? 0.1)));
    const gamma = Math.max(0.5, Math.min(1.0, Number(config.gamma ?? 1.0)));
    const lambda = Math.max(0.0, Math.min(0.95, Number(config.lambda ?? 0.5)));
    const algo = ["td0", "td_lambda", "tc"].includes(config.algorithm) ? config.algorithm : "tc";
    const lrSchedule = ["constant", "linear_decay", "cosine_anneal"].includes(config.lrSchedule) ? config.lrSchedule : "cosine_anneal";
    const timeBudgetMs = Math.max(200, Math.min(600000, Number(config.timeBudgetMs || 15000)));
    const memBudgetMb = Math.max(8, Math.min(256, Number(config.memBudgetMb || 64)));
    const seed = String(config.seed || `TR4-${Date.now().toString(36)}`);
    const replayBufferSize = Math.max(0, Math.min(2000, Math.floor(Number(config.replayBufferSize || 128))));

    const net = new NT.NTupleTDNetwork({ arch, algo, lambda: algo === "td_lambda" ? lambda : 0, gamma });
    return {
      id: `train4_${Date.now().toString(36)}`,
      status: "ready", // ready | running | paused | cancelled | completed
      config: {
        arch,
        algorithm: algo,
        totalEpisodes,
        baseLr,
        gamma,
        lambda,
        lrSchedule,
        seed,
        trainSeedRange: `${seed}::ep[0..${totalEpisodes - 1}]`,
        testSeedRange: `${seed}::val[0..5]`,
        workerCount: Math.max(1, Math.min(4, Number(config.workerCount || 1))),
        timeBudgetMs,
        memBudgetMb,
        replayBufferSize,
        epsilonStart: Number(config.epsilonStart ?? 0.08),
        epsilonEnd: Number(config.epsilonEnd ?? 0.005),
      },
      net,
      completedEpisodes: 0,
      elapsedMs: 0,
      history: [], // [{ episode, lr, epsilon, avgScore, maxTile, valAvg }]
      replayBuffer: [],
      startedAt: Date.now(),
      releasedResources: false,
    };
  }

  function stepTrainingSession(session, batchEpisodes = 5) {
    if (!session || session.status === "paused" || session.status === "cancelled" || session.status === "completed") {
      return { ok: false, status: session?.status || "invalid" };
    }
    if (!session.net) return { ok: false, status: "released" };
    session.status = "running";
    const t0 = nowMs();
    const rem = session.config.totalEpisodes - session.completedEpisodes;
    const count = Math.max(1, Math.min(rem, Math.floor(Number(batchEpisodes || 5))));
    const lr = computeScheduledLR(session.config.baseLr, session.completedEpisodes, session.config.totalEpisodes, session.config.lrSchedule);
    const p = session.completedEpisodes / Math.max(1, session.config.totalEpisodes);
    const eps = Number((session.config.epsilonStart * (1 - p) + session.config.epsilonEnd * p).toFixed(4));

    const batchSeed = `${session.config.seed}::ep${session.completedEpisodes}`;
    const res = session.net.trainEpisodes(count, lr, batchSeed, null, {
      algo: session.config.algorithm === "td_lambda" ? "td_lambda" : (session.config.algorithm === "tc" ? "tc" : "td0"),
      lambda: session.config.lambda,
      gamma: session.config.gamma,
      epsilon: eps,
    });
    const batchScores = Array.isArray(res?.curve) && res.curve.length
      ? res.curve.map((c) => Number(c.avgScore ?? c.score ?? 0)).filter(Number.isFinite)
      : [Number(res?.bestTrainScore || res?.avgScore || 0)];
    const batchAvgScore = batchScores.length
      ? Math.round(batchScores.reduce((a, b) => a + b, 0) / batchScores.length)
      : Math.round(Number(res?.bestTrainScore || 0));
    const batchMaxTile = Number(res?.bestTrainTile || res?.maxTile || 2);

    // Optional lightweight replay-buffer summary tracking
    if (session.config.replayBufferSize > 0) {
      session.replayBuffer.push({ ep: session.completedEpisodes + count, avgScore: batchAvgScore, maxTile: batchMaxTile, lr });
      if (session.replayBuffer.length > session.config.replayBufferSize) session.replayBuffer.shift();
    }

    session.completedEpisodes += count;
    session.elapsedMs = Number((session.elapsedMs + (nowMs() - t0)).toFixed(2));
    const done = session.completedEpisodes >= session.config.totalEpisodes || session.elapsedMs >= session.config.timeBudgetMs;

    // Independent validation check on strictly disjoint validation seeds when batch finishes
    let valAvg = null;
    if (done || session.completedEpisodes % Math.max(10, Math.floor(session.config.totalEpisodes / 4)) === 0) {
      const evalFn = typeof session.net.evaluateValidation === "function"
        ? session.net.evaluateValidation.bind(session.net)
        : (typeof session.net.evaluateValidationSeeds === "function" ? session.net.evaluateValidationSeeds.bind(session.net) : null);
      const val = evalFn ? evalFn(4, `${session.config.seed}::val`) : null;
      if (val) valAvg = Math.round(val.avgScore || val.mean || 0);
    }

    const point = {
      episode: session.completedEpisodes,
      lr: Number(lr.toFixed(4)),
      epsilon: eps,
      avgScore: batchAvgScore,
      maxTile: batchMaxTile,
      valAvg,
    };
    session.history.push(point);
    if (done) session.status = "completed";
    return { ok: true, status: session.status, progressPct: Math.round((session.completedEpisodes / session.config.totalEpisodes) * 100), point };
  }

  function pauseTrainingSession(session) {
    if (!session || session.status !== "running" && session.status !== "ready") return false;
    session.status = "paused";
    return true;
  }

  function resumeTrainingSession(session) {
    if (!session || session.status !== "paused") return false;
    session.status = "running";
    return true;
  }

  function cancelTrainingSession(session) {
    if (!session) return false;
    session.status = "cancelled";
    // Release heavy Float32 weight tables & replay buffer immediately on cancel
    session.net = null;
    session.replayBuffer = [];
    session.releasedResources = true;
    return true;
  }

  // =========================================================================
  // 2. SAFE MODEL REGISTRY (Integrity Hash, Version Rollback, Zero Code Exec)
  // =========================================================================
  const FORBIDDEN_MODEL_KEYS = ["<script", "eval(", "function(", "__proto__", "constructor", "prototype", "javascript:", "require("];

  function createModelRegistry(initialEntries = []) {
    const models = new Map();
    for (const m of initialEntries) if (m && m.id) models.set(m.id, JSON.parse(JSON.stringify(m)));

    function computeModelIntegrityHash(weightsPayload, meta) {
      const V4 = V4Ref();
      const s = V4.canonicalSerialize({ arch: meta.arch, algorithm: meta.algorithm, episodes: meta.episodes, weights: weightsPayload });
      return V4.hashString64(s);
    }

    function registerFromSession(session, meta = {}) {
      if (!session || !session.net) return { ok: false, error: "NO_ACTIVE_MODEL_WEIGHTS" };
      const sparse = typeof session.net.exportSparseWeights === "function" ? session.net.exportSparseWeights(400) : { weights: [] };
      const paramCount = session.net.tables ? session.net.tables.reduce((a, t) => a + t.length, 0) : 0;
      const serialized = JSON.stringify(sparse);
      const id = String(meta.id || `mdl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`);
      const record = {
        id,
        name: String(meta.name || `NTuple ${session.config.arch} (${session.config.algorithm})`).slice(0, 48),
        version: Number(meta.version || 1),
        parentVersionId: String(meta.parentVersionId || ""),
        arch: session.config.arch,
        algorithm: session.config.algorithm,
        episodes: session.completedEpisodes,
        trainSeedRange: session.config.trainSeedRange,
        testSeedRange: session.config.testSeedRange,
        paramCount,
        fileSizeBytes: serialized.length,
        deviceInfo: typeof navigator !== "undefined" ? String(navigator.userAgent || "Browser").slice(0, 64) : "Node.js Headless",
        trainTimeMs: session.elapsedMs,
        compatibleRules: ["classic_4x4"],
        evalResults: {
          lastTrainAvg: session.history.length ? session.history[session.history.length - 1].avgScore : 0,
          lastValAvg: session.history.filter((h) => h.valAvg !== null).slice(-1)[0]?.valAvg ?? null,
        },
        weights: sparse,
        createdAt: Date.now(),
      };
      record.modelHash = computeModelIntegrityHash(record.weights, record);
      models.set(record.id, record);
      return { ok: true, model: record };
    }

    function exportModelSafeJson(modelId) {
      const m = models.get(modelId);
      if (!m) return null;
      return JSON.stringify({ format: "arena2048_model_v4", model: m });
    }

    function importModelSafeJson(rawJson) {
      const raw = String(rawJson || "");
      if (raw.length === 0 || raw.length > 2 * 1024 * 1024) return { ok: false, error: "INVALID_MODEL_SIZE" };
      const low = raw.toLowerCase();
      for (const tok of FORBIDDEN_MODEL_KEYS) {
        if (low.includes(tok)) return { ok: false, error: `UNSAFE_MODEL_TOKEN:${tok}` };
      }
      let parsed;
      try { parsed = JSON.parse(raw); } catch { return { ok: false, error: "INVALID_JSON" }; }
      const m = parsed?.format === "arena2048_model_v4" ? parsed.model : parsed;
      if (!m || typeof m !== "object" || !m.id || !m.arch || !m.modelHash || !m.weights) {
        return { ok: false, error: "MISSING_REQUIRED_MODEL_FIELDS" };
      }
      if (!["light_4x4", "standard_6x4", "pro_5tuple"].includes(m.arch)) {
        return { ok: false, error: "UNSUPPORTED_MODEL_ARCH" };
      }
      const expectedHash = computeModelIntegrityHash(m.weights, m);
      if (expectedHash !== m.modelHash) {
        return { ok: false, error: "MODEL_INTEGRITY_HASH_MISMATCH" };
      }
      models.set(m.id, JSON.parse(JSON.stringify(m)));
      return { ok: true, model: models.get(m.id) };
    }

    function cloneModel(modelId, newName) {
      const src = models.get(modelId);
      if (!src) return { ok: false, error: "NOT_FOUND" };
      const copy = JSON.parse(JSON.stringify(src));
      copy.id = `mdl_${Date.now().toString(36)}_c${models.size}`;
      copy.parentVersionId = src.id;
      copy.version = (src.version || 1) + 1;
      copy.name = String(newName || `${src.name} v${copy.version}`).slice(0, 48);
      copy.modelHash = computeModelIntegrityHash(copy.weights, copy);
      models.set(copy.id, copy);
      return { ok: true, model: copy };
    }

    function rollbackModel(modelId) {
      const cur = models.get(modelId);
      if (!cur || !cur.parentVersionId || !models.has(cur.parentVersionId)) {
        return { ok: false, error: "NO_PARENT_VERSION" };
      }
      return { ok: true, activeModel: models.get(cur.parentVersionId) };
    }

    function compareModels(idA, idB) {
      const a = models.get(idA), b = models.get(idB);
      if (!a || !b) return null;
      return {
        modelA: { id: a.id, name: a.name, arch: a.arch, episodes: a.episodes, valAvg: a.evalResults?.lastValAvg, sizeB: a.fileSizeBytes },
        modelB: { id: b.id, name: b.name, arch: b.arch, episodes: b.episodes, valAvg: b.evalResults?.lastValAvg, sizeB: b.fileSizeBytes },
        deltaValAvg: (b.evalResults?.lastValAvg || 0) - (a.evalResults?.lastValAvg || 0),
        deltaSizeBytes: (b.fileSizeBytes || 0) - (a.fileSizeBytes || 0),
      };
    }

    return {
      registerFromSession,
      exportModelSafeJson,
      importModelSafeJson,
      cloneModel,
      rollbackModel,
      compareModels,
      getModel: (id) => models.get(id) || null,
      listModels: () => [...models.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
    };
  }

  // =========================================================================
  // 3. EVOLUTION LAB (GA / Random / Grid / Bayesian UCB + Held-Out Validation)
  // =========================================================================
  function evaluateDnaCandidate(dna, seeds, maxMoves = 80) {
    const Eng = EngRef();
    const AI = AIRef();
    const scores = [];
    let highHits = 0;
    const t0 = nowMs();
    let totalMoves = 0;
    for (const sd of seeds) {
      const st = Eng.createGameState({ mode: "normal", boardSize: 4 }, sd);
      while (st.moves < maxMoves) {
        const pick = AI.runCustomDnaMove(st.grid, dna, 1);
        if (pick.bestDir < 0) break;
        const r = Eng.stepGameState(st, pick.bestDir);
        if (!r.moved) break;
        totalMoves++;
      }
      scores.push(st.score);
      if (Eng.getGridMaxTile(st.grid) >= 128) highHits++;
    }
    const wallMs = Math.max(0.5, nowMs() - t0);
    const stats = meanStdCI95(scores);
    return {
      avgScore: stats.mean,
      ci95: [stats.ci95Low, stats.ci95High],
      highTileRate: Number((highHits / Math.max(1, seeds.length)).toFixed(3)),
      avgDecisionMs: Number((wallMs / Math.max(1, totalMoves)).toFixed(3)),
      scorePerMs: Number((stats.mean / wallMs).toFixed(1)),
      wallMs: Number(wallMs.toFixed(1)),
    };
  }

  function runEvolutionExperiment(config = {}) {
    const V4 = V4Ref();
    const AI = AIRef();
    const method = ["genetic", "random_search", "grid_search", "bayesian_surrogate"].includes(config.method) ? config.method : "genetic";
    const seed = String(config.seed || "EVO4-1");
    const rng = V4.createScopedRngPool(`evo::${method}::${seed}`);
    const budget = Math.max(3, Math.min(24, Number(config.candidates || 6)));
    const maxMoves = Math.max(30, Math.min(200, Number(config.maxMoves || 65)));
    const trainSeeds = Array.from({ length: Math.max(2, Number(config.trainGames || 2)) }, (_, i) => `${seed}::TRAIN-${i}`);
    // Strictly disjoint held-out validation seeds!
    const valSeeds = Array.from({ length: Math.max(2, Number(config.valGames || 2)) }, (_, i) => `${seed}::VAL-${i}`);

    const keys = ["wEmpty", "wMono", "wSmooth", "wCorner", "wMerge"];
    const base = Object.assign({}, AI.DEFAULT_AI_DNA);
    const randCand = () => {
      const c = Object.assign({}, base);
      for (const k of keys) c[k] = Math.round(20 + rng.next("puzzle") * 160);
      return c;
    };

    const evaluated = [];
    if (method === "grid_search") {
      const levels = [40, 100, 160];
      for (let i = 0; i < budget; i++) {
        const c = Object.assign({}, base, {
          wEmpty: levels[i % 3],
          wMono: levels[Math.floor(i / 3) % 3],
          wCorner: levels[Math.floor(i / 9) % 3],
        });
        const tr = evaluateDnaCandidate(c, trainSeeds, maxMoves);
        evaluated.push({ id: `cand_${i}`, dna: c, train: tr });
      }
    } else if (method === "random_search") {
      for (let i = 0; i < budget; i++) {
        const c = randCand();
        evaluated.push({ id: `cand_${i}`, dna: c, train: evaluateDnaCandidate(c, trainSeeds, maxMoves) });
      }
    } else if (method === "bayesian_surrogate") {
      // Initial Sobol-like random samples + UCB RBF surrogate acquisition selection
      const initN = Math.max(2, Math.floor(budget / 2));
      for (let i = 0; i < initN; i++) {
        const c = randCand();
        evaluated.push({ id: `bo_${i}`, dna: c, train: evaluateDnaCandidate(c, trainSeeds, maxMoves) });
      }
      const dist = (a, b) => Math.sqrt(keys.reduce((s, k) => s + ((a[k] - b[k]) / 160) ** 2, 0));
      for (let i = initN; i < budget; i++) {
        let bestCand = null, bestUcb = -Infinity;
        for (let trial = 0; trial < 12; trial++) {
          const prop = randCand();
          let wSum = 0, pred = 0, minD = Infinity;
          for (const ev of evaluated) {
            const d = dist(prop, ev.dna);
            if (d < minD) minD = d;
            const w = Math.exp(-3.5 * d * d);
            wSum += w;
            pred += w * ev.train.avgScore;
          }
          const mu = wSum > 1e-6 ? pred / wSum : 500;
          const sigma = Math.min(1.0, minD) * 600;
          const ucb = mu + 1.4 * sigma;
          if (ucb > bestUcb) { bestUcb = ucb; bestCand = prop; }
        }
        evaluated.push({ id: `bo_${i}`, dna: bestCand, train: evaluateDnaCandidate(bestCand, trainSeeds, maxMoves) });
      }
    } else {
      // Genetic Algorithm (2 generations with crossover + mutation)
      let pop = Array.from({ length: Math.max(3, Math.ceil(budget / 2)) }, () => randCand());
      let idx = 0;
      for (let gen = 0; gen < 2 && evaluated.length < budget; gen++) {
        const scored = pop.map((c) => {
          const entry = { id: `ga_g${gen}_${idx++}`, dna: c, train: evaluateDnaCandidate(c, trainSeeds, maxMoves) };
          evaluated.push(entry);
          return entry;
        }).sort((a, b) => b.train.avgScore - a.train.avgScore);
        // Breed next generation from top 2 parents
        const p1 = scored[0].dna, p2 = scored[Math.min(1, scored.length - 1)].dna;
        pop = [];
        while (evaluated.length + pop.length < budget) {
          const child = Object.assign({}, base);
          for (const k of keys) {
            const inherited = rng.next("puzzle") < 0.5 ? p1[k] : p2[k];
            const mut = (rng.next("puzzle") - 0.5) * 40;
            child[k] = Math.max(0, Math.min(200, Math.round(inherited + mut)));
          }
          pop.push(child);
        }
      }
    }

    // Re-evaluate top 2 candidates on STRICTLY DISJOINT HELD-OUT VALIDATION SEEDS!
    evaluated.sort((a, b) => b.train.avgScore - a.train.avgScore);
    const finalists = evaluated.slice(0, Math.min(2, evaluated.length)).map((cand) => ({
      id: cand.id,
      dna: cand.dna,
      train: cand.train,
      validation: evaluateDnaCandidate(cand.dna, valSeeds, maxMoves),
    }));
    finalists.sort((a, b) => b.validation.avgScore - a.validation.avgScore);

    return {
      ok: true,
      method,
      seed,
      trainSeeds,
      validationSeeds: valSeeds,
      trainTestIsolated: true,
      totalCandidatesEvaluated: evaluated.length,
      champion: finalists[0],
      finalists,
      selectionRule: "Champion selected strictly by held-out validation score (never training score alone).",
    };
  }

  // =========================================================================
  // 4. STRATEGY DISCOVERY & HUMAN vs AI DECISION DISTRIBUTION (Sec 7.4)
  // =========================================================================
  function discoverStrategicPatterns(frames = [], opts = {}) {
    const Eng = EngRef();
    const valid = Array.isArray(frames) ? frames.filter((f) => f && Array.isArray(f.grid)) : [];
    const n = valid.length;
    if (!n) return { sampleFrames: 0, patterns: {}, epistemicNote: "No frames provided." };

    let cornerHits = 0, snakeHits = 0, monoSum = 0, emptySum = 0, migrations = 0, riskRecoveries = 0;
    let prevCorner = null, prevDanger = "safe";
    const dirCounts = [0, 0, 0, 0];

    for (const f of valid) {
      const g = f.grid;
      if (f.dir >= 0 && f.dir <= 3) dirCounts[f.dir]++;
      const tel = Eng.computeLiveHudTelemetry(g, { score: f.score || 0 });
      if (!tel) continue;
      if (tel.cornerState.anchored) cornerHits++;
      if (prevCorner && prevCorner !== tel.cornerState.label && tel.maxTile >= 32) migrations++;
      prevCorner = tel.cornerState.label;
      if ((prevDanger === "critical" || prevDanger === "warning") && tel.dangerLevel === "safe") riskRecoveries++;
      prevDanger = tel.dangerLevel;
      monoSum += tel.monotonicityPct;
      emptySum += tel.emptyCount;
      // Snake structure check: top row monotonic + second row opposite monotonic
      if (g.length === 4 && g[0][0] >= g[0][1] && g[0][1] >= g[0][2] && g[0][2] >= g[0][3] && g[1][3] >= g[1][2] && g[1][2] >= g[1][1]) {
        snakeHits++;
      }
    }

    return {
      sampleFrames: n,
      ruleContext: String(opts.ruleContext || "classic_4x4"),
      patterns: {
        cornerControlRate: Number((cornerHits / n).toFixed(3)),
        snakeStructureRate: Number((snakeHits / n).toFixed(3)),
        avgMonotonicityPct: Number((monoSum / n).toFixed(1)),
        avgEmpties: Number((emptySum / n).toFixed(2)),
        highTileMigrations: migrations,
        riskStateRecoveries: riskRecoveries,
        directionDistribution: dirCounts,
      },
      epistemicNote: "Discovered patterns measure empirical statistical correlations across sampled states — they are NOT claimed as mathematically proven optimal strategies.",
    };
  }

  function compareHumanVsAiDecisions(frames = [], agentId = "expectimax") {
    const Lab3 = Lab3Ref();
    const valid = Array.isArray(frames) ? frames : [];
    let compared = 0, agreed = 0;
    const humanDirs = [0, 0, 0, 0], aiDirs = [0, 0, 0, 0];
    for (let i = 0; i < valid.length - 1; i++) {
      const f = valid[i], nxt = valid[i + 1];
      if (!f?.grid || f.grid.length !== 4 || !(nxt?.dir >= 0 && nxt.dir <= 3)) continue;
      const aiPick = Lab3.chooseUnifiedMove(agentId, f.grid, { depth: 1, maxNodes: 1000, timeBudgetMs: 8 });
      if (aiPick.unsupported || aiPick.bestDir < 0) continue;
      compared++;
      humanDirs[nxt.dir]++;
      aiDirs[aiPick.bestDir]++;
      if (nxt.dir === aiPick.bestDir) agreed++;
    }
    return {
      agentId,
      comparedMoves: compared,
      agreementRate: compared ? Number((agreed / compared).toFixed(3)) : 0,
      humanDirDistribution: humanDirs,
      aiDirDistribution: aiDirs,
      epistemicNote: "Divergence from a bounded-depth AI highlights alternative heuristics, not necessarily human error.",
    };
  }

  // =========================================================================
  // 5. GENERALIZED MULTI-MODE AI ROUTER (Sec 7.5 — Honest Capability Enforcement)
  // =========================================================================
  const GENERALIZED_AI_CAPABILITIES = Object.freeze([
    { id: "expectimax_master", modes: ["classic_4x4"], sizes: [4], topologies: ["rect"], terrains: false, multiBoard: false, adversarial: false },
    { id: "ntuple_td", modes: ["classic_4x4"], sizes: [4], topologies: ["rect"], terrains: false, multiBoard: false, adversarial: false },
    { id: "generalized_nexus_ai", modes: ["nexus"], sizes: [3, 4, 5], topologies: ["rect"], terrains: false, multiBoard: true, adversarial: false },
    { id: "generalized_dynamic_world_ai", modes: ["dynamic_world"], sizes: [3, 4, 5, 6], topologies: ["rect"], terrains: true, multiBoard: true, adversarial: false },
    { id: "generalized_tactics_ai", modes: ["tactics"], sizes: [4], topologies: ["rect"], terrains: true, multiBoard: true, adversarial: true },
  ]);

  function chooseGeneralizedMove(agentId, state, opts = {}) {
    const mode = String(state?.mode || opts.mode || "classic_4x4");
    const cap = GENERALIZED_AI_CAPABILITIES.find((c) => c.id === agentId);
    if (cap && !cap.modes.includes(mode)) {
      return {
        ok: false,
        unsupported: true,
        reason: `Agent '${agentId}' does not support mode '${mode}' (supports: ${cap.modes.join(", ")}). Refusing silent random fallback or incompatible 4x4 bitboard execution.`,
      };
    }
    if (mode === "nexus" && NexusRef()) return NexusRef().chooseNexusAiMove(state);
    if (mode === "dynamic_world" && DwRef()) return DwRef().chooseDynamicWorldAiMove(state);
    if (mode === "tactics" && TacRef()) return TacRef().chooseTacticsAiTurn(state, opts.playerIdx ?? null);
    if (Lab3Ref() && Array.isArray(state?.grid || state)) {
      const g = Array.isArray(state) ? state : state.grid;
      return Lab3Ref().chooseUnifiedMove(agentId, g, opts.budget || {}, opts.rng || Math.random, opts.ctx || {});
    }
    return { ok: false, unsupported: true, reason: `No compatible AI backend for mode '${mode}'.` };
  }

  // =========================================================================
  // 6. REPRODUCIBLE RESEARCH REPORT GENERATOR (Sec 7.6)
  // =========================================================================
  function generateResearchReport(experiment = {}) {
    const report = {
      reportVersion: "4.0",
      generatedAt: new Date().toISOString(),
      hypothesis: String(experiment.hypothesis || "Evaluate algorithm performance under controlled paired-seed budgets."),
      algorithmConfig: experiment.config || {},
      dataSource: String(experiment.dataSource || "Deterministic seeded in-browser/Node simulation"),
      sampleSize: Number(experiment.sampleSize || 0),
      trainTestIsolation: Boolean(experiment.trainTestIsolated ?? true),
      metrics: experiment.metrics || {},
      statisticalUncertainty: experiment.uncertainty || "95% confidence interval reported where sampleSize >= 2.",
      failedExperiments: Array.isArray(experiment.failedExperiments) ? experiment.failedExperiments : [],
      limitations: Array.isArray(experiment.limitations) && experiment.limitations.length
        ? experiment.limitations
        : [
            "Browser/Node training budgets are strictly resource-capped; results reflect tested compute budgets, not asymptotic limits.",
            "Observed correlations do not constitute formal proofs of global optimality.",
          ],
      reproducibleConfig: experiment.reproducibleConfig || { seed: experiment.seed || "ARENA-V4" },
    };
    const markdown = [
      `# 2048 Arena AI Research Report (v4.0)`,
      `- **Generated**: ${report.generatedAt}`,
      `- **Hypothesis**: ${report.hypothesis}`,
      `- **Sample Size**: ${report.sampleSize} | **Train/Test Isolated**: ${report.trainTestIsolation}`,
      `- **Data Source**: ${report.dataSource}`,
      `## Metrics & Uncertainty`,
      "```json",
      JSON.stringify({ metrics: report.metrics, uncertainty: report.statisticalUncertainty }, null, 2),
      "```",
      `## Failed Experiments`,
      report.failedExperiments.length ? report.failedExperiments.map((f) => `- ${f}`).join("\n") : "- None recorded in this run.",
      `## Limitations`,
      report.limitations.map((l) => `- ${l}`).join("\n"),
      `## Reproducible Config`,
      "```json",
      JSON.stringify(report.reproducibleConfig, null, 2),
      "```",
    ].join("\n");
    return { report, markdown };
  }

  const api = {
    GENERALIZED_AI_CAPABILITIES,
    createTrainingSession,
    stepTrainingSession,
    pauseTrainingSession,
    resumeTrainingSession,
    cancelTrainingSession,
    createModelRegistry,
    runEvolutionExperiment,
    discoverStrategicPatterns,
    compareHumanVsAiDecisions,
    chooseGeneralizedMove,
    generateResearchReport,
  };

  root.Game2048AILabV4 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
