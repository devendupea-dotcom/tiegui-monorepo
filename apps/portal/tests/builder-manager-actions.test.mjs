import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";
import ts from "typescript";

const code = new Map();
function compile(path) {
  if (!code.has(path)) {
    const result = ts.transpileModule(
      readFileSync(new URL(`../${path}`, import.meta.url), "utf8"),
      { fileName: path, reportDiagnostics: true, compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      } },
    );
    assert.equal(result.diagnostics.length, 0, path);
    code.set(path, result.outputText);
  }
  return code.get(path);
}

const actionNames = [
  "startContractProject", "saveContractProject", "saveBuyerProjectCustomerUpdate",
];
const projectId = "buyer-a";
const detailPath = `/app/builder/projects/${projectId}`;
const plain = (value) => JSON.parse(JSON.stringify(value));

function form(overrides = {}) {
  const result = new FormData();
  for (const [key, value] of Object.entries({
    orgId: "org-a", buyerProjectId: projectId, contractProjectId: "contract-a",
    contractStatus: "SIGNED", changeOrderStatus: "NONE", paymentStatus: "DEPOSIT_PENDING",
    contractDocumentUrl: "https://example.invalid/contract", contractDocumentLabel: "Contract",
    depositDueDollars: "2000", buyerNextStep: "Review the site plan", publicNotes: "Delivery is being scheduled.",
    ...overrides,
  })) result.set(key, value);
  return result;
}

function harness({ role = "OWNER", internal = false, authenticated = true,
  memberships = null, vertical = "HOMEBUILDER", invalidContractLink = false, failMutation = false,
} = {}) {
  const privateReads = [];
  const mutations = [];
  const refreshed = [];
  const organizations = new Map(["org-a", "org-b"].map((id) => [id, {
    id, name: id, portalVertical: vertical, website: "", phone: "", email: "",
    onboardingCompletedAt: new Date(), onboardingSkippedAt: null,
  }]));
  const user = {
    id: "manager-a", role: internal ? "INTERNAL" : "CLIENT", orgId: "org-a",
    organizationMemberships: (memberships || [{ organizationId: "org-a", role }])
      .map((membership) => ({ ...membership, organization: { agencyId: null } })),
    agencyMemberships: [],
  };
  const read = (name, result) => async (query) => {
    privateReads.push([name, plain(query.where)]);
    return result;
  };
  const prisma = {
    user: { findUnique: async () => user },
    organization: {
      findUnique: async ({ where }) => organizations.get(where.id),
      findMany: async () => [...organizations.values()],
    },
    job: { count: read("job.count", 0) },
    jobTrackingLink: { count: read("jobTrackingLink.count", 0) },
    estimate: { count: read("estimate.count", 0) },
    buyerProject: {
      count: read("buyerProject.count", 0),
      findMany: read("buyerProject.findMany", []),
      findFirst: async ({ where }) => {
        privateReads.push(["buyerProject.findFirst", plain(where)]);
        return where.id === projectId && where.orgId === "org-a"
          ? { id: projectId, contractProject: invalidContractLink ? { orgId: "org-b" } : null }
          : null;
      },
      updateMany: async ({ where, data }) => {
        if (where.id !== projectId || where.orgId !== "org-a") return { count: 0 };
        mutations.push(["customer-update", plain({ where, data })]);
        return { count: 1 };
      },
    },
    contractProject: {
      count: read("contractProject.count", 0),
      findMany: read("contractProject.findMany", []),
      findFirst: async ({ where }) => {
        privateReads.push(["contractProject.findFirst", plain(where)]);
        return where.id === "contract-a" && where.orgId === "org-a"
          ? { id: "contract-a", buyerProjectId: projectId,
              buyerProject: { orgId: invalidContractLink ? "org-b" : "org-a" } }
          : null;
      },
    },
  };
  const modules = {};
  const load = (path) => {
    const exports = {};
    runInNewContext(compile(path), {
      exports, URLSearchParams, Date, Intl, process: { env: { ENDEAVOR_ORG_ID: "org-a" } },
      require: (id) => {
        if (!(id in modules)) throw Error(`Unexpected import ${id} in ${path}`);
        return modules[id];
      },
    }, { filename: path });
    return exports;
  };
  const jsx = (tag, props) => ({ tag, ...props });
  const redirect = (destination) => { throw Object.assign(Error("redirect"), { destination }); };
  Object.assign(modules, {
    "server-only": {},
    "next-auth": { getServerSession: async () => authenticated ? { user: { id: user.id } } : null },
    "@/lib/auth": {}, "@/lib/prisma": { prisma },
    "@/lib/session": { isInternalRole: (value) => value === "INTERNAL" },
    "@/lib/job-worker-scope": {},
    "next/navigation": { redirect, notFound: () => { throw Object.assign(Error("not found"), { status: 404 }); } },
    "next/cache": { revalidatePath: (path) => refreshed.push(path) },
    "next/link": { default: "a" }, "react/jsx-runtime": { jsx, jsxs: jsx },
    "@/lib/endeavor-demo": {},
    "@/lib/env": { normalizeEnvValue: (value) => value || null },
    "@/lib/buyer-projects": {},
    "./endeavor-desk": { default: "desk" },
    "./endeavor-desk.module.css": { default: {} },
    "./buyer-project-tracking-link-button": { default: "tracking-button" },
  });
  modules["@/lib/app-api-error"] = load("lib/app-api-error.ts");
  modules["@/lib/app-api-org-access"] = load("lib/app-api-org-access.ts");
  modules["@/lib/app-api-permissions"] = load("lib/app-api-permissions.ts");
  modules["../_lib/portal-scope"] = load("app/app/_lib/portal-scope.ts");
  modules["./builder-manager"] = load("app/app/builder/builder-manager.ts");
  const { AppApiError } = modules["@/lib/app-api-error"];
  const mutate = (name) => async (input) => {
    if (failMutation) throw new AppApiError("Invalid contract details", 400);
    mutations.push([name, plain(input)]);
    return { contractProjectId: "contract-a" };
  };
  modules["@/lib/contract-projects"] = {
    createContractProjectFromBuyerProject: mutate("start"), updateContractProject: mutate("save"),
    contractProjectStatusOptions: [], changeOrderStatusOptions: [], paymentMilestoneStatusOptions: [],
  };
  const actions = load("app/app/builder/actions.ts");
  modules["./actions"] = actions;
  const page = load("app/app/builder/page.tsx").default;
  return { actions, page, privateReads, mutations, refreshed, AppApiError };
}

