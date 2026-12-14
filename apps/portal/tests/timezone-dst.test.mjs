import assert from "node:assert/strict";
import test from "node:test";
import { addMinutes } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { parseCalendarFormTimes, toUtcFromLocalDateTime } from "../lib/calendar/dates.ts";
import { buildGoogleEventBody } from "../lib/integrations/google-event-body.ts";

const TZ = "America/Los_Angeles";

function expectLocalRoundTrip(date, time) {
  const utc = toUtcFromLocalDateTime({ date, time, timeZone: TZ });
  const local = formatInTimeZone(utc, TZ, "yyyy-MM-dd HH:mm");
  assert.equal(local, `${date} ${time}`);
  return utc;
}

test("spring-forward DST boundary keeps intended local time", () => {
  expectLocalRoundTrip("2026-03-08", "09:30");
});

test("fall-back DST boundary keeps intended local time", () => {
  expectLocalRoundTrip("2026-11-01", "09:30");
});

test("Google timed event payload includes timezone and preserves intended local display time", () => {
  const startAtUtc = expectLocalRoundTrip("2026-03-08", "14:00");
  const endAtUtc = addMinutes(startAtUtc, 30);
  const payload = buildGoogleEventBody({
    summary: "DST test",
    startAtUtc,
    endAtUtc,
    allDay: false,
    timeZone: TZ,
  });

  assert.equal(payload.start.timeZone, TZ);
  assert.equal(payload.end.timeZone, TZ);
  assert.equal(formatInTimeZone(new Date(payload.start.dateTime), TZ, "yyyy-MM-dd HH:mm"), "2026-03-08 14:00");
  assert.equal(formatInTimeZone(new Date(payload.end.dateTime), TZ, "yyyy-MM-dd HH:mm"), "2026-03-08 14:30");
});

test("Google all-day payload includes timezone and stable dates across DST", () => {
  const startAtUtc = toUtcFromLocalDateTime({ date: "2026-11-01", time: "00:00", timeZone: TZ });
  const endAtUtc = toUtcFromLocalDateTime({ date: "2026-11-02", time: "00:00", timeZone: TZ });
  const payload = buildGoogleEventBody({
    summary: "All-day DST test",
    startAtUtc,
    endAtUtc,
    allDay: true,
    timeZone: TZ,
  });

  assert.equal(payload.start.timeZone, TZ);
  assert.equal(payload.end.timeZone, TZ);
  assert.equal(payload.start.date, "2026-11-01");
  assert.equal(payload.end.date, "2026-11-02");
});

test("calendar editor does not silently substitute a time for missing or invalid inputs", () => {
  for (const badInput of ["", "2027-02-30T09:00", "2027-03-14T02:15", "2027-03-14T26:15"]) {
    assert.deepEqual(parseCalendarFormTimes(badInput, "2027-03-14T10:00", TZ), {
      ok: false, reason: "invalidTime",
    });
  }
  assert.deepEqual(parseCalendarFormTimes("2027-03-15T09:00", "", TZ), {
    ok: false, reason: "invalidTime",
  });
});

test("calendar editor rejects inverted or zero-length times", () => {
  for (const end of ["2027-03-15T09:00", "2027-03-15T08:30"]) {
    assert.deepEqual(parseCalendarFormTimes("2027-03-15T09:00", end, TZ), {
      ok: false, reason: "endBeforeStart",
    });
  }
});

test("calendar editor preserves the workspace's selected local day and time", () => {
  assert.deepEqual(parseCalendarFormTimes("2027-01-10T23:30", "2027-01-11T00:30", TZ), {
    ok: true, startAt: "2027-01-11T07:30:00.000Z", endAt: "2027-01-11T08:30:00.000Z",
  });
});
