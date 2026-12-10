import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

function load(file, mocks) {
  const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  });
  assert.equal(diagnostics.length, 0, file);
  const exports = {};
  runInNewContext(outputText, {
    exports,
    URLSearchParams,
    require(id) {
      if (id in mocks) return mocks[id];
      throw Error(`Unexpected import: ${id}`);
    },
  }, { filename: file });
  return exports;
}

const jsx = (tag, props) => typeof tag === "function" ? tag(props) : ({ tag, ...props });
const runtime = { jsx, jsxs: jsx };
const actions = {
  startContractProject: async () => {},
  saveContractProject: async () => {},
  saveBuyerProjectCustomerUpdate: async () => {},
};
const controls = load("app/app/builder/project-controls.tsx", {
  "react/jsx-runtime": runtime,
  "@/components/forms/pending-submit-button": { default: "pending-submit" },
  "@/lib/contract-projects": {
    contractProjectStatusOptions: ["DRAFT", "COMPLETE"],
    changeOrderStatusOptions: ["NONE", "APPROVED"],
    paymentMilestoneStatusOptions: ["DEPOSIT_PENDING", "PAID_IN_FULL"],
    formatContractProjectStatusLabel: (value) => value,
    formatChangeOrderStatusLabel: (value) => value,
    formatPaymentMilestoneStatusLabel: (value) => value,
  },
  "./actions": actions,
  "./project-controls.module.css": { default: {} },
}).default;
const pages = load("app/app/builder/buyer-update-pages.ts", {
  "./dealer-queues": load("app/app/builder/dealer-queues.ts", {}),
});

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree || typeof tree !== "object") return [];
  return [tree, ...nodes(tree.children)];
}

function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(" ");
  if (tree && typeof tree === "object") return text(tree.children);
  return typeof tree === "string" || typeof tree === "number" ? String(tree) : "";
}

function fixture(changes = {}) {
  return {
    id: "older-project-25",
    orgId: "endeavor-test",
    projectName: "Older buyer project",
    buyerName: "Example Buyer",
    currentStage: "MOVE_IN",
    journeyCompletedAt: new Date("2025-10-01"),
    updatedAt: new Date("2025-10-01"),
    selectedHomeTitle: "Example home",
    financingStatus: "Lender review",
    budgetRange: "$200,000",
    landStatus: "Site confirmed",
    timeline: "Spring",
    buyerNextStep: "Confirm walkthrough time",
    publicNotes: "Final inspection booked",
    lead: { id: "inquiry-25", orgId: "endeavor-test", deletedAt: null, notes: "Original request" },
    customer: null,
    contractProject: null,
    ...changes,
  };
}

function contract(changes = {}) {
  return {
    id: "older-contract-25", orgId: "endeavor-test", contractStatus: "COMPLETE",
    changeOrderStatus: "APPROVED", paymentStatus: "PAID_IN_FULL",
    contractDocumentUrl: "https://example.invalid/contract.pdf",
    contractDocumentLabel: "Signed agreement", depositDueCents: 512550,
    ...changes,
  };
}

async function render(project, query = {}) {
  const queries = [];
  const route = load("app/app/builder/projects/[projectId]/page.tsx", {
    "react/jsx-runtime": runtime,
    "@/lib/endeavor-demo": { endeavorDemoProjectName: (_org, value) => value.projectName },
    "next/link": { default: "a" },
    "next/navigation": { notFound: () => { throw Error("not found"); } },
    "@/components/buyer-journey-form": { default: "journey-form" },
    "@/lib/buyer-projects": {
      buildBuyerProjectMilestones: () => [{ key: "MOVE_IN", label: "Move in", state: "complete" }],
      formatBuyerProjectStageLabel: value => value,
    },
    "@/lib/prisma": { prisma: {
      buyerProject: {
        findUnique: async ({ where }) => {
          assert.equal(where.id, project.id);
          return { orgId: project.orgId, org: { portalVertical: "HOMEBUILDER" } };
        },
        findFirst: async (query) => {
          queries.push(query);
          assert.equal(query.where.id, project.id);
          assert.equal(query.where.orgId, project.orgId);
          assert.equal(query.include.contractProject.select.orgId, true);
          assert.equal(query.include.lead.select.deletedAt, true);
          return project;
        },
      },
      buyerJourneyUpdate: { count: async () => 0, findMany: async () => [] },
    } },
    "@/lib/buyer-journey-video": { useDatabaseJourneyVideo: () => false },
    "../../../_lib/portal-scope": {
      requireAppOrgActor: async () => ({ orgId: project.orgId, internalUser: false, calendarAccessRole: "OWNER" }),
      withOrgQuery: path => path,
    },
    "../../buyer-project-tracking-link-button": { default: "tracking-button" },
    "../../project-controls": { default: controls },
    "../../buyer-update-pages": pages,
  });
  const tree = await route.default({ params: Promise.resolve({ projectId: project.id }), searchParams: Promise.resolve(query) });
  return { tree, queries, all: nodes(tree) };
}

