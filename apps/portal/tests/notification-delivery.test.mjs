import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { accountVersion } from "../lib/auth-session.ts";
import { isValidCronSecret } from "../lib/cron-auth.ts";
import { canReceivePush, validPushWorkspace } from "../lib/push-policy.ts";
import { hashToken } from "../lib/tokens.ts";

const ts = createRequire(import.meta.url)("typescript");
const id = "a".repeat(64);
const orgId = "synthetic";
const modules = new Map();

function load(path, deps, globals = {}) {
  if (!modules.has(path)) {
    const source = readFileSync(new URL("../" + path, import.meta.url), "utf8");
    modules.set(path, ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText);
  }
  const exports = {};
  runInNewContext(modules.get(path), { exports, require: () => deps, ...globals });
  return exports;
}

// Use the real dispatcher, provider status handling, eligibility policy and
// session binding. Simulate clock, database, subscription store and transport.
function fixture() {
  let now = 1_800_000_000_000;
  class Clock extends Date {
    static now() { return now; }
    constructor(value = now) { super(value); }
  }
  const user = {
    id: "recipient", role: "CLIENT", email: "owner@example.test", passwordHash: "fixture", orgId,
    mustChangePassword: false, organizationMemberships: [{ role: "OWNER" }], agencyMemberships: [],
  };
  const notification = { kind: "booking", orgId, createdAt: new Clock() };
  const rows = new Map(), devices = new Map(), receipts = new Map(), sent = [], old = [];
  const state = { unread: true, enabled: true, failAcknowledgement: false };
  const callbacks = [];
  const addRow = row => rows.set(row.deviceId, {
    attempts: 0, nextAttemptAt: new Clock(), failedAt: null, failureCode: null,
    retryRequestedAt: null, leaseToken: null, ...row,
  });
  addRow({ notificationId: id, deviceId: "" });
  const matches = where => {
    const row = rows.get(where.deviceId);
    if (!row || row.notificationId !== where.notificationId ||
      (where.attempts !== undefined && row.attempts !== where.attempts) ||
      (where.leaseToken !== undefined && row.leaseToken !== where.leaseToken) ||
      (where.failedAt === null && row.failedAt !== null) ||
      (where.failedAt?.not === null && !row.failedAt) ||
      (where.failureCode && row.failureCode !== where.failureCode) ||
      (where.retryRequestedAt !== undefined && row.retryRequestedAt !== where.retryRequestedAt) ||
      (where.notification?.createdAt?.gt && notification.createdAt <= where.notification.createdAt.gt) ||
      (where.nextAttemptAt?.lte && row.nextAttemptAt > where.nextAttemptAt.lte) ||
      (where.nextAttemptAt?.gt && row.nextAttemptAt <= where.nextAttemptAt.gt)) return null;
    return row;
  };
  const prisma = {
    $transaction: async fn => fn(prisma),
    organization: { findUnique: async () => ({ agencyId: null }) },
    user: { findMany: async () => [user] },
    notificationRecipient: { findMany: async ({ where }) => state.unread && where.notificationId === id
      && where.readAt === null && where.userId.in.includes(user.id) ? [{ userId: user.id }] : [] },
    notificationDispatch: {
      findMany: async ({ where, take }) => Array.from(rows.values()).filter(row =>
        (!where.notificationId || row.notificationId === where.notificationId) &&
        (where.deviceId === undefined || row.deviceId === where.deviceId) &&
        row.failedAt === where.failedAt && row.nextAttemptAt <= where.nextAttemptAt.lte &&
        (!where.notification || notification.createdAt <= where.notification.createdAt.lte)
      ).slice(0, take).map(row => ({ ...row, notification })),
      createMany: async ({ data }) => data.forEach(addRow),
      updateMany: async ({ where, data }) => {
        const row = matches(where);
        if (!row) return { count: 0 };
        Object.assign(row, data, { attempts: row.attempts + (data.attempts?.increment ?? 0) });
        return { count: 1 };
      },
      deleteMany: async ({ where }) => {
        if (!matches(where)) return { count: 0 };
        if (state.failAcknowledgement && where.deviceId) throw Error("Lost database connection");
        rows.delete(where.deviceId);
        return { count: 1 };
      },
      findFirst: async ({ where }) => {
        const recipient = where.notification.recipients.some;
        return state.unread && recipient.userId === user.id && recipient.readAt === null && matches(where);
      },
    },
    workspaceNotification: {
      findMany: async ({ where, take }) => old.filter(row => row.createdAt < where.createdAt.lt).slice(0, take),
      deleteMany: async ({ where }) => {
        const count = where.id.in.length;
        old.splice(0, count);
        return { count };
      },
    },
  };
  function addDevice(name, responses = [], userId = user.id) {
    const device = {
      userId, login: name, accountVersion: accountVersion(user), revision: "active", locale: "en", orgIds: [orgId],
      subscription: { endpoint: name, keys: { auth: "auth", p256dh: "public" } }, responses,
    };
    devices.set(hashToken(name), device);
    return device;
  }
  const config = { prefix: "test:", redis: {
    mget: async (key, receipt) => [devices.get(key), receipts.get(receipt)],
    set: async (key, value) => receipts.set(key, value),
  } };
  const deps = {
    prisma, randomUUID, hashToken, validPushWorkspace, canReceivePush, after: callback => callbacks.push(callback),
    pushConfig: () => state.enabled ? config : null,
    parsePushSubscription: value => value, deviceKey: (_, key) => key,
    activeDevices: async () => [...devices.values()],
    isActiveDevice: async (_, key, device) => devices.get(key) === device && device.revision !== "signed-out",
    replaceDevice: async (_, key) => devices.delete(key),
    sendNotification: async ({ endpoint }, body, options) => {
      sent.push({ endpoint, body: JSON.parse(body), options });
      const statusCode = devices.get(hashToken(endpoint)).responses.shift();
      if (statusCode === "network") throw Error("connection reset");
      if (statusCode) throw { statusCode };
    },
  };
  Object.assign(deps, load("lib/push-delivery.ts", deps, { Date: Clock }));
  const { drainNotificationQueue, retryNotificationDispatch, canRetryNotificationDispatch } =
    load("lib/notification-delivery.ts", deps, { Date: Clock });
  return {
    drain: drainNotificationQueue, retry: retryNotificationDispatch,
    canRetry: deviceId => canRetryNotificationDispatch({ ...rows.get(deviceId), notification }),
    callbacks, addDevice, rows, user, state, sent, devices, notification, old, tick: ms => { now += ms; },
  };
}

