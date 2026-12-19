import DirectionsLink from "@/app/_components/directions-link";
import { resolveDirectionsAddress } from "@/lib/lead-location";
import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { workerJobScope, workerLeadScope } from "@/lib/job-worker-scope";
import { DEFAULT_CALENDAR_TIMEZONE, formatDateTimeForDisplay, localDateFromUtc } from "@/lib/calendar/dates";
import { dispatchStatusFromDb, formatDispatchDateKey, formatDispatchScheduledWindow, formatDispatchStatusLabel } from "@/lib/dispatch";
import { getDispatchCrewSettings } from "@/lib/dispatch-store";
import { formatCurrency, formatInvoiceNumber } from "@/lib/invoices";
import { formatJobTrackingTimelineDateTime } from "@/lib/job-tracking-store";
import { getOperationalJobPageData } from "@/lib/operational-job-detail-store";
import { buildOperationalJobRemediationActions, getOperationalJobInboundResponseHandoff } from "@/lib/operational-job-remediation";
import { prisma } from "@/lib/prisma";
import { getJobNextAction } from "@/lib/job-next-action";
import { getVisitStagePhotos } from "@/lib/job-visit-photos";
import { getJobVisitConfirmation, getVisitConfirmationVersion } from "@/lib/job-visit-confirmation";
import { getEstimateCustomerFacingIssues } from "@/lib/estimates";
import { getSavedJobScopeDraft } from "@/lib/job-scope-store";
import { findJobScopeEstimate, jobScopeEstimateHref } from "@/lib/job-scope-estimate";
import { activeBookingEventStatuses, selectPrimaryBookingEvent } from "@/lib/booking-read-model";
import { leadPhotoSelect, resolveLeadPhotoUrls, type ResolvedLeadPhotoRecord } from "@/lib/lead-photos";
import { formatDateTime, formatLabel } from "@/lib/hq";
import { getParam, resolveAppScope, withOrgQuery } from "../../../_lib/portal-scope";
import { requireAppPageViewer } from "../../../_lib/portal-viewer";
import OperationalJobActionPanel from "./job-action-panel";
import JobNextActionCard from "./job-next-action";
import JobPaymentSummary from "./job-payment-summary";
import JobEstimateReview from "./job-estimate-review";
import JobVisitConfirmation from "./job-visit-confirmation";
import JobScopePanel from "./job-scope-panel";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{
    jobId: string;
  }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function PhotoStrip({ photos }: { photos: ResolvedLeadPhotoRecord[] }) {
  return (
    <div className="job-photo-strip">
      {photos.map((photo) => (
        <figure key={photo.id}>
          {photo.resolvedUrl ? (
            <Image unoptimized loading="eager" src={photo.resolvedUrl} alt={photo.caption || photo.fileName}
              width={480} height={320} />
          ) : <p className="muted">Preview unavailable</p>}
          <figcaption>{photo.caption || photo.fileName}</figcaption>
        </figure>
      ))}
    </div>
  );
}

function formatDateOnly(value: Date | null | undefined): string {
  if (!value) return "Unscheduled";
  return formatDateTimeForDisplay(value, {
    month: "short",
    day: "2-digit",
    year: "numeric",
  }, { timeZone: "UTC" });
}

function buildLeadLabel(
  lead:
    | {
        contactName: string | null;
        businessName: string | null;
        phoneE164: string;
      }
    | null
    | undefined,
): string | null {
  if (!lead) return null;
  return lead.contactName || lead.businessName || lead.phoneE164;
}

