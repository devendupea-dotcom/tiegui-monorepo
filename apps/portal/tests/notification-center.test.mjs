import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { AppApiError } from "../lib/app-api-error.ts";
import { hashToken } from "../lib/tokens.ts";

// Exercise the server modules with isolated substitutes for all I/O.
function load(file, deps) {
  const source = readFileSync(new URL("../" + file + ".ts", import.meta.url), "utf8");
  const exports = {};
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(outputText, {
    exports, require: () => deps, process: { env: {} }, URL, Response, Date,
  });
  return exports;
}

const orgId = "test-org";
const actor = { id: "me", internalUser: false, accessibleOrgs: [
  { orgId, effectiveOrgRole: "ADMIN" },
  { orgId: "other", effectiveOrgRole: "WORKER" },
] };
const key = hashToken("test-notification");
const event = { orgId, kind: "message", eventId: "inbound-id", actorUserId: "sender" };

test("event, access snapshot and dispatch commit together, without replaying duplicate webhooks", async () => {
  const saved = new Set(), recipients = [], jobs = [];
  const tx = {
    workspaceNotification: {
      createMany({ data: [input], skipDuplicates }) {
        assert.equal(skipDuplicates, true);
        assert.equal(Object.keys(input).sort().join(), "eventId,id,kind,orgId");
        if (saved.has(input.id)) return { count: 0 };
        saved.add(input.id);
        return { count: 1 };
      },
    },
    user: { findMany({ where, select }) {
      assert.equal(where.id.not, "sender");
      assert.equal(where.mustChangePassword, false);
      assert.equal(Object.keys(select).join(), "id");
      assert.equal(where.OR[1].organizationMemberships.some.organizationId, orgId);
      assert.equal(where.OR[2].organizationMemberships.none.organizationId, orgId);
      assert.equal(where.OR[2].agencyMemberships.some.agency.status, "ACTIVE");
      return [{ id: "me" }, { id: "another-admin" }];
    } },
    notificationRecipient: { createMany({ data }) { recipients.push(...data); } },
    notificationDispatch: { create({ data }) { jobs.push(data); } },
  };
  let enabled = true;
  const { recordWorkspaceNotification } = load("lib/notification-store", {
    hashToken, pushConfig: () => enabled ? {} : null,
  });
  const id = await recordWorkspaceNotification(event, tx);
  assert.match(id, /^[a-f0-9]{64}$/);
  assert.equal(await recordWorkspaceNotification(event, tx), null);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].notificationId, id);
  assert.equal(recipients.length, 2);
  enabled = false;
  assert.equal(await recordWorkspaceNotification({ ...event, eventId: "second" }, tx), null);
  assert.equal(recipients.length, 4, "history still recorded without push credentials");
  assert.equal(jobs.length, 1);
});

test("read receipts and pagination are bound to both current permissions and the original recipient", async () => {
  const calls = [];
  const prisma = {
    notificationRecipient: {
      findFirst({ where }) {
        calls.push(where);
        return where.notificationId === key ? { notification: { sequence: 17n } } : null;
      },
      updateMany({ where }) { calls.push(where); },
      count({ where }) { calls.push(where); return 25; },
      findMany({ where, take }) {
        calls.push(where);
        assert.equal(take, 21);
        return Array.from({ length: take }, (_, i) => ({
          notification: {
            id: hashToken(String(i)), kind: "lead", createdAt: new Date(), org: { name: "Test Org" },
            eventId: "private", sequence: BigInt(i),
          }, readAt: null,
        }));
      },
    },
    $transaction: queries => Promise.all(queries),
  };
  const center = load("lib/notification-center", { prisma, AppApiError });
  const page = await center.listNotifications(actor, key);
  assert.equal(page.items.length, 20);
  assert.equal(page.unreadCount, 25);
  assert.equal(page.nextCursor, page.items.at(-1).id);
  assert.equal(calls.at(-1).notification.sequence.lt, 17n);
  assert.doesNotMatch(JSON.stringify(page), /eventId|private|sequence/);
  assert.equal((await center.listNotifications(actor, null, true)).items.length, 0);
  await center.markNotificationsRead(actor, key, true);
  assert.equal(calls.at(-1).notification.sequence.lte, 17n);
  assert.equal(calls.at(-1).readAt, null);
  await center.markNotificationsRead(actor, key, false);
  assert.equal(calls.at(-1).notification.id, key);
  for (const where of calls) {
    assert.equal(where.userId, actor.id);
    assert.equal(where.notification.orgId.in.join(), orgId);
    assert.ok(where.notification.createdAt.gte instanceof Date);
  }
  await assert.rejects(center.markNotificationsRead(actor, key.replace(/./g, "b"), true), { status: 404 });
  await assert.rejects(center.listNotifications({ ...actor, accessibleOrgs: [] }, null), { status: 403 });
  await assert.rejects(center.findNotification(actor, "//example.test"), { status: 400 });
});

test("read API accepts only same-origin unambiguous requests under the signed-in account", async () => {
  const updates = [];
  const { POST } = load("app/api/notifications/route", {
    AppApiError, requireAppApiActor: async () => actor, normalizeEnvValue: () => null,
    isNotificationId: id => id === key,
    markNotificationsRead: (...args) => updates.push(args),
  });
  const origin = "https://example.test";
  const post = (body, extra = {}) => {
    const req = new Request(origin + "/api/notifications", {
      method: "POST", headers: { origin, "content-type": "application/json", ...extra },
      body: JSON.stringify(body),
    });
    req.nextUrl = new URL(req.url);
    return POST(req);
  };
  assert.equal((await post({ id: key }, { origin: "https://other.example.test" })).status, 403);
  assert.equal((await post({ id: key }, { "X-Notification-Viewer": "stale" })).status, 403);
  assert.equal((await post({ id: key, userId: "another-admin" })).status, 400);
  assert.equal((await post({ all: true })).status, 400);
  assert.equal((await post({ id: key, through: key, all: true })).status, 400);
  assert.equal(updates.length, 0);
  assert.equal((await post({ id: key })).status, 200);
  assert.equal((await post({ through: key, all: true })).status, 200);
  assert.deepEqual(updates, [[actor, key, false], [actor, key, true]]);
});

test("a failed recipient or dispatch write aborts the source mutation, a lost callback cannot erase the job", async () => {
  for (const kind of ["lead", "message", "booking"]) {
    const committed = [];
    const { recordWorkspaceNotification } = load("lib/notification-store", { hashToken, pushConfig: () => ({}) });
    const { scheduleWorkspacePush } = load("lib/workspace-push", {
      validPushWorkspace: () => true, recordWorkspaceNotification,
      after: () => { throw Error("No callback context"); },
    });
    async function sourceMutation(failAt) {
      const staged = ["business record"];
      const write = name => {
        if (failAt === name) throw Error("Simulated database interruption");
        staged.push(name);
        return { count: 1 };
      };
      await scheduleWorkspacePush({ ...event, kind }, {
        workspaceNotification: { createMany: () => write("alert") },
        user: { findMany: () => [{ id: "recipient" }] },
        notificationRecipient: { createMany: () => write("recipient") },
        notificationDispatch: { create: () => write("dispatch") },
      });
      committed.push(...staged);
    }
    for (const stage of ["alert", "recipient", "dispatch"]) {
      await assert.rejects(sourceMutation(stage), /database interruption/);
      assert.deepEqual(committed, []);
    }
    await sourceMutation();
    assert.deepEqual(committed, ["business record", "alert", "recipient", "dispatch"]);
  }
});
