import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function compile(path) {
  return ts.transpileModule(fs.readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}
test("unexpected API failures expose a reference without query values or secrets", () => {
  const logs = [], exports = {};
  vm.runInNewContext(compile("../lib/inbox-api-error.ts"), { exports,
    require: () => ({ randomUUID: () => "test-reference", NextResponse: { json: (body, options) => ({ body, ...options }) } }),
    console: { error: (...args) => logs.push(args) },
  });
  const error = Object.assign(new Error("private query value"), { code: "P2024" });
  const response = exports.inboxServerError("thread.load", error, "Try again.");
  assert.equal(response.status, 500);
  assert.equal(response.body.reference, "test-reference");
  assert.match(response.body.error, /Try again/);
  assert.doesNotMatch(JSON.stringify([response, logs]), /private query value/);
  assert.equal(logs[0][1].code, "P2024");
});

test("thread limits reject invalid numbers before reading communication history", async () => {
  const exports = {};
  class AppApiError extends Error { constructor(message, status) { super(message); this.status = status; } }
  const common = {
    NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) }, AppApiError,
    requireAppApiActor: async () => ({ internalUser: true }), assertOrgReadAccess: () => {},
    deriveLeadBookingProjection: () => ({}),
    prisma: { lead: { findUnique: async () => ({ id: "lead", orgId: "org", events: [] }) },
      communicationEvent: { findMany: () => { throw Error("Invalid limit reached database"); } } },
  };
  vm.runInNewContext(compile("../app/api/inbox/conversations/[leadId]/events/route.ts"), { exports, require: () => common, URL, Date });
  for (const value of ["NaN", "Infinity", "1.5", "-1", "0", "", "9007199254740992"]) {
    const result = await exports.GET({ url: `https://test.invalid/events?limit=${value}` }, { params: Promise.resolve({ leadId: "lead" }) });
    assert.equal(result.status, 400, value);
  }
});
