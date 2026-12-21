# Notification center release checks

## What changes

The bell in the portal and HQ shows new leads, inbound messages and booking changes. Owners, administrators and internal users can see their own alerts for workspaces they can still manage. A direct membership takes priority over agency access. The author of a change does not receive that alert. The center stores references, timestamps and recipient IDs. Names of leads, phone numbers and message bodies stay out of the alert payload.

History starts when the release begins recording events. The newest 20 appear first. History expires after 90 days. Read status belongs to the user across their devices. The count refreshes when the app regains focus, when the panel opens and once per minute while visible. Other tabs in the same browser can also request a refresh immediately.

## Release order

1. Review the target migration history. The [notification migration](../../apps/portal/prisma/migrations/202612210001_notification_center/migration.sql) adds three tables with their indexes and foreign keys. Apply and record this migration before switching traffic. It requires no backfill. If other migrations are pending, keep them separate from this release. In particular, this feature works without the Endeavor team conversation tables.
2. Apply the [recovery migration](../../apps/portal/prisma/migrations/202612210002_recovery_health/migration.sql) before enabling the recovery build. It adds failure timestamps, reason codes and operator retry tracking to the dispatch queue. Verify the generated client and schema agree. Do not replay events from before the rollout.
3. Leave `ENDEAVOR_TEAM_CONVERSATION_ENABLED` unset or off. Preserve the current Web Push keys, subscription store and cron secret. Changing push keys retires existing device opt-ins. History works independently of Web Push.
4. Build with the updated Prisma client. Check the portal health report for `WorkspaceNotification`, `NotificationRecipient` and `NotificationDispatch`. Confirm the existing five-minute intake trigger is scheduled. It also sweeps pending notifications and removes expired history in batches.
5. Check a synthetic workspace and a dedicated test device after release. Use the device settings test only for delivery to that device. Neither test button publishes a workspace alert.

## Isolated verification

Use the [local device setup](workspace-device-gate.md) with disposable accounts, local storage and intercepted providers. Keep outgoing SMS disabled. Run the portal tests, production build, type checks and lint.

- From a second administrator account, create a synthetic lead with an estimate. Check that its owner sees both entries even without phone permission. Verify the author sees neither and that each entry opens the correct item.
- Test an inbound message and a moved appointment in English and Spanish. Open from the bell and from an injected service-worker push. Confirm the service worker leaves unsaved tabs alone.
- Read one item from a phone, refresh another session and verify its count. Load a second page, insert a newer event and mark the original list read. The newer entry must remain unread.
- Revoke a membership and check the list, direct link, pagination and read requests. Verify another user cannot mark someone else's notifications read. Confirm Endeavor team conversations remain absent.
- Have one fake provider return success and another return 429. Only the failed device should retry. Revoke the subscription or mark the alert read before the retry and verify no further send occurs. Use only the isolated database to advance due times and verify cleanup.

- In a disposable database only, force each notification insert to fail in turn. Verify the source mutation, receipt, audience and dispatch roll back together. Retry with the same idempotency key and confirm exactly one saved record, one alert and one dispatch. Interrupt delivery after commit, then verify overlapping sweeps recover the job once.
- Simulate a known temporary rejection three times. During backoff the dashboard must not offer another attempt. After backoff, use two operator sessions at once and verify only one can requeue the job. Repeat after reading the item, changing access and expiry. Never offer manual retry after permanent rejection, unknown provider acceptance or an abandoned final lease.

## Delivery and rollback

A lead, message or booking and its alert, recipient list and optional device dispatch commit in the same database transaction. No provider call runs inside that transaction. The initial send runs after the response. Pending work survives an interrupted callback. The protected `/api/cron/notifications` endpoint can process due work independently of intake. Calling it can send real alerts, so use a disposable environment for tests. Each dispatch has up to three automatic attempts with backoff. An HQ operator may request one more attempt after known temporary failures. All attempts share a 15-minute window from the original event. Failure records expire with their parent alert at 90 days. Provider acceptance cannot establish that someone saw a notification.

Retain the additive tables and columns during rollback. Older workers ignore failure markers and could replay rejected jobs. Before switching to an older worker, defer failed rows past their original 15-minute delivery window or deploy a compatible worker that skips them. Confirm read items are skipped and expired jobs are never sent.
