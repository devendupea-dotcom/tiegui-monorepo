import { leadQueueReturnHref } from "@/lib/lead-queue-navigation";
import StaffContact from "./staff-contact";
import AddLeadPhone from "./add-lead-phone";
import { LeadConversationLinks, LeadConversationPanel, LeadReturnPath } from "./lead-conversation-tabs";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { endeavorDemoLeadName, isEndeavorInboxDemo } from "@/lib/endeavor-demo";
import { workerLeadScope } from "@/lib/job-worker-scope";
import { ConfirmSpamSubmit } from "@/components/confirm-spam-submit";
import { isSpamBlockConfirmed, spamBlockConfirmationField } from "@/lib/spam-block-confirmation";
import DirectionsLink from "@/app/_components/directions-link";
import PendingSubmitButton from "@/components/forms/pending-submit-button";
import { canManageAnyOrgJobs } from "@/lib/app-api-permissions";
import { getRequestLocale, getRequestTranslator } from "@/lib/i18n";
import DeleteLeadDialog from "../delete-lead-dialog";
import { deleteLeadAction } from "../lead-recovery-actions";
import { endeavorLeadCallHref, endeavorLeadNextAction } from "@/lib/endeavor-lead-actions";
import { isEndeavorPortal } from "@/lib/endeavor-portal";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { activeBookingEventStatuses, bookingEventTypes, deriveLeadBookingProjection } from "@/lib/booking-read-model";
import { dispatchStatusFromDb } from "@/lib/dispatch";
import { prisma } from "@/lib/prisma";
import { formatDateTime, formatLabel, isOverdueFollowUp } from "@/lib/hq";
import {
  computeInvoiceDueDate,
  formatCurrency,
  formatInvoiceNumber,
  recomputeInvoiceTotals,
  reserveNextInvoiceNumber,
  toMoneyDecimal,
} from "@/lib/invoices";
import { sanitizeLeadBusinessTypeLabel } from "@/lib/lead-display";
import { leadPhotoSelect, resolveLeadPhotoUrls } from "@/lib/lead-photos";
import {
  resolveDirectionsAddress,
  normalizeLeadCity,
  resolveLeadLocationLabel,
} from "@/lib/lead-location";
import { sanitizeConversationMessageBody } from "@/lib/inbox-message-display";
import { blockLeadAsSpam } from "@/lib/lead-spam";
import { sendMetaCapiPurchaseForInvoice } from "@/lib/meta-capi";
import {
  findOperationalJobForLead,
  operationalJobCandidateSelect,
  selectReusableOperationalJobCandidate,
} from "@/lib/operational-jobs";
import {
  canComposeManualSms,
  getTwilioMessagingComposeNotice,
  resolveTwilioMessagingReadiness,
} from "@/lib/twilio-readiness";
import LeadMessageThread from "@/app/_components/lead-message-thread";
import {
  resolveContractorWorkflow,
  resolveContractorWorkflowActionTarget,
} from "@/lib/contractor-workflow";
import {
  getParam,
  requireAppOrgActor,
  resolveAppScope,
  withOrgQuery,
} from "../../_lib/portal-scope";
import { isWorkerScopedPageViewer, requireAppPageViewer } from "../../_lib/portal-viewer";
import { randomUUID } from "node:crypto";
import { normalizeClientMutationIdempotencyKey } from "@/lib/client-mutation-receipts";
import { saveJobNote } from "@/lib/save-job-note";
import { JobNoteForm } from "../job-note-editor";
import JobFieldActions from "../job-field-actions";
import JobPhotoUploader from "../job-photo-uploader";
import JobStatusControls from "../job-status-controls";

type TimelineItem = {
  id: string;
  kind: "CALL" | "EVENT" | "NOTE";
  timestamp: Date;
  title: string;
  details?: string;
};

type TabKey =
  | "overview"
  | "messages"
  | "notes"
  | "photos"
  | "measurements"
  | "invoice";

type WorkflowAction = {
  label: string;
  href: string;
  external?: boolean;
};

function getTab(value: string | string[] | undefined): TabKey {
  const current = typeof value === "string" ? value : "overview";
  if (
    current === "messages" ||
    current === "notes" ||
    current === "photos" ||
    current === "measurements" ||
    current === "invoice"
  ) {
    return current;
  }
  return "overview";
}

