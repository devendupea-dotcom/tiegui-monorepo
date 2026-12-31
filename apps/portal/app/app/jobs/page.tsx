import { compareDueLeads, visibleFollowUpWhere } from "@/lib/manual-follow-up";
import { contactMethod, currentStaffStep, contactTime, latestStaffContact } from "@/lib/staff-contact";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { leadQueueOrder } from "@/lib/lead-queue-order";
import { endeavorDemoLeadName } from "@/lib/endeavor-demo";
import { ConfirmSpamSubmit } from "@/components/confirm-spam-submit";
import { isSpamBlockConfirmed, spamBlockConfirmationField } from "@/lib/spam-block-confirmation";
import { canManageAnyOrgJobs } from "@/lib/app-api-permissions";
import { workerLeadScope } from "@/lib/job-worker-scope";
import { endeavorLeadCallHref } from "@/lib/endeavor-lead-actions";
import { metaInboxSummary } from "@/lib/meta-inbox-store";
import { isEndeavorPortal } from "@/lib/endeavor-portal";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import {
  activeBookingEventStatuses, bookingEventTypes, deriveLeadBookingProjection,
} from "@/lib/booking-read-model";
import { collectLeadQueueSignals, getLeadQueuePage } from "@/lib/lead-queue-pagination";
import { getRequestLocale, getRequestTranslator } from "@/lib/i18n";
import { sanitizeLeadBusinessTypeLabel } from "@/lib/lead-display";
import { blockLeadAsSpam } from "@/lib/lead-spam";
import {
  getLeadSpamReviewByLead,
} from "@/lib/lead-spam-review";
import {
  normalizeLeadCity,
  resolveLeadLocationLabel,
} from "@/lib/lead-location";
import {
  operationalJobCandidateSelect,
  selectReusableOperationalJobCandidate,
} from "@/lib/operational-jobs";
import { prisma } from "@/lib/prisma";
import {
  formatDateTime,
  isOverdueFollowUp,
  leadPriorityOptions,
  leadStatusOptions,
} from "@/lib/hq";
import {
  getContractorWorkflowTone,
  resolveContractorWorkflow,
  resolveContractorWorkflowActionTarget,
} from "@/lib/contractor-workflow";
import { isLeadSeedReviewCandidate, leadSeedRestoreNote } from "@/lib/lead-seed-review";
import { lockInboundLeadPhone } from "@/lib/website-intake-dedupe";
import { shouldRouteLeadToPipelineSpamReview } from "@/lib/lead-spam-lane";
import { StatusPill } from "../dashboard-ui";
import LeadQueueCard from "./lead-queue-card";
import { contactInitials } from "../customers/contact-initials";
import {
  getParam,
  requireAppOrgActor,
  resolveAppScope,
  withOrgQuery,
} from "../_lib/portal-scope";
import {
  canShowQuickAdd,
  isWorkerScopedPageViewer,
  requireAppPageViewer,
} from "../_lib/portal-viewer";

export const dynamic = "force-dynamic";

function isLeadStatus(
  value: string,
): value is (typeof leadStatusOptions)[number] {
  return leadStatusOptions.some((option) => option === value);
}

function isLeadPriority(
  value: string,
): value is (typeof leadPriorityOptions)[number] {
  return leadPriorityOptions.some((option) => option === value);
}

type JobsLane = "pipeline" | "spam" | "all" | "seed";

function isJobsLane(value: string): value is JobsLane {
  return value === "pipeline" || value === "spam" || value === "all" || value === "seed";
}

