import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";
import { buildWorkspaceHref } from "../lib/workspace-tools.ts";
import { formatDateTime } from "../lib/hq.ts";

const code = ts.transpileModule(
  readFileSync(new URL("../app/app/jobs/[jobId]/page.tsx", import.meta.url), "utf8"),
  { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

async function renderLead({ status = "NEW", readOnly = false, booked = false, demo = false, due = null, mobile = false } = {}) {
  const lead = {
    id: "lead&1", orgId: "workspace", status, priority: "MEDIUM", phoneE164: null,
    manualFollowUpAt: due, org: { dashboardConfig: { calendarTimezone: "America/New_York" } },
    calls: [], messages: [], leadNotes: [], events: [], jobs: [], invoices: [], estimates: [],
    _count: { events: Number(booked) },
  };
  const nodes = [];
  const jsx = (type, props) => { const node = { type, ...props }; nodes.push(node); return node; };
  const common = {
    default: "a", jsx, jsxs: jsx, buildWorkspaceHref, formatDateTime, formatLabel: String,
    isOverdueFollowUp: () => false, isWorkerScopedPageViewer: () => false,
    getParam: value => value ?? "", leadQueueReturnHref: () => "/app/jobs",
    resolveAppScope: async () => ({ orgId: lead.orgId }), isEndeavorPortal: () => false,
    requireAppPageViewer: async () => ({ calendarAccessRole: readOnly ? "READ_ONLY" : "OWNER" }),
    prisma: { lead: { findFirst: async () => lead } },
    resolveTwilioMessagingReadiness: () => ({}), deriveLeadBookingProjection: () => ({ derivedLeadStatus: status }),
    selectReusableOperationalJobCandidate: () => null, normalizeLeadCity: () => null,
    sanitizeLeadBusinessTypeLabel: () => null, isEndeavorInboxDemo: () => demo,
    resolveLeadLocationLabel: () => null, resolveDirectionsAddress: () => null,
    resolveContractorWorkflow: () => ({ nextAction: {} }), resolveContractorWorkflowActionTarget: () => ({}),
    getRequestTranslator: async () => String, getRequestLocale: async () => "en",
    endeavorDemoLeadName: () => "Fixture", canManageAnyOrgJobs: () => false,
  };
  const exports = {};
  runInNewContext(code, { exports, require: () => common, Date });
  await exports.default({ params: { jobId: lead.id }, searchParams: { mobile: mobile ? "1" : "0" } });
  return { link: nodes.find(node => node.href?.startsWith("/app/inbox?")), nodes };
}

test("a new lead without a number or history can set a reminder from Details", async () => {
  for (const mobile of [true, false]) {
    const { link } = await renderLead({ mobile });
    assert.equal(link.children, "Set follow-up");
    assert.equal(link.href, "/app/inbox?leadId=lead%261&context=edit&orgId=workspace" + (mobile ? "&mobile=1" : ""));
  }
});

test("Details renders an existing reminder in workspace time and offers editing only when eligible", async () => {
  const due = new Date("2026-12-20T16:00:00Z");
  const { link, nodes } = await renderLead({ due });
  assert.equal(link.children, "Edit follow-up");
  assert.ok(nodes.some(node => node.type === "dd" && node.children?.[0]?.includes?.("11:00 AM")));
  for (const input of [{ readOnly: true }, { demo: true }, { booked: true },
    { status: "DNC" }, { status: "BOOKED" }, { status: "NOT_INTERESTED" }]) {
    assert.equal((await renderLead({ ...input, due })).link, undefined);
  }
});