test("overlapping workers claim once and retry only transient failures with the remaining lifetime", async () => {
  const f = fixture();
  f.addDevice("accepted");
  f.addDevice("busy", [429]);
  f.addDevice("network", ["network"]);
  f.addDevice("outage", [503]);
  f.addDevice("gone", [410]);
  f.addDevice("bad", [400]);
  f.addDevice("actor", [], "another-user");
  await Promise.all([f.drain(id), f.drain(id), f.drain()]);
  assert.equal(f.sent.length, 6);
  assert.equal(f.rows.size, 4);
  assert.equal(f.rows.get(hashToken("bad")).failureCode, "REJECTED");
  assert.equal(await f.retry(id, hashToken("bad")), false);
  assert.ok(!f.devices.has(hashToken("gone")));
  assert.equal(f.sent.filter(s => s.endpoint === "accepted").length, 1);
  assert.equal(f.sent[0].body.notificationId, id);
  assert.equal(f.sent[0].body.tag, id);
  assert.equal(f.sent[0].options.topic, id.slice(0, 32));
  assert.equal(f.sent[0].options.TTL, 900);
  f.tick(29_999);
  await f.drain();
  assert.equal(f.sent.length, 6);
  f.tick(270_001);
  await f.drain();
  assert.deepEqual(f.sent.slice(6).map(s => s.endpoint).sort(), ["busy", "network", "outage"]);
  assert.ok(f.sent.slice(6).every(s => s.options.TTL === 600));
  assert.equal(f.rows.size, 1);
  assert.ok(f.rows.get(hashToken("bad")).failedAt);
});

