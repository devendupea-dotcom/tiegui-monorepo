// Run with node --import tsx scripts/test-meta-replies-local.mjs against the
// disposable migrationcheck DB. Only the HTTP boundary is faked. No Meta I/O.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

const url = new URL(process.env.DATABASE_URL);
assert.equal(url.protocol, "postgresql:");
assert.equal(url.host, "127.0.0.1:55349");
assert.equal(url.username, "review");
assert.equal(url.pathname, "/migrationcheck");
assert.ok(
  [...url.searchParams].every(
    ([key, value]) => ["pool_timeout", "connection_limit"].includes(key) && /^\d+$/.test(value),
  ),
);

// Install the closed transport before enabling any provider configuration or
// importing application code. Unknown requests also fail the test if the
// adapter catches the exception and reports an uncertain result.
const requests = [];
const unexpected = [];
let nextRequest;
globalThis.fetch = async (url, options) => {
  const handler = nextRequest;
  nextRequest = undefined;
  requests.push({ url, options });
  if (!handler) {
    unexpected.push(requests.length);
    throw Error("Unexpected HTTP attempt");
  }
  return handler();
};
Object.assign(process.env, {
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  VERCEL_TARGET_ENV: "production",
  DIRECT_URL: url.href,
  TIEGUI_META_INBOX_ENABLED: "true",
  TIEGUI_META_INBOX_APP_SECRET: "dummy-inbox-secret-" + randomUUID(),
  TIEGUI_META_INBOX_VERIFY_TOKEN: "dummy-verification-" + randomUUID(),
  TIEGUI_META_REPLY_ENABLED: "true",
  TIEGUI_META_GRAPH_VERSION: "v23.0",
  TIEGUI_META_REPLY_ACCOUNTS: "[]",
});
const { prisma: db } = await import("../lib/prisma.ts");
const { parseMetaMessages } = await import("../lib/meta-inbox-webhook.ts");
const {
  configureMetaAccount: configure,
  ingestMetaMessages,
  listMetaAccounts,
  readMetaInbox: read,
} = await import("../lib/meta-inbox-store.ts");
const { submitMetaReply: submit } = await import("../lib/meta-reply-store.ts");

const organizations = [],
  users = [],
  bindings = [];
let sequence = BigInt("0x" + randomBytes(7).toString("hex"));
const numericId = () => "97" + String(++sequence);
const hour = 3_600_000;
const t = performance.now();

async function workspace(held = false) {
  const { id } = await db.organization.create({
    data: {
      name: "Synthetic reply test " + randomUUID(),
      legalName: held ? "Endeavor Homes NW" : null,
      package: "MESSAGING_ENABLED",
      messagingLaunchMode: "NO_SMS",
      autoReplyEnabled: false,
      missedCallAutoReplyOn: false,
      followUpsEnabled: false,
    },
  });
  organizations.push(id);
  return id;
}

async function actor(orgId, role, status = "ACTIVE") {
  const { id } = await db.user.create({
    data: {
      email: randomUUID() + "@example.test",
      role: role === "INTERNAL" ? "INTERNAL" : "CLIENT",
      orgId,
      ...(role !== "INTERNAL" && {
        organizationMemberships: { create: { organizationId: orgId, role, status } },
      }),
    },
  });
  users.push(id);
  return { id, orgId };
}

async function link(staff, channel, page) {
  const accountId = numericId();
  const pageId = page?.pageId ?? accountId;
  const accessToken = "test-only-page-" + pageId;
  const input = {
    action: "link",
    channel,
    accountId,
    authorized: true,
    label: "Test " + channel,
    expectedLinkedAt: null,
  };
  assert.equal(await configure(staff, input), true);
  // Backdate only this synthetic mapping so expired and recent deliveries
  // both exercise the actual post-link ingestion and reply-window checks.
  const { id, linkedAt } = await db.metaInboxAccount.update({
    where: { channel_accountId: { channel, accountId }, orgId: staff.orgId },
    data: { linkedAt: new Date(Date.now() - 72 * hour) },
  });
  const binding = { orgId: staff.orgId, channel, accountId, pageId, accessToken };
  bindings.push(binding);
  process.env.TIEGUI_META_REPLY_ACCOUNTS = JSON.stringify(bindings);
  return { ...binding, id, linkedAt, input };
}

