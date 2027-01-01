# TieGui isolated staging

This branch is only for the separate protected tiegui-portal-staging project. Never merge it into the production portal: its DB guard deliberately refuses production and its mailer captures fake delivery rather than sending. Git-triggered deployments are disabled so a branch update cannot deploy the existing portal. Manually deploy a reviewed source revision only to the staging project.

Use the project’s Development environment locally (pull scoped environment through Vercel, never production env; run the portal on localhost:3001). Development has its own role, DB host, and auth secret. Staging has a separate role and host. Both use explicitly fake customer data; production is never a fixture source except schema and non-customer migration history.

All provider credentials must remain absent. SMS is disabled globally; the existing seeded practice workspace simulates replies locally. The central mailer records recipient, subject and attachment count in the isolated StagingEmailCapture table; no message text, tokens, or attachments are stored. Real integration accounts must remain empty. Staging's DB-backed rate limiter is a test-only fixed-window implementation, not production Redis parity. Photo storage/local and external payment integrations require separate mocked tests. The visible STAGING banner and Vercel authentication distinguish this environment from a live customer app.

Release checks: verify stage-only host and credentials, owner/worker sessions and workspaces, mock email, no SMS provider calls, mobile and workflow regressions, current migration parity, and protected deployment before approving a production release. Do not copy stage config, seed data, mock adapters, or branch-only safety guard into production.
