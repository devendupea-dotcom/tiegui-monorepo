export const LEAD_QUEUE_PAGE_SIZE = 30;

export function getLeadQueuePage<T>(rows: readonly T[], queryPage: string) {
  const requested = /^\d{1,9}$/.test(queryPage) ? Number(queryPage) : 1;
  const total = rows.length;
  const lastPage = Math.max(1, Math.ceil(total / LEAD_QUEUE_PAGE_SIZE));
  const page = Math.min(lastPage, Math.max(1, requested));
  const offset = (page - 1) * LEAD_QUEUE_PAGE_SIZE;
  return {
    page, lastPage, total,
    from: total === 0 ? 0 : offset + 1,
    to: Math.min(offset + LEAD_QUEUE_PAGE_SIZE, total),
    rows: rows.slice(offset, offset + LEAD_QUEUE_PAGE_SIZE),
  };
}

export async function collectLeadQueueSignals<T, R>(
  rows: readonly T[],
  load: (batch: T[]) => Promise<Map<string, R>>,
): Promise<Map<string, R>> {
  const results = new Map<string, R>();
  const size = 250, concurrency = 3;
  for (let offset = 0; offset < rows.length; offset += size * concurrency) {
    const batches: T[][] = [];
    for (let j = 0; j < concurrency && offset + j * size < rows.length; j += 1) {
      batches.push(rows.slice(offset + j * size, offset + (j + 1) * size));
    }
    for (const batch of await Promise.all(batches.map(load))) {
      for (const [id, value] of batch) results.set(id, value);
    }
  }
  return results;
}
