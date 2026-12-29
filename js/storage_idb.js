/* 2048 Arena — Scalable IndexedDB Persistence Layer (with transparent memory/LS fallback).
 * Stores:
 *  - run_history: Unlimited personal game history with mode/size/category/assist filtering & pagination
 *  - saves: Unlimited local saves with tags, search, lock, conflict status & legacy migration
 *  - replays: Full RunDescriptor replay library with branching lineage & verification state
 *  - ntuple_models: Lossless Float32Array full-weight N-Tuple checkpoints (no top-K truncation!)
 *  - ai_experiments: Saved AI Lab benchmark projects, templates & comparison history
 *  - workshop_drafts: Visual rule editor autosave drafts & version history
 *  - seed_bookmarks: Saved seeds, tags, difficulty notes & personal bests
 */
(function (root) {
  "use strict";

  const DB_NAME = "Arena2048PlatformDB";
  const DB_VERSION = 4;
  const STORES = [
    "run_history",
    "saves",
    "replays",
    "ntuple_models",
    "ai_experiments",
    "workshop_drafts",
    "seed_bookmarks",
    "offline_queue",
    "campaign_progress",
    "puzzle_rush_runs",
    "expedition_runs",
    "training_history",
    "ai_tournaments",
    "skill_snapshots",
    // v4.0.0 non-destructive additive stores
    "nexus_runs",
    "tactics_matches",
    "world_runs",
    "puzzle_foundry",
    "model_registry",
    "training_runs",
    "evolution_runs",
    "tournaments_v4",
    "analytics_snapshots",
    "arl_rules",
  ];

  // Fallback in-memory store for Node.js tests or restricted/private contexts without IndexedDB
  const memFallback = {};
  for (const s of STORES) memFallback[s] = new Map();

  let dbPromise = null;

  function hasIndexedDB() {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  }

  function openDB() {
    if (!hasIndexedDB()) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (ev) => {
          const db = ev.target.result;
          if (!db.objectStoreNames.contains("run_history")) {
            const st = db.createObjectStore("run_history", { keyPath: "id" });
            st.createIndex("ts", "ts", { unique: false });
            st.createIndex("mode", "mode", { unique: false });
            st.createIndex("category", "category", { unique: false });
          }
          if (!db.objectStoreNames.contains("saves")) {
            const st = db.createObjectStore("saves", { keyPath: "id" });
            st.createIndex("updatedAt", "updatedAt", { unique: false });
            st.createIndex("gameMode", "gameMode", { unique: false });
          }
          if (!db.objectStoreNames.contains("replays")) {
            const st = db.createObjectStore("replays", { keyPath: "id" });
            st.createIndex("endedAt", "endedAt", { unique: false });
          }
          if (!db.objectStoreNames.contains("ntuple_models")) {
            const st = db.createObjectStore("ntuple_models", { keyPath: "id" });
            st.createIndex("updatedAt", "updatedAt", { unique: false });
          }
          if (!db.objectStoreNames.contains("ai_experiments")) {
            const st = db.createObjectStore("ai_experiments", { keyPath: "id" });
            st.createIndex("createdAt", "createdAt", { unique: false });
          }
          if (!db.objectStoreNames.contains("workshop_drafts")) {
            const st = db.createObjectStore("workshop_drafts", { keyPath: "id" });
            st.createIndex("updatedAt", "updatedAt", { unique: false });
          }
          if (!db.objectStoreNames.contains("seed_bookmarks")) {
            const st = db.createObjectStore("seed_bookmarks", { keyPath: "id" });
            st.createIndex("updatedAt", "updatedAt", { unique: false });
          }
          if (!db.objectStoreNames.contains("offline_queue")) {
            const st = db.createObjectStore("offline_queue", { keyPath: "id" });
            st.createIndex("createdAt", "createdAt", { unique: false });
          }
          if (!db.objectStoreNames.contains("campaign_progress")) {
            db.createObjectStore("campaign_progress", { keyPath: "id" });
          }
          if (!db.objectStoreNames.contains("puzzle_rush_runs")) {
            const st = db.createObjectStore("puzzle_rush_runs", { keyPath: "id" });
            st.createIndex("ts", "ts", { unique: false });
          }
          // v3.0.0 non-destructive additive stores
          if (!db.objectStoreNames.contains("expedition_runs")) {
            const st = db.createObjectStore("expedition_runs", { keyPath: "id" });
            st.createIndex("ts", "ts", { unique: false });
            st.createIndex("ascension", "ascension", { unique: false });
          }
          if (!db.objectStoreNames.contains("training_history")) {
            const st = db.createObjectStore("training_history", { keyPath: "id" });
            st.createIndex("ts", "ts", { unique: false });
          }
          if (!db.objectStoreNames.contains("ai_tournaments")) {
            const st = db.createObjectStore("ai_tournaments", { keyPath: "id" });
            st.createIndex("ts", "ts", { unique: false });
          }
          if (!db.objectStoreNames.contains("skill_snapshots")) {
            const st = db.createObjectStore("skill_snapshots", { keyPath: "id" });
            st.createIndex("ts", "ts", { unique: false });
          }
          // v4.0.0 non-destructive additive stores
          for (const storeName of [
            "nexus_runs",
            "tactics_matches",
            "world_runs",
            "puzzle_foundry",
            "model_registry",
            "training_runs",
            "evolution_runs",
            "tournaments_v4",
            "analytics_snapshots",
            "arl_rules",
          ]) {
            if (!db.objectStoreNames.contains(storeName)) {
              const st = db.createObjectStore(storeName, { keyPath: "id" });
              st.createIndex("ts", "ts", { unique: false });
            }
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return dbPromise;
  }

  async function idbPut(storeName, record) {
    if (!STORES.includes(storeName)) throw new Error(`Unknown store: ${storeName}`);
    const db = await openDB();
    if (!db) {
      memFallback[storeName].set(record.id, record);
      return record;
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => reject(tx.error || new Error("IndexedDB put failed"));
    });
  }

  async function idbGet(storeName, id) {
    if (!STORES.includes(storeName)) return null;
    const db = await openDB();
    if (!db) return memFallback[storeName].get(id) || null;
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  }

  async function idbDelete(storeName, id) {
    if (!STORES.includes(storeName)) return false;
    const db = await openDB();
    if (!db) return memFallback[storeName].delete(id);
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  }

  async function idbGetAll(storeName) {
    if (!STORES.includes(storeName)) return [];
    const db = await openDB();
    if (!db) return Array.from(memFallback[storeName].values());
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
  }

  async function idbClear(storeName) {
    if (!STORES.includes(storeName)) return;
    const db = await openDB();
    if (!db) {
      memFallback[storeName].clear();
      return;
    }
    return new Promise((resolve) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  // -------------------------------------------------------------------------
  // 1. UNLIMITED PERSONAL RUN HISTORY & STRICT CATEGORY ANALYTICS
  // -------------------------------------------------------------------------
  function normalizeRunRecord(raw) {
    const ts = Number(raw.ts || Date.now());
    const assistUsed = Boolean(raw.assistUsed || raw.usedAssistThisRun);
    let category = String(raw.category || "").toLowerCase();
    if (!["ranked", "casual", "assist", "training", "tournament", "ai_lab"].includes(category)) {
      category = assistUsed ? "assist" : (raw.isRanked ? "ranked" : "casual");
    }
    if (assistUsed && category === "ranked") category = "assist";
    return {
      id: String(raw.id || `h_${ts.toString(36)}_${Math.random().toString(36).slice(2, 7)}`),
      ts,
      mode: String(raw.mode || "normal"),
      size: Math.max(3, Math.min(6, Number(raw.size || raw.boardSize || 4))),
      rulesKey: String(raw.rulesKey || "standard"),
      category,
      assistUsed,
      score: Math.max(0, Math.floor(Number(raw.score || 0))),
      maxTile: Math.max(2, Math.floor(Number(raw.maxTile || 2))),
      moves: Math.max(0, Math.floor(Number(raw.moves || 0))),
      merges: Math.max(0, Math.floor(Number(raw.merges || 0))),
      durationSec: Math.max(1, Math.floor(Number(raw.durationSec || 1))),
      seed: String(raw.seed || ""),
      cornerPct: Math.max(0, Math.min(100, Number(raw.cornerPct || 0))),
      monoAvg: Math.max(0, Math.min(100, Number(raw.monoAvg || 0))),
      failureCause: String(raw.failureCause || ""),
      opponent: String(raw.opponent || ""),
      outcome: String(raw.outcome || "deadlock"),
      replayId: String(raw.replayId || ""),
    };
  }

  async function addRunHistory(raw) {
    const rec = normalizeRunRecord(raw);
    await idbPut("run_history", rec);
    return rec;
  }

  async function queryRunHistory(opts = {}) {
    let all = await idbGetAll("run_history");
    if (opts.mode && opts.mode !== "all") all = all.filter((r) => r.mode === opts.mode);
    if (opts.size && Number(opts.size) > 0) all = all.filter((r) => r.size === Number(opts.size));
    if (opts.category && opts.category !== "all") all = all.filter((r) => r.category === opts.category);
    if (opts.assist === "manual") all = all.filter((r) => !r.assistUsed);
    if (opts.assist === "assist") all = all.filter((r) => r.assistUsed);
    if (opts.rulesKey && opts.rulesKey !== "all") all = all.filter((r) => r.rulesKey === opts.rulesKey);

    const sortBy = opts.sortBy || "ts_desc";
    if (sortBy === "score_desc") all.sort((a, b) => b.score - a.score || b.ts - a.ts);
    else if (sortBy === "tile_desc") all.sort((a, b) => b.maxTile - a.maxTile || b.score - a.score);
    else all.sort((a, b) => b.ts - a.ts);

    const total = all.length;
    const page = Math.max(1, Number(opts.page || 1));
    const pageSize = Math.max(1, Math.min(200, Number(opts.pageSize || 25)));
    const start = (page - 1) * pageSize;
    return {
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      items: all.slice(start, start + pageSize),
    };
  }

  async function computePersonalAnalytics(filter = {}) {
    const res = await queryRunHistory(Object.assign({}, filter, { page: 1, pageSize: 200000 }));
    const runs = res.items;
    if (!runs.length) {
      return {
        totalGames: 0,
        bestScore: 0,
        avgScore: 0,
        medianScore: 0,
        bestTile: 0,
        totalDurationSec: 0,
        scorePerMove: 0,
        mergeEfficiencyPct: 0,
        avgCornerPct: 0,
        avgMono: 0,
        tileDistribution: {},
        failureCauses: {},
        pbTimeline: [],
        recentTrend: [],
        categoryBreakdown: {},
      };
    }
    const scores = runs.map((r) => r.score).sort((a, b) => a - b);
    const mid = Math.floor(scores.length / 2);
    const medianScore = scores.length % 2 ? scores[mid] : Math.round((scores[mid - 1] + scores[mid]) / 2);

    let sumScore = 0, bestScore = 0, bestTile = 0, totDur = 0, totMoves = 0, totMerges = 0;
    let sumCorner = 0, cntCorner = 0, sumMono = 0, cntMono = 0;
    const tileDist = {};
    const failMap = {};
    const catMap = {};

    // Chronological order for PB timeline
    const chrono = runs.slice().sort((a, b) => a.ts - b.ts);
    const pbTimeline = [];
    let runningBest = 0;

    for (const r of chrono) {
      sumScore += r.score;
      if (r.score > bestScore) bestScore = r.score;
      if (r.maxTile > bestTile) bestTile = r.maxTile;
      totDur += r.durationSec;
      totMoves += r.moves;
      totMerges += r.merges;
      if (r.cornerPct > 0) { sumCorner += r.cornerPct; cntCorner++; }
      if (r.monoAvg > 0) { sumMono += r.monoAvg; cntMono++; }
      tileDist[r.maxTile] = (tileDist[r.maxTile] || 0) + 1;
      if (r.failureCause) failMap[r.failureCause] = (failMap[r.failureCause] || 0) + 1;
      catMap[r.category] = (catMap[r.category] || 0) + 1;
      if (r.score > runningBest) {
        runningBest = r.score;
        pbTimeline.push({ ts: r.ts, score: r.score, maxTile: r.maxTile, mode: r.mode, moves: r.moves });
      }
    }

    return {
      totalGames: runs.length,
      bestScore,
      avgScore: Math.round(sumScore / runs.length),
      medianScore,
      bestTile,
      totalDurationSec: totDur,
      scorePerMove: totMoves > 0 ? Number((sumScore / totMoves).toFixed(2)) : 0,
      mergeEfficiencyPct: totMoves > 0 ? Math.round((totMerges / totMoves) * 100) : 0,
      avgCornerPct: cntCorner > 0 ? Math.round(sumCorner / cntCorner) : 0,
      avgMono: cntMono > 0 ? Math.round(sumMono / cntMono) : 0,
      tileDistribution: tileDist,
      failureCauses: failMap,
      pbTimeline: pbTimeline.slice(-30),
      recentTrend: chrono.slice(-30).map((r) => ({ ts: r.ts, score: r.score, maxTile: r.maxTile, monoAvg: r.monoAvg })),
      categoryBreakdown: catMap,
    };
  }

  async function migrateLegacyLocalStorageHistory() {
    if (typeof localStorage === "undefined") return 0;
    try {
      const doneKey = "game2048_idb_migrated_v1";
      if (localStorage.getItem(doneKey)) return 0;
      const raw = localStorage.getItem("game2048_run_history_v1");
      if (!raw) { localStorage.setItem(doneKey, "1"); return 0; }
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return 0;
      let count = 0;
      for (const item of arr) {
        await addRunHistory(item);
        count++;
      }
      localStorage.setItem(doneKey, "1");
      return count;
    } catch {
      return 0;
    }
  }

  // -------------------------------------------------------------------------
  // 2. SCALABLE LOCAL SAVES (SEARCH / TAGS / LOCK / COPY / CORRUPT CHECK)
  // -------------------------------------------------------------------------
  async function saveLocalSnapshot(snap) {
    const Engine = root.Game2048Engine || (typeof require === "function" ? require("./engine.js") : null);
    const migrated = Engine ? Engine.migrateLegacySnapshot(snap) : snap;
    if (!migrated) throw new Error("Corrupted or invalid save snapshot");
    const rec = Object.assign({}, migrated, {
      id: String(migrated.id || `sav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
      updatedAt: Date.now(),
      label: String(migrated.label || "").slice(0, 36),
      tags: Array.isArray(migrated.tags) ? migrated.tags.map((t) => String(t).trim().slice(0, 16)).filter(Boolean).slice(0, 8) : [],
      locked: Boolean(migrated.locked),
      syncStatus: String(migrated.syncStatus || "local_only"),
    });
    await idbPut("saves", rec);
    return rec;
  }

  async function listLocalSaves(filter = {}) {
    let list = await idbGetAll("saves");
    const q = String(filter.query || "").trim().toLowerCase();
    if (q) {
      list = list.filter((s) =>
        String(s.label || "").toLowerCase().includes(q) ||
        String(s.gameMode || "").toLowerCase().includes(q) ||
        String(s.runSeed || "").toLowerCase().includes(q) ||
        (Array.isArray(s.tags) && s.tags.some((t) => t.toLowerCase().includes(q)))
      );
    }
    if (filter.mode && filter.mode !== "all") list = list.filter((s) => s.gameMode === filter.mode);
    if (filter.tag) list = list.filter((s) => Array.isArray(s.tags) && s.tags.includes(filter.tag));
    if (filter.lockedOnly) list = list.filter((s) => s.locked);
    list.sort((a, b) => (b.locked ? 1 : 0) - (a.locked ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
    return list;
  }

  async function duplicateLocalSave(id) {
    const orig = await idbGet("saves", id);
    if (!orig) return null;
    const copy = Object.assign({}, orig, {
      id: `sav_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      label: `${orig.label || orig.gameMode || "Save"} (Copy)`.slice(0, 36),
      locked: false,
      syncStatus: "local_only",
      updatedAt: Date.now(),
    });
    await idbPut("saves", copy);
    return copy;
  }

  // -------------------------------------------------------------------------
  // 3. LOSSLESS N-TUPLE FULL-WEIGHT MODEL STORAGE (NO TRUNCATION!)
  // -------------------------------------------------------------------------
  async function saveNTupleModel(modelBundle) {
    if (!modelBundle || !modelBundle.id || !Array.isArray(modelBundle.tables)) {
      throw new Error("Invalid N-Tuple model bundle");
    }
    const rec = {
      id: String(modelBundle.id).slice(0, 64),
      name: String(modelBundle.name || modelBundle.id).slice(0, 64),
      format: String(modelBundle.format || "arena2048-ntuple-lossless-v2"),
      arch: String(modelBundle.arch || "4tuple-4p"),
      algo: String(modelBundle.algo || "td_lambda"),
      stages: Number(modelBundle.stages || 1),
      episodes: Number(modelBundle.episodes || 0),
      bestTrainScore: Number(modelBundle.bestTrainScore || 0),
      bestTrainTile: Number(modelBundle.bestTrainTile || 2),
      validationSummary: modelBundle.validationSummary || null,
      history: Array.isArray(modelBundle.history) ? modelBundle.history.slice(-200) : [],
      checksum: String(modelBundle.checksum || ""),
      // Store exact ArrayBuffers (Float32Array) losslessly in IndexedDB
      tables: modelBundle.tables.map((t) => (t instanceof Float32Array ? new Float32Array(t) : Float32Array.from(t))),
      auxTables: Array.isArray(modelBundle.auxTables)
        ? modelBundle.auxTables.map((t) => (t instanceof Float32Array ? new Float32Array(t) : Float32Array.from(t)))
        : null,
      byteLength: modelBundle.tables.reduce((acc, t) => acc + (t.byteLength || t.length * 4), 0),
      updatedAt: Date.now(),
    };
    await idbPut("ntuple_models", rec);
    return rec;
  }

  async function loadNTupleModel(id) {
    return idbGet("ntuple_models", id);
  }

  async function listNTupleModels() {
    const all = await idbGetAll("ntuple_models");
    all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return all.map((m) => ({
      id: m.id,
      name: m.name,
      format: m.format,
      arch: m.arch,
      algo: m.algo,
      stages: m.stages,
      episodes: m.episodes,
      bestTrainScore: m.bestTrainScore,
      bestTrainTile: m.bestTrainTile,
      validationSummary: m.validationSummary,
      byteLength: m.byteLength,
      checksum: m.checksum,
      updatedAt: m.updatedAt,
    }));
  }

  // -------------------------------------------------------------------------
  // 4. REPLAYS, EXPERIMENTS, WORKSHOP DRAFTS & SEED BOOKMARKS
  // -------------------------------------------------------------------------
  async function saveReplayRecord(desc) {
    const rec = Object.assign({}, desc, {
      id: String(desc.id || `rep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
      endedAt: Number(desc.endedAt || Date.now()),
    });
    await idbPut("replays", rec);
    return rec;
  }

  async function listReplayRecords() {
    const all = await idbGetAll("replays");
    all.sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0));
    return all;
  }

  async function saveAiExperimentLocal(exp) {
    const rec = Object.assign({}, exp, {
      id: String(exp.id || `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
      createdAt: Number(exp.createdAt || Date.now()),
    });
    await idbPut("ai_experiments", rec);
    return rec;
  }

  async function listAiExperimentsLocal() {
    const all = await idbGetAll("ai_experiments");
    all.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    return all;
  }

  async function saveWorkshopDraft(draft) {
    const rec = Object.assign({}, draft, {
      id: String(draft.id || `draft_${Date.now().toString(36)}`),
      updatedAt: Date.now(),
    });
    await idbPut("workshop_drafts", rec);
    return rec;
  }

  async function listWorkshopDrafts() {
    const all = await idbGetAll("workshop_drafts");
    all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return all;
  }

  async function saveSeedBookmark(bm) {
    const seed = String(bm.seed || "").trim().slice(0, 120);
    if (!seed) throw new Error("Empty seed");
    const rec = {
      id: String(bm.id || `sd_${seed.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 48)}`),
      seed,
      seedType: String(bm.seedType || "prng"),
      title: String(bm.title || seed).slice(0, 48),
      category: String(bm.category || "custom").slice(0, 20),
      tags: Array.isArray(bm.tags) ? bm.tags.slice(0, 8) : [],
      difficulty: String(bm.difficulty || "unrated"),
      aiBenchScore: Number(bm.aiBenchScore || 0),
      mode: String(bm.mode || "normal"),
      prob4: Number(bm.prob4 ?? 0.1),
      spawnPositionRule: String(bm.spawnPositionRule || "random"),
      author: String(bm.author || "You").slice(0, 24),
      version: Number(bm.version || 1),
      updatedAt: Date.now(),
    };
    await idbPut("seed_bookmarks", rec);
    return rec;
  }

  async function listSeedBookmarks(filter = {}) {
    let all = await idbGetAll("seed_bookmarks");
    const q = String(filter.query || "").trim().toLowerCase();
    if (q) {
      all = all.filter((b) =>
        b.seed.toLowerCase().includes(q) ||
        b.title.toLowerCase().includes(q) ||
        (b.tags || []).some((t) => String(t).toLowerCase().includes(q))
      );
    }
    if (filter.category && filter.category !== "all") all = all.filter((b) => b.category === filter.category);
    all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return all;
  }

  async function saveExpeditionRun(run) {
    const rec = Object.assign({
      id: `exp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      ascension: 0,
      victory: false,
      score: 0,
      archetype: "hybrid",
      relics: [],
      bossesDefeated: [],
      seed: "",
      failureCause: "",
    }, run || {});
    await idbPut("expedition_runs", rec);
    return rec;
  }

  async function listExpeditionRuns(limit = 50) {
    const all = await idbGetAll("expedition_runs");
    all.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return all.slice(0, limit);
  }

  async function saveTrainingRecord(entry) {
    const rec = Object.assign({
      id: `trn_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      ts: Date.now(),
      kind: "endgame",
      solved: false,
      moves: 0,
      skillTarget: "endgame",
    }, entry || {});
    await idbPut("training_history", rec);
    return rec;
  }

  async function listTrainingRecords(limit = 100) {
    const all = await idbGetAll("training_history");
    all.sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return all.slice(0, limit);
  }

  async function saveSkillSnapshot(snap) {
    const rec = Object.assign({ id: `sk_${Date.now().toString(36)}`, ts: Date.now() }, snap || {});
    await idbPut("skill_snapshots", rec);
    return rec;
  }

  async function listSkillSnapshots(limit = 30) {
    const all = await idbGetAll("skill_snapshots");
    all.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    return all.slice(-limit);
  }

  const api = {
    DB_NAME,
    DB_VERSION,
    STORES,
    hasIndexedDB,
    idbPut,
    idbGet,
    idbDelete,
    idbGetAll,
    idbClear,
    addRunHistory,
    queryRunHistory,
    computePersonalAnalytics,
    migrateLegacyLocalStorageHistory,
    saveLocalSnapshot,
    listLocalSaves,
    duplicateLocalSave,
    saveNTupleModel,
    loadNTupleModel,
    listNTupleModels,
    saveReplayRecord,
    listReplayRecords,
    saveAiExperimentLocal,
    listAiExperimentsLocal,
    saveWorkshopDraft,
    listWorkshopDrafts,
    saveSeedBookmark,
    listSeedBookmarks,
    saveExpeditionRun,
    listExpeditionRuns,
    saveTrainingRecord,
    listTrainingRecords,
    saveSkillSnapshot,
    listSkillSnapshots,
  };

  root.Game2048Storage = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
