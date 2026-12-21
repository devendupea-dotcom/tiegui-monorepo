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

function outbox(fetch, network = { onLine: true }) {
  const storage = new Map();
  const api = {};
  const idb = {
    createStore: () => storage,
    get: async (key, store) => store.get(key),
    update: async (key, change, store) => store.set(key, change(store.get(key))),
  };
  runInNewContext(outputText, {
    exports: api, crypto, fetch, AbortSignal, navigator: network,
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

function offlineRoutes(session) {
  class AppApiError extends Error {
    constructor(message, status) { super(message); this.status = status; }
  }
  const scope = { findUnique({ where }) { return { id: where.id, orgId: where.id }; } };
  function checkAccess(_actor, orgId) {
    if (session.denied === orgId) throw new AppApiError("Forbidden", 403);
  }
  const deps = {
    AppApiError, NextResponse: Response, prisma: { lead: scope, job: scope },
    requireAppApiActor: () => {
      if (!session.actor) throw new AppApiError("Sign in", 401);
      return { id: session.actor };
    },
    normalizeClientMutationIdempotencyKey: value => value,
    assertCanMutateLeadJob: ({ actor, orgId }) => checkAccess(actor, orgId),
    assertOrgWriteAccess: checkAccess,
    saveJobNote: ({ leadId }) => { session.writes.push(leadId); return { ok: true }; },
    updateDispatchJob: ({ jobId }) => { session.writes.push(jobId); return { id: jobId }; },
    capturePortalError() {},
  };
  function route(path) {
    const code = readFileSync(new URL("../app/api/" + path + "/route.ts", import.meta.url), "utf8");
    const exports = {};
    runInNewContext(ts.transpileModule(code, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
    }).outputText, { exports, require: () => deps });
    return exports;
  }
  const { POST } = route("jobs/[jobId]/notes");
  const { PATCH } = route("dispatch/jobs/[jobId]");
  return async (path, options) => {
    session.sent.push(options.headers["x-idempotency-key"]);
    const jobId = path.split("/jobs/")[1].split("/")[0];
    const handle = options.method === "POST" ? POST : PATCH;
    return handle(new Request("https://example.test" + path, options), { params: Promise.resolve({ jobId }) });
  };
}

test("a denied note or status stays pending without blocking other jobs or polling the denied item", async () => {
  const session = { actor: "a", denied: "job-1", writes: [], sent: [] };
  const queue = outbox(offlineRoutes(session));
  const first = await queue.enqueueOfflineMutation("a", { ...note, body: { body: "Gate locked" } });
  const status = { ...note, action: "updateJobStatus", method: "PATCH",
    endpoint: "/api/dispatch/jobs/job-1", body: { status: "active" } };
  const second = await queue.enqueueOfflineMutation("a", status);
  const other = await queue.enqueueOfflineMutation("a", { ...note, jobId: "job-2",
    endpoint: "/api/jobs/job-2/notes", body: { body: "Gate open" } });
  const result = await queue.replayOfflineOutbox("a");
  assert.equal(result.failed, 2);
  assert.equal(result.remaining, 2);
  assert.equal(result.processed, 1);
  assert.deepEqual(session.writes, ["job-2"]);
  assert.equal((await queue.getPendingJobNotes("a", "job-1")).failed, true);
  await queue.replayOfflineOutbox("a");
  assert.deepEqual(session.sent, [first.idempotencyKey, second.idempotencyKey, other.idempotencyKey]);
  session.denied = null;
  await queue.replayOfflineOutbox("a", undefined, "job-1");
  assert.equal(session.sent.at(-1), first.idempotencyKey);
  assert.equal(await queue.getOfflineOutboxCount("a"), 1);
  const replacement = await queue.enqueueOfflineMutation("a", { ...status, body: { status: "finished" } });
  await queue.replayOfflineOutbox("a");
  assert.equal(session.sent.at(-1), replacement.idempotencyKey);
  assert.equal(await queue.getOfflineOutboxCount("a"), 0);
});

test("a wrong or expired session halts automatic replay until the owner returns", async () => {
  for (const actor of ["b", null]) {
    for (const first of [
      { ...note, body: { body: "Gate locked" } },
      { ...note, action: "updateJobStatus", method: "PATCH", endpoint: "/api/dispatch/jobs/job-1" },
    ]) {
      const session = { actor, writes: [], sent: [] };
      const queue = outbox(offlineRoutes(session));
      await queue.enqueueOfflineMutation("a", first);
      await queue.enqueueOfflineMutation("a", { ...note, jobId: "job-2",
        endpoint: "/api/jobs/job-2/notes", body: { body: "Gate open" } });
      const stale = new AbortController().signal;
      await queue.replayOfflineOutbox("a", stale);
      await queue.replayOfflineOutbox("a", stale);
      assert.equal(session.sent.length, 1);
      assert.deepEqual(session.writes, []);
      assert.equal(await queue.getOfflineOutboxCount("a"), 2);
      session.actor = "a";
      await queue.replayOfflineOutbox("a", new AbortController().signal);
      assert.deepEqual(session.writes, ["job-1", "job-2"]);
      assert.equal(await queue.getOfflineOutboxCount("a"), 0);
    }
  }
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

test("a note survives a lost acknowledgement, retries and an overlapping reconnect with one receipt", async () => {
  const attempts = [], committed = new Set();
  const queue = outbox(async (endpoint, request) => {
    const token = request.headers["x-idempotency-key"];
    assert.equal(request.headers["x-offline-user-id"], "owner");
    assert.equal(endpoint, "/api/jobs/lead-a/notes");
    assert.equal(JSON.parse(request.body).body, "Measure the fence");
    assert.equal(queue.storage.get("queue:owner")[0].idempotencyKey, token, "durable before first POST");
    committed.add(token);
    attempts.push(token);
    if (attempts.length === 1) throw new Error("Lost response after commit");
    return Response.json({ ok: true });
  });
  const draft = queue.newJobNote("owner", "lead-a", "  Measure the fence  ");
  assert.equal(await queue.submitJobNote(draft, true), "queued");
  assert.equal((await queue.getPendingJobNotes("owner", "lead-a")).count, 1);
  await Promise.all([queue.replayOfflineOutbox("owner"), queue.replayOfflineOutbox("owner")]);
  assert.equal(attempts.length, 3);
  assert.equal(committed.size, 1);
  assert.ok(attempts.every(key => key === draft.key));
  assert.equal(await queue.getOfflineOutboxCount("owner"), 0);
});

test("manual retries reuse the original note key while identical new notes stay separate", async () => {
  const attempts = [];
  const queue = outbox(async (_endpoint, request) => {
    attempts.push(request.headers["x-idempotency-key"]);
    if (attempts.length === 1) return new Response("response truncated");
    if (attempts.length === 2) return Response.json({ ok: false }, { status: 409 });
    return Response.json({ ok: true });
  });
  const draft = () => queue.newJobNote("owner", "lead-a", "Picked up materials");
  const one = draft();
  assert.equal(await queue.submitJobNote(one, false), "unconfirmed");
  assert.equal(await queue.submitJobNote(one, false), "unconfirmed");
  assert.equal(await queue.submitJobNote(one, false), "saved");
  const two = draft();
  assert.equal(await queue.submitJobNote(two, false), "saved");
  assert.notEqual(one.key, two.key);
  assert.deepEqual(attempts, [one.key, one.key, one.key, two.key]);
  assert.equal(queue.storage.size, 0, "offline mode disabled");
});

test("sync now sends only this job's notes and never posts an offline change before reconnect", async () => {
  const network = { onLine: false };
  const posts = [];
  const queue = outbox(async (endpoint, request) => {
    posts.push([endpoint, request.headers["x-idempotency-key"]]);
    return Response.json({ ok: true });
  }, network);
  const draft = queue.newJobNote("a", "lead-a", "First note");
  assert.equal(await queue.submitJobNote(draft, true), "queued");
  assert.equal(await queue.submitJobNote(draft, true), "queued");
  await queue.submitJobNote(queue.newJobNote("a", "lead-b", "Second note"), true);
  await queue.enqueueOfflineMutation("a", {
    ...note, action: "updateJobStatus", method: "PATCH", jobId: "lead-a", endpoint: "/api/dispatch/jobs/lead-a",
  });
  assert.equal(posts.length, 0);
  assert.equal(await queue.getOfflineOutboxCount("a"), 3);
  network.onLine = true;
  const result = await queue.replayOfflineOutbox("a", undefined, "lead-a");
  assert.equal(result.remaining, 2);
  assert.deepEqual(posts, [["/api/jobs/lead-a/notes", draft.key]]);
  assert.equal((await queue.getPendingJobNotes("a", "lead-a")).count, 0);
});

test("rejected notes keep a manual draft instead of retrying unauthorized writes", async () => {
  const queue = outbox(async () => Response.json({ ok: false }, { status: 403 }));
  const draft = queue.newJobNote("owner", "lead-a", "North gate");
  assert.equal(await queue.submitJobNote(draft, true), "rejected");
  assert.equal(await queue.getOfflineOutboxCount("owner"), 0);
  assert.equal(await queue.submitJobNote({ ...draft, userId: "" }, true), "rejected");
  assert.equal(await queue.submitJobNote({ ...draft, body: "x".repeat(4001) }, true), "rejected");
});

test("temporary failure stays queued and exposes failed status until replay succeeds", async () => {
  let working = false;
  const queue = outbox(async () => working
    ? Response.json({ ok: true })
    : Response.json({ ok: false }, { status: 503 }));
  const draft = queue.newJobNote("owner", "lead-a", "Fence lock");
  assert.equal(await queue.submitJobNote(draft, true), "queued");
  await queue.replayOfflineOutbox("owner");
  assert.equal((await queue.getPendingJobNotes("owner", "lead-a")).failed, true);
  working = true;
  await queue.replayOfflineOutbox("owner");
  assert.equal((await queue.getPendingJobNotes("owner", "lead-a")).count, 0);
});
