// Use only the disposable migrationcheck database. No Meta app or live Graph calls.
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHmac } from "node:crypto";
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.protocol, "postgresql:");
assert.equal(url.host, "127.0.0.1:55349");
assert.equal(url.username, "review");
assert.equal(url.pathname, "/migrationcheck");
assert.ok(
  [...url.searchParams.keys()].every((k) => ["pool_timeout", "connection_limit"].includes(k)),
);
delete process.env.VERCEL_ENV;
const secret = randomBytes(32).toString("hex");
Object.assign(process.env, {
  TIEGUI_META_INBOX_ENABLED: "true",
  TIEGUI_META_INBOX_APP_SECRET: secret,
  TIEGUI_META_INBOX_VERIFY_TOKEN: randomBytes(24).toString("hex"),
});
globalThis.fetch = async () => {
  throw Error("External calls disabled in local inbox test");
};
const { prisma: db } = await import("../lib/prisma.ts");
const { receiveMetaInboxEvent } = await import("../lib/meta-inbox-webhook.ts");
const {
  configureMetaAccount: configure,
  ingestMetaMessages,
  readMetaInbox: read,
  markMetaRead: mark,
  listMetaAccounts: list,
  metaInboxSummary,
} = await import("../lib/meta-inbox-store.ts");
const t = performance.now();
try {
  const create = async () => {
    const { id: orgId } = await db.organization.create({
      data: {
        name: "Synthetic inbox " + randomUUID(),
        package: "PORTAL_ONLY",
        messagingLaunchMode: "NO_SMS",
      },
    });
    const user = async (role) =>
      db.user.create({
        data: {
          email: randomUUID() + "@example.test",
          orgId,
          role: "CLIENT",
          organizationMemberships: { create: { organizationId: orgId, role } },
        },
        select: { id: true, orgId: true },
      });
    return {
      orgId,
      owner: await user("OWNER"),
      admin: await user("ADMIN"),
      worker: await user("WORKER"),
      reader: await user("READ_ONLY"),
    };
  };
  const a = await create(),
    b = await create();
  const hq = await db.user.create({
    data: { email: randomUUID() + "@example.test", role: "INTERNAL" },
  });
  const staff = { id: hq.id, orgId: a.orgId };
  const accountId = "11" + BigInt("0x" + randomBytes(7).toString("hex")).toString();
  const accountB = accountId + "8";
  const link = {
    action: "link",
    authorized: true,
    channel: "FACEBOOK",
    accountId,
    label: "Cascade",
    expectedLinkedAt: null,
  };
  assert.equal(await configure(a.owner, link), false);
  assert.equal(await configure(staff, { ...link, authorized: false }), false);
  assert.equal(await configure(staff, link), true);
  assert.equal(await configure({ ...staff, orgId: b.orgId }, link), false);
  assert.equal(
    await configure({ ...staff, orgId: b.orgId }, { ...link, accountId: accountB }),
    true,
  );
  assert.equal(await configure(staff, { ...link, channel: "INSTAGRAM" }), true);
  const now = Date.now() + 1000;
  const event = (id, mid = "one", text = "Patio", more = {}, offset = 0) => ({
    id,
    messaging: [
      {
        sender: { id: "984431" },
        recipient: { id },
        timestamp: now + offset,
        message: { mid, text, ...more },
      },
    ],
  });
  async function dispatch(entry, object = "page", key = secret) {
    const body = JSON.stringify({ object, entry });
    const digest = createHmac("sha256", key).update(body).digest("hex");
    const request = new Request("https://example.test/api/webhooks/meta/inbox", {
      method: "POST",
      body,
      headers: { "X-Hub-Signature-256": "sha256=" + digest },
    });
    const response = await receiveMetaInboxEvent(request, ingestMetaMessages);
    return response.status;
  }
  assert.equal(await dispatch([event(accountId)], "page", "wrong"), 403);
  assert.equal(
    await dispatch([event("404"), event(accountId, "old", "Expired", {}, -360000)]),
    200,
  );
  assert.equal((await read(a.owner)).threads.length, 0);
  const mixed = [event(accountId), event(accountB, "one", "Private to B")];
  assert.deepEqual(
    await Promise.all(Array.from({ length: 8 }, () => dispatch(mixed))),
    Array(8).fill(200),
  );
  const main = await read(a.owner);
  assert.equal(main.unread, 1);
  assert.equal(main.threads.length, 1);
  assert.equal(main.threads[0].preview, "Patio");
  assert.equal((await read(b.owner)).threads[0].preview, "Private to B");
  const { id: threadId, version } = main.threads[0];
  for (const actor of [a.reader, a.worker, staff, { id: b.owner.id, orgId: a.orgId }]) {
    assert.equal(await read(actor, { threadId }), null);
    assert.equal(await mark(actor, threadId, version), false);
  }
  assert.equal((await read(b.owner, { threadId })).selected, null);
  assert.equal(await mark(b.owner, threadId, version), false);
  assert.equal(await dispatch([event(accountId, "one", "Pavers")], "instagram"), 200);
  assert.equal((await read(a.owner, { channel: "INSTAGRAM" })).threads.length, 1);
  assert.equal(await dispatch([event(accountId, "two", "Late reply", {}, 3000)]), 200);
  assert.equal(await mark(a.admin, threadId, version), false);
  const current = await read(a.admin, { threadId });
  assert.deepEqual(
    current.messages.map((m) => m.body),
    ["Patio", "Late reply"],
  );
  assert.equal(await mark(a.admin, threadId, current.selected.version), true);
  assert.equal((await metaInboxSummary(a.owner)).unread, 1);
  const echo = event(accountId, "echo", "We can visit", { is_echo: true }, 500);
  const e = echo.messaging[0];
  [e.sender, e.recipient] = [e.recipient, e.sender];
  assert.equal(await dispatch([echo]), 200);
  assert.equal((await read(a.admin, { threadId })).selected.preview, "Late reply");
  assert.equal((await metaInboxSummary(a.owner)).unread, 1);
  assert.equal(await dispatch([event(accountId, "two", "", { is_deleted: true })]), 200);
  assert.equal(await dispatch([event(accountId, "two", "Late reply")]), 200);
  assert.equal((await read(a.owner, { threadId })).messages.at(-1).body, "");
  const tomb = event(accountId, "gone", "", { is_deleted: true });
  delete tomb.messaging[0].timestamp;
  await dispatch([tomb]);
  await dispatch([event(accountId, "gone", "Must never appear")]);
  assert.equal(
    await db.metaInboxMessage.count({ where: { orgId: a.orgId, body: "Must never appear" } }),
    0,
  );
  const account = (await list(staff)).find((x) => x.channel === "FACEBOOK");
  const disconnect = {
    ...link,
    action: "disconnect",
    expectedLinkedAt: account.linkedAt.toISOString(),
  };
  assert.equal(await configure(staff, disconnect), true);
  assert.equal(
    await configure({ ...staff, orgId: b.orgId }, { ...disconnect, action: "link" }),
    false,
  );
  await dispatch([event(accountId, "disabled", "No longer linked")]);
  assert.equal((await read(a.owner, { threadId })).selected, null);
  assert.equal(
    await db.metaInboxMessage.count({ where: { orgId: a.orgId, body: "No longer linked" } }),
    0,
  );
  assert.equal(await configure(staff, { ...disconnect, action: "link" }), true);
  assert.equal(await configure(staff, disconnect), false);
  assert.equal(
    await db.metaInboxAccountAction.count({ where: { orgId: a.orgId, accountKey: account.id } }),
    3,
  );
  for (const model of ["message", "lead", "smsConsent", "smsDispatchQueue", "customer"]) {
    assert.equal(await db[model].count({ where: { orgId: { in: [a.orgId, b.orgId] } } }), 0);
  }
  console.log(
    "PASS: verified Meta delivery, two tenants, two channels, eight overlapping duplicate batches, stale reads, app roles, echo, deletion, disconnect, no CRM records or texting side effects.",
    Math.round(performance.now() - t),
    "ms",
  );
} finally {
  await db.$disconnect();
}
