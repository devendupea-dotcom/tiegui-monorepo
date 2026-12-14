import assert from "node:assert/strict";
import test from "node:test";
import {
  JOB_CUSTOMER_NAME_MAX,
  JOB_NOTES_MAX,
  serializeJobDetail,
} from "../lib/job-records.ts";
import { buildNewJobDraft } from "../lib/new-job-draft.ts";

function fields(changes = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    customerName: "  Sample Buyer  ",
    address: "Graham, WA 98338",
    projectType: " Manufactured home ",
    ...changes,
  })) form.set(key, value);
  return form;
}

test("a quick build project creates only an internal draft in the selected workspace", () => {
  const result = buildNewJobDraft("second-workspace", fields({
    orgId: "other-workspace",
    status: "SCHEDULED",
    notes: "  Demo only.  ",
    notifyCustomer: "true",
  }));
  assert.deepEqual(result, { ok: true, draft: {
    customerName: "Sample Buyer",
    address: "Graham, WA 98338",
    projectType: "Manufactured home",
    status: "DRAFT",
    notes: "Demo only.",
    orgId: "second-workspace",
  } });
});

test("blank required values identify the field to correct", () => {
  for (const field of ["customerName", "address", "projectType"]) {
    const result = buildNewJobDraft("second-workspace", fields({ [field]: "   " }));
    assert.equal(result.ok, false);
    assert.equal(result.field, field);
  }
});

test("job draft uses the same text limits as the server", () => {
  assert.equal(buildNewJobDraft("second-workspace", fields({ customerName: "A".repeat(JOB_CUSTOMER_NAME_MAX + 1) })).field, "customerName");
  assert.equal(buildNewJobDraft("second-workspace", fields({ notes: "A".repeat(JOB_NOTES_MAX + 1) })).field, "notes");
  assert.equal(buildNewJobDraft("second-workspace", fields()).draft.notes, "");
});

test("a job created from an estimate identifies its separate attached draft for editing", () => {
  const updatedAt = new Date("2026-12-12T00:00:00Z");
  const job = {
    id: "job",
    customerName: "Sample Buyer",
    address: "Graham, WA 98338",
    projectType: "Manufactured home",
    notes: null,
    status: "DRAFT",
    createdAt: updatedAt,
    updatedAt,
    sourceEstimate: { id: "source", title: "Source estimate", customerName: null, total: 500, updatedAt },
    estimateDraft: { id: "attached", projectName: "Attached draft", customerName: null, finalTotal: 250, updatedAt },
    _count: { measurements: 0, materials: 0, labor: 0 },
    measurements: [],
    materials: [],
    labor: [],
  };
  const both = serializeJobDetail(job);
  assert.equal(both.estimateDraft.id, "source");
  assert.equal(both.attachedEstimateDraft.id, "attached");
  assert.equal(serializeJobDetail({ ...job, estimateDraft: null }).attachedEstimateDraft, null);
});
