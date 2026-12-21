# Follow-ups and safe saves

## Where to find them

- On Today, **Needs attention** summarizes due follow-ups, missed calls, replies, open estimates and overdue invoices. Expand the list on a phone to see the additional rows. The full estimate queue is available when the initial three rows do not cover it.
- On a lead, open **Details** and use **Set follow-up** or **Edit follow-up**. This opens the Inbox editor for that record, including when the lead has no phone or messages. The workspace calendar time zone controls the date displayed.
- **Done** clears that reminder. **Snooze** moves it forward by one, three or seven days. A missed call or unanswered text can still require attention. An estimate's reminder is separate from its approval and payment status. These actions never send messages, make calls, charge cards or change consent.
- A scheduled reminder can still come due after a reply or after the thread is marked handled. A booking suppresses the lead reminder. Blocked and closed leads do not prompt outreach. The estimate uses its own snooze date first, then the lead's chosen date, then an existing follow-up date, then 48 hours after sending. An estimate can be completed independently of the lead.
- Today and the estimate list refresh on reconnect, when returning after 30 seconds away from the last refresh, and about every five minutes while visible. Open editors and dialogs defer this background work.

## Lost connections

- Use **Retry save** in Quick Add when the connection fails. A single attempt keeps the same save ID for the customer, lead, initial note and optional booking. Confirmed saves can be checked after a reload in the same browser tab with **Check save**. Only the save ID is kept in session storage. If the check cannot confirm the save, check for the existing lead before starting a new one. Reloading loses unsent form text and files.
- After the lead saves, failed photos can be retried separately. Keep the form open while retrying them.
- With offline mode enabled and local storage available, job notes are queued on the device for the signed-in user. Reconnect or use **Sync now**. An access denial keeps that queued note available for another try while other authorized work continues. Account changes and expired sign-ins stop automatic replay. With offline mode off, leave the form open to retry any unconfirmed notes. A fresh submission after a confirmed save is a new note, even when the text is identical.

## Release and rollback

1. Check the target migration history against the preceding [lead and tab release](lead-contact-and-tabs.md). Apply only [202612210004_follow_up_reminders](../../apps/portal/prisma/migrations/202612210004_follow_up_reminders/migration.sql) for this change. It adds three nullable fields and one index. Leave the separate Endeavor team conversation migration and feature disabled.
2. The migration leaves existing rows alone. Older follow-up dates do not record who chose them, so the application keeps the existing rules for those dates. Explicitly scheduled reminders use the new field. Do not backfill legacy dates as staff commitments.
3. Generate the Prisma client and build from the lockfile. Check the new schema is present before serving the changed app. Roll back the application first if needed and leave the additive columns intact so saved reminder choices survive. Return to a version compatible with phone-less leads.

## Verification on disposable data

Use the [device test setup](workspace-device-gate.md) with generated accounts, a fresh database and local provider substitutes. Keep the team conversation flag off. Do not run notification, billing or messaging exercises against customer workspaces.

- Try the flow on desktop and narrow WebKit and Chromium viewports. Check English, Spanish, light, dark, keyboard focus, long names and no horizontal scrolling. Leave a reminder due, reconnect and verify the list refreshes.
- Set dates before and after replying. Test a new lead without a phone or message history. Check worker scope, read-only behavior, booked and blocked leads, other workspaces and simultaneous updates from two tabs.
- Fill more than one page of estimates, including equal dates. Check that every due item appears once. Change a future manual date and ensure an older timer cannot override it. Dismiss and snooze individual estimates. Verify the quote status, lead status, activities, consent, payments and outbound queues remain unchanged.
- Let the database commit a Quick Add or note, drop the response, then retry. Check exactly one saved copy. Verify retry across a reload for a lead, automatic note replay on reconnect, and a separate new save with identical contents. Try replay under the wrong account and after losing access to one job.
