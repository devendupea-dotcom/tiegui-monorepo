# Endeavor staff conversation

The staff path is **Endeavor workspace → Unseen team messages → Open team conversation**, or **Active projects → Open project**. The private section is above the buyer-facing forms. The existing workboard still owns the internal next step and assigned lead follow-up. A post, reply, or acknowledgment does not change them.

Each post has a durable identity, author and timestamp. Within the current page, messages read oldest to newest, with the signed-in sender’s bubbles on the right and colleagues’ bubbles on the left. Every bubble shows the author and time. The next new message goes in the composer below the newest page; a reply is attached to its original message. A reply references the original message rather than replacing it. Only a deliberate **Mark as seen** records an acknowledgment; visiting, posting, and replying do not automatically acknowledge another message. Each colleague gets a separate receipt, duplicate submits do not add a second row, and the author’s own post does not enter their unseen queue.

Neither the page nor its mutations are available through a buyer tracking link. Staff access is resolved again when a form is submitted. Other organizations and workers cannot post or acknowledge. There is no Twilio, email, or buyer-notification call from this path.

## Release order

1. Verify with fake Bruce and Geoff accounts on disposable PostgreSQL. Run the migration against the previous schema, exercise Post → Mark as seen → Reply → reload, and confirm the buyer URL, worker and other workspaces cannot see internal text. Check physical iPhone Safari and Android Chrome in the protected test project before promotion.
2. Ship only the reviewed candidate, with `ENDEAVOR_TEAM_CONVERSATION_ENABLED` unset or off first. Apply the reviewed additive migration after checking the production migration baseline. It creates two tables and indexes; it does not alter or backfill existing buyer rows. Do not use `prisma db push` against production.
3. Enable `ENDEAVOR_TEAM_CONVERSATION_ENABLED=1` only in the intended deployment after migration and with the existing `ENDEAVOR_ORG_ID` set. Verify the exact deployment and the sample project, without writing to a real buyer record.
4. To turn it off, disable the flag and redeploy; retain rows and receipts. Do not drop the tables in a rollback.

Future staff SMS is a separate release. Use an approved sender and permitted staff recipients, alert only the other person, and keep message content generic. The in-app feature never depends on SMS.
