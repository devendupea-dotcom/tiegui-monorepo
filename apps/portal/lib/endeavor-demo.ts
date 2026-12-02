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

export function endeavorDemoLeadName(
  orgId: string,
  lead: {
    contactName: string | null;
    businessName: string | null;
    phoneE164: string;
    sourceDetail: string | null;
  },
) {
  const name = lead.contactName || lead.businessName || lead.phoneE164;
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
