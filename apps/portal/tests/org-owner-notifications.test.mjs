import assert from "node:assert/strict";
import test from "node:test";
import {
  buildOwnerBookingNotificationSms,
  buildOwnerNotificationEmail,
  buildOwnerLeadReviewNotificationSms,
  buildOwnerLeadReviewInboxUrl,
  resolveOwnerLeadReviewChannels,
  formatOwnerReminderLeadTime,
  resolveOwnerAlertChannels,
  selectOrgDispatchNotificationCandidate,
} from "../lib/org-owner-notification-core.ts";

test("owner reminder lead time stays readable for hour and minute windows", () => {
  assert.equal(formatOwnerReminderLeadTime(45), "45 minutes");
  assert.equal(formatOwnerReminderLeadTime(120), "about 2 hours");
  assert.equal(formatOwnerReminderLeadTime(90), "about 1 hour 30 minutes");
});

test("owner booking notification SMS includes schedule context for new jobs", () => {
  const message = buildOwnerBookingNotificationSms({
    orgName: "TieGui Roofing",
    bookingType: "job",
    kind: "scheduled",
    customerName: "Pat Doe",
    serviceLabel: "Roof repair",
    addressLine: "123 Main St",
    startAt: new Date("2026-04-25T16:00:00.000Z"),
    endAt: new Date("2026-04-25T18:00:00.000Z"),
    timeZone: "America/Los_Angeles",
  });

  assert.match(message, /New job scheduled for Pat Doe/);
  assert.match(message, /Roof repair\./);
  assert.match(message, /123 Main St\./);
});

test("owner booking reminder SMS calls out estimate reminders", () => {
  const message = buildOwnerBookingNotificationSms({
    orgName: "TieGui Roofing",
    bookingType: "estimate",
    kind: "reminder",
    customerName: "Pat Doe",
    addressLine: "123 Main St",
    startAt: new Date("2026-04-25T16:00:00.000Z"),
    timeZone: "America/Los_Angeles",
    reminderMinutesBefore: 120,
  });

  assert.match(
    message,
    /Reminder - estimate for Pat Doe starts in about 2 hours/,
  );
  assert.match(message, /123 Main St\./);
});

test("lead review alert links to the exact workspace and conversation without customer details", () => {
  const inboxUrl = buildOwnerLeadReviewInboxUrl({
    baseUrl: "https://portal.example", orgId: "org&1", leadId: "lead/2",
  });
  assert.equal(inboxUrl, "https://portal.example/app/inbox?orgId=org%261&leadId=lead%2F2");
  const message = buildOwnerLeadReviewNotificationSms({
    orgName: "Velocity Landscapes", reason: "Customer waiting on reply", inboxUrl,
  });
  assert.equal(message, `Velocity Landscapes: A customer is waiting for your reply. Open conversation: ${inboxUrl}`);
  assert.equal(buildOwnerLeadReviewInboxUrl({ baseUrl: "javascript:alert(1)", orgId: "o", leadId: "l" }), null);
  assert.match(buildOwnerLeadReviewNotificationSms({ orgName: "TieGui", reason: "Human takeover", inboxUrl: null }), /Open the TieGui inbox/);
});

test("lead review emails are primary and a second SMS is reserved for handoff at a configured team number", () => {
  const configured = { emailTo: "owner@example.com", smsTo: "+12535550123", hasAnyChannel: true };
  const resolve = (reason, explicitSmsNumber, channels = configured) =>
    resolveOwnerLeadReviewChannels({ configured: channels, reason, explicitSmsNumber });
  assert.equal(resolve("Customer waiting on reply", "+12535550123").smsTo, null);
  assert.equal(resolve("Human takeover", null).smsTo, null);
  assert.equal(resolve("Human takeover", "+12535550124").smsTo, null);
  assert.equal(resolve("Human takeover", "+12535550123").smsTo, "+12535550123");
  assert.equal(resolve("Customer waiting on reply", "+12535550123", { ...configured, emailTo: null }).smsTo, "+12535550123");
});

test("owner alert channels default to email and require explicit SMS opt-in", () => {
  const defaultChannels = resolveOwnerAlertChannels({
    ownerEmailAlertsEnabled: null,
    ownerSmsAlertsEnabled: null,
    organizationEmail: "Office@Example.com",
    fallbackSmsNumberE164: "+12535550123",
  });

  assert.equal(defaultChannels.emailTo, "office@example.com");
  assert.equal(defaultChannels.smsTo, null);
  assert.equal(defaultChannels.hasAnyChannel, true);

  const smsChannels = resolveOwnerAlertChannels({
    ownerEmailAlertsEnabled: false,
    ownerSmsAlertsEnabled: true,
    ownerAlertPhoneE164: "(253) 555-0199",
    organizationEmail: "office@example.com",
  });

  assert.equal(smsChannels.emailTo, null);
  assert.equal(smsChannels.smsTo, "+12535550199");
  assert.equal(smsChannels.hasAnyChannel, true);
});

test("owner notification email keeps the alert readable outside the app", () => {
  const email = buildOwnerNotificationEmail({
    orgName: "Velocity Landscapes",
    summary: "Owner alert: Lead review needed",
    body: "Velocity Landscapes: Review needed for Cindy. Customer waiting on reply. Open TieGui Inbox to reply.",
  });

  assert.equal(email.subject, "Velocity Landscapes: Lead review needed");
  assert.match(email.text, /Review needed for Cindy/);
  assert.match(email.text, /Open TieGui to review and reply\.$/);
});

test("dispatch owner notification candidate prefers scheduled and rescheduled scheduling moments", () => {
  const scheduled = selectOrgDispatchNotificationCandidate({
    status: "scheduled",
    events: [
      {
        id: "event-created",
        eventType: "JOB_CREATED",
        fromValue: null,
        toValue: null,
        createdAt: new Date("2026-04-09T10:00:00.000Z"),
        metadata: null,
      },
    ],
  });

  assert.deepEqual(scheduled, {
    kind: "scheduled",
    sourceEventId: "event-created",
  });

  const rescheduled = selectOrgDispatchNotificationCandidate({
    status: "scheduled",
    events: [
      {
        id: "event-updated",
        eventType: "JOB_UPDATED",
        fromValue: null,
        toValue: null,
        createdAt: new Date("2026-04-09T10:00:00.000Z"),
        metadata: {
          changes: [
            { field: "scheduledDate", from: "2026-04-10", to: "2026-04-11" },
          ],
        },
      },
    ],
  });

  assert.deepEqual(rescheduled, {
    kind: "rescheduled",
    sourceEventId: "event-updated",
  });

  const ignored = selectOrgDispatchNotificationCandidate({
    status: "on_the_way",
    events: [
      {
        id: "event-status",
        eventType: "STATUS_CHANGED",
        fromValue: "scheduled",
        toValue: "on_the_way",
        createdAt: new Date("2026-04-09T10:00:00.000Z"),
        metadata: null,
      },
    ],
  });

  assert.equal(ignored, null);
});
