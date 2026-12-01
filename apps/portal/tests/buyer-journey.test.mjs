import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(
  readFileSync(new URL("../lib/buyer-journey.ts", import.meta.url), "utf8"),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;

const buyerId = "00000000-0000-4000-8000-000000000001";
const staffId = "00000000-0000-4000-8000-000000000002";
const otherId = "00000000-0000-4000-8000-000000000003";
const stages = [
  "COMPARE_HOMES",
  "FINANCING_BUDGET",
  "LAND_FEASIBILITY",
  "ORDER_DELIVERY",
  "SETUP_FINISH",
  "MOVE_IN",
];

function harness() {
  const project = {
    id: "project-1",
    orgId: "org-1",
    currentStage: "FINANCING_BUDGET",
    journeyCompletedAt: null,
    financingStatus: "Pending",
    email: "buyer@example.invalid",
    org: { name: "Sample Builder" },
  };
  const rows = new Map();
  const mails = [];
  const storageCalls = [];
  class AppApiError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  const match = (row, where) =>
    row &&
    Object.entries(where).every(([key, value]) =>
      value?.in ? value.in.includes(row[key]) : row[key] === value,
    );
  const prisma = {
    buyerProject: {
      findUniqueOrThrow: async () => ({ ...project }),
      updateMany: async ({ where, data }) => {
        if (!match(project, where)) return { count: 0 };
        Object.assign(project, data);
        return { count: 1 };
      },
    },
    buyerJourneyUpdate: {
      findUnique: async ({ where }) => rows.get(where.id),
      findFirst: async ({ where }) =>
        match(rows.get(where.id), where) ? rows.get(where.id) : null,
      create: async ({ data }) => {
        const row = { ...data, reviewedAt: null };
        rows.set(data.id, row);
        return row;
      },
      updateMany: async ({ where, data }) => {
        const row = rows.get(where.id);
        if (!match(row, where)) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
      update: async ({ where, data }) =>
        Object.assign(rows.get(where.id), data),
    },
    organizationMembership: {
      findMany: async ({ where }) => {
        assert.equal(where.organizationId, "org-1");
        assert.equal(where.status, "ACTIVE");
        return [
          { user: { email: "owner@example.invalid" } },
          { user: { email: "OWNER@example.invalid" } },
        ];
      },
    },
    buyerProjectShareLink: {
      create: async ({ data }) => {
        assert.equal(data.buyerProjectId, project.id);
        assert.equal(data.orgId, project.orgId);
        assert.ok(data.expiresAt instanceof Date);
        assert.equal(data.tokenHash, "test-hash");
      },
    },
    $transaction: (run) => run(prisma),
  };
  const modules = {
    "server-only": {},
    "@aws-sdk/client-s3": {},
    "@aws-sdk/s3-request-presigner": {},
    "@prisma/client": {
      BuyerProjectStage: Object.fromEntries(stages.map((key) => [key, key])),
      Prisma: { PrismaClientKnownRequestError: class extends Error {} },
    },
    "@/lib/app-api-permissions": { AppApiError },
    "@/lib/buyer-projects": {
      nextBuyerProjectStage: (stage) =>
        stages[stages.indexOf(stage) + 1] ?? null,
      createBuyerProjectShareToken: () => ({
        token: "test-token",
        tokenHash: "test-hash",
      }),
    },
    "@/lib/env": { normalizeEnvValue: (value) => value || null },
    "@/lib/mailer": {
      isEmailDeliveryConfigured: () => true,
      sendEmail: async (mail) => {
        mails.push(mail);
      },
    },
    "@/lib/prisma": { prisma },
    "@/lib/r2": { isR2Configured: () => false },
    "@/lib/urls": {
      getConfiguredBaseUrl: () => "https://portal.example.invalid",
    },
  };
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require: (name) => modules[name],
    Date,
    process: {
      env: {
        ENDEAVOR_ORG_ID: "org-1",
        ENDEAVOR_SUPABASE_URL: "https://storage.example.invalid",
        ENDEAVOR_SUPABASE_STORAGE_BUCKET: "private",
        ENDEAVOR_SUPABASE_SERVICE_ROLE_KEY: "mock-secret",
      },
    },
    fetch: async (url) => {
      storageCalls.push(url);
      if (url.endsWith("/bucket/private"))
        return Response.json({ public: false });
      if (url.includes("/upload/sign/"))
        return Response.json({
          url: "/object/upload/sign/private/test?token=upload",
        });
      if (url.includes("/object/info/"))
        return Response.json({ size: 12345, contentType: "video/mp4" });
      return Response.json({
        signedURL: "/object/sign/private/test?token=view",
      });
    },
  });
  return { api: exports, project, rows, mails, storageCalls };
}

