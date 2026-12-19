import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const { Prisma } = require("@prisma/client");

const source = readFileSync(
  new URL("../lib/stripe-invoice-payments.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
});
const account = "acct_test";
const metadata = { paymentFlow: "invoice", invoiceId: "invoice" };
const completed = {
  id: "cs_original",
  mode: "payment",
  metadata,
  payment_status: "paid",
  amount_total: 12500,
  payment_intent: "pi_original",
  currency: "usd",
  url: null,
};
const failure = {
  id: completed.payment_intent,
  metadata,
  status: "requires_payment_method",
  last_payment_error: { message: "Declined" },
};
const invoice = {
  id: metadata.invoiceId,
  orgId: "org",
  invoiceNumber: "INV-1",
  balanceDue: new Prisma.Decimal(125),
  customer: { name: "Sample" },
  org: {
    name: "Studio",
    stripeConnection: { status: "ACTIVE", stripeAccountId: account },
  },
};
function openSession(id) {
  return {
    id,
    stripeCheckoutSessionId: id,
    invoiceId: invoice.id,
    invoice,
    status: "OPEN",
    stripePaymentIntentId: null,
    checkoutUrl: "https://example.test/" + id,
    amount: invoice.balanceDue,
    currency: "usd",
    lastError: null,
    completedAt: null,
  };
}

function setup() {
  const sessions = [openSession(completed.id)];
  const payments = [];
  let recomputations = 0;
  const matches = (row, where) =>
    Object.entries(where).every(([key, expected]) => {
      if (key === "invoice")
        return expected.org.stripeConnection.is.stripeAccountId === account;
      if (key === "OR") return where.OR.some((clause) => matches(row, clause));
      if (expected?.not) return row[key] !== expected.not;
      if (expected?.lt) return row[key] < expected.lt;
      return row[key] === expected;
    });
  const db = {
    $transaction: async (fn) => fn(db),
    invoice: { findFirst: async () => invoice },
    invoiceCheckoutSession: {
      findUnique: async ({ where }) =>
        sessions.find((s) => matches(s, where)) || null,
      findFirst: async ({ where }) =>
        sessions.findLast((s) => matches(s, where)) || null,
      findMany: async () => sessions.filter((s) => s.status === "OPEN"),
      create: async ({ data }) => {
        sessions.push(data);
        return data;
      },
      createMany: async ({ data: [row] }) => {
        if (
          sessions.some(
            (s) => s.stripeCheckoutSessionId === row.stripeCheckoutSessionId,
          )
        )
          return { count: 0 };
        sessions.push({ ...openSession(row.stripeCheckoutSessionId), ...row });
        return { count: 1 };
      },
      updateMany: async ({ where, data }) => {
        const rows = sessions.filter((s) => matches(s, where));
        for (const row of rows) Object.assign(row, data);
        return { count: rows.length };
      },
    },
    invoicePayment: {
      upsert: async ({ where, create, update }) => {
        const found = payments.find((p) => matches(p, where));
        if (found) Object.assign(found, update);
        else payments.push(create);
      },
    },
  };
  const modules = {
    "node:crypto": require("node:crypto"),
    "@prisma/client": { Prisma },
    "@/lib/prisma": { prisma: db },
    "@/lib/invoices": {
      recomputeInvoiceTotals: async () => {
        recomputations++;
      },
      formatInvoiceNumber: String,
      roundMoney: (value) => value.toDecimalPlaces(2),
      toMoneyDecimal: (value) => new Prisma.Decimal(value),
    },
    "@/lib/recurring-billing": { fromUnixSeconds: () => null },
    "@/lib/stripe-client": {
      isStripeWebhookConfigured: () => true,
      getStripeClient: () => ({
        checkout: {
          sessions: {
            create: async () => ({
              id: "cs_fresh",
              url: "https://example.test/fresh",
            }),
            expire: async () => ({ status: "expired" }),
          },
        },
      }),
    },
  };
  const api = {};
  runInNewContext(outputText, { exports: api, require: (key) => modules[key] });
  return { api, sessions, payments, recomputations: () => recomputations };
}

