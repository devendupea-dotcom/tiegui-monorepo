/** Newest communication first, with stable ordering for equal timestamps. */
export function sortInboxByRecentActivity<T extends { leadId: string; lastEventAt: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => b.lastEventAt.localeCompare(a.lastEventAt) || a.leadId.localeCompare(b.leadId));
}