async function deliver(
  asset,
  participantId,
  {
    echo = false,
    mid = randomUUID(),
    body = "Could you visit?",
    timestamp = Date.now() - 10_000,
    entryOnly = false,
    deleted = false,
  } = {},
) {
  const id = asset.accountId;
  const events = parseMetaMessages({
    object: asset.channel === "FACEBOOK" ? "page" : "instagram",
    entry: [
      {
        id,
        time: timestamp,
        messaging: [
          {
            sender: { id: echo ? id : participantId },
            recipient: { id: echo ? participantId : id },
            ...(entryOnly ? {} : { timestamp }),
            message: {
              mid,
              text: body,
              ...(echo && { is_echo: true }),
              ...(deleted && { is_deleted: true }),
            },
          },
        ],
      },
    ],
  });
  assert.equal(events.length, 1);
  assert.equal(events[0].eventTimeVerified, !entryOnly);
  await ingestMetaMessages(events);
}

async function openThread(asset, options = {}) {
  const participantId = numericId();
  await deliver(asset, participantId, options);
  const { id } = await db.metaInboxThread.findUniqueOrThrow({
    where: { orgId_accountKey_participantId: { orgId: asset.orgId, accountKey: asset.id, participantId } },
  });
  return { id, asset, participantId };
}

async function command(sender, thread, body = "Yes, Thursday is open.") {
  const { selected } = await read(sender, { threadId: thread.id });
  assert.equal(selected.id, thread.id);
  return {
    orgId: sender.orgId,
    actorId: sender.id,
    threadId: thread.id,
    mode: "live",
    body,
    version: selected.version,
    clientKey: randomUUID(),
  };
}

async function noSend(sender, input, expected) {
  const count = requests.length;
  const result = await submit(sender, input);
  assert.equal(result, expected);
  assert.equal(requests.length, count);
}

// The provider catches transport errors. Verify all assertions outside its
// catch so an adapter error can never be mistaken for the simulated outage.
async function sendOnce(thread, input, execute, behavior = "accept") {
  const { asset, participantId } = thread;
  const start = requests.length;
  const mid = "test-" + randomUUID();
  const echo = () =>
    deliver(asset, participantId, {
      mid,
      echo: true,
      body: input.body,
      timestamp: Date.now(),
    });
  let reserved = false;
  nextRequest = async () => {
    reserved =
      (await db.metaInboxReply.count({
        where: { orgId: asset.orgId, threadId: thread.id, status: "UNCERTAIN" },
      })) === 1;
    if (behavior === "lost") throw Error("Simulated response loss");
    if (behavior === "reject") return Response.json({ error: { code: 100 } }, { status: 400 });
    if (behavior === "echoFirst") await echo();
    if (behavior === "deleteFirst") {
      await echo();
      await deliver(asset, participantId, { mid, echo: true, deleted: true });
    }
    if (behavior === "newInbound") {
      await deliver(asset, participantId, { body: "Another question", timestamp: Date.now() });
    }
    return Response.json({ recipient_id: participantId, message_id: mid });
  };
  const result = await execute();
  assert.equal(
    requests.length,
    start + 1,
    "Exactly one provider request expected, got " + JSON.stringify(result),
  );
  assert.equal(reserved, true, "Commit the attempt before provider I/O");
  const { url, options } = requests[start];
  assert.equal(url, "https://graph.facebook.com/v23.0/" + asset.pageId + "/messages");
  assert.equal(options.method, "POST");
  assert.equal(options.redirect, "error");
  assert.equal(options.credentials, "omit");
  assert.equal(new Headers(options.headers).get("Authorization"), "Bearer " + asset.accessToken);
  assert.deepEqual(JSON.parse(options.body), {
    recipient: { id: participantId },
    message: { text: input.body },
    ...(asset.channel === "FACEBOOK" && { messaging_type: "RESPONSE" }),
  });
  return { result, echo, mid };
}

