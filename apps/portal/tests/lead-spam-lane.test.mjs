import assert from "node:assert/strict";
import test from "node:test";
import { shouldReviewPipelineLead as review } from "../lib/lead-spam-lane.ts";

const lead = {
  explicitlyBlocked: false, status: "NEW", invoiceSent: false,
  hasEstimate: false, hasNotes: false, signals: [], intakeText: [],
};
const pitch = { ...lead, intakeText: ["You're pre-approved for business funding."] };

test("booked lead with sent invoice and failed SMS stays in Pipeline", () => {
  assert.equal(review({ ...lead, status: "BOOKED", invoiceSent: true,
    hasNotes: true, signals: ["repeated_failed_outbound_sms"] }), false);
});

test("each business safeguard overrides unsolicited text and voice risk", () => {
  for (const protection of [{ status: "BOOKED" }, { invoiceSent: true }, { hasEstimate: true }, { hasNotes: true }]) {
    assert.equal(review({ ...pitch, signals: ["high_risk_inbound_call"], ...protection }), false);
  }
});

test("funding, promotional, campaign and wrong-number messages enter Spam Review", () => {
  for (const message of [...pitch.intakeText, "Limited time offer! Shop now", "Vote for Smith", "Sorry, wrong number."]) {
    assert.equal(review({ ...lead, intakeText: [message] }), true, message);
  }
});

test("financing inquiries and failed delivery alone stay in Pipeline", () => {
  assert.equal(review({ ...lead, intakeText: ["Can I get financing for my retaining wall?"], signals: ["repeated_failed_outbound_sms"] }), false);
});

test("a deliberate manual block remains visible even with existing notes", () => {
  assert.equal(review({ ...lead, explicitlyBlocked: true, hasNotes: true }), true);
});