for (const role of ["WORKER", "READ_ONLY"]) {
  test(`${role} cannot read builder records or call any builder mutation directly`, async () => {
    const h = harness({ role });
    await assert.rejects(h.page({ searchParams: Promise.resolve({ orgId: "org-a" }) }), { status: 404 });
    for (const name of actionNames) await assert.rejects(h.actions[name](form()), { status: 403 });
    assert.deepEqual(h.privateReads, []);
    assert.deepEqual(h.mutations, []);
    assert.deepEqual(h.refreshed, []);
  });
}

for (const [role, internal] of [["OWNER", false], ["ADMIN", false], ["READ_ONLY", true]]) {
  test(`${internal ? "internal staff" : role} can read and update the authorized builder workspace`, async () => {
    const h = harness({ role, internal });
    const result = await h.page({ searchParams: Promise.resolve({ orgId: "org-a" }) });
    assert.ok(result);
    assert.ok(h.privateReads.length > 0);
    assert.ok(h.privateReads.every(([, where]) => where.orgId === "org-a"));
    for (const name of actionNames) await h.actions[name](form());
    assert.equal(h.mutations.length, 3);
    assert.equal(h.mutations[0][1].orgId, "org-a");
    assert.equal(h.mutations[1][1].orgId, "org-a");
    assert.equal(h.mutations[2][1].where.orgId, "org-a");
    assert.deepEqual(h.refreshed, Array(3).fill(["/app/builder", "/app/builder/workboard", detailPath]).flat());
  });
}

test("forged workspace scope and a lesser role in another workspace never reach buyer data", async () => {
  for (const memberships of [null, [
    { organizationId: "org-a", role: "OWNER" },
    { organizationId: "org-b", role: "WORKER" },
  ]]) {
    const h = harness({ memberships });
    await assert.rejects(h.page({ searchParams: Promise.resolve({ orgId: "org-b" }) }));
    for (const name of actionNames) await assert.rejects(h.actions[name](form({ orgId: "org-b" })));
    assert.deepEqual(h.privateReads, []);
    assert.deepEqual(h.mutations, []);
  }
});

test("unauthenticated requests and non-builder workspaces cannot use builder actions", async () => {
  for (const options of [{ authenticated: false }, { vertical: "SERVICE" }]) {
    const h = harness(options);
    await assert.rejects(h.page({ searchParams: Promise.resolve({ orgId: "org-a" }) }));
    for (const name of actionNames) await assert.rejects(h.actions[name](form()));
    assert.deepEqual(h.privateReads, []);
    assert.deepEqual(h.mutations, []);
  }
});

test("contract actions refuse a foreign project and inconsistent cross-workspace contract links", async () => {
  const foreign = harness();
  await assert.rejects(foreign.actions.startContractProject(form({ buyerProjectId: "foreign-buyer" })), { status: 404 });
  await assert.rejects(foreign.actions.saveContractProject(form({ contractProjectId: "foreign-contract" })), { status: 404 });
  await assert.rejects(foreign.actions.saveBuyerProjectCustomerUpdate(form({ buyerProjectId: "foreign-buyer" })), { status: 404 });
  assert.deepEqual(foreign.mutations, []);
  const invalid = harness({ invalidContractLink: true });
  await assert.rejects(invalid.actions.startContractProject(form()), { status: 404 });
  await assert.rejects(invalid.actions.saveContractProject(form()), { status: 404 });
  assert.deepEqual(invalid.mutations, []);
});

test("detail saves redirect only to the verified project with scope and explicit feedback", async () => {
  for (const [name, saved] of actionNames.map((name, index) => [name, ["contract-started", "contract", "customer-update"][index]])) {
    const h = harness({ internal: true });
    await assert.rejects(h.actions[name](form({ returnTo: detailPath, buyerProjectId: projectId })), {
      destination: `${detailPath}?saved=${saved}&orgId=org-a`,
    });
    assert.equal(h.mutations.length, 1);
  }
  for (const returnTo of ["https://example.invalid", "//example.invalid", "/app/builder/projects/foreign-buyer"]) {
    const h = harness();
    await h.actions.saveContractProject(form({ returnTo }));
    assert.equal(h.mutations.length, 1);
  }
});

test("validation failures give detail feedback and never report a successful save", async () => {
  const h = harness({ failMutation: true });
  await assert.rejects(h.actions.saveContractProject(form({ returnTo: detailPath })), {
    destination: `${detailPath}?error=contract-save`,
  });
  await assert.rejects(h.actions.saveBuyerProjectCustomerUpdate(form({ returnTo: detailPath, buyerNextStep: "x".repeat(701) })), {
    destination: `${detailPath}?error=customer-update`,
  });
  assert.deepEqual(h.mutations, []);
  assert.deepEqual(h.refreshed, []);
});
