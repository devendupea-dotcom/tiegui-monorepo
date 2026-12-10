import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const path = "lib/contract-projects.ts";
const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  fileName: path,
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});

class AppApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

function fixture({ stage = "SETUP_FINISH", completed = false, contractStatus = "SIGNED", hasContract = true, beforeTransaction } = {}) {
  const buyer = {
    id: "buyer-a", orgId: "endeavor-a", customerId: "customer-a", leadId: "lead-a",
    selectedHomeTitle: "Cedar Home", currentStage: stage,
    journeyCompletedAt: completed ? new Date("2026-12-01T12:00:00Z") : null,
    buyerNextStep: "Keep the agreed walkthrough appointment.",
    internalNextStep: "Call the site supervisor.", publicNotes: "Buyer-approved update.",
    org: { portalVertical: "HOMEBUILDER" },
  };
  let contract = hasContract ? {
    id: "contract-a", orgId: "endeavor-a", buyerProjectId: buyer.id, contractStatus,
    contractSignedAt: null, depositPaidAt: null, activeStartedAt: null, completedAt: null,
    org: { portalVertical: "HOMEBUILDER" },
  } : null;
  const writes = [];
  const matches = (row, where) => Boolean(row) && Object.entries(where).every(([key, value]) => {
    if (value && typeof value === "object" && "in" in value) return value.in.includes(row[key]);
    return row[key] === value;
  });
  const apply = (row, data) => Object.assign(row, Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)));
  const tx = {
    contractProject: {
      upsert: async ({ where, create, update }) => {
        if (contract && !matches(contract, where)) throw new Error("Unique project ownership conflict");
        contract = contract ? apply(contract, update) : { id: "contract-a", ...create };
        writes.push("contract");
        return { ...contract };
      },
      update: async ({ where, data }) => {
        assert.ok(matches(contract, where), "contract writes must target the authorized record");
        apply(contract, data); writes.push("contract"); return { ...contract };
      },
    },
    buyerProject: {
      update: async ({ where, data }) => {
        assert.ok(matches(buyer, where)); apply(buyer, data); writes.push("buyer"); return { ...buyer };
      },
      updateMany: async ({ where, data }) => {
        if (!matches(buyer, where)) return { count: 0 };
        apply(buyer, data); writes.push("buyer"); return { count: 1 };
      },
    },
  };
  const prisma = {
    buyerProject: { findFirst: async ({ where }) => matches(buyer, where) ? { ...buyer } : null },
    contractProject: { findFirst: async ({ where }) => matches(contract, where) ? { ...contract } : null },
    $transaction: async (callback) => { beforeTransaction?.(buyer); return callback(tx); },
  };
  const exports = {};
  runInNewContext(outputText, {
    exports, URL, Date, require: (name) => {
      if (name === "server-only") return {};
      if (name === "@/lib/app-api-permissions") return { AppApiError };
      if (name === "@/lib/prisma") return { prisma };
      throw new Error(`Unexpected import ${name}`);
    },
  }, { filename: path });
  const save = (overrides = {}) => exports.updateContractProject({
    orgId: "endeavor-a", contractProjectId: "contract-a", contractStatus,
    changeOrderStatus: "NONE", paymentStatus: "DEPOSIT_PENDING",
    contractDocumentUrl: "https://example.com/contract.pdf", contractDocumentLabel: "Signed contract",
    depositDueDollars: "2,500.00", ...overrides,
  });
  const start = (overrides = {}) => exports.createContractProjectFromBuyerProject({
    orgId: "endeavor-a", buyerProjectId: buyer.id, actorId: "owner-a", ...overrides,
  });
  return { buyer, contract: () => contract, writes, save, start };
}

test("editing a contract document or deposit preserves an advanced buyer journey", async () => {
  const f = fixture({ stage: "MOVE_IN" });
  await f.save();
  assert.equal(f.buyer.currentStage, "MOVE_IN");
  assert.equal(f.buyer.buyerNextStep, "Keep the agreed walkthrough appointment.");
  assert.equal(f.buyer.internalNextStep, "Call the site supervisor.");
  assert.equal(f.contract().depositDueCents, 250000);
  assert.equal(f.contract().contractDocumentUrl, "https://example.com/contract.pdf");
  assert.deepEqual(f.writes, ["contract"]);
});

test("a real contract transition advances an earlier buyer stage", async () => {
  const f = fixture({ stage: "ORDER_DELIVERY" });
  await f.save({ contractStatus: "ACTIVE" });
  assert.equal(f.buyer.currentStage, "SETUP_FINISH");
  assert.equal(f.buyer.buyerNextStep, "Keep the agreed walkthrough appointment.");
});

test("changing contract status cannot move an advanced buyer stage backward", async () => {
  const f = fixture({ stage: "MOVE_IN", contractStatus: "DRAFT" });
  await f.save({ contractStatus: "SIGNED" });
  assert.equal(f.buyer.currentStage, "MOVE_IN");
});

test("contract edits preserve a completed buyer journey", async () => {
  const f = fixture({ stage: "MOVE_IN", completed: true });
  const finishedAt = f.buyer.journeyCompletedAt;
  await f.save({ contractStatus: "ACTIVE" });
  assert.equal(f.buyer.currentStage, "MOVE_IN");
  assert.equal(f.buyer.journeyCompletedAt, finishedAt);
  assert.deepEqual(f.writes, ["contract"]);
});

test("starting a contract again does not overwrite advanced progress or customer instructions", async () => {
  const f = fixture({ stage: "SETUP_FINISH", contractStatus: "ACTIVE" });
  await f.start();
  await f.start();
  assert.equal(f.buyer.currentStage, "SETUP_FINISH");
  assert.equal(f.buyer.buyerNextStep, "Keep the agreed walkthrough appointment.");
  assert.equal(f.buyer.internalNextStep, "Call the site supervisor.");
  assert.equal(f.contract().contractStatus, "ACTIVE");
});

test("starting a new contract advances early planning without clearing customer updates", async () => {
  const f = fixture({ stage: "COMPARE_HOMES", hasContract: false });
  await f.start();
  assert.equal(f.buyer.currentStage, "ORDER_DELIVERY");
  assert.equal(f.contract().contractStatus, "DRAFT");
  assert.equal(f.buyer.publicNotes, "Buyer-approved update.");
});

test("repeated start at the contract stage preserves saved next steps", async () => {
  const f = fixture({ stage: "ORDER_DELIVERY", contractStatus: "DRAFT" });
  await f.start();
  assert.equal(f.buyer.buyerNextStep, "Keep the agreed walkthrough appointment.");
  assert.equal(f.buyer.internalNextStep, "Call the site supervisor.");
});

test("concurrent journey advancement is not overwritten by an older contract save", async () => {
  const f = fixture({ stage: "ORDER_DELIVERY", beforeTransaction: buyer => { buyer.currentStage = "MOVE_IN"; } });
  await f.save({ contractStatus: "ACTIVE" });
  assert.equal(f.buyer.currentStage, "MOVE_IN");
});

test("contract operations cannot update a different workspace", async () => {
  const f = fixture();
  await assert.rejects(f.save({ orgId: "another-company" }), { status: 404 });
  await assert.rejects(f.start({ orgId: "another-company" }), { status: 404 });
  assert.deepEqual(f.writes, []);
});
