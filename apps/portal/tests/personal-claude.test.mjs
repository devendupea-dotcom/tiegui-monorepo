import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { handlePersonalClaude } from "../lib/personal-claude.ts";

const origin = "https://portal.example.test";
const model = "claude-opus-5-6";
const fake = suffix => "sk-ant-api03-" + "fixture_".repeat(6) + suffix;
const first = fake("0001");
const second = fake("0002");
const unrelated = fake("9999");
const text = "  Private example.\n¿Una segunda opinión?  ";
const message = (reply, stop_reason = "end_turn") => Response.json({
  type: "message", stop_reason,
  content: [{ type: "thinking", thinking: unrelated }, { type: "text", text: reply }],
});

function harness(t) {
  const env = {
    NEXTAUTH_URL: origin,
    VERCEL_ENV: "",
    INTEGRATIONS_ENCRYPTION_KEY: randomUUID(),
    ANTHROPIC_API_KEY: unrelated,
    OPENAI_API_KEY: unrelated,
  };
  for (const [name, value] of Object.entries(env)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const calls = [];
  const responses = [];
  const records = new Map();
  const reservations = new Set();
  const storage = [];
  const store = {
    async get(id) { return records.get(id) ?? null; },
    async eval(script, keys, args) {
      storage.push(JSON.stringify([script, keys, args]));
      const [id, limit, requestId] = keys;
      const [expected, replacement] = args;
      if ((records.get(id) || "") !== expected) return 0;
      if (limit) {
        if (requestId && reservations.has(requestId)) return -1;
        if (requestId) reservations.add(requestId);
      } else if (replacement) records.set(id, replacement);
      else records.delete(id);
      return 1;
    },
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, ...options });
    if (responses.length) return responses.shift()();
    if (options.method === "GET") return Response.json({ type: "model", id: model });
    return message("Fixture answer");
  });
  async function send(actor, method = "GET", data, overrides = {}) {
    const req = new Request(origin + "/api/me/claude" + (overrides.query || ""), {
      method,
      headers: {
        "x-tiegui-actor": actor,
        "content-type": "application/json",
        origin,
        ...overrides.headers,
      },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    const result = await handlePersonalClaude(req, {
      id: actor, accountVersion: overrides.version ?? "current",
    }, overrides.offline ? null : store);
    assert.equal(result.headers.get("cache-control"), "private, no-store");
    const raw = await result.text();
    for (const secret of [first, second, unrelated, text.trim()]) {
      assert.equal(raw.includes(secret), false);
      assert.equal(storage.some(entry => entry.includes(secret)), false);
    }
    const body = JSON.parse(raw);
    assert.equal(result.ok, body.ok);
    return body;
  }
  const connect = (actor, key, revision = null) => send(actor, "PUT", { key, revision });
  const ask = (actor, revision, patch) =>
    send(actor, "POST", { text, confirmed: true, revision, requestId: randomUUID(), ...patch });
  return { calls, responses, records, send, connect, ask, store };
}

test("a personal connection verifies model access without generation, stores ciphertext and sends only the reviewed text", async t => {
  const { calls, responses, records, send, connect, ask } = harness(t);
  const { revision, mask } = await connect("owner", first);
  assert.equal(mask, "•••• 0001");
  assert.match(revision, /^[a-f0-9]{64}$/);
  assert.match([...records.values()][0], /^v1\./);
  assert.equal((await send("owner")).revision, revision);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].url, "https://api.anthropic.com/v1/models/" + model);
  assert.equal(calls[0].body, undefined);
  responses.push(() => message(first + " " + unrelated, "max_tokens"));
  assert.deepEqual(await ask("owner", revision), {
    ok: true, answer: "[redacted] [redacted]", truncated: true,
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].url, "https://api.anthropic.com/v1/messages");
  assert.equal(calls[1].method, "POST");
  assert.deepEqual(JSON.parse(calls[1].body), {
    model, max_tokens: 2048, messages: [{ role: "user", content: text }], stream: false,
  });
  for (const call of calls) {
    assert.equal(call.headers.Authorization, "Bearer " + first);
    assert.equal(call.headers["anthropic-version"], "2026-10-21");
    assert.equal(call.redirect, "error");
    assert.equal(call.cache, "no-store");
  }
});

test("different people, stale sessions and swapped ciphertext cannot spend someone else's credits", async t => {
  const { calls, records, send, connect, ask } = harness(t);
  const alice = await connect("alice", first);
  assert.equal((await send("internal")).connected, false);
  assert.equal((await ask("internal", alice.revision)).error, "not_connected");
  const bob = await connect("internal", second);
  for (const method of ["GET", "POST", "PUT", "DELETE"]) {
    const result = await send("internal", method, undefined, { headers: { "x-tiegui-actor": "alice" } });
    assert.equal(result.error, "forbidden");
  }
  assert.equal((await ask("internal", alice.revision)).error, "stale");
  assert.equal((await send("internal", "DELETE", { revision: alice.revision })).error, "stale");
  assert.equal((await ask("alice", alice.revision, { userId: "internal" })).error, "invalid_request");
  assert.equal((await send("alice", "GET", undefined, { query: "?orgId=other" })).error, "invalid_request");
  assert.equal(calls.length, 2);
  await ask("internal", bob.revision);
  assert.equal(calls[2].headers.Authorization, "Bearer " + second);
  await ask("alice", alice.revision);
  assert.equal(calls[3].headers.Authorization, "Bearer " + first);
  const [a, b] = records.keys();
  records.set(a, records.get(b));
  assert.equal((await send("alice")).error, "unavailable");
  assert.equal((await ask("alice", bob.revision)).error, "unavailable");
  assert.equal(calls.length, 4);
});