test("duplicate payment keeps its original timestamps, ledger entry and later open link", async () => {
  const { api, sessions, payments, recomputations } = setup();
  await api.syncInvoicePaymentFromCheckoutSession(completed, account);
  assert.equal(payments.length, 1);
  assert.equal(payments[0].amount.toFixed(2), "125.00");
  const paidAt = payments[0].date;
  const completedAt = sessions[0].completedAt;
  sessions.push(openSession("cs_after_payment"));
  await api.syncInvoicePaymentFromCheckoutSession(completed, account);
  assert.equal(payments.length, 1);
  assert.equal(payments[0].date, paidAt);
  assert.equal(sessions[0].completedAt, completedAt);
  assert.equal(sessions[1].status, "OPEN");
  assert.equal(recomputations(), 1);
});

test("late declines, expiration and unpaid notifications cannot reopen a paid checkout", async () => {
  const { api, sessions } = setup();
  await api.syncInvoiceCheckoutFailureFromPaymentIntent(failure, account);
  assert.equal(sessions[0].lastError, "Declined");
  await api.syncInvoicePaymentFromCheckoutSession(completed, account);
  await api.syncInvoiceCheckoutFailureFromPaymentIntent(failure, account);
  await api.markInvoiceCheckoutSessionExpired(completed, account);
  await api.syncInvoicePaymentFromCheckoutSession(
    { ...completed, payment_status: "unpaid" },
    account,
  );
  assert.equal(sessions[0].status, "COMPLETED");
  assert.equal(sessions[0].lastError, null);
});

test("replayed failure matches the original intent, never the replacement link", async () => {
  const { api, sessions } = setup();
  await api.syncInvoiceCheckoutFailureFromPaymentIntent(failure, account);
  await api.markInvoiceCheckoutSessionExpired(completed, account);
  sessions.push(openSession("cs_replacement"));
  await api.syncInvoiceCheckoutFailureFromPaymentIntent(failure, account);
  assert.equal(sessions[0].status, "EXPIRED");
  assert.equal(sessions[1].stripePaymentIntentId, null);
  assert.equal(sessions[1].lastError, null);
});

test("unpaid completion with no URL cannot record money or supply an empty link", async () => {
  const { api, payments } = setup();
  await api.syncInvoicePaymentFromCheckoutSession(
    { ...completed, payment_status: "unpaid" },
    account,
  );
  const result = await api.ensureInvoiceCheckoutSessionForInvoice({
    orgId: invoice.orgId,
    invoiceId: invoice.id,
    baseUrl: "https://example.test",
  });
  assert.equal(payments.length, 0);
  assert.equal(result.reused, false);
  assert.equal(result.checkoutUrl, "https://example.test/fresh");
});

test("events from another connected account do not update a matched session", async () => {
  const { api, sessions, payments } = setup();
  await api.syncInvoicePaymentFromCheckoutSession(completed, "acct_other");
  await api.syncInvoiceCheckoutFailureFromPaymentIntent(failure, "acct_other");
  assert.equal(sessions[0].status, "OPEN");
  assert.equal(sessions[0].lastError, null);
  assert.equal(payments.length, 0);
});

test("a delayed first failure stays with its replaced checkout even before the intent is known", async () => {
  const { api, sessions } = setup();
  const old = sessions[0];
  old.status = "EXPIRED";
  const replacement = openSession("cs_replacement");
  sessions.push(replacement);
  await api.syncInvoiceCheckoutFailureFromPaymentIntent(
    {
      ...failure,
      metadata: { ...metadata, invoiceCheckoutId: old.id },
    },
    account,
  );
  assert.equal(replacement.lastError, null);
  assert.equal(replacement.stripePaymentIntentId, null);
  await api.syncInvoiceCheckoutFailureFromPaymentIntent(
    {
      ...failure,
      metadata: { ...metadata, invoiceCheckoutId: replacement.id },
    },
    account,
  );
  assert.equal(replacement.lastError, "Declined");
});

test("an unscoped event cannot write a connected invoice", async () => {
  const { api, sessions, payments } = setup();
  await api.syncInvoicePaymentFromCheckoutSession(completed, null);
  await api.syncInvoiceCheckoutFailureFromPaymentIntent(failure, null);
  assert.equal(sessions[0].status, "OPEN");
  assert.equal(sessions[0].lastError, null);
  assert.equal(payments.length, 0);
});
