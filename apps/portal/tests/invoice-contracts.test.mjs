import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as crypto from "node:crypto";
import * as contracts from "../lib/invoice-contracts.ts";

test("contracts require supplied wording or a PDF, preserve line breaks, and enforce limits", () => {
  assert.deepEqual(
    contracts.normalizeContractText({
      title: " Agreement ",
      body: " First\r\nSecond ",
    }),
    { title: "Agreement", body: "First\nSecond" },
  );
  assert.equal(
    contracts.normalizeContractText({ title: "PDF agreement", hasPdf: true })
      .body,
    "",
  );
  assert.throws(() =>
    contracts.normalizeContractText({ title: "Agreement", body: "" }),
  );
  assert.throws(() =>
    contracts.normalizeContractText({ title: "x".repeat(121), body: "Terms" }),
  );
  assert.throws(() =>
    contracts.normalizeContractText({
      title: "Agreement",
      body: "x".repeat(60001),
    }),
  );
});
test("only bounded PDF documents with a PDF header and trailer are accepted", () => {
  const pdf = Buffer.from("%PDF-1.7\nfixture\n%%EOF\n");
  assert.doesNotThrow(() =>
    contracts.validateContractPdf(
      { type: "application/pdf", size: pdf.length },
      pdf,
    ),
  );
  assert.throws(() =>
    contracts.validateContractPdf({ type: "text/html", size: pdf.length }, pdf),
  );
  assert.throws(() =>
    contracts.validateContractPdf(
      { type: "application/pdf", size: 8 },
      Buffer.from("<html/>"),
    ),
  );
  assert.throws(() =>
    contracts.validateContractPdf(
      { type: "application/pdf", size: contracts.CONTRACT_PDF_LIMIT + 1 },
      pdf,
    ),
  );
});
test("acceptance requires a name, email, and explicit electronic-signature consent", () => {
  assert.deepEqual(
    contracts.normalizeContractSigner({
      name: " Avery Morgan ",
      email: " AVERY@Example.com ",
      consent: true,
    }),
    { name: "Avery Morgan", email: "avery@example.com" },
  );
  for (const patch of [
    { name: "" },
    { email: "wrong" },
    { consent: false },
    { consent: "true" },
  ])
    assert.throws(() =>
      contracts.normalizeContractSigner({
        name: "Avery Morgan",
        email: "avery@example.com",
        consent: true,
        ...patch,
      }),
    );
});
test("snapshot comparison survives PostgreSQL JSONB key ordering", () => {
  assert.equal(
    contracts.canonicalContractJson({
      total: "10",
      lines: [{ name: "a", total: "10" }],
    }),
    contracts.canonicalContractJson({
      lines: [{ total: "10", name: "a" }],
      total: "10",
    }),
  );
  assert.notEqual(
    contracts.canonicalContractJson({ lines: [1, 2] }),
    contracts.canonicalContractJson({ lines: [2, 1] }),
  );
});
const compiled = ts.transpileModule(
  readFileSync(
    new URL("../lib/invoice-contract-store.ts", import.meta.url),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
function harness(options = {}) {
  class AppApiError extends Error {
    constructor(message, status) {
      super(message);
      this.status = status;
    }
  }
  const decimal = (x) => ({
    toString: () => String(x),
    toFixed: (n) => Number(x).toFixed(n),
  });
  const invoice = {
    id: "invoice1",
    orgId: "org1",
    invoiceNumber: "1043",
    issueDate: new Date("2026-11-17T00:00:00Z"),
    dueDate: new Date("2026-12-01T00:00:00Z"),
    subtotal: decimal(4850),
    taxAmount: decimal(0),
    total: decimal(4850),
    customer: { name: "Avery Morgan" },
    org: { name: "Cedar & Stone", legalName: null },
    lineItems: [
      {
        description: "Patio",
        quantity: decimal(1),
        unitPrice: decimal(4850),
        lineTotal: decimal(4850),
      },
    ],
  };
  const rows = [];
  const template = {
    id: "template1",
    orgId: "org1",
    title: "Project agreement",
    body: "Original terms",
    pdfData: options.pdf ? Buffer.from("%PDF-1.7\nfixture\n%%EOF") : null,
    pdfName: options.pdf ? "agreement.pdf" : null,
  };
  const token = "a".repeat(64);
  let writes = 0;
  const db = {
    invoice: {
      findUnique: async () => invoice,
      findUniqueOrThrow: async () => invoice,
    },
    invoiceContractTemplate: {
      findFirst: async ({ where }) =>
        where.orgId === template.orgId && where.id === template.id
          ? template
          : null,
    },
    invoiceContract: {
      count: async () => rows.length,
      findUnique: async ({ where }) =>
        where.id
          ? rows.find((r) => r.id === where.id)
          : rows.find(
              (r) => r.templateId === where.invoiceId_templateId.templateId,
            ),
      findUniqueOrThrow: async ({ where }) =>
        rows.find((r) => r.id === where.id),
      findMany: async () => rows,
      create: async ({ data }) => {
        const row = {
          id: "contract1",
          ...data,
          createdAt: new Date(),
          signedAt: null,
          signerName: null,
          signerEmail: null,
          signatureHash: null,
          consentText: null,
          invoice,
        };
        rows.push(row);
        return row;
      },
      updateMany: async ({ where, data }) => {
        const row = rows.find((r) => r.id === where.id && !r.signedAt);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        writes++;
        return { count: 1 };
      },
      deleteMany: async ({ where }) => {
        const i = rows.findIndex(
          (r) =>
            r.id === where.id && r.invoiceId === where.invoiceId && !r.signedAt,
        );
        if (i < 0) return { count: 0 };
        rows.splice(i, 1);
        return { count: 1 };
      },
    },
    invoiceContractLink: {
      findUnique: async ({ where }) => {
        if (
          where.tokenHash &&
          where.tokenHash !==
            crypto.createHash("sha256").update(token).digest("hex")
        )
          return null;
        return rows[0]
          ? {
              id: "link1",
              expiresAt: new Date(options.expired ? 0 : Date.now() + 60000),
              contract: rows[0],
            }
          : null;
      },
      create: async () => ({}),
    },
    $queryRaw: async () => [],
    $transaction: async (run) => run(db),
  };
  const permissions = {
    AppApiError,
    assertOrgReadAccess: (actor, id) => {
      if (actor.orgId !== id) throw new AppApiError("Forbidden", 403);
    },
    assertOrgWriteAccess: (actor, id) => {
      if (actor.orgId !== id || actor.calendarAccessRole === "READ_ONLY")
        throw new AppApiError("Forbidden", 403);
    },
    canManageAnyOrgJobs: (a) =>
      a.internalUser || ["OWNER", "ADMIN"].includes(a.calendarAccessRole),
  };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports,
    Buffer,
    Date,
    console,
    require: (name) => {
      if (name === "server-only") return {};
      if (name === "node:crypto") return crypto;
      if (name === "@prisma/client") return { Prisma: {} };
      if (name === "@/lib/prisma") return { prisma: db };
      if (name === "@/lib/app-api-permissions") return permissions;
      if (name === "@/lib/invoice-contracts") return contracts;
      throw new Error(`Unexpected import ${name}`);
    },
  });
  const owner = {
    id: "actor1",
    orgId: "org1",
    internalUser: false,
    calendarAccessRole: "OWNER",
  };
  return {
    api: exports,
    db,
    rows,
    invoice,
    template,
    owner,
    token,
    get writes() {
      return writes;
    },
  };
}
test("attachments freeze wording and PDF bytes; serializers expose neither private bytes nor audit metadata", async () => {
  const h = harness({ pdf: true });
  const attached = await h.api.attachInvoiceContract(
    "invoice1",
    "template1",
    h.owner,
  );
  assert.equal(attached.body, "Original terms");
  assert.match(attached.pdfHash, /^[a-f0-9]{64}$/);
  h.template.body = "Edited template";
  assert.equal(h.rows[0].body, "Original terms");
  assert.equal("pdfData" in attached, false);
  assert.equal("invoice" in attached, false);
  assert.equal("signedIpHash" in attached, false);
  await assert.rejects(
    h.api.attachInvoiceContract("invoice1", "template1", h.owner),
    (e) => e.status === 409,
  );
});
test("cross-workspace and worker contract mutations are rejected", async () => {
  const h = harness();
  await assert.rejects(
    h.api.attachInvoiceContract("invoice1", "template1", {
      ...h.owner,
      orgId: "foreign",
    }),
    (e) => e.status === 403,
  );
  await assert.rejects(
    h.api.attachInvoiceContract("invoice1", "template1", {
      ...h.owner,
      calendarAccessRole: "WORKER",
    }),
    (e) => e.status === 403,
  );
  h.template.orgId = "foreign";
  await assert.rejects(
    h.api.attachInvoiceContract("invoice1", "template1", h.owner),
    (e) => e.status === 404,
  );
  assert.equal(h.rows.length, 0);
});
test("acceptance records one immutable signature; replay cannot replace its signer", async () => {
  const h = harness();
  const attached = await h.api.attachInvoiceContract(
    "invoice1",
    "template1",
    h.owner,
  );
  const input = {
    name: "Avery Morgan",
    email: "avery@example.com",
    consent: true,
    contentHash: attached.contentHash,
  };
  const first = await h.api.signInvoiceContract(h.token, input, {
    ip: "127.0.0.1",
    userAgent: "test",
  });
  assert.equal(first.signerName, "Avery Morgan");
  assert.match(first.signatureHash, /^[a-f0-9]{64}$/);
  assert.equal(h.writes, 1);
  const replay = await h.api.signInvoiceContract(
    h.token,
    { ...input, name: "Someone Else" },
    { ip: "", userAgent: "" },
  );
  assert.equal(replay.signerName, "Avery Morgan");
  assert.equal(h.writes, 1);
  await assert.rejects(
    h.api.removeInvoiceContract("invoice1", attached.id, h.owner),
    (e) => e.status === 409,
  );
  assert.equal(h.rows.length, 1);
});
test("signing rejects expired links, stale invoice terms, wrong document hashes, and unreviewed PDFs", async () => {
  for (const scenario of ["expired", "stale", "hash", "pdf"]) {
    const h = harness({
      expired: scenario === "expired",
      pdf: scenario === "pdf",
    });
    const a = await h.api.attachInvoiceContract(
      "invoice1",
      "template1",
      h.owner,
    );
    if (scenario === "stale")
      h.invoice.lineItems[0].description = "Changed scope";
    await assert.rejects(
      h.api.signInvoiceContract(
        h.token,
        {
          name: "Avery Morgan",
          email: "avery@example.com",
          consent: true,
          contentHash: scenario === "hash" ? "wrong" : a.contentHash,
        },
        { ip: "", userAgent: "" },
      ),
      (e) => [400, 404, 409].includes(e.status),
    );
    assert.equal(h.writes, 0);
  }
});
test("a reviewed PDF can be accepted and unsigned removal revokes its public access", async () => {
  const h = harness({ pdf: true });
  const a = await h.api.attachInvoiceContract("invoice1", "template1", h.owner);
  const signed = await h.api.signInvoiceContract(
    h.token,
    {
      name: "Avery Morgan",
      email: "avery@example.com",
      consent: true,
      reviewedPdf: true,
      contentHash: a.contentHash,
    },
    { ip: "", userAgent: "" },
  );
  assert.ok(signed.signedAt);
  const other = harness();
  const b = await other.api.attachInvoiceContract(
    "invoice1",
    "template1",
    other.owner,
  );
  await other.api.removeInvoiceContract("invoice1", b.id, other.owner);
  await assert.rejects(
    other.api.getPublicInvoiceContract(other.token),
    (e) => e.status === 404,
  );
});