test("no dispatch for forged or malformed requests, missing consent, pasted secrets or duplicates", async t => {
  const { calls, send, ask, connect } = harness(t);
  const { revision } = await connect("user", first);
  for (const headers of [{ origin: "https://other.invalid" }, { origin: "" }, { "sec-fetch-site": "cross-site" },
    { "x-tiegui-actor": "" }, { "content-type": "text/plain" }]) {
    assert.equal((await send("user", "PUT", { key: second, revision }, { headers })).ok, false);
  }
  for (const patch of [{ confirmed: false }, { confirmed: "true" }, { requestId: "" }, { text: " " },
    { text: "z".repeat(6001) }, { text: "z".repeat(38000) }, { text: first }, { model: "other" }, { key: first }]) {
    assert.equal((await ask("user", revision, patch)).ok, false);
  }
  assert.equal((await connect("user", "sk-ant-admin-" + "x".repeat(60), revision)).error, "invalid_key");
  assert.equal(calls.length, 1);
  const requestId = randomUUID();
  assert.equal((await ask("user", revision, { requestId })).ok, true);
  assert.equal((await ask("user", revision, { requestId })).ok, false);
  assert.equal(calls.length, 2);
});

test("no retries or fallback on billing, access, model, rate, provider, malformed reply or network failure", async t => {
  const { calls, responses, connect, ask, send } = harness(t);
  const { revision } = await connect("user", first);
  for (const [status, code] of [[402, "billing"], [403, "access_denied"], [404, "access_denied"],
    [429, "rate_limit"], [504, "timeout"], [529, "unavailable"], [500, "unavailable"]]) {
    responses.push(() => new Response(first + unrelated, { status }));
    const before = calls.length;
    assert.deepEqual(await ask("user", revision), { ok: false, error: code });
    assert.equal(calls.length, before + 1);
  }
  responses.push(() => { throw Error(first); }, () => new Response(first), () => message("no", "refusal"));
  assert.equal((await ask("user", revision)).error, "unavailable");
  assert.equal((await ask("user", revision)).error, "unavailable");
  assert.equal((await ask("user", revision)).error, "refused");
  assert.equal((await send("user")).revision, revision);
  assert.equal(calls.length, 11);
  assert.ok(calls.every(c => c.headers.Authorization === "Bearer " + first));
});

test("invalid replacements preserve the current key, old confirmations expire and revoked keys are removed", async t => {
  const { calls, responses, connect, ask, send } = harness(t);
  const a = await connect("user", first);
  responses.push(() => new Response(second, { status: 401 }), () => Response.json({ type: "model", id: "other" }));
  assert.equal((await connect("user", second, a.revision)).error, "invalid_key");
  assert.equal((await connect("user", second, a.revision)).error, "access_denied");
  assert.equal((await send("user")).revision, a.revision);
  const b = await connect("user", second, a.revision);
  assert.equal((await ask("user", a.revision)).error, "stale");
  assert.equal((await connect("user", first, a.revision)).error, "stale");
  assert.equal(calls.length, 4);
  responses.push(() => new Response(second, { status: 401 }));
  assert.equal((await ask("user", b.revision)).error, "invalid_key");
  assert.equal((await send("user")).connected, false);
  assert.equal((await ask("user", b.revision)).error, "not_connected");
  assert.equal(calls.length, 5);
});

test("late revocation cannot delete a replacement, and disconnect never calls a provider", async t => {
  const { calls, responses, connect, ask, send, records } = harness(t);
  const a = await connect("user", first);
  responses.push(async () => {
    await connect("user", second, a.revision);
    return new Response(first, { status: 401 });
  });
  await ask("user", a.revision);
  const { mask, revision } = await send("user");
  assert.equal(mask, "•••• 0002");
  assert.equal((await send("user", "DELETE", { revision })).connected, false);
  assert.equal(records.size, 0);
  assert.equal(calls.length, 3);
});

test("missing storage and storage errors fail closed and do not disclose exception details", async t => {
  const { calls, send, store } = harness(t);
  const body = { key: first, revision: null };
  assert.equal((await send("user", "PUT", body, { offline: true })).error, "unavailable");
  store.get = async () => { throw Error(first); };
  assert.deepEqual(await send("user", "PUT", body), { ok: false, error: "unavailable" });
  assert.equal(calls.length, 0);
});

test("a password reset or encryption rotation makes a key unusable while allowing explicit reconnection", async t => {
  const { calls, send, connect } = harness(t);
  const { revision } = await connect("user", first);
  const afterReset = { version: "reset" };
  const current = await send("user", "GET", undefined, afterReset);
  assert.equal(current.connected, false);
  assert.equal(current.mask, null);
  const request = { revision, requestId: randomUUID(), text, confirmed: true };
  assert.equal((await send("user", "POST", request, afterReset)).error, "not_connected");
  process.env.INTEGRATIONS_ENCRYPTION_KEY = randomUUID();
  assert.equal((await send("user")).connected, false);
  assert.equal(calls.length, 1);
  assert.equal((await send("user", "PUT", { revision: current.revision, key: second }, afterReset)).connected, true);
  assert.equal(calls.length, 2);
});