test("a pending device is reauthorized on every retry, including after read, logout or account changes", async () => {
  for (const change of [
    (f, d) => { d.orgIds = []; }, (f, d) => { d.login = "new"; }, (f, d) => { d.userId = "new"; },
    (f, d) => { d.subscription.keys.auth = "rotated"; }, (f, d) => { d.revision = "signed-out"; },
    f => { f.user.organizationMemberships[0].role = "WORKER"; }, f => { f.user.passwordHash = "rotated"; },
    f => { f.state.unread = false; }, f => { f.devices.clear(); },
  ]) {
    const f = fixture();
    const device = f.addDevice("retry", [500]);
    await f.drain(id);
    change(f, device);
    f.addDevice("late-opt-in");
    f.tick(300_000);
    await f.drain();
    assert.equal(f.sent.length, 1, String(change));
    assert.equal(f.rows.size, 0);
  }
});

test("an ordinary device refresh preserves a pending retry and uses the updated locale", async () => {
  const f = fixture();
  const device = f.addDevice("retry", [503]);
  await f.drain(id);
  Object.assign(device, { revision: "refreshed", locale: "es" });
  f.tick(300_000);
  await f.drain();
  assert.equal(f.sent[1].body.locale, "es");
});

test("accepted receipt prevents redelivery after SQL acknowledgement fails and the lease expires", async () => {
  const f = fixture();
  f.addDevice("ok");
  f.state.failAcknowledgement = true;
  await assert.rejects(f.drain(id), /acknowledgement/);
  f.state.failAcknowledgement = false;
  f.tick(89_999);
  await f.drain();
  assert.equal(f.rows.size, 1);
  f.tick(1);
  await f.drain();
  assert.equal(f.rows.size, 0);
  assert.equal(f.sent.length, 1);
});

test("expired, test and unconfigured work is never sent, history pruning is bounded and cron-only", async () => {
  const f = fixture();
  f.addDevice("device");
  f.state.enabled = false;
  await f.drain();
  assert.equal(f.rows.size, 1);
  f.state.enabled = true;
  f.tick(900_000);
  const now = f.notification.createdAt.getTime() + 900_000;
  for (let i = 0; i < 205; i++) f.old.push({ id: String(i), createdAt: new Date(now - 91 * 86_400_000) });
  f.old.push({ id: "recent", createdAt: new Date(now - 89 * 86_400_000) });
  await f.drain(id);
  assert.equal(f.old.length, 206);
  assert.equal(f.sent.length, 0);
  assert.equal(f.rows.size, 1);
  assert.equal(f.rows.get("").failureCode, "EXPIRED");
  assert.equal(await f.retry(id, ""), false);
  assert.equal((await f.drain()).pruned, 200);
  assert.equal((await f.drain()).pruned, 5);
  assert.equal(f.old[0].id, "recent");
  const other = fixture();
  other.notification.kind = "test";
  other.addDevice("device");
  await other.drain();
  assert.equal(other.sent.length, 0);
  await assert.rejects(other.drain(""), /Invalid notification/);
});

test("manual notification sweep requires cron auth and hides internal errors", async () => {
  let calls = 0;
  const env = { CRON_SECRET: "fixture-token" };
  const route = load("app/api/cron/notifications/route.ts", {
    isValidCronSecret, drainNotificationQueue: async () => {
      calls++;
      if (calls > 1) throw Error("private data");
      return { accepted: 1 };
    },
  }, { process: { env }, Response });
  const request = headers => new Request("https://local.invalid/api/cron/notifications", { headers });
  assert.equal((await route.GET(request({}))).status, 401);
  assert.equal((await route.POST(request({ authorization: "Bearer bad" }))).status, 401);
  assert.equal(calls, 0);
  const ok = await route.POST(request({ "x-cron-secret": env.CRON_SECRET }));
  assert.deepEqual(await ok.json(), { ok: true, accepted: 1 });
  const failed = await route.GET(request({ authorization: "Bearer fixture-token" }));
  assert.equal(failed.status, 500);
  assert.doesNotMatch(await failed.text(), /private data/);
  delete env.CRON_SECRET;
  assert.equal((await route.GET(request({ authorization: "Bearer fixture-token" }))).status, 401);
  assert.equal(calls, 2);
});

