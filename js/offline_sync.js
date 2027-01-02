/* 2048 Arena — Offline Mutation Queue & Cloud Save Conflict Comparator
 * - Persists offline mutations in IndexedDB `offline_queue` store (with Idempotency-Key & accountKey)
 * - Safely flushes queued saves/challenges/campaign updates when connectivity resumes
 * - Preserves queue on HTTP 401/403 (authRequired: true) instead of discarding user data
 * - Single-flight mutex, exponential backoff, Retry-After support & account isolation
 * - Provides visual side-by-side Local vs Cloud conflict comparison (Keep Local / Use Cloud / Keep Both)
 */
(function (root) {
  "use strict";

  const ACCOUNT_KEY_STORAGE = "game2048_offline_account_v1";
  const DEFAULT_MAX_ATTEMPTS = 8;
  let _activeAccount = "";
  let _flushingPromise = null;

  function store() { return root.Game2048Storage || null; }

  function normAccountKey(k) {
    return String(k || "").trim().toLowerCase().slice(0, 48);
  }

  function getActiveAccount() {
    if (_activeAccount) return _activeAccount;
    try {
      const saved = root.localStorage && root.localStorage.getItem(ACCOUNT_KEY_STORAGE);
      if (saved) {
        _activeAccount = normAccountKey(saved);
        return _activeAccount;
      }
    } catch {}
    return "";
  }

  function setActiveAccount(accountKey) {
    _activeAccount = normAccountKey(accountKey);
    try {
      if (root.localStorage) {
        if (_activeAccount) root.localStorage.setItem(ACCOUNT_KEY_STORAGE, _activeAccount);
        else root.localStorage.removeItem(ACCOUNT_KEY_STORAGE);
      }
    } catch {}
    return _activeAccount;
  }

  function makeIdemKey(prefix = "mut") {
    try {
      if (root.crypto && typeof root.crypto.randomUUID === "function") {
        return `${prefix}_${root.crypto.randomUUID()}`;
      }
    } catch {}
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }

  async function enqueueMutation(endpoint, body, opts = {}) {
    const st = store();
    const acct = normAccountKey(opts.accountKey != null ? opts.accountKey : getActiveAccount());
    const rec = {
      id: makeIdemKey("oq"),
      endpoint: String(endpoint || ""),
      method: String(opts.method || "POST"),
      body: body || {},
      accountKey: acct,
      idempotencyKey: String(opts.idempotencyKey || makeIdemKey("idem")),
      createdAt: Date.now(),
      nextRetryAt: 0,
      attempts: 0,
      status: "pending",
      lastError: "",
      kind: String(opts.kind || "sync"),
    };
    if (!rec.endpoint.startsWith("/api/")) throw new Error("Offline queue only accepts /api/ endpoints");
    if (st && typeof st.idbPut === "function") {
      await st.idbPut("offline_queue", rec);
    }
    return rec;
  }

  async function listQueue(accountKey) {
    const st = store();
    if (!st || typeof st.idbGetAll !== "function") return [];
    const all = await st.idbGetAll("offline_queue");
    const filterAcct = accountKey !== undefined ? normAccountKey(accountKey) : null;
    return all
      .filter((item) => {
        if (filterAcct === null) return true;
        return normAccountKey(item.accountKey) === filterAcct;
      })
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }

  async function removeQueueItem(id) {
    const st = store();
    if (st && typeof st.idbDelete === "function") await st.idbDelete("offline_queue", id);
  }

  async function clearQueue(accountKey) {
    const items = await listQueue(accountKey);
    for (const item of items) {
      await removeQueueItem(item.id);
    }
    return items.length;
  }

  function parseRetryAfterMs(res) {
    try {
      const hdr = res && res.headers && (typeof res.headers.get === "function"
        ? res.headers.get("Retry-After")
        : (res.headers["Retry-After"] || res.headers["retry-after"]));
      if (!hdr) return 0;
      const secs = Number(hdr);
      if (Number.isFinite(secs) && secs > 0) return Math.min(secs * 1000, 300000);
      const dateMs = Date.parse(String(hdr));
      if (Number.isFinite(dateMs) && dateMs > Date.now()) return Math.min(dateMs - Date.now(), 300000);
    } catch {}
    return 0;
  }

  async function _runFlush(fetchFn, opts = {}) {
    if (typeof fetchFn !== "function") {
      return { flushed: 0, failed: 0, conflicts: 0, authRequired: false, skipped: 0, remaining: 0 };
    }
    const maxAttempts = Math.max(1, Number(opts.maxAttempts || DEFAULT_MAX_ATTEMPTS));
    const now = Number(opts.now || Date.now());
    const activeAcct = opts.accountKey !== undefined ? normAccountKey(opts.accountKey) : getActiveAccount();
    const items = await listQueue();
    let flushed = 0, failed = 0, conflicts = 0, skipped = 0, authRequired = false;

    for (const item of items) {
      const itemAcct = normAccountKey(item.accountKey);
      // Account isolation: never replay Account A's mutations while Account B is active
      if (activeAcct && itemAcct && itemAcct !== activeAcct) {
        skipped++;
        continue;
      }
      if (item.status === "conflict" || item.status === "dead_letter") {
        skipped++;
        continue;
      }
      if (!opts.ignoreBackoff && item.nextRetryAt && item.nextRetryAt > now) {
        skipped++;
        continue;
      }

      try {
        const baseHeaders = {
          "Content-Type": "application/json",
          "Idempotency-Key": item.idempotencyKey,
        };
        const authHdrs = (root.ArenaBridge && typeof root.ArenaBridge.getAuthHeaders === "function")
          ? root.ArenaBridge.getAuthHeaders(baseHeaders)
          : baseHeaders;
        const res = await fetchFn(item.endpoint, {
          method: item.method || "POST",
          headers: authHdrs,
          body: JSON.stringify(item.body || {}),
        });

        if (res && res.status >= 200 && res.status < 300) {
          await removeQueueItem(item.id);
          flushed++;
        } else if (res && (res.status === 401 || res.status === 403)) {
          // CRITICAL: Never delete queued user mutations on expired/missing auth!
          // Pause queue so user can sign in again and flush safely.
          authRequired = true;
          item.status = "auth_required";
          item.lastError = `HTTP ${res.status} Auth Required — sign in to sync`;
          if (store()) await store().idbPut("offline_queue", item);
          break;
        } else if (res && res.status === 409) {
          conflicts++;
          item.status = "conflict";
          item.attempts = (item.attempts || 0) + 1;
          item.lastError = "HTTP 409 Conflict — requires user resolution";
          if (store()) await store().idbPut("offline_queue", item);
        } else if (res && res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 408) {
          // Permanent client validation rejection (400/404/422) — drop cleanly so queue never deadlocks
          await removeQueueItem(item.id);
          failed++;
        } else {
          item.attempts = (item.attempts || 0) + 1;
          const retryMs = parseRetryAfterMs(res) || Math.min(300000, 1000 * Math.pow(2, Math.min(item.attempts, 8)));
          item.nextRetryAt = now + retryMs;
          item.status = item.attempts >= maxAttempts ? "dead_letter" : "pending";
          item.lastError = `HTTP ${res ? res.status : 0}`;
          if (store()) await store().idbPut("offline_queue", item);
          failed++;
        }
      } catch (err) {
        item.attempts = (item.attempts || 0) + 1;
        const retryMs = Math.min(300000, 1000 * Math.pow(2, Math.min(item.attempts, 8)));
        item.nextRetryAt = now + retryMs;
        item.status = item.attempts >= maxAttempts ? "dead_letter" : "pending";
        item.lastError = String(err && err.message ? err.message : err);
        if (store()) await store().idbPut("offline_queue", item);
        failed++;
      }
    }
    const rem = (await listQueue()).length;
    return { flushed, failed, conflicts, authRequired, skipped, remaining: rem };
  }

  async function flushQueue(fetchFn, opts = {}) {
    if (_flushingPromise) return _flushingPromise;
    _flushingPromise = _runFlush(fetchFn, opts).finally(() => {
      _flushingPromise = null;
    });
    return _flushingPromise;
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
      return `<div dir="ltr" style="display:grid;grid-template-columns:repeat(${n},1fr);gap:3px;padding:4px;border-radius:8px;background:var(--board-bg);">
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
    getActiveAccount,
    setActiveAccount,
    enqueueMutation,
    listQueue,
    removeQueueItem,
    clearQueue,
    flushQueue,
    compareSnapshots,
    renderConflictModalHtml,
  };

  root.Game2048OfflineSync = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : self));
