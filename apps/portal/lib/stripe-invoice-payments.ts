import { randomUUID } from "node:crypto";
import { Prisma, type InvoiceCheckoutSessionStatus } from "@prisma/client";
import type Stripe from "stripe";
import { formatInvoiceNumber, recomputeInvoiceTotals, roundMoney, toMoneyDecimal } from "@/lib/invoices";
import { prisma } from "@/lib/prisma";
import { fromUnixSeconds } from "@/lib/recurring-billing";
import { getStripeClient, isStripeWebhookConfigured } from "@/lib/stripe-client";

const INVOICE_METADATA_KEY = "invoiceId";
const PAYMENT_FLOW_METADATA_KEY = "paymentFlow";
const PAYMENT_FLOW_VALUE = "invoice";
const DEFAULT_CURRENCY = "usd";

function getStripeAccountOptions(
  stripeAccountId: string,
): Stripe.RequestOptions {
  return {
    stripeAccount: stripeAccountId,
  };
}

function centsFromMoney(value: Prisma.Decimal | number | string): number {
  return Number(
    toMoneyDecimal(value)
      .mul(100)
      .toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP)
      .toString(),
  );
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

export function formatInvoicePaymentFailureMessage(input: {
  message?: string | null;
  code?: string | null;
}): string {
  const message = input.message?.trim();
  if (message) {
    return message;
  }

  const code = input.code?.trim();
  if (code) {
    return `Stripe payment attempt failed (${code}).`;
  }

  return "Stripe payment attempt failed.";
}

export function isInvoiceOnlinePaymentReady(input: {
  stripeConnectionStatus?: string | null;
  webhookConfigured?: boolean;
  balanceDue: Prisma.Decimal | number | string;
}): boolean {
  return (
    input.stripeConnectionStatus === "ACTIVE" &&
    input.webhookConfigured !== false &&
    toMoneyDecimal(input.balanceDue).gt(0)
  );
}

async function getInvoiceStripeContext(input: {
  orgId: string;
  invoiceId: string;
}) {
  const invoice = await prisma.invoice.findFirst({
    where: {
      id: input.invoiceId,
      orgId: input.orgId,
    },
    select: {
      id: true,
      orgId: true,
      invoiceNumber: true,
      notes: true,
      balanceDue: true,
      status: true,
      dueDate: true,
      customer: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      org: {
        select: {
          id: true,
          name: true,
          legalName: true,
          stripeConnection: true,
        },
      },
    },
  });

  if (!invoice) {
    throw new Error("Invoice not found.");
  }

  if (!isStripeWebhookConfigured()) {
    throw new Error(
      "Stripe webhook sync is not configured yet. Set STRIPE_WEBHOOK_SECRET before using online invoice payments.",
    );
  }

  if (invoice.balanceDue.lte(0)) {
    throw new Error("Invoice does not have a balance due.");
  }

  const stripeConnection = invoice.org.stripeConnection;
  if (!stripeConnection || stripeConnection.status !== "ACTIVE") {
    throw new Error(
      "Stripe must be connected and ready for live charges before collecting invoice payments online.",
    );
  }

  return {
    invoice,
    stripeConnection,
    currency: DEFAULT_CURRENCY,
  };
}

async function findOpenInvoiceCheckoutSessions(input: {
  invoiceId: string;
  now?: Date;
}) {
  const now = input.now || new Date();
  return prisma.invoiceCheckoutSession.findMany({
    where: {
      invoiceId: input.invoiceId,
      status: "OPEN",
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    },
    orderBy: [{ createdAt: "desc" }],
  });
}

async function expireInvoiceCheckoutSessionAtProvider(input: {
  stripeCheckoutSessionId: string;
  stripeAccountId: string;
}) {
  const stripe = getStripeClient();
  return stripe.checkout.sessions.expire(
    input.stripeCheckoutSessionId,
    {},
    getStripeAccountOptions(input.stripeAccountId),
  );
}

