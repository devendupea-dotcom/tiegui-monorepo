import test from "node:test";
import assert from "node:assert/strict";
import { prisma } from "../lib/prisma.ts";
import {
  syncRecurringPlanFromCheckoutSession as checkoutCompleted,
  syncRecurringPlanFromInvoicePaid as paid,
  syncRecurringPlanFromInvoicePaymentFailed as failed,
  syncRecurringPlanFromSubscription as subscriptionChanged,
} from "../lib/stripe-recurring.ts";

const account = "acct_example";
const metadata = {
  recurringServicePlanId: "plan",
  orgId: "org",
  customerId: "customer",
};
const checkout = {
  id: "cs_current",
  created: 100,
  subscription: "sub",
  customer: "cus",
  metadata,
  payment_status: "paid",
  client_reference_id: "plan",
};
const subscription = {
  id: "sub",
  customer: "cus",
  metadata,
  status: "active",
  items: { data: [{ current_period_end: 200 }] },
};
function invoice(start = 100) {
  return {
    id: "in_" + start,
    customer: "cus",
    currency: "usd",
    amount_due: 9123,
    amount_paid: 9123,
    status_transitions: { paid_at: start + 1 },
    parent: {
      subscription_details: { metadata: { ...metadata }, subscription: "sub" },
    },
    lines: { data: [{ period: { start, end: start + 100 } }] },
  };
}

// Intercept the whole transaction so these tests cannot read a configured database.
function setup(t) {
  const plan = {
    id: "plan",
    orgId: "org",
    customerId: "customer",
    status: "PENDING_ACTIVATION",
    stripeCheckoutSessionId: checkout.id,
    stripeSubscriptionId: null,
    stripeCustomerId: null,
  };
  const charges = [];
  const tx = {
    $queryRaw: async (_query, acct, match) =>
      acct === account &&
      [plan.id, plan.stripeSubscriptionId].includes(match.values[0])
        ? [{ id: plan.id }]
        : [],
    recurringServicePlan: {
      findUniqueOrThrow: async () => ({ ...plan }),
      findUnique: async () => null,
      update: async ({ data }) => Object.assign(plan, data),
    },
    recurringBillingCharge: {
      findUnique: async ({ where }) =>
        charges.find((c) => c.stripeInvoiceId === where.stripeInvoiceId),
      create: async ({ data }) => charges.push({ id: charges.length, ...data }),
      update: async ({ where, data }) => Object.assign(charges[where.id], data),
      findFirst: async ({ where }) =>
        charges.find(
          (c) =>
            c.recurringServicePlanId === where.recurringServicePlanId &&
            (where.periodStart
              ? c.periodStart >= where.periodStart.gte
              : c.periodEnd > where.periodEnd.gt),
        ),
    },
  };
  t.mock.method(prisma, "$transaction", async (fn) => fn(tx));
  return { plan, charges };
}

test("early payment is saved once and checkout fills in the start date", async (t) => {
  const { plan, charges } = setup(t);
  await paid(invoice(), account);
  assert.equal(plan.stripeSubscriptionId, "sub");
  assert.equal(plan.status, "ACTIVE");
  assert.equal(charges.length, 1);
  assert.equal(charges[0].amount.toFixed(2), "91.23");
  await checkoutCompleted(checkout, account);
  await paid(invoice(), account);
  assert.equal(charges.length, 1);
  assert.equal(plan.startsAt.getTime(), 100000);
  assert.equal(plan.nextBillingAt.getTime(), 200000);
});

test("failure, checkout, retry, stale failure never overwrite a settlement", async (t) => {
  const { plan, charges } = setup(t);
  await failed(invoice(), account);
  await checkoutCompleted(checkout, account);
  assert.equal(plan.status, "PAUSED");
  await paid(invoice(), account);
  await failed(invoice(), account);
  assert.equal(plan.status, "ACTIVE");
  assert.equal(charges.length, 1);
  assert.equal(charges[0].status, "SUCCEEDED");
  assert.equal(charges[0].failureCode, null);
});

test("cancellation is terminal while late receipts can still enter the ledger", async (t) => {
  const { plan, charges } = setup(t);
  await checkoutCompleted(checkout, account);
  await subscriptionChanged(
    { ...subscription, status: "canceled", canceled_at: 250 },
    account,
  );
  await paid(invoice(), account);
  await failed(invoice(), account);
  await checkoutCompleted(checkout, account);
  await subscriptionChanged(subscription, account);
  assert.equal(plan.status, "CANCELED");
  assert.equal(plan.nextBillingAt, null);
  assert.equal(plan.canceledAt.getTime(), 250000);
  assert.equal(charges[0].status, "SUCCEEDED");
});

test("an older billing cycle cannot undo renewal or clear a subsequent failure", async (t) => {
  const { plan, charges } = setup(t);
  await paid(invoice(200), account);
  await failed(invoice(100), account);
  await subscriptionChanged(subscription, account);
  assert.equal(plan.nextBillingAt.getTime(), 300000);
  assert.equal(plan.status, "ACTIVE");
  await failed(invoice(300), account);
  await paid(invoice(100), account);
  await paid(invoice(200), account);
  assert.equal(plan.status, "PAUSED");
  assert.equal(charges.length, 3);
});

test("unbound invoice needs matching connected account, plan, workspace and customer", async (t) => {
  const { plan, charges } = setup(t);
  for (const changes of [
    { orgId: "other" },
    { customerId: "other" },
    { recurringServicePlanId: "other" },
    { customerId: undefined },
    { orgId: undefined },
  ]) {
    const incoming = invoice();
    Object.assign(incoming.parent.subscription_details.metadata, changes);
    await paid(incoming, account);
  }
  await paid(invoice(), "acct_other");
  await paid(invoice(), null);
  await checkoutCompleted({ ...checkout, id: "cs_old" }, account);
  assert.equal(plan.stripeSubscriptionId, null);
  assert.equal(charges.length, 0);
});

test("an existing invoice cannot change plan ownership", async (t) => {
  const { plan, charges } = setup(t);
  const other = {
    stripeInvoiceId: invoice().id,
    recurringServicePlanId: "other",
    status: "FAILED",
  };
  charges.push({ ...other });
  await paid(invoice(), account);
  assert.deepEqual(charges, [other]);
  assert.equal(plan.status, "PENDING_ACTIVATION");
});

test("legacy invoice metadata and subscription fields can still identify an early payment", async (t) => {
  const { plan, charges } = setup(t);
  await paid(
    {
      ...invoice(),
      parent: null,
      subscription_details: { metadata },
      subscription: "sub",
    },
    account,
  );
  assert.equal(plan.status, "ACTIVE");
  assert.equal(charges[0].status, "SUCCEEDED");
});
