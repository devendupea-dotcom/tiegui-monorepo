export const MATERIALS_REGISTER_PAGE_SIZE = 30;
export const MATERIALS_REGISTER_SEARCH_LIMIT = 120;
export function materialPageSummary(
  requested: string,
  groups: Array<{ active: boolean; category: string; count: number }>,
) {
  const categories = new Map<string, number>();
  let total = 0;
  let active = 0;
  for (const row of groups) {
    total += row.count;
    if (row.active) active += row.count;
    categories.set(row.category, (categories.get(row.category) ?? 0) + row.count);
  }
  const pageCount = Math.max(1, Math.ceil(total / MATERIALS_REGISTER_PAGE_SIZE));
  const parsed = /^\d{1,9}$/.test(requested) ? Number(requested) : 1;
  const page = Math.max(1, Math.min(parsed, pageCount));
  const offset = (page - 1) * MATERIALS_REGISTER_PAGE_SIZE;
  return { page, pageCount, total, active, offset, categories: Object.fromEntries(categories) };
}
