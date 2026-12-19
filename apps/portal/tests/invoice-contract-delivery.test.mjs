import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { createHash, randomBytes } from "node:crypto";
import * as contractHelpers from "../lib/invoice-contracts.ts";

const code = ts.transpileModule(
  readFileSync(new URL("../lib/invoice-delivery.ts", import.meta.url), "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const storeCode = ts.transpileModule(
  readFileSync(
    new URL("../lib/invoice-contract-store.ts", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;

test("delivery refuses changed attachments, including an unexpected attachment on a PDF-only send", async () => {
  const exports = {};
  let links = 0;
  const modules = {
    "server-only": {},
    "node:crypto": { createHash, randomBytes },
    "@prisma/client": { Prisma: {} },
    "@/lib/app-api-permissions": {
      AppApiError: class extends Error {
        constructor(message, status) {
          super(message);
          this.status = status;
        }
      },
    },
    "@/lib/invoice-contracts": contractHelpers,
    "@/lib/prisma": {
      prisma: {
        invoice: {
          findUnique: async () => ({
            id: "invoice1",
            invoiceNumber: "1043",
            issueDate: new Date("2026-11-17"),
            dueDate: new Date("2026-12-01"),
            subtotal: 100,
            taxAmount: 0,
            total: 100,
            customer: { name: "Avery Morgan" },
            org: { name: "Cedar & Stone" },
            lineItems: [],
          }),
        },
        invoiceContract: {
          findMany: async () => [
            {
              id: "active-contract",
              createdAt: new Date(),
              invoiceSnapshot: {},
            },
          ],
        },
        invoiceContractLink: {
          create: async () => {
            links++;
          },
        },
      },
    },
  };
  vm.runInNewContext(storeCode, { exports, require: (name) => modules[name] });
  for (const ids of [[], ["removed-contract"]]) {
    await assert.rejects(
      exports.createInvoiceContractDeliveryLinks(
        "invoice1",
        "https://example.test",
        ids,
      ),
      (error) =>
        error.status === 409 &&
        /attached agreements changed/i.test(error.message),
    );
  }
  assert.equal(links, 0);
});
function harness({ stale = false, payDuringSend = false } = {}) {
  let storedStatus = "DRAFT";
  const sent = [];
  let pdfs = 0;
  class AppApiError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  const value = (n) => ({ gt: (x) => n > x, toString: () => String(n) });
  const invoice = {
    id: "invoice1",
    orgId: "org1",
    legacyLeadId: null,
    sourceJobId: null,
    invoiceNumber: "1043",
    status: "DRAFT",
    dueDate: new Date("2026-12-01"),
    issueDate: new Date("2026-11-17"),
    balanceDue: value(4850),
    total: value(4850),
    subtotal: value(4850),
    taxRate: value(0),
    taxAmount: value(0),
    amountPaid: value(0),
    notes: null,
    org: {
      name: "Cedar & Stone",
      legalName: null,
      email: "office@example.com",
      logoPhotoId: null,
      phone: null,
      invoiceTemplate: "classic",
    },
    customer: { name: "Avery <Morgan>", email: "avery@example.com" },
    sourceJob: null,
    legacyLead: null,
    lineItems: [],
    checkoutSessions: [],
  };
  const db = {
    invoice: {
      findUnique: async () => ({ ...invoice, status: storedStatus }),
      updateMany: async ({ where, data }) => {
        if (where.id !== invoice.id || where.status !== storedStatus) return { count: 0 };
        storedStatus = data.status;
        return { count: 1 };
      },
      update: async ({ data }) => {
        storedStatus = data.status ?? storedStatus;
        return {
          sentAt: data.sentAt,
          status: storedStatus,
          reminderCount: 0,
          lastReminderSentAt: null,
        };
      },
    },
    $transaction: async (callback) => callback(db),
    $queryRaw: async () => [{ exists: false }],
  };
  const modules = {
    "server-only": {},
    "node:buffer": { Buffer },
    "@aws-sdk/client-s3": { GetObjectCommand: class {} },
    pngjs: { PNG: {} },
    "@prisma/client": { Prisma: {} },
    "@/lib/app-api-permissions": { AppApiError },
    "@/lib/calendar/dates": {
      formatDateTimeForDisplay: () => "December 1, 2026",
    },
    "@/lib/invoice-collections": { canSendInvoiceReminder: () => true },
    "@/lib/invoice-template": { normalizeInvoiceTemplate: (x) => x },
    "@/lib/invoice-pdf": {
      buildInvoicePdfV2: async () => {
        pdfs++;
        return Buffer.from("invoice PDF");
      },
    },
    "@/lib/mailer": {
      sendEmail: async (message) => {
        sent.push(message);
        if (payDuringSend) storedStatus = "PAID";
      },
    },
    "@/lib/invoice-contract-store": {
      createInvoiceContractDeliveryLinks: async () => {
        if (stale)
          throw new AppApiError(
            "The invoice changed. Attach a fresh contract.",
            409,
          );
        return [
          {
            title: "Project <Agreement> & scope",
            signed: false,
            url: "https://example.test/invoice-contract/secret?x=1&y=2",
          },
          {
            title: "Signed agreement",
            signed: true,
            url: "https://example.test/invoice-contract/signed",
          },
        ];
      },
    },
    "@/lib/prisma": { prisma: db },
    "@/lib/stripe-invoice-payments": {
      ensureInvoiceCheckoutSessionForInvoice: async () => ({
        checkoutUrl: "https://pay.example.test/checkout",
      }),
    },
    "@/lib/telemetry": { trackPortalEvent: async () => {} },
    "@/lib/invoices": {
      DEFAULT_INVOICE_TERMS: "DUE_ON_RECEIPT",
      formatCurrency: () => "$4,850.00",
      formatInvoiceNumber: (x) => `INV-${x}`,
      getInvoiceReadJobContext: () => ({ primaryLabel: "Patio" }),
      normalizeInvoiceTerms: () => "DUE_ON_RECEIPT",
      buildInvoiceWorkerLeadAccessWhere: () => ({}),
    },
    "@/lib/photo-storage": {},
    "@/lib/r2": {},
  };
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    Buffer,
    Date,
    console,
    require: (name) => {
      if (!(name in modules)) throw new Error(`Unexpected import ${name}`);
      return modules[name];
    },
  });
  return {
    api: exports,
    sent,
    get pdfs() {
      return pdfs;
    },
  };
}
test("invoice email includes PDF, payment link, unsigned signing links and signed-record links safely", async () => {
  const h = harness();
  const result = await h.api.sendInvoiceDelivery({
    invoiceId: "invoice1",
    baseUrl: "https://example.test",
    customMessage: "Hello <script>unsafe</script>",
  });
  assert.equal(result.success, true);
  assert.equal(result.status, "SENT");
  assert.equal(h.sent.length, 1);
  const mail = h.sent[0];
  assert.equal(mail.attachments[0].contentType, "application/pdf");
  assert.match(mail.text, /Review & sign: Project <Agreement> & scope/);
  assert.match(mail.text, /View signed contract: Signed agreement/);
  assert.match(mail.html, /Project &lt;Agreement&gt; &amp; scope/);
  assert.match(mail.html, /x=1&amp;y=2/);
  assert.match(mail.html, /&lt;script&gt;unsafe&lt;\/script&gt;/);
  assert.doesNotMatch(mail.html, /<script>/);
  assert.match(mail.html, /Pay Invoice Online/);
  assert.match(mail.html, /Review &amp; sign contract|Review & sign contract/);
  assert.match(mail.html, /View signed record/);
});
test("a changed invoice is stopped before rendering or emailing an outdated agreement", async () => {
  const h = harness({ stale: true });
  await assert.rejects(
    h.api.sendInvoiceDelivery({
      invoiceId: "invoice1",
      baseUrl: "https://example.test",
    }),
    (e) => e.status === 409,
  );
  assert.equal(h.sent.length, 0);
  assert.equal(h.pdfs, 0);
});

test("invoice delivery preserves a payment recorded while the email was sending", async () => {
  const h = harness({ payDuringSend: true });
  const result = await h.api.sendInvoiceDelivery({
    invoiceId: "invoice1",
    baseUrl: "https://example.test",
  });
  assert.equal(result.success, true);
  assert.equal(result.status, "PAID");
  assert.equal(h.sent.length, 1);
});
