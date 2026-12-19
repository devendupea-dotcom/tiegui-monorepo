import assert from "node:assert/strict";
import test from "node:test";
import { readJobScopeDraft } from "../lib/job-scope-draft.ts";

const valid = {
  scope: " Remove the old landing and prepare the base. ",
  missingMeasurements: [" Confirm width in feet. ", "Confirm width in feet."],
  nextStep: " Measure before pricing. ",
};

test("scope review normalizes editable fields and deduplicates measurement gaps", () => {
  assert.deepEqual(readJobScopeDraft(valid), {
    scope: "Remove the old landing and prepare the base.",
    missingMeasurements: ["Confirm width in feet."],
    nextStep: "Measure before pricing.",
  });
});

test("scope review rejects empty or oversized model and user content", () => {
  assert.equal(readJobScopeDraft({ ...valid, scope: "  " }), null);
  assert.equal(readJobScopeDraft({ ...valid, nextStep: "x".repeat(321) }), null);
  assert.equal(readJobScopeDraft({ ...valid, missingMeasurements: [12] }), null);
  assert.equal(readJobScopeDraft({ ...valid, missingMeasurements: Array(11).fill("Missing width") }), null);
});