async function closeOpenInvoiceCheckoutSessions(input: {
  invoiceId: string;
  stripeAccountId: string;
  excludeStripeCheckoutSessionId?: string | null;
  localStatus: InvoiceCheckoutSessionStatus;
  localError?: string | null;
  closeLocallyOnProviderFailure?: boolean;
}) {
  const sessions = await findOpenInvoiceCheckoutSessions({
    invoiceId: input.invoiceId,
  });
  let closedCount = 0;

  for (const session of sessions) {
    if (
      input.excludeStripeCheckoutSessionId &&
      session.stripeCheckoutSessionId === input.excludeStripeCheckoutSessionId
    ) {
      continue;
    }

    if (session.expiresAt && session.expiresAt.getTime() <= Date.now()) {
      await prisma.invoiceCheckoutSession.updateMany({
        where: { id: session.id, status: "OPEN" },
        data: {
          status: "EXPIRED",
          lastError: input.localError || session.lastError,
        },
      });
      closedCount += 1;
      continue;
    }

    try {
      const expired = await expireInvoiceCheckoutSessionAtProvider({
        stripeCheckoutSessionId: session.stripeCheckoutSessionId,
        stripeAccountId: input.stripeAccountId,
      });

      await prisma.invoiceCheckoutSession.updateMany({
        where: { id: session.id, status: "OPEN" },
        data: {
          status: expired.status === "expired" ? "EXPIRED" : input.localStatus,
          expiresAt: fromUnixSeconds(expired.expires_at) || session.expiresAt,
          lastError: input.localError || null,
        },
      });
      closedCount += 1;
    } catch (error) {
      await prisma.invoiceCheckoutSession.updateMany({
        where: { id: session.id, status: "OPEN" },
        data: {
          ...(input.closeLocallyOnProviderFailure
            ? { status: input.localStatus }
            : {}),
          lastError:
            error instanceof Error
              ? error.message
              : "Failed to expire the prior Stripe payment link.",
        },
      });
    }
  }

  return closedCount;
}

export async function cancelOpenInvoiceCheckoutSessionsForInvoice(input: {
  invoiceId: string;
  reason?: string;
}) {
  const reason =
    input.reason?.trim() ||
    "Invoice balance changed after this payment link was created.";
  const invoice = await prisma.invoice.findUnique({
    where: { id: input.invoiceId },
    select: {
      id: true,
      org: {
        select: {
          stripeConnection: {
            select: {
              stripeAccountId: true,
            },
          },
        },
      },
    },
  });

  if (!invoice) {
    return { canceledCount: 0 };
  }

  const stripeAccountId =
    invoice.org.stripeConnection?.stripeAccountId || null;

  if (!stripeAccountId) {
    const result = await prisma.invoiceCheckoutSession.updateMany({
      where: {
        invoiceId: invoice.id,
        status: "OPEN",
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      },
      data: {
        status: "CANCELED",
        lastError: reason,
      },
    });

    return { canceledCount: result.count };
  }

  const canceledCount = await closeOpenInvoiceCheckoutSessions({
    invoiceId: invoice.id,
    stripeAccountId,
    localStatus: "CANCELED",
    localError: reason,
    closeLocallyOnProviderFailure: true,
  });

  return { canceledCount };
}

function buildInvoiceCheckoutUrls(input: {
  baseUrl: string;
  invoiceId: string;
}) {
  return {
    successUrl: `${input.baseUrl}/billing/invoices/success?session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${input.baseUrl}/billing/invoices/cancel?invoiceId=${encodeURIComponent(input.invoiceId)}`,
  };
}

