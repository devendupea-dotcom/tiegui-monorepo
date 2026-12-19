import {
  Prisma,
  type RecurringServicePlan,
  type RecurringServicePlanStatus,
} from "@prisma/client";
import type Stripe from "stripe";
import { prisma } from "@/lib/prisma";
import { toMoneyDecimal } from "@/lib/invoices";
import {
  fromUnixSeconds,
  mapStripeSubscriptionStatus,
  recurringIntervalToStripe,
} from "@/lib/recurring-billing";
import { getStripeClient } from "@/lib/stripe-client";

const CHECKOUT_MODE = "subscription";
const PLAN_METADATA_KEY = "recurringServicePlanId";

function centsFromMoney(value: Prisma.Decimal | number | string): number {
  return Number(
    toMoneyDecimal(value)
      .mul(100)
      .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
      .toString(),
  );
}

function getStripeAccountOptions(
  stripeAccountId: string,
): Stripe.RequestOptions {
  return {
    stripeAccount: stripeAccountId,
  };
}

export function shouldApplyRecurringCheckoutSessionCompletion(input: {
  planStatus: RecurringServicePlanStatus;
  savedCheckoutSessionId?: string | null;
  incomingCheckoutSessionId: string;
}): boolean {
  if (input.planStatus === "CANCELED" || !input.savedCheckoutSessionId) {
    return false;
  }

  return input.savedCheckoutSessionId === input.incomingCheckoutSessionId;
}

async function expireOpenRecurringCheckoutSession(input: {
  stripeCheckoutSessionId: string | null;
  stripeAccountId: string;
}) {
  if (!input.stripeCheckoutSessionId) {
    return;
  }

  const stripe = getStripeClient();
  const requestOptions = getStripeAccountOptions(input.stripeAccountId);
  const session = await stripe.checkout.sessions.retrieve(
    input.stripeCheckoutSessionId,
    {},
    requestOptions,
  );

  if (session.status === "complete") {
    throw new Error(
      "The previous recurring checkout link was already completed. Wait for Stripe webhook sync before changing this plan.",
    );
  }

  if (session.status !== "open") {
    return;
  }

  await stripe.checkout.sessions.expire(
    input.stripeCheckoutSessionId,
    {},
    requestOptions,
  );
}

async function getPlanStripeContext(input: { orgId: string; planId: string }) {
  const plan = await prisma.recurringServicePlan.findFirst({
    where: {
      id: input.planId,
      orgId: input.orgId,
    },
    include: {
      customer: {
        select: {
          id: true,
          name: true,
          email: true,
          phoneE164: true,
        },
      },
      org: {
        select: {
          id: true,
          name: true,
          stripeConnection: true,
        },
      },
    },
  });

  if (!plan) {
    throw new Error("Recurring plan not found.");
  }

  const stripeConnection = plan.org.stripeConnection;
  if (!stripeConnection || stripeConnection.status !== "ACTIVE") {
    throw new Error(
      "Stripe must be connected and ready for live charges before creating recurring billing.",
    );
  }

  return {
    plan,
    stripeConnection,
  };
}

async function ensureStripeCatalogForPlan(input: {
  plan: Awaited<ReturnType<typeof getPlanStripeContext>>["plan"];
  stripeAccountId: string;
}) {
  const stripe = getStripeClient();
  const requestOptions = getStripeAccountOptions(input.stripeAccountId);

  let stripeProductId = input.plan.stripeProductId;
  if (!stripeProductId) {
    const product = await stripe.products.create(
      {
        name: input.plan.name,
        description: input.plan.description || undefined,
        metadata: {
          [PLAN_METADATA_KEY]: input.plan.id,
          orgId: input.plan.orgId,
          customerId: input.plan.customerId,
        },
      },
      requestOptions,
    );
    stripeProductId = product.id;
  }

  let stripePriceId = input.plan.stripePriceId;
  if (!stripePriceId) {
    const price = await stripe.prices.create(
      {
        currency: input.plan.currency.toLowerCase(),
        unit_amount: centsFromMoney(input.plan.amount),
        recurring: {
          interval: recurringIntervalToStripe(input.plan.interval),
          interval_count: input.plan.intervalCount,
        },
        product: stripeProductId,
        metadata: {
          [PLAN_METADATA_KEY]: input.plan.id,
          orgId: input.plan.orgId,
          customerId: input.plan.customerId,
        },
      },
      requestOptions,
    );
    stripePriceId = price.id;
  }

  return {
    stripeProductId,
    stripePriceId,
  };
}

