# Lead entry and conversation checks

## Release order

1. Confirm the current branch and migration history. This build uses the [notification recovery changes](notification-center.md) and the [optional phone migration](../../apps/portal/prisma/migrations/202612210003_optional_lead_phone/migration.sql). Keep unrelated migrations separate. Keep Endeavor team conversations off.
2. Apply the optional phone migration before enabling the new forms. It relaxes the two phone constraints without changing existing records. Generate the Prisma client from the updated schema. Update every reader and worker before allowing writes with missing numbers.
3. If a rollback is needed after users have saved leads without numbers, keep the nullable schema and compatible readers. An older client expecting a non-null phone can fail on those records. Never populate placeholder phone numbers to reverse the migration.

## Checks with disposable data

Use the [local device setup](workspace-device-gate.md), isolated accounts, a fresh database and intercepted transports. Check desktop, a narrow WebKit window, and mobile Chromium.

- Create a lead with just a name. Save another with the same name, an email and no phone. Schedule a visit and add a note. Verify two separate customers, each with a null phone. Check the linked customer, visit, workspace and note.
- Reject a malformed number, a missing name, an unverified customer link and a customer from another workspace. Test a valid phone with both a new number and a possible match.
- Use **Scan Field Notes** with and without a number. Confirm reviewed text and values, a single save per request, and a draft estimate without an empty phone line.
- Open **Add phone** on a lead without a number. Confirm the saved number appears only on the intended lead, its unshared customer and its blank job phone fields. A stale edit must stop without overwriting a number someone else entered. Confirm there was no call, text, consent change or queued send.
- Type a draft in **Messages**, switch to **Notes**, type a draft there and switch back. Confirm both drafts survive, the address bar and browser navigation follow the selected tab, and switching does not fetch the lead page. Insert an inbound reply in the isolated database while Notes is open. Return to Messages and confirm the thread updates in the background.
- Open the second message history page, switch tabs twice and confirm the same read-only history page is shown. Save a note, reload and check the workspace has one new note.
