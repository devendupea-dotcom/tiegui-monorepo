import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { estimateInvoicePaymentState } from "../lib/estimate-invoice-payment.ts";
const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadRoute(fileName, mocks) {
  const source = readFileSync(new URL(`../${fileName}`, import.meta.url), "utf8");
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  assert.equal(diagnostics.length, 0, fileName);
  const exports = {};
  runInNewContext(outputText, {
    exports, URL, URLSearchParams,
    require: (id) => {
      if (id in mocks) return mocks[id];
      throw Error(`Unexpected import: ${id}`);
    },
  }, { filename: fileName });
  return exports;
}

const decimal = (value) => ({ toNumber: () => value, toString: () => String(value) });
const request = { params: Promise.resolve({ estimateId: "quote-1" }) };
class AppApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
function estimateDetailRoute(role, allowedOrg) {
  const seen = [];
  const route = loadRoute("app/api/estimates/[estimateId]/route.ts", {
    "next/server": { NextResponse: { json: (data, init) => ({ data, status: init?.status ?? 200 }) } },
    "@/lib/prisma": { prisma: {
      estimate: { findUnique: async () => ({ id: "quote-1", orgId: "org-a" }) },
      invoice: { findMany: async ({ where }) => {
        seen.push({ ...where });
        return [{ id: "invoice-1", invoiceNumber: "I-1", total: decimal(800), amountPaid: decimal(200), balanceDue: decimal(600) }];
      } },
    } },
    "@/lib/app-api-permissions": {
      AppApiError,
      requireAppApiActor: async () => ({ calendarAccessRole: role, internalUser: false }),
      assertOrgReadAccess: (_, orgId) => { if (allowedOrg !== orgId) throw new AppApiError("Forbidden", 403); },
    },
    "@/lib/estimates-store": { getEstimateForOrg: async ({ estimateId }) => ({ id: estimateId, status: "APPROVED" }) },
    "@/lib/estimate-invoice-payment": { estimateInvoicePaymentState },
    "@/lib/estimates": { serializeEstimateDetail: (data) => data },
    "@/lib/telemetry": { capturePortalError: async () => {} },
  });
  return { route, seen };
}

test("owner sees outstanding partial balance without changing quote approval", async () => {
  const { route, seen } = estimateDetailRoute("OWNER", "org-a");
  const result = await route.GET(new Request("http://localhost/api/estimates/quote-1"), request);
  assert.equal(result.status, 200);
  assert.deepEqual(seen, [{ orgId: "org-a", sourceEstimateId: "quote-1" }]);
  assert.equal(result.data.estimate.status, "APPROVED");
  assert.equal(result.data.invoicePayments[0].state, "partial");
  assert.equal(result.data.invoicePayments[0].balanceDue, 600);
});

test("foreign workspace and worker never query or receive private invoice snapshot", async () => {
  for (const [role, org, status] of [["OWNER", "org-b", 403], ["WORKER", "org-a", 200]]) {
    const { route, seen } = estimateDetailRoute(role, org);
    const result = await route.GET(new Request("http://localhost/api/estimates/quote-1"), request);
    assert.equal(result.status, status);
    assert.equal(result.data.invoicePayments, undefined);
    assert.equal(seen.length, 0);
  }
});

test("an estimate detail opened from another selected workspace does not render or load linked payments", async () => {
  const { route, seen } = estimateDetailRoute("OWNER", "org-a");
  const result = await route.GET(new Request("http://localhost/api/estimates/quote-1?orgId=org-b"), request);
  assert.equal(result.status, 404);
  assert.equal(result.data.estimate, undefined);
  assert.equal(result.data.invoicePayments, undefined);
  assert.deepEqual(seen, []);
  const sameOrg = await route.GET(new Request("http://localhost/api/estimates/quote-1?orgId=org-a"), request);
  assert.equal(sameOrg.status, 200);
  assert.equal(sameOrg.data.estimate.id, "quote-1");
});

test("saved estimate print view renders scoped line items, terms and total, not notes", async () => {
  const jsx = (tag, props) => ({ tag, ...props });
  const renderText = (node) => Array.isArray(node) ? node.map(renderText).join(" ") :
    node && typeof node === "object" ? renderText(node.children) :
      typeof node === "string" || typeof node === "number" ? String(node) : "";
  const seen = [];
  const viewer = [];
  const route = loadRoute("app/app/estimates/[estimateId]/print/page.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "next/navigation": { notFound: () => { throw Error("not found"); } },
    "../../../_lib/portal-scope": {
      getParam: (value) => value || "",
      resolveAppScope: async ({ requestedOrgId }) => ({ orgId: requestedOrgId }),
    },
    "../../../_lib/portal-viewer": { requireAppPageViewer: async (input) => { viewer.push(input.orgId); } },
    "@/lib/estimates": { formatEstimateCurrency: (value) => `$${value.toFixed(2)}` },
    "./print-toolbar": { default: "toolbar" },
    "./print.module.css": { default: {} },
    "@/lib/prisma": { prisma: { estimate: { findFirst: async ({ where, select }) => {
      seen.push({ ...where });
      assert.equal(select.notes, undefined);
      return where.orgId === "org-a" ? {
        estimateNumber: "Q-001", title: "Gravel patio", customerName: "Example customer", status: "DRAFT",
        createdAt: new Date("2026-11-22"), subtotal: decimal(800), tax: decimal(80), total: decimal(880),
        terms: "Valid for 30 days", org: { name: "Example Landscapes" },
        lineItems: [{ id: "item-1", name: "Gravel delivery", quantity: decimal(1), unitPrice: decimal(800), total: decimal(800) }],
      } : null;
    } } } },
  });
  const html = renderText(await route.default({ ...request, searchParams: Promise.resolve({ orgId: "org-a" }) }));
  for (const value of ["Q-001", "Draft", "Gravel delivery", "Valid for 30 days", "$880.00"]) assert.ok(html.includes(value), value);
  await assert.rejects(route.default({ ...request, searchParams: Promise.resolve({ orgId: "org-b" }) }), /not found/);
  assert.deepEqual(seen, [{ id: "quote-1", orgId: "org-a" }, { id: "quote-1", orgId: "org-b" }]);
  assert.deepEqual(viewer, ["org-a", "org-b"]);
});
