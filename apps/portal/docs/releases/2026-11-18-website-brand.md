# Website branding and daily actions — November 18, 2026

Live app: https://app.tieguisolutions.com

- Deployment: `dpl_3x4Ler6wNGpuy1Dx9jg6HQQ11ab8`.
- Immutable URL: https://tiegui-monorepo-portal-6b04ep2gs-tie-gui.vercel.app
- Project: `tie-gui/tiegui-monorepo-portal`.
- Status: READY, promoted and confirmed on the live domain.
- Previous deployment: `dpl_9kgbovJJyjG6JzXsP28WixDCrj1V`.

## Changes

The shared TieGui brand component displays the original TG artwork used at https://www.tieguisolutions.com/brand/tiegui-logo.png, with the TieGui Solutions wordmark and contextual workspace subtitle. Desktop navigation, mobile navigation/drawer, sign-in, and HQ use the same component. A small browser icon is rendered from the same original artwork.

The website logo and the app asset have identical SHA-256 values: `879a5ba4d6a129d3a3a69c9f29793a08c2f219df7b8066db2a7a783a6d1b6fc3`. The artwork was preserved; the UI frames its monogram rather than redrawing it. Local dashboard previews now use the production brand component instead of the earlier placeholder T.

Today now exposes customer creation, estimates, AI site-note scanning, and invoices immediately below the heading. These links were moved from the lower shortcut panel and retain their existing workflow destinations and translations. The charcoal/steel palette and amber accents remain.

## Verification

- Workspace browser checks passed with no uncaught errors, including mobile widths, tool search, dialogs, blocked storage, reduced motion, and print colors.
- Targeted branding checks passed for desktop navigation, mobile bar/drawer, focus restoration after Escape, sign-in, four workflow destinations, and 360–1440px layouts without overflow.
- The real logo loaded and matched the website asset byte-for-byte. The browser icon returned a valid PNG with HTTP 200.
- ESLint passed with no errors or warnings across changed TypeScript modules.
- Vercel's production build passed compilation, TypeScript, and generation of all 39 static pages.
- The staged sign-in page rendered the shared brand, referenced the new browser icon, and returned 200. The deployed icon returned 200 and a valid PNG before promotion.
- The live domain resolved to the new READY deployment after promotion. A bounded runtime error scan returned no records at release time.

No database migrations were needed. No real customer records, emails, payments, or signatures were generated during verification. Dashboard screenshots contain synthetic sample data.