test("buyer statements stay pending and only staff completion advances the stage", async () => {
  const { api, project, rows } = harness();
  const report = api.parseJourneyInput({
    id: buyerId,
    stage: "FINANCING_BUDGET",
    text: "My lender told me I was approved.",
  });
  const first = await api.writeJourneyUpdate({
    projectId: project.id,
    update: report,
    author: "Sample Buyer",
    kind: "BUYER",
  });
  assert.equal(first.row.reviewedAt, null);
  assert.equal(project.currentStage, "FINANCING_BUDGET");
  assert.equal(project.financingStatus, "Pending");
  assert.equal(
    (
      await api.writeJourneyUpdate({
        projectId: project.id,
        update: report,
        author: "Sample Buyer",
        kind: "BUYER",
      })
    ).created,
    false,
  );
  const accepted = {
    projectId: project.id,
    update: {
      ...report,
      id: staffId,
      text: "Staff reviewed the financing conditions.",
    },
    kind: "STAFF",
    author: "Sample Staff",
    reviewId: buyerId,
    advance: true,
  };
  await api.writeJourneyUpdate(accepted);
  assert.equal(rows.get(buyerId).reviewedBy, "Sample Staff");
  assert.equal(project.currentStage, "LAND_FEASIBILITY");
  assert.equal((await api.writeJourneyUpdate(accepted)).created, false);
  await assert.rejects(
    api.writeJourneyUpdate({
      ...accepted,
      update: { ...accepted.update, id: otherId },
    }),
    /current step changed/,
  );
});

test("notifications are project-linked, owner-scoped, and claimed once", async () => {
  const { api, project, mails } = harness();
  const report = api.parseJourneyInput({
    id: buyerId,
    stage: "FINANCING_BUDGET",
    text: "A buyer update",
  });
  const { row } = await api.writeJourneyUpdate({
    projectId: project.id,
    update: report,
    author: "Buyer",
    kind: "BUYER",
  });
  await Promise.all([
    api.notifyJourneyUpdate(project, row),
    api.notifyJourneyUpdate(project, row),
  ]);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].to, "owner@example.invalid");
  assert.match(mails[0].text, /builder\/projects\/project-1/);
  const staff = await api.writeJourneyUpdate({
    projectId: project.id,
    update: { ...report, id: staffId, text: "Progress" },
    author: "Staff",
    kind: "STAFF",
  });
  await api.notifyJourneyUpdate(project, staff.row, "staff-id");
  assert.equal(mails[1].to, "buyer@example.invalid");
  assert.match(mails[1].text, /buyer-project\/test-token/);
});

test("private video signing refuses cross-project access and only signs a published video", async () => {
  const { api, project, storageCalls } = harness();
  const { putUrl } = await api.createJourneyUpload(project, {
    id: staffId,
    type: "video/mp4",
    size: 12345,
  });
  assert.match(putUrl, /\/upload\/sign\//);
  await assert.rejects(
    api.journeyVideoUrl(project, staffId),
    /Video not found/,
  );
  const video = await api.finalizeJourneyUpload(project, staffId);
  await api.writeJourneyUpdate({
    projectId: project.id,
    update: { id: staffId, stage: "FINANCING_BUDGET", text: "Private clip" },
    author: "Staff",
    kind: "STAFF",
    video,
  });
  const before = storageCalls.length;
  await assert.rejects(
    api.journeyVideoUrl({ ...project, id: "other-project" }, staffId),
    /Video not found/,
  );
  assert.equal(storageCalls.length, before);
  assert.match(await api.journeyVideoUrl(project, staffId), /\/object\/sign\//);
});
