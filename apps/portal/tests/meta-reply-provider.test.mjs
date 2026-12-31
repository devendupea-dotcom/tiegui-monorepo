import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { metaReplyProviderReady, sendMetaText } from "../lib/meta-reply-provider.ts";

// Exercise the production checks against an isolated environment and a
// mocked transport. No real deployment settings or credentials are loaded.
const facebook = { orgId: "office-a", channel: "FACEBOOK", accountId: "17401111111111111" };
const instagram = { ...facebook, channel: "INSTAGRAM", accountId: "17901111111111111" };
const second = { ...facebook, orgId: "office-b", accountId: "17402222222222222" };
const page = { ...facebook, pageId: facebook.accountId, accessToken: "synthetic-alpha" };
const linked = { ...page, ...instagram };
const other = { ...second, pageId: second.accountId, accessToken: "synthetic-beta" };
const environment = {
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  TIEGUI_META_REPLY_ENABLED: "true",
  TIEGUI_META_GRAPH_VERSION: "v26.0",
  TIEGUI_META_REPLY_ACCOUNTS: JSON.stringify([page, linked, other]),
};
const participantId = "18909999999999999";
const text = "Thanks for the details.\n¿Qué ciudad? 🌿";
const receipt = { recipient_id: participantId, message_id: "m_reply:01==" };
const accepted = { status: "accepted", providerId: receipt.message_id };
const send = (target = facebook, body = text) => sendMetaText({ participantId, body, ...target });

const originalEnv = process.env;
let transport;
beforeEach((t) => {
  transport = t.mock.method(globalThis, "fetch", async () => Response.json(receipt));
  process.env = { ...environment };
});
afterEach(() => {
  process.env = originalEnv;
});

test("live replies require explicit production flags, exact version and account configuration", async () => {
  for (const override of [
    { TIEGUI_META_REPLY_ENABLED: undefined },
    { TIEGUI_META_REPLY_ENABLED: "1" },
    { NODE_ENV: "test" },
    { NODE_ENV: "development" },
    { VERCEL_ENV: undefined },
    { VERCEL_ENV: "preview" },
    { VERCEL_TARGET_ENV: "staging" },
    { TIEGUI_META_GRAPH_VERSION: "" },
    { TIEGUI_META_GRAPH_VERSION: "26.0" },
    { TIEGUI_META_GRAPH_VERSION: "v20.0" },
    { TIEGUI_META_GRAPH_VERSION: "v26.0/../me" },
    { TIEGUI_META_REPLY_ACCOUNTS: "{" },
    { TIEGUI_META_REPLY_ACCOUNTS: "{}" },
    { TIEGUI_META_REPLY_ACCOUNTS: "[]" },
  ]) {
    process.env = { ...environment, ...override };
    assert.equal(metaReplyProviderReady(facebook), false);
    assert.deepEqual(await send(), { status: "disabled" });
  }
  assert.equal(transport.mock.callCount(), 0);
});

test("a browser environment can never resolve an asset or issue a reply", async () => {
  try {
    globalThis.window = {};
    assert.equal(metaReplyProviderReady(facebook), false);
    assert.deepEqual(await send(), { status: "disabled" });
    assert.equal(transport.mock.callCount(), 0);
  } finally {
    delete globalThis.window;
  }
});

test("an Instagram-only integration still uses its explicitly linked Facebook Page", async () => {
  process.env.TIEGUI_META_REPLY_ACCOUNTS = JSON.stringify([linked]);
  assert.equal(metaReplyProviderReady(facebook), false);
  assert.equal(metaReplyProviderReady(instagram), true);
  assert.deepEqual(await send(instagram), accepted);
  assert.equal(
    transport.mock.calls[0].arguments[0],
    "https://graph.facebook.com/v26.0/" + linked.pageId + "/messages",
  );
});

test("ambiguous Page/profile ownership or bad credentials fail closed for the whole binding list", async () => {
  for (const accounts of [
    [page, page],
    [page, { ...page, orgId: "office-b" }],
    [page, { ...linked, orgId: "office-b", accessToken: "different-token" }],
    [page, linked, { ...linked, accountId: "888" }],
    [page, linked, { ...linked, pageId: linked.accountId, accountId: "999", accessToken: "different-token" }],
    [page, { ...other, accessToken: page.accessToken }],
    [page, { ...other, pageId: "999" }],
    [page, { ...linked, pageId: linked.accountId }],
    [page, { ...linked, accountId: Number(linked.accountId) }],
    [page, { ...other, accountId: "001", pageId: "001" }],
    [page, { ...other, channel: "WHATSAPP" }],
    [page, { ...other, orgId: "" }],
    [page, { ...other, accessToken: "" }],
    [page, { ...other, accessToken: "secret\r\nX-Other-Header: unsafe" }],
    [page, null],
  ]) {
    process.env.TIEGUI_META_REPLY_ACCOUNTS = JSON.stringify(accounts);
    assert.equal(metaReplyProviderReady(facebook), false);
    assert.deepEqual(await send(), { status: "disabled" });
  }
  assert.equal(transport.mock.callCount(), 0);
});

