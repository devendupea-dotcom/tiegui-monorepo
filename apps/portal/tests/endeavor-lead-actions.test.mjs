import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { endeavorLeadCallHref, endeavorLeadNextAction } from "../lib/endeavor-lead-actions.ts";

const messages = "/app/jobs/fixture?tab=messages&orgId=endeavor";
const project = "/app/builder/projects/fixture?orgId=endeavor";

test("Endeavor lead details prioritize replying, then the home project, not an estimate", () => {
  for (const stage of ["reply_needed", "follow_up_overdue"]) {
    assert.deepEqual(endeavorLeadNextAction(stage, { messages, project }), { kind: "messages", href: messages });
  }
  for (const stage of ["lead_active", "estimate_needed", "estimate_draft", "estimate_revision", "ready_to_schedule", "waiting_on_approval"]) {
    assert.deepEqual(endeavorLeadNextAction(stage, { messages, project }), { kind: "project", href: project });
    assert.deepEqual(endeavorLeadNextAction(stage, { messages, project: null }), { kind: "messages", href: messages });
  }
});

test("Call is offered only when a dialable number is present", () => {
  assert.equal(endeavorLeadCallHref("+12025550100"), "tel:+12025550100");
  for (const phone of ["", null, "unknown", "+1202", "javascript:alert(1)"]) assert.equal(endeavorLeadCallHref(phone), null);
});

test("Endeavor quick actions are scoped by organization in staff and preview, preserving other companies' workflow", () => {
  const queue = readFileSync(new URL("../app/app/jobs/page.tsx", import.meta.url), "utf8");
  const detail = readFileSync(new URL("../app/app/jobs/[jobId]/page.tsx", import.meta.url), "utf8");
  assert.match(queue, /const endeavorInquiry = isEndeavorPortal\(scope.orgId\)/);
  assert.match(queue, /nextAction: \{ kind: "open_lead" as const, label: t\("endeavor.inquiry.viewDetails"\) \},\s*\} : resolvedWorkflow/);
  assert.match(queue, /href=\{job.overviewHref\}[\s\S]*href=\{leadDetailHref\(job.id, "messages"\)\}/);
  assert.match(detail, /canOpenHomeProject = viewer.internalUser \|\| \["OWNER", "ADMIN"\].includes\(viewer.calendarAccessRole\)/);
  assert.match(detail, /endeavorInquiry && canOpenHomeProject && lead.buyerProject\?\.orgId === scope.orgId/);
});
