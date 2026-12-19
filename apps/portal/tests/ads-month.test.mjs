import assert from "node:assert/strict";
import test from "node:test";
import { adsMonth } from "../lib/ads-month.ts";

test("filters, writes and adjacent links keep the requested reporting month", () => {
  const month = adsMonth("2026-11");
  assert.equal(month.key, "2026-11");
  assert.equal(month.previous, "2026-10");
  assert.equal(month.next, "2026-12");
  assert.equal(adsMonth(month.key).key, month.key);
  assert.equal(adsMonth("2027-01").previous, "2026-12");
  assert.equal(adsMonth("2026-12").next, "2027-01");
  assert.equal(adsMonth(null, new Date("2027-01-01T02:00:00Z")).key, "2026-12");
});

test("spend labels accept historical UTC and Pacific keys while event windows follow DST", () => {
  const fall = adsMonth("2026-11");
  assert.deepEqual(fall.spendKeys.map(d => d.toISOString()), [
    "2026-11-01T00:00:00.000Z", "2026-11-01T07:00:00.000Z",
  ]);
  assert.equal(fall.end.toISOString(), "2026-12-01T08:00:00.000Z");
  const spring = adsMonth("2026-03");
  assert.equal(spring.start.toISOString(), "2026-03-01T08:00:00.000Z");
  assert.equal(spring.end.toISOString(), "2026-04-01T07:00:00.000Z");
});
