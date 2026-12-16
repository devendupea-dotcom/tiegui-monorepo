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
| Phone toolbar and preferences | At 320, 390, and 430 px, open Preferences on a scrolled project page, switch Light/Dark, choose Ocean, and dismiss with Done, Escape, and backdrop. Try Tools and Add Lead in English and Spanish, with and without a quick-action dock. | Sheet stays within the visible screen with browser bars shown and hidden, settings scroll inside it, focus returns to the trigger, and the toolbar is one row with three readable 44 px targets or two if Add Lead is unavailable or in the dock. Opening these controls does not switch workspaces or change a record. |
| Lead capture | Add Lead from phone dock and desktop; submit synthetic data; reopen lead | Exactly one saved record in the selected workspace; error stays understandable; no provider activity |
| Lead pipeline | Open Spam Review with one tap, search and reset, open Leads detail | Correct queue/result and same workspace/phone view; no record moved just by opening |
| Inbox | Search/filter; open the seeded conversation; check reply eligibility; close/back | Existing content and draft are preserved; test runtime has SMS delivery off |
| Build project | Set the second local fixture workspace to HOMEBUILDER and use its ID for local ENDEAVOR_ORG_ID. Open Dealer Back Room → Build projects → New build project. Check blank validation and Cancel, then save a synthetic draft and return to the list. Open it for editing and check the estimate/material choices. | Every hop stays in the second workspace, database shows exactly one draft there and none in the default, no cross-workspace reference options or sends. Repeat the standard New job entry in the contractor workspace. |
| Dispatch → New Job | Open both New Job entry points. On a phone, expand and use both optional record searches; open the date picker and keyboard, scroll to Notes, check blank validation, then save a synthetic job. Repeat with a rejected save and as a read-only user. | Nothing overlaps. Close and Save job stay reachable as the viewport changes; the form scrolls independently. Closing returns focus. A save error stays by Save job and preserves the draft. A successful save produces one dispatch job in the selected workspace, visible after reload, with no outbound messages. Read-only users cannot start the form. |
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

### Calendar and estimate handoff

- From a non-default workspace, open Schedule on a phone-width screen. Verify the workspace time zone, that the worker filter did not silently assign a second worker, and that the entered date and time persist after saving and reloading. Try an incomplete time and an end before the start; neither should create an event.
- Open an approved synthetic estimate linked to a lead. Edit a scope field before using Schedule Job. Check that the editor prompts for Save changes rather than scheduling the old scope. Save, return to the estimate after a reload, then open Schedule Job. Back and success links must stay in the selected workspace and retain forced phone mode when used.
- Book the visit once, verify the displayed job and visit, then reopen the schedule page. It must show the existing visit instead of inviting a duplicate. Check the default workspace separately against its own seeded records.
- Use synthetic records and a disconnected calendar with no outbound SMS/email credentials. Do not use linked customer calendar sync or a customer send to verify this workflow.
