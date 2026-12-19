# Project Planner

The planner runs entirely in the visitor’s browser. It uses explicit industry playbooks and budget, volume, and timing rules. Free-text answers are included as context, not interpreted as AI instructions. It does not scan websites, call a model, use credits, or require an API key. Ordinary hosting and any future business integrations may have their own costs.

Business details are saved in sessionStorage for up to 24 hours. Contact information and generated plans are not persisted there. Start fresh clears the draft. Only the reviewed brief and contact details are sent when the visitor chooses Send; the signed contact endpoint saves the inquiry in TieGui’s portal. After saving, the notification handler emails admin@tieguisolutions.com through Resend. It requires RESEND_API_KEY and PLANNER_EMAIL_FROM (a verified sender). If notification fails, the response clearly says the brief was saved and offers a retry using the same inquiry and provider idempotency keys. This does not subscribe the visitor to marketing texts.

The concise editable brief is limited to 2,700 characters to fit the portal’s 3,000-character message limit including company context. No automatic customer acceptance, pricing, bookings, or outgoing messages are performed.

Run `node --test tests/planner.test.mjs` from this app to check recommendations, boundaries, and the mocked signed contact handoff. No production leads or paid calls are needed for testing.

Email notification changes are not yet deployed: production has no usable Resend credentials or verified sender configured as of October 5, 2026. The previously published planner still saves inquiries without sending email.
