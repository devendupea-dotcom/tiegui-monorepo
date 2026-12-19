export const JOB_RECORDS_PAGE_SIZE = 30;
export const JOB_RECORDS_SEARCH_LIMIT = 120;

export function jobRecordsPage(requested: string | null, total: number) {
  const parsed =
    requested && /^\d{1,9}$/.test(requested) ? Number(requested) : 1;
  const pageCount = Math.max(1, Math.ceil(total / JOB_RECORDS_PAGE_SIZE));
  const page = Math.max(1, Math.min(parsed, pageCount));
  return { page, pageCount, total, offset: (page - 1) * JOB_RECORDS_PAGE_SIZE };
}
