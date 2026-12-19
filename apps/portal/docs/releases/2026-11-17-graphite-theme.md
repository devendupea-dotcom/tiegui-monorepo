# Graphite theme release — November 17, 2026

Live app: https://app.tieguisolutions.com

- Deployment: `dpl_9kgbovJJyjG6JzXsP28WixDCrj1V`.
- Immutable URL: https://tiegui-monorepo-portal-fk6pc81u8-tie-gui.vercel.app
- Project: `tie-gui/tiegui-monorepo-portal`.
- Status: READY, promoted to the live domain.
- Previous deployment: `dpl_AfM5sP2cUWatRQSqG1QECPfjXn91`.

Replaced the mint/emerald surfaces with neutral graphite and steel, stronger amber actions, heavier headings and figures, more defined borders, and tighter card corners. Both themes, authentication surfaces, customer estimate/contract views, and invoice email colors follow the revised palette. Glass effects remain subtle.

Only the shared workspace stylesheet and invoice email colors changed. No database migration or customer-record changes were needed for this release.

Verification:

- Existing workspace browser checks passed, including mobile widths, dialogs, keyboard search, reduced motion, and print colors.
- Settings, invoice, and customer acceptance browser checks passed without uncaught errors. Contract attachment/signing retained single-request guards.
- Both invoice delivery regression tests passed.
- Vercel's production build reached READY. The local CLI's build-log connection reset after upload; the deployment API independently confirmed the successful build before promotion.
- The staged stylesheet returned 200 and contained the graphite/amber palette, with the previous mint surface values absent.
- The live domain resolved to the new deployment after promotion. A bounded runtime error scan returned no records at release time.

Screenshots used synthetic data for visual review. No customer emails, signatures, or payments were generated during this styling pass.
