export const FINANCE_REGISTER_PAGE_SIZE = 30;
export const FINANCE_REGISTER_SEARCH_LIMIT = 120;

export function financeRegisterPage(requested: string | null, total: number) {
  const parsed =
    requested && /^\d{1,9}$/.test(requested) ? Number(requested) : 1;
  const pageCount = Math.max(1, Math.ceil(total / FINANCE_REGISTER_PAGE_SIZE));
  const page = Math.max(1, Math.min(parsed, pageCount));
  const offset = (page - 1) * FINANCE_REGISTER_PAGE_SIZE;
  return {
    page,
    pageCount,
    total,
    offset,
    first: total ? offset + 1 : 0,
    last: Math.min(total, offset + FINANCE_REGISTER_PAGE_SIZE),
  };
}
export type FinanceRegisterPage = ReturnType<typeof financeRegisterPage>;
