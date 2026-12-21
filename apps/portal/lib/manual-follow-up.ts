import type { Prisma } from "@prisma/client";

type FollowUpDates = {
  nextFollowUpAt: Date | null;
  manualFollowUpAt: Date | null;
};

export function visibleFollowUpWhere(range: Prisma.DateTimeNullableFilter<"Lead">): Prisma.LeadWhereInput {
  return { OR: [
    { manualFollowUpAt: range },
    { manualFollowUpAt: null, nextFollowUpAt: range },
  ] };
}

// A prior automatic date may be shown in a form. An unrelated edit must
// never turn that date into a new reminder or change a user's original time.
export function editedReminder(original: FollowUpDates, value: Date | null) {
  const current = original.manualFollowUpAt ?? original.nextFollowUpAt;
  if ((!value && !current) || (value && current &&
      Math.floor(value.getTime() / 60000) === Math.floor(current.getTime() / 60000))) return null;

  // Replacing a legacy date retires its displayed mirror only. Never alter
  // the automated messaging schedule in LeadConversationState.
  return {
    where: { manualFollowUpAt: original.manualFollowUpAt, ...(!original.manualFollowUpAt && { nextFollowUpAt: original.nextFollowUpAt }) },
    data: { manualFollowUpAt: value, ...(!original.manualFollowUpAt && { nextFollowUpAt: null }) },
  };
}

export function withDisplayFollowUp<T extends FollowUpDates>(row: T) {
  return { ...row, nextFollowUpAt: row.manualFollowUpAt ?? row.nextFollowUpAt };
}

export function compareDueLeads(a: FollowUpDates & { id: string }, b: FollowUpDates & { id: string }) {
  const time = (row: FollowUpDates) => (row.manualFollowUpAt ?? row.nextFollowUpAt)?.getTime() ?? Infinity;
  return time(a) - time(b) || a.id.localeCompare(b.id);
}