export async function createRecurringCheckoutSessionForPlan(input: {
  orgId: string;
  planId: string;
  baseUrl: string;
}) {
  const stripe = getStripeClient();
  const { plan, stripeConnection } = await getPlanStripeContext(input);

  if (plan.status === "CANCELED") {
    throw new Error("Canceled plans cannot generate a new checkout link.");
  }

  if (plan.stripeSubscriptionId) {
    throw new Error(
      "This recurring plan already has a Stripe subscription. Cancel the existing subscription before creating a new checkout link.",
    );
  }

  const catalog = await ensureStripeCatalogForPlan({
    plan,
    stripeAccountId: stripeConnection.stripeAccountId,
  });

  await expireOpenRecurringCheckoutSession({
    stripeCheckoutSessionId: plan.stripeCheckoutSessionId,
    stripeAccountId: stripeConnection.stripeAccountId,
  });

  const session = await stripe.checkout.sessions.create(
    {
      mode: CHECKOUT_MODE,
      client_reference_id: plan.id,
      success_url: `${input.baseUrl}/billing/recurring/${plan.id}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${input.baseUrl}/billing/recurring/${plan.id}/cancel`,
      customer_email: plan.customer.email || undefined,
      line_items: [
        {
          price: catalog.stripePriceId,
          quantity: 1,
        },
      ],
      billing_address_collection: "auto",
      metadata: {
        [PLAN_METADATA_KEY]: plan.id,
        orgId: plan.orgId,
        customerId: plan.customerId,
      },
      subscription_data: {
        metadata: {
          [PLAN_METADATA_KEY]: plan.id,
          orgId: plan.orgId,
          customerId: plan.customerId,
        },
      },
    },
    getStripeAccountOptions(stripeConnection.stripeAccountId),
  );

  if (!session.url) {
    throw new Error("Stripe did not return a hosted checkout URL.");
  }

  const updatedPlan = await prisma.recurringServicePlan.update({
    where: { id: plan.id },
    data: {
      stripeProductId: catalog.stripeProductId,
      stripePriceId: catalog.stripePriceId,
      stripeCheckoutSessionId: session.id,
      checkoutUrl: session.url,
      checkoutExpiresAt: fromUnixSeconds(session.expires_at),
      status: "PENDING_ACTIVATION",
      lastError: null,
    },
  });

  return {
    plan: updatedPlan,
    checkoutUrl: session.url,
  };
}

export async function cancelRecurringPlan(input: {
  orgId: string;
  planId: string;
}) {
  const { plan, stripeConnection } = await getPlanStripeContext(input);
  const now = new Date();

  if (!plan.stripeSubscriptionId) {
    await expireOpenRecurringCheckoutSession({
      stripeCheckoutSessionId: plan.stripeCheckoutSessionId,
      stripeAccountId: stripeConnection.stripeAccountId,
    });

    return prisma.recurringServicePlan.update({
      where: { id: plan.id },
      data: {
        status: "CANCELED",
        canceledAt: now,
        checkoutUrl: null,
        checkoutExpiresAt: null,
        lastError: null,
      },
    });
  }

  const stripe = getStripeClient();
  const subscription = await stripe.subscriptions.cancel(
    plan.stripeSubscriptionId,
    {},
    getStripeAccountOptions(stripeConnection.stripeAccountId),
  );

  return prisma.recurringServicePlan.update({
    where: { id: plan.id },
    data: {
      status: "CANCELED",
      canceledAt: fromUnixSeconds(subscription.canceled_at) || now,
      nextBillingAt: null,
      lastError: null,
      stripeCustomerId:
        typeof subscription.customer === "string"
          ? subscription.customer
          : subscription.customer?.id || plan.stripeCustomerId,
    },
  });
}

