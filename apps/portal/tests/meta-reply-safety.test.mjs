import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { validMetaReply, replyOriginAllowed } from "../lib/meta-reply-input.ts";
import { accountReplyMode, checkedAccountMode, replyEligibility } from "../lib/meta-reply-policy.ts";
import { messagingPausedForReview } from "../lib/messaging-pause.ts";
import { boundedRequestBody } from "../lib/bounded-request-body.ts";

const command = {
  actorId: "owner",
  orgId: "builder",
  threadId: randomUUID(),
  version: 3,
  clientKey: randomUUID(),
  body: "See you next Wednesday 🏠",
  mode: "practice",
};

test("reply requests reject injected targets, non-text, malformed operation keys and invalid versions", () => {
  assert.equal(validMetaReply(command), true);
  assert.equal(validMetaReply({ ...command, mode: "live", body: "a".repeat(2000) }), true);
  for (const fields of [
    { accountId: "attacker" },
    { accessToken: "unexpected" },
    { participantId: "guest" },
    { recipient: "arbitrary" },
    { threadId: " " },
    { orgId: 1 },
    { actorId: "" },
    { mode: "auto" },
    { clientKey: "xyz" },
    { version: 0 },
    { version: 1.1 },
    { version: 2 ** 31 },
    { body: " \n " },
    { body: "👷".repeat(501) },
    { body: "hi\u0000" },
    { body: "\ud800" },
    { body: ["send"] },
  ])
    assert.equal(validMetaReply({ ...command, ...fields }), false);
  assert.equal(validMetaReply(Object.create(command)), false);
});

test("same-origin POST verification rejects untrusted origins, even with forwarded headers", () => {
  process.env.NEXTAUTH_URL = "https://portal.test/auth";
  delete process.env.PORTAL_BASE_URL;
  const valid = "https://portal.test";
  const request = (origin, site = "same-origin") =>
    new Request(valid + "/api/inbox/meta/reply", {
      method: "POST",
      headers: { origin, "sec-fetch-site": site, "x-forwarded-host": "foreign.test" },
    });
  assert.equal(replyOriginAllowed(request(valid)), true);
  assert.equal(replyOriginAllowed(request(valid, "cross-site")), false);
  for (const v of ["", "https://portal.test.evil", "http://portal.test", "https://foreign.test", "null"])
    assert.equal(replyOriginAllowed(request(v)), false);
});

test("streamed replies with no length header respect the request limit", async () => {
  const request = (length) =>
    new Request("https://portal.test", { method: "POST", body: "x".repeat(length) });
  assert.equal((await boundedRequestBody(request(50), 50)).byteLength, 50);
  assert.equal(await boundedRequestBody(request(51), 50), null);
});

const org = {
  id: "local-review-endeavor",
  name: "Endeavor Homes NW · Practice",
  legalName: "Endeavor Homes NW",
};
const page = { channel: "FACEBOOK", accountId: "9910000000000101", active: true, linkedAt: new Date(0) };
function sample() {
  Object.assign(process.env, {
    NODE_ENV: "development",
    TIEGUI_LOCAL_REVIEW: "1",
    TIEGUI_META_INBOX_ENABLED: "true",
    TIEGUI_META_INBOX_APP_SECRET: randomUUID(),
    TIEGUI_META_INBOX_VERIFY_TOKEN: randomUUID(),
    DATABASE_URL: "postgresql://review@127.0.0.1:55349/review",
  });
  delete process.env.VERCEL_ENV;
  delete process.env.TIEGUI_META_ENDEAVOR_MANUAL_REPLIES;
  delete process.env.ENDEAVOR_ORG_ID;
}

test("practice needs the seeded workspace, channel and asset on the dedicated development database", async () => {
  sample();
  assert.equal(accountReplyMode(org, page), "practice");
  const thread = { id: "thread", accountKey: "abc", participantId: "123", account: page };
  const tx = {
    metaInboxReply: { findFirst: async () => null },
    metaInboxMessage: {
      findFirst: async () => ({
        occurredAt: new Date("2020-01-01"),
        kind: "TEXT",
        body: "Any openings?",
        eventTimeVerified: false,
      }),
    },
  };
  assert.equal((await replyEligibility(tx, org, thread)).mode, "practice");
  assert.equal(accountReplyMode(org, { ...page, active: false }), "disabled");
  assert.equal(accountReplyMode(org, { ...page, channel: "INSTAGRAM" }), "paused");
  assert.equal(accountReplyMode(org, { ...page, accountId: "9920000000000201" }), "paused");
  for (const changes of [
    { DATABASE_URL: "postgresql://review@127.0.0.1:55349/other" },
    { DATABASE_URL: "postgresql://review@remote.test:55349/review" },
    { TIEGUI_LOCAL_REVIEW: "0" },
    { NODE_ENV: "production" },
    { VERCEL_ENV: "preview" },
    { TIEGUI_META_INBOX_ENABLED: "false" },
  ]) {
    sample();
    Object.assign(process.env, changes);
    assert.equal(accountReplyMode(org, page), "paused");
  }
});