function appendQuery(path: string, key: string, value: string): string {
  const joiner = path.includes("?") ? "&" : "?";
  return `${path}${joiner}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

function getSafeReturnPath(rawValue: string, fallback: string): string {
  const trimmed = rawValue.trim();
  if (trimmed.startsWith("/app/jobs/")) {
    return trimmed;
  }
  return fallback;
}

function formatCurrencyFromCents(value: number | null | undefined): string {
  if (!value) return "-";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value / 100);
}

function isInvoiceSettled(invoice: { status: string; balanceDue: Prisma.Decimal | number | string | null | undefined }) {
  return invoice.status === "PAID" || toMoneyDecimal(invoice.balanceDue).lte(0);
}

function getInvoiceStatusClass(status: string | null | undefined) {
  return String(status || "DRAFT").toLowerCase();
}

function renderWorkflowAction(action: WorkflowAction, className: string) {
  if (action.external) {
    return (
      <a className={className} href={action.href}>
        {action.label}
      </a>
    );
  }

  return (
    <Link className={className} href={action.href}>
      {action.label}
    </Link>
  );
}

async function requireLeadActionAccess(formData: FormData) {
  const leadId = String(formData.get("leadId") || "").trim();
  const orgId = String(formData.get("orgId") || "").trim();

  if (!leadId || !orgId) {
    redirect("/app/jobs");
  }

  const actor = await requireAppOrgActor(`/app/jobs/${leadId}`, orgId);

  if (!actor.internalUser && actor.calendarAccessRole === "READ_ONLY") {
    redirect("/app/jobs");
  }

  const lead = await prisma.lead.findFirst({
    where: {
      id: leadId,
      ...(!actor.internalUser && actor.calendarAccessRole === "WORKER" ? workerLeadScope(orgId, actor.id) : { orgId }),
    },
    select: {
      id: true,
      orgId: true,
      customerId: true,
      contactName: true,
      businessName: true,
      phoneE164: true,
      city: true,
      intakeLocationText: true,
      businessType: true,
      estimatedRevenueCents: true,
    },
  });

  if (!lead) {
    redirect("/app/jobs");
  }

  const fallbackReturn = withOrgQuery(
    `/app/jobs/${lead.id}?tab=overview`,
    lead.orgId,
    actor.internalUser,
  );
  const returnPath = getSafeReturnPath(
    String(formData.get("returnPath") || ""),
    fallbackReturn,
  );

  return { lead, actor, returnPath, internalUser: actor.internalUser };
}

async function addJobNoteAction(formData: FormData) {
  "use server";

  const scoped = await requireLeadActionAccess(formData);
  const body = String(formData.get("body") || "").trim();

  const key = normalizeClientMutationIdempotencyKey(String(formData.get("noteKey") || ""));
  if (!body || body.length > 4000 || !key || formData.get("noteOwner") !== scoped.actor.id) {
    redirect(appendQuery(scoped.returnPath, "error", "note"));
  }

  await saveJobNote({
    orgId: scoped.lead.orgId, leadId: scoped.lead.id, userId: scoped.actor.id, body, key,
  });

  revalidatePath(`/app/jobs/${scoped.lead.id}`);
  revalidatePath("/app/jobs");

  redirect(appendQuery(scoped.returnPath, "saved", "note"));
}

async function blockSpamLeadAction(formData: FormData) {
  "use server";

  const scoped = await requireLeadActionAccess(formData);
  const phoneE164 = scoped.lead.phoneE164;
  if (!phoneE164 || !isSpamBlockConfirmed(formData.get(spamBlockConfirmationField))) {
    redirect(appendQuery(scoped.returnPath, "error", "spam-confirmation"));
  }
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    await blockLeadAsSpam(tx, {
      orgId: scoped.lead.orgId,
      leadId: scoped.lead.id,
      phoneE164,
      userId: scoped.actor.id ?? null,
      at: now,
      blockedCallerReason: "Blocked from CRM as spam or junk lead.",
      noteBody:
        "[Spam] Caller blocked from CRM. Future auto-text and forwarding should stay suppressed.",
    });
  });

  revalidatePath(`/app/jobs/${scoped.lead.id}`);
  revalidatePath("/app/jobs");
  revalidatePath("/app/inbox");

  redirect(appendQuery(scoped.returnPath, "saved", "spam-blocked"));
}

async function deleteSpamLeadAction(formData: FormData) {
  "use server";

  const scoped = await requireLeadActionAccess(formData);
  const phoneE164 = scoped.lead.phoneE164;
  if (!phoneE164 || !isSpamBlockConfirmed(formData.get(spamBlockConfirmationField))) {
    redirect(appendQuery(scoped.returnPath, "error", "spam-confirmation"));
  }
  const now = new Date();
  const jobsListPath = withOrgQuery(
    "/app/jobs",
    scoped.lead.orgId,
    scoped.internalUser,
  );

  const outcome = await prisma.$transaction(async (tx) => {
    await blockLeadAsSpam(tx, {
      orgId: scoped.lead.orgId,
      leadId: scoped.lead.id,
      phoneE164,
      userId: scoped.actor.id ?? null,
      at: now,
      blockedCallerReason: "Deleted from CRM as blocked spam or junk caller.",
    });

    const current = await tx.lead.findUnique({
      where: { id: scoped.lead.id },
      select: {
        id: true,
        _count: {
          select: {
            events: true,
            estimates: true,
            invoices: true,
            jobs: true,
          },
        },
      },
    });

    if (!current) {
      return { deleted: true as const };
    }

    const hasOperationalRecords =
      current._count.events > 0 ||
      current._count.estimates > 0 ||
      current._count.invoices > 0 ||
      current._count.jobs > 0;

    if (hasOperationalRecords) {
      await blockLeadAsSpam(tx, {
        orgId: scoped.lead.orgId,
        leadId: scoped.lead.id,
        phoneE164,
        userId: scoped.actor.id ?? null,
        at: now,
        noteBody:
          "[Spam] Caller blocked from CRM. Lead was kept because jobs, estimates, invoices, or events already exist.",
      });

      return { deleted: false as const };
    }

    await tx.lead.delete({
      where: { id: scoped.lead.id },
    });

    return { deleted: true as const };
  });

  revalidatePath(`/app/jobs/${scoped.lead.id}`);
  revalidatePath("/app/jobs");
  revalidatePath("/app/inbox");

  if (outcome.deleted) {
    redirect(appendQuery(jobsListPath, "saved", "spam-deleted"));
  }

  redirect(appendQuery(scoped.returnPath, "saved", "spam-blocked-retained"));
}

async function addJobMeasurementAction(formData: FormData) {
  "use server";

  const scoped = await requireLeadActionAccess(formData);
  const label = String(formData.get("label") || "").trim();
  const value = String(formData.get("value") || "").trim();
  const unit = String(formData.get("unit") || "").trim();
  const notes = String(formData.get("notes") || "").trim();

  if (
    !label ||
    !value ||
    label.length > 120 ||
    value.length > 120 ||
    unit.length > 40 ||
    notes.length > 1000
  ) {
    redirect(appendQuery(scoped.returnPath, "error", "measurement"));
  }

  await prisma.leadMeasurement.create({
    data: {
      orgId: scoped.lead.orgId,
      leadId: scoped.lead.id,
      createdByUserId: scoped.actor.id ?? null,
      label,
      value,
      unit: unit || null,
      notes: notes || null,
    },
  });

  revalidatePath(`/app/jobs/${scoped.lead.id}`);

  redirect(appendQuery(scoped.returnPath, "saved", "measurement"));
}

async function createInvoiceAction(formData: FormData) {
  "use server";

  const scoped = await requireLeadActionAccess(formData);
  const baseAmount = scoped.lead.estimatedRevenueCents
    ? new Prisma.Decimal(scoped.lead.estimatedRevenueCents)
        .div(100)
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
    : new Prisma.Decimal(0);

  if (baseAmount.lte(0)) {
    redirect(appendQuery(scoped.returnPath, "error", "invoice-empty"));
  }

  const now = new Date();
  const terms = "NET_15" as const;
  const dueAt = computeInvoiceDueDate(now, terms);
  const leadLabel =
    scoped.lead.contactName ||
    scoped.lead.businessName ||
    scoped.lead.phoneE164 || "Customer";
  const displayBusinessType = sanitizeLeadBusinessTypeLabel(
    scoped.lead.businessType,
  );
  const description = displayBusinessType
    ? `${displayBusinessType} service`
    : `Service for ${leadLabel}`;

  const createdInvoice = await prisma.$transaction(async (tx) => {
    let customerId = scoped.lead.customerId;
    if (!customerId) {
      const customer = await tx.customer.create({
        data: {
          orgId: scoped.lead.orgId,
          createdByUserId: scoped.actor.id ?? null,
          name: leadLabel,
          phoneE164: scoped.lead.phoneE164,
          addressLine:
            resolveLeadLocationLabel({
              intakeLocationText: scoped.lead.intakeLocationText,
              city: scoped.lead.city,
            }) || null,
        },
        select: { id: true },
      });

      customerId = customer.id;
      await tx.lead.update({
        where: { id: scoped.lead.id },
        data: { customerId },
      });
    }

    const config = await tx.orgDashboardConfig.upsert({
      where: { orgId: scoped.lead.orgId },
      create: { orgId: scoped.lead.orgId },
      update: {},
      select: { defaultTaxRate: true },
    });

    const invoiceNumber = await reserveNextInvoiceNumber(tx, scoped.lead.orgId);
    const operationalJob = await findOperationalJobForLead(tx, {
      orgId: scoped.lead.orgId,
      leadId: scoped.lead.id,
    });
    const invoice = await tx.invoice.create({
      data: {
        orgId: scoped.lead.orgId,
        legacyLeadId: scoped.lead.id,
        sourceJobId: operationalJob?.id || null,
        customerId,
        invoiceNumber,
        terms,
        status: "DRAFT",
        issueDate: now,
        dueDate: dueAt,
        taxRate: config.defaultTaxRate,
        notes: `Created from lead workspace: ${leadLabel}`,
        createdByUserId: scoped.actor.id ?? null,
      },
      select: { id: true },
    });

    await tx.invoiceLineItem.create({
      data: {
        invoiceId: invoice.id,
        description,
        quantity: new Prisma.Decimal(1),
        unitPrice: baseAmount,
        lineTotal: baseAmount,
        sortOrder: 0,
      },
    });

    await recomputeInvoiceTotals(tx, invoice.id);
    return invoice;
  });

  revalidatePath(`/app/jobs/${scoped.lead.id}`);
  revalidatePath("/app/jobs");
  revalidatePath("/app/invoices");

  const invoicePath = withOrgQuery(
    `/app/invoices/${createdInvoice.id}`,
    scoped.lead.orgId,
    scoped.internalUser,
  );
  redirect(`${appendQuery(invoicePath, "focus", "details")}#invoice-details`);
}

