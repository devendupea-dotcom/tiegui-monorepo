/** Keep records distinct across queues. A customer can have both an invoice and a message. */
export function uniqueTodayItems<T extends { id: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  return rows.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

/** A separately fetched next stop can fall outside the first page of the day. */
export function splitTodayVisits<T extends { id: string; complete: boolean; isNext: boolean }>(
  rows: readonly T[],
) {
  const visits = uniqueTodayItems(rows);
  const next = visits.find((row) => row.isNext && !row.complete);
  const rest = visits.filter((row) => row !== next);
  return { next, rest };
}
