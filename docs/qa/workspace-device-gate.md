# TieGui workspace release gate

The redesign may change how a control looks or where it sits. It may not remove a working route, switch workspaces, change who may act, or perform an action without an explicit user click. Keep production data and providers out of tests.

## Test against the built portal

1. Start a fresh **local** PostgreSQL database named `tiegui_device`. Point `DATABASE_URL` and `DIRECT_URL` only at that loopback database.
2. From `apps/portal`, apply the schema using `npx prisma db push`. Run `TIEGUI_QA_SEED=1 TWILIO_SEND_ENABLED=false TIEGUI_QA_PASSWORD='your-local-test-password' node scripts/seed-device-qa.mjs` against that database. Keep `TWILIO_SEND_ENABLED=false` at app runtime and omit all delivery, API, and production credentials. The seed creates synthetic records in two workspaces under `device.owner@example.test`.
3. Build and start the portal locally with a fresh test-only auth secret. Production-mode login intentionally requires a rate-limiting backend; provide an isolated test provider or run locally in development mode. Do not use a production connection or bypass or relax any production auth or browser security headers. Where available, use browser width emulation without changing app headers, or a loopback-only test harness with a disposable copy.
4. Capture route, workspace, role, viewport/browser, observed result, and console errors for each claim. Screenshots alone are not action coverage.

## Workflows and assertions

| Workflow | Exercise | Pass condition |
| --- | --- | --- |
| Navigation | Today → Leads → Customers; drawer and More; logo; Settings; browser Back | Correct route and active item, same organization, no keyboard trap, no stray modal |
| Lead capture | Add Lead from phone dock and desktop; submit synthetic data; reopen lead | Exactly one saved record in the selected workspace; error stays understandable; no provider activity |
| Lead pipeline | Open Spam Review with one tap, search and reset, open Leads detail | Correct queue/result and same workspace/phone view; no record moved just by opening |
| Inbox | Search/filter; open the seeded conversation; check reply eligibility; close/back | Existing content and draft are preserved; test runtime has SMS delivery off |
| Schedule | Dock Schedule and Block time; save synthetic test time; check calendar | Intended editor opens in selected workspace; correct date/time persists after reload |
| Estimate | Open seeded estimate; start/create a draft; open print/preview | Correct record and persisted draft; no send and no effect on estimate totals or published quote |
| Invoice | Open seeded invoice and print/preview | Correct customer, status, number and balance; no send or payment attempted |
| Scope | Use both workspaces; repeat meaningful checks as a worker/read-only actor where applicable | No object or affordance outside permitted role/workspace |

## Device matrix

- 320–430 px narrow widths first, then tablet portrait/landscape and wide desktop. Use both theme modes and check Orange and Ocean explicitly.
- Test real iPhone Safari and Android Chrome for viewport/keyboard, device back, menus and native call/file-picker handoff. Chromium width emulation is not evidence of either physical-device interaction or Safari.
- Check desktop Chrome/Edge, Safari, and Firefox. Use Tab/Shift+Tab/Enter/Escape, visible focus, zoom, and touch targets where relevant. Critical controls must be visible, reachable, labeled, and at least 44 CSS pixels in the phone layout.
- Separate results: **passed**, **failed**, **not run**, **not applicable**. Build/lint/unit tests are required but do not substitute for workflow or device checks.

No production release while a core flow fails or a required device check is outstanding. Recheck the exact deployment and current workspace after authorized promotion; do not send a real message or payment as part of a UI smoke test.
