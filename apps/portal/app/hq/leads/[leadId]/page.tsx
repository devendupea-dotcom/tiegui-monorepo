import { hqLeadDetailHref, safeInboxReturn } from "../../inbox/queue";
import DirectionsLink from "@/app/_components/directions-link";
import { resolveDirectionsAddress } from "@/lib/lead-location";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { activeBookingEventStatuses, bookingEventTypes, deriveLeadBookingProjection } from "@/lib/booking-read-model";
import { fromDateTimeLocalInputValue, toDateTimeLocalInputValue } from "@/lib/inbox-ui";
import { editedReminder } from "@/lib/manual-follow-up";
import { prisma } from "@/lib/prisma";
import {
  formatDateTime,
  formatLabel,
  isOverdueFollowUp,
  leadPriorityOptions,
  leadStatusOptions,
} from "@/lib/hq";
import { requireInternalUser } from "@/lib/session";
import LeadMessageThread from "@/app/_components/lead-message-thread";

type TimelineItem = {
  id: string;
  kind: "CALL" | "EVENT";
  timestamp: Date;
  title: string;
  details?: string;
};

function isLeadStatus(value: string): value is (typeof leadStatusOptions)[number] {
  return leadStatusOptions.some((option) => option === value);
}

const editableLeadStatusOptions = leadStatusOptions.filter((option) => option !== "BOOKED");

function isLeadPriority(value: string): value is (typeof leadPriorityOptions)[number] {
  return leadPriorityOptions.some((option) => option === value);
}

function getTab(value: string | string[] | undefined): "overview" | "messages" {
  return value === "messages" ? "messages" : "overview";
}

async function updateLeadAction(formData: FormData) {
  "use server";

  const leadId = String(formData.get("leadId") || "").trim();
  if (!leadId) {
    redirect("/hq/inbox");
  }

  await requireInternalUser(`/hq/leads/${leadId}`);

  const inboxReturn = safeInboxReturn(formData.get("back"));
  const statusValue = String(formData.get("status") || "").trim();
  const priorityValue = String(formData.get("priority") || "").trim();
  const assignedToUserIdValue = String(formData.get("assignedToUserId") || "").trim();
  const nextFollowUpAtValue = String(formData.get("nextFollowUpAt") || "").trim();
  const notesValue = String(formData.get("notes") || "");

  const data: {
    status?: (typeof leadStatusOptions)[number];
    priority?: (typeof leadPriorityOptions)[number];
    assignedToUserId?: string | null;
    notes?: string | null;
  } = {};

  if (statusValue === "BOOKED") {
    redirect(hqLeadDetailHref(leadId, inboxReturn, { error: "derived-status" }));
  }

  if (isLeadStatus(statusValue)) {
    data.status = statusValue;
  }

  if (isLeadPriority(priorityValue)) {
    data.priority = priorityValue;
  }

  if (!assignedToUserIdValue || assignedToUserIdValue === "unassigned") {
    data.assignedToUserId = null;
  } else {
    const assignee = await prisma.user.findUnique({
      where: { id: assignedToUserIdValue },
      select: { id: true, role: true },
    });

    if (!assignee || assignee.role !== "INTERNAL") {
      redirect(hqLeadDetailHref(leadId, inboxReturn, { error: "invalid-assignee" }));
    }

    data.assignedToUserId = assignee.id;
  }

  const lead = await prisma.lead.findUnique({
    where: { id: leadId },
    select: {
      orgId: true, status: true, nextFollowUpAt: true, manualFollowUpAt: true,
      org: { select: { dashboardConfig: { select: { calendarTimezone: true } } } },
    },
  });
  if (!lead) notFound();

  const timeZone = lead.org.dashboardConfig?.calendarTimezone;
  const expected = String(formData.get("originalFollowUpAt") ?? "");
  let reminder: ReturnType<typeof editedReminder> = null;
  if (formData.has("nextFollowUpAt") && nextFollowUpAtValue !== toDateTimeLocalInputValue(expected, timeZone)) {
    const current = lead.manualFollowUpAt ?? lead.nextFollowUpAt;
    if (expected !== (current?.toISOString() ?? "")) {
      redirect(hqLeadDetailHref(leadId, inboxReturn, { error: "changed-followup" }));
    }
    const iso = fromDateTimeLocalInputValue(nextFollowUpAtValue, timeZone);
    if (nextFollowUpAtValue && (!iso || ["BOOKED", "DNC", "NOT_INTERESTED"].includes(data.status ?? lead.status))) {
      redirect(hqLeadDetailHref(leadId, inboxReturn, { error: "invalid-followup" }));
    }
    reminder = editedReminder(lead, iso ? new Date(iso) : null);
  }

  data.notes = notesValue.trim() ? notesValue.trim() : null;
  const updated = await prisma.lead.updateMany({
    where: {
      id: leadId, orgId: lead.orgId, deletedAt: null,
      ...(reminder && {
        status: lead.status, ...reminder.where,
        events: { none: { orgId: lead.orgId, type: { in: bookingEventTypes }, status: { in: activeBookingEventStatuses } } },
      }),
    },
    data: { ...data, ...reminder?.data },
  });
  if (!updated.count) redirect(hqLeadDetailHref(leadId, inboxReturn, { error: "changed-followup" }));

  revalidatePath(`/hq/leads/${leadId}`);
  revalidatePath("/hq/inbox");
  revalidatePath("/hq/calendar");
  revalidatePath("/hq/businesses");
  revalidatePath(`/hq/businesses/${lead.orgId}`);

  redirect(hqLeadDetailHref(leadId, inboxReturn, { saved: "1" }));
}

