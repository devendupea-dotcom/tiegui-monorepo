import test from "node:test";
import assert from "node:assert/strict";
import {
  buildInvoiceRegisterWhere,
  getInvoiceRegisterPage,
  INVOICE_REGISTER_ORDER,
  matchesInvoiceRegisterCollectionFilters,
  normalizeInvoiceRegisterSearch,
} from "../lib/invoice-register-view.ts";

test("invoice register pages through all 1,001 results with a deterministic final tie breaker", () => {
  const expected = [...Array(1001).keys()];
  const actual = [];
  for (let i = 1; i <= 26; i++) {
    const page = getInvoiceRegisterPage(String(i), 1001);
    actual.push(...expected.slice(page.offset, page.last));
  }
  assert.deepEqual(actual, expected);
  assert.deepEqual(INVOICE_REGISTER_ORDER.at(-1), { id: "asc" });
  assert.deepEqual(getInvoiceRegisterPage("999999999", 1001), {
    page: 26,
    pageCount: 26,
    offset: 1000,
    count: 1001,
    first: 1001,
    last: 1001,
  });
  assert.equal(getInvoiceRegisterPage("-2", 1).page, 1);
  assert.equal(getInvoiceRegisterPage("0", 1).page, 1);
  assert.equal(getInvoiceRegisterPage("1", 0).first, 0);
});

test("search is ANDed with organization and worker scope rather than replacing either", () => {
  const scope = { orgId: "fictional", OR: [{ legacyLeadId: "allowed" }] };
  assert.equal(buildInvoiceRegisterWhere(scope, " "), scope);
  const result = buildInvoiceRegisterWhere(scope, "  Green   Lawn  ");
  assert.equal(result.AND[0], scope);
  assert.deepEqual(result.AND[1].OR[0], {
    invoiceNumber: { contains: "Green Lawn", mode: "insensitive" },
  });
  assert.equal(normalizeInvoiceRegisterSearch("a".repeat(500)).length, 100);
});

test("computed collections filters run on all eligible matches, including after old cap", () => {
  const now = new Date("2026-11-27T12:00:00Z");
  const settings = {
    enabled: true,
    firstReminderLeadDays: 2,
    overdueReminderCadenceDays: 7,
    maxReminders: 2,
  };
  const fixture = {
    status: "SENT",
    balanceDue: 125,
    dueDate: new Date("2026-08-01T12:00:00Z"),
    sentAt: new Date("2026-07-01T12:00:00Z"),
  };
  const matches = (row, queue, aging) =>
    matchesInvoiceRegisterCollectionFilters(row, {
      queue,
      aging,
      settings,
      now,
    });
  const rows = Array.from({ length: 1001 }, (_, index) => ({
    ...fixture,
    index,
    reminderCount: index < 1000 ? 2 : 0,
  }));
  assert.deepEqual(
    rows
      .filter((row) => matches(row, "due", "61_plus"))
      .map((row) => row.index),
    [1000],
  );
  assert.equal(matches(fixture, "", "current"), false);
  assert.equal(matches({ ...fixture, status: "DRAFT" }, "", "61_plus"), false);
});
