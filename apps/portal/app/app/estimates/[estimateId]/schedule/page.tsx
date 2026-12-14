import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { buildWorkspaceHref } from "@/lib/workspace-tools";
import { activeBookingEventStatuses } from "@/lib/booking-read-model";
import { getOrgCalendarSettings } from "@/lib/calendar/availability";
import {
  localDateFromUtc,
  formatDateTimeForDisplay,
} from "@/lib/calendar/dates";
import { canManageEstimates } from "@/lib/estimates";
import { listWorkspaceUsers } from "@/lib/workspace-users";
import {
  getParam,
  resolveAppScope,
} from "../../../_lib/portal-scope";
import { requireAppPageViewer } from "../../../_lib/portal-viewer";
import EstimateVisitForm from "./visit-form";

export const dynamic = "force-dynamic";

export default async function ScheduleEstimatePage(props: {
  params: Promise<{ estimateId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ estimateId }, query] = await Promise.all([
    props.params,
    props.searchParams,
  ]);
  const nextPath = `/app/estimates/${estimateId}/schedule`;
  const mobile = getParam(query.mobile) === "1";
  const scope = await resolveAppScope({
    nextPath,
    requestedOrgId: getParam(query.orgId),
  });
  const viewer = await requireAppPageViewer({ nextPath, orgId: scope.orgId });
  const [estimate, settings] = await Promise.all([
    prisma.estimate.findFirst({
      where: { id: estimateId, orgId: scope.orgId, archivedAt: null },
      select: {
        id: true,
        estimateNumber: true,
        title: true,
        customerName: true,
        siteAddress: true,
        status: true,
        approvedAt: true,
        leadId: true,
        jobId: true,
        lead: {
          select: {
            assignedToUserId: true,
            contactName: true,
            businessName: true,
            intakeLocationText: true,
            customer: { select: { name: true, addressLine: true } },
          },
        },
        _count: { select: { lineItems: true } },
      },
    }),
    getOrgCalendarSettings(scope.orgId),
  ]);
  if (!estimate) notFound();

  const requestedJobId = getParam(query.jobId);
  const targetJob = requestedJobId
    ? await prisma.job.findFirst({
        where: {
          id: requestedJobId,
          orgId: scope.orgId,
          OR: [
            ...(estimate.jobId === requestedJobId
              ? [{ id: requestedJobId }]
              : []),
            { sourceEstimateId: estimate.id },
            { linkedEstimateId: estimate.id },
          ],
        },
        select: { id: true, customerName: true, address: true },
      })
    : null;
  if (requestedJobId && (!targetJob || (estimate.jobId && estimate.jobId !== requestedJobId))) notFound();
  const jobId = targetJob?.id ?? estimate.jobId;
  const jobHref = jobId
    ? buildWorkspaceHref(`/app/jobs/records/${encodeURIComponent(jobId)}`, { orgId: scope.orgId, mobile })
    : null;
  const now = new Date();
  const [existingVisit, roster] = await Promise.all([
    jobId
      ? prisma.event.findFirst({
          where: {
            orgId: scope.orgId,
            jobId,
            type: "JOB",
            status: { in: activeBookingEventStatuses },
            OR: [{ endAt: { gte: now } }, { startAt: { gte: now } }],
          },
          orderBy: { startAt: "asc" },
          select: { startAt: true, assignedTo: { select: { name: true } } },
        })
      : null,
    listWorkspaceUsers({ organizationId: scope.orgId, includeInternal: true }),
  ]);
  const canAssignOthers =
    viewer.internalUser ||
    viewer.calendarAccessRole === "OWNER" ||
    viewer.calendarAccessRole === "ADMIN";
  const workers = roster
    .filter(
      (user) =>
        user.calendarAccessRole !== "READ_ONLY" &&
        (canAssignOthers || user.id === viewer.id),
    )
    .map((user) => ({ id: user.id, name: user.name || user.email }));
  const preferredWorker = estimate.lead?.assignedToUserId;
  const defaultWorkerId =
    workers.find((user) => user.id === preferredWorker)?.id ||
    workers.find((user) => user.id === viewer.id)?.id ||
    workers[0]?.id ||
    "";
  const customerName =
    targetJob?.customerName ||
    estimate.customerName ||
    estimate.lead?.customer?.name ||
    estimate.lead?.contactName ||
    estimate.lead?.businessName ||
    "Customer";
  const address =
    targetJob?.address ||
    estimate.siteAddress ||
    estimate.lead?.customer?.addressLine ||
    estimate.lead?.intakeLocationText;
  const isApproved =
    estimate.status === "APPROVED" ||
    (estimate.status === "CONVERTED" && estimate.approvedAt);
  const estimateHref = buildWorkspaceHref(
    `/app/estimates/${encodeURIComponent(estimate.id)}`,
    { orgId: scope.orgId, mobile },
  );
  const blockingReason = !canManageEstimates(viewer)
    ? "Your workspace access is read-only."
    : !isApproved
      ? "Approve the estimate before scheduling work."
      : !estimate.leadId
        ? "Attach the customer’s lead to the estimate before scheduling."
        : !estimate._count.lineItems
          ? "Add at least one line item to the estimate before scheduling."
          : workers.length === 0
            ? "There are no eligible assignees in this workspace."
            : null;

  return (
    <main className="job-visit-page">
      <section className="field-work-hero job-field-hero">
        <Link
          className="fieldboard-link"
          href={targetJob && jobHref ? jobHref : estimateHref}
        >
          {targetJob
            ? "← Job workspace"
            : `← Estimate ${estimate.estimateNumber}`}
        </Link>
        <h1>Schedule first visit</h1>
        <p>{estimate.title}</p>
        <dl className="job-handoff-summary">
          <div>
            <dt>Customer</dt>
            <dd>{customerName}</dd>
          </div>
          {address ? (
            <div>
              <dt>Job site</dt>
              <dd>{address}</dd>
            </div>
          ) : null}
        </dl>
      </section>
      <section className="card job-visit-card">
        {existingVisit && jobHref ? (
          <>
            <h2>Visit already scheduled</h2>
            <p>
              {formatDateTimeForDisplay(existingVisit.startAt, {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: settings.calendarTimezone,
              })}
              {existingVisit.assignedTo?.name
                ? ` · ${existingVisit.assignedTo.name}`
                : ""}
            </p>
            <Link className="btn primary" href={jobHref}>
              Open job workspace
            </Link>
          </>
        ) : blockingReason ? (
          <p role="status">{blockingReason}</p>
        ) : (
          <>
            <h2>Calendar details</h2>
            <p className="muted">
              {targetJob
                ? "After booking, you can email a confirmation from this job."
                : "The customer, scope, and site photos will be available on the job."}
            </p>
            <EstimateVisitForm
              estimateId={estimate.id}
              visitJobId={targetJob?.id}
              orgId={scope.orgId}
              mobile={mobile}
              timeZone={settings.calendarTimezone}
              firstDate={localDateFromUtc(now, settings.calendarTimezone)}
              defaultTime={`${String(settings.defaultUntimedStartHour).padStart(2, "0")}:00`}
              defaultDuration={settings.defaultSlotMinutes}
              defaultWorkerId={defaultWorkerId}
              workers={workers}
            />
          </>
        )}
      </section>
    </main>
  );
}
