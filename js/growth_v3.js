/* 2048 Arena v3.0.0 — Player Growth, Mode Mastery & Public Profile 3.0 (Sec 9)
 * Strictly separates orthogonal player metrics:
 *  1. Participation XP & Level (engagement only — zero pay-to-win, zero daily check-in streaks!)
 *  2. Competitive Glicko-2 Rating (true relative competitive strength)
 *  3. 8-Dimension Explainable Skill Model (specific strategy capabilities)
 *  4. Achievements & Mode Mastery (real milestone completions)
 */
(function (root) {
  "use strict";

  const MASTERY_TIERS = Object.freeze([
    { id: "novice", minScore: 0, minGames: 1, labelZh: "见习", labelEn: "Novice" },
    { id: "adept", minScore: 4000, minGames: 3, labelZh: "熟练", labelEn: "Adept" },
    { id: "expert", minScore: 12000, minGames: 6, labelZh: "专家", labelEn: "Expert" },
    { id: "master", minScore: 25000, minGames: 12, labelZh: "大师", labelEn: "Master" },
    { id: "grandmaster", minScore: 50000, minGames: 20, labelZh: "宗师", labelEn: "Grandmaster" },
  ]);

  function computeParticipationXpAndLevel(runs = [], extra = {}) {
    const list = Array.isArray(runs) ? runs : [];
    const expRuns = Array.isArray(extra.expeditionRuns) ? extra.expeditionRuns : [];
    const trRecs = Array.isArray(extra.trainingRecords) ? extra.trainingRecords : [];
    // Honest participation XP: playing games, completing expeditions, solving training drills (no streak penalties!)
    let xp = 0;
    for (const r of list) {
      xp += 25 + Math.min(120, Math.floor(Number(r.moves || 0) / 10));
      if (Number(r.maxTile || 0) >= 2048) xp += 60;
    }
    for (const e of expRuns) xp += e.victory ? 180 : 60;
    for (const t of trRecs) xp += t.solved ? 35 : 10;

    // Gentle quadratic XP curve: Level L requires ~200 * L * (L-1) / 2 total XP
    let level = 1;
    while (xp >= 150 * level * (level + 1) / 2 && level < 100) level++;
    const curFloor = level > 1 ? 150 * (level - 1) * level / 2 : 0;
    const nextCap = 150 * level * (level + 1) / 2;
    return {
      xp,
      level,
      progressPct: Math.min(100, Math.round(((xp - curFloor) / Math.max(1, nextCap - curFloor)) * 100)),
      xpToNext: Math.max(0, nextCap - xp),
      semantics: "Participation experience only — strictly separate from Glicko-2 competitive rating and 8-dim skill metrics.",
    };
  }

  function computeModeMastery(runs = []) {
    const byMode = new Map();
    for (const r of (Array.isArray(runs) ? runs : [])) {
      if (r.category === "sandbox" || r.category === "ai") continue;
      const m = String(r.mode || "normal");
      if (!byMode.has(m)) byMode.set(m, { mode: m, games: 0, bestScore: 0, bestTile: 2 });
      const e = byMode.get(m);
      e.games++;
      if (Number(r.score || 0) > e.bestScore) e.bestScore = Number(r.score || 0);
      if (Number(r.maxTile || 0) > e.bestTile) e.bestTile = Number(r.maxTile || 0);
    }
    const out = [];
    for (const e of byMode.values()) {
      let tier = MASTERY_TIERS[0];
      for (const mt of MASTERY_TIERS) {
        if (e.bestScore >= mt.minScore && e.games >= mt.minGames) tier = mt;
      }
      out.push(Object.assign({}, e, { tierId: tier.id, tierZh: tier.labelZh, tierEn: tier.labelEn }));
    }
    return out.sort((a, b) => b.bestScore - a.bestScore);
  }

  function generatePeriodicReport(runs = [], days = 7) {
    const now = Date.now();
    const cutoff = now - Math.max(1, days) * 86400 * 1000;
    const prevCutoff = cutoff - Math.max(1, days) * 86400 * 1000;
    const manual = (Array.isArray(runs) ? runs : []).filter((r) => !r.assistUsed && r.category !== "sandbox" && r.category !== "ai");
    const cur = manual.filter((r) => Number(r.ts || 0) >= cutoff);
    const prev = manual.filter((r) => Number(r.ts || 0) >= prevCutoff && Number(r.ts || 0) < cutoff);
    const avg = (arr) => arr.length ? Math.round(arr.reduce((a, r) => a + Number(r.score || 0), 0) / arr.length) : 0;
    const curAvg = avg(cur);
    const prevAvg = avg(prev);
    return {
      periodDays: days,
      gamesPlayed: cur.length,
      bestScore: cur.length ? Math.max(...cur.map((r) => Number(r.score || 0))) : 0,
      avgScore: curAvg,
      avgDeltaVsPriorPeriod: prev.length ? (curAvg - prevAvg) : null,
      maxTile: cur.length ? Math.max(...cur.map((r) => Number(r.maxTile || 2))) : 0,
      totalMinutes: Math.round(cur.reduce((a, r) => a + Number(r.durationSec || 0), 0) / 60),
    };
  }

  function buildUnifiedPlayerProfile({ runs = [], expeditionRuns = [], trainingRecords = [], glicko = null, achievementsCount = 0, skillModel = null }) {
    return {
      participation: computeParticipationXpAndLevel(runs, { expeditionRuns, trainingRecords }),
      competitiveRating: glicko || { rating: 1500, rd: 350, placementDone: false, note: "Unranked" },
      skillDimensions: skillModel || null,
      achievements: { unlocked: Number(achievementsCount || 0) },
      modeMastery: computeModeMastery(runs),
      weeklyReport: generatePeriodicReport(runs, 7),
      monthlyReport: generatePeriodicReport(runs, 30),
      strictSeparationGuarantee: true,
    };
  }

  const api = {
    MASTERY_TIERS,
    computeParticipationXpAndLevel,
    computeModeMastery,
    generatePeriodicReport,
    buildUnifiedPlayerProfile,
  };

  root.Game2048GrowthV3 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
