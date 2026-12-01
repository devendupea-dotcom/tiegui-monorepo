# Contractor focus: Velocity reference

The daily product should answer three questions: who needs me, what is scheduled, and what needs to be paid? Detailed tools stay accessible through More and contextual links.

## Reference workflow

A read-only review of Velocity's existing setup on September 17, 2026 confirmed:

- The primary goal is to book on-site estimates for Cesar and retain qualified lead details.
- Preferred estimate hours are 4–7 p.m. Pacific.
- Services and service area are already configured in the organization's AI intake profile.
- Prices, start dates, and accepting a project require Cesar's review.
- Recent messages include multi-message customer requests, preliminary pricing inquiries, and unsolicited promotions. Historical outbound failures are also present; these are not proof of a current outage.

No customer messages were sent and no live configuration was changed during this review. Production conversation content is not included in this document or preview fixtures.

## Implemented

- Today uses real unanswered/review counts, today's jobs and estimate visits in the organization's calendar timezone, and outstanding overdue invoice balances.
- Counts cover the full matching set; preview lists disclose when more records exist.
- Owner home no longer loads broad monthly reporting data to render a daily work queue.
- Secondary navigation lives under an accessible More control that opens when its current page is selected.
- Inbox filter counts replace five competing summary cards.
- AI intake receives the latest eight customer/successfully-sent business messages, in chronological order, bounded to 800 characters each. Queued and failed outbound messages are excluded.
- Existing business playbook, confidence thresholds, booking validation, consent, and manual takeover behavior remain in effect.
- Follow-up templates no longer repeat a final-follow-up announcement. Default estimate offers no longer claim the visit is free.

## Next AI capabilities, in order

1. Inbox triage and reply drafts: distinguish customer work, supplier/partner requests, promotions, and delivery problems. Show reasons and allow correction before changing conversation classification.
2. A persistent job brief: extract work, location, timing, access notes, photos, and unresolved questions across messages and calls, linking facts to their source.
3. Estimate drafting: combine an approved price book with measurements, photos, and job notes; mark missing quantities and require owner approval before sharing.
4. Field voice notes: produce proposed job updates, material lists, and customer updates for review.
5. Daily follow-through: surface unreturned calls, unanswered estimates, schedule conflicts, and overdue invoices with one contextual next action.

Measure response quality on anonymized multi-turn cases before enabling new automated actions. Track qualified estimate bookings, repeated questions, correction rate, delivery success, and time saved; avoid counting raw AI activity as success.

## Customer messaging: approved business answers

The first customer-question increment adds optional public answers for services,
service area, and business hours under SMS settings. These are separate from
internal intake guidance. Empty answers require human review; existing profiles
are not automatically converted into customer-facing copy.

Before heuristic intake parsing, AI classifies a business question. A confident,
supported classification queues the complete owner-approved answer and preserves
intake stage and booking options. Missing facts, mixed requests, pricing questions,
and low-confidence classifications require review. Booking selections continue
through the existing availability and booking flow. Human takeover does not resume
AI replies merely because its pause timestamp has elapsed.

Validation: business-answer and inbound-handler tests cover all four intake stages,
internal-note isolation, missing facts, confidence, and takeover. These are simulated
model decisions, not a live model-quality evaluation. Before enabling for a business,
review its public answers and evaluate real model classification on anonymized
service, location, hours, pricing, mixed-request, and appointment-selection examples.

## Inbox follow-up status

Inbox follow-up is separate from browser-local unread state. New inbound texts
need a reply; missed calls and voicemails need a callback. Successfully sent manual
SMS can show Replied; queued, failed, and automated replies do not clear follow-up.
Answered calls are not labeled missed. Owners can explicitly mark a conversation
Handled and undo that decision. Each change is recorded as an attributed lead note.
The handled marker covers the reviewed inbound timestamp, so later inbound activity
reopens follow-up even if it arrives during the update request. Stale review requests
return 409. Existing organization and worker assignment permissions apply.

Deployment requires migration `20260923000100_conversation_handled` before running
the updated application. It adds one nullable timestamp; existing conversations
remain unhandled. No production data was migrated during local implementation.

## Shared Today attention queue

Today now uses the same follow-up classifier as Inbox, including successful manual
reply handling, explicit handled markers, and overdue follow-ups. Automated replies
no longer clear Today merely by updating lastOutboundAt. Contacts marked DNC or
Not Interested do not enter the attention queue. The queue scans authorized org
contacts in 200-contact batches, counts all matches, and keeps the newest five
inbound activities for its preview. The work grows with the number of contacts;
large deployments should measure this read before expanding rollout.

Rows expose why attention is needed, a timezone-aware timestamp, and separate
Call back / Reply links. The customer name still opens their conversation. The
call link opens the device dialer; it does not place a call or mark follow-up done.

Validation: 21 focused tests and TypeScript pass. The Today component was rendered
with synthetic contacts at 390px and 1440px, with no horizontal overflow. This is
local component verification, not a live authenticated production check. These
changes require the pending conversation-handled migration and are not published.