export async function ensureInvoiceCheckoutSessionForInvoice(input: {
  orgId: string;
  invoiceId: string;
  baseUrl: string;
  forceNew?: boolean;
}) {
  const stripe = getStripeClient();
  const { invoice, stripeConnection, currency } = await getInvoiceStripeContext(
    input,
  );
  const openSessions = await findOpenInvoiceCheckoutSessions({
    invoiceId: invoice.id,
  });

  const reusable = openSessions.find(
    (session) =>
      session.checkoutUrl.trim() &&
      session.amount.equals(invoice.balanceDue) &&
      session.currency === currency,
  );

  if (reusable && !input.forceNew) {
    return {
      checkoutSession: reusable,
      checkoutUrl: reusable.checkoutUrl,
      reused: true,
    };
  }

  if (openSessions.length > 0) {
    await closeOpenInvoiceCheckoutSessions({
      invoiceId: invoice.id,
      stripeAccountId: stripeConnection.stripeAccountId,
      localStatus: "CANCELED",
    });
  }

  const orgName = invoice.org.legalName?.trim() || invoice.org.name;
  const formattedInvoiceNumber = formatInvoiceNumber(invoice.invoiceNumber);
  const urls = buildInvoiceCheckoutUrls({
    baseUrl: input.baseUrl,
    invoiceId: invoice.id,
  });

  // A failure can reach us after this link has been replaced, before the
  // original intent has ever been seen. Give each link a stable local ID.
  const invoiceCheckoutId = randomUUID();
  const session = await stripe.checkout.sessions.create(
    {
      mode: "payment",
      submit_type: "pay",
      payment_method_types: ["card"],
      client_reference_id: invoice.id,
      customer_email: invoice.customer.email?.trim() || undefined,
      success_url: urls.successUrl,
      cancel_url: urls.cancelUrl,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency,
            unit_amount: centsFromMoney(invoice.balanceDue),
            product_data: {
              name: `Invoice #${formattedInvoiceNumber}`,
              description:
                invoice.notes?.trim() ||
                `Payment for invoice #${formattedInvoiceNumber} from ${orgName}`,
            },
          },
        },
      ],
      billing_address_collection: "auto",
      metadata: {
        [PAYMENT_FLOW_METADATA_KEY]: PAYMENT_FLOW_VALUE,
        [INVOICE_METADATA_KEY]: invoice.id,
        orgId: invoice.orgId,
        invoiceNumber: formattedInvoiceNumber,
      },
      payment_intent_data: {
        metadata: {
          invoiceCheckoutId,
          [PAYMENT_FLOW_METADATA_KEY]: PAYMENT_FLOW_VALUE,
          [INVOICE_METADATA_KEY]: invoice.id,
          orgId: invoice.orgId,
          invoiceNumber: formattedInvoiceNumber,
        },
        description: `Invoice #${formattedInvoiceNumber} from ${orgName}`,
      },
    },
    getStripeAccountOptions(stripeConnection.stripeAccountId),
  );

  if (!session.url?.trim()) {
    throw new Error("Stripe did not return a hosted payment URL.");
  }

  const checkoutSession = await prisma.invoiceCheckoutSession.create({
    data: {
      id: invoiceCheckoutId,
      invoiceId: invoice.id,
      amount: roundMoney(invoice.balanceDue),
      currency,
      status: "OPEN",
      stripeCheckoutSessionId: session.id,
      stripePaymentIntentId: getStripeObjectId(session.payment_intent),
      checkoutUrl: session.url,
      expiresAt: fromUnixSeconds(session.expires_at),
    },
  });

  return {
    checkoutSession,
    checkoutUrl: session.url,
    reused: false,
  };
}

