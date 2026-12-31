import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { test, beforeEach, afterEach } from "node:test";
import { GET, POST } from "../app/api/webhooks/meta/inbox/route.ts";
import { metaWebhookReady, parseMetaMessages, receiveMetaInboxEvent } from "../lib/meta-inbox-webhook.ts";

const endpoint = "https://review.invalid/api/webhooks/meta/inbox";
const key = randomBytes(32).toString("hex");
const token = randomBytes(24).toString("hex");
const fixture = {
  VERCEL_ENV: "development",
  TIEGUI_META_INBOX_ENABLED: "true",
  TIEGUI_META_INBOX_APP_SECRET: key,
  TIEGUI_META_INBOX_VERIFY_TOKEN: token,
};
const original = Object.fromEntries(Object.keys(fixture).map((name) => [name, process.env[name]]));
beforeEach(() => Object.assign(process.env, fixture));
afterEach(() => {
  for (const [name, value] of Object.entries(original)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const account = "17899999888888888";
const participant = "22999999999990000";
const time = 1720100000201;
const event = {
  sender: { id: participant },
  recipient: { id: account },
  timestamp: time,
  message: { mid: "m_demo:A==", text: "¿Trabajan en Tacoma? 🏠" },
};
const payload = (events = [event]) => ({ object: "page", entry: [{ id: account, messaging: events }] });
const signed = (body, secret = key) => "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
const challenge = (query = "") =>
  new Request(endpoint + "?hub.mode=subscribe&hub.challenge=001243&hub.verify_token=" + token + query);
function post(body, signature = signed(body), headers = {}) {
  return new Request(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(signature ? { "X-Hub-Signature-256": signature } : {}),
      ...headers,
    },
    body,
  });
}

test("Meta webhook is off by default, unconfigured, on preview or when the public verify token would expose the app secret", async () => {
  const json = JSON.stringify(payload());
  for (const changes of [
    { TIEGUI_META_INBOX_ENABLED: "" },
    { TIEGUI_META_INBOX_ENABLED: "1" },
    { VERCEL_ENV: "preview" },
    { TIEGUI_META_INBOX_APP_SECRET: "" },
    { TIEGUI_META_INBOX_VERIFY_TOKEN: " " },
    { TIEGUI_META_INBOX_APP_SECRET: token },
  ]) {
    Object.assign(process.env, fixture, changes);
    assert.equal(metaWebhookReady(), false);
    assert.equal(GET(challenge()).status, 404);
    assert.equal((await POST(post(json))).status, 404);
  }
});

test("only an exact subscription challenge is echoed as uncached plain text", async () => {
  process.env.VERCEL_ENV = "production";
  assert.equal(metaWebhookReady(), true);
  const answer = GET(challenge());
  assert.equal(answer.status, 200);
  assert.match(answer.headers.get("content-type"), /^text\/plain/);
  assert.equal(answer.headers.get("cache-control"), "no-store");
  assert.equal(await answer.text(), "001243");
  for (const uri of [
    challenge("&hub.verify_token=extra").url,
    challenge().url.replace(token, "wrong"),
    challenge().url.replace("subscribe", "unsubscribe"),
    challenge().url.replace("001243", ""),
    challenge().url.replace("001243", "%3Cscript%3E"),
  ]) {
    const denied = GET(new Request(uri));
    assert.equal(denied.status, 403);
    assert.equal(await denied.text(), "");
  }
});

test("POST authenticates original UTF-8 bytes before parsing or handing anything to the store", async () => {
  const raw = JSON.stringify(payload(), null, "  ") + "\n";
  const receipt = signed(raw);
  for (const signature of [
    null,
    "sha1=" + receipt.slice(7),
    "sha256=z",
    signed(raw, "wrong"),
    receipt + "," + receipt,
  ]) {
    assert.equal((await POST(post(raw, signature))).status, 403);
  }
  assert.equal((await POST(post(raw.trim(), receipt))).status, 403);
  assert.equal((await POST(post("not JSON", receipt))).status, 403);
  assert.equal((await POST(post("not JSON"))).status, 400);
  assert.equal((await POST(post(new Uint8Array([0xff, 0x02])))).status, 400);
  const saved = [];
  const result = await receiveMetaInboxEvent(post(raw), async (events) => saved.push(...events));
  assert.equal(result.status, 200);
  assert.equal(await result.text(), "EVENT_RECEIVED");
  assert.deepEqual(saved, [
    {
      channel: "FACEBOOK",
      accountId: account,
      participantId: participant,
      providerId: event.message.mid,
      kind: "TEXT",
      body: event.message.text,
      occurredAt: new Date(time),
      eventTimeVerified: true,
      echo: false,
    },
  ]);
});

test("payload bounds apply to both announced and streamed sizes", async () => {
  const large = "x".repeat(4 * 1024 * 1024 + 1);
  assert.equal((await POST(post("{}", signed("{}"), { "content-length": String(large.length) }))).status, 413);
  assert.equal((await POST(post(large))).status, 413);
});

test("batches bind the account to the right party and deduplicate messages per account, including echoes", () => {
  const echo = {
    sender: event.recipient,
    recipient: event.sender,
    timestamp: Math.floor(time / 1000),
    message: { mid: "reply", text: "Sí", is_echo: true },
  };
  const p = payload([event, event, echo]);
  p.entry.push({ id: "123", messaging: [{ ...event, recipient: { id: "123" } }] });
  p.entry[0].changes = [
    { field: "messages", value: event },
    { field: "message_echoes", value: echo },
  ];
  const messages = parseMetaMessages(p);
  assert.equal(messages.length, 3);
  assert.deepEqual(
    messages.map((m) => [m.accountId, m.participantId, m.echo]),
    [
      [account, participant, false],
      [account, participant, true],
      ["123", participant, false],
    ],
  );
  assert.equal(+messages[1].occurredAt, Math.floor(time / 1000) * 1000);
  assert.equal(messages[0].providerId, messages[2].providerId);
  assert.equal(parseMetaMessages({ ...p, object: "instagram" })[0].channel, "INSTAGRAM");
});

test("Instagram changes persist only safe representations of posts, reels, files and unsupported messages", () => {
  const secretURL = "https://media.invalid/file?token=private";
  const changes = ["share", "ig_post", "ig_reel", "image", "file"].map((type) => ({
    field: "messages",
    value: {
      ...event,
      message: { mid: type, text: secretURL, attachments: [{ type, payload: { url: secretURL } }] },
    },
  }));
  changes.push({
    field: "messages",
    value: { ...event, message: { mid: "unsupported", text: secretURL, is_unsupported: true } },
  });
  const parsed = parseMetaMessages({ object: "instagram", entry: [{ id: account, changes }] });
  assert.deepEqual(
    parsed.map((m) => m.kind),
    ["SHARE", "SHARE", "SHARE", "ATTACHMENT", "ATTACHMENT", "UNSUPPORTED"],
  );
  assert.equal(JSON.stringify(parsed).includes("private"), false);
  const photo = {
    ...event,
    message: {
      mid: "photo",
      text: "Can you fix this? " + secretURL,
      attachments: [{ type: "image", payload: { url: secretURL } }],
    },
  };
  const [attachment] = parseMetaMessages(payload([photo]));
  assert.equal(attachment.kind, "ATTACHMENT");
  assert.equal(attachment.body, "Can you fix this?");
});

test("a deletion wins over replays in the same delivery even with missing text and timestamp", () => {
  const deleted = { ...event, timestamp: undefined, message: { ...event.message, is_deleted: true } };
  for (const events of [
    [deleted, event],
    [event, deleted],
  ]) {
    const parsed = parseMetaMessages(payload(events));
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].kind, "DELETED");
    assert.equal(parsed[0].body, "");
    assert.equal(parsed[0].providerId, event.message.mid);
    assert.ok(Math.abs(Date.now() - parsed[0].occurredAt.getTime()) < 1000);
  }
});