export const dynamic = "force-dynamic";

export default async function LeadDetailPage(
  props: {
    params: Promise<{ leadId: string }>;
    searchParams?: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  await requireInternalUser(`/hq/leads/${params.leadId}`);

  const currentTab = getTab(searchParams?.tab);
  const inboxReturn = safeInboxReturn(searchParams?.back);

  const [lead, internalUsers] = await Promise.all([
    prisma.lead.findUnique({
      where: { id: params.leadId },
      include: {
        org: {
          select: {
            id: true,
            name: true,
            smsFromNumberE164: true,
            dashboardConfig: { select: { calendarTimezone: true } },
            twilioConfig: {
              select: {
                phoneNumber: true,
              },
            },
            smsTemplates: {
              where: { isActive: true },
              select: { id: true, name: true, body: true },
              orderBy: { createdAt: "asc" },
            },
          },
        },
        assignedTo: { select: { id: true, name: true, email: true } },
        customer: { select: { orgId: true, addressLine: true } },
        calls: {
          select: {
            id: true,
            direction: true,
            status: true,
            fromNumberE164: true,
            toNumberE164: true,
            startedAt: true,
          },
          orderBy: { startedAt: "desc" },
          take: 50,
        },
        messages: {
          select: {
            id: true,
            direction: true,
            fromNumberE164: true,
            toNumberE164: true,
            body: true,
            provider: true,
            providerMessageSid: true,
            status: true,
            createdAt: true,
          },
          orderBy: { createdAt: "asc" },
        },
        events: {
          select: {
            id: true,
            jobId: true,
            orgId: true,
            addressLine: true,
            type: true,
            status: true,
            title: true,
            description: true,
            startAt: true,
            endAt: true,
            createdAt: true,
            updatedAt: true,
          },
          orderBy: { startAt: "desc" },
          take: 50,
        },
      },
    }),
    prisma.user.findMany({
      where: { role: "INTERNAL" },
      select: { id: true, name: true, email: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  if (!lead) {
    notFound();
  }

  const bookingProjection = deriveLeadBookingProjection({
    leadStatus: lead.status,
    events: lead.events,
  });
  const activeVisit = bookingProjection.activeBookingEvent;
  const directionsAddress = resolveDirectionsAddress(
    activeVisit?.orgId === lead.orgId ? activeVisit.addressLine : null,
    lead.customer?.orgId === lead.orgId ? lead.customer.addressLine : null,
    lead.intakeLocationText,
  );
  const displayedLeadStatus = bookingProjection.derivedLeadStatus;
  const displayedNextFollowUpAt = bookingProjection.hasActiveBooking ? null : lead.manualFollowUpAt ?? lead.nextFollowUpAt;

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
      title: `${formatLabel(event.type)} • ${event.title}`,
      details: event.description || undefined,
    })),
  ].sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());

  const saved = searchParams?.saved === "1";
  const error = typeof searchParams?.error === "string" ? searchParams.error : "";

  return (
    <>
      <section className="card">
        <Link href={inboxReturn} className="table-link">
          ← Back to Inbox
        </Link>
        <h2 style={{ marginTop: 8 }}>{lead.contactName || lead.businessName || lead.phoneE164}</h2>
        <p className="muted">Workspace: {lead.org.name}</p>
        <div className="quick-meta" style={{ marginTop: 12 }}>
          <DirectionsLink address={directionsAddress} />
          <span className={`badge status-${displayedLeadStatus.toLowerCase()}`}>{formatLabel(displayedLeadStatus)}</span>
          <span className={`badge priority-${lead.priority.toLowerCase()}`}>
            {formatLabel(lead.priority)} Priority
          </span>
          {displayedNextFollowUpAt && isOverdueFollowUp(displayedNextFollowUpAt) ? (
            <span className="overdue-chip">Overdue</span>
          ) : null}
        </div>

        <div className="tab-row" style={{ marginTop: 14 }}>
          <Link
            href={hqLeadDetailHref(lead.id, inboxReturn, { tab: "overview" })}
            scroll={false}
            className={`tab-chip ${currentTab === "overview" ? "active" : ""}`}
            aria-current={currentTab === "overview" ? "page" : undefined}
          >
            Overview
          </Link>
          <Link
            href={hqLeadDetailHref(lead.id, inboxReturn, { tab: "messages" })}
            scroll={false}
            className={`tab-chip ${currentTab === "messages" ? "active" : ""}`}
            aria-current={currentTab === "messages" ? "page" : undefined}
          >
            Messages
          </Link>
          <Link
            href={`/hq/leads/${lead.id}/sms-debug`}
            className="tab-chip"
          >
            SMS Debug
          </Link>
        </div>
      </section>

      {currentTab === "overview" ? (
        <>
          <section className="grid two-col">
            <article className="card">
              <h3>Lead Details</h3>
              <dl className="detail-list" style={{ marginTop: 10 }}>
                <div>
                  <dt>Customer Business</dt>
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
                  <dt>City</dt>
                  <dd>{lead.city || "-"}</dd>
                </div>
                <div>
                  <dt>Type</dt>
                  <dd>{lead.businessType || "-"}</dd>
                </div>
                <div>
                  <dt>Source</dt>
                  <dd>{formatLabel(lead.leadSource)}</dd>
                </div>
                <div>
                  <dt>First Contact</dt>
                  <dd>{formatDateTime(lead.firstContactedAt)}</dd>
                </div>
                <div>
                  <dt>Last Contact</dt>
                  <dd>{formatDateTime(lead.lastContactedAt)}</dd>
                </div>
              </dl>
            </article>

            <article className="card">
              <h3>Update Lead</h3>
              <p className="muted">Status, priority, assignee, follow-up, and notes.</p>

              <form action={updateLeadAction} className="auth-form" style={{ marginTop: 12 }}>
                <input type="hidden" name="leadId" value={lead.id} />
                <input type="hidden" name="back" value={inboxReturn} />

                <label>
                  Status
                  <select name="status" defaultValue={displayedLeadStatus}>
                    {displayedLeadStatus === "BOOKED" ? (
                      <option value="BOOKED" disabled>
                        {formatLabel("BOOKED")} (Derived)
                      </option>
                    ) : null}
                    {editableLeadStatusOptions.map((option) => (
                      <option key={option} value={option}>
                        {formatLabel(option)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Priority
                  <select name="priority" defaultValue={lead.priority}>
                    {leadPriorityOptions.map((option) => (
                      <option key={option} value={option}>
                        {formatLabel(option)}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Assigned to
                  <select name="assignedToUserId" defaultValue={lead.assignedToUserId || "unassigned"}>
                    <option value="unassigned">Unassigned</option>
                    {internalUsers.map((user) => (
                      <option key={user.id} value={user.id}>
                        {user.name || user.email}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Next Follow-up
                  <input type="hidden" name="originalFollowUpAt" value={displayedNextFollowUpAt?.toISOString() ?? ""} />
                  <input
                    type="datetime-local"
                    name="nextFollowUpAt"
                    disabled={bookingProjection.hasActiveBooking}
                    defaultValue={toDateTimeLocalInputValue(displayedNextFollowUpAt?.toISOString(), lead.org.dashboardConfig?.calendarTimezone)}
                  />
                </label>

                <label>
                  Notes
                  <textarea name="notes" defaultValue={lead.notes || ""} rows={6} />
                </label>

                <button type="submit" className="btn primary">
                  Save changes
                </button>

                {saved ? <p className="form-status">Lead updated.</p> : null}
                {error === "invalid-assignee" ? (
                  <p className="form-status">Select a valid internal assignee.</p>
                ) : null}
                {error === "changed-followup" ? <p className="form-status" role="alert">The reminder changed. Review the latest date before saving.</p> : null}
                {error === "invalid-followup" ? (
                  <p className="form-status">Follow-up date is invalid.</p>
                ) : null}
                {error === "derived-status" ? (
                  <p className="form-status">Booked is derived from a linked calendar booking and cannot be set manually.</p>
                ) : null}
              </form>
            </article>
          </section>

          <section className="card">
            <h3>Activity Timeline</h3>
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
                      {item.details ? <p className="muted">{item.details}</p> : null}
                      <p className="muted">{formatDateTime(item.timestamp)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <section className="card">
          <h3>Messages</h3>
          <p className="muted">Thread for this lead only.</p>
          <LeadMessageThread
            leadId={lead.id}
            missingPhone={!lead.phoneE164}
            senderNumber={lead.org.twilioConfig?.phoneNumber || lead.org.smsFromNumberE164 || null}
            templates={lead.org.smsTemplates}
            initialMessages={lead.messages.map((message) => ({
              ...message,
              createdAt: message.createdAt.toISOString(),
            }))}
          />
        </section>
      )}
    </>
  );
}
