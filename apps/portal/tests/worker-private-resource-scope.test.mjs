import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
const require = createRequire(import.meta.url);
const ts = require("typescript");

function load(path, mocks = {}) {
  const { outputText, diagnostics } = ts.transpileModule(
    readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
    { fileName: path, reportDiagnostics: true, compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    } },
  );
  assert.equal(diagnostics.length, 0, path);
  const exports = {};
  runInNewContext(outputText, { exports, require: (id) => {
    if (!Object.hasOwn(mocks, id)) throw Error(`Unexpected import: ${id}`);
    return mocks[id];
  } }, { filename: path });
  return exports;
}
function plain(value) { return JSON.parse(JSON.stringify(value)); }
class AppApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
const scopes = load("lib/job-worker-scope.ts");
function actor(role, orgId = "company-a", internalUser = false) {
  return { id: "crew-member-a", internalUser, orgId, calendarAccessRole: role,
    accessibleOrgs: [{ orgId, effectiveOrgRole: role, agencyId: null, accessSource: "direct" }] };
}
function permissions(rows = {}) {
  const queries = [];
  const prisma = Object.fromEntries(["lead","job","photo"].map((kind) => [kind, {
    findFirst: async ({ where }) => { queries.push([kind, plain(where)]); return rows[kind] || null; },
  }]));
  const api = load("lib/app-api-permissions.ts", {
    "next-auth": {}, "@/lib/auth": {}, "@/lib/app-api-error": { AppApiError },
    "@/lib/prisma": { prisma }, "@/lib/session": {},
    "@/lib/app-api-org-access": {}, "@/lib/job-worker-scope": scopes,
  });
  return { api, queries };
}

test("worker job predicate requires same workspace and a record-specific grant", () => {
  const predicate = plain(scopes.workerJobScope("company-a", "crew-member-a"));
  assert.equal(predicate.orgId, "company-a");
  assert.deepEqual(predicate.OR.map(Object.keys), [
    ["createdByUserId"], ["lead"], ["sourceEstimate"], ["linkedEstimate"], ["calendarEvents"],
  ]);
  assert.equal(predicate.OR[1].lead.is.orgId, "company-a");
  assert.equal(predicate.OR[4].calendarEvents.some.orgId, "company-a");
  assert.equal(JSON.stringify(predicate).includes("customerId"), false);
});
test("job reads and writes accept only a worker with an authorized job; admins remain scoped", async () => {
  const { api, queries } = permissions({ job: { id: "job-a" } });
  for (const write of [false, true]) await api.assertOperationalJobAccess({
    actor: actor("WORKER"), orgId: "company-a", jobId: "job-a", write,
  });
  assert.equal(queries.length, 2);
  assert.ok(queries.every(([kind, where]) => kind === "job" && where.id === "job-a" && where.orgId === "company-a"));
  await api.assertOperationalJobAccess({ actor: actor("ADMIN"), orgId: "company-a", jobId: "job-a", write: true });
  await assert.rejects(api.assertOperationalJobAccess({
    actor: actor("ADMIN"), orgId: "company-b", jobId: "job-b",
  }), { status: 403 });
  await assert.rejects(api.assertOperationalJobAccess({
    actor: actor("READ_ONLY"), orgId: "company-a", jobId: "job-a", write: true,
  }), { status: 403 });
  assert.equal(queries.length, 2);
  await assert.rejects(permissions().api.assertOperationalJobAccess({
    actor: actor("WORKER"), orgId: "company-a", jobId: "job-a", write: true,
  }), { status: 404 });
});
test("private worker photo grants require an assigned lead or the worker's own receipt", async () => {
  const { api, queries } = permissions({ photo: { id: "photo-a" }, lead: { id: "lead-a" } });
  await api.assertCanReadStoredPhoto({ actor: actor("WORKER"), orgId: "company-a", photoId: "photo-a" });
  await api.assertCanReadLeadAttachment({ actor: actor("WORKER"), orgId: "company-a", leadId: "lead-a" });
  const [, photo] = queries[0];
  assert.equal(photo.id, "photo-a");
  assert.equal(photo.orgId, "company-a");
  assert.equal(photo.OR[0].leadPhotos.some.lead.is.orgId, "company-a");
  assert.deepEqual(photo.OR[1].expenseReceipts.some, { orgId: "company-a", createdByUserId: "crew-member-a" });
  assert.equal(queries[1][1].id, "lead-a");
  await assert.rejects(permissions().api.assertCanReadStoredPhoto({
    actor: actor("WORKER"), orgId: "company-a", photoId: "photo-a",
  }), { status: 404 });
  await assert.rejects(api.assertCanReadStoredPhoto({
    actor: actor("WORKER"), orgId: "company-b", photoId: "photo-b",
  }), { status: 403 });
  assert.equal(queries.length, 2);
});

test("public estimates do not echo an unexpected internal failure to customers", async () => {
  const fakeInternal = "fictional internal service message";
  const functions = ["getEstimateShareByToken", "recordEstimateShareView", "approveEstimateShare", "declineEstimateShare"];
  const fixtures = ["route.ts", "view/route.ts", "approve/route.ts", "decline/route.ts"];
  for (const f of fixtures) {
    const mod = load(`app/api/estimate-share/[token]/${f}`, {
      "next/server": { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
      "@/lib/app-api-permissions": { AppApiError },
      "@/lib/app-api-error": { AppApiError },
      "@/lib/estimate-share-store": Object.fromEntries(functions.map((name) => [name, async () => { throw Error(fakeInternal); }])),
      "@/lib/telemetry": { capturePortalError: async () => {} },
    });
    const result = await (mod.GET ?? mod.POST)({ json: async () => ({}) }, { params: Promise.resolve({ token: "fictional" }) });
    assert.equal(result.status, 500, f);
    assert.equal(JSON.stringify(result.body).includes(fakeInternal), false, f);
  }
});

test("the server does not return or sign private photo data without authorization", async () => {
  const calls = [];
  const mod = load("app/api/photos/[photoId]/signed-url/route.ts", {
    "next/server": { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200, headers: options?.headers }) } },
    "@aws-sdk/client-s3": { GetObjectCommand: class {} },
    "@aws-sdk/s3-request-presigner": { getSignedUrl: async () => { calls.push("sign"); return "fictional-url"; } },
    "@/lib/app-api-permissions": {
      AppApiError, requireAppApiActor: async () => actor("WORKER"),
      assertCanReadStoredPhoto: async () => { calls.push("permission"); throw new AppApiError("Photo not found.", 404); },
    },
    "@/lib/photo-storage": { getPhotoStorageRecord: async () => ({
      id: "photo-a", orgId: "company-a", imageDataUrl: "fictional-data",
    }) },
    "@/lib/r2": { isR2Configured: () => true },
    "@/lib/rate-limit": { checkSlidingWindowLimit: async () => ({ ok: true }) },
  });
  const response = await mod.GET({}, { params: Promise.resolve({ photoId: "photo-a" }) });
  assert.equal(response.status, 404);
  assert.equal(JSON.stringify(response.body).includes("fictional-data"), false);
  assert.equal(response.headers["Cache-Control"], "private, no-store");
  assert.deepEqual(calls, ["permission"]);
});