async function quickMarkInvoicePaidAction(formData: FormData) {
  "use server";

  const scoped = await requireLeadActionAccess(formData);
  const invoiceId = String(formData.get("invoiceId") || "").trim();
  if (!invoiceId) {
    redirect(appendQuery(scoped.returnPath, "error", "invoice-paid"));
  }

  let settledInvoiceId: string | null = null;
  await prisma.$transaction(async (tx) => {
    const invoice = await tx.invoice.findFirst({
      where: {
        id: invoiceId,
        orgId: scoped.lead.orgId,
        legacyLeadId: scoped.lead.id,
      },
      select: {
        id: true,
        balanceDue: true,
      },
    });

    if (!invoice || invoice.balanceDue.lte(0)) {
      return;
    }

    await tx.invoicePayment.create({
      data: {
        invoiceId: invoice.id,
        amount: invoice.balanceDue,
        date: new Date(),
        method: "OTHER",
        note: "Quick mark paid manually from lead workspace.",
      },
    });

    await recomputeInvoiceTotals(tx, invoice.id);
    settledInvoiceId = invoice.id;
  });

  if (settledInvoiceId) {
    await sendMetaCapiPurchaseForInvoice({ invoiceId: settledInvoiceId });
  }

  revalidatePath(`/app/jobs/${scoped.lead.id}`);
  revalidatePath("/app/invoices");
  redirect(appendQuery(scoped.returnPath, "saved", "invoice-paid"));
}

export const dynamic = "force-dynamic";

