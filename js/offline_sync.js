/* 2048 Arena v2.0.0 — Offline Mutation Queue & Cloud Save Conflict Comparator (Sec 12 & 16)
 * - Persists offline mutations in IndexedDB `offline_queue` store (with Idempotency-Key)
 * - Safely flushes queued saves/challenges/campaign updates when connectivity resumes
 * - Provides visual side-by-side Local vs Cloud conflict comparison (Keep Local / Use Cloud / Keep Both)
 */
(function (root) {
  "use strict";

  function store() { return root.Game2048Storage || null; }

  function makeIdemKey(prefix = "mut") {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  async function enqueueMutation(endpoint, body, opts = {}) {
    const st = store();
    const rec = {
      id: makeIdemKey("oq"),
      endpoint: String(endpoint || ""),
      method: String(opts.method || "POST"),
      body: body || {},
      idempotencyKey: String(opts.idempotencyKey || makeIdemKey("idem")),
      createdAt: Date.now(),
      attempts: 0,
      lastError: "",
      kind: String(opts.kind || "sync"),
    };
    if (!rec.endpoint.startsWith("/api/")) throw new Error("Offline queue only accepts /api/ endpoints");
    if (st && typeof st.idbPut === "function") {
      await st.idbPut("offline_queue", rec);
    }
    return rec;
  }

  async function listQueue() {
    const st = store();
    if (!st || typeof st.idbGetAll !== "function") return [];
    const all = await st.idbGetAll("offline_queue");
    return all.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  async function removeQueueItem(id) {
    const st = store();
    if (st && typeof st.idbDelete === "function") await st.idbDelete("offline_queue", id);
  }

  async function flushQueue(fetchFn) {
    if (typeof fetchFn !== "function") return { flushed: 0, failed: 0, remaining: 0 };
    const items = await listQueue();
    let flushed = 0, failed = 0, conflicts = 0;
    for (const item of items) {
      try {
        const authHdrs = (root.ArenaBridge && typeof root.ArenaBridge.getAuthHeaders === "function")
          ? root.ArenaBridge.getAuthHeaders({ "Content-Type": "application/json", "Idempotency-Key": item.idempotencyKey })
          : { "Content-Type": "application/json", "Idempotency-Key": item.idempotencyKey };
        const res = await fetchFn(item.endpoint, {
          method: item.method || "POST",
          headers: authHdrs,
          body: JSON.stringify(item.body || {}),
        });
        if (res && res.status >= 200 && res.status < 300) {
          await removeQueueItem(item.id);
          flushed++;
        } else if (res && res.status === 409) {
          conflicts++;
          item.attempts = (item.attempts || 0) + 1;
          item.lastError = "HTTP 409 Conflict — requires user resolution";
          if (store()) await store().idbPut("offline_queue", item);
        } else if (res && res.status >= 400 && res.status < 500 && res.status !== 429) {
          // Permanent client validation rejection — drop cleanly so queue never deadlocks
          await removeQueueItem(item.id);
          failed++;
        } else {
          item.attempts = (item.attempts || 0) + 1;
          item.lastError = `HTTP ${res ? res.status : 0}`;
          if (store()) await store().idbPut("offline_queue", item);
          failed++;
        }
      } catch (err) {
        item.attempts = (item.attempts || 0) + 1;
        item.lastError = String(err && err.message ? err.message : err);
        if (store()) await store().idbPut("offline_queue", item);
        failed++;
      }
    }
    const rem = (await listQueue()).length;
    return { flushed, failed, conflicts, remaining: rem };
  }

  /**
   * Compute structured diff between a local save snapshot and cloud save snapshot.
   */
  function compareSnapshots(localSnap, cloudSnap) {
    const norm = (s) => {
      if (!s || typeof s !== "object") return { score: 0, maxTile: 2, moves: 0, updatedAt: 0, mode: "normal", size: 4, matrix: [] };
      const mat = Array.isArray(s.matrix) ? s.matrix : (Array.isArray(s.grid) ? s.grid : []);
      const maxT = Number(s.maxTile || Math.max(2, ...mat.flat().filter((v) => v > 0)));
      return {
        score: Number(s.score || 0),
        maxTile: maxT,
        moves: Number(s.moves || 0),
        updatedAt: Number(s.updatedAt || 0),
        mode: String(s.gameMode || s.mode || "normal"),
        size: mat.length || Number(s.boardSize || 4),
        matrix: mat,
      };
    };
    const loc = norm(localSnap);
    const cld = norm(cloudSnap);
    const scoreDelta = loc.score - cld.score;
    const movesDelta = loc.moves - cld.moves;
    const tileDelta = loc.maxTile - cld.maxTile;
    const newer = loc.updatedAt >= cld.updatedAt ? "local" : "cloud";
    const higherProgress = loc.score > cld.score ? "local" : (cld.score > loc.score ? "cloud" : newer);
    return {
      local: loc,
      cloud: cld,
      scoreDelta,
      movesDelta,
      tileDelta,
      newer,
      recommended: higherProgress,
    };
  }

  function renderConflictModalHtml(diff) {
    const miniBoard = (mat) => {
      if (!Array.isArray(mat) || !mat.length) return `<div style="font-size:11px;color:var(--text-muted);">--</div>`;
      const n = mat.length;
      return `<div style="display:grid;grid-template-columns:repeat(${n},1fr);gap:3px;padding:4px;border-radius:8px;background:var(--board-bg);">
        ${mat.flat().map((v) => `<div style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;border-radius:4px;font-size:10px;font-weight:800;background:${v ? "var(--bg-surface)" : "rgba(255,255,255,0.22)"};color:var(--text-strong);">${v > 0 ? v : ""}</div>`).join("")}
      </div>`;
    };
    const sideCard = (title, s, isRec) => `<div style="flex:1;min-width:130px;padding:8px;border-radius:10px;background:var(--bg-subtle);border:1.5px solid ${isRec ? "var(--accent-ok)" : "var(--border)"};display:flex;flex-direction:column;gap:5px;">
      <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:800;">
        <span>${title}</span>${isRec ? `<span style="font-size:10px;color:var(--accent-ok);">★ Recommended</span>` : ""}
      </div>
      ${miniBoard(s.matrix)}
      <div style="font-size:11px;color:var(--text-muted);">Score: <strong>${s.score}</strong> · Max: <strong>${s.maxTile}</strong> · Moves: <strong>${s.moves}</strong></div>
    </div>`;
    return `<div style="display:flex;gap:8px;flex-wrap:wrap;">
      ${sideCard("Local Device", diff.local, diff.recommended === "local")}
      ${sideCard("Cloud Save", diff.cloud, diff.recommended === "cloud")}
    </div>`;
  }

  const api = {
    enqueueMutation,
    listQueue,
    removeQueueItem,
    flushQueue,
    compareSnapshots,
    renderConflictModalHtml,
  };

  root.Game2048OfflineSync = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
