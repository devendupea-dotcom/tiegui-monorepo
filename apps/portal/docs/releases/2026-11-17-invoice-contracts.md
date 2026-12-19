# Production release — November 17, 2026

Live app: https://app.tieguisolutions.com

- Project: `tie-gui/tiegui-monorepo-portal` (`prj_fc6xHO9OwBAr1uFhX2yrkZmFIseO`).
- Deployment: `dpl_AfM5sP2cUWatRQSqG1QECPfjXn91`.
- Immutable deployment URL: https://tiegui-monorepo-portal-h299k8f3w-tie-gui.vercel.app
- Status: READY, production; promoted to the live domain after staged checks.
- Previous production deployment: `dpl_1UbBEtgJWV8qyBH9T3VbQjyEWoZH`.
- Source: CLI upload of the verified local source snapshot, including workspace polish and invoice contracts. This was not a Git-triggered deployment.
- Source manifest SHA-256: `bc6a741ff9ce7ead9d9e1d49e3dbf0609c7e50b8aaeedf07f53dd23a764cc280`.

## Database

Applied the three pending additive migrations through Prisma's migration runner:

- `20260923000100_conversation_handled`
- `202610130001_public_sms_demo`
- `202611170001_invoice_contracts`

The post-migration check found 78 completed migration records, no pending or failed migrations, all three invoice contract tables, and the nullable lead conversation-handling column. No customer data was deleted or rewritten by these migrations.

The production database URL came from the verified Vercel project's production environment. Temporary environment and metadata files were kept outside the source upload and removed after use. Protected production email configuration remains on Vercel.

## Release checks

- 572 local automated tests passed before release.
- Vercel's production build passed compilation, TypeScript, and page generation using Next.js 16.2.4 and Prisma 5.22.0.
- Staged public contract API queried the production database and correctly rejected an unknown signing token with 404.
- Contract template API rejected an unauthenticated request with 401.
- Contract settings redirected unauthenticated visitors to login with 307.
- Public customer contract page returned 200 and loaded its client assets.
- Live login returned 200 after promotion.
- A bounded 15-minute error-log scan of this deployment returned no error records at release time.

No real invoice emails, customer signatures, or payments were generated to test the release. Full authenticated customer workflows should be distinguished from the public route, database, and access-control checks above.

## Recovery

The prior immutable app deployment remains available for an application rollback if needed. Keep the additive database structures and any subsequent signed records intact when rolling back application code.