test("only transient failures can be requeued once, after backoff, with the original TTL", async () => {
  const f = fixture();
  const deviceId = hashToken("busy");
  f.addDevice("busy", [429, 503, 502, 503]);
  f.addDevice("ok");
  await f.drain(id);
  assert.equal(await f.retry(id, deviceId), false, "automatic retry still pending");
  for (let n = 0; n < 2; n++) {
    f.tick(300_000);
    await f.drain();
  }
  assert.equal(f.rows.get(deviceId).failureCode, "RETRY_EXHAUSTED");
  assert.equal(f.canRetry(deviceId), false);
  assert.equal(await f.retry(id, deviceId), false);
  f.tick(120_000);
  await f.drain();
  assert.equal(f.sent.length, 4, "no automatic attempts after exhaustion");
  assert.equal(f.canRetry(deviceId), true);
  assert.equal(await f.retry("bad-id", deviceId), false);
  assert.equal(await f.retry(id, "bad-device"), false);
  assert.equal(await f.retry("b".repeat(64), deviceId), false);
  f.state.enabled = false;
  assert.equal(await f.retry(id, deviceId), false);
  f.state.enabled = true;
  assert.deepEqual(await Promise.all([f.retry(id, deviceId), f.retry(id, deviceId)]), [true, false]);
  assert.equal(f.callbacks.length, 1);
  assert.equal(f.sent.length, 4, "no transport work in the operator request");
  await Promise.all([f.callbacks[0](), f.drain()]);
  assert.equal(f.sent.length, 5);
  assert.equal(f.sent.at(-1).endpoint, "busy");
  assert.equal(f.sent.at(-1).options.TTL, 180);
  assert.equal(f.rows.get(deviceId).failureCode, "RETRY_EXHAUSTED");
  f.tick(300_000);
  assert.equal(await f.retry(id, deviceId), false);
  assert.equal(f.canRetry(deviceId), false);
});

test("a manually requeued push still checks unread, expiry and ambiguous final leases", async () => {
  for (const outcome of ["read", "expired", "interrupted", "recovered"]) {
    const f = fixture();
    const deviceId = hashToken("phone");
    f.addDevice("phone", [503, 503, 503]);
    await f.drain(id);
    f.tick(30_000);
    await f.drain();
    f.tick(60_000);
    await f.drain();
    f.tick(120_000);
    const row = f.rows.get(deviceId);
    if (outcome === "expired") {
      f.tick(690_000);
      assert.equal(await f.retry(id, deviceId), false);
      assert.equal(f.canRetry(deviceId), false);
    } else if (outcome === "interrupted") {
      Object.assign(row, { failedAt: null, failureCode: null, leaseToken: "stale" });
      await f.drain();
      assert.equal(row.failureCode, "INTERRUPTED");
      assert.equal(await f.retry(id, deviceId), false);
    } else {
      if (outcome === "read") f.state.unread = false;
      assert.equal(await f.retry(id, deviceId), true);
      await f.drain(); // recover when the immediate callback never ran
      assert.equal(f.rows.size, 0);
    }
    assert.equal(f.sent.length, outcome === "recovered" ? 4 : 3, outcome);
  }
});

test("a lost response cannot become an operator replay even after later throttling", async () => {
  const f = fixture();
  f.addDevice("lost", ["network", 429, 503]);
  const deviceId = hashToken("lost");
  await f.drain(id);
  f.tick(30_000);
  await f.drain();
  f.tick(60_000);
  await f.drain();
  f.tick(120_000);
  assert.equal(f.sent.length, 3);
  assert.equal(f.rows.get(deviceId).failureCode, "INTERRUPTED");
  assert.equal(f.canRetry(deviceId), false);
  assert.equal(await f.retry(id, deviceId), false);
  assert.equal(f.callbacks.length, 0);
});
