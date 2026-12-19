# Workspace polish — November 17, 2026

This pass extends the shared design through settings, branding, integrations, invoice design, invoice lists and detail, recurring billing, customer estimates, customer/job pages, job records, calendar, onboarding, and recovery headings.

## Changes

- Settings connections and accordions use the workspace glass surfaces, spacing, focus treatment, and theme colors. Invoice-template cards retain readable text in dark mode. Checkboxes and radio buttons keep their intended size.
- The invoice list keeps its four primary measures visible and puts the detailed collections report in an accessible native disclosure. Recent delivery failures or a failed automation run open that report automatically.
- Settings, branding, invoice details, manual payment recording, recurring-plan creation, collections settings, job notes, and measurements show their form's actual pending state and disable the submit button until the action finishes.
- Logo uploads reject unsupported, empty, and oversized files before requesting storage; display a decoded local preview; allow cancellation; retain the selection after a failed request; and prevent simultaneous uploads.
- Invoice sending uses a native modal with a unique accessible title, keyboard focus containment, Escape/backdrop handling, scroll locking, and focus restoration. Simultaneous sends are blocked immediately. An unchanged retry retains its idempotency key even after closing and reopening the dialog. A bounded wait explains an uncertain delivery confirmation without claiming failure or success.
- Invoice-template selection is locked while saving, with an immediate duplicate-request guard.
- Customer estimate pages share the workspace typography, readable theme colors, and glass materials. A delayed view-tracking response cannot overwrite a newer approval/revision state. A tracking outage does not surface as an approval error. Decision fields match server length limits and lock while submitting.
- Date-only values such as `2026-11-17` now display November 17 in every timezone. Actual timestamps still convert to the workspace timezone. Invalid calendar dates use the configured fallback.
- Recurring billing no longer shows outdated development-roadmap copy. Page titles and the job-record return link use consistent hierarchy and language.

## Evidence

The existing 553-test suite passed, then the complete suite with three new date regressions passed: **556 tests, zero failures**. The date checks cover multiple timezones, leap dates, invalid dates, Spanish formatting, and actual timestamp conversion.

The optimized production build passed, including TypeScript and all 38 static pages. A final TypeScript check and ESLint check across all changed TypeScript modules passed with zero errors or warnings. The source files and isolated review copy matched after the last edits.

The local browser checks exercise real client components with synthetic data and mocked API responses:

| Flow | Evidence |
| --- | --- |
| Settings submission | Pending label, disabled submit, one action from a double click; native accordions and report disclosure toggle correctly. The form action is a local fixture, not a production settings write. |
| Logo upload | Unsupported and oversized files rejected; a real PNG decodes in the preview; cancel clears it; a failed storage response leaves it recoverable; retry succeeds. |
| Invoice design | One PATCH request; choices locked during saving; saved selection retained; issue and due calendar dates displayed correctly. |
| Invoice delivery | Modal focus wraps and returns to its trigger; unchanged failed send/reopen/retry uses the same key; sent state cannot send again; absent customer email blocks sending. |
| Customer approval | One approval request; a deliberately delayed VIEWED response does not restore approval controls; view-tracking failure does not block review. |
| Responsive behavior | Settings, branding, invoice design/delivery, and customer estimates checked from 360px through 1440px without page overflow. |

The previous workspace browser suite also passed again, covering Today, estimates, notes, messages, calendar, materials, dispatch, purchase orders, expenses, job records, loading/recovery, keyboard tools, blocked local storage, reduced motion, and print colors.

## Limits

Changes remain local. Browser screenshots use sample data. Server-rendered settings and billing routes were reviewed and build-checked; the fixture verifies their shared controls rather than every authenticated page against a live database. No real invoice email, Stripe charge, customer approval, or logo-storage write was made. Native mobile hardware, all HQ workflows, and every production integration have not been verified. This report does not certify the entire app as failure-proof.

Verification used the same isolated dependency workspace as the previous pass because iCloud continues to offload local files. Recovered unchanged source files matched the local Git index before editing. Existing work was preserved.