export default async function OperationalJobDetailPage(props: PageProps) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  if (!params.jobId) {
    notFound();
  }

  const requestedOrgId = getParam(searchParams?.orgId);
  const scope = await resolveAppScope({
    nextPath: `/app/jobs/records/${params.jobId}`,
    requestedOrgId,
  });

  const viewer = await requireAppPageViewer({
    nextPath: `/app/jobs/records/${params.jobId}`,
    orgId: scope.orgId,
  });

  const workerScoped = !viewer.internalUser && viewer.calendarAccessRole === "WORKER";
  if (workerScoped) {
    const allowed = await prisma.job.findFirst({
      where: { id: params.jobId, ...workerJobScope(scope.orgId, viewer.id) },
      select: { id: true },
    });
    if (!allowed) notFound();
  }

  const detail = await getOperationalJobPageData({
    orgId: scope.orgId,
    jobId: params.jobId,
  });

  if (!detail) {
    if (scope.internalUser && !requestedOrgId) {
      const fallback = await prisma.job.findUnique({
        where: { id: params.jobId },
        select: { orgId: true },
      });

      if (fallback) {
        redirect(`/app/jobs/records/${params.jobId}?orgId=${encodeURIComponent(fallback.orgId)}`);
      }
    }

    notFound();
  }

  const job = detail.job;
  const canManage = viewer.internalUser || viewer.calendarAccessRole !== "READ_ONLY";
  const crewSettings = canManage ? await getDispatchCrewSettings(scope.orgId) : [];
  const linkedLeadId = job.leadId || detail.linkedEstimates.find((estimate) => estimate.leadId)?.leadId || null;
  const crmLeadId = linkedLeadId && workerScoped
    ? (await prisma.lead.findFirst({
        where: { id: linkedLeadId, ...workerLeadScope(scope.orgId, viewer.id) },
        select: { id: true },
      }))?.id ?? null
    : linkedLeadId;
  const customerPhone = job.customer?.phoneE164 || job.phone || job.lead?.phoneE164 || null;
  const customerAddress = job.address || job.customer?.addressLine || job.lead?.intakeLocationText || null;
  const leadLabel = buildLeadLabel(job.lead);
  const dispatchDateKey = detail.bookingProjection.scheduledDate ? formatDispatchDateKey(detail.bookingProjection.scheduledDate) : "";
  const dispatchStatus = dispatchStatusFromDb(job.dispatchStatus);
  const scheduleWindowLabel = detail.bookingProjection.hasBookingEvent
    ? formatDispatchScheduledWindow(detail.bookingProjection.scheduledStartTime, detail.bookingProjection.scheduledEndTime)
    : "No linked booking";
  const dispatchPath = withOrgQuery(
    `/app/dispatch${dispatchDateKey ? `?date=${encodeURIComponent(dispatchDateKey)}&jobId=${encodeURIComponent(job.id)}` : `?jobId=${encodeURIComponent(job.id)}`}`,
    scope.orgId,
    scope.internalUser,
  );
  const crmPath = crmLeadId ? withOrgQuery(`/app/jobs/${crmLeadId}`, scope.orgId, scope.internalUser) : null;
  const crmMessagesPath = crmLeadId ? withOrgQuery(`/app/jobs/${crmLeadId}?tab=messages`, scope.orgId, scope.internalUser) : null;
  const inboxThreadPath = crmLeadId ? withOrgQuery(`/app/inbox?leadId=${encodeURIComponent(crmLeadId)}`, scope.orgId, scope.internalUser) : null;
  const editPhonePath = crmLeadId
    ? withOrgQuery(`/app/inbox?leadId=${encodeURIComponent(crmLeadId)}&context=edit`, scope.orgId, scope.internalUser)
    : null;
  const settingsPath = withOrgQuery("/app/settings#settings-messaging", scope.orgId, scope.internalUser);
  const integrationsPath = withOrgQuery("/app/settings/integrations", scope.orgId, scope.internalUser);
  const costingPath = withOrgQuery(`/app/jobs/records/${job.id}/costing`, scope.orgId, scope.internalUser);
  const recordsPath = withOrgQuery("/app/jobs/records", scope.orgId, scope.internalUser || viewer.accessibleOrgCount > 1);
  const remediationActions = buildOperationalJobRemediationActions({
    remediation: detail.dispatchCommunicationState.lastCustomerUpdate?.remediation || null,
    inboxThreadHref: inboxThreadPath,
    crmHref: crmPath,
    editPhoneHref: editPhonePath,
    callHref: customerPhone ? `tel:${customerPhone}` : null,
    settingsHref: settingsPath,
    integrationsHref: integrationsPath,
  });
  const inboundResponseHandoff = getOperationalJobInboundResponseHandoff({
    customerResponseType: detail.dispatchCommunicationState.lastCustomerUpdate?.customerResponseAfterSend?.type || null,
    inboxThreadHref: inboxThreadPath,
    crmHref: crmPath,
    callHref: customerPhone ? `tel:${customerPhone}` : null,
  });

  const estimateId = job.linkedEstimateId || job.sourceEstimateId;
  const activeWorkVisits = job.calendarEvents.filter(
    (event) => event.type === "JOB" && activeBookingEventStatuses.includes(event.status),
  );
  const startedVisit = activeWorkVisits.find((event) => event.status === "IN_PROGRESS" || event.status === "ON_SITE");
  const workVisit = startedVisit || selectPrimaryBookingEvent(activeWorkVisits);
  const directionsAddress = resolveDirectionsAddress(
    workVisit?.orgId === scope.orgId ? workVisit.addressLine : null,
    job.address,
    job.customer?.orgId === scope.orgId ? job.customer.addressLine : null,
    job.lead?.orgId === scope.orgId ? job.lead.intakeLocationText : null,
  );
  const lastDoneVisit = job.calendarEvents.filter(({ type, status }) => type === "JOB" && status === "COMPLETED")
    .sort((a, b) => b.startAt.getTime() - a.startAt.getTime())[0];
  const photoVisit = startedVisit || lastDoneVisit;
  const visitStarted = Boolean(startedVisit || (workVisit && job.status === "IN_PROGRESS"));
  const canManageWorkspace = viewer.internalUser || viewer.calendarAccessRole === "OWNER" || viewer.calendarAccessRole === "ADMIN";
  const canUpdateVisit = canManageWorkspace || Boolean(canManage && workVisit &&
    (workVisit.assignedToUserId === viewer.id || workVisit.workerAssignments.some(({ workerUserId }) => workerUserId === viewer.id)));

  const canDraftScope = Boolean(job.leadId && canManage);
  const [approvedEstimate, leadPhotos, beforePhotos, afterPhotos, savedScope, voiceSettings] = await Promise.all([
    estimateId
      ? prisma.estimate.findFirst({
          where: { id: estimateId, orgId: scope.orgId, archivedAt: null, status: { in: ["APPROVED", "CONVERTED"] } },
          select: {
            id: true, title: true, description: true, estimateNumber: true, total: true,
            status: true, approvedAt: true,
            lineItems: {
              orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
              select: { id: true, name: true, description: true, quantity: true, unit: true },
            },
          },
        })
      : null,
    crmLeadId
      ? prisma.leadPhoto.findMany({
          where: { orgId: scope.orgId, leadId: crmLeadId },
          select: leadPhotoSelect,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 8,
        })
      : [],
    photoVisit && crmLeadId
      ? getVisitStagePhotos({ orgId: scope.orgId, jobId: job.id, eventId: photoVisit.id, leadId: crmLeadId, stage: "before" })
      : [],
    photoVisit && crmLeadId
      ? getVisitStagePhotos({ orgId: scope.orgId, jobId: job.id, eventId: photoVisit.id, leadId: crmLeadId, stage: "after" })
      : [],
    getSavedJobScopeDraft({ orgId: scope.orgId, jobId: job.id }),
    canDraftScope
      ? prisma.organization.findUnique({ where: { id: scope.orgId }, select: { voiceNotesEnabled: true } })
      : null,
  ]);
  const visitPhotoIds = new Set([...beforePhotos, ...afterPhotos].map(({ id }) => id));
  const [photos, beforeGallery, afterGallery, scopeEstimate] = await Promise.all([
    resolveLeadPhotoUrls(leadPhotos.filter(({ id }) => !visitPhotoIds.has(id))),
    resolveLeadPhotoUrls(beforePhotos),
    resolveLeadPhotoUrls(afterPhotos),
    savedScope
      ? findJobScopeEstimate({ orgId: scope.orgId, jobId: job.id, scopeDraftId: savedScope.id })
      : null,
  ]);
  const reviewEstimate = (scopeEstimate && !scopeEstimate.archivedAt ? scopeEstimate : null)
    ?? (savedScope ? await findJobScopeEstimate({ orgId: scope.orgId, jobId: job.id }) : null);
  const reviewIssues = reviewEstimate?.status === "DRAFT" ? getEstimateCustomerFacingIssues({
    title: reviewEstimate.title,
    customerName: reviewEstimate.customerName,
    leadLabel: reviewEstimate.lead?.contactName || reviewEstimate.lead?.businessName || reviewEstimate.lead?.phoneE164 || "",
    lineItemCount: reviewEstimate._count.lineItems,
    total: Number(reviewEstimate.total),
  }) : [];
  const reviewApproved = Boolean(reviewEstimate?.status === "APPROVED" ||
    (reviewEstimate?.status === "CONVERTED" && reviewEstimate.approvedAt));
  const reviewApprovalDate = reviewApproved ? reviewEstimate?.customerDecisionAt ?? reviewEstimate?.approvedAt : null;
  const reviewDates = reviewEstimate?.status === "DRAFT"
    ? [reviewEstimate.validUntil]
    : [reviewEstimate?.validUntil, reviewEstimate?.shareExpiresAt];
  const reviewExpired = !reviewApproved && reviewDates.some((date) => date && date.getTime() <= Date.now());
  const photosPath = crmLeadId
    ? withOrgQuery(`/app/jobs/${crmLeadId}?tab=photos`, scope.orgId, true)
    : null;
  const calendarPath = dispatchDateKey
    ? withOrgQuery(`/app/calendar?view=day&date=${dispatchDateKey}`, scope.orgId, true)
    : null;
  const scheduled = Boolean(detail.bookingProjection.hasActiveBooking && dispatchDateKey);
  const visitAssignee = detail.bookingProjection.activeBookingEvent?.assignedTo?.name;
  const visibleInvoices = workerScoped ? [] : job.sourceInvoices;
  const draftInvoice = visibleInvoices.find(({ status }) => status === "DRAFT");
  const nextInvoice = draftInvoice || visibleInvoices[0];
  const paymentInvoice = workerScoped ? null : detail.paymentInvoice;
  const paymentDueDate = paymentInvoice
    ? localDateFromUtc(paymentInvoice.dueDate, DEFAULT_CALENDAR_TIMEZONE)
    : null;
  const paymentPastDue = Boolean(paymentDueDate &&
    paymentDueDate < localDateFromUtc(new Date(), DEFAULT_CALENDAR_TIMEZONE));
  const canAddPhotos = canUpdateVisit && Boolean(startedVisit && crmLeadId);
  const savedPhotoStages = {
    before: photoVisit?.id === workVisit?.id && beforePhotos.length > 0,
    after: photoVisit?.id === workVisit?.id && afterPhotos.length > 0,
  };
  const approvedForScheduling = reviewApproved
    ? reviewEstimate
    : approvedEstimate?.status === "APPROVED" || approvedEstimate?.approvedAt
      ? approvedEstimate : null;
  const scheduleHref = approvedForScheduling
    ? withOrgQuery(`/app/estimates/${approvedForScheduling.id}/schedule?jobId=${encodeURIComponent(job.id)}`, scope.orgId, true)
    : undefined;
  const confirmationVisit = workVisit && job.status === "SCHEDULED" &&
    (workVisit.status === "SCHEDULED" || workVisit.status === "CONFIRMED") && workVisit.startAt > new Date()
    ? workVisit : null;
  const confirmationVersion = confirmationVisit ? getVisitConfirmationVersion(confirmationVisit) : null;
  const confirmedEmail = confirmationVisit && confirmationVersion
    ? await getJobVisitConfirmation({ orgId: scope.orgId, jobId: job.id, eventId: confirmationVisit.id, version: confirmationVersion })
    : null;
  const approvedShare = reviewEstimate?.id === job.linkedEstimateId ? reviewEstimate?.shareLinks[0] : null;
  const confirmationEmail = (approvedShare?.approvedAt ? approvedShare.recipientEmail : null) || job.customer?.email || "";
  const action = getJobNextAction({
    status: job.status,
    hasVisit: Boolean(workVisit),
    canScheduleVisit: Boolean(canManage && scheduleHref),
    visitStarted,
    canWork: job.status === "COMPLETED" ? canManage : canUpdateVisit,
    canAddPhotos,
    hasBeforePhoto: savedPhotoStages.before,
    hasAfterPhoto: savedPhotoStages.after,
    hasDraftInvoice: Boolean(draftInvoice),
    hasInvoice: Boolean(nextInvoice),
    canDraftInvoice: Boolean(canManageWorkspace && job.customerId && approvedEstimate?.total.gt(0)),
  });

  return (
    <div className="operational-job-shell">
      <section className="field-work-hero job-field-hero">
        <Link className="fieldboard-link" href={recordsPath}>← Job records</Link>
        <p className="fieldboard-kicker">{job.serviceType || job.projectType}</p>
        <h1>{job.customerName}</h1>
        {directionsAddress || customerAddress ? (
          <p className="job-field-address">{directionsAddress || customerAddress}</p>
        ) : null}
        {directionsAddress ? (
          <div className="field-work-actions">
            <DirectionsLink address={directionsAddress} />
          </div>
        ) : null}
        {action ? (
          <JobNextActionCard
            action={action}
            jobId={job.id}
            orgId={scope.orgId}
            eventId={workVisit?.id}
            scheduleHref={scheduleHref}
            estimateId={approvedEstimate?.id}
            photoLeadId={canAddPhotos ? crmLeadId || undefined : undefined}
            savedPhotoStages={savedPhotoStages}
            invoiceHref={nextInvoice ? `${withOrgQuery(`/app/invoices/${nextInvoice.id}?fromJob=1`, scope.orgId, true)}${action === "send-invoice" && canManageWorkspace ? "#invoice-agreements" : ""}` : action === "open-invoices" ? withOrgQuery("/app/invoices", scope.orgId, true) : undefined}
          />
        ) : null}
        {paymentInvoice && paymentDueDate ? (
          <JobPaymentSummary
            invoiceHref={withOrgQuery(`/app/invoices/${paymentInvoice.id}?fromJob=1`, scope.orgId, scope.internalUser)}
            invoiceNumber={formatInvoiceNumber(paymentInvoice.invoiceNumber)}
            status={paymentInvoice.status}
            balanceDueLabel={formatCurrency(paymentInvoice.balanceDue)}
            hasBalance={paymentInvoice.balanceDue.gt(0)}
            dueDate={paymentDueDate}
            dueDateLabel={formatDateTimeForDisplay(paymentInvoice.dueDate, {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
            pastDue={paymentPastDue}
          />
        ) : null}
        <div className="job-next-visit">
          <div>
            <span>{scheduled ? "Scheduled visit" : "Schedule"}</span>
            <strong>{scheduled ? formatDateOnly(detail.bookingProjection.scheduledDate) : "No upcoming visit"}</strong>
            {scheduled ? <span>{scheduleWindowLabel}{visitAssignee ? ` · ${visitAssignee}` : ""}</span> : null}
          </div>
          <span className={`badge status-${dispatchStatus}`}>{formatDispatchStatusLabel(dispatchStatus)}</span>
        </div>
        {getParam(searchParams?.scheduled) === "1" && scheduled ? <p className="form-status" role="status">First visit scheduled.</p> : null}
        {confirmationVisit && confirmationVersion && (canDraftScope || confirmedEmail) ? (
          <JobVisitConfirmation
            key={`${confirmationVisit.id}:${confirmationVersion}`}
            jobId={job.id}
            eventId={confirmationVisit.id}
            version={confirmationVersion}
            customerEmail={confirmationEmail}
            sentEmail={confirmedEmail}
          />
        ) : null}
        <div className="field-work-actions">
          {calendarPath && scheduled ? <Link className={action ? "btn secondary" : "btn primary"} href={calendarPath}>Open in calendar</Link> : null}
          {reviewEstimate ? <a className="btn secondary" href="#job-estimate-review">Estimate approval</a> : null}
          {canDraftScope || savedScope ? <a className="btn secondary" href="#job-ai-scope">Scope draft</a> : null}
          <Link className="btn secondary" href={dispatchPath}>Open dispatch</Link>
          {customerPhone ? <a className="fieldboard-link" href={`tel:${customerPhone}`}>Call customer</a> : null}
        </div>
        <details className="job-workspace-tools">
          <summary>Job tools</summary>
          <div className="quick-links">
            {crmPath ? <Link className="btn secondary" href={crmPath}>Open lead</Link> : null}
            {crmMessagesPath ? <Link className="btn secondary" href={crmMessagesPath}>Open messages</Link> : null}
            <Link className="btn secondary" href={costingPath}>Open costing</Link>
          </div>
        </details>
      </section>

      {reviewEstimate ? (
        <JobEstimateReview
          key={reviewEstimate.id}
          jobId={job.id}
          estimateId={reviewEstimate.id}
          estimateHref={jobScopeEstimateHref({ estimateId: reviewEstimate.id, orgId: scope.orgId })}
          estimateNumber={reviewEstimate.estimateNumber}
          title={reviewEstimate.title}
          totalLabel={formatCurrency(reviewEstimate.total)}
          status={reviewEstimate.status}
          approved={reviewApproved}
          expired={reviewExpired}
          linkRevoked={Boolean(reviewEstimate.shareLinks[0]?.revokedAt)}
          approvalDate={reviewApprovalDate ? formatDateTime(reviewApprovalDate) : undefined}
          decisionName={reviewEstimate.customerDecisionName}
          decisionNote={reviewEstimate.customerDecisionNote}
          customerEmail={job.customer?.email || ""}
          canSend={canDraftScope}
          sendIssues={reviewIssues}
        />
      ) : null}

      {canDraftScope && job.leadId ? (
        <JobScopePanel
          key={job.id}
          jobId={job.id}
          leadId={job.leadId}
          photos={leadPhotos.map((photo) => ({ id: photo.id, title: photo.caption || photo.fileName }))}
          initialDraft={savedScope}
          initialEstimateHref={scopeEstimate ? jobScopeEstimateHref({ estimateId: scopeEstimate.id, orgId: scope.orgId }) : undefined}
          voiceEnabled={Boolean(voiceSettings?.voiceNotesEnabled)}
          voiceSettingsHref={canManageWorkspace ? withOrgQuery("/app/settings", scope.orgId, true) : undefined}
        />
      ) : savedScope ? (
        <section className="card job-scope-panel" id="job-ai-scope">
          <h2>Saved scope draft</h2>
          <p className="job-scope-copy">{savedScope.scope}</p>
          {savedScope.missingMeasurements.length ? (
            <ul>{savedScope.missingMeasurements.map((item) => <li key={item}>{item}</li>)}</ul>
          ) : null}
          <p>{savedScope.nextStep}</p>
        </section>
      ) : null}

      {approvedEstimate || photosPath ? (
        <div className="job-handoff-grid">
          {approvedEstimate ? (
            <section className="card job-handoff-scope">
              <div className="job-handoff-section-heading">
                <h2>Approved scope</h2>
                <Link className="fieldboard-link" href={withOrgQuery(`/app/estimates/${approvedEstimate.id}`, scope.orgId, true)}>
                  {approvedEstimate.estimateNumber} ↗
                </Link>
              </div>
              <h3>{approvedEstimate.title}</h3>
              {approvedEstimate.description ? <p className="job-scope-copy">{approvedEstimate.description}</p> : null}
              {approvedEstimate.lineItems.length ? (
                <ul className="job-scope-lines">
                  {approvedEstimate.lineItems.map((item) => (
                    <li key={item.id}>
                      <div>
                        <strong>{item.name}</strong>
                        {item.description ? <p className="muted">{item.description}</p> : null}
                      </div>
                      <span>{item.quantity.toString()} {item.unit}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
          {photosPath ? (
            <section className="card job-handoff-photos">
              <div className="job-handoff-section-heading">
                <h2>Site photos</h2>
                <Link className="fieldboard-link" href={photosPath}>Open photo notes ↗</Link>
              </div>
              {visitPhotoIds.size ? (
                <div className="job-visit-photo-gallery" aria-label="Visit photos">
                  {([["Before", beforeGallery], ["After", afterGallery]] as const).map(([label, images]) => (
                    <section key={label} aria-label={`${label} photos`}>
                      <h3>{label}</h3>
                      {images.length ? <PhotoStrip photos={images} /> : <p className="muted">No photo yet.</p>}
                    </section>
                  ))}
                </div>
              ) : null}
              {photos.length ? <PhotoStrip photos={photos} /> : !visitPhotoIds.size ? (
                <p className="muted">No site photos have been added yet.</p>
              ) : null}
            </section>
          ) : null}
        </div>
      ) : null}

      <div className="operational-job-grid">
        <section className="card">
          <div className="stack-cell">
            <h3>Customer Context</h3>
            <div className="dispatch-detail-grid">
              <div>
                <span className="muted">Customer</span>
                <strong>{job.customer?.name || job.customerName}</strong>
              </div>
              <div>
                <span className="muted">Phone</span>
                <strong>{customerPhone || "-"}</strong>
              </div>
              <div>
                <span className="muted">Address</span>
                <strong>{customerAddress || "-"}</strong>
              </div>
              <div>
                <span className="muted">Lead Workspace</span>
                <strong>{leadLabel || "Not linked"}</strong>
              </div>
              {job.customer?.email ? (
                <div>
                  <span className="muted">Email</span>
                  <strong>{job.customer.email}</strong>
                </div>
              ) : null}
              {job.lead?.businessType ? (
                <div>
                  <span className="muted">Requested Work</span>
                  <strong>{job.lead.businessType}</strong>
                </div>
              ) : null}
            </div>
            {job.notes ? (
              <div>
                <span className="muted">Operational Notes</span>
                <p>{job.notes}</p>
              </div>
            ) : null}
          </div>
        </section>

        <section className="card">
          <div className="stack-cell">
            <h3>Current Status</h3>
            <div className="dispatch-detail-grid">
              <div>
                <span className="muted">Dispatch Status</span>
                <strong>{formatDispatchStatusLabel(dispatchStatus)}</strong>
              </div>
              <div>
                <span className="muted">Job Status</span>
                <strong>{formatLabel(job.status)}</strong>
              </div>
              <div>
                <span className="muted">Crew</span>
                <strong>{job.assignedCrew?.name || "Unassigned"}</strong>
              </div>
              <div>
                <span className="muted">Scheduled Window</span>
                <strong>{scheduleWindowLabel}</strong>
              </div>
              <div>
                <span className="muted">Updated</span>
                <strong>{formatDateTime(job.updatedAt)}</strong>
              </div>
              <div>
                <span className="muted">Created</span>
                <strong>{formatDateTime(job.createdAt)}</strong>
              </div>
            </div>

            <div className="quick-meta">
              <span className="badge">
                {detail.trackingSummary.hasActive ? "Active tracking link exists" : "No active tracking link"}
              </span>
              {detail.trackingSummary.latestCreatedAt ? (
                <span className="badge">Latest link {formatDateTime(detail.trackingSummary.latestCreatedAt)}</span>
              ) : null}
            </div>

            {canManage ? (
              <details className="job-workspace-tools job-management">
                <summary>Manage job and customer updates</summary>
                <OperationalJobActionPanel
                  jobId={job.id}
                  initialDispatchStatus={dispatchStatus}
                  initialJobStatus={job.status}
                  initialCrewId={job.assignedCrew?.id || null}
                  initialScheduledDate={detail.bookingProjection.scheduledDateKey || ""}
                  initialScheduledStartTime={detail.bookingProjection.scheduledStartTime}
                  initialScheduledEndTime={detail.bookingProjection.scheduledEndTime}
                  canEditSchedule={detail.bookingProjection.hasActiveBooking}
                  hasActiveBooking={detail.bookingProjection.hasActiveBooking}
                  dispatchCommunicationState={detail.dispatchCommunicationState}
                  remediationActions={remediationActions}
                  inboundResponseHandoff={inboundResponseHandoff}
                  crews={crewSettings}
                />
              </details>
            ) : null}
          </div>
        </section>
      </div>

      <section className="card">
        <div className="stack-cell">
          <h3>Timeline</h3>
          {detail.timeline.length === 0 ? (
            <div className="portal-empty-state operational-job-empty">
              <strong>No operational timeline yet.</strong>
              <p className="muted">Status changes, crew updates, and job-specific customer notifications will appear here.</p>
            </div>
          ) : (
            <ul className="operational-job-timeline">
              {detail.timeline.map((item) => (
                <li key={item.id} className="operational-job-timeline-item">
                  <div className="quick-meta">
                    <span className="badge">{item.kind === "communication" ? "Communication" : "Job Event"}</span>
                    <span className="muted">{formatJobTrackingTimelineDateTime(item.occurredAt)}</span>
                  </div>
                  <strong>{item.title}</strong>
                  {item.detail ? <p>{item.detail}</p> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <div className="operational-job-grid job-related-records">
        <section className="card">
          <div className="stack-cell">
            <h3>Linked Estimates</h3>
            {detail.linkedEstimates.length === 0 ? (
              <div className="portal-empty-state operational-job-empty">
                <strong>No linked estimates.</strong>
                <p className="muted">Approved or attached estimates will appear here when they are tied to this job.</p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table" role="table">
                  <thead>
                    <tr>
                      <th>Estimate</th>
                      <th>Status</th>
                      <th>Total</th>
                      <th>Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.linkedEstimates.map((estimate) => (
                      <tr key={estimate.id} role="row">
                        <td role="cell">
                          <Link
                            className="table-link"
                            href={withOrgQuery(`/app/estimates/${estimate.id}`, scope.orgId, scope.internalUser)}
                          >
                            {estimate.estimateNumber} • {estimate.title}
                          </Link>
                        </td>
                        <td role="cell">
                          <span className={`badge status-${estimate.status.toLowerCase()}`}>{formatLabel(estimate.status)}</span>
                        </td>
                        <td role="cell" data-label="Total">{formatCurrency(estimate.total)}</td>
                        <td role="cell" data-label="Updated">{formatDateTime(estimate.updatedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {!workerScoped ? <section className="card">
          <div className="stack-cell">
            <h3>Linked Invoices</h3>
            {visibleInvoices.length === 0 ? (
              <div className="portal-empty-state operational-job-empty">
                <strong>No linked invoices.</strong>
                <p className="muted">Operationally linked invoices appear here once they resolve through this job.</p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table" role="table">
                  <thead>
                    <tr>
                      <th>Invoice</th>
                      <th>Status</th>
                      <th>Total</th>
                      <th>Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleInvoices.map((invoice) => (
                      <tr key={invoice.id} role="row">
                        <td role="cell">
                          <Link
                            className="table-link"
                            href={withOrgQuery(`/app/invoices/${invoice.id}`, scope.orgId, scope.internalUser)}
                          >
                            {formatInvoiceNumber(invoice.invoiceNumber)}
                          </Link>
                        </td>
                        <td role="cell">
                          <span className={`badge status-${invoice.status.toLowerCase()}`}>{formatLabel(invoice.status)}</span>
                        </td>
                        <td role="cell" data-label="Total">{formatCurrency(invoice.total)}</td>
                        <td role="cell" data-label="Balance">{formatCurrency(invoice.balanceDue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section> : null}
      </div>
    </div>
  );
}
