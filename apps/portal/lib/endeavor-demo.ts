import type { Prisma } from "@prisma/client";
import { normalizeEnvValue } from "./env";

const seededLeadIdentities = new Map([
  ["maya thompson", "+15005550101"],
  ["jordan lee", "+15005550102"],
  ["elena parker", "+15005550103"],
]);

const explicitTestNames = new Set([
  "production smoke",
  "preview website lead smoke",
  "test only ehnw",
]);

const seedStages = ["website-inquiry", "land-financing", "active-contract"];

const demoPhones = Array.from(seededLeadIdentities.values());
const demoSources = seedStages.map(stage => `endeavor-demo-flow:${stage}`);

export function hasEndeavorInboxDemo(orgId: string, configured = process.env.ENDEAVOR_ORG_ID) {
  const endeavorId = normalizeEnvValue(configured);
  return Boolean(endeavorId && orgId === endeavorId);
}

export function isEndeavorInboxDemo(
  orgId: string, lead: { phoneE164: string | null; sourceDetail: string | null },
  configured = process.env.ENDEAVOR_ORG_ID,
) {
  return hasEndeavorInboxDemo(orgId, configured) &&
    ((lead.phoneE164 !== null && demoPhones.includes(lead.phoneE164)) || (lead.sourceDetail !== null && demoSources.includes(lead.sourceDetail)));
}

export function endeavorInboxDemoWhere(
  orgId: string, demo: boolean, configured = process.env.ENDEAVOR_ORG_ID,
): Prisma.LeadWhereInput {
  if (!hasEndeavorInboxDemo(orgId, configured)) return demo ? { id: { in: [] } } : {};
  return demo ? { OR: [
    { phoneE164: { in: demoPhones } },
    { sourceDetail: { in: demoSources } },
  ] } : {
    // SQL NOT IN drops NULL. Keep genuine website/phone leads without a source marker.
    AND: [
      { OR: [{ phoneE164: null }, { phoneE164: { notIn: demoPhones } }] },
      { OR: [{ sourceDetail: null }, { sourceDetail: { notIn: demoSources } }] },
    ],
  };
}

export function endeavorDemoLeadName(
  orgId: string,
  lead: {
    contactName: string | null;
    businessName: string | null;
    phoneE164: string | null;
    sourceDetail: string | null;
  },
) {
  const name = lead.contactName || lead.businessName || lead.phoneE164 || "Lead";
  const identity = name.trim().toLowerCase();
  const isDemo = orgId === normalizeEnvValue(process.env.ENDEAVOR_ORG_ID) && (
    seedStages.some((stage) => lead.sourceDetail === `endeavor-demo-flow:${stage}`) ||
    seededLeadIdentities.get(identity) === lead.phoneE164 ||
    explicitTestNames.has(identity)
  );
  return isDemo ? `Demo · ${name}` : name;
}

export function endeavorDemoProjectName(
  orgId: string,
  project: { projectName: string; sourcePath: string | null },
) {
  const isDemo = orgId === normalizeEnvValue(process.env.ENDEAVOR_ORG_ID) &&
    seedStages.some((stage) => project.sourcePath === `/demo/endeavor-flow/${stage}`);
  return isDemo ? `Demo · ${project.projectName}` : project.projectName;
}

// Require the matching project and lead markers, even when a real buyer shares a sample name.
export function endeavorSampleProjects(orgId: string, configured = process.env.ENDEAVOR_ORG_ID): Prisma.BuyerProjectWhereInput {
  if (!hasEndeavorInboxDemo(orgId, configured)) return { id: { in: [] } };
  return {
    orgId,
    OR: seedStages.map(stage => ({
      sourcePath: `/demo/endeavor-flow/${stage}`,
      lead: { is: { orgId, sourceDetail: `endeavor-demo-flow:${stage}`, deletedAt: null } },
    })),
  };
}
