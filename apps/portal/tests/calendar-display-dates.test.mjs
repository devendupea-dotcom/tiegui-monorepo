import test from "node:test";
import assert from "node:assert/strict";
import {
  formatDateForDisplay,
  getMonthGridDays,
  getVisibleRange,
} from "../lib/calendar/dates.ts";

test("the month grid ends on a complete week and excludes midnight of the next week", () => {
  const input = { date: new Date(2026, 10, 18), weekStartsOn: 1 };
  const days = getMonthGridDays(input);
  const range = getVisibleRange({ ...input, view: "month" });
  assert.equal(days.length, 42);
  assert.deepEqual(days.at(-1), new Date(2026, 11, 6));
  assert.deepEqual(range.rangeEnd, new Date(2026, 11, 7));
});

test("invoice calendar dates retain their day in every workspace timezone", () => {
  for (const timeZone of [
    "America/Los_Angeles",
    "America/New_York",
    "UTC",
    "Pacific/Kiritimati",
    "Pacific/Honolulu",
  ]) {
    assert.equal(
      formatDateForDisplay("2026-11-17", { timeZone }),
      "Nov 17, 2026",
    );
    assert.equal(
      formatDateForDisplay("2026-12-01", { timeZone }),
      "Dec 1, 2026",
    );
    assert.equal(
      formatDateForDisplay("2024-02-29", { timeZone }),
      "Feb 29, 2024",
    );
  }
});

test("date-only display retains locale and rejects invalid calendar dates", () => {
  assert.equal(
    formatDateForDisplay(" 2026-11-17 ", { locale: "es-US" }),
    "17 nov 2026",
  );
  for (const value of [
    "2026-02-29",
    "2026-02-30",
    "2026-13-01",
    "2026-01-00",
  ]) {
    assert.equal(
      formatDateForDisplay(value, { fallback: "Invalid date" }),
      "Invalid date",
    );
  }
});

test("actual timestamps still convert to the workspace timezone", () => {
  assert.equal(
    formatDateForDisplay("2026-11-17T00:00:00.000Z", {
      timeZone: "America/Los_Angeles",
    }),
    "Nov 16, 2026",
  );
  assert.equal(
    formatDateForDisplay("2026-11-17T00:00:00.000Z", { timeZone: "UTC" }),
    "Nov 17, 2026",
  );
  assert.equal(formatDateForDisplay(null), "-");
});