function getInvoicePeriodBounds(invoice: Stripe.Invoice): {
  periodStart: Date | null;
  periodEnd: Date | null;
} {
  const line = invoice.lines.data.find(
    (entry) => Boolean(entry.period?.start) || Boolean(entry.period?.end),
  );

  return {
    periodStart: fromUnixSeconds(line?.period?.start),
    periodEnd: fromUnixSeconds(line?.period?.end),
  };
}

function getStripeObjectId(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) {
    return value.trim();
  }

  if (
    value &&
    typeof value === "object" &&
    "id" in value &&
    typeof value.id === "string" &&
    value.id.trim()
  ) {
    return value.id.trim();
  }

  return null;
}

function getInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const parentSubscriptionId = getStripeObjectId(
    invoice.parent?.subscription_details?.subscription,
  );
  if (parentSubscriptionId) {
    return parentSubscriptionId;
  }

  return getStripeObjectId(
    (invoice as unknown as { subscription?: unknown }).subscription,
  );
}

function getInvoicePaymentIntentId(invoice: Stripe.Invoice): string | null {
  const paymentIntentId = getStripeObjectId(
    invoice.payments?.data.find(
      (payment) => payment.payment.type === "payment_intent",
    )?.payment.payment_intent,
  );
  if (paymentIntentId) {
    return paymentIntentId;
  }

  return getStripeObjectId(
    (invoice as unknown as { payment_intent?: unknown }).payment_intent,
  );
}

function getSubscriptionNextBillingAt(
  subscription: Stripe.Subscription,
): Date | null {
  const latestItemPeriodEnd = subscription.items.data.reduce<number | null>(
    (latest, item) => {
      if (!Number.isFinite(item.current_period_end)) {
        return latest;
      }
      return latest === null
        ? item.current_period_end
        : Math.max(latest, item.current_period_end);
    },
    null,
  );

  return fromUnixSeconds(latestItemPeriodEnd);
}

type RecurringEvent = {
  accountId?: string | null;
  subscriptionId: string | null;
  customerId: string | null;
  metadata?: Stripe.Metadata | null;
  checkout?: Stripe.Checkout.Session;
};

// Every recurring checkout is a direct charge on a connected account. Serialize
// all callbacks for that plan, including callbacks which arrive before Checkout.
async function withLockedPlan(
  event: RecurringEvent,
  apply: (
    tx: Prisma.TransactionClient,
    plan: RecurringServicePlan,
    subscriptionId: string,
  ) => Promise<RecurringServicePlan | null>,
) {
  const { accountId, subscriptionId, customerId, metadata, checkout } = event;
  const planId = metadata?.[PLAN_METADATA_KEY] || checkout?.client_reference_id;
  if (!accountId || !subscriptionId || (checkout && !planId)) return null;

  return prisma.$transaction(async (tx) => {
    const match = planId
      ? Prisma.sql`p.id = ${planId}`
      : Prisma.sql`p."stripeSubscriptionId" = ${subscriptionId}`;
    const [locked] = await tx.$queryRaw<{ id: string }[]>`
      SELECT p.id FROM "RecurringServicePlan" p
      JOIN "OrganizationStripeConnection" c ON c."orgId" = p."orgId"
      WHERE c."stripeAccountId" = ${accountId} AND ${match}
      FOR UPDATE OF p`;
    if (!locked) return null;
    const plan = await tx.recurringServicePlan.findUniqueOrThrow({
      where: { id: locked.id },
    });
    if (
      (metadata?.orgId && metadata.orgId !== plan.orgId) ||
      (metadata?.customerId && metadata.customerId !== plan.customerId) ||
      (checkout?.client_reference_id &&
        checkout.client_reference_id !== plan.id) ||
      (plan.stripeCustomerId &&
        customerId &&
        plan.stripeCustomerId !== customerId) ||
      (plan.stripeSubscriptionId &&
        plan.stripeSubscriptionId !== subscriptionId)
    ) {
      return null;
    }

    if (!plan.stripeSubscriptionId) {
      // Stripe copies subscription_data.metadata into the subscription and
      // its invoices. A plan ID alone is insufficient to claim a pending plan.
      if (
        plan.status !== "PENDING_ACTIVATION" ||
        plan.canceledAt ||
        !plan.stripeCheckoutSessionId ||
        (!checkout &&
          (!customerId ||
            metadata?.orgId !== plan.orgId ||
            metadata.customerId !== plan.customerId ||
            planId !== plan.id))
      ) {
        return null;
      }
      const bound = await tx.recurringServicePlan.findUnique({
        where: { stripeSubscriptionId: subscriptionId },
        select: { id: true },
      });
      if (bound) return null;
    }

    return apply(tx, plan, subscriptionId);
  });
}

