import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { estimateInvoicePaymentState } from "../lib/estimate-invoice-payment.ts";
import { buildWorkspaceHref } from "../lib/workspace-tools.ts";
const require = createRequire(import.meta.url);
const ts = require("typescript");

function loadRoute(fileName, mocks, fetch) {
  const source = readFileSync(new URL(`../${fileName}`, import.meta.url), "utf8");
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  assert.equal(diagnostics.length, 0, fileName);
  const exports = {};
  runInNewContext(outputText, {
    exports, URL, URLSearchParams, AbortController, fetch,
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

test("client expense reads, create and job link stay in the selected workspace", () => {
  const requests = [];
  const buttons = new Map();
  const effects = [];
  let jobHref;
  const jsx = (tag, props) => {
    if (tag === "button") buttons.set(props.children, props.onClick);
    return props;
  };
  const { default: Expenses } = loadRoute("app/app/expenses/business-expenses-manager.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useState: (initial) => [initial, () => {}],
      useRef: (current) => ({ current }),
      useMemo: (compute) => compute(),
      useDeferredValue: (value) => value,
      useEffect: (effect) => effects.push(effect),
    },
    "next/navigation": { useRouter: () => ({ push: (href) => { jobHref = href; } }) },
    "next-intl": { useLocale: () => "en" },
    "@/lib/workspace-tools": { buildWorkspaceHref },
    "@/lib/business-expenses": { businessExpenseCategorySuggestions: [] },
    "@/lib/job-records": {},
    "@/lib/finance-register-page": {},
    "@/lib/scoped-reference-picker": { retainSelectedReferenceOptions: () => [] },
    "../_lib/use-scoped-reference-search": { useScopedReferenceSearch: () => ({ active: false }) },
    "../_lib/finance-register-controls": { default: "controls" },
  }, async (path, options) => {
    requests.push({ url: new URL(path, "http://localhost"), ...options });
    return { ok: true, json: async () => ({ ok: true, jobs: [], purchaseOrders: [], expenses: [] }) };
  });
  Expenses({ orgId: "org-b", orgName: "Other studio", mobile: true, canManage: true, initialJobId: "job-b" });
  for (const effect of effects) effect();
  buttons.get("Create Expense")();
  buttons.get("Open Operational Job")();
  const gets = requests.filter((request) => request.method === "GET");
  assert.deepEqual(gets.map(({ url }) => url.pathname).sort(), ["/api/business-expenses", "/api/jobs", "/api/purchase-orders"]);
  for (const { url } of gets) assert.equal(url.searchParams.get("orgId"), "org-b", url.pathname);
  const create = requests.find((request) => request.method === "POST");
  assert.equal(create.url.pathname, "/api/business-expenses");
  assert.equal(JSON.parse(create.body).orgId, "org-b");
  assert.equal(jobHref, "/app/jobs/records/job-b?orgId=org-b&mobile=1");
});

test("client invoice print returns to the same workspace and phone mode", async () => {
  const jsx = (tag, props) => ({ tag, ...props });
  const { default: Print } = loadRoute("app/app/invoices/[invoiceId]/print/page.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "next/navigation": {},
    "../../../_lib/portal-scope": {
      getParam: (value) => value || "",
      resolveAppScope: async ({ requestedOrgId }) => ({ orgId: requestedOrgId, internalUser: false }),
    },
    "../../../_lib/portal-viewer": { requireAppPageViewer: async () => ({ internalUser: false, calendarAccessRole: "OWNER" }) },
    "@/lib/workspace-tools": { buildWorkspaceHref },
    "@/lib/prisma": { prisma: { invoice: { findFirst: async ({ where }) => ({
      id: where.id, org: { id: where.orgId }, customer: { name: "Test customer" },
      issueDate: new Date(), dueDate: new Date(), subtotal: 10, taxRate: 0, taxAmount: 0, total: 10, lineItems: [],
    }) } } },
    "@/lib/invoices": { getInvoiceActionContext: () => ({}), getInvoiceReadJobContext: () => ({}), formatInvoiceNumber: () => "INV-1" },
    "@/lib/organization-logo": { resolveOrganizationLogoUrlBestEffort: async () => null },
    "@/lib/invoice-template": { normalizeInvoiceTemplate: () => null },
    "../../../_components/invoice-preview": { default: "preview" },
    "./invoice-print-toolbar": { default: "toolbar" },
  });
  for (const mobile of ["1", "0"]) {
    const page = await Print({
      params: Promise.resolve({ invoiceId: "inv-b" }),
      searchParams: Promise.resolve({ orgId: "org-b", mobile, autoprint: "1" }),
    });
    assert.equal(page.children[0].backHref, "/app/invoices/inv-b?orgId=org-b" + (mobile === "1" ? "&mobile=1" : ""));
  }
});

