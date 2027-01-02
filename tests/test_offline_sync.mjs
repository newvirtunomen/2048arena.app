#!/usr/bin/env node
/**
 * 2048 Arena — Offline Sync, Account Isolation & Conflict Comparator Tests
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

// Mock in-memory IndexedDB adapter matching Game2048Storage API
const memStore = new Map();
globalThis.Game2048Storage = {
  async idbPut(storeName, rec) {
    if (!memStore.has(storeName)) memStore.set(storeName, new Map());
    memStore.get(storeName).set(rec.id, structuredClone(rec));
  },
  async idbGetAll(storeName) {
    if (!memStore.has(storeName)) return [];
    return Array.from(memStore.get(storeName).values()).map((x) => structuredClone(x));
  },
  async idbDelete(storeName, id) {
    if (memStore.has(storeName)) memStore.get(storeName).delete(id);
  },
};

const sync = require("../js/offline_sync.js");

async function main() {
  // 1. 401/403 must NOT delete queued mutations and must return authRequired: true
  sync.setActiveAccount("alice");
  await sync.enqueueMutation("/api/saves/cloud", { slots: [{ score: 1024 }] }, { kind: "cloud_save" });
  const r401 = await sync.flushQueue(async () => ({ status: 401 }));
  assert.equal(r401.authRequired, true, "401 must signal authRequired");
  assert.equal(r401.flushed, 0);
  assert.equal(r401.remaining, 1, "401 must preserve queued mutation (zero data loss)");
  const qAfter401 = await sync.listQueue("alice");
  assert.equal(qAfter401.length, 1);
  assert.equal(qAfter401[0].status, "auth_required");

  // 2. Account isolation: switching to bob must skip alice's queued mutations
  sync.setActiveAccount("bob");
  let calledEndpoints = [];
  const rBob = await sync.flushQueue(async (url) => {
    calledEndpoints.push(url);
    return { status: 200 };
  });
  assert.equal(calledEndpoints.length, 0, "Account B must never replay Account A's queue");
  assert.equal(rBob.skipped, 1);
  assert.equal(rBob.remaining, 1);

  // 3. Switching back to alice flushes cleanly on 200
  sync.setActiveAccount("alice");
  const rOk = await sync.flushQueue(async (url) => {
    calledEndpoints.push(url);
    return { status: 200 };
  });
  assert.equal(rOk.flushed, 1);
  assert.equal(rOk.remaining, 0);

  // 4. Single-flight mutex prevents duplicate concurrent submissions
  await sync.enqueueMutation("/api/saves/cloud", { slots: [{ score: 2048 }] });
  let callCount = 0;
  const slowFetch = async () => {
    callCount++;
    await new Promise((r) => setTimeout(r, 40));
    return { status: 200 };
  };
  const [f1, f2] = await Promise.all([sync.flushQueue(slowFetch), sync.flushQueue(slowFetch)]);
  assert.equal(callCount, 1, "Concurrent flushQueue must be single-flight");
  assert.equal(f1.flushed, 1);
  assert.equal(f2.flushed, 1);

  // 5. 409 conflict preserves item as conflict; 429 respects Retry-After
  await sync.enqueueMutation("/api/saves/cloud", { slots: [{ score: 4096 }] });
  const r409 = await sync.flushQueue(async () => ({ status: 409 }));
  assert.equal(r409.conflicts, 1);
  assert.equal(r409.remaining, 1);
  await sync.clearQueue("alice");

  await sync.enqueueMutation("/api/saves/cloud", { slots: [{ score: 8192 }] });
  const r429 = await sync.flushQueue(async () => ({ status: 429, headers: { "Retry-After": "60" } }), { now: 100000 });
  assert.equal(r429.failed, 1);
  const q429 = await sync.listQueue("alice");
  assert.equal(q429[0].nextRetryAt, 160000, "Retry-After 60s must delay nextRetryAt by 60000ms");
  await sync.clearQueue();

  // 6. compareSnapshots & renderConflictModalHtml (dir="ltr" isolated)
  const diff = sync.compareSnapshots(
    { score: 12000, maxTile: 1024, moves: 420, updatedAt: 2000, matrix: [[2, 4], [8, 16]] },
    { score: 9000, maxTile: 512, moves: 310, updatedAt: 1500, matrix: [[2, 2], [4, 8]] }
  );
  assert.equal(diff.recommended, "local");
  assert.equal(diff.scoreDelta, 3000);
  const html = sync.renderConflictModalHtml(diff);
  assert.ok(html.includes('dir="ltr"'), "Mini conflict board must enforce dir=\"ltr\" for RTL safety");

  console.log("test_offline_sync.mjs: ALL PASS");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