async function resolveInvoiceForCheckoutSession(input: {
  session: Stripe.Checkout.Session;
  stripeAccountId?: string | null;
}) {
  if (!input.stripeAccountId) return null;
  const existing = await prisma.invoiceCheckoutSession.findUnique({
    where: {
      stripeCheckoutSessionId: input.session.id,
    },
    include: {
      invoice: {
        select: {
          id: true,
          orgId: true,
          org: {
            select: {
              stripeConnection: {
                select: {
                  stripeAccountId: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (existing) {
    if (
      existing.invoice.org.stripeConnection?.stripeAccountId !== input.stripeAccountId
    ) return null;
    return {
      invoiceId: existing.invoiceId,
      orgId: existing.invoice.orgId,
      stripeAccountId:
        existing.invoice.org.stripeConnection?.stripeAccountId || null,
    };
  }

  const invoiceId =
    input.session.metadata?.[INVOICE_METADATA_KEY] ||
    input.session.client_reference_id;
  if (!invoiceId) {
    return null;
  }

  const invoice = await prisma.invoice.findFirst({
    where: {
      id: invoiceId,
      org: {
        stripeConnection: { is: { stripeAccountId: input.stripeAccountId } },
      },
    },
    select: {
      id: true,
      orgId: true,
      org: {
        select: {
          stripeConnection: {
            select: {
              stripeAccountId: true,
            },
          },
        },
      },
    },
  });

  if (!invoice) {
    return null;
  }

  return {
    invoiceId: invoice.id,
    orgId: invoice.orgId,
    stripeAccountId: invoice.org.stripeConnection?.stripeAccountId || null,
  };
}

async function resolveInvoiceCheckoutSessionForPaymentIntent(input: {
  paymentIntent: Stripe.PaymentIntent;
  stripeAccountId?: string | null;
}) {
  const { paymentIntent, stripeAccountId } = input;
  const invoiceId = paymentIntent.metadata?.[INVOICE_METADATA_KEY];
  if (!stripeAccountId) return null;
  const scope: Prisma.InvoiceCheckoutSessionWhereInput = {
    invoice: { org: { stripeConnection: { is: { stripeAccountId } } } },
  };

  // A retried failure can belong to a link that has since been replaced.
  // Match the intent first, including closed sessions, before trying metadata.
  const exact = await prisma.invoiceCheckoutSession.findFirst({
    where: { ...scope, stripePaymentIntentId: paymentIntent.id },
  });
  if (exact || !invoiceId) return exact;

  // Older links predate invoiceCheckoutId. Only use the invoice fallback
  // for those, and never attach a failure to a newer replacement link.
  const checkoutId = paymentIntent.metadata?.invoiceCheckoutId;

  return prisma.invoiceCheckoutSession.findFirst({
    where: {
      ...scope,
      invoiceId,
      ...(checkoutId
        ? { id: checkoutId }
        : paymentIntent.created
          ? { createdAt: { lt: new Date((paymentIntent.created + 1) * 1000) } }
          : {}),
      status: "OPEN",
      stripePaymentIntentId: null,
    },
    orderBy: { createdAt: "desc" },
  });
}

function isInvoiceCheckoutSession(
  session: Stripe.Checkout.Session,
): boolean {
  return (
    session.mode === "payment" &&
    session.metadata?.[PAYMENT_FLOW_METADATA_KEY] === PAYMENT_FLOW_VALUE
  );
}

// An event can arrive before the checkout creation request has saved its row.
// A conditional update lets only the first paid delivery record the settlement.
async function recordCheckoutState(
  tx: Prisma.TransactionClient,
  session: Stripe.Checkout.Session,
  invoiceId: string,
  status: "OPEN" | "COMPLETED" | "EXPIRED",
  completedAt: Date | null,
) {
  const key = { invoiceId, stripeCheckoutSessionId: session.id };
  const data = {
    status,
    completedAt,
    amount: roundMoney(new Prisma.Decimal(session.amount_total || 0).div(100)),
    currency: (session.currency || DEFAULT_CURRENCY).toLowerCase(),
    stripePaymentIntentId: getStripeObjectId(session.payment_intent) ?? undefined,
    checkoutUrl: session.url?.trim() || "",
    expiresAt: fromUnixSeconds(session.expires_at),
    lastError: null,
  };

  const inserted = await tx.invoiceCheckoutSession.createMany({
    data: [{ ...key, ...data }],
    skipDuplicates: true,
  });
  if (inserted.count) return true;

  const updated = await tx.invoiceCheckoutSession.updateMany({
    where: {
      ...key,
      status: status === "COMPLETED" ? { not: "COMPLETED" } : "OPEN",
    },
    data,
  });
  return updated.count === 1;
}

export async function markInvoiceCheckoutSessionExpired(
  session: Stripe.Checkout.Session,
  stripeAccountId?: string | null,
) {
  if (!isInvoiceCheckoutSession(session)) return null;
  const invoiceRef = await resolveInvoiceForCheckoutSession({ session, stripeAccountId });
  if (!invoiceRef) return null;

  await recordCheckoutState(prisma, session, invoiceRef.invoiceId, "EXPIRED", null);
  return prisma.invoiceCheckoutSession.findUnique({
    where: { stripeCheckoutSessionId: session.id },
  });
}

export async function syncInvoicePaymentFromCheckoutSession(
  session: Stripe.Checkout.Session,
  stripeAccountId?: string | null,
) {
  if (!isInvoiceCheckoutSession(session)) return null;
  const invoiceRef = await resolveInvoiceForCheckoutSession({ session, stripeAccountId });
  if (!invoiceRef) return null;

  const amount = roundMoney(new Prisma.Decimal(session.amount_total || 0).div(100));
  const paid = session.payment_status === "paid" && amount.gt(0);
  const now = new Date();
  const settled = await prisma.$transaction(async (tx) => {
    const changed = await recordCheckoutState(
      tx, session, invoiceRef.invoiceId, paid ? "COMPLETED" : "OPEN", paid ? now : null,
    );
    if (!paid || !changed) return false;

    await tx.invoicePayment.upsert({
      where: { stripeCheckoutSessionId: session.id },
      // An existing ledger entry is authoritative, even on a repair or retry.
      update: {},
      create: {
        invoiceId: invoiceRef.invoiceId,
        amount,
        date: now,
        method: "STRIPE",
        note: "Paid online via Stripe Checkout.",
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: getStripeObjectId(session.payment_intent),
      },
    });
    await recomputeInvoiceTotals(tx, invoiceRef.invoiceId);
    return true;
  });

  if (settled && invoiceRef.stripeAccountId) {
    await closeOpenInvoiceCheckoutSessions({
      invoiceId: invoiceRef.invoiceId,
      stripeAccountId: invoiceRef.stripeAccountId,
      excludeStripeCheckoutSessionId: session.id,
      localStatus: "CANCELED",
    });
  }

  return prisma.invoiceCheckoutSession.findUnique({
    where: { stripeCheckoutSessionId: session.id },
  });
}

export async function syncInvoiceCheckoutFailureFromPaymentIntent(
  paymentIntent: Stripe.PaymentIntent,
  stripeAccountId?: string | null,
) {
  if (paymentIntent.metadata?.[PAYMENT_FLOW_METADATA_KEY] !== PAYMENT_FLOW_VALUE) {
    return null;
  }

  const checkoutSession = await resolveInvoiceCheckoutSessionForPaymentIntent({
    paymentIntent,
    stripeAccountId,
  });

  if (!checkoutSession || checkoutSession.status !== "OPEN") return null;

  // The checkout may have settled or been replaced since the lookup.
  const updated = await prisma.invoiceCheckoutSession.updateMany({
    where: {
      id: checkoutSession.id,
      status: "OPEN",
      stripePaymentIntentId: checkoutSession.stripePaymentIntentId,
    },
    data: {
      status: paymentIntent.status === "canceled" ? "CANCELED" : "OPEN",
      stripePaymentIntentId: paymentIntent.id,
      lastError: formatInvoicePaymentFailureMessage({
        message: paymentIntent.last_payment_error?.message,
        code: paymentIntent.last_payment_error?.code,
      }),
    },
  });
  if (!updated.count) return null;
  return prisma.invoiceCheckoutSession.findUnique({ where: { id: checkoutSession.id } });
}
