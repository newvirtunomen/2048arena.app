/* 2048 Arena v4.0.0 — Analytics 4.0: Personal Strategy Research Workbench (Sec 11)
 * Filterable by mode, ruleVersion, category (strictly isolating manual/assist/AI/sandbox) & date range.
 * Every report explicitly includes sampleSize, dataRange & uncertainty/CI95 indicators + CSV/JSON export.
 */
(function (root) {
  "use strict";

  function quantile(sorted, q) {
    if (!sorted.length) return 0;
    const pos = (sorted.length - 1) * q;
    const lo = Math.floor(pos), hi = Math.ceil(pos);
    return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
  }

  function meanCI95(vals) {
    if (!vals.length) return { mean: 0, std: 0, ci95Low: 0, ci95High: 0 };
    const n = vals.length;
    const mean = vals.reduce((a, b) => a + b, 0) / n;
    const v = n > 1 ? vals.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (n - 1) : 0;
    const std = Math.sqrt(v);
    const half = n > 1 ? 1.96 * (std / Math.sqrt(n)) : 0;
    return {
      mean: Math.round(mean),
      std: Math.round(std),
      ci95Low: Math.max(0, Math.round(mean - half)),
      ci95High: Math.round(mean + half),
    };
  }

  function filterRuns(runs = [], filter = {}) {
    return (Array.isArray(runs) ? runs : []).filter((r) => {
      if (!r || typeof r !== "object") return false;
      if (filter.mode && filter.mode !== "all" && r.mode !== filter.mode) return false;
      if (filter.ruleVersion && filter.ruleVersion !== "all" && String(r.ruleVersion || "3.0") !== String(filter.ruleVersion)) return false;
      if (filter.category && filter.category !== "all" && (r.category || "casual") !== filter.category) return false;
      if (filter.excludeAssistAndSandbox && (r.assistUsed || r.category === "assist" || r.category === "ai_lab" || r.mode === "sandbox")) return false;
      const ts = Number(r.ts || r.createdAt || 0);
      if (filter.startTs && ts < Number(filter.startTs)) return false;
      if (filter.endTs && ts > Number(filter.endTs)) return false;
      return true;
    });
  }

  function buildStrategyResearchProfile(runs = [], filter = {}) {
    const subset = filterRuns(runs, filter).sort((a, b) => Number(a.ts || 0) - Number(b.ts || 0));
    const n = subset.length;
    const scores = subset.map((r) => Number(r.score || 0)).sort((a, b) => a - b);
    const scoreStats = meanCI95(scores);

    const quantiles = {
      p10: Math.round(quantile(scores, 0.1)),
      p25: Math.round(quantile(scores, 0.25)),
      p50: Math.round(quantile(scores, 0.5)),
      p75: Math.round(quantile(scores, 0.75)),
      p90: Math.round(quantile(scores, 0.9)),
    };

    // Skill growth trend: compare first half vs second half mean score
    const halfIdx = Math.floor(n / 2);
    const earlyMean = halfIdx > 0 ? subset.slice(0, halfIdx).reduce((a, r) => a + Number(r.score || 0), 0) / halfIdx : 0;
    const recentMean = (n - halfIdx) > 0 ? subset.slice(halfIdx).reduce((a, r) => a + Number(r.score || 0), 0) / (n - halfIdx) : 0;

    // Mode breakdown, error types, build preferences, skill usage, state transitions
    const byMode = {};
    const errorCounts = {};
    const buildPrefs = {};
    const tacticsSkills = {};
    const stateTransitions = { safe_to_warn: 0, warn_to_crit: 0, crit_to_safe: 0 };
    let aiAgreeSum = 0, aiAgreeCnt = 0;
    let preTrainSum = 0, preTrainCnt = 0, postTrainSum = 0, postTrainCnt = 0;

    for (const r of subset) {
      const m = r.mode || "normal";
      if (!byMode[m]) byMode[m] = { games: 0, scoreSum: 0, bestScore: 0, bestTile: 0 };
      byMode[m].games++;
      byMode[m].scoreSum += Number(r.score || 0);
      byMode[m].bestScore = Math.max(byMode[m].bestScore, Number(r.score || 0));
      byMode[m].bestTile = Math.max(byMode[m].bestTile, Number(r.maxTile || 2));

      if (r.primaryError) errorCounts[r.primaryError] = (errorCounts[r.primaryError] || 0) + 1;
      if (r.archetype) buildPrefs[r.archetype] = (buildPrefs[r.archetype] || 0) + 1;
      for (const sid of r.skillsUsed || []) tacticsSkills[sid] = (tacticsSkills[sid] || 0) + 1;
      if (r.transitions) {
        stateTransitions.safe_to_warn += Number(r.transitions.safe_to_warn || 0);
        stateTransitions.warn_to_crit += Number(r.transitions.warn_to_crit || 0);
        stateTransitions.crit_to_safe += Number(r.transitions.crit_to_safe || 0);
      }
      if (typeof r.aiAgreementRate === "number") { aiAgreeSum += r.aiAgreementRate; aiAgreeCnt++; }
      if (filter.trainingCutoffTs) {
        if (Number(r.ts || 0) < Number(filter.trainingCutoffTs)) { preTrainSum += Number(r.score || 0); preTrainCnt++; }
        else { postTrainSum += Number(r.score || 0); postTrainCnt++; }
      }
    }

    const modeDistribution = Object.entries(byMode).map(([mode, s]) => ({
      mode,
      games: s.games,
      avgScore: Math.round(s.scoreSum / s.games),
      bestScore: s.bestScore,
      bestTile: s.bestTile,
    }));

    const minTs = n ? Number(subset[0].ts || 0) : 0;
    const maxTs = n ? Number(subset[n - 1].ts || 0) : 0;
    const crossRuleAdaptability = modeDistribution.length >= 2
      ? Number((modeDistribution.filter((m) => m.bestTile >= 128).length / modeDistribution.length).toFixed(2))
      : null;

    return {
      sampleSize: n,
      uncertaintyLevel: n < 10 ? "low_sample_high_uncertainty" : (n < 30 ? "moderate_uncertainty" : "standard_95ci"),
      uncertaintyNote: n < 10
        ? `Small sample (n=${n} < 10): treat averages and trends as preliminary descriptive snapshots only.`
        : `95% CI computed across n=${n} filtered runs.`,
      dataRange: {
        filterApplied: Object.assign({ mode: "all", ruleVersion: "all", category: "all" }, filter),
        firstRunTs: minTs,
        lastRunTs: maxTs,
      },
      scoreStats,
      quantiles,
      growthTrend: {
        earlyAvgScore: Math.round(earlyMean),
        recentAvgScore: Math.round(recentMean),
        delta: Math.round(recentMean - earlyMean),
      },
      modeDistribution,
      crossRuleAdaptability,
      errorTaxonomy: errorCounts,
      stateTransitions,
      buildPreferences: buildPrefs,
      tacticsSkillUsage: tacticsSkills,
      humanVsAiAgreementAvg: aiAgreeCnt ? Number((aiAgreeSum / aiAgreeCnt).toFixed(3)) : null,
      preVsPostTraining: (preTrainCnt && postTrainCnt)
        ? { preAvg: Math.round(preTrainSum / preTrainCnt), postAvg: Math.round(postTrainSum / postTrainCnt), delta: Math.round(postTrainSum / postTrainCnt - preTrainSum / preTrainCnt), preN: preTrainCnt, postN: postTrainCnt }
        : null,
    };
  }

  function exportAnalyticsCsv(runs = [], filter = {}) {
    const subset = filterRuns(runs, filter);
    const header = "id,ts,mode,ruleVersion,category,score,maxTile,moves,assistUsed,archetype,primaryError";
    const lines = subset.map((r) => [
      JSON.stringify(String(r.id || "")),
      Number(r.ts || 0),
      JSON.stringify(String(r.mode || "normal")),
      JSON.stringify(String(r.ruleVersion || "4.0")),
      JSON.stringify(String(r.category || "casual")),
      Number(r.score || 0),
      Number(r.maxTile || 2),
      Number(r.moves || 0),
      r.assistUsed ? 1 : 0,
      JSON.stringify(String(r.archetype || "")),
      JSON.stringify(String(r.primaryError || "")),
    ].join(","));
    return [header, ...lines].join("\n");
  }

  function exportAnalyticsJson(runs = [], filter = {}) {
    const profile = buildStrategyResearchProfile(runs, filter);
    return JSON.stringify({ exportedAt: new Date().toISOString(), profile, runs: filterRuns(runs, filter) }, null, 2);
  }

  const api = {
    filterRuns,
    buildStrategyResearchProfile,
    exportAnalyticsCsv,
    exportAnalyticsJson,
  };

  root.Game2048AnalyticsV4 = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