test("no per-org or per-channel fallback, including after an account is removed", async () => {
  for (const target of [
    { ...facebook, orgId: second.orgId },
    { ...instagram, orgId: second.orgId },
    { ...instagram, channel: "FACEBOOK" },
    { ...second, channel: "INSTAGRAM" },
  ]) {
    assert.equal(metaReplyProviderReady(target), false);
    assert.deepEqual(await send(target), { status: "disabled" });
  }
  assert.equal(metaReplyProviderReady(instagram), true);
  process.env.TIEGUI_META_REPLY_ACCOUNTS = JSON.stringify([page, other]);
  assert.deepEqual(await send(instagram), { status: "disabled" });
  assert.equal(transport.mock.callCount(), 0);
});

test("Messenger and linked Instagram send one plain human reply using only the selected Page credential", async () => {
  for (const account of [page, linked, other]) {
    assert.equal(metaReplyProviderReady(account), true);
    const outcome = await send({
      ...account,
      pageId: "999",
      accessToken: "untrusted",
      tag: "HUMAN_AGENT",
      attachment: { type: "image" },
    });
    assert.deepEqual(outcome, accepted);
    const [url, request] = transport.mock.calls.at(-1).arguments;
    assert.equal(url, "https://graph.facebook.com/v26.0/" + account.pageId + "/messages");
    assert.equal(request.method, "POST");
    assert.equal(request.redirect, "error");
    assert.equal(request.credentials, "omit");
    assert.equal(request.cache, "no-store");
    assert.ok(request.signal instanceof AbortSignal);
    assert.equal(request.headers.Authorization, "Bearer " + account.accessToken);
    assert.equal(request.headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(request.body), {
      recipient: { id: participantId },
      message: { text },
      ...(account.channel === "FACEBOOK" ? { messaging_type: "RESPONSE" } : {}),
    });
  }
  assert.equal(transport.mock.callCount(), 3);
});

test("invalid recipients or text never reach the transport, including oversize UTF-8", async () => {
  for (const id of [null, 123, "", "-4", "../me", instagram.accountId, page.accountId]) {
    assert.deepEqual(await send({ ...instagram, participantId: id }), { status: "failed" });
  }
  for (const body of [" ", "", "\u0000", "\ud800", "🌿".repeat(250), "x".repeat(1000)]) {
    assert.deepEqual(await send(instagram, body), { status: "failed" });
  }
  assert.deepEqual(await send(facebook, "🌿".repeat(500) + "a"), { status: "failed" });
  assert.equal(transport.mock.callCount(), 0);
  assert.deepEqual(await send(instagram, "🌿".repeat(249) + "áa"), accepted);
  assert.deepEqual(await send(facebook, "🌿".repeat(500)), accepted);
  assert.equal(transport.mock.callCount(), 2);
});

test("a definitive Graph rejection is failed with no raw token, recipient or error in the result", async () => {
  for (const [status, code] of [
    [400, 100],
    [401, 190],
    [403, 10],
    [429, 4],
  ]) {
    transport.mock.mockImplementationOnce(async () =>
      Response.json(
        {
          error: { code, message: page.accessToken + participantId + text },
        },
        { status },
      ),
    );
    assert.deepEqual(await send(), { status: "failed" });
  }
  assert.equal(transport.mock.callCount(), 4);
});

test("timeouts abort once and never retry or surface sensitive provider details", async (t) => {
  const timeout = t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort(new Error(page.accessToken)));
  transport.mock.mockImplementationOnce(async (_url, init) => init.signal.throwIfAborted());
  assert.deepEqual(await send(), { status: "uncertain" });
  assert.equal(timeout.mock.calls[0].arguments[0], 8000);
  assert.equal(transport.mock.callCount(), 1);
});

test("lost, partial, contradictory or misdirected responses remain uncertain without retries", async () => {
  const attempts = [
    () => {
      throw Error("Interrupted " + page.accessToken);
    },
    () => new Response("invalid JSON"),
    () => new Response(null, { status: 204 }),
    () => Response.json({ message_id: receipt.message_id }),
    () => Response.json({ recipient_id: participantId }),
    () => Response.json({ ...receipt, recipient_id: "11111" }),
    () => Response.json({ ...receipt, message_id: page.accessToken }),
    () => Response.json({ ...receipt, message_id: "\n" }),
    () => Response.json({ ...receipt, error: { code: 4 } }, { status: 400 }),
    () => Response.json({ error: { code: 1, is_transient: true } }, { status: 400 }),
    () => Response.json({ error: { code: 1 } }, { status: 408 }),
    () => Response.json({ error: { code: 1 } }, { status: 502 }),
  ];
  for (const makeResponse of attempts) {
    transport.mock.mockImplementationOnce(async () => makeResponse());
    assert.deepEqual(await send(), { status: "uncertain" });
  }
  assert.equal(transport.mock.callCount(), attempts.length);
});
