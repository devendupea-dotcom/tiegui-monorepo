import assert from "node:assert/strict";
import test from "node:test";
import { getJobNextAction } from "../lib/job-next-action.ts";

const base = {
  status: "SCHEDULED",
  hasVisit: true,
  visitStarted: false,
  canWork: true,
  canAddPhotos: true,
  hasBeforePhoto: false,
  hasAfterPhoto: false,
  hasDraftInvoice: false,
  hasInvoice: false,
  canDraftInvoice: true,
};

test("job actions promote a new photo during work, then finishing", () => {
  assert.equal(getJobNextAction(base), "start-visit");
  const started = { ...base, status: "IN_PROGRESS", visitStarted: true };
  assert.equal(getJobNextAction(started), "add-before-photo");
  assert.equal(getJobNextAction({ ...started, hasBeforePhoto: true }), "add-after-photo");
  assert.equal(getJobNextAction({ ...started, hasAfterPhoto: true }), "add-before-photo");
  assert.equal(getJobNextAction({ ...started, hasBeforePhoto: true, hasAfterPhoto: true }), "finish-visit");
  assert.equal(getJobNextAction({ ...started, canAddPhotos: false }), "finish-visit");
});

test("completed work advances from draft creation to sending and invoice history", () => {
  const finished = { ...base, status: "COMPLETED", hasVisit: false };
  assert.equal(getJobNextAction(finished), "draft-invoice");
  assert.equal(getJobNextAction({ ...finished, hasInvoice: true, hasDraftInvoice: true }), "send-invoice");
  assert.equal(getJobNextAction({ ...finished, hasInvoice: true }), "view-invoice");
  assert.equal(getJobNextAction({ ...finished, canDraftInvoice: false }), "open-invoices");
});

test("non-actionable and read-only visits do not display mutation controls", () => {
  assert.equal(getJobNextAction({ ...base, hasVisit: false }), null);
  assert.equal(getJobNextAction({ ...base, canWork: false }), null);
  assert.equal(getJobNextAction({ ...base, status: "ON_HOLD" }), null);
  assert.equal(getJobNextAction({ ...base, status: "CANCELLED" }), null);
  assert.equal(getJobNextAction({
    ...base, status: "COMPLETED", canWork: false, canDraftInvoice: false, hasInvoice: true, hasDraftInvoice: true,
  }), "view-invoice");
});


test("an approved estimate leads to scheduling before the work visit exists", () => {
  const ready = { ...base, status: "ESTIMATING", hasVisit: false, canScheduleVisit: true };
  assert.equal(getJobNextAction(ready), "schedule-visit");
  assert.equal(getJobNextAction({ ...ready, hasVisit: true }), "start-visit");
  assert.equal(getJobNextAction({ ...ready, status: "ON_HOLD" }), null);
  assert.equal(getJobNextAction({ ...ready, status: "CANCELLED" }), null);
  assert.equal(getJobNextAction({ ...ready, canScheduleVisit: false }), null);
});
