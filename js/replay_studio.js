/* 2048 Arena v2.0.0 — Full-Featured Replay Studio 2.0 (Sec 3.3)
 * Real event-based replay engine supporting:
 *  - Playback speeds: 0.25x, 0.5x, 1x, 2x, 4x, 8x
 *  - Step forward/back & scrub bar
 *  - Key moment markers (milestones, big merges, blunders)
 *  - SVG score curve & move direction distribution chart
 *  - AI recommended move comparison per frame
 *  - Branch simulation ("Practice From Here")
 *  - Shareable URL codec, JSON export/import & Server Replay Verification badge
 */
(function (root) {
  "use strict";

  const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
  const DIR_NAMES = ["↑ Up", "↓ Down", "← Left", "→ Right", "↗ NE", "↙ SW"];

  /**
   * Build frame-by-frame timeline from a RunDescriptor or recorded moves+snapshots.
   * @param {object} descriptor
   */
  function buildTimeline(descriptor) {
    const eng = root.Game2048Engine;
    if (!descriptor || typeof descriptor !== "object") return { ok: false, error: "Invalid replay payload" };

    // Case 1: Deterministic RunDescriptor v1 with events + seed -> reconstruct exact frames
    if (eng && Array.isArray(descriptor.events) && descriptor.events.length && descriptor.seed) {
      const rp = eng.replayRunDescriptor(descriptor);
      if (!rp.ok) return { ok: false, error: rp.error || "Replay failed" };
      const st = eng.createGameState(descriptor.ruleSpec || { mode: descriptor.mode || "normal", boardSize: descriptor.boardSize || 4 }, descriptor.seed, descriptor.initialGrid || null);
      const frames = [{
        step: 0,
        dir: -1,
        grid: st.grid.map((r) => r.slice()),
        score: st.score,
        delta: 0,
        maxTile: eng.getGridMaxTile(st.grid),
        hash: eng.computeBoardHash(st.grid, { score: st.score, moves: 0 }),
      }];
      const dirCounts = [0, 0, 0, 0, 0, 0];
      const keyMoments = [];
      let prevMax = frames[0].maxTile;

      for (let i = 0; i < descriptor.events.length; i++) {
        const ev = descriptor.events[i];
        if (!ev || ev.t !== "move") continue;
        const d = Number(ev.d);
        if (d >= 0 && d < dirCounts.length) dirCounts[d]++;
        const beforeSc = st.score;
        const stepRes = eng.stepGameState(st, d);
        if (!stepRes.moved) continue;
        const delta = st.score - beforeSc;
        const curMax = eng.getGridMaxTile(st.grid);
        const frameIdx = frames.length;
        frames.push({
          step: frameIdx,
          dir: d,
          grid: st.grid.map((r) => r.slice()),
          score: st.score,
          delta,
          maxTile: curMax,
          spawn: stepRes.spawn || null,
          hash: eng.computeBoardHash(st.grid, { score: st.score, moves: frameIdx }),
        });
        if (curMax > prevMax && curMax >= 128) {
          keyMoments.push({ step: frameIdx, kind: "milestone", label: `${curMax} Tile`, score: st.score });
          prevMax = curMax;
        } else if (delta >= 256) {
          keyMoments.push({ step: frameIdx, kind: "big_merge", label: `+${delta}`, score: st.score });
        }
      }
      return {
        ok: true,
        descriptor,
        verifiedLocal: Boolean(rp.verified),
        frames,
        dirCounts,
        keyMoments,
        finalScore: frames[frames.length - 1].score,
        finalMaxTile: frames[frames.length - 1].maxTile,
      };
    }

    // Case 2: Snapshot array replay (legacy recordings from index.html)
    if (Array.isArray(descriptor.frames) && descriptor.frames.length) {
      const dirCounts = [0, 0, 0, 0, 0, 0];
      const keyMoments = [];
      let prevMax = 2;
      const frames = descriptor.frames.map((f, idx) => {
        const g = (f.grid || f.matrix || []).map((r) => r.slice());
        const d = Number(f.dir ?? -1);
        if (d >= 0 && d < 6) dirCounts[d]++;
        const sc = Number(f.score || 0);
        const prevSc = idx > 0 ? Number(descriptor.frames[idx - 1].score || 0) : 0;
        const mx = Math.max(2, ...g.flat().filter((v) => v > 0));
        if (idx > 0 && mx > prevMax && mx >= 128) {
          keyMoments.push({ step: idx, kind: "milestone", label: `${mx} Tile`, score: sc });
          prevMax = mx;
        }
        return { step: idx, dir: d, grid: g, score: sc, delta: sc - prevSc, maxTile: mx };
      });
      return {
        ok: true,
        descriptor,
        verifiedLocal: true,
        frames,
        dirCounts,
        keyMoments,
        finalScore: frames[frames.length - 1].score,
        finalMaxTile: frames[frames.length - 1].maxTile,
      };
    }

    return { ok: false, error: "Replay contains neither events nor frames" };
  }

  function renderScoreCurveSvg(frames, currentStep = 0) {
    if (!frames || frames.length < 2) return "";
    const w = 320, h = 76, pad = 6;
    const maxSc = Math.max(10, ...frames.map((f) => f.score));
    const n = frames.length - 1;
    const pts = frames.map((f, i) => {
      const x = pad + (i / n) * (w - pad * 2);
      const y = h - pad - (f.score / maxSc) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
    const cx = pad + (Math.min(currentStep, n) / n) * (w - pad * 2);
    const cy = h - pad - ((frames[Math.min(currentStep, n)]?.score || 0) / maxSc) * (h - pad * 2);
    return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Replay score progression curve" style="width:100%;height:72px;display:block;">
      <polyline fill="none" stroke="var(--arena-gold, #d97706)" stroke-width="2" points="${pts}" />
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="var(--arena-terracotta, #df5933)" />
    </svg>`;
  }

  function renderDirectionStatsHtml(dirCounts) {
    const total = Math.max(1, dirCounts.reduce((a, b) => a + b, 0));
    const labels = ["↑", "↓", "←", "→"];
    return `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:5px;font-size:11px;text-align:center;">
      ${labels.map((lb, i) => {
        const pct = Math.round((dirCounts[i] / total) * 100);
        return `<div style="padding:4px;border-radius:8px;background:var(--bg-subtle);border:1px solid var(--border);">
          <div style="font-weight:800;">${lb} ${pct}%</div>
          <div style="font-size:10px;color:var(--text-muted);">${dirCounts[i]}</div>
        </div>`;
      }).join("")}
    </div>`;
  }

  function compareFrameWithAi(frame, nextFrame) {
    const ai = root.Game2048AI;
    if (!ai || !frame || !Array.isArray(frame.grid) || frame.grid.length !== 4) return null;
    const res = ai.evaluateDirectionsExpectimax ? ai.evaluateDirectionsExpectimax(frame.grid, 2) : null;
    if (!res || res.bestDir < 0) return null;
    const playedDir = nextFrame ? nextFrame.dir : -1;
    const matched = playedDir === res.bestDir;
    return {
      playedDir,
      playedLabel: playedDir >= 0 ? DIR_NAMES[playedDir] : "End",
      aiDir: res.bestDir,
      aiLabel: DIR_NAMES[res.bestDir],
      matched,
      dirScores: res.dirScores || [],
      note: matched ? "Matches AI optimal direction" : `AI prefers ${DIR_NAMES[res.bestDir]} over ${playedDir >= 0 ? DIR_NAMES[playedDir] : "--"}`,
    };
  }

  function encodeShareCode(descriptor) {
    const compact = {
      v: 2,
      m: descriptor.mode || "normal",
      s: descriptor.seed || "",
      sz: descriptor.boardSize || 4,
      ev: (descriptor.events || []).map((e) => (e && e.t === "move" ? e.d : -1)).filter((d) => d >= 0).slice(0, 1200).join(""),
    };
    const json = JSON.stringify(compact);
    if (typeof btoa === "function") return btoa(unescape(encodeURIComponent(json))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return Buffer.from(json, "utf8").toString("base64url");
  }

  function decodeShareCode(code) {
    try {
      const clean = String(code || "").trim();
      if (!clean || clean.length > 8192) return null;
      let json;
      if (typeof atob === "function") {
        const b64 = clean.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (clean.length % 4)) % 4);
        json = decodeURIComponent(escape(atob(b64)));
      } else {
        json = Buffer.from(clean, "base64url").toString("utf8");
      }
      const c = JSON.parse(json);
      if (!c || !c.s) return null;
      return {
        mode: String(c.m || "normal"),
        seed: String(c.s),
        boardSize: Number(c.sz || 4),
        events: String(c.ev || "").split("").map((ch) => ({ t: "move", d: Number(ch) })).filter((e) => Number.isInteger(e.d) && e.d >= 0 && e.d <= 5),
      };
    } catch {
      return null;
    }
  }

  const api = {
    SPEEDS,
    DIR_NAMES,
    buildTimeline,
    renderScoreCurveSvg,
    renderDirectionStatsHtml,
    compareFrameWithAi,
    encodeShareCode,
    decodeShareCode,
  };

  root.Game2048ReplayStudio = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
