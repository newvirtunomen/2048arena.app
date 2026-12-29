/* 2048 Arena v4.0.0 — Arena 4.0: Auditable Tournament Engine State Machine (8 Formats),
 * Non-Spoiling Delayed Spectator Studio & Sample-Gated Fairness Research (Sec 8).
 */
(function (root) {
  "use strict";

  const V4Ref = () => root.Game2048EngineV4 || (typeof require === "function" ? require("./engine_v4.js") : null);

  const TOURNAMENT_FORMATS = Object.freeze([
    "single_elim",
    "double_elim",
    "swiss",
    "round_robin",
    "multi_stage",
    "fixed_seed_points",
    "multi_rule_decathlon",
    "team_clash",
  ]);

  const TOURNAMENT_STATES = Object.freeze(["draft", "registration", "active", "settled", "archived"]);

  function createTournament(config = {}) {
    const V4 = V4Ref();
    const fmt = TOURNAMENT_FORMATS.includes(config.format) ? config.format : "swiss";
    const seed = String(config.seed || `TRN4-${Date.now().toString(36).toUpperCase()}`);
    const id = String(config.id || `t4_${V4.hashString64(`${seed}:${config.title || "cup"}`).slice(0, 8)}`);
    return {
      id,
      version: "4.0",
      title: String(config.title || "Arena Strategic Championship").slice(0, 64),
      format: fmt,
      ruleset: String(config.ruleset || "classic_4x4"),
      rulesets: Array.isArray(config.rulesets) && config.rulesets.length ? config.rulesets.slice(0, 5) : [String(config.ruleset || "classic_4x4")],
      seed,
      status: "registration",
      maxPlayers: Math.max(2, Math.min(64, Number(config.maxPlayers || 16))),
      totalRounds: Math.max(1, Math.min(10, Number(config.totalRounds || (fmt === "swiss" ? 3 : 3)))),
      currentRound: 0,
      participants: [], // [{ id, name, team?, rating, wins, losses, draws, points, scoreSum, buchholz, eliminated, lossCount, forfeited }]
      rounds: [], // [{ roundNum, matches: [{ matchId, playerA, playerB, seed, scoreA, scoreB, winner, status, forfeit }] }]
      standings: [],
      champion: null,
      auditLog: [{ ts: Date.now(), event: "created", format: fmt, seed }],
      auditDigest: "",
    };
  }

  function registerParticipant(tourn, participant) {
    if (!tourn || tourn.status !== "registration") return { ok: false, error: "REGISTRATION_CLOSED" };
    if (tourn.participants.length >= tourn.maxPlayers) return { ok: false, error: "TOURNAMENT_FULL" };
    const pid = String(participant?.id || participant?.name || "").trim().toLowerCase().slice(0, 32);
    const name = String(participant?.name || pid).trim().slice(0, 24);
    if (!pid) return { ok: false, error: "INVALID_PARTICIPANT" };
    if (tourn.participants.some((p) => p.id === pid)) return { ok: false, error: "ALREADY_REGISTERED" };
    tourn.participants.push({
      id: pid,
      name,
      team: String(participant?.team || "").slice(0, 24),
      rating: Number(participant?.rating || 1500),
      wins: 0,
      losses: 0,
      draws: 0,
      points: 0,
      scoreSum: 0,
      buchholz: 0,
      opponents: [],
      eliminated: false,
      lossCount: 0,
      forfeited: false,
    });
    tourn.auditLog.push({ ts: Date.now(), event: "registered", player: pid });
    return { ok: true, count: tourn.participants.length };
  }

  function startNextRound(tourn) {
    if (!tourn || (tourn.status !== "registration" && tourn.status !== "active")) {
      return { ok: false, error: "CANNOT_START_ROUND" };
    }
    if (tourn.participants.length < 2) return { ok: false, error: "NEED_AT_LEAST_2_PLAYERS" };
    if (tourn.currentRound > 0) {
      const prev = tourn.rounds[tourn.currentRound - 1];
      if (prev && prev.matches.some((m) => m.status !== "completed")) {
        return { ok: false, error: "PREVIOUS_ROUND_INCOMPLETE" };
      }
    }

    tourn.status = "active";
    tourn.currentRound++;
    const rNum = tourn.currentRound;
    const roundSeed = `${tourn.seed}::R${rNum}`;
    const matches = [];

    if (tourn.format === "fixed_seed_points" || tourn.format === "multi_rule_decathlon") {
      // Every active participant plays the exact same round seed (and rule for decathlon)
      const ruleForRound = tourn.rulesets[(rNum - 1) % tourn.rulesets.length];
      for (const p of tourn.participants.filter((x) => !x.forfeited)) {
        matches.push({
          matchId: `${tourn.id}_r${rNum}_${p.id}`,
          playerA: p.id,
          playerB: "__SEED_BENCH__",
          seed: roundSeed,
          ruleset: ruleForRound,
          scoreA: 0,
          scoreB: 0,
          winner: "",
          status: "pending",
          forfeit: false,
        });
      }
    } else if (tourn.format === "round_robin") {
      // Circle-method pairing for round rNum
      const list = tourn.participants.map((p) => p.id);
      if (list.length % 2 === 1) list.push("__BYE__");
      const n = list.length;
      const rot = (rNum - 1) % (n - 1);
      const arr = [list[0], ...list.slice(1 + rot), ...list.slice(1, 1 + rot)];
      for (let i = 0; i < n / 2; i++) {
        const a = arr[i], b = arr[n - 1 - i];
        if (a === "__BYE__" || b === "__BYE__") continue;
        matches.push({ matchId: `${tourn.id}_r${rNum}_m${i + 1}`, playerA: a, playerB: b, seed: roundSeed, scoreA: 0, scoreB: 0, winner: "", status: "pending", forfeit: false });
      }
    } else {
      // single_elim, double_elim, swiss, multi_stage, team_clash
      const eligible = tourn.participants
        .filter((p) => !p.eliminated && !p.forfeited)
        .sort((a, b) => b.points - a.points || b.rating - a.rating || a.id.localeCompare(b.id));
      const paired = new Set();
      let mIdx = 1;
      for (let i = 0; i < eligible.length; i++) {
        const a = eligible[i];
        if (paired.has(a.id)) continue;
        let opp = null;
        for (let j = i + 1; j < eligible.length; j++) {
          const cand = eligible[j];
          if (paired.has(cand.id)) continue;
          if (tourn.format === "team_clash" && a.team && cand.team && a.team === cand.team) continue;
          if (tourn.format === "swiss" && a.opponents.includes(cand.id)) continue;
          opp = cand;
          break;
        }
        if (!opp) {
          // Relax repeat opponent constraint if needed
          for (let j = i + 1; j < eligible.length; j++) {
            if (!paired.has(eligible[j].id)) { opp = eligible[j]; break; }
          }
        }
        if (opp) {
          paired.add(a.id); paired.add(opp.id);
          matches.push({ matchId: `${tourn.id}_r${rNum}_m${mIdx++}`, playerA: a.id, playerB: opp.id, seed: roundSeed, scoreA: 0, scoreB: 0, winner: "", status: "pending", forfeit: false });
        } else {
          // Odd-player deterministic BYE win
          paired.add(a.id);
          a.wins++; a.points += 3;
          matches.push({ matchId: `${tourn.id}_r${rNum}_bye_${a.id}`, playerA: a.id, playerB: "__BYE__", seed: roundSeed, scoreA: 1, scoreB: 0, winner: a.id, status: "completed", forfeit: false });
        }
      }
    }

    const roundObj = { roundNum: rNum, seed: roundSeed, matches };
    tourn.rounds.push(roundObj);
    tourn.auditLog.push({ ts: Date.now(), event: "round_started", roundNum: rNum, matchCount: matches.length });
    return { ok: true, round: roundObj };
  }

  function reportTournamentMatch(tourn, matchId, scoreA, scoreB, opts = {}) {
    if (!tourn || tourn.status !== "active") return { ok: false, error: "TOURNAMENT_NOT_ACTIVE" };
    let targetMatch = null;
    for (const r of tourn.rounds) {
      const m = r.matches.find((x) => x.matchId === matchId);
      if (m) { targetMatch = m; break; }
    }
    if (!targetMatch) return { ok: false, error: "MATCH_NOT_FOUND" };
    if (targetMatch.status === "completed") return { ok: false, error: "MATCH_ALREADY_REPORTED", duplicate: true };

    const pA = tourn.participants.find((p) => p.id === targetMatch.playerA);
    const pB = tourn.participants.find((p) => p.id === targetMatch.playerB);
    targetMatch.scoreA = Math.max(0, Number(scoreA || 0));
    targetMatch.scoreB = Math.max(0, Number(scoreB || 0));
    targetMatch.forfeit = Boolean(opts.forfeitPlayer);
    targetMatch.status = "completed";

    if (targetMatch.playerB === "__SEED_BENCH__") {
      if (pA) {
        pA.scoreSum += targetMatch.scoreA;
        pA.points += Math.round(targetMatch.scoreA / 100);
      }
      targetMatch.winner = targetMatch.playerA;
    } else if (pA && pB) {
      pA.opponents.push(pB.id);
      pB.opponents.push(pA.id);
      pA.scoreSum += targetMatch.scoreA;
      pB.scoreSum += targetMatch.scoreB;
      let winnerId = "draw";
      if (opts.forfeitPlayer === pA.id) { winnerId = pB.id; pA.forfeited = true; }
      else if (opts.forfeitPlayer === pB.id) { winnerId = pA.id; pB.forfeited = true; }
      else if (targetMatch.scoreA > targetMatch.scoreB) winnerId = pA.id;
      else if (targetMatch.scoreB > targetMatch.scoreA) winnerId = pB.id;
      // Tiebreaker for elimination formats: higher seed rating wins exact tie
      if (winnerId === "draw" && (tourn.format === "single_elim" || tourn.format === "double_elim")) {
        winnerId = pA.rating >= pB.rating ? pA.id : pB.id;
      }
      targetMatch.winner = winnerId;
      if (winnerId === pA.id) {
        pA.wins++; pA.points += 3;
        pB.losses++; pB.lossCount++;
        if (tourn.format === "single_elim" || (tourn.format === "double_elim" && pB.lossCount >= 2)) pB.eliminated = true;
      } else if (winnerId === pB.id) {
        pB.wins++; pB.points += 3;
        pA.losses++; pA.lossCount++;
        if (tourn.format === "single_elim" || (tourn.format === "double_elim" && pA.lossCount >= 2)) pA.eliminated = true;
      } else {
        pA.draws++; pB.draws++; pA.points += 1; pB.points += 1;
      }
    }

    tourn.auditLog.push({ ts: Date.now(), event: "match_reported", matchId, scoreA: targetMatch.scoreA, scoreB: targetMatch.scoreB, winner: targetMatch.winner });
    return { ok: true, match: targetMatch };
  }

  function settleTournament(tourn) {
    const V4 = V4Ref();
    if (!tourn) return { ok: false, error: "INVALID_TOURNAMENT" };
    // Compute Buchholz tiebreaker (sum of opponents' points)
    const ptMap = new Map(tourn.participants.map((p) => [p.id, p.points]));
    for (const p of tourn.participants) {
      p.buchholz = (p.opponents || []).reduce((acc, oid) => acc + (ptMap.get(oid) || 0), 0);
    }
    tourn.standings = tourn.participants
      .slice()
      .sort((a, b) => Number(a.eliminated) - Number(b.eliminated) || b.points - a.points || b.buchholz - a.buchholz || b.scoreSum - a.scoreSum || a.id.localeCompare(b.id))
      .map((p, idx) => ({
        rank: idx + 1,
        id: p.id,
        name: p.name,
        team: p.team || "",
        points: p.points,
        wins: p.wins,
        losses: p.losses,
        draws: p.draws,
        buchholz: p.buchholz,
        scoreSum: p.scoreSum,
      }));
    tourn.champion = tourn.standings[0] || null;
    tourn.status = "settled";
    tourn.auditLog.push({ ts: Date.now(), event: "settled", champion: tourn.champion?.id || "" });
    tourn.auditDigest = V4.hashString64(V4.canonicalSerialize({ id: tourn.id, seed: tourn.seed, standings: tourn.standings, rounds: tourn.rounds }));
    return { ok: true, champion: tourn.champion, standings: tourn.standings, auditDigest: tourn.auditDigest };
  }

  // =========================================================================
  // 2. NON-SPOILING DELAYED SPECTATOR STUDIO (Sec 8.2)
  // =========================================================================
  function createSpectatorFeed(matchId, opts = {}) {
    return {
      matchId: String(matchId || "spec_1"),
      delaySec: Math.max(0, Math.min(120, Number(opts.delaySec ?? 15))),
      maxFrames: 120,
      frames: [], // sanitized frames only!
      keyDecisions: [],
    };
  }

  function sanitizeSpectatorFrame(rawFrame) {
    // STRICT ANTI-SPOIL STRIPPER: never expose rng, future spawns, hidden info, or live AI recommendation!
    const clean = {
      ts: Number(rawFrame.ts || Date.now()),
      turn: Number(rawFrame.turn || 0),
      boards: Array.isArray(rawFrame.boards)
        ? rawFrame.boards.map((b) => ({
            name: String(b.name || "Player").slice(0, 24),
            score: Number(b.score || 0),
            maxTile: Number(b.maxTile || 2),
            energy: Number(b.energy || 0),
            grid: Array.isArray(b.grid) ? b.grid.map((r) => r.slice()) : [],
          }))
        : [],
      telegraphedPublic: Array.isArray(rawFrame.telegraphed) ? rawFrame.telegraphed.map((t) => ({ skillId: t.skillId, targetPlayer: t.targetPlayer, resolvesOnHalfTurn: t.resolvesOnHalfTurn })) : [],
      note: String(rawFrame.note || "").slice(0, 120),
    };
    return clean;
  }

  function pushSpectatorSnapshot(feed, rawFrame) {
    if (!feed || !Array.isArray(feed.frames)) return false;
    const clean = sanitizeSpectatorFrame(rawFrame);
    feed.frames.push(clean);
    if (feed.frames.length > feed.maxFrames) feed.frames.shift();
    if (rawFrame.isKeyDecision) {
      feed.keyDecisions.push({ turn: clean.turn, ts: clean.ts, note: clean.note });
    }
    return true;
  }

  function getDelayedSpectatorView(feed, nowTs = Date.now()) {
    if (!feed || !feed.frames.length) return { ok: true, available: false, delaySec: feed?.delaySec || 0, frame: null, timelineCount: 0 };
    const cutoff = nowTs - feed.delaySec * 1000;
    const eligible = feed.frames.filter((f) => f.ts <= cutoff);
    if (!eligible.length) {
      return { ok: true, available: false, bufferingDelay: true, delaySec: feed.delaySec, frame: null, timelineCount: feed.frames.length };
    }
    return {
      ok: true,
      available: true,
      delaySec: feed.delaySec,
      frame: eligible[eligible.length - 1],
      timelineCount: eligible.length,
      keyDecisions: feed.keyDecisions.filter((k) => k.ts <= cutoff),
      antiSpoilGuarantee: "RNG cursors, unrevealed spawns, hidden choices, and live AI hints are strictly stripped.",
    };
  }

  // =========================================================================
  // 3. SAMPLE-GATED FAIRNESS RESEARCH ENGINE (Sec 8.4)
  // =========================================================================
  function wilson95(wins, n) {
    if (n <= 0) return { low: 0, high: 0 };
    const z = 1.96, p = wins / n, d = 1 + (z * z) / n;
    const c = (p + (z * z) / (2 * n)) / d;
    const h = (z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / d;
    return { low: Number(Math.max(0, c - h).toFixed(3)), high: Number(Math.min(1, c + h).toFixed(3)) };
  }

  function analyzeCompetitiveFairness(matchRecords = [], minSampleForConclusion = 30) {
    const valid = Array.isArray(matchRecords) ? matchRecords : [];
    const n = valid.length;
    let p1Wins = 0, p2Wins = 0, disconnects = 0;
    let ratingGapSum = 0, mobileLatencySum = 0, mobileCnt = 0, desktopLatencySum = 0, desktopCnt = 0;
    const seedScores = new Map();
    const skillPicks = {};

    for (const m of valid) {
      if (m.winner === 0) p1Wins++;
      else if (m.winner === 1) p2Wins++;
      if (m.disconnected) disconnects++;
      ratingGapSum += Math.abs(Number(m.ratingA || 1500) - Number(m.ratingB || 1500));
      if (m.device === "mobile") { mobileLatencySum += Number(m.inputLatencyMs || 0); mobileCnt++; }
      else if (m.device === "desktop") { desktopLatencySum += Number(m.inputLatencyMs || 0); desktopCnt++; }
      if (m.seed) {
        if (!seedScores.has(m.seed)) seedScores.set(m.seed, []);
        seedScores.get(m.seed).push(Number(m.scoreA || 0));
      }
      for (const sid of m.skillsUsed || []) skillPicks[sid] = (skillPicks[sid] || 0) + 1;
    }

    const decisive = p1Wins + p2Wins;
    const p1WinRate = decisive ? Number((p1Wins / decisive).toFixed(3)) : 0.5;
    const p1Ci = wilson95(p1Wins, decisive);
    const powered = n >= minSampleForConclusion;
    const firstMoverBalanced = powered ? (p1Ci.low <= 0.55 && p1Ci.high >= 0.45) : null;

    return {
      sampleSize: n,
      minSampleRequired: minSampleForConclusion,
      conclusionStatus: powered ? "statistically_powered" : "insufficient_sample",
      firstPlayerWinRate: p1WinRate,
      firstPlayerCi95: p1Ci,
      firstMoverBalanced,
      disconnectRate: n ? Number((disconnects / n).toFixed(3)) : 0,
      avgRatingGap: n ? Math.round(ratingGapSum / n) : 0,
      deviceLatencyDeltaMs: (mobileCnt && desktopCnt) ? Number(((mobileLatencySum / mobileCnt) - (desktopLatencySum / desktopCnt)).toFixed(1)) : null,
      uniqueSeedsObserved: seedScores.size,
      skillPickDistribution: skillPicks,
      overallConclusion: powered
        ? (firstMoverBalanced ? "Powered sample shows no statistically significant first-mover skew within 95% CI." : "Powered sample detects potential imbalance — review starting energy/seeding.")
        : `Insufficient sample size (n=${n} < ${minSampleForConclusion}): refraining from global fairness conclusion.`,
    };
  }

  const api = {
    TOURNAMENT_FORMATS,
    TOURNAMENT_STATES,
    createTournament,
    registerParticipant,
    startNextRound,
    reportTournamentMatch,
    settleTournament,
    createSpectatorFeed,
    sanitizeSpectatorFrame,
    pushSpectatorSnapshot,
    getDelayedSpectatorView,
    analyzeCompetitiveFairness,
  };

  root.Game2048ArenaV4 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
