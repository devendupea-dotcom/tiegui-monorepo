import type { Prisma } from "@prisma/client";
import { hasLeadSeedSignal } from "@/lib/lead-seed-review";

export const websiteIntakeDedupeWindowMs = 10 * 60 * 1000;
const normalize = (value: string | null | undefined) =>
  (value || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

export async function lockInboundLeadPhone(tx: Prisma.TransactionClient, orgId: string, phoneE164: string) {
  await tx.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtext(${orgId}), hashtext(${phoneE164}))
  `;
}

export async function findRecentWebsiteIntakeLead(
  tx: Prisma.TransactionClient,
  input: { orgId: string; phoneE164: string; at: Date; name: string; reason?: string; message?: string },
) {
  const cutoff = new Date(input.at.getTime() - websiteIntakeDedupeWindowMs);
  const incomingIsSeed = hasLeadSeedSignal({ contactName: input.name, businessType: input.reason, notes: input.message });
  const candidates = await tx.lead.findMany({
    where: { orgId: input.orgId, phoneE164: input.phoneE164, createdAt: { gte: cutoff } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true, customerId: true, status: true, contactName: true, businessName: true,
      businessType: true, sourceDetail: true, notes: true,
    },
  });
  const lead = candidates.find((candidate) => hasLeadSeedSignal(candidate) === incomingIsSeed);
  if (!lead) return null;

  const name = normalize(lead.contactName || lead.businessName);
  const service = normalize(lead.businessType);
  return {
    lead,
    sameNamedContact: Boolean(name && name === normalize(input.name)),
    conflict: Boolean((name && name !== normalize(input.name)) ||
      (service && normalize(input.reason) && service !== normalize(input.reason))),
    incomingIsSeed,
  };
}
