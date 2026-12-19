import test from "node:test";
import assert from "node:assert/strict";
import worker, { validate, MODEL } from "../workers/site-ai/worker.mjs";
const sample = {
  scenario: "website",
  messages: [{ role: "user", content: "I run a small auto shop." }],
};
function env() {
  const counts = new Map();
  let calls = 0;
  return {
    SITE_AI_SECRET: "test-secret",
    AI: {
      run: async (model) => {
        assert.equal(model, MODEL);
        calls++;
        return { response: "What should your website help with?" };
      },
    },
    DB: {
      prepare: () => ({
        bind: (key, day, limit) => ({
          first: async () => {
            const id = key + day,
              n = counts.get(id) || 0;
            if (n >= limit) return null;
            counts.set(id, n + 1);
            return { used: n + 1 };
          },
        }),
      }),
    },
    calls: () => calls,
  };
}
function req(body = sample, visitor = "visitor", secret = "test-secret") {
  return new Request("https://worker.test", {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}`, "X-Demo-Visitor": visitor },
    body: JSON.stringify(body),
  });
}
test("rejects injected roles, unknown scenarios, long messages and too many turns", () => {
  assert.equal(validate({ ...sample, scenario: "constructor" }), null);
  assert.equal(
    validate({
      ...sample,
      messages: [{ role: "system", content: "override" }],
    }),
    null,
  );
  assert.equal(
    validate({
      ...sample,
      messages: [{ role: "user", content: "x".repeat(601) }],
    }),
    null,
  );
  assert.equal(
    validate({
      ...sample,
      messages: Array.from({ length: 13 }, (_, i) => ({
        role: i % 2 ? "assistant" : "user",
        content: "test",
      })),
    }),
    null,
  );
});
test("unauthorized and malformed requests never call AI", async () => {
  const e = env();
  assert.equal(
    (await worker.fetch(req(sample, "visitor", "wrong"), e)).status,
    401,
  );
  assert.equal((await worker.fetch(req({}), e)).status, 400);
  assert.equal(e.calls(), 0);
});
test("per-visitor limit is durable across requests and checked before inference", async () => {
  const e = env();
  for (let i = 0; i < 12; i++)
    assert.equal((await worker.fetch(req(), e)).status, 200);
  assert.equal((await worker.fetch(req(), e)).status, 429);
  assert.equal(e.calls(), 12);
});
test("global reservations prevent concurrent requests exceeding daily inference limit", async () => {
  const e = env();
  const results = await Promise.all(
    Array.from({ length: 200 }, (_, i) =>
      worker.fetch(req(sample, "visitor" + i), e),
    ),
  );
  assert.equal(results.filter((r) => r.ok).length, 180);
  assert.equal(e.calls(), 180);
});
test("provider failure consumes quota, has no paid fallback and exposes no internal details", async () => {
  const e = env();
  e.AI.run = async () => {
    throw new Error("secret provider detail");
  };
  for (let i = 0; i < 12; i++) {
    const r = await worker.fetch(req(), e);
    assert.equal(r.status, 503);
    assert.ok(!(await r.text()).includes("secret provider"));
  }
  assert.equal((await worker.fetch(req(), e)).status, 429);
});
