import assert from "node:assert/strict";
import test from "node:test";
import {
  hqInboxHref,
  hqLeadDetailHref,
  inboxPageWindow,
  inboxRequestedPage,
  inboxSearchWhere,
  inboxStatusWhere,
  safeInboxReturn,
} from "../app/hq/inbox/queue.ts";

test("pagination reaches all 1,000 leads with stable bounded slices", () => {
  assert.deepEqual(inboxPageWindow(1_000, 20), { pages: 20, page: 20, skip: 950, start: 951, end: 1_000 });
  assert.deepEqual(inboxPageWindow(1_001, 21), { pages: 21, page: 21, skip: 1_000, start: 1_001, end: 1_001 });
  assert.deepEqual(inboxPageWindow(0, 999), { pages: 1, page: 1, skip: 0, start: 0, end: 0 });
  assert.equal(inboxRequestedPage("-20"), 1);
  assert.equal(inboxRequestedPage("1e2"), 1);
  assert.equal(inboxRequestedPage("9999999999"), 1);
});

test("lead filters mirror booked and DNC projection rules before pagination", () => {
  assert.deepEqual(inboxStatusWhere("DNC"), { status: "DNC" });
  const booked = inboxStatusWhere("BOOKED");
  assert.deepEqual(booked.OR[0], { status: "BOOKED" });
  assert.deepEqual(booked.OR[1].status, { not: "DNC" });
  assert.deepEqual(inboxStatusWhere("NEW").events.none, booked.OR[1].events.some);
  assert.deepEqual(booked.OR[1].events.some.type.in, ["JOB", "ESTIMATE"]);
  assert(booked.OR[1].events.some.status.in.includes("ON_SITE"));
  assert(!booked.OR[1].events.some.status.in.includes("CANCELLED"));
});

test("literal search escapes wildcards and recognises formatted phone numbers", () => {
  assert.deepEqual(inboxSearchWhere("E_%\\" ).OR[0].contactName, { contains: "E\\_\\%\\\\", mode: "insensitive" });
  assert.deepEqual(inboxSearchWhere("+1 (253) 555-0110").OR.at(-1), { phoneE164: { contains: "12535550110" } });
  assert.equal(inboxSearchWhere("crew@example.test").OR[2].customer.email.contains, "crew@example.test");
});

test("detail return links preserve the exact queue without accepting external paths", () => {
  const queue = hqInboxHref({ q: "Crew & Co", orgId: "velocity", priority: "HIGH", sort: "oldest" }, 20);
  assert.equal(safeInboxReturn(queue), queue);
  const href = hqLeadDetailHref("test/name", queue, { saved: "1" });
  const url = new URL(href, "https://example.test");
  assert.equal(url.pathname, "/hq/leads/test%2Fname");
  assert.equal(url.searchParams.get("back"), queue);
  assert.equal(url.searchParams.get("saved"), "1");
  for (const invalid of ["https://example.test/hq/inbox", "//example.test", "/hq/inbox-go", "/hq/inbox/../other", "/hq/inbox#ignored"]) {
    assert.equal(safeInboxReturn(invalid), "/hq/inbox");
  }
  assert.equal(safeInboxReturn("/hq/inbox?unknown=value&page=1"), "/hq/inbox");
});
