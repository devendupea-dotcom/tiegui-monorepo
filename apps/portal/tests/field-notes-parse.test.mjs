import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import vm from "node:vm";
import ts from "typescript";
import * as fieldNotes from "../lib/field-notes.ts";

const code = ts.transpileModule(
  readFileSync(
    new URL("../app/api/ai/parse-field-notes/route.ts", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;

function harness({
  key = "test-only-key",
  rateLimited = false,
  denied = false,
  reply = {
    customer_name: "Sample Customer",
    scope_of_work: "Prepare the patio base.",
  },
  providerStatus = 200,
  timeout = false,
} = {}) {
  let calls = 0,
    reservations = 0;
  class AppApiError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  const tx = {
    aiUsage: {
      upsert: async () => {},
      updateMany: async () => {
        reservations++;
      },
      findUnique: async () => ({ estimatedCostCents: 4 }),
    },
  };
  const common = {
    ...fieldNotes,
    Buffer,
    createHash,
    AppApiError,
    NextResponse: { json: (body, init) => Response.json(body, init) },
    normalizeEnvValue: (value) => value || null,
    requireAppApiActor: async () => ({ id: "actor-1" }),
    resolveActorOrgId: async () => "org-1",
    assertOrgReadAccess: () => {
      if (denied) throw new AppApiError("Forbidden", 403);
    },
    checkSlidingWindowLimit: async () => ({
      ok: !rateLimited,
      retryAfterSeconds: 30,
    }),
    capturePortalError: async () => {},
    maybeSendAiQuotaAlerts: async () => {},
    startOfUtcMonth: () => new Date("2026-11-01T00:00:00Z"),
    startOfUtcDay: () => new Date("2026-11-16T00:00:00Z"),
    prisma: {
      organization: {
        findUnique: async () => ({
          aiMonthlyBudgetCents: 0,
          aiUserDailyRequestLimit: 0,
        }),
      },
      $transaction: (run) => run(tx),
    },
  };
  const quota = {};
  const quotaCode = ts.transpileModule(
    readFileSync(new URL("../lib/ai-request-quota.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  vm.runInNewContext(quotaCode, { exports: quota, require: () => common, Date, console: { warn() {} } });
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require: (id) => id === "@/lib/ai-request-quota" ? quota : common,
    process: { env: { OPENAI_API_KEY: key } },
    Date,
    Error,
    File,
    AbortSignal,
    console: { error() {}, warn() {} },
    fetch: async () => {
      calls++;
      if (timeout)
        throw Object.assign(new Error("provider timeout"), {
          name: "TimeoutError",
        });
      return Response.json(
        providerStatus === 200
          ? { output_text: JSON.stringify(reply) }
          : { error: { message: "private-provider-diagnostic" } },
        { status: providerStatus },
      );
    },
  });
  return {
    calls: () => calls,
    reservations: () => reservations,
    scan: () =>
      exports.POST(
        new Request("https://example.test/api/ai/parse-field-notes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64: "aGVsbG8=",
            mimeType: "image/jpeg",
          }),
        }),
      ),
  };
}

test("a successful scan returns normalized editable details", async () => {
  const h = harness(),
    response = await h.scan(),
    payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.data.customer_name, "Sample Customer");
  assert.deepEqual(payload.data.measurements, []);
  assert.equal(h.calls(), 1);
  assert.equal(h.reservations(), 1);
});
test("blank model extraction gives photo guidance rather than an empty successful form", async () => {
  const response = await harness({ reply: {} }).scan();
  assert.equal(response.status, 422);
  assert.match((await response.json()).error, /brighter photo/i);
});
test("provider failures do not disclose upstream diagnostics", async () => {
  const response = await harness({ providerStatus: 401 }).scan();
  assert.equal(response.status, 502);
  assert.doesNotMatch(
    await response.text(),
    /private-provider-diagnostic|test-only-key/,
  );
});
test("missing provider configuration and denied access cannot spend inference quota", async () => {
  for (const options of [{ key: "" }, { denied: true }]) {
    const h = harness(options),
      response = await h.scan();
    assert.equal(response.status, options.denied ? 403 : 503);
    assert.equal(h.calls(), 0);
    assert.equal(h.reservations(), 0);
  }
});
test("scan rate limits include a retry interval and never invoke the provider", async () => {
  const h = harness({ rateLimited: true }),
    response = await h.scan();
  assert.equal(response.status, 429);
  assert.equal(response.headers.get("Retry-After"), "30");
  assert.equal(h.calls(), 0);
});
test("provider timeouts return a recoverable response", async () => {
  const response = await harness({ timeout: true }).scan();
  assert.equal(response.status, 504);
  assert.match((await response.json()).error, /try again/i);
});
