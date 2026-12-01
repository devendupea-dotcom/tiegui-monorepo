import assert from "node:assert/strict";
import test from "node:test";
import { readLeadQueue, websiteIntakeMessage } from "../lib/lead-queue.ts";
import { websiteIntakeHeader } from "../lib/public-website-leads.ts";

const notes =
  websiteIntakeHeader +
  "\nSMS opt-in: No\n\nWe offer working capital.\n\nAttribution:\nsource: ad";
const form = {
  receipt: true,
  notes,
  noteCount: 1,
  firstNote: { createdByUserId: null, body: notes },
};

test("only the unedited signed-form receipt is eligible for text screening", () => {
  assert.equal(websiteIntakeMessage(form), "We offer working capital.");
  for (const changes of [
    { receipt: false },
    { notes: notes + " Owner called." },
    { noteCount: 2 },
    { firstNote: { body: notes, createdByUserId: "staff" } },
    { firstNote: undefined },
  ])
    assert.equal(websiteIntakeMessage({ ...form, ...changes }), null);
});

test("lead totals and pages include records beyond 500 under the same active filters", async () => {
  const leads = Array.from({ length: 612 }, (_, i) => ({
    id: String(i),
    status: i === 610 ? "DNC" : "NEW",
    leadSource: "FORM",
    notes: null,
    leadNotes: [],
    blockedCallerEntries: [],
    messages: [],
    phoneE164: null,
    businessType: i % 2 ? "We offer working capital." : "Retaining wall",
    _count: {
      events: i === 611 ? 1 : 0,
      invoices: 0,
      estimates: 0,
      leadNotes: 0,
    },
  }));
  const tx = {
    lead: {
      findMany: async ({ cursor, take }) => {
        const start = cursor
          ? leads.findIndex((row) => row.id === cursor.id) + 1
          : 0;
        return leads.slice(start, start + take);
      },
    },
    websiteLeadSubmissionReceipt: { findMany: async () => [] },
    message: { groupBy: async () => [] },
    $queryRaw: async () => [],
  };
  const input = {
    orgId: "demo",
    where: {},
    lane: "spam",
    page: 999,
    openOnly: true,
  };
  const result = await readLeadQueue(tx, input);
  assert.deepEqual(result.counts, { spam: 305, pipeline: 306, all: 611 });
  assert.equal(result.page, 7);
  assert.deepEqual(
    result.rows.map((row) => row.id),
    ["601", "603", "605", "607", "609"],
  );
  const booked = await readLeadQueue(tx, {
    ...input,
    lane: "all",
    status: "BOOKED",
  });
  assert.deepEqual(
    booked.rows.map((row) => row.id),
    ["611"],
  );
  assert.equal(booked.counts.spam, 0);
});