export default async function ClientJobDetailPage(
  props: {
    params: Promise<{ jobId: string }>;
    searchParams?: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const requestedOrgId = getParam(searchParams?.orgId);
  const currentTab = getTab(searchParams?.tab);
  const messagePageParam = getParam(searchParams?.messagePage);
  const messagePageRequested = /^\d{1,9}$/.test(messagePageParam) ? Number(messagePageParam) : 1;
  const messagePageSize = 50;
  const conversationTab = currentTab === "messages" || currentTab === "notes" ? currentTab : null;
  const threadSelect = {
    id: true, direction: true, fromNumberE164: true, toNumberE164: true, body: true,
    provider: true, providerMessageSid: true, status: true, createdAt: true,
  } as const;
  const saved = getParam(searchParams?.saved);
  const error = getParam(searchParams?.error);

  const scope = await resolveAppScope({
    nextPath: `/app/jobs/${params.jobId}`,
    requestedOrgId,
  });
  const navigationContext = { orgId: scope.orgId, mobile: getParam(searchParams?.mobile) === "1" };
  const backHref = leadQueueReturnHref(searchParams?.fromLeads, navigationContext);
  const scopedHref = (path: string) => buildWorkspaceHref(path, navigationContext);
  const detailHref = (tab: TabKey) =>
    scopedHref(`/app/jobs/${encodeURIComponent(params.jobId)}?tab=${tab}&fromLeads=${encodeURIComponent(backHref)}`);
  const endeavorInquiry = isEndeavorPortal(scope.orgId);
  const viewer = await requireAppPageViewer({
    nextPath: `/app/jobs/${params.jobId}`,
    orgId: scope.orgId,
  });

  if (endeavorInquiry && !viewer.internalUser && canManageAnyOrgJobs(viewer) && (!getParam(searchParams?.tab) || getParam(searchParams?.tab) === "contact")) {
    return <StaffContact backHref={backHref} orgId={scope.orgId} leadId={params.jobId} viewerId={viewer.id}
      saved={saved} error={error} page={getParam(searchParams?.historyPage)} mobile={getParam(searchParams?.mobile) === "1"} />;
  }

  const lead = await prisma.lead.findFirst({
    where: {
      id: params.jobId,
      ...(isWorkerScopedPageViewer(viewer) ? workerLeadScope(scope.orgId, viewer.id) : { orgId: scope.orgId }),
    },
    include: {
      // The limited history below can omit an active booking.
      _count: { select: { events: { where: {
        orgId: scope.orgId, type: { in: bookingEventTypes }, status: { in: activeBookingEventStatuses },
      } } } },
      buyerProject: { select: { id: true, orgId: true } },
      org: {
        select: {
          id: true,
          name: true,
          dashboardConfig: { select: { calendarTimezone: true } },
          smsFromNumberE164: true,
          twilioConfig: {
            select: {
              phoneNumber: true,
              status: true,
            },
          },
          voiceNotesEnabled: true,
          offlineModeEnabled: true,
          smsTemplates: {
            where: { isActive: true },
            select: { id: true, name: true, body: true },
            orderBy: { createdAt: "asc" },
          },
        },
      },
      customer: {
        select: {
          addressLine: true,
          orgId: true,
        },
      },
      calls: {
        select: {
          id: true,
          direction: true,
          status: true,
          fromNumberE164: true,
          toNumberE164: true,
          startedAt: true,
          trackingNumberE164: true,
          landingPageUrl: true,
          utmCampaign: true,
          gclid: true,
          attributionSource: true,
        },
        orderBy: { startedAt: "desc" },
        take: 40,
      },
      messages: {
        where: { orgId: scope.orgId },
        select: {
          direction: true, createdAt: true,
          ...(conversationTab ? threadSelect : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        // Reuse the existing preview query for both conversation tabs.
        // One extra row tells us if a full count is even needed.
        take: conversationTab ? messagePageSize + 1 : 1,
      },
      events: {
        where: { orgId: scope.orgId },
        select: {
          id: true,
          jobId: true,
          orgId: true,
          addressLine: true,
          type: true,
          title: true,
          description: true,
          startAt: true,
          endAt: true,
          status: true,
          assignedToUserId: true,
          createdAt: true,
          updatedAt: true,
          assignedTo: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
          workerAssignments: {
            select: {
              workerUserId: true,
              worker: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          },
        },
        orderBy: { startAt: "asc" },
        take: 30,
      },
      leadNotes: {
        where: { orgId: scope.orgId },
        select: {
          id: true,
          body: true,
          createdAt: true,
          createdBy: {
            select: { name: true, email: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 120,
      },
      leadPhotos: {
        select: leadPhotoSelect,
        orderBy: { createdAt: "desc" },
        take: 120,
      },
      measurements: {
        select: {
          id: true,
          label: true,
          value: true,
          unit: true,
          notes: true,
          createdAt: true,
          createdBy: {
            select: { name: true, email: true },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 120,
      },
      invoices: {
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          total: true,
          amountPaid: true,
          balanceDue: true,
          dueDate: true,
          issueDate: true,
          updatedAt: true,
        },
        orderBy: [{ createdAt: "desc" }],
      },
      estimates: {
        select: {
          id: true,
          estimateNumber: true,
          status: true,
          title: true,
          total: true,
          sentAt: true,
          customerViewedAt: true,
          approvedAt: true,
          declinedAt: true,
          archivedAt: true,
          updatedAt: true,
        },
        where: {
          archivedAt: null,
        },
        orderBy: [{ updatedAt: "desc" }],
        take: 8,
      },
      jobs: {
        select: operationalJobCandidateSelect,
        orderBy: [{ updatedAt: "desc" }],
        take: 12,
      },
    },
  });

  if (!lead) {
    if (scope.internalUser && !requestedOrgId) {
      const fallbackLead = await prisma.lead.findUnique({
        where: { id: params.jobId },
        select: { orgId: true },
      });

      if (fallbackLead) {
        redirect(
          `/app/jobs/${params.jobId}?tab=${currentTab}&orgId=${encodeURIComponent(fallbackLead.orgId)}`,
        );
      }
    }

    notFound();
  }

  const threadWhere = { orgId: scope.orgId, leadId: lead.id };
  const messageCount = lead.messages.length > messagePageSize
    ? await prisma.message.count({ where: threadWhere })
    : lead.messages.length;
  const messageLastPage = Math.max(1, Math.ceil(messageCount / messagePageSize));
  const messagePage = Math.min(messageLastPage, Math.max(1, messagePageRequested));
  const threadMessages = messagePage > 1
    ? await prisma.message.findMany({
      where: threadWhere,
      select: threadSelect,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (messagePage - 1) * messagePageSize,
      take: messagePageSize,
    })
    : lead.messages.slice(0, messagePageSize);
  const messagePageHref = (page: number) =>
    page > 1 ? appendQuery(detailHref("messages"), "messagePage", String(page)) : detailHref("messages");

  const resolvedLeadPhotos =
    currentTab === "photos" ? await resolveLeadPhotoUrls(lead.leadPhotos) : [];
  const twilioReadiness = resolveTwilioMessagingReadiness({
    twilioConfig: lead.org.twilioConfig,
  });

  const timeline: TimelineItem[] = [
    ...lead.calls.map((call) => ({
      id: `call-${call.id}`,
      kind: "CALL" as const,
      timestamp: call.startedAt,
      title: `${formatLabel(call.direction)} call • ${formatLabel(call.status)}`,
      details: `${call.fromNumberE164} → ${call.toNumberE164}`,
    })),
    ...lead.events.map((event) => ({
      id: `event-${event.id}`,
      kind: "EVENT" as const,
      timestamp: event.startAt,
      title: `${formatLabel(event.type)} • ${sanitizeConversationMessageBody({ body: event.title })}`,
      details:
        sanitizeConversationMessageBody({ body: event.description }) ||
        undefined,
    })),
    ...lead.leadNotes.slice(0, 30).map((note) => ({
      id: `note-${note.id}`,
      kind: "NOTE" as const,
      timestamp: note.createdAt,
      title: "Field note added",
      details:
        sanitizeConversationMessageBody({ body: note.body }) || undefined,
    })),
  ].sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());

  const now = new Date();
  const bookingProjection = deriveLeadBookingProjection({
    leadStatus: lead.status,
    events: lead.events,
    jobs: lead.jobs,
    now,
  });
  const primaryJobEvent = bookingProjection.primaryBookingEvent;
  const primaryDurationMinutes = primaryJobEvent?.endAt
    ? Math.max(
        15,
        Math.round(
          (primaryJobEvent.endAt.getTime() -
            primaryJobEvent.startAt.getTime()) /
            60000,
        ),
      )
    : null;

  const assignedTechNames = primaryJobEvent
    ? Array.from(
        new Set(
          [
            primaryJobEvent.assignedTo?.name ||
              primaryJobEvent.assignedTo?.email ||
              null,
            ...primaryJobEvent.workerAssignments.map(
              (assignment) =>
                assignment.worker.name || assignment.worker.email || null,
            ),
          ].filter((value): value is string => Boolean(value && value.trim())),
        ),
      )
    : [];
  const latestInvoice = lead.invoices[0] || null;
  const operationalJob =
    (bookingProjection.linkedOperationalJobId
      ? lead.jobs.find(
          (candidate) =>
            candidate.id === bookingProjection.linkedOperationalJobId,
        ) || null
      : null) ||
    selectReusableOperationalJobCandidate({
      candidates: lead.jobs,
      preferredJobId: bookingProjection.linkedOperationalJobId,
    });
  const latestEstimate =
    lead.estimates.find((estimate) => estimate.status !== "CONVERTED") ||
    lead.estimates[0] ||
    null;
  const latestMessage = lead.messages[0] || null;
  const hasMessagingWorkspace = Boolean(
    lead.org.twilioConfig?.phoneNumber ||
    lead.org.smsFromNumberE164 ||
    lead.messages.length > 0,
  );
  const scheduledJobEvent = bookingProjection.activeBookingEvent;
  const openInvoice =
    lead.invoices.find((invoice) => toMoneyDecimal(invoice.balanceDue).gt(0)) || null;
  const primaryStatusValue =
    operationalJob?.dispatchStatus === "ON_THE_WAY"
      ? "ON_THE_WAY"
      : operationalJob?.dispatchStatus === "ON_SITE"
        ? "ON_SITE"
        : operationalJob &&
            operationalJob.status !== "SCHEDULED" &&
            operationalJob.status !== "ESTIMATING"
          ? operationalJob.status
          : primaryJobEvent?.status || bookingProjection.derivedLeadStatus;
  const primaryStatusLabel = formatLabel(primaryStatusValue);
  const hasPaidInvoice = latestInvoice ? isInvoiceSettled(latestInvoice) : false;
  const displayCity = normalizeLeadCity(lead.city) || "-";
  const displayBusinessType = sanitizeLeadBusinessTypeLabel(lead.businessType);
  const openForFollowUp = !lead._count.events && !["DNC", "NOT_INTERESTED", "BOOKED"].includes(lead.status);
  const canEditFollowUp = openForFollowUp && (viewer.internalUser || viewer.calendarAccessRole !== "READ_ONLY")
    && !isEndeavorInboxDemo(scope.orgId, lead);
  const effectiveNextFollowUpAt = !openForFollowUp
    ? null
    : lead.manualFollowUpAt ?? lead.nextFollowUpAt;
  const locationLabel = resolveLeadLocationLabel({
    customerAddressLine: lead.customer?.orgId === lead.orgId ? lead.customer.addressLine : null,
    intakeLocationText: lead.intakeLocationText,
    city: lead.city,
  });
  const jobValueLabel =
    lead.estimatedRevenueCents && lead.estimatedRevenueCents > 0
      ? formatCurrencyFromCents(lead.estimatedRevenueCents)
      : latestInvoice
        ? formatCurrency(latestInvoice.total)
        : "TBD";

  const operationalJobHref = operationalJob
    ? scopedHref(`/app/jobs/records/${operationalJob.id}`)
    : null;
  const overviewHref = detailHref("overview");
  const messagesHref = detailHref("messages");
  const notesHref = messagePage > 1
    ? appendQuery(detailHref("notes"), "messagePage", String(messagePage))
    : detailHref("notes");
  const conversationLinks = { initial: conversationTab, messages: messagePageHref(messagePage), notes: notesHref };
  const conversationKey = JSON.stringify([scope.orgId, lead.id, viewer.id]);
  const photosHref = detailHref("photos");
  const measurementsHref = detailHref("measurements");
  const invoiceHref = detailHref("invoice");
  const createEstimateHref = scopedHref(`/app/estimates?create=1&leadId=${encodeURIComponent(lead.id)}`);
  const latestEstimateHref = !endeavorInquiry && latestEstimate
    ? scopedHref(`/app/estimates/${latestEstimate.id}`)
    : null;
  const scheduleCalendarHref = scopedHref(`/app/calendar?quickAction=schedule&leadId=${encodeURIComponent(lead.id)}`);
  const directionsAddress = resolveDirectionsAddress(
    scheduledJobEvent?.orgId === lead.orgId ? scheduledJobEvent.addressLine : null,
    lead.customer?.orgId === lead.orgId ? lead.customer.addressLine : null,
    lead.intakeLocationText,
  );
  const workflow = resolveContractorWorkflow({
    buyerInquiry: endeavorInquiry,
    now,
    hasMessagingWorkspace,
    latestMessageDirection: latestMessage?.direction || null,
    nextFollowUpAt: effectiveNextFollowUpAt,
    latestEstimateStatus: latestEstimate?.status || null,
    hasScheduledJob: bookingProjection.hasActiveBooking,
    hasOperationalJob: Boolean(operationalJobHref),
    hasLatestInvoice: Boolean(latestInvoice),
    hasOpenInvoice: Boolean(openInvoice),
    latestInvoicePaid: Boolean(
      latestInvoice && latestInvoice.balanceDue.lte(0),
    ),
  });
  const nextActionTarget = resolveContractorWorkflowActionTarget({
    action: workflow.nextAction,
    messagesHref,
    phoneHref: lead.phoneE164 ? `tel:${lead.phoneE164}` : null,
    createEstimateHref,
    latestEstimateHref,
    scheduleCalendarHref,
    operationalJobHref,
    invoiceHref,
    overviewHref,
  });
  const canOpenHomeProject = viewer.internalUser || ["OWNER", "ADMIN"].includes(viewer.calendarAccessRole);
  const inquiryProjectHref = endeavorInquiry && canOpenHomeProject && lead.buyerProject?.orgId === scope.orgId
    ? scopedHref(`/app/builder/projects/${encodeURIComponent(lead.buyerProject.id)}`)
    : null;
  const inquiryAction = endeavorInquiry
    ? endeavorLeadNextAction(workflow.stage, { messages: messagesHref, project: inquiryProjectHref })
    : null;
  const [t, noteLocale] = await Promise.all([getRequestTranslator(), getRequestLocale()]);
  const display = { locale: noteLocale, timeZone: lead.org.dashboardConfig?.calendarTimezone };
  const followUpLabel = noteLocale.startsWith("es")
    ? (effectiveNextFollowUpAt ? "Editar seguimiento" : "Programar seguimiento")
    : (effectiveNextFollowUpAt ? "Edit follow-up" : "Set follow-up");
  const nextAction: WorkflowAction = inquiryAction
    ? { label: t(inquiryAction.kind === "project" ? "endeavor.inquiry.homeProject" : "endeavor.inquiry.messages"), href: inquiryAction.href }
    : {
      label: workflow.nextAction.label,
      href: nextActionTarget.href,
      external: nextActionTarget.external,
    };
  const contactPhoneHref = endeavorInquiry ? endeavorLeadCallHref(lead.phoneE164)
    : lead.phoneE164 ? `tel:${lead.phoneE164}` : null;
  const followUpAction: WorkflowAction = hasMessagingWorkspace || !contactPhoneHref
    ? { label: "Open Follow-up", href: messagesHref }
    : { label: "Call Customer", href: contactPhoneHref, external: true };

  const contactSummary = latestMessage
    ? latestMessage.direction === "INBOUND"
      ? "Customer replied. You owe the next response."
      : effectiveNextFollowUpAt
        ? isOverdueFollowUp(effectiveNextFollowUpAt)
          ? `Follow-up overdue since ${formatDateTime(effectiveNextFollowUpAt, display)}.`
          : `Follow-up set for ${formatDateTime(effectiveNextFollowUpAt, display)}.`
        : `Last outbound contact ${formatDateTime(latestMessage.createdAt, display)}.`
    : lead.calls.length > 0
      ? "Call activity exists, but no message thread is started yet."
      : "No contact logged yet.";
  const estimateSummary = latestEstimate
    ? `${formatLabel(latestEstimate.status)} • ${latestEstimate.estimateNumber}`
    : "No estimate yet.";
  const scheduleSummary = scheduledJobEvent
    ? `${formatLabel(scheduledJobEvent.status)} • ${formatDateTime(scheduledJobEvent.startAt, display)}`
    : operationalJobHref
      ? "Operational job created and ready to run."
      : "No job scheduled yet.";
  const invoiceSummary = latestInvoice
    ? latestInvoice.balanceDue.lte(0)
      ? `Paid • ${formatInvoiceNumber(latestInvoice.invoiceNumber)}`
      : `Balance due ${formatCurrency(latestInvoice.balanceDue)}`
    : "No invoice yet.";

  const returnPathFor = detailHref;

  return (
    <div className="job-detail-shell compact-lead-detail">
      <section className="card job-detail-header" data-workspace-no-fade>
        {/* Use a normal navigation even if client routing has not hydrated. */}
        <a href={backHref} className="table-link compact-lead-back">
          {endeavorInquiry ? "← Back to inquiries" : "← Back to Leads"}
        </a>
        <div className="job-title-row compact-lead-title">
          <h1>{endeavorDemoLeadName(scope.orgId, lead)}</h1>
          <div className="quick-meta">
            <span className={`badge status-${primaryStatusValue.toLowerCase()}`}>{primaryStatusLabel}</span>
            <span className={`badge priority-${lead.priority.toLowerCase()}`}>{formatLabel(lead.priority)} Priority</span>
            {effectiveNextFollowUpAt && isOverdueFollowUp(effectiveNextFollowUpAt) ? <span className="overdue-chip">Overdue</span> : null}
          </div>
        </div>
        <p className="muted compact-lead-meta">
          {[lead.phoneE164, locationLabel, formatLabel(lead.leadSource)].filter(Boolean).join(" · ")}
        </p>
        {jobValueLabel !== "TBD" || latestInvoice || scope.internalUser ? (
          <div className="quick-meta compact-lead-meta">
            {jobValueLabel !== "TBD" ? <span>Job value <strong>{jobValueLabel}</strong></span> : null}
            {latestInvoice ? <span className={`badge job-invoice-badge ${hasPaidInvoice ? "paid" : "unpaid"}`}>{hasPaidInvoice ? "Paid" : "Unpaid"}</span> : null}
            {scope.internalUser ? <span className="muted">Preview: {lead.org.name}</span> : null}
          </div>
        ) : null}
        {error === "spam-confirmation" ? (
          <p role="alert">Confirm the spam action before continuing.</p>
        ) : null}
        {saved === "spam-blocked" ? (
          <p className="form-status">
            Caller blocked as spam. Future auto-text and forwarding will stay
            suppressed.
          </p>
        ) : null}
        {saved === "spam-blocked-retained" ? (
          <p className="form-status">
            Caller blocked as spam. This lead stayed in CRM because it already
            has job, estimate, invoice, or calendar history.
          </p>
        ) : null}

        <div className="compact-lead-actions" aria-label="Lead contact actions">
          {contactPhoneHref ? <a className="btn secondary" href={contactPhoneHref}>Call</a> : null}
          {!lead.phoneE164 && (viewer.internalUser || viewer.calendarAccessRole !== "READ_ONLY") && (
            <AddLeadPhone leadId={lead.id} />
          )}
          <DirectionsLink address={directionsAddress} className="btn secondary" />
          {inquiryProjectHref ? <Link className="btn secondary" href={inquiryProjectHref}>{t("endeavor.inquiry.homeProject")}</Link> : null}
          {!endeavorInquiry && operationalJobHref ? <Link className="btn secondary" href={operationalJobHref}>Open Job</Link> : null}
          <details className="compact-lead-more">
            <summary className="btn secondary">More</summary>
            <div className="compact-lead-tools">
              {lead.phoneE164 ? <a className="btn secondary" href={`sms:${lead.phoneE164}`}>Text on phone</a> : null}
              {(viewer.internalUser || viewer.calendarAccessRole !== "READ_ONLY") && (
                <JobFieldActions
                  key={conversationKey}
                  jobId={lead.id}
                  voiceNotesEnabled={lead.org.voiceNotesEnabled}
                  offlineModeEnabled={lead.org.offlineModeEnabled}
                />
              )}

              <article className="job-schedule-card">
                <h3>Schedule Snapshot</h3>
                {primaryJobEvent ? (
                  <div className="stack-cell">
                    <p>
                      <strong>{formatDateTime(primaryJobEvent.startAt, display)}</strong>
                      {primaryDurationMinutes
                        ? ` • ${primaryDurationMinutes} min`
                        : ""}
                    </p>
                    <p className="muted">Type: {formatLabel(primaryJobEvent.type)}</p>
                    <p className="muted">
                      Assigned techs:{" "}
                      {assignedTechNames.length > 0
                        ? assignedTechNames.join(", ")
                        : "Unassigned"}
                    </p>
                  </div>
                ) : (
                  <p className="muted">No job time scheduled yet.</p>
                )}
                <div
                  className="portal-empty-actions"
                  style={{ justifyContent: "flex-start", marginTop: 10 }}
                >
                  {operationalJobHref ? (
                    <Link className="btn secondary" href={operationalJobHref}>
                      {primaryJobEvent
                        ? "Manage in Operational Job"
                        : "Finish in Operational Job"}
                    </Link>
                  ) : (
                    <Link className="btn secondary" href={scheduleCalendarHref}>
                      {primaryJobEvent
                        ? "Reschedule in Calendar"
                        : "Schedule in Calendar"}
                    </Link>
                  )}
                </div>
              </article>

              <JobStatusControls
                operationalJobId={operationalJob?.id || null}
                hasActiveBooking={bookingProjection.hasActiveBooking}
                initialStatus={
                  operationalJob
                    ? dispatchStatusFromDb(operationalJob.dispatchStatus)
                    : "scheduled"
                }
                offlineModeEnabled={lead.org.offlineModeEnabled}
              />

              {canManageAnyOrgJobs(viewer) ? (
                <DeleteLeadDialog
                  action={deleteLeadAction.bind(null, scope.orgId, lead.id)}
                  title={t("leadRecovery.delete")}
                  description={t("leadRecovery.confirm", { lead: lead.contactName || lead.businessName || lead.phoneE164 || "Lead" })}
                  cancel={t("leadRecovery.cancel")}
                />
              ) : null}
              {lead.phoneE164 && <>
              <form action={blockSpamLeadAction}>
                <input type="hidden" name="leadId" value={lead.id} />
                <input type="hidden" name="orgId" value={lead.orgId} />
                <LeadReturnPath links={conversationLinks} fallback={detailHref(currentTab)} />
                <ConfirmSpamSubmit message="Block this caller? Future automatic texts and forwarding will stay suppressed."
                  style={{ borderColor: "#b91c1c", color: "#b91c1c" }}
                >
                  Block Spam
                </ConfirmSpamSubmit>
              </form>
              <form action={deleteSpamLeadAction}>
                <input type="hidden" name="leadId" value={lead.id} />
                <input type="hidden" name="orgId" value={lead.orgId} />
                <LeadReturnPath links={conversationLinks} fallback={detailHref(currentTab)} />
                <ConfirmSpamSubmit message="Block this caller and delete this lead if it has no linked records?"
                  style={{ borderColor: "#7f1d1d", color: "#7f1d1d" }}
                >
                  Delete Spam Lead
                </ConfirmSpamSubmit>
              </form>
              </>}
            </div>
          </details>
        </div>

        <div className="tab-row job-detail-tabs">
          <Link
            href={overviewHref}
            scroll={false}
            className={`tab-chip ${currentTab === "overview" ? "active" : ""}`}
            aria-current={currentTab === "overview" ? "page" : undefined}
          >
            Details
          </Link>
          <LeadConversationLinks links={conversationLinks} />
          <Link
            href={photosHref}
            scroll={false}
            className={`tab-chip ${currentTab === "photos" ? "active" : ""}`}
            aria-current={currentTab === "photos" ? "page" : undefined}
          >
            Photos
          </Link>
          <Link
            href={measurementsHref}
            scroll={false}
            className={`tab-chip ${currentTab === "measurements" ? "active" : ""}`}
            aria-current={currentTab === "measurements" ? "page" : undefined}
          >
            Measurements
          </Link>
          <Link
            href={invoiceHref}
            scroll={false}
            className={`tab-chip ${currentTab === "invoice" ? "active" : ""}`}
            aria-current={currentTab === "invoice" ? "page" : undefined}
          >
            Invoices
          </Link>
        </div>
      </section>

      {currentTab === "overview" ? (
        <>
          <section className="card">
            <h2>Lead details</h2>
            <dl className="detail-list" style={{ marginTop: 10 }}>
              <div>
                <dt>Business</dt>
                <dd>{lead.businessName || "-"}</dd>
              </div>
              <div>
                <dt>Contact</dt>
                <dd>{lead.contactName || "-"}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>{lead.phoneE164 || "—"}</dd>
              </div>
              <div>
                <dt>Location</dt>
                <dd>{locationLabel || "-"}</dd>
              </div>
              <div>
                <dt>City</dt>
                <dd>{displayCity}</dd>
              </div>
              <div>
                <dt>Type</dt>
                <dd>{displayBusinessType || "-"}</dd>
              </div>
              <div>
                <dt>Lead Source</dt>
                <dd>{formatLabel(lead.leadSource)}</dd>
              </div>
              <div>
                <dt>{noteLocale.startsWith("es") ? "Próximo seguimiento" : "Next Follow-up"}</dt>
                <dd className="stack-cell">
                  {effectiveNextFollowUpAt ? formatDateTime(effectiveNextFollowUpAt, display) : !canEditFollowUp && "—"}
                  {canEditFollowUp && (
                    <Link className="btn secondary" prefetch={false}
                      href={scopedHref(`/app/inbox?leadId=${encodeURIComponent(lead.id)}&context=edit`)}>
                      {followUpLabel}
                    </Link>
                  )}
                </dd>
              </div>
              {!endeavorInquiry && <div>
                <dt>Estimated Value</dt>
                <dd>{formatCurrencyFromCents(lead.estimatedRevenueCents)}</dd>
              </div>}
            </dl>
          </section>

          <section className="card">
            <div className="invoice-header-row">
              <div className="stack-cell">
                <h2>Next Step</h2>
                <p className="muted">{workflow.stageDetail}</p>
              </div>
              <div className="quick-links">
                {renderWorkflowAction(nextAction, "btn primary")}
                {nextAction.href !== followUpAction.href
                  ? renderWorkflowAction(followUpAction, "btn secondary")
                  : null}
                {latestEstimateHref &&
                nextAction.href !== latestEstimateHref ? (
                  <Link className="btn secondary" href={latestEstimateHref}>
                    Open Estimate
                  </Link>
                ) : null}
              </div>
            </div>
            <div className="quick-meta" style={{ marginTop: 12 }}>
              <span className="badge">{workflow.stageLabel}</span>
              {!endeavorInquiry && latestEstimate ? (
                <span className="badge">
                  {formatLabel(latestEstimate.status)}
                </span>
              ) : null}
              {scheduledJobEvent ? (
                <span className="badge">
                  {formatLabel(scheduledJobEvent.status)}
                </span>
              ) : null}
              {latestInvoice ? (
                <span
                  className={`badge status-${latestInvoice.status.toLowerCase()}`}
                >
                  {formatLabel(latestInvoice.status)}
                </span>
              ) : null}
            </div>
            <dl className="detail-list" style={{ marginTop: 12 }}>
              <div>
                <dt>Contact</dt>
                <dd>{contactSummary}</dd>
              </div>
              {!endeavorInquiry && <div>
                <dt>Estimate</dt>
                <dd>{estimateSummary}</dd>
              </div>}
              <div>
                <dt>Schedule</dt>
                <dd>{scheduleSummary}</dd>
              </div>
              <div>
                <dt>Invoice</dt>
                <dd>{invoiceSummary}</dd>
              </div>
            </dl>
          </section>


          <section className="grid two-col">
            <article className="card">
              <h2>Proof View</h2>
              {lead.calls.length === 0 ? (
                <p className="muted" style={{ marginTop: 10 }}>
                  No call proof metadata yet.
                </p>
              ) : (
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>Direction</th>
                        <th>Status</th>
                        <th>Tracking</th>
                        <th>UTM</th>
                        <th>GCLID</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lead.calls.map((call) => (
                        <tr key={call.id}>
                          <td>{formatDateTime(call.startedAt, display)}</td>
                          <td>{formatLabel(call.direction)}</td>
                          <td>{formatLabel(call.status)}</td>
                          <td>{call.trackingNumberE164 || "-"}</td>
                          <td>{call.utmCampaign || "-"}</td>
                          <td>{call.gclid || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>

            <article className="card">
              <h2>Activity Timeline</h2>
              {timeline.length === 0 ? (
                <p className="muted" style={{ marginTop: 10 }}>
                  No activity yet.
                </p>
              ) : (
                <ul className="timeline" style={{ marginTop: 12 }}>
                  {timeline.map((item) => (
                    <li key={item.id} className="timeline-item">
                      <div className="timeline-dot" />
                      <div className="timeline-content">
                        <p>
                          <strong>{item.title}</strong>
                        </p>
                        {item.details ? (
                          <p className="muted">{item.details}</p>
                        ) : null}
                        <p className="muted">
                          {formatDateTime(item.timestamp, display)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </section>
        </>
      ) : null}

      {conversationTab ? (
        <LeadConversationPanel key={`messages:${conversationKey}`} initial={conversationTab} tab="messages">
          <h2>Messages</h2>
          {messageLastPage > 1 && (
            <nav className="lead-queue-pages" aria-label="Message history pages">
              <span>History {messagePage} of {messageLastPage} · {messageCount} messages</span>
              <div>
                {messagePage > 1 && <Link className="btn secondary" href={messagePageHref(messagePage - 1)} prefetch={false}>Newer messages</Link>}
                {messagePage < messageLastPage && <Link className="btn secondary" href={messagePageHref(messagePage + 1)} prefetch={false}>Older messages</Link>}
              </div>
            </nav>
          )}
          <LeadMessageThread
            key={messagePage}
            leadId={lead.id}
            readOnlyHistory={messagePage > 1}
            missingPhone={!lead.phoneE164}
            conversationEntry={conversationTab}
            olderPageHref={messageLastPage === 1 ? messagePageHref(2) : undefined}
            senderNumber={
              lead.org.twilioConfig?.phoneNumber ||
              lead.org.smsFromNumberE164 ||
              null
            }
            canSend={canComposeManualSms(twilioReadiness.code)}
            composerNotice={getTwilioMessagingComposeNotice(twilioReadiness.code)}
            templates={lead.org.smsTemplates}
            initialMessages={threadMessages.reverse().map((message) => ({
              ...message,
              createdAt: message.createdAt.toISOString(),
            }))}
          />
        </LeadConversationPanel>
      ) : null}

      {conversationTab ? (
        <LeadConversationPanel key={`notes:${conversationKey}`} initial={conversationTab} tab="notes">
          {(viewer.internalUser || viewer.calendarAccessRole !== "READ_ONLY") && (
            <article className="card">
              <h2>{noteLocale === "es" ? "Notas de campo" : "Field Notes"}</h2>
              <p className="muted">{noteLocale === "es" ? "Guarda los detalles de este trabajo aquí." : "Store supporting notes tied to this lead workspace."}</p>
              <JobNoteForm
                action={addJobNoteAction}
                jobId={lead.id}
                offline={lead.org.offlineModeEnabled}
                initialKey={randomUUID()}
                result={saved === "note" ? "saved" : error === "note" ? "error" : null}
              >
                <input type="hidden" name="leadId" value={lead.id} />
                <input type="hidden" name="orgId" value={lead.orgId} />
                <input type="hidden" name="noteOwner" value={viewer.id} />
                <input type="hidden" name="returnPath" value={notesHref} />
              </JobNoteForm>
            </article>
          )}

          <article className="card">
            <h2>{noteLocale === "es" ? "Historial de notas" : "Notes History"}</h2>
            {lead.leadNotes.length === 0 ? (
              <p className="muted" style={{ marginTop: 10 }}>
                {noteLocale === "es" ? "Aún no hay notas." : "No notes yet."}
              </p>
            ) : (
              <ul className="notes-list" style={{ marginTop: 12 }}>
                {lead.leadNotes.map((note) => (
                  <li key={note.id} className="notes-item">
                    <p>{note.body}</p>
                    <p className="muted">
                      {formatDateTime(note.createdAt, display)} •{" "}
                      {note.createdBy?.name || note.createdBy?.email || (noteLocale === "es" ? "Equipo" : "Team")}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </LeadConversationPanel>
      ) : null}

      {currentTab === "photos" ? (
        <section className="grid two-col">
          <article className="card">
            <h2>Upload Site Photo</h2>
            <p className="muted">
              Add supporting photos directly inside this lead workspace.
            </p>

            <JobPhotoUploader jobId={lead.id} />
          </article>

          <article className="card">
            <h2>Photo Gallery</h2>
            {resolvedLeadPhotos.length === 0 ? (
              <p className="muted" style={{ marginTop: 10 }}>
                No photos yet.
              </p>
            ) : (
              <div className="photo-grid" style={{ marginTop: 12 }}>
                {resolvedLeadPhotos.map((photo) => (
                  <figure key={photo.id} className="photo-item">
                    {photo.resolvedUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={photo.resolvedUrl}
                        alt={photo.caption || photo.fileName}
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <div className="muted" style={{ padding: 12 }}>
                        Photo unavailable.
                      </div>
                    )}
                    <figcaption>
                      <p>{photo.caption || photo.fileName}</p>
                      <p className="muted">
                        {formatDateTime(photo.createdAt, display)} •{" "}
                        {photo.createdBy?.name ||
                          photo.createdBy?.email ||
                          "Team"}
                      </p>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </article>
        </section>
      ) : null}

      {currentTab === "measurements" ? (
        <section className="grid two-col">
          <article className="card">
            <h2>Add Measurement</h2>
            <p className="muted">
              Track dimensions and job measurements used for quoting and
              invoicing.
            </p>

            <form
              action={addJobMeasurementAction}
              className="auth-form"
              style={{ marginTop: 12 }}
            >
              <input type="hidden" name="leadId" value={lead.id} />
              <input type="hidden" name="orgId" value={lead.orgId} />
              <input
                type="hidden"
                name="returnPath"
                value={returnPathFor("measurements")}
              />

              <label>
                Label
                <input
                  name="label"
                  maxLength={120}
                  placeholder="Deck length"
                  required
                />
              </label>

              <label>
                Value
                <input name="value" maxLength={120} placeholder="32" required />
              </label>

              <label>
                Unit (optional)
                <input name="unit" maxLength={40} placeholder="ft" />
              </label>

              <label>
                Notes (optional)
                <textarea
                  name="notes"
                  rows={3}
                  maxLength={1000}
                  placeholder="Measured from driveway edge."
                />
              </label>

              <PendingSubmitButton>Save measurement</PendingSubmitButton>

              {saved === "measurement" ? (
                <p className="form-status">Measurement saved.</p>
              ) : null}
              {error === "measurement" ? (
                <p className="form-status">
                  Label and value are required with valid lengths.
                </p>
              ) : null}
            </form>
          </article>

          <article className="card">
            <h2>Measurement Log</h2>
            {lead.measurements.length === 0 ? (
              <p className="muted" style={{ marginTop: 10 }}>
                No measurements yet.
              </p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Measurement</th>
                      <th>Value</th>
                      <th>Notes</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lead.measurements.map((row) => (
                      <tr key={row.id}>
                        <td>{row.label}</td>
                        <td>
                          {row.value}
                          {row.unit ? ` ${row.unit}` : ""}
                        </td>
                        <td>{row.notes || "-"}</td>
                        <td>
                          <div className="stack-cell">
                            <span>{formatDateTime(row.createdAt, display)}</span>
                            <span className="muted">
                              {row.createdBy?.name ||
                                row.createdBy?.email ||
                                "Team"}
                            </span>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </article>
        </section>
      ) : null}

      {currentTab === "invoice" ? (
        <section className="card">
          <div className="invoice-header-row">
            <div className="stack-cell">
              <h2>Invoices</h2>
              <p className="muted">
                Create professional invoices from this lead workspace and track
                manual payments.
              </p>
            </div>
            <form action={createInvoiceAction}>
              <input type="hidden" name="leadId" value={lead.id} />
              <input type="hidden" name="orgId" value={lead.orgId} />
              <input
                type="hidden"
                name="returnPath"
                value={returnPathFor("invoice")}
              />
              <button className="btn primary" type="submit">
                Create Invoice
              </button>
            </form>
          </div>

          {lead.invoices.length === 0 ? (
            <p className="muted" style={{ marginTop: 12 }}>
              No invoices yet. Click Create Invoice to generate one from this
              lead workspace.
            </p>
          ) : (
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Invoice</th>
                    <th>Status</th>
                    <th>Total</th>
                    <th>Paid</th>
                    <th>Balance</th>
                    <th>Due</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {lead.invoices.map((invoice) => {
                    const detailPath = scopedHref(`/app/invoices/${invoice.id}`);
                    const downloadablePdfPath = `/api/invoices/${invoice.id}/pdf`;
                    const settled = isInvoiceSettled(invoice);
                    const statusClass = getInvoiceStatusClass(invoice.status);

                    return (
                      <tr key={invoice.id}>
                        <td>
                          <Link className="table-link" href={detailPath}>
                            {formatInvoiceNumber(invoice.invoiceNumber)}
                          </Link>
                        </td>
                        <td>
                          <span
                            className={`badge status-${statusClass}`}
                          >
                            {formatLabel(invoice.status)}
                          </span>
                        </td>
                        <td>{formatCurrency(invoice.total)}</td>
                        <td>{formatCurrency(invoice.amountPaid)}</td>
                        <td>{formatCurrency(invoice.balanceDue)}</td>
                        <td>{formatDateTime(invoice.dueDate)}</td>
                        <td>
                          <div className="quick-links">
                            <Link className="btn secondary" href={detailPath}>
                              Open
                            </Link>
                            <a
                              className="btn secondary"
                              href={downloadablePdfPath}
                              target="_blank"
                              rel="noreferrer"
                            >
                              PDF
                            </a>
                            <form action={quickMarkInvoicePaidAction}>
                              <input
                                type="hidden"
                                name="leadId"
                                value={lead.id}
                              />
                              <input
                                type="hidden"
                                name="orgId"
                                value={lead.orgId}
                              />
                              <input
                                type="hidden"
                                name="returnPath"
                                value={returnPathFor("invoice")}
                              />
                              <input
                                type="hidden"
                                name="invoiceId"
                                value={invoice.id}
                              />
                              <button
                                className="btn secondary"
                                type="submit"
                                disabled={settled}
                              >
                                Mark Paid
                              </button>
                            </form>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {error === "invoice-empty" ? (
            <p className="form-status">
              Add an estimated amount before creating an invoice from this job.
            </p>
          ) : null}
          {saved === "invoice-paid" ? (
            <p className="form-status">Invoice marked paid.</p>
          ) : null}
          {error === "invoice-paid" ? (
            <p className="form-status">Could not mark invoice as paid.</p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