export async function syncRecurringPlanFromCheckoutSession(
  session: Stripe.Checkout.Session,
  stripeAccountId?: string | null,
) {
  const customerId = getStripeObjectId(session.customer);
  return withLockedPlan(
    {
      accountId: stripeAccountId,
      subscriptionId: getStripeObjectId(session.subscription),
      customerId,
      metadata: session.metadata,
      checkout: session,
    },
    async (tx, plan, subscriptionId) => {
      if (
        plan.canceledAt ||
        !shouldApplyRecurringCheckoutSessionCompletion({
          planStatus: plan.status,
          savedCheckoutSessionId: plan.stripeCheckoutSessionId,
          incomingCheckoutSessionId: session.id,
        })
      )
        return null;

      // An earlier invoice or subscription event can already have decided the
      // lifecycle. Checkout may fill in the start date but must not undo it.
      if (
        plan.stripeSubscriptionId &&
        plan.startsAt &&
        plan.status !== "PENDING_ACTIVATION"
      )
        return plan;
      return tx.recurringServicePlan.update({
        where: { id: plan.id },
        data: {
          ...(plan.status === "PENDING_ACTIVATION" &&
          session.payment_status !== "unpaid"
            ? { status: "ACTIVE", lastError: null }
            : {}),
          startsAt: plan.startsAt ?? fromUnixSeconds(session.created),
          stripeCustomerId: customerId ?? plan.stripeCustomerId,
          stripeSubscriptionId: subscriptionId,
          checkoutUrl: null,
          checkoutExpiresAt: null,
        },
      });
    },
  );
}

function invoiceSubscriptionMetadata(invoice: Stripe.Invoice) {
  // Prior event API versions put subscription_details directly on the invoice.
  const legacy = invoice as Stripe.Invoice & {
    subscription_details?: { metadata?: Stripe.Metadata | null } | null;
  };
  return (
    invoice.parent?.subscription_details?.metadata ??
    legacy.subscription_details?.metadata
  );
}