test("recurring billing keeps the selected workspace and distinguishes successful redirects from provider failures", async () => {
  const actions = new Map();
  const links = [];
  const errors = [];
  const viewer = { internalUser: false, calendarAccessRole: "OWNER" };
  const customer = { id: "customer-b", name: "Sample" };
  const plan = { id: "plan-b", customer, charges: [], status: "DRAFT" };
  const jsx = (tag, props) => {
    if (tag === "form") actions.set(props.action.name, props);
    if (tag === "link") links.push(props.href);
    return props;
  };
  let fail = false;
  const provider = async () => { if (fail) throw Error("test failure"); };
  const page = loadRoute("app/app/invoices/recurring/page.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "next/link": { default: "link" },
    "next/headers": { headers: async () => new Headers({ host: "localhost" }) },
    "next/navigation": { redirect: (path) => { throw Error(path); } },
    "next/cache": { revalidatePath: () => {} },
    "../../_lib/portal-scope": {
      getParam: (value) => value || "",
      resolveAppScope: async ({ requestedOrgId }) => ({ orgId: requestedOrgId, internalUser: false }),
      requireAppOrgActor: async () => viewer,
    },
    "../../_lib/portal-viewer": { requireAppPageViewer: async () => viewer },
    "@/components/forms/pending-submit-button": { default: "button" },
    "@/lib/workspace-tools": { buildWorkspaceHref },
    "@/lib/prisma": { prisma: {
      organization: { findUnique: async () => ({ id: "org-b" }) },
      organizationStripeConnection: { findUnique: async () => ({ status: "ACTIVE" }) },
      customer: { findMany: async () => [customer], findFirst: async () => customer },
      recurringServicePlan: {
        findMany: async () => [plan], create: async () => plan,
        update: async ({ data }) => errors.push(data.lastError),
      },
    } },
    "@/lib/urls": {},
    "@/lib/hq": { formatLabel: String },
    "@/lib/stripe-client": { isStripeWebhookConfigured: () => true },
    "@/lib/stripe-recurring": { createRecurringCheckoutSessionForPlan: provider, cancelRecurringPlan: provider },
    "@/lib/recurring-billing": {
      isRecurringBillingInterval: () => true, recurringBillingIntervalOptions: ["MONTH"],
      formatRecurringIntervalLabel: () => "Monthly", formatRecurringChargeLabel: () => "$10",
    },
    "@/lib/invoices": { parseMoneyInput: () => ({ lte: () => false }) },
  });
  await page.default({ searchParams: Promise.resolve({ orgId: "org-b", mobile: "1" }) });
  assert.deepEqual(links, ["/app/invoices?orgId=org-b&mobile=1", "/app/settings/integrations?orgId=org-b&mobile=1"]);
  const path = "/app/invoices/recurring?orgId=org-b&mobile=1&";
  for (const [action, saved, error] of [
    ["createRecurringPlanAction", "created", "checkout-failed"],
    ["regenerateCheckoutAction", "checkout", "checkout-failed"],
    ["cancelRecurringPlanAction", "canceled", "cancel-failed"],
  ]) {
    const form = actions.get(action);
    const data = new FormData();
    for (const field of form.children) if (field?.type === "hidden") data.set(field.name, field.value);
    data.set("name", "Example plan");
    data.set("intervalCount", "1");
    data.set("interval", "MONTH");
    data.set("amount", "10");
    data.set("customerId", customer.id);
    fail = false;
    await assert.rejects(form.action(data), { message: path + "saved=" + saved });
    fail = true;
    await assert.rejects(form.action(data), { message: path + "error=" + error });
  }
  assert.equal(errors.length, 1, "only the rejected plan creation records a provider error");
});

