import assert from "node:assert/strict";
import test from "node:test";
import { contactMethod, currentStaffStep, handoffMembers } from "../lib/staff-contact.ts";

test("an active workboard edit, including clearing a step, wins over the contact snapshot", () => {
  const latest = { nextInstruction: "Send plans" };
  assert.equal(currentStaffStep({ internalNextStep: "Call Friday", journeyCompletedAt: null }, latest), "Call Friday");
  assert.equal(currentStaffStep({ internalNextStep: null, journeyCompletedAt: null }, latest), null);
  assert.equal(currentStaffStep(null, latest), "Send plans");
  assert.equal(currentStaffStep(null, undefined), null);
});

test("manual outreach is limited to the three staff channels", () => {
  for (const method of ["phone", "text", "email"]) assert.equal(contactMethod(method), method);
  for (const invalid of [null, "sent", {}, ""]) assert.equal(contactMethod(invalid), null);
});

test("handoff recipients are active staff in the requested workspace with workboard access", () => {
  assert.deepEqual(handoffMembers("workspace"), {
    organizationId: "workspace", status: "ACTIVE", role: { in: ["OWNER", "ADMIN"] },
    user: { role: "CLIENT" },
  });
});