test("provider enablement alone cannot override the real Endeavor hold or turn a fixture live", () => {
  sample();
  const velocity = {
    id: "local-review-velocity",
    name: "Velocity Landscapes · Practice",
    legalName: "Velocity Landscapes",
  };
  const bindings = [
    { orgId: "builder", channel: "FACEBOOK", accountId: "9931", pageId: "9931", accessToken: "fakeA" },
    {
      orgId: velocity.id,
      channel: "FACEBOOK",
      accountId: "9920000000000201",
      pageId: "9920000000000201",
      accessToken: "fakeB",
    },
  ];
  Object.assign(process.env, {
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    VERCEL_TARGET_ENV: "production",
    TIEGUI_META_REPLY_ENABLED: "true",
    TIEGUI_META_GRAPH_VERSION: "v25.0",
    TIEGUI_META_REPLY_ACCOUNTS: JSON.stringify(bindings),
  });
  const builder = { id: "builder", name: "Contractor", legalName: "Endeavor Homes NW, LLC" };
  const realPage = { ...page, accountId: "9931" };
  assert.equal(accountReplyMode(builder, realPage), "paused");
  process.env.ENDEAVOR_ORG_ID = "builder";
  assert.equal(accountReplyMode({ ...builder, legalName: null }, realPage), "paused");
  assert.equal(accountReplyMode(velocity, { ...page, accountId: bindings[1].accountId }), "disabled");
});

test("only the explicitly enabled production workspace and verified assets can use manual Endeavor replies", async () => {
  sample();
  const builder = { id: "builder", name: "Endeavor Homes NW", legalName: null };
  const fb = { ...page, accountId: "9931" };
  const ig = { ...page, accountId: "9932", channel: "INSTAGRAM" };
  const credentials = [fb, ig].map(({ accountId, channel }) => ({
    accountId, channel, pageId: fb.accountId, orgId: builder.id, accessToken: "synthetic",
  }));
  const enabled = {
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    VERCEL_TARGET_ENV: "production",
    ENDEAVOR_ORG_ID: builder.id,
    TIEGUI_META_INBOX_ENABLED: "true",
    TIEGUI_META_REPLY_ENABLED: "true",
    TIEGUI_META_ENDEAVOR_MANUAL_REPLIES: "true",
    TIEGUI_META_GRAPH_VERSION: "v25.0",
    TIEGUI_META_REPLY_ACCOUNTS: JSON.stringify(credentials),
  };
  Object.assign(process.env, enabled);
  const linked = (row) => ({
    metaInboxAccount: {
      findUnique: async ({ where }) => {
        assert.deepEqual(where.channel_accountId, { channel: "FACEBOOK", accountId: fb.accountId });
        return row;
      },
    },
  });
  const tx = linked({ orgId: builder.id, active: true });
  assert.equal(await checkedAccountMode(tx, builder, fb), "live");
  assert.equal(await checkedAccountMode(tx, builder, ig), "live");
  assert.equal(messagingPausedForReview(builder), true);
  assert.equal(accountReplyMode({ ...builder, id: "someone-else" }, fb), "paused");
  assert.equal(accountReplyMode(builder, { ...fb, accountId: "9999" }), "paused");
  assert.equal(accountReplyMode(builder, { ...fb, active: false }), "disabled");
  assert.equal(accountReplyMode(builder, { ...fb, channel: "SMS" }), "disabled");
  for (const row of [null, { orgId: "another", active: true }, { orgId: builder.id, active: false }])
    assert.equal(await checkedAccountMode(linked(row), builder, ig), "paused");
  for (const change of [
    { ENDEAVOR_ORG_ID: "" },
    { ENDEAVOR_ORG_ID: "wrong" },
    { TIEGUI_META_ENDEAVOR_MANUAL_REPLIES: "1" },
    { TIEGUI_META_INBOX_ENABLED: "false" },
    { TIEGUI_META_REPLY_ENABLED: "false" },
    { TIEGUI_META_REPLY_ACCOUNTS: "[]" },
    { TIEGUI_META_REPLY_ACCOUNTS: JSON.stringify(credentials.map((c) => ({ ...c, orgId: "wrong" }))) },
    { NODE_ENV: "development" },
    { VERCEL_ENV: "preview" },
    { VERCEL_TARGET_ENV: "staging" },
  ]) {
    Object.assign(process.env, enabled, change);
    assert.equal(await checkedAccountMode(tx, builder, fb), "paused");
    assert.equal(await checkedAccountMode(tx, builder, ig), "paused");
  }
  sample();
});
