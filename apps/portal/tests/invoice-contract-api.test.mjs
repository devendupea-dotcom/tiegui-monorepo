import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as validation from "../lib/invoice-contracts.ts";
const compile = (path) =>
  ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
function templateHarness({
  role = "OWNER",
  rate = true,
  org = "org1",
  failure = false,
} = {}) {
  class AppApiError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  const writes = [];
  const actor = {
    id: "actor1",
    orgId: org,
    internalUser: false,
    calendarAccessRole: role,
  };
  const permissions = {
    AppApiError,
    requireAppApiActor: async () => actor,
    resolveActorOrgId: async ({ requestedOrgId }) => {
      if (requestedOrgId && requestedOrgId !== org)
        throw new AppApiError("Forbidden", 403);
      return org;
    },
    assertOrgReadAccess: () => {},
    assertOrgWriteAccess: () => {
      if (role === "READ_ONLY") throw new AppApiError("Forbidden", 403);
    },
    canManageAnyOrgJobs: () => role === "OWNER" || role === "ADMIN",
  };
  const db = {
    invoiceContractTemplate: {
      count: async () => 0,
      findMany: async () => [],
      create: async ({ data, select }) => {
        if (failure) throw new Error("secret database diagnostics");
        writes.push(data);
        assert.equal(select.pdfData, undefined);
        return {
          id: "template1",
          title: data.title,
          body: data.body,
          pdfName: data.pdfName,
        };
      },
      updateMany: async (input) => {
        writes.push(input);
        return { count: 1 };
      },
    },
  };
  const modules = {
    "@/lib/prisma": { prisma: db },
    "@/lib/app-api-permissions": permissions,
    "@/lib/invoice-contracts": validation,
    "@/lib/rate-limit": { checkSlidingWindowLimit: async () => ({ ok: rate }) },
    "@/lib/invoice-contract-api": {
      contractJson: (data, status = 200) =>
        Response.json(data, {
          status,
          headers: { "Cache-Control": "private, no-store" },
        }),
      contractApiError: (e) =>
        Response.json(
          {
            ok: false,
            error:
              e instanceof AppApiError
                ? e.message
                : "Contracts couldn't be loaded or saved. Please try again.",
          },
          { status: e instanceof AppApiError ? e.status : 500 },
        ),
    },
  };
  const exports = {};
  vm.runInNewContext(compile("../app/api/contract-templates/route.ts"), {
    exports,
    Buffer,
    File,
    Date,
    URL,
    console,
    require: (name) => {
      if (!(name in modules)) throw new Error(`Unexpected import ${name}`);
      return modules[name];
    },
  });
  return { api: exports, writes, db };
}
function upload({
  pdf = true,
  type = "application/pdf",
  bytes = Buffer.from("%PDF-1.7\nfixture\n%%EOF"),
  orgId = "org1",
  body = "",
} = {}) {
  const data = new FormData();
  data.set("orgId", orgId);
  data.set("title", "Project agreement");
  data.set("body", body);
  if (pdf) data.set("pdf", new File([bytes], "contract.pdf", { type }));
  return new Request("https://example.test/api/contract-templates", {
    method: "POST",
    body: data,
  });
}
test("PDF contract upload stores private original bytes and returns only template metadata", async () => {
  const h = templateHarness();
  const r = await h.api.POST(upload());
  assert.equal(r.status, 201);
  const p = await r.json();
  assert.equal(p.template.pdfName, "contract.pdf");
  assert.equal("pdfData" in p.template, false);
  assert.ok(Buffer.isBuffer(h.writes[0].pdfData));
  assert.equal(h.writes[0].orgId, "org1");
  assert.match(r.headers.get("cache-control"), /no-store/);
});
test("contract upload rejects malformed, empty and oversized PDFs before persistence", async () => {
  for (const options of [
    { type: "text/html" },
    { bytes: Buffer.from("not a PDF") },
    { bytes: Buffer.alloc(0) },
    { bytes: Buffer.alloc(validation.CONTRACT_PDF_LIMIT + 1) },
  ]) {
    const h = templateHarness();
    const r = await h.api.POST(upload(options));
    assert.equal(r.status, 400);
    assert.equal(h.writes.length, 0);
  }
});
test("contract creation respects roles, workspace isolation and upload rate limits", async () => {
  for (const options of [
    { role: "WORKER" },
    { role: "READ_ONLY" },
    { org: "foreign" },
    { rate: false },
  ]) {
    const h = templateHarness(options);
    const r = await h.api.POST(upload());
    assert.ok([403, 429].includes(r.status));
    assert.equal(h.writes.length, 0);
  }
});
test("template failures do not expose database diagnostics", async () => {
  const h = templateHarness({ failure: true });
  const r = await h.api.POST(upload());
  assert.equal(r.status, 500);
  assert.doesNotMatch(await r.text(), /secret|diagnostics/);
});
test("text-only contracts are supported and archive never deletes signed copies", async () => {
  const h = templateHarness();
  const r = await h.api.POST(
    upload({ pdf: false, body: "The business's own agreement." }),
  );
  assert.equal(r.status, 201);
  assert.equal(h.writes[0].pdfData, null);
  const archived = await h.api.DELETE(
    new Request(
      "https://example.test/api/contract-templates?orgId=org1&id=template1",
      { method: "DELETE" },
    ),
  );
  assert.equal(archived.status, 200);
  assert.ok(h.writes[1].data.archivedAt instanceof Date);
  assert.equal(h.writes[1].where.orgId, "org1");
});
