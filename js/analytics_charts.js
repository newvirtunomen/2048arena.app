/* 2048 Arena v2.0.0 — Player Data Center 2.0 (Pure Accessible SVG Charts & Explainable Ability Profile, Sec 9)
 * Strictly isolates Manual / Ranked / Assist / AI / Sandbox records.
 * Every single metric is computed transparently from actual recorded runs — zero synthetic scores!
 */
(function (root) {
  "use strict";

  const TILE_MILESTONES = [256, 512, 1024, 2048, 4096, 8192];

  function medianOf(arr) {
    if (!arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
  }

  function computeFullDigest(runs = [], { category = "all", days = 0 } = {}) {
    const now = Date.now();
    const cutoff = days > 0 ? now - days * 86400 * 1000 : 0;
    const filtered = (Array.isArray(runs) ? runs : []).filter((r) => {
      if (cutoff && Number(r.ts || 0) < cutoff) return false;
      if (category === "manual") return !r.assistUsed && r.category !== "sandbox" && r.category !== "ai";
      if (category === "ranked") return r.category === "ranked" && !r.assistUsed;
      if (category === "assist") return Boolean(r.assistUsed || r.category === "assist");
      if (category === "sandbox") return r.category === "sandbox";
      if (category === "ai") return r.category === "ai";
      return true;
    }).sort((a, b) => (a.ts || 0) - (b.ts || 0));

    const n = filtered.length;
    if (!n) {
      return {
        totalGames: 0, bestScore: 0, avgScore: 0, medianScore: 0, maxTile: 2,
        totalDurationSec: 0, totalMoves: 0, avgMoveIntervalSec: 0,
        tileRates: TILE_MILESTONES.map((t) => ({ tile: t, count: 0, pct: 0 })),
        scoreSeries: [], histogram: [], modeBreakdown: [], recordTimeline: [],
        abilityMetrics: null,
      };
    }

    const scores = filtered.map((r) => Number(r.score || 0));
    const bestScore = Math.max(...scores);
    const avgScore = Math.round(scores.reduce((a, b) => a + b, 0) / n);
    const medianScore = medianOf(scores);
    const maxTile = Math.max(...filtered.map((r) => Number(r.maxTile || 2)));
    const totalDurationSec = filtered.reduce((a, r) => a + Number(r.durationSec || 0), 0);
    const totalMoves = filtered.reduce((a, r) => a + Number(r.moves || 0), 0);
    const avgMoveIntervalSec = totalMoves > 0 ? Number((totalDurationSec / totalMoves).toFixed(2)) : 0;

    const tileRates = TILE_MILESTONES.map((t) => {
      const cnt = filtered.filter((r) => Number(r.maxTile || 0) >= t).length;
      return { tile: t, count: cnt, pct: Math.round((cnt / n) * 100) };
    });

    // Score distribution histogram (6 buckets)
    const bucketMax = Math.max(2000, bestScore);
    const bucketStep = Math.max(500, Math.ceil(bucketMax / 6 / 500) * 500);
    const histogram = Array.from({ length: 6 }, (_, i) => {
      const lo = i * bucketStep;
      const hi = (i + 1) * bucketStep;
      const cnt = scores.filter((s) => s >= lo && (i === 5 ? s <= Math.max(hi, bestScore) : s < hi)).length;
      return { label: `${Math.round(lo / 1000)}k`, count: cnt };
    });

    // Mode breakdown
    const modeMap = new Map();
    for (const r of filtered) {
      const mk = String(r.mode || "normal");
      if (!modeMap.has(mk)) modeMap.set(mk, { mode: mk, games: 0, best: 0, sum: 0, maxTile: 2 });
      const e = modeMap.get(mk);
      e.games++;
      e.sum += Number(r.score || 0);
      if (Number(r.score || 0) > e.best) e.best = Number(r.score || 0);
      if (Number(r.maxTile || 0) > e.maxTile) e.maxTile = Number(r.maxTile || 0);
    }
    const modeBreakdown = [...modeMap.values()]
      .map((e) => ({ mode: e.mode, games: e.games, best: e.best, avg: Math.round(e.sum / e.games), maxTile: e.maxTile }))
      .sort((a, b) => b.games - a.games);

    // Personal Record Timeline (each time player set a new high score)
    const recordTimeline = [];
    let runningBest = -1;
    for (const r of filtered) {
      const sc = Number(r.score || 0);
      if (sc > runningBest) {
        runningBest = sc;
        recordTimeline.push({ ts: r.ts || 0, score: sc, maxTile: r.maxTile || 2, mode: r.mode || "normal" });
      }
    }

    // Explainable Strategy Ability Metrics (strictly formula-derived from real recorded fields)
    const cornerSamples = filtered.filter((r) => Number(r.cornerPct || 0) > 0);
    const monoSamples = filtered.filter((r) => Number(r.monoAvg || 0) > 0);
    const cornerDiscipline = cornerSamples.length
      ? Math.round(cornerSamples.reduce((a, r) => a + Number(r.cornerPct), 0) / cornerSamples.length)
      : null;
    const structureMono = monoSamples.length
      ? Math.round(monoSamples.reduce((a, r) => a + Number(r.monoAvg), 0) / monoSamples.length)
      : null;
    const totalMerges = filtered.reduce((a, r) => a + Number(r.merges || 0), 0);
    const mergeEfficiency = totalMoves > 0 ? Math.min(100, Math.round((totalMerges / totalMoves) * 100)) : null;
    const std = Math.sqrt(scores.reduce((a, s) => a + (s - avgScore) ** 2, 0) / n);
    const consistency = avgScore > 0 ? Math.max(0, Math.min(100, Math.round((1 - Math.min(1, std / avgScore)) * 100))) : null;
    const endurance = Math.min(100, Math.round((Math.log2(Math.max(2, maxTile)) / 13) * 100)); // 8192 = 100%

    return {
      totalGames: n,
      bestScore,
      avgScore,
      medianScore,
      maxTile,
      totalDurationSec,
      totalMoves,
      avgMoveIntervalSec,
      tileRates,
      scoreSeries: filtered.slice(-40).map((r) => ({ ts: r.ts || 0, score: Number(r.score || 0) })),
      histogram,
      modeBreakdown,
      recordTimeline: recordTimeline.slice(-12),
      abilityMetrics: {
        cornerDiscipline: { value: cornerDiscipline, formula: "Mean recorded corner anchor %" },
        structureMono: { value: structureMono, formula: "Mean board monotonicity %" },
        mergeEfficiency: { value: mergeEfficiency, formula: "Total merges / total moves × 100%" },
        consistency: { value: consistency, formula: "100% × (1 − StdDev / MeanScore)" },
        endurance: { value: endurance, formula: "log2(MaxTile) / log2(8192) × 100%" },
      },
    };
  }

  function renderTimeSeriesSvg(series) {
    if (!series || series.length < 2) return `<div class="share-tip">Play ≥2 runs to render score trend chart.</div>`;
    const w = 320, h = 92, pad = 10;
    const mx = Math.max(100, ...series.map((p) => p.score));
    const n = series.length - 1;
    const pts = series.map((p, i) => {
      const x = pad + (i / n) * (w - pad * 2);
      const y = h - pad - (p.score / mx) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Score time-series chart across ${series.length} recent games, peak ${mx}" style="width:100%;height:92px;display:block;">
      <line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}" stroke="var(--border)" stroke-width="1" />
      <polyline fill="none" stroke="var(--arena-gold, #d97706)" stroke-width="2.2" points="${pts}" />
      <text x="${pad}" y="12" font-size="9" fill="var(--text-muted)">Max: ${mx.toLocaleString()}</text>
    </svg>`;
  }

  function renderHistogramSvg(histogram) {
    if (!histogram || !histogram.length) return "";
    const w = 320, h = 84, pad = 14;
    const maxC = Math.max(1, ...histogram.map((b) => b.count));
    const bw = (w - pad * 2) / histogram.length;
    const bars = histogram.map((b, i) => {
      const bh = Math.max(2, (b.count / maxC) * (h - pad * 2 - 8));
      const x = pad + i * bw + 4;
      const y = h - pad - bh;
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 8).toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="var(--btn-bg)" />
        <text x="${(x + (bw - 8) / 2).toFixed(1)}" y="${h - 2}" text-anchor="middle" font-size="9" fill="var(--text-muted)">${b.label}</text>`;
    }).join("");
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Score distribution histogram across ${histogram.length} score ranges" style="width:100%;height:84px;display:block;">${bars}</svg>`;
  }

  function renderTileRatesHtml(tileRates) {
    return `<div style="display:flex;flex-direction:column;gap:4px;">
      ${(tileRates || []).map((t) =>
        `<div style="display:grid;grid-template-columns:46px 1fr 56px;align-items:center;gap:6px;font-size:11px;">
          <strong>${t.tile}</strong>
          <div style="height:8px;border-radius:99px;background:var(--bg-subtle);overflow:hidden;"><div style="width:${t.pct}%;height:100%;background:var(--arena-gold,#d97706);"></div></div>
          <span style="text-align:right;color:var(--text-muted);">${t.pct}% (${t.count})</span>
        </div>`
      ).join("")}
    </div>`;
  }

  function exportRunsCsv(runs = []) {
    const header = "ts,mode,size,category,assistUsed,score,maxTile,moves,merges,durationSec,cornerPct,monoAvg,seed\n";
    const body = (runs || []).map((r) =>
      [r.ts || 0, r.mode || "", r.size || 4, r.category || "", r.assistUsed ? 1 : 0, r.score || 0, r.maxTile || 2, r.moves || 0, r.merges || 0, r.durationSec || 0, r.cornerPct || 0, r.monoAvg || 0, `"${String(r.seed || "").replace(/"/g, '""')}"`].join(",")
    ).join("\n");
    return header + body;
  }

  const api = {
    TILE_MILESTONES,
    computeFullDigest,
    renderTimeSeriesSvg,
    renderHistogramSvg,
    renderTileRatesHtml,
    exportRunsCsv,
  };

  root.Game2048Analytics = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