async function syncRecurringInvoice(
  invoice: Stripe.Invoice,
  stripeAccountId: string | null | undefined,
  paid: boolean,
) {
  const customerId = getStripeObjectId(invoice.customer);
  return withLockedPlan(
    {
      accountId: stripeAccountId,
      subscriptionId: getInvoiceSubscriptionId(invoice),
      customerId,
      metadata: invoiceSubscriptionMetadata(invoice),
    },
    async (tx, plan, subscriptionId) => {
      const existing = await tx.recurringBillingCharge.findUnique({
        where: { stripeInvoiceId: invoice.id },
      });
      if (existing) {
        if (existing.recurringServicePlanId !== plan.id) return null;
        // Settlement is final. Ignore duplicate failures as well, so an old
        // delivery cannot change the time or pause a later billing cycle.
        if (
          existing.status === "SUCCEEDED" ||
          existing.status === "VOIDED" ||
          (existing.status === "FAILED" && !paid)
        )
          return plan;
      }

      const bounds = getInvoicePeriodBounds(invoice);
      const failure = paid ? null : "Automatic recurring payment failed.";
      const charge = {
        amount: new Prisma.Decimal(
          paid ? invoice.amount_paid : invoice.amount_due,
        ).div(100),
        currency: (invoice.currency || plan.currency).toLowerCase(),
        status: paid ? "SUCCEEDED" : "FAILED",
        chargedAt:
          (paid && fromUnixSeconds(invoice.status_transitions?.paid_at)) ||
          new Date(),
        periodStart: bounds.periodStart ?? existing?.periodStart,
        periodEnd: bounds.periodEnd ?? existing?.periodEnd,
        stripePaymentIntentId:
          getInvoicePaymentIntentId(invoice) ?? existing?.stripePaymentIntentId,
        receiptUrl: invoice.hosted_invoice_url ?? existing?.receiptUrl,
        failureCode: paid ? null : "payment_failed",
        failureMessage: failure,
      } satisfies Prisma.RecurringBillingChargeUpdateInput;
      if (existing) {
        await tx.recurringBillingCharge.update({
          where: { id: existing.id },
          data: charge,
        });
      } else {
        await tx.recurringBillingCharge.create({
          data: {
            ...charge,
            recurringServicePlanId: plan.id,
            stripeInvoiceId: invoice.id,
          },
        });
      }

      // Historical receipts still belong in the ledger after cancellation or
      // renewal, but they cannot change the current plan.
      if (plan.status === "CANCELED" || plan.canceledAt) return plan;
      if (
        charge.periodEnd &&
        (await tx.recurringBillingCharge.findFirst({
          where: {
            recurringServicePlanId: plan.id,
            periodEnd: { gt: charge.periodEnd },
          },
          select: { id: true },
        }))
      )
        return plan;

      return tx.recurringServicePlan.update({
        where: { id: plan.id },
        data: {
          status: paid ? "ACTIVE" : "PAUSED",
          stripeSubscriptionId: subscriptionId,
          stripeCustomerId: customerId ?? plan.stripeCustomerId,
          nextBillingAt: paid
            ? (charge.periodEnd ?? plan.nextBillingAt)
            : plan.nextBillingAt,
          lastError: failure,
        },
      });
    },
  );
}

export function syncRecurringPlanFromInvoicePaid(
  invoice: Stripe.Invoice,
  stripeAccountId?: string | null,
) {
  return syncRecurringInvoice(invoice, stripeAccountId, true);
}

export function syncRecurringPlanFromInvoicePaymentFailed(
  invoice: Stripe.Invoice,
  stripeAccountId?: string | null,
) {
  return syncRecurringInvoice(invoice, stripeAccountId, false);
}

export async function syncRecurringPlanFromSubscription(
  subscription: Stripe.Subscription,
  stripeAccountId?: string | null,
) {
  const customerId = getStripeObjectId(subscription.customer);
  return withLockedPlan(
    {
      accountId: stripeAccountId,
      subscriptionId: subscription.id,
      customerId,
      metadata: subscription.metadata,
    },
    async (tx, plan, subscriptionId) => {
      if (plan.status === "CANCELED" || plan.canceledAt) return plan;
      const status = mapStripeSubscriptionStatus(subscription.status);
      const canceled = status === "CANCELED";
      const nextBillingAt = canceled
        ? null
        : getSubscriptionNextBillingAt(subscription);
      // A previous cycle's snapshot cannot undo a renewal. A correction
      // within the same cycle is still valid, as is an actual cancellation.
      if (
        nextBillingAt &&
        (await tx.recurringBillingCharge.findFirst({
          where: {
            recurringServicePlanId: plan.id,
            periodStart: { gte: nextBillingAt },
          },
          select: { id: true },
        }))
      )
        return plan;

      return tx.recurringServicePlan.update({
        where: { id: plan.id },
        data: {
          status,
          stripeSubscriptionId: subscriptionId,
          stripeCustomerId: customerId ?? plan.stripeCustomerId,
          nextBillingAt,
          canceledAt: canceled
            ? (fromUnixSeconds(subscription.canceled_at) ?? new Date())
            : null,
          lastError: status === "ACTIVE" || canceled ? null : plan.lastError,
        },
      });
    },
  );
}
