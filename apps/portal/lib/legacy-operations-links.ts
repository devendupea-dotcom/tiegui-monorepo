const targets = new Map([
  ["jobs", "/app/jobs/records"], ["dispatch", "/app/dispatch"],
  ["materials", "/app/materials"], ["purchase-orders", "/app/purchase-orders"],
  ["expenses", "/app/expenses"], ["field-notes", "/app/field-notes"],
]);

export function resolveLegacyOperationsLink(section: string, incoming: Record<string, string | string[] | undefined> = {}) {
  const target = targets.get(section);
  if (!target) return null;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(incoming)) {
    if (typeof value === "string") params.set(key, value);
    else if (Array.isArray(value)) for (const item of value) params.append(key, item);
  }
  return params.size ? `${target}?${params.toString()}` : target;
}