test("unsupported events and ambiguous account directions never reach the store", async () => {
  const wrongAccount = { ...event, recipient: { id: "888" } };
  const malformed = payload([
    wrongAccount,
    { ...event, sender: event.recipient },
    { ...event, sender: { id: Number.MAX_SAFE_INTEGER + 1 } },
    { ...event, message: { ...event.message, is_echo: true } },
    { ...event, timestamp: "bad-time" },
    { ...event, message: { text: "no id" } },
    { read: { watermark: time } },
    { delivery: { mids: ["abc"] } },
    null,
    [],
  ]);
  malformed.entry[0].changes = [{ field: "comments", value: event }];
  for (const sample of [malformed, { ...payload(), object: "user" }, { object: "instagram", entry: [null] }]) {
    assert.deepEqual(parseMetaMessages(sample), []);
    assert.equal((await POST(post(JSON.stringify(sample)))).status, 200);
  }
});

test("persistence failures remain retryable without disclosing messages or exception text", async () => {
  const request = () => post(JSON.stringify(payload([event, event])));
  const first = await receiveMetaInboxEvent(request(), async () => {
    throw new Error(event.message.text);
  });
  assert.equal(first.status, 503);
  assert.equal(await first.text(), "");
  let saved = 0;
  const next = await receiveMetaInboxEvent(request(), async (messages) => {
    saved += messages.length;
  });
  assert.equal(next.status, 200);
  assert.equal(saved, 1);
});
