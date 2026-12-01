export const SCOPED_REFERENCE_LIMIT = 30;
export const SCOPED_REFERENCE_QUERY_LIMIT = 100;

export function normalizeScopedReferenceQuery(value: string) {
  return value
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, SCOPED_REFERENCE_QUERY_LIMIT);
}

export function retainSelectedReferenceOptions<T extends { id: string }>(
  results: ReadonlyArray<T>,
  selectedIds: ReadonlyArray<string>,
  backups: ReadonlyArray<T | null | undefined>,
): T[] {
  const seen = new Set(results.map(({ id }) => id));
  const preservedOptions: T[] = [];
  for (const id of selectedIds) {
    if (!id || seen.has(id)) continue;
    const option = backups.find((candidate) => candidate?.id === id);
    if (!option) continue;
    preservedOptions.push(option);
    seen.add(id);
  }
  return [...preservedOptions, ...results];
}
