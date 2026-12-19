import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../app/app/_lib/offline-outbox.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});

const note = {
  action: "appendJobNote",
  jobId: "job-1",
  method: "POST",
  endpoint: "/api/jobs/job-1/notes",
  body: { note: "Front gate" },
};

function outbox(fetch) {
  const storage = new Map();
  const api = {};
  const idb = {
    createStore: () => storage,
    get: async (key, store) => store.get(key),
    update: async (key, change, store) => store.set(key, change(store.get(key))),
  };
  runInNewContext(outputText, {
    exports: api, crypto, fetch, navigator: { onLine: true },
    require(name) {
      assert.equal(name, "idb-keyval");
      return idb;
    },
  });
  return { ...api, storage };
}

test("offline notes never cross accounts or claim records without an owner", async () => {
  const sent = [];
  const queue = outbox(async (endpoint, options) => {
    sent.push([endpoint, options.headers, options.redirect]);
    return Response.json({ ok: true });
  });
  const item = await queue.enqueueOfflineMutation("a", note);
  queue.storage.set("queue", [item]);
  await assert.rejects(queue.enqueueOfflineMutation(" ", note), /Sign in/);
  await assert.rejects(queue.enqueueOfflineMutation("a", { ...note, endpoint: "/api/account" }), /Unsupported/);
  await queue.replayOfflineOutbox("b");
  assert.equal(sent.length, 0);
  await queue.replayOfflineOutbox("a");
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], note.endpoint);
  assert.equal(sent[0][1]["x-offline-user-id"], "a");
  assert.equal(sent[0][1]["x-idempotency-key"], item.idempotencyKey);
  assert.equal(sent[0][2], "error");
  assert.equal(await queue.getOfflineOutboxCount("a"), 0);
  assert.equal(queue.storage.get("queue")[0], item);
});

test("a session change stops replay without discarding pending work", async () => {
  let sent = 0;
  const queue = outbox(async () => {
    sent++;
    return Response.json({ ok: false }, { status: 403 });
  });
  await queue.enqueueOfflineMutation("a", note);
  await queue.enqueueOfflineMutation("a", note);
  const result = await queue.replayOfflineOutbox("a");
  assert.equal(result.remaining, 2);
  assert.equal(sent, 1);
  await queue.replayOfflineOutbox("a", AbortSignal.abort());
  assert.equal(sent, 1);
});

test("a slow replay preserves new work and the newest replacement status", async () => {
  const status = { ...note, action: "updateJobStatus", method: "PATCH", endpoint: "/api/dispatch/jobs/job-1" };
  const queue = outbox(async () => {
    await queue.enqueueOfflineMutation("a", { ...status, body: { status: "finished" } });
    await queue.enqueueOfflineMutation("a", note);
    return Response.json({ ok: true });
  });
  await queue.enqueueOfflineMutation("a", { ...status, body: { status: "active" } });
  const result = await queue.replayOfflineOutbox("a");
  assert.equal(result.processed, 1);
  assert.equal(result.remaining, 2);
  assert.equal(queue.storage.get("queue:a")[0].body.status, "finished");
});
