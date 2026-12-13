import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(
  readFileSync(new URL("../app/api/public/website-leads/route.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

// Run the real POST handler; all database/auth/provider boundaries are local fakes.
function harness({ project = null, repeat = true, repeatOverrides = {}, leadStatus = "NEW", vertical = "HOMEBUILDER", replay = false } = {}) {
  const calls = { createProject: [], projectReads: [], receiptUpdates: [], leadCreates: [], leadUpdates: [], notes: [], rolledBack: false };
  const customer = { id: "customer-1", name: "Avery Buyer", email: "avery@example.invalid" };
  const payload = { name: customer.name, email: customer.email, phoneE164: "+12535550123", reason: "Manufactured home", message: "I have selected a home.", attribution: {}, smsOptIn: false };
  const receipt = replay ? { requestHash: "request-hash", createdLeadId: "lead-1", createdCustomerId: customer.id, createdBuyerProjectId: "project-1" } : null;
  const db = {
    websiteLeadSource: {
      findUnique: async () => ({ id: "source-1", orgId: "endeavor", active: true, encryptedSecret: "encrypted", hashedSecret: "secret-hash", allowedOrigin: null, rateLimitKey: null, org: { portalVertical: vertical } }),
      update: async () => ({}),
    },
    websiteLeadSubmissionReceipt: {
      findUnique: async () => receipt,
      create: async () => ({ id: "receipt-1" }),
      update: async (input) => { calls.receiptUpdates.push(input); return {}; },
    },
    customer: { findFirst: async () => customer, update: async () => customer },
    lead: {
      create: async (input) => { calls.leadCreates.push(input); return { id: "lead-1" }; },
      updateMany: async (input) => { calls.leadUpdates.push(input); return { count: 1 }; },
    },
    leadNote: { create: async (input) => { calls.notes.push(input); return {}; } },
    buyerProject: { findUnique: async (input) => { calls.projectReads.push(input); return project; } },
  };
  db.$transaction = async (run) => {
    try { return await run(db); }
    catch (error) { calls.rolledBack = true; throw error; }
  };
  const modules = {
    "@prisma/client": { Prisma: { PrismaClientKnownRequestError: class extends Error {} } },
    "next/server": { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } },
    "@/lib/auth-rate-limit": { getClientIpFromHeaders: () => "127.0.0.1" },
    "@/lib/prisma": { prisma: db },
    "@/lib/rate-limit": { checkSlidingWindowLimit: async () => ({ ok: true }) },
    "@/lib/integrations/crypto": { decryptIntegrationToken: () => "secret" },
    "@/lib/sms-consent": { recordManualSmsConsentChange: async () => { throw new Error("This fixture has no SMS opt-in."); } },
    "@/lib/website-intake-dedupe": {
      lockInboundLeadPhone: async () => {},
      findRecentWebsiteIntakeLead: async () => repeat ? { lead: { id: "lead-1", customerId: customer.id, status: leadStatus }, sameNamedContact: true, conflict: false, incomingIsSeed: false, ...repeatOverrides } : null,
    },
    "@/lib/buyer-projects": {
      createBuyerProjectForWebsiteLead: async (input) => {
        calls.createProject.push(input);
        return { buyerProjectId: "project-new", projectTrackingUrl: "https://portal.example.invalid/buyer-project/new-private-token" };
      },
    },
    "@/lib/public-website-leads": {
      WEBSITE_LEAD_MAX_BODY_BYTES: 65536,
      hashWebsiteLeadRequestBody: () => "request-hash",
      hashWebsiteLeadSourceSecret: () => "secret-hash",
      parseWebsiteLeadAuthHeaders: () => ({ ok: true, value: { sourceId: "source-1", timestamp: "now", signature: "signature", idempotencyKey: "submission-1" } }),
      parseWebsiteLeadTimestamp: () => ({ ok: true }),
      validateWebsiteLeadOrigin: () => ({ ok: true }),
      verifyWebsiteLeadSignature: () => true,
      normalizeWebsiteLeadPayload: () => ({ ok: true, value: payload }),
      classifyWebsiteLeadReceiptReplay: (value) => value ? "duplicate" : "new",
    },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports, Date, Buffer, URL,
    require: (name) => {
      assert.ok(Object.hasOwn(modules, name), `Unexpected module: ${name}`);
      return modules[name];
    },
  });
  return {
    calls,
    run: () => exports.POST({ headers: new Headers(), url: "https://portal.example.invalid/api/public/website-leads", text: async () => JSON.stringify(payload) }),
  };
}

test("a same-contact website inquiry completes the handoff from an existing SMS or manual lead", async () => {
  const h = harness();
  const result = await h.run();
  assert.equal(result.status, 200);
  assert.equal(result.body.leadId, "lead-1");
  assert.equal(result.body.matchedExistingLead, true);
  assert.equal(result.body.buyerProjectId, "project-new");
  assert.match(result.body.projectTrackingUrl, /buyer-project\/new-private-token$/);
  assert.equal(h.calls.leadCreates.length, 0);
  assert.equal(h.calls.createProject.length, 1);
  assert.equal(h.calls.createProject[0].orgId, "endeavor");
  assert.equal(h.calls.createProject[0].leadId, "lead-1");
  assert.equal(h.calls.receiptUpdates[0].data.createdBuyerProjectId, "project-new");
});

test("a repeat returns the existing project without resetting progress, notes, or private links", async () => {
  const project = { id: "project-1", orgId: "endeavor", customerId: "customer-1", currentStage: "SETUP_FINISH", publicNotes: "Walkthrough booked", shareLinks: ["existing-private-link"] };
  const before = structuredClone(project);
  const h = harness({ project });
  const result = await h.run();
  assert.equal(result.status, 200);
  assert.equal(result.body.buyerProjectId, "project-1");
  assert.equal(result.body.projectTrackingUrl, undefined);
  assert.equal(h.calls.createProject.length, 0);
  assert.equal(h.calls.notes.length, 1);
  assert.equal(h.calls.receiptUpdates[0].data.createdBuyerProjectId, "project-1");
  assert.deepEqual(project, before);
});

test("a project without an optional customer link remains attached to its existing lead", async () => {
  const h = harness({ project: { id: "project-1", orgId: "endeavor", customerId: null } });
  const result = await h.run();
  assert.equal(result.body.buyerProjectId, "project-1");
  assert.equal(h.calls.createProject.length, 0);
});

test("a DNC or spam-blocked repeat cannot open a new buyer project or private link", async () => {
  const h = harness({ leadStatus: "DNC" });
  const result = await h.run();
  assert.equal(result.status, 200);
  assert.equal(result.body.matchedExistingLead, true);
  assert.equal(result.body.buyerProjectId, undefined);
  assert.equal(result.body.projectTrackingUrl, undefined);
  assert.equal(h.calls.createProject.length, 0);
  assert.equal(h.calls.leadCreates.length, 0);
  assert.equal(h.calls.notes.length, 1);
  assert.equal(h.calls.receiptUpdates[0].data.createdBuyerProjectId, null);
  assert.ok(h.calls.leadUpdates.every(({ data }) => !Object.hasOwn(data, "status")));
});

test("a DNC repeat preserves its existing project and links without minting a token", async () => {
  const project = { id: "project-1", orgId: "endeavor", customerId: "customer-1", currentStage: "MOVE_IN", shareLinks: ["existing-private-link"] };
  const before = structuredClone(project);
  const h = harness({ project, leadStatus: "DNC" });
  const result = await h.run();
  assert.equal(result.status, 200);
  assert.equal(result.body.buyerProjectId, "project-1");
  assert.equal(result.body.projectTrackingUrl, undefined);
  assert.equal(h.calls.createProject.length, 0);
  assert.deepEqual(project, before);
});

for (const leadStatus of ["NEW", "INTERESTED", "BOOKED"]) {
  test(`a genuine ${leadStatus} repeat can complete its project handoff without changing lead status`, async () => {
    const h = harness({ leadStatus });
    const result = await h.run();
    assert.equal(result.status, 200);
    assert.equal(result.body.buyerProjectId, "project-new");
    assert.equal(h.calls.createProject.length, 1);
    assert.equal(h.calls.leadCreates.length, 0);
    assert.ok(h.calls.leadUpdates.every(({ data }) => !Object.hasOwn(data, "status")));
  });
}

test("website deduplication carries the stored lead status into the handoff decision", async () => {
  const dedupeSource = ts.transpileModule(
    readFileSync(new URL("../lib/website-intake-dedupe.ts", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const exports = {};
  vm.runInNewContext(dedupeSource, { exports, Date, require: () => ({ hasLeadSeedSignal: () => false }) });
  const stored = { id: "lead-1", status: "DNC", contactName: "Avery Buyer", businessType: "Manufactured home" };
  const tx = { lead: { findMany: async ({ select }) => [
    Object.fromEntries(Object.keys(select).map(key => [key, stored[key]])),
  ] } };
  const result = await exports.findRecentWebsiteIntakeLead(tx, {
    orgId: "endeavor", phoneE164: "+12535550123", at: new Date(), name: "Avery Buyer", reason: "Manufactured home",
  });
  assert.equal(result.lead.status, "DNC");
  assert.equal(result.sameNamedContact, true);
});

for (const [name, repeatOverrides] of [
  ["different contact", { sameNamedContact: false }],
  ["conflicting inquiry", { conflict: true }],
  ["test or seed submission", { incomingIsSeed: true }],
]) {
  test(`${name} stays in the review note without linking a buyer project`, async () => {
    const h = harness({ repeatOverrides });
    const result = await h.run();
    assert.equal(result.status, 200);
    assert.equal(result.body.buyerProjectId, undefined);
    assert.equal(h.calls.projectReads.length, 0);
    assert.equal(h.calls.createProject.length, 0);
    assert.equal(h.calls.notes.length, 1);
  });
}

for (const project of [
  { id: "foreign-project", orgId: "another-builder", customerId: "customer-1" },
  { id: "other-customer-project", orgId: "endeavor", customerId: "customer-2" },
]) {
  test(`an inconsistent project relation (${project.id}) is never returned or overwritten`, async () => {
    const h = harness({ project });
    const result = await h.run();
    assert.equal(result.status, 409);
    assert.equal(result.body.error, "Buyer project could not be linked. Please contact support.");
    assert.equal(result.body.buyerProjectId, undefined);
    assert.equal(h.calls.createProject.length, 0);
    assert.equal(h.calls.receiptUpdates.length, 0);
    assert.equal(h.calls.rolledBack, true);
  });
}

test("a fresh builder inquiry still creates its lead and buyer project", async () => {
  const h = harness({ repeat: false });
  const result = await h.run();
  assert.equal(result.status, 201);
  assert.equal(h.calls.leadCreates.length, 1);
  assert.equal(h.calls.createProject.length, 1);
  assert.equal(result.body.buyerProjectId, "project-new");
});

test("contractor inquiries do not create builder projects", async () => {
  const h = harness({ vertical: "CONTRACTOR" });
  const result = await h.run();
  assert.equal(result.status, 200);
  assert.equal(h.calls.projectReads.length, 0);
  assert.equal(h.calls.createProject.length, 0);
  assert.equal(result.body.buyerProjectId, undefined);
});

test("idempotent retries reuse the recorded project and do not repeat the handoff", async () => {
  const h = harness({ replay: true });
  const result = await h.run();
  assert.equal(result.status, 200);
  assert.equal(result.body.duplicate, true);
  assert.equal(result.body.buyerProjectId, "project-1");
  assert.equal(h.calls.projectReads.length, 0);
  assert.equal(h.calls.createProject.length, 0);
  assert.equal(h.calls.receiptUpdates.length, 0);
  assert.equal(h.calls.notes.length, 0);
});