try {
  assert.equal((await db.$queryRaw`SELECT current_database() AS name`)[0].name, "migrationcheck");
  const orgId = await workspace();
  const heldId = await workspace(true);
  const staff = await actor(orgId, "INTERNAL");
  const owner = await actor(orgId, "OWNER");
  const admin = await actor(orgId, "ADMIN");
  const outsider = await actor(heldId, "OWNER");
  const fb = await link(staff, "FACEBOOK");
  const ig = await link(staff, "INSTAGRAM", fb);
  const held = await link({ ...staff, orgId: heldId }, "FACEBOOK");
  assert.deepEqual(
    (await listMetaAccounts(owner)).map((row) => row.replyMode),
    ["live", "live"],
  );
  assert.equal((await listMetaAccounts(outsider))[0].replyMode, "paused");

  const first = await openThread(fb);
  const request = await command(owner, first);
  for (const other of [
    staff,
    await actor(orgId, "WORKER"),
    await actor(orgId, "READ_ONLY"),
    await actor(orgId, "ADMIN", "SUSPENDED"),
    { ...outsider, orgId },
  ]) {
    await noSend(other, { ...request, actorId: other.id }, "forbidden");
  }
  await noSend(owner, { ...request, actorId: admin.id }, "forbidden");
  await noSend(owner, { ...request, orgId: heldId }, "forbidden");
  await noSend(outsider, { ...request, orgId: heldId, actorId: outsider.id }, "forbidden");
  await noSend(owner, { ...request, body: "  " }, "invalid");
  await noSend(owner, { ...request, body: "🔥".repeat(501) }, "invalid");
  await noSend(owner, { ...request, mode: "practice" }, "disabled");
  await noSend(owner, { ...request, participantId: numericId() }, "invalid");
  await noSend(owner, { ...request, clientKey: "duplicate" }, "invalid");
  process.env.TIEGUI_META_REPLY_ENABLED = "false";
  await noSend(owner, request, "disabled");
  process.env.TIEGUI_META_REPLY_ENABLED = "true";
  process.env.TIEGUI_META_REPLY_ACCOUNTS = JSON.stringify(
    bindings.filter((item) => item.accountId !== fb.accountId),
  );
  await noSend(owner, request, "disabled");
  process.env.TIEGUI_META_REPLY_ACCOUNTS = JSON.stringify(bindings);
  // An Instagram-only configuration can look valid while its backing Page
  // belongs to another business in the database. Check both the read and POST.
  const preview = await openThread(ig);
  const draft = await command(owner, preview);
  const instagram = bindings.filter((item) => item.channel === "INSTAGRAM");
  assert.equal(instagram.length, 1);
  try {
    process.env.TIEGUI_META_REPLY_ACCOUNTS = JSON.stringify(instagram);
    assert.equal((await read(owner, { threadId: preview.id })).reply.mode, "live");
    process.env.TIEGUI_META_REPLY_ACCOUNTS = JSON.stringify([
      { ...instagram[0], pageId: held.pageId, accessToken: held.accessToken },
    ]);
    assert.equal((await read(owner, { threadId: preview.id })).reply.mode, "disabled");
    await noSend(owner, draft, "disabled");
  } finally {
    process.env.TIEGUI_META_REPLY_ACCOUNTS = JSON.stringify(bindings);
  }
  assert.equal(await db.metaInboxReply.count({ where: { orgId } }), 0);

  // A fresh incoming message invalidates every composer opened earlier.
  await deliver(fb, first.participantId, { body: "Which days work?" });
  await noSend(owner, request, "stale");
  for (const [thread, sender, behavior] of [
    [first, owner, "accept"],
    [await openThread(ig), admin, "echoFirst"],
  ]) {
    const input = await command(sender, thread);
    if (thread.asset === ig) await noSend(sender, { ...input, body: "🔥".repeat(250) }, "invalid");
    const { result, echo, mid } = await sendOnce(thread, input, () => submit(sender, input), behavior);
    assert.equal(result, "accepted");
    await noSend(sender, input, "accepted");
    await noSend(sender, { ...input, body: "Different text" }, "stale");
    await echo();
    await echo();
    const snapshot = await read(owner, { threadId: thread.id });
    const sent = snapshot.messages.filter((row) => row.echo);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].status, "accepted");
    assert.equal(sent[0].body, input.body);
    assert.equal(JSON.stringify(snapshot).includes(mid), false);
    assert.equal(JSON.stringify(snapshot).includes(thread.asset.accessToken), false);
    assert.equal(
      await db.metaInboxReply.count({ where: { threadId: thread.id, providerId: mid, status: "ACCEPTED" } }),
      1,
    );
  }

  // A signed deletion before acknowledgement must not resurrect the sent
  // text. A concurrent inbound remains unread even when the send succeeds.
  const removed = await openThread(ig);
  const erase = await command(admin, removed);
  const deleted = await sendOnce(removed, erase, () => submit(admin, erase), "deleteFirst");
  assert.equal(deleted.result, "accepted");
  await deleted.echo();
  const afterDelete = (await read(admin, { threadId: removed.id })).messages.filter((row) => row.echo);
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].kind, "DELETED");
  assert.equal(afterDelete[0].body, "");

  const incoming = await openThread(fb);
  const sending = await command(owner, incoming);
  assert.equal(
    (await sendOnce(incoming, sending, () => submit(owner, sending), "newInbound")).result,
    "accepted",
  );
  assert.ok((await read(admin, { threadId: incoming.id })).selected.unread >= 1);
  assert.equal(
    await db.metaInboxMessage.count({
      where: { threadId: incoming.id, unread: true, body: "Another question" },
    }),
    1,
  );

  const race = await openThread(fb);
  const raceInput = await command(owner, race);
  const { result: outcomes } = await sendOnce(race, raceInput, () =>
    Promise.all(Array.from({ length: 6 }, () => submit(owner, raceInput))),
  );
  assert.ok(outcomes.includes("accepted"));
  assert.ok(outcomes.every((result) => ["accepted", "uncertain", "stale"].includes(result)));
  assert.equal(await db.metaInboxReply.count({ where: { threadId: race.id } }), 1);

  const contested = await openThread(fb);
  const competing = await command(owner, contested);
  const { result: collision } = await sendOnce(contested, competing, () =>
    Promise.all(
      [owner, admin, owner, admin].map((sender) =>
        submit(sender, {
          ...competing,
          actorId: sender.id,
          clientKey: randomUUID(),
        }),
      ),
    ),
  );
  assert.equal(collision.filter((result) => result === "accepted").length, 1);
  assert.ok(collision.every((result) => ["accepted", "uncertain", "stale"].includes(result)));
  assert.equal(await db.metaInboxReply.count({ where: { threadId: contested.id } }), 1);

  const missing = await openThread(ig);
  const lost = await command(admin, missing);
  const ambiguous = await sendOnce(missing, lost, () => submit(admin, lost), "lost");
  assert.equal(ambiguous.result, "uncertain");
  await noSend(admin, lost, "uncertain");
  // An echo with matching text cannot prove which attempt produced it.
  await ambiguous.echo();
  await noSend(admin, await command(admin, missing), "uncertain");
  await deliver(ig, missing.participantId);
  const reloaded = await read(owner, { threadId: missing.id });
  assert.equal(reloaded.reply.mode, "uncertain");
  await noSend(owner, await command(owner, missing), "uncertain");
  assert.equal(await db.metaInboxReply.count({ where: { threadId: missing.id, status: "UNCERTAIN" } }), 1);

  const rejection = await openThread(ig);
  const rejected = await command(owner, rejection);
  assert.equal(
    (await sendOnce(rejection, rejected, () => submit(owner, rejected), "reject")).result,
    "failed",
  );
  await noSend(owner, rejected, "failed");
  assert.equal(
    (await read(owner, { threadId: rejection.id })).messages.some((row) => row.echo),
    false,
  );

  // The customer timestamp controls the window, with a safety margin for transport.
  const recentAt = Date.now() - 23 * hour;
  const recent = await openThread(ig, { timestamp: recentAt });
  await deliver(ig, recent.participantId, { echo: true });
  const window = (await read(owner, { threadId: recent.id })).reply;
  assert.equal(window.mode, "live");
  assert.ok(+window.expiresAt > Date.now() && +window.expiresAt < recentAt + 24 * hour);

  // Neither fresh echoes nor an envelope timestamp open a customer window.
  for (const [options, reason] of [
    [{ timestamp: Date.now() - 24 * hour + 1000 }, "expired"],
    [{ timestamp: Date.now() - 25 * hour }, "expired"],
    [{ timestamp: Date.now() + hour }, "unavailable"],
    [{ entryOnly: true }, "unavailable"],
    [{ echo: true }, "unavailable"],
    [{ body: "STOP" }, "unavailable"],
    [{ body: "No me contactes" }, "unavailable"],
    [{ deleted: true }, "unavailable"],
  ]) {
    const expired = await openThread(fb, options);
    await deliver(fb, expired.participantId, { echo: true, body: "Prior business message" });
    assert.equal((await read(owner, { threadId: expired.id })).reply.mode, reason);
    await noSend(owner, await command(owner, expired), reason);
  }
  // Consent follows customer event time. Only a strictly newer, explicit
  // restart can supersede a stop, even if callbacks arrive out of order.
  const stoppedAt = Date.now() - 60_000;
  const consent = await openThread(fb, { body: "STOP please", timestamp: stoppedAt });
  const checkConsent = async (mode) => {
    assert.equal((await read(owner, { threadId: consent.id })).reply.mode, mode);
    if (mode === "unavailable") await noSend(owner, await command(owner, consent), mode);
  };
  await checkConsent("unavailable");
  for (const [body, offset, mode] of [
    ["Are you open tomorrow?", 1000, "unavailable"],
    ["START", 0, "unavailable"],
    ["START", -1000, "unavailable"],
    ["START", 2000, "live"],
    ["please stop messaging me", 3000, "unavailable"],
  ]) {
    await deliver(fb, consent.participantId, { body, timestamp: stoppedAt + offset });
    await checkConsent(mode);
  }

  const paused = await openThread(held);
  assert.equal((await read(outsider, { threadId: paused.id })).reply.mode, "paused");
  await noSend(outsider, await command(outsider, paused), "paused");

  const detached = await openThread(fb);
  const before = await command(owner, detached);
  const unlink = { ...fb.input, action: "disconnect", expectedLinkedAt: fb.linkedAt.toISOString() };
  assert.equal(await configure(staff, unlink), true);
  await noSend(owner, before, "disabled");
  assert.equal((await read(owner, { threadId: detached.id })).selected, null);
  assert.equal(await configure(staff, { ...unlink, action: "link" }), true);
  await noSend(owner, await command(owner, detached), "unavailable");

  // Exact rolling limit. The seeded receipts belong only to this run.
  const limitPage = await link(staff, "FACEBOOK");
  const capped = await openThread(limitPage);
  const lastAllowed = await command(owner, capped);
  const fixtureKey = randomUUID();
  await db.metaInboxReply.createMany({
    data: Array.from({ length: 29 }, () => ({
      orgId,
      accountKey: limitPage.id,
      threadId: capped.id,
      actorId: admin.id,
      clientKey: randomUUID(),
      fingerprint: fixtureKey,
      status: "FAILED",
    })),
  });
  assert.equal((await sendOnce(capped, lastAllowed, () => submit(owner, lastAllowed))).result, "accepted");
  const limitInput = await command(owner, capped);
  await noSend(owner, limitInput, "limited");
  await db.metaInboxReply.updateMany({
    where: { orgId, accountKey: limitPage.id, fingerprint: fixtureKey },
    data: { createdAt: new Date(Date.now() - 2 * 60_000) },
  });
  assert.equal((await sendOnce(capped, limitInput, () => submit(owner, limitInput))).result, "accepted");

  assert.deepEqual(unexpected, []);
  for (const model of [
    "message",
    "lead",
    "customer",
    "customerPortalAccount",
    "smsConsent",
    "smsConsentCommand",
    "smsDispatchQueue",
  ]) {
    assert.equal(await db[model].count({ where: { orgId: { in: organizations } } }), 0, model);
  }
  console.log(
    "PASS: scoped Meta replies through fake HTTP, provider receipts, eligibility windows, roles, request races, echoes, uncertainty, review hold, reconnect and rate limits. No customer or SMS records.",
    Math.round(performance.now() - t),
    "ms",
  );
} finally {
  try {
    await db.$transaction([
      db.user.deleteMany({ where: { id: { in: users } } }),
      db.organization.deleteMany({ where: { id: { in: organizations } } }),
    ]);
  } finally {
    await db.$disconnect();
  }
}
