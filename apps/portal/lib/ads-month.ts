import {
  addMonthsToDateKey,
  DEFAULT_CALENDAR_TIMEZONE,
  getUtcRangeForDate,
  localDateFromUtc,
  parseIsoDateOnly,
} from "./calendar/dates";

// A reporting month is a calendar label. Boundaries for timed activity are Pacific
// midnights, while the spend API historically stored the label at UTC midnight.
export function adsMonth(value?: string | null, now = new Date()) {
  const requested = value?.trim() ?? "";
  const key = /^\d{4}-\d{2}$/.test(requested) && parseIsoDateOnly(`${requested}-01`)
    ? requested
    : localDateFromUtc(now, DEFAULT_CALENDAR_TIMEZONE).slice(0, 7);
  const first = `${key}-01`;
  const previous = addMonthsToDateKey(first, -1).slice(0, 7);
  const next = addMonthsToDateKey(first, 1).slice(0, 7);
  const midnight = (date: string) =>
    getUtcRangeForDate({ date, timeZone: DEFAULT_CALENDAR_TIMEZONE }).startUtc;
  const start = midnight(first);
  const end = midnight(`${next}-01`);
  const storageKey = new Date(`${first}T00:00:00.000Z`);
  return { key, previous, next, start, end, storageKey, spendKeys: [storageKey, start] };
}