function appendQuery(path: string, key: string, value: string): string {
  const joiner = path.includes("?") ? "&" : "?";
  return `${path}${joiner}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

function getSafeJobsReturnPath(rawValue: string, fallback: string): string {
  const trimmed = rawValue.trim();
  if (trimmed.startsWith("/app/jobs")) {
    return trimmed;
  }
  return fallback;
}

async function requireLeadListActionAccess(formData: FormData) {
  const leadId = String(formData.get("leadId") || "").trim();
  const orgId = String(formData.get("orgId") || "").trim();

  if (!leadId || !orgId) {
    redirect("/app/jobs");
  }

  const actor = await requireAppOrgActor("/app/jobs", orgId);
  const fallbackReturn = withOrgQuery(
    "/app/jobs?lane=spam&openOnly=0",
    orgId,
    actor.internalUser,
  );
  const returnPath = getSafeJobsReturnPath(
    String(formData.get("returnPath") || ""),
    fallbackReturn,
  );

  if (!actor.internalUser && actor.calendarAccessRole === "READ_ONLY") {
    redirect(returnPath);
  }

  if (!actor.internalUser && actor.calendarAccessRole === "WORKER") {
    const workerAllowed = await prisma.lead.findFirst({
      where: {
        id: leadId,
        orgId,
        OR: [
          { assignedToUserId: actor.id },
          { createdByUserId: actor.id },
          { events: { some: { assignedToUserId: actor.id } } },
          {
            events: {
              some: {
                workerAssignments: { some: { workerUserId: actor.id } },
              },
            },
          },
        ],
      },
      select: { id: true },
    });

    if (!workerAllowed) {
      redirect(returnPath);
    }
  }

  const lead = await prisma.lead.findFirst({
    where: { id: leadId, orgId },
    select: {
      id: true,
      orgId: true,
      phoneE164: true,
    },
  });

  if (!lead) {
    redirect(returnPath);
  }

  return { actor, lead, returnPath, internalUser: actor.internalUser };
}

async function blockSpamLeadFromListAction(formData: FormData) {
  "use server";

  const scoped = await requireLeadListActionAccess(formData);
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
      blockedCallerReason:
        "Blocked from Leads spam review as spam or junk lead.",
      noteBody:
        "[Spam] Caller blocked from Leads spam review. Future auto-text and forwarding should stay suppressed.",
    });
  });

  revalidatePath(`/app/jobs/${scoped.lead.id}`);
  revalidatePath("/app/jobs");
  revalidatePath("/app/inbox");

  redirect(appendQuery(scoped.returnPath, "saved", "spam-blocked"));
}

function seedReviewSelect(orgId: string) {
  return {
    contactName: true, businessName: true, businessType: true, sourceDetail: true,
    status: true, invoiceStatus: true, notes: true,
    events: { where: { orgId, type: { in: bookingEventTypes }, status: { in: activeBookingEventStatuses } }, select: { id: true }, take: 1 },
    leadNotes: {
      where: {
        orgId,
        body: leadSeedRestoreNote,
        createdBy: { is: { organizationMemberships: {
          some: { organizationId: orgId, status: "ACTIVE", role: "OWNER" },
        } } },
      },
      select: { id: true },
      take: 1,
    },
    _count: { select: { leadNotes: { where: { orgId } }, jobs: { where: { orgId } }, estimates: { where: { orgId } }, invoices: { where: { orgId } } } },
  } satisfies Prisma.LeadSelect;
}

function isSeedReviewRow(lead: Prisma.LeadGetPayload<{ select: ReturnType<typeof seedReviewSelect> }>) {
  return isLeadSeedReviewCandidate({
    ...lead,
    hasBooking: lead.events.length > 0, hasInvoice: lead._count.invoices > 0,
    hasEstimate: lead._count.estimates > 0, hasJob: lead._count.jobs > 0,
    restored: lead.leadNotes.length > 0,
  });
}

async function restoreSeedLeadAction(formData: FormData) {
  "use server";

  const orgId = String(formData.get("orgId") || "");
  const leadId = String(formData.get("leadId") || "");
  if (!orgId || !leadId) redirect("/app/jobs");
  const actor = await requireAppOrgActor("/app/jobs", orgId);
  const returnPath = withOrgQuery("/app/jobs?lane=seed&openOnly=0", orgId, actor.internalUser);
  if (actor.internalUser || actor.calendarAccessRole !== "OWNER" || !actor.id ||
      formData.get("confirmRestore") !== "yes") {
    redirect(appendQuery(returnPath, "error", "seed-restore-confirmation"));
  }
  const restored = await prisma.$transaction(async (tx) => {
    const match = await tx.lead.findFirst({ where: { id: leadId, orgId }, select: { phoneE164: true } });
    if (!match) return false;
    if (match.phoneE164) await lockInboundLeadPhone(tx, orgId, match.phoneE164);
    const lead = await tx.lead.findFirst({ where: { id: leadId, orgId }, select: seedReviewSelect(orgId) });
    if (!lead || !isSeedReviewRow(lead)) return false;
    await tx.leadNote.create({ data: { orgId, leadId, body: leadSeedRestoreNote, createdByUserId: actor.id } });
    return true;
  });
  revalidatePath("/app/jobs");
  redirect(appendQuery(returnPath, restored ? "saved" : "error", restored ? "seed-restored" : "seed-restore-stale"));
}

export default async function JobsPage(props: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const searchParams = await props.searchParams;
  const t = await getRequestTranslator();
  const requestedOrgId = getParam(searchParams?.orgId);
  const mobileMode = getParam(searchParams?.mobile) === "1";
  const status = getParam(searchParams?.status);
  const priority = getParam(searchParams?.priority);
  const query = getParam(searchParams?.q)?.trim().slice(0, 100) || "";
  const requestedLane = getParam(searchParams?.lane);
  const lane: JobsLane = isJobsLane(requestedLane) ? requestedLane : "pipeline";
  const openOnly =
    getParam(searchParams?.openOnly) || (lane === "pipeline" ? "1" : "0");
  const saved = getParam(searchParams?.saved);
  const error = getParam(searchParams?.error);
  const requestedPage = getParam(searchParams?.page);
  const dueOnly = getParam(searchParams?.due) === "1";

  const scope = await resolveAppScope({
    nextPath: "/app/jobs",
    requestedOrgId,
  });
  const scopedHref = (path: string) => buildWorkspaceHref(path, {
    orgId: scope.orgId,
    mobile: getParam(searchParams?.mobile) === "1",
  });
  const viewer = await requireAppPageViewer({
    nextPath: "/app/jobs",
    orgId: scope.orgId,
  });
  const canAddLead = canShowQuickAdd(viewer, scope);
  const emptyLeadBody = canAddLead ? t("jobs.onboardingEmptyBody") : t("dashboard.owner.leadEngine.emptyBody");
  if (!scope.onboardingComplete) {
    return (
      <section className="card">
        <h1>{t("jobs.title")}</h1>
        <div className="portal-empty-state">
          <strong>{t("jobs.onboardingEmptyTitle")}</strong>
          <p className="muted">{emptyLeadBody}</p>
          <div className="portal-empty-actions">
            {canAddLead && (
              <Link className="btn primary" href={scopedHref("/app?quickAdd=1")}>
                {t("buttons.addLead")}
              </Link>
            )}
            <Link
              className="btn secondary"
              href={scopedHref("/app/onboarding?step=1")}
            >
              {t("buttons.finishOnboarding")}
            </Link>
          </div>
        </div>
      </section>
    );
  }

  const endeavorInquiry = isEndeavorPortal(scope.orgId);
  const simpleInquiryQueue = endeavorInquiry && lane === "pipeline";
  const handoffs = endeavorInquiry && !viewer.internalUser && canManageAnyOrgJobs(viewer);
  // The builder uses Inquiries instead of the general inbox navigation.
  const social = handoffs ? await metaInboxSummary(viewer).catch(() => null) : null;
  const mine = handoffs && getParam(searchParams?.mine) === "1";
  const [locale, dashboard] = await Promise.all([
    getRequestLocale(),
    prisma.orgDashboardConfig.findUnique({ where: { orgId: scope.orgId }, select: { calendarTimezone: true } }),
  ]);
  const display = { locale, timeZone: dashboard?.calendarTimezone };

  const where: Prisma.LeadWhereInput = {
    ...(isWorkerScopedPageViewer(viewer) ? workerLeadScope(scope.orgId, viewer.id) : { orgId: scope.orgId }),
    ...(mine && { assignedToUserId: viewer.id }),
  };

  if (isLeadPriority(priority)) {
    where.priority = priority;
  }

  const filters: Prisma.LeadWhereInput[] = [];
  const activeBooking: Prisma.EventWhereInput = {
    orgId: scope.orgId, type: { in: bookingEventTypes }, status: { in: activeBookingEventStatuses },
  };
  if (isLeadStatus(status)) {
    if (status === "BOOKED") {
      filters.push({
        OR: [{ status: "BOOKED" }, { status: { not: "DNC" }, events: { some: activeBooking } }],
      });
    } else if (status === "DNC") {
      filters.push({ status });
    } else {
      filters.push({ status, events: { none: activeBooking } });
    }
  }
  if (openOnly === "1") {
    filters.push({
      AND: [{ status: { not: "DNC" } }, { OR: [{ status: { not: "NOT_INTERESTED" } }, { events: { some: activeBooking } }] }],
    });
  }
  if (dueOnly) {
    filters.push({
      ...visibleFollowUpWhere({ lte: new Date() }),
      events: { none: activeBooking },
      status: { notIn: ["DNC", "NOT_INTERESTED", "BOOKED"] },
    });
  }
  const queueSort = leadQueueOrder(dueOnly);
  if (query) {
    const contains = { contains: query, mode: "insensitive" as const };
    const digits = /^[+()\d\s.-]+$/.test(query) ? query.replace(/\D/g, "") : "";
    filters.push({
        OR: [
          { contactName: contains },
          { businessName: contains },
          { city: contains },
          { intakeLocationText: contains },
          { customer: { is: {
            orgId: scope.orgId,
            OR: [{ addressLine: contains }, { name: contains }, { email: contains }],
          } } },
          ...(digits.length >= 3 ? [{ phoneE164: { contains: digits } }] : []),
        ],
    });
  }

  if (filters.length) where.AND = filters;
  const spamBlockMessage = t("jobs.blockSpam") + "?";
  const candidates = await prisma.lead.findMany({
    where,
    select: {
      ...seedReviewSelect(scope.orgId),
      manualFollowUpAt: true,
      nextFollowUpAt: true,
      id: true,
      phoneE164: true,
      invoices: {
        where: { orgId: scope.orgId, status: { in: ["SENT", "PAID", "PARTIAL", "OVERDUE"] } },
        select: { id: true },
        take: 1,
      },
      estimates: {
        where: { orgId: scope.orgId, archivedAt: null },
        select: { id: true },
        take: 1,
      },

      messages: {
        where: { orgId: scope.orgId, direction: "INBOUND" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { body: true },
        take: 1,
      },
    },
    orderBy: queueSort,
  });
  if (dueOnly) candidates.sort(compareDueLeads);
  const seedIds = new Set(candidates.filter(isSeedReviewRow).map(({ id }) => id));
  const liveCandidates = candidates.filter(({ id }) => !seedIds.has(id));
  const canRestoreSeed = !viewer.internalUser && viewer.calendarAccessRole === "OWNER";
  const spamReviewByLead = await collectLeadQueueSignals(liveCandidates, (batch) =>
    getLeadSpamReviewByLead({
      orgId: scope.orgId,
      leads: batch.map(({ id, phoneE164 }) => ({ leadId: id, phoneE164 })),
    }),
  );
  const spamIds = new Set(liveCandidates.filter((lead) =>
    shouldRouteLeadToPipelineSpamReview({
      status: lead.status,
      invoiceStatus: lead.invoiceStatus,
      hasBooking: lead.events.length > 0,
      hasInvoice: lead.invoices.length > 0,
      hasEstimate: lead.estimates.length > 0,
      hasNotes: Boolean(lead.notes?.trim()) || lead._count.leadNotes > 0,
      potentialSpamSignals: spamReviewByLead.get(lead.id)?.potentialSpamSignals,
      latestInboundBody: lead.messages[0]?.body,
    }),
  ).map((lead) => lead.id));
  const isSpam = (id: string) => spamIds.has(id);
  const spamReviewCount = spamIds.size;
  const pipelineCount = liveCandidates.length - spamReviewCount;
  const allCount = liveCandidates.length;
  const pageResults = getLeadQueuePage(
    lane === "seed" ? candidates.filter((item) => seedIds.has(item.id))
      : liveCandidates.filter((item) => lane === "all" || isSpam(item.id) === (lane === "spam")),
    requestedPage,
  );

  const staffContacts = handoffs && simpleInquiryQueue && pageResults.rows.length
    ? await prisma.lead.findMany({
        where: { AND: [where, { id: { in: pageResults.rows.map(row => row.id) } }] },
        select: {
          id: true, leadNotes: latestStaffContact(scope.orgId),
          assignedTo: { select: {
            name: true, email: true, organizationMemberships: {
              where: { organizationId: scope.orgId, status: "ACTIVE" }, select: { id: true }, take: 1,
            },
          } },
        },
      })
    : [];
  const contactsByLead = new Map(staffContacts.map(row => [row.id, row]));
  const jobs = pageResults.rows.length ? await prisma.lead.findMany({
    where: { AND: [where, { id: { in: pageResults.rows.map((row) => row.id) } }] },
    select: {
      id: true,
      status: true,
      priority: true,
      contactName: true,
      businessName: true,
      phoneE164: true,
      sourceDetail: true,
      buyerProject: simpleInquiryQueue && { select: {
        orgId: true, selectedHomeTitle: true, internalNextStep: handoffs, journeyCompletedAt: handoffs,
      } },
      city: true,
      intakeLocationText: true,
      businessType: true,
      manualFollowUpAt: true,
      nextFollowUpAt: true,
      updatedAt: true,
      customer: {
        select: {
          orgId: true,
          addressLine: true,
        },
      },
      events: {
        where: { orgId: scope.orgId, type: { in: bookingEventTypes } },
        select: {
          id: true,
          jobId: true,
          type: true,
          status: true,
          startAt: true,
          endAt: true,
          createdAt: true,
          updatedAt: true,
          addressLine: true,
        },
        orderBy: [{ startAt: "asc" }, { createdAt: "asc" }],
        take: 12,
      },
      invoices: {
        select: {
          id: true,
          status: true,
          balanceDue: true,
        },
        orderBy: [{ createdAt: "desc" }],
        take: 3,
      },
      estimates: {
        select: {
          id: true,
          status: true,
        },
        where: {
          archivedAt: null,
        },
        orderBy: [{ updatedAt: "desc" }],
        take: 4,
      },
      messages: {
        select: {
          direction: true,
        },
        orderBy: [{ createdAt: "desc" }],
        take: 1,
      },
      jobs: {
        select: operationalJobCandidateSelect,
        orderBy: [{ updatedAt: "desc" }],
        take: 12,
      },
      _count: {
        select: {
          leadNotes: true,
          leadPhotos: true,
          measurements: true,
        },
      },
    },
    orderBy: queueSort,
  }) : [];
  const absentActiveEvents = jobs.length ? await prisma.event.findMany({
    where: { ...activeBooking, leadId: { in: jobs.map((job) => job.id) } },
    distinct: ["leadId"],
    orderBy: [{ startAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true, jobId: true, leadId: true, type: true, status: true, startAt: true,
      endAt: true, createdAt: true, updatedAt: true, addressLine: true,
    },
  }) : [];
  const activeEventsByLead = new Map(absentActiveEvents.map((event) => [event.leadId, event]));
  const buildJobsHref = (
    overrides: Partial<
      Record<"status" | "priority" | "openOnly" | "lane" | "q" | "page" | "due" | "mine", string>
    >,
  ) => {
    const params = new URLSearchParams();
    const nextFilters = {
      status,
      priority,
      openOnly,
      lane,
      q: query,
      due: dueOnly ? "1" : "",
      mine: mine ? "1" : "",
      ...overrides,
    };

    for (const [key, value] of Object.entries(nextFilters)) {
      if (value) {
        params.set(key, value);
      }
    }

    const queryString = params.toString();
    return scopedHref(`/app/jobs${queryString ? `?${queryString}` : ""}`);
  };
  const returnToLeadQueue = encodeURIComponent(buildJobsHref({ page: String(pageResults.page) }));
  const leadDetailHref = (id: string, tab = "overview") =>
    scopedHref(`/app/jobs/${encodeURIComponent(id)}?tab=${tab}&fromLeads=${returnToLeadQueue}`);
  if (dueOnly) jobs.sort(compareDueLeads);
  const hydratedJobs = jobs.map((job) => {
    const activeEvent = activeEventsByLead.get(job.id);
    const bookingProjection = deriveLeadBookingProjection({
      leadStatus: job.status,
      events: activeEvent && !job.events.some((event) => event.id === activeEvent.id)
        ? [...job.events, activeEvent]
        : job.events,
      jobs: job.jobs,
    });
    const locationLabel =
      resolveLeadLocationLabel({
        eventAddressLine:
          bookingProjection.activeBookingEvent?.addressLine || null,
        customerAddressLine: job.customer?.orgId === scope.orgId ? job.customer.addressLine : null,
        intakeLocationText: job.intakeLocationText,
        city: job.city,
      }) ||
      normalizeLeadCity(job.city) ||
      "-";
    const workTypeLabel = sanitizeLeadBusinessTypeLabel(job.businessType);
    const operationalJob =
      (bookingProjection.linkedOperationalJobId
        ? job.jobs.find(
            (candidate) =>
              candidate.id === bookingProjection.linkedOperationalJobId,
          ) || null
        : null) ||
      selectReusableOperationalJobCandidate({
        candidates: job.jobs,
        preferredJobId: bookingProjection.linkedOperationalJobId,
      });
    const latestEstimate =
      job.estimates.find((estimate) => estimate.status !== "CONVERTED") ||
      job.estimates[0] ||
      null;
    const latestInvoice = job.invoices[0] || null;
    const spamReview = spamReviewByLead.get(job.id);
    const overviewHref = leadDetailHref(job.id, handoffs ? "contact" : "overview");
    const operationalJobHref = operationalJob?.id
      ? scopedHref(`/app/jobs/records/${operationalJob.id}`)
      : null;
    const nextFollowUpAt = ["BOOKED", "DNC", "NOT_INTERESTED"].includes(bookingProjection.derivedLeadStatus)
      ? null
      : job.manualFollowUpAt ?? job.nextFollowUpAt;
    const resolvedWorkflow = resolveContractorWorkflow({
      buyerInquiry: endeavorInquiry,
      hasMessagingWorkspace: job.messages.length > 0,
      latestMessageDirection: job.messages[0]?.direction || null,
      nextFollowUpAt,
      latestEstimateStatus: latestEstimate?.status || null,
      hasScheduledJob: bookingProjection.hasActiveBooking,
      hasOperationalJob: Boolean(operationalJob?.id),
      hasLatestInvoice: Boolean(latestInvoice),
      hasOpenInvoice: job.invoices.some((invoice) => invoice.balanceDue.gt(0)),
      latestInvoicePaid: Boolean(
        latestInvoice && latestInvoice.balanceDue.lte(0),
      ),
    });
    const workflow = endeavorInquiry ? {
      ...resolvedWorkflow,
      stageLabel: resolvedWorkflow.stage === "lead_active"
        ? t(bookingProjection.hasActiveBooking ? "endeavor.staff.appointment" : "endeavor.staff.inquiry")
        : resolvedWorkflow.stageLabel,
      nextAction: { kind: "open_lead" as const, label: t("endeavor.inquiry.viewDetails") },
    } : resolvedWorkflow;
    const workflowAction = resolveContractorWorkflowActionTarget({
      action: workflow.nextAction,
      messagesHref: leadDetailHref(job.id, "messages"),
      phoneHref: job.phoneE164 ? `tel:${job.phoneE164}` : null,
      createEstimateHref: scopedHref(`/app/estimates?create=1&leadId=${encodeURIComponent(job.id)}`),
      latestEstimateHref: latestEstimate
        ? scopedHref(`/app/estimates/${latestEstimate.id}`)
        : null,
      scheduleCalendarHref: scopedHref(`/app/calendar?quickAction=schedule&leadId=${encodeURIComponent(job.id)}`),
      operationalJobHref,
      invoiceHref: leadDetailHref(job.id, "invoice"),
      overviewHref,
    });

    return {
      ...job,
      displayName: endeavorDemoLeadName(scope.orgId, job),
      status: bookingProjection.derivedLeadStatus,
      nextFollowUpAt,
      locationLabel,
      workTypeLabel,
      operationalJobId: operationalJob?.id || null,
      workflow,
      workflowAction,
      overviewHref,
      operationalJobHref,
      potentialSpam: Boolean(spamReview?.potentialSpam),
      potentialSpamSignals: spamReview?.potentialSpamSignals || [],
      failedOutboundCount: spamReview?.failedOutboundCount || 0,
    };
  });

  const visibleJobs = hydratedJobs;
  const hasAnyLeads =
    allCount > 0 || Boolean(query || status || priority || dueOnly);
  const visibleRange = t("jobs.resultRange", {
    from: pageResults.from, to: pageResults.to, total: pageResults.total,
  });

  const statusLabel = (value: string) =>
    t(`status.${value.toLowerCase()}` as never);
  const priorityLabel = (value: string) =>
    t(`priority.${value.toLowerCase()}` as never);

  return (
    <div className="lead-workspace" data-workspace-no-fade>
      <header className="lead-workspace-head workspace-glass-heading">
        <div className="daily-contact-heading">
          <h1>{endeavorInquiry ? t("endeavor.staff.inquiryTitle") : t("appNav.jobs")}</h1>
          {social?.connected && (
            <Link className="btn secondary" href={scopedHref("/app/inbox/meta")} prefetch={false}>
              {locale === "es" ? "Bandeja de Meta" : "Meta inbox"}{social.unread > 0 ? ` · ${social.unread}` : ""}
            </Link>
          )}
          {!endeavorInquiry && canAddLead && (
            <Link className="btn primary" href={appendQuery(buildJobsHref({ page: String(pageResults.page) }), "quickAdd", "1")} prefetch={false}>
              <span aria-hidden="true">+</span> {t("buttons.addLead")}
            </Link>
          )}
        </div>
        {endeavorInquiry && <p className="muted lead-workspace-intro">{t("endeavor.staff.inquiryIntro")}</p>}
        {endeavorInquiry && canManageAnyOrgJobs(viewer) && (
          <Link className="btn secondary" href={scopedHref("/app/jobs/deleted")}>
            {t("leadRecovery.title")}
          </Link>
        )}
        {saved === "lead-deleted" ? <p role="status">{t("leadRecovery.deleted")}</p> : null}
        {saved === "lead-unavailable" ? <p role="alert">{t("leadRecovery.unavailable")}</p> : null}
        {error === "spam-confirmation" ? (
          <p role="alert">{spamBlockMessage}</p>
        ) : null}
        {saved === "spam-deleted" ? (
          <p className="form-status">{t("jobs.spamDeleted")}</p>
        ) : saved === "spam-blocked" ? (
          <p className="form-status">{t("jobs.spamBlocked")}</p>
        ) : null}
      </header>
      <section
        className="lead-workspace-controls"
        aria-label={t("jobs.queueTitle")}
      >
        <nav className="lead-lanes workspace-glass-tabs" aria-label={t("jobs.laneLabel")}>
          <Link
            className={`btn ${lane === "pipeline" ? "primary" : "secondary"}`}
            href={buildJobsHref({
              lane: "pipeline",
              openOnly: "1",
            })}
            scroll={false}
            aria-current={lane === "pipeline" ? "page" : undefined}
          >
            {t("jobs.lanes.pipeline")} ({pipelineCount})
          </Link>
          {!endeavorInquiry && (
            <Link className="btn secondary" href={scopedHref("/app/customers")} prefetch={false}>
              {t("appNav.customers")}
            </Link>
          )}
          <Link
            className={`btn ${lane === "spam" ? "primary" : "secondary"}`}
            href={buildJobsHref({
              lane: "spam",
              openOnly: "0",
            })}
            scroll={false}
            aria-current={lane === "spam" ? "page" : undefined}
          >
            {t("jobs.lanes.spam")} ({spamReviewCount})
          </Link>
          <Link
            className={`btn lead-lane-extra ${lane === "all" ? "primary" : "secondary"}`}
            href={buildJobsHref({
              lane: "all",
              openOnly: "0",
            })}
            scroll={false}
            aria-current={lane === "all" ? "page" : undefined}
          >
            {t("jobs.lanes.all")} ({allCount})
          </Link>
          {!endeavorInquiry && <Link className={`btn lead-lane-extra ${lane === "seed" ? "primary" : "secondary"}`}
            href={buildJobsHref({ lane: "seed", openOnly: "0" })}
            scroll={false} aria-current={lane === "seed" ? "page" : undefined}>
            {t("jobs.seedReview")} ({seedIds.size})
          </Link>}
        </nav>
        <p className="muted lead-lane-help">
          {lane === "seed"
            ? locale === "es"
              ? "Posibles registros de prueba. Están ocultos en las listas activas. No se ha movido ni eliminado ningún dato."
              : "Likely test or seeded records. Hidden from live queues only. No data was moved or deleted."
            : lane === "spam"
            ? t("jobs.laneHelp.spam")
            : lane === "all"
              ? t("jobs.laneHelp.all")
              : null}
        </p>

        <form
          key={buildJobsHref({})}
          className="lead-search"
          method="get"
          action="/app/jobs"
        >
          <input type="hidden" name="orgId" value={scope.orgId} />
          {mobileMode ? <input type="hidden" name="mobile" value="1" /> : null}
          <input type="hidden" name="lane" value={lane} />
          {mine && <input type="hidden" name="mine" value="1" />}
          {dueOnly && <input type="hidden" name="due" value="1" />}
          <div className="lead-search-row workspace-glass-search">
            <input
              aria-label={t("jobs.searchLabel")}
              type="search"
              name="q"
              maxLength={100}
              placeholder={t("jobs.searchPlaceholder")}
              defaultValue={query}
            />
            <button className="btn primary" type="submit">
              {t("jobs.searchLabel")}
            </button>
          </div>
          <div className="lead-search-refine">
            <nav className="quick-links lead-queue-shortcuts" aria-label={t("jobs.queueShortcuts")}>
              {handoffs && <Link className={`btn ${mine ? "primary" : "secondary"}`} aria-current={mine ? "true" : undefined}
                href={buildJobsHref({ mine: mine ? "" : "1", page: "" })}>{t("endeavor.contact.mine")}</Link>}
              <Link className={`btn ${dueOnly ? "primary" : "secondary"}`} aria-current={dueOnly ? "true" : undefined} prefetch={false}
                href={buildJobsHref({ due: dueOnly ? "" : "1" })}>
                {t("jobs.dueOnly")}
              </Link>
              <Link className={`btn lead-queue-high ${priority === "HIGH" ? "primary" : "secondary"}`} aria-current={priority === "HIGH" ? "true" : undefined} prefetch={false}
                href={buildJobsHref({ priority: priority === "HIGH" ? "" : "HIGH" })}>
                {priorityLabel("HIGH")}
              </Link>
            </nav>
            <details className="lead-workspace-tools lead-queue-filters">
              <summary>
                {t("jobs.filtersLabel")}
                {status || priority ? <span className="lead-filter-count">{Number(Boolean(status)) + Number(Boolean(priority))}</span> : null}
              </summary>
              <nav className="lead-mobile-extra-queues" aria-label={t("jobs.laneLabel")}>
                <Link aria-current={lane === "all" ? "page" : undefined} href={buildJobsHref({ lane: "all", openOnly: "0" })} scroll={false}>
                  {t("jobs.lanes.all")} ({allCount})
                </Link>
                {!endeavorInquiry && (
                  <Link aria-current={lane === "seed" ? "page" : undefined} href={buildJobsHref({ lane: "seed", openOnly: "0" })} scroll={false}>
                    {t("jobs.seedReview")} ({seedIds.size})
                  </Link>
                )}
                {!endeavorInquiry && canManageAnyOrgJobs(viewer) && (
                  <Link href={scopedHref("/app/jobs/deleted")} prefetch={false}>
                    {t("leadRecovery.title")}
                  </Link>
                )}
              </nav>
              <div className="filters">
                <label>
                  {t("jobs.statusLabel")}
                  <select name="status" defaultValue={status}>
                    <option value="">All</option>
                    {leadStatusOptions.map((option) => (
                      <option key={option} value={option}>
                        {statusLabel(option)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  {t("jobs.priorityLabel")}
                  <select name="priority" defaultValue={priority}>
                    <option value="">All</option>
                    {leadPriorityOptions.map((option) => (
                      <option key={option} value={option}>
                        {priorityLabel(option)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  {t("jobs.openOnlyLabel")}
                  <select name="openOnly" defaultValue={openOnly}>
                    <option value="1">{t("jobs.yes")}</option>
                    <option value="0">{t("jobs.no")}</option>
                  </select>
                </label>

                <Link
                  className="btn secondary"
                  href={buildJobsHref({
                    status: "",
                    priority: "",
                    lane: "pipeline",
                    openOnly: "1",
                    q: "",
                    due: "",
                  })}
                  scroll={false}
                >
                  {t("jobs.reset")}
                </Link>
                <button className="btn secondary" type="submit">
                  {t("jobs.apply")}
                </button>
              </div>
            </details>
          </div>
        </form>
      </section>

      <section
        className="lead-workspace-results"
        aria-label={t("jobs.resultsLabel")}
      >
        <p className={simpleInquiryQueue ? "muted lead-results-count" : "fieldboard-kicker lead-results-count"}>
          {pageResults.total ? visibleRange : t("jobs.resultCount", { count: 0 })}
        </p>
        {lane === "seed" ? (
          <div className="stack-cell">
            {saved === "seed-restored" ? <p role="status">Lead restored to the normal lead queues.</p> : null}
            {error.startsWith("seed-restore") ? <p role="alert">No change made. A workspace owner must confirm a current review item.</p> : null}
            {!visibleJobs.length ? <p>No test or seed records match this view.</p> : null}
            <ul className="lead-queue-list">
              {visibleJobs.map((job) => (
                <li key={job.id} className="card">
                  <Link href={job.overviewHref}>{job.displayName}</Link>
                  {canRestoreSeed ? (
                    <form action={restoreSeedLeadAction}>
                      <input type="hidden" name="orgId" value={scope.orgId} />
                      <input type="hidden" name="leadId" value={job.id} />
                      <label><input type="checkbox" name="confirmRestore" value="yes" required /> This is a real lead</label>{" "}
                      <button type="submit" className="btn secondary">Restore to normal queues</button>
                    </form>
                  ) : null}
                </li>
              ))}
            </ul>
            {pageResults.lastPage > 1 ? (
              <nav className="lead-queue-pages" aria-label={t("jobs.paginationLabel")}>
                <span>{t("jobs.pageOf", { page: pageResults.page, total: pageResults.lastPage })}</span>
                {pageResults.page > 1 ? <Link href={buildJobsHref({ page: String(pageResults.page - 1) })}>{t("jobs.previousPage")}</Link> : null}
                {pageResults.page < pageResults.lastPage ? <Link href={buildJobsHref({ page: String(pageResults.page + 1) })}>{t("jobs.nextPage")}</Link> : null}
              </nav>
            ) : null}
          </div>
        ) : visibleJobs.length === 0 ? (
          <div className="portal-empty-state">
            <strong>
              {hasAnyLeads
                ? lane === "spam"
                  ? t("jobs.emptySpamTitle")
                  : t("jobs.emptyFilteredTitle")
                : t("jobs.onboardingEmptyTitle")}
            </strong>
            <p className="muted">
              {hasAnyLeads
                ? lane === "spam"
                  ? t("jobs.emptySpamBody")
                  : t("jobs.emptyFilteredBody")
                : emptyLeadBody}
            </p>
            <div className="portal-empty-actions">
              {endeavorInquiry && canAddLead && (
                <Link className="btn primary" href={scopedHref("/app?quickAdd=1")}>
                  {t("buttons.addLead")}
                </Link>
              )}
              <Link
                className="btn secondary"
                href={scopedHref("/app/inbox")}
              >
                {t("jobs.openInbox")}
              </Link>
            </div>
          </div>
        ) : simpleInquiryQueue ? (
          <div className="endeavor-inquiry-wrap">
            <table className="endeavor-inquiry-table">
              <thead>
                <tr>
                  <th scope="col">{t("endeavor.inquiry.buyer")}</th>
                  <th scope="col">{t("endeavor.inquiry.homeOrLocation")}</th>
                  {handoffs && <th scope="col">{t("endeavor.contact.latest")}</th>}
                  <th scope="col">{t("endeavor.inquiry.nextStep")}</th>
                </tr>
              </thead>
              <tbody>
                {visibleJobs.map((job) => {
                  const home = job.buyerProject?.orgId === scope.orgId
                    ? job.buyerProject.selectedHomeTitle
                    : null;
                  const location = job.locationLabel === "-" ? null : job.locationLabel;
                  const callHref = endeavorLeadCallHref(job.phoneE164);
                  const attention = job.workflow.stage === "reply_needed" ? t("endeavor.inquiry.reviewReply")
                    : job.workflow.stage === "follow_up_overdue" ? t("endeavor.inquiry.reviewFollowUp") : null;
                  const details = t("endeavor.inquiry.viewDetails");
                  const messages = t("endeavor.inquiry.messages");
                  const call = t("buttons.call");
                  const contact = contactsByLead.get(job.id);
                  const latest = contact?.leadNotes[0];
                  const method = contactMethod(latest?.contactMethod);
                  const project = job.buyerProject?.orgId === scope.orgId ? job.buyerProject : null;
                  const step = currentStaffStep(project, latest);
                  const owner = contact?.assignedTo?.organizationMemberships.length ? contact.assignedTo : null;
                  return (
                    <tr key={job.id}>
                      <th scope="row">{handoffs ? <Link href={job.overviewHref}>{job.displayName}</Link> : job.displayName}</th>
                      <td>
                        {home || location || job.workTypeLabel || t("endeavor.inquiry.detailsPending")}
                        {home && location && <small>{location}</small>}
                      </td>
                      {handoffs && <td>{latest && method ? <>
                        {t(`endeavor.contact.${method}`)} · {latest.createdBy?.name || latest.createdBy?.email || t("endeavor.contact.team")}
                        <small>{contactTime(latest.createdAt, locale)}</small>
                      </> : t("endeavor.contact.none")}</td>}
                      <td>
                        {handoffs && step && <><strong>{owner?.name || owner?.email || t("endeavor.contact.unassigned")}</strong><small>{step}</small></>}
                        <div className="endeavor-inquiry-actions">
                          <Link href={job.overviewHref} prefetch={false}
                            aria-label={t("endeavor.inquiry.actionForBuyer", { action: details, buyer: job.displayName })}>
                            {details}
                          </Link>
                          <div className="endeavor-inquiry-contact">
                            <Link href={leadDetailHref(job.id, "messages")} prefetch={false}
                              aria-label={t("endeavor.inquiry.actionForBuyer", { action: messages, buyer: job.displayName })}>
                              {messages}
                            </Link>
                            {callHref ? <a href={callHref}
                              aria-label={t("endeavor.inquiry.actionForBuyer", { action: call, buyer: job.displayName })}>{call}</a> : null}
                          </div>
                          {attention ? <small>{attention}</small> : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <>
            <ul className="mobile-list-cards lead-queue-list">
              {visibleJobs.map((job) => {
                const overdue = Boolean(
                  job.nextFollowUpAt && isOverdueFollowUp(job.nextFollowUpAt),
                );
                const spam = isSpam(job.id);
                const conversationHref = spam ? scopedHref(`/app/inbox?leadId=${encodeURIComponent(job.id)}`) : null;
                return (
                  <LeadQueueCard
                    key={job.id}
                    name={job.displayName}
                    href={job.overviewHref}
                    context={[
                      job.workTypeLabel,
                      job.locationLabel !== "-" ? job.locationLabel : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    stage={
                      job.workflow.stage !== "follow_up_overdue" && (
                        <StatusPill
                          tone={getContractorWorkflowTone(
                            job.workflow.attentionLevel,
                          )}
                        >
                          {job.workflow.stageLabel}
                        </StatusPill>
                      )
                    }
                    overdue={overdue}
                    followUp={
                      job.nextFollowUpAt
                        ? t(
                            overdue
                              ? "jobs.overdueFollowUpLabel"
                              : "jobs.followUpLabel",
                            { value: formatDateTime(job.nextFollowUpAt, display) },
                          )
                        : undefined
                    }
                    detailsLabel={t("jobs.leadDetailsLabel")}
                    details={
                      <>
                        {job.phoneE164 ? <span>{job.phoneE164}</span> : null}
                        <span>
                          {statusLabel(job.status)} ·{" "}
                          {priorityLabel(job.priority)}
                        </span>
                        <span>
                          {t("jobs.notesCount", {
                            count: job._count.leadNotes,
                          })}{" "}
                          ·{" "}
                          {t("jobs.photosCount", {
                            count: job._count.leadPhotos,
                          })}{" "}
                          ·{" "}
                          {t("jobs.measurementsCount", {
                            count: job._count.measurements,
                          })}
                        </span>
                        <span>
                          {t("jobs.updatedLabel", {
                            value: formatDateTime(job.updatedAt, display),
                          })}
                        </span>
                        {job.invoices[0] ? (
                          <span>
                            {t("jobs.invoiceState", {
                              value: statusLabel(job.invoices[0].status),
                            })}
                          </span>
                        ) : null}
                        {isSpam(job.id) && job.phoneE164 ? (
                          <span>{t("jobs.spamReviewBadge")}</span>
                        ) : null}
                        {job.failedOutboundCount > 0 ? (
                          <span>
                            {t("jobs.failedSmsCount", {
                              count: job.failedOutboundCount,
                            })}
                          </span>
                        ) : null}
                      </>
                    }
                    action={
                      conversationHref ? (
                        <Link className="btn primary" href={conversationHref} prefetch={false}>{t("jobs.openConversation")}</Link>
                      ) : job.workflowAction.external ? (
                        <a className="btn primary" href={job.workflowAction.href}>{job.workflow.nextAction.label}</a>
                      ) : (
                        <Link className="btn primary" href={job.workflowAction.href} prefetch={false}>{job.workflow.nextAction.label}</Link>
                      )
                    }
                    secondaryActions={
                      <>
                        {job.operationalJobHref ? (
                          <Link className="btn secondary" href={job.operationalJobHref} prefetch={false}>
                            {t("buttons.openOperationalJob")}
                          </Link>
                        ) : null}
                        {spam && job.phoneE164 ? (
                          <form action={blockSpamLeadFromListAction}>
                            <input type="hidden" name="leadId" value={job.id} />
                            <input type="hidden" name="orgId" value={scope.orgId} />
                            <input type="hidden" name="returnPath" value={buildJobsHref({ page: String(pageResults.page) })} />
                            <ConfirmSpamSubmit message={spamBlockMessage} style={{ borderColor: "#b91c1c", color: "#b91c1c" }}>
                              {t("jobs.blockSpam")}
                            </ConfirmSpamSubmit>
                          </form>
                        ) : null}
                      </>
                    }
                  />
                );
              })}
            </ul>

            <div className="table-wrap desktop-table-only lead-table-wrap">
              <table className="data-table lead-table">
                <colgroup>
                  <col className="lead-table-lead-col" />
                  <col className="lead-table-status-col" />
                  <col className="lead-table-activity-col" />
                  <col className="lead-table-action-col" />
                  <col className="lead-table-updated-col" />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">{t("jobs.table.job")}</th>
                    <th scope="col">{t("jobs.table.status")}</th>
                    <th scope="col">{t("jobs.table.folderData")}</th>
                    <th scope="col">{t("jobs.table.nextStep")}</th>
                    <th scope="col">{t("jobs.table.updated")}</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleJobs.map((job) => {
                    return (
                      <tr key={job.id}>
                        <td>
                          <Link className="table-link lead-table-name" href={job.overviewHref} prefetch={false}>
                            <span className="daily-contact-initials" aria-hidden="true">{contactInitials(job.displayName)}</span>
                            <span>{job.displayName}</span>
                          </Link>
                          {job.workTypeLabel || job.locationLabel !== "-" ? (
                            <div className="lead-table-service muted">
                              {[job.workTypeLabel, job.locationLabel !== "-" ? job.locationLabel : null]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          ) : null}
                          {isSpam(job.id) && job.phoneE164 ? (
                            <div className="portal-empty-actions lead-table-review-actions">
                              <Link
                                className="btn secondary"
                                href={scopedHref(`/app/inbox?leadId=${encodeURIComponent(job.id)}`)}
                              >
                                {t("jobs.openConversation")}
                              </Link>
                              <form action={blockSpamLeadFromListAction}>
                                <input
                                  type="hidden"
                                  name="leadId"
                                  value={job.id}
                                />
                                <input
                                  type="hidden"
                                  name="orgId"
                                  value={scope.orgId}
                                />
                                <input
                                  type="hidden"
                                  name="returnPath"
                                  value={buildJobsHref({ page: String(pageResults.page) })}
                                />
                                <ConfirmSpamSubmit message={spamBlockMessage}
                                  style={{
                                    borderColor: "#b91c1c",
                                    color: "#b91c1c",
                                  }}
                                >{t("jobs.blockSpam")}</ConfirmSpamSubmit>
                              </form>
                            </div>
                          ) : null}
                          {job.operationalJobHref ? (
                            <div style={{ marginTop: 6 }}>
                              <Link
                                className="table-link"
                                href={job.operationalJobHref} prefetch={false}
                              >
                                {t("jobs.workspaceOperational")}
                              </Link>
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <div className="lead-table-status">
                            <span className={`badge status-${job.status.toLowerCase()}`}>
                              {statusLabel(job.status)}
                            </span>
                            <span className={`badge priority-${job.priority.toLowerCase()}`}>
                              {priorityLabel(job.priority)}
                            </span>
                            {isSpam(job.id) && job.phoneE164 ? (
                              <span className="badge status-overdue">{t("jobs.spamReviewBadge")}</span>
                            ) : null}
                          </div>
                          <div className="lead-table-meta muted">
                            {job.invoices[0] ? (
                              <>
                                {t("jobs.table.invoice")}{": "}
                                <span className={`badge status-${job.invoices[0].status.toLowerCase()}`}>
                                  {statusLabel(job.invoices[0].status)}
                                </span>
                              </>
                            ) : t("jobs.noInvoice")}
                          </div>
                          {job.failedOutboundCount > 0 ? (
                            <div className="lead-table-meta muted">
                              {t("jobs.failedSmsCount", { count: job.failedOutboundCount })}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <div className="lead-table-activity">
                            <span className="muted">
                              {t("jobs.notesCount", {
                                count: job._count.leadNotes,
                              })}
                            </span>
                            <span className="muted">
                              {t("jobs.photosCount", {
                                count: job._count.leadPhotos,
                              })}
                            </span>
                            <span className="muted">
                              {t("jobs.measurementsCount", {
                                count: job._count.measurements,
                              })}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div className="lead-table-next">
                            <StatusPill
                              tone={getContractorWorkflowTone(
                                job.workflow.attentionLevel,
                              )}
                            >
                              {job.workflow.stageLabel}
                            </StatusPill>
                            {job.workflowAction.external ? (
                              <a
                                className="btn secondary lead-table-action"
                                href={job.workflowAction.href}
                              >
                                {job.workflow.nextAction.label}
                              </a>
                            ) : (
                              <Link
                                className="btn secondary lead-table-action"
                                href={job.workflowAction.href} prefetch={false}
                              >
                                {job.workflow.nextAction.label}
                              </Link>
                            )}
                            {job.nextFollowUpAt ? (
                              <span className="muted">
                                {t("jobs.followUpLabel", {
                                  value: formatDateTime(job.nextFollowUpAt, display),
                                })}
                              </span>
                            ) : null}
                            {job.nextFollowUpAt &&
                            isOverdueFollowUp(job.nextFollowUpAt) ? (
                              <span className="overdue-chip">
                                {t("jobs.overdue")}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="lead-table-date">
                          <time dateTime={job.updatedAt.toISOString()}>{formatDateTime(job.updatedAt, display)}</time>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
            {lane !== "seed" && pageResults.lastPage > 1 && (
              <nav className="lead-queue-pages" aria-label={t("jobs.paginationLabel")}>
                <span>{t("jobs.pageOf", { page: pageResults.page, total: pageResults.lastPage })}</span>
                <div>
                  {pageResults.page > 1 && (
                    <Link className="btn secondary" prefetch={false} href={buildJobsHref({ page: String(pageResults.page - 1) })}>
                      {t("jobs.previousPage")}
                    </Link>
                  )}
                  {pageResults.page < pageResults.lastPage && (
                    <Link className="btn secondary" prefetch={false} href={buildJobsHref({ page: String(pageResults.page + 1) })}>
                      {t("jobs.nextPage")}
                    </Link>
                  )}
                </div>
              </nav>
            )}
      </section>
      {!simpleInquiryQueue && <details className="lead-workspace-tools lead-job-tools">
        <summary>{t("jobs.jobTools")}</summary>
        <div className="quick-links">
          <Link
            className="btn secondary"
            href={scopedHref("/app/jobs/records")}
          >
            {t("jobs.openStructuredRecords")}
          </Link>
          <Link
            className="btn secondary"
            href={scopedHref("/app/jobs/records/costing")}
          >
            {t("jobs.openJobCosting")}
          </Link>
        </div>
      </details>}
    </div>
  );
}