test("a buyer outside the dashboard preview can start a contract from its own project", async () => {
  const project = fixture();
  const { tree, all, queries } = await render(project);
  const form = all.find(node => node.tag === "form" && node.action === actions.startContractProject);
  assert.ok(form, "project detail must provide the contract action without a recent-project list");
  const inputs = Object.fromEntries(nodes(form).filter(node => node.tag === "input").map(node => [node.name, node.value]));
  assert.deepEqual(inputs, { orgId: project.orgId, buyerProjectId: project.id, returnTo: `/app/builder/projects/${project.id}` });
  assert.equal(queries.length, 1);
  assert.equal(queries[0].take, undefined);
  assert.ok(all.some(node => node.tag === "a" && node.href === "/app/jobs/inquiry-25"));
  assert.match(text(tree), /Example home/);
  assert.match(text(tree), /Lender review/);
});

test("older and completed contracts remain editable with their saved details", async () => {
  const project = fixture({ contractProject: contract() });
  const { all } = await render(project);
  const form = all.find(node => node.tag === "form" && node.action === actions.saveContractProject);
  assert.ok(form);
  const fields = Object.fromEntries(nodes(form).filter(node => ["input", "select"].includes(node.tag)).map(node => [node.name, node.value ?? node.defaultValue]));
  assert.equal(fields.contractProjectId, "older-contract-25");
  assert.equal(fields.returnTo, "/app/builder/projects/older-project-25");
  assert.equal(fields.contractStatus, "COMPLETE");
  assert.equal(fields.paymentStatus, "PAID_IN_FULL");
  assert.equal(fields.depositDueDollars, "5125.5");
  assert.equal(fields.contractDocumentUrl, "https://example.invalid/contract.pdf");
  assert.ok(!all.some(node => node.tag === "form" && node.action === actions.startContractProject));
  const update = all.find(node => node.tag === "form" && node.action === actions.saveBuyerProjectCustomerUpdate);
  assert.equal(nodes(update).find(node => node.name === "buyerNextStep").defaultValue, "Confirm walkthrough time");
});

test("foreign contracts and deleted or foreign lead links are not exposed on a project", async () => {
  for (const lead of [
    { id: "private-lead", orgId: "another-org", deletedAt: null, notes: "Private notes" },
    { id: "deleted-lead", orgId: "endeavor-test", deletedAt: new Date(), notes: "Deleted notes" },
  ]) {
    const { tree, all } = await render(fixture({ lead, contractProject: contract({ orgId: "another-org" }) }));
    assert.ok(!all.some(node => node.tag === "a" && String(node.href).startsWith("/app/jobs/")));
    assert.ok(!all.some(node => node.tag === "form" && [actions.saveContractProject, actions.startContractProject].includes(node.action)));
    assert.ok(!all.some(node => node.href === "https://example.invalid/contract.pdf"));
    assert.doesNotMatch(text(tree), /Private notes|Deleted notes|Signed agreement/);
  }
});

test("project saves and validation failures have accessible, recognized feedback", async () => {
  const success = await render(fixture(), { saved: "customer-update" });
  assert.ok(success.all.some(node => node.role === "status" && text(node).includes("Customer update saved")));
  const failure = await render(fixture({ contractProject: contract() }), { error: "contract-save" });
  assert.ok(failure.all.some(node => node.role === "alert" && text(node).includes("Check the document link and deposit amount")));
  assert.ok(failure.all.some(node => node.tag === "details" && node.open === true));
  const unknown = await render(fixture(), { error: "Untrusted error text", saved: ["contract"] });
  assert.doesNotMatch(text(unknown.tree), /Untrusted error text|Contract details saved/);
});