test("read-only users see the invoice, history and PDF without send, edit or payment controls", async () => {
  const tags = [];
  const jsx = (tag, props) => { tags.push({ tag, props }); return props; };
  const money = { toString: () => "10", gt: () => true, lte: () => false };
  const date = new Date();
  const invoice = {
    id: "inv-b", org: { id: "org-b", name: "Example" }, customer: { name: "Sample" },
    invoiceNumber: "INV-1", status: "SENT", updatedAt: date, issueDate: date, dueDate: date,
    checkoutSessions: [], payments: [], lineItems: [], collectionAttempts: [],
    total: money, subtotal: money, taxRate: money, taxAmount: money, amountPaid: money, balanceDue: money,
  };
  const route = loadRoute("app/app/invoices/[invoiceId]/page.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "next/link": { default: "link" },
    "next/headers": {}, "next/cache": {}, "next/navigation": {},
    "@/lib/workspace-tools": { buildWorkspaceHref },
    "@/components/invoices/invoice-contracts-panel": { default: "contracts" },
    "@/components/invoices/send-invoice-modal": { default: "send" },
    "@/components/forms/pending-submit-button": { default: "submit" },
    "@/lib/prisma": { prisma: { invoice: { findFirst: async () => invoice } } },
    "@/lib/invoices": {
      formatCurrency: String, formatInvoiceNumber: String, toMoneyDecimal: String, taxRateToPercent: String,
      getInvoiceActionContext: () => ({}), getInvoiceReadJobContext: () => ({}), shouldRenderInvoicePaidIndicator: () => false,
    },
    "@/lib/invoice-collections": {
      canSendInvoiceReminder: () => true, hasInvoiceReminderHistory: () => false, summarizeInvoiceCollectionHistory: () => ({}),
    },
    "@/lib/invoice-template": { normalizeInvoiceTemplate: () => null },
    "@/lib/organization-logo": { resolveOrganizationLogoUrlBestEffort: async () => null },
    "@/lib/meta-capi": {}, "@/lib/calendar/dates": {}, "@/lib/urls": {},
    "@/lib/stripe-invoice-payments": { isInvoiceOnlinePaymentReady: () => true },
    "@/lib/stripe-client": { isStripeWebhookConfigured: () => true },
    "@/lib/hq": { formatDateTime: String, formatLabel: String },
    "../../_lib/portal-scope": { getParam: (value) => value || "", resolveAppScope: async () => ({ orgId: "org-b" }) },
    "../../_lib/portal-viewer": { requireAppPageViewer: async () => ({ internalUser: false, calendarAccessRole: "READ_ONLY" }) },
    "../../_components/invoice-preview": { default: "preview" },
  });
  await route.default({ params: Promise.resolve({ invoiceId: invoice.id }) });
  assert.ok(tags.some(({ tag }) => tag === "preview"));
  assert.ok(tags.some(({ props }) => props.children === "Payment History"));
  assert.ok(tags.some(({ props }) => props.href === "/api/invoices/inv-b/pdf"));
  assert.ok(!tags.some(({ tag, props }) => tag === "form" || tag === "send" || props.delivery));
});
