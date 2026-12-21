import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { hashToken } from "../lib/tokens.ts";

function load(file, deps) {
  const source = readFileSync(new URL("../" + file + ".ts", import.meta.url), "utf8");
  const exports = {};
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(outputText, { exports, require: () => deps, URL, Response, Date, process: { env: {} } });
  return exports;
}

test("health never returns a stale session's internal access", async () => {
  const user = { id: "operator", role: "INTERNAL", mustChangePassword: false };
  const current = { ...user };
  const { healthOperator } = load("lib/health-access", {
    getServerSession: async () => ({ user }), prisma: { user: { findUnique: async () => current } },
  });
  assert.equal(await healthOperator(), "operator");
  current.role = "CLIENT";
  assert.equal(await healthOperator(), null);
  current.role = "INTERNAL";
  current.mustChangePassword = true;
  assert.equal(await healthOperator(), null);
});

test("HQ retry rejects forged or oversized inputs and refuses replays", async () => {
  const attempts = [];
  const { POST } = load("app/api/hq/health/retry/route", {
    normalizeEnvValue: () => "https://portal.example.test",
    healthOperator: async () => "internal", healthResponse: () => 200, healthError: status => status,
    retryHealthIssue: async (...args) => attempts.push(args) === 1,
  });
  const send = (data, headers) => POST(new Request("https://portal.example.test/api/hq/health/retry", {
    method: "POST", headers: { origin: "https://portal.example.test", "content-type": "application/json", ...headers },
    body: JSON.stringify(data),
  }));
  const input = { id: "consent:test" };
  assert.equal(await send(input, { origin: "https://other.example.test" }), 403);
  assert.equal(await send(input, { "sec-fetch-site": "cross-site" }), 403);
  assert.equal(await send(input, { "content-type": "text/plain" }), 415);
  assert.equal(await send({ id: "x".repeat(520) }), 413);
  assert.equal(await send({ ...input, orgId: "other" }), 400);
  assert.deepEqual(attempts, []);
  assert.equal(await send(input), 200);
  assert.deepEqual(attempts[0], [input.id, "internal"]);
  assert.equal(await send(input), 409);
});

test("health event storage records only a stable hash, resolves a matching replay and never changes webhook outcomes", async () => {
  const records = [];
  const { healthIncident, trackMaintenance } = load("lib/system-health-events", {
    hashToken, prisma: { systemHealthEvent: {
      upsert: async input => records.push(input), updateMany: async input => records.push(input),
    }, internalCronRunLog: { create: async () => { throw Error("offline"); } } },
  });
  await healthIncident("STRIPE_EVENT", "private-ref", true);
  await healthIncident("STRIPE_EVENT", "private-ref", false);
  await healthIncident("WEBSITE_INTAKE", "private-ref", true);
  assert.equal(records[0].where.id, records[1].where.id);
  assert.notEqual(records[0].where.id, records[2].where.id);
  assert.equal(records[1].where.resolvedAt, null);
  assert.ok(records[1].data.resolvedAt instanceof Date);
  assert.ok(!JSON.stringify(records).includes("private-ref"));
  assert.equal(await trackMaintenance("test", async () => 42), 42);
  await assert.rejects(trackMaintenance("test", async () => { throw Error("original error"); }), /original error/);
});

test("an unreadable service is unknown and cannot conceal failed checks in other areas", async () => {
  const { systemHealthReport, retryHealthIssue } = load("lib/system-health", {
    healthAreas: ["messaging", "intake"],
    prisma: {
      systemHealthEvent: { aggregate: async () => ({ _count: 1, _min: { createdAt: new Date() } }) },
      websiteLeadSubmissionReceipt: { aggregate: async () => ({ _count: 0, _min: { createdAt: null } }) },
    },
  });
  const report = await systemHealthReport("es", true);
  assert.equal(report.monitors[0].status, "unknown");
  assert.equal(report.monitors[1].status, "critical");
  assert.ok(report.issues[0].title.includes("formulario"));
  for (const id of ["charge:42", "sms:42", "https://bad.test", "consent:", "push:bad:", "push:" + "a".repeat(64) + ":oops"]) {
    assert.equal(await retryHealthIssue(id, "internal"), false);
  }
});
