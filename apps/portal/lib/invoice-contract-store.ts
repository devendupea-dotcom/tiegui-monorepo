import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  AppApiError,
  assertOrgReadAccess,
  assertOrgWriteAccess,
  canManageAnyOrgJobs,
  type AppApiActor,
} from "@/lib/app-api-permissions";
import {
  CONTRACT_CONSENT,
  CONTRACTS_PER_INVOICE_LIMIT,
  canonicalContractJson,
  normalizeContractSigner,
  type InvoiceContractItem,
  type InvoiceContractSnapshot,
} from "@/lib/invoice-contracts";

export const digestContractValue = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
const invoiceSelect = {
  id: true,
  orgId: true,
  invoiceNumber: true,
  issueDate: true,
  dueDate: true,
  subtotal: true,
  taxAmount: true,
  total: true,
  customer: { select: { name: true } },
  org: { select: { name: true, legalName: true } },
  lineItems: {
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      description: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
    },
  },
} satisfies Prisma.InvoiceSelect;
type InvoiceRecord = Prisma.InvoiceGetPayload<{ select: typeof invoiceSelect }>;
export function buildContractInvoiceSnapshot(
  invoice: InvoiceRecord,
): InvoiceContractSnapshot {
  return {
    invoiceNumber: invoice.invoiceNumber,
    businessName: invoice.org.legalName?.trim() || invoice.org.name,
    customerName: invoice.customer.name,
    issueDate: invoice.issueDate.toISOString().slice(0, 10),
    dueDate: invoice.dueDate.toISOString().slice(0, 10),
    subtotal: invoice.subtotal.toFixed(2),
    tax: invoice.taxAmount.toFixed(2),
    total: invoice.total.toFixed(2),
    lines: invoice.lineItems.map((l) => ({
      description: l.description,
      quantity: l.quantity.toString(),
      unitPrice: l.unitPrice.toFixed(2),
      total: l.lineTotal.toFixed(2),
    })),
  };
}
export async function requireContractInvoice(
  invoiceId: string,
  actor: AppApiActor,
  write = false,
) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: invoiceSelect,
  });
  if (!invoice) throw new AppApiError("Invoice not found.", 404);
  if (write) assertOrgWriteAccess(actor, invoice.orgId);
  else assertOrgReadAccess(actor, invoice.orgId);
  if (
    (write && !canManageAnyOrgJobs(actor)) ||
    (!actor.internalUser && actor.calendarAccessRole === "WORKER")
  )
    throw new AppApiError(
      "Only workspace owners and admins can manage invoice contracts.",
      403,
    );
  return invoice;
}
const publicContractSelect = {
  id: true,
  title: true,
  body: true,
  pdfName: true,
  pdfHash: true,
  invoiceSnapshot: true,
  contentHash: true,
  createdAt: true,
  signedAt: true,
  signerName: true,
  signerEmail: true,
  signatureHash: true,
  consentText: true,
} satisfies Prisma.InvoiceContractSelect;
type PublicRecord = Prisma.InvoiceContractGetPayload<{
  select: typeof publicContractSelect;
}>;
export function contractItem(
  row: PublicRecord,
  currentSnapshot?: InvoiceContractSnapshot,
): InvoiceContractItem {
  const {
    id,
    title,
    body,
    pdfName,
    pdfHash,
    invoiceSnapshot,
    contentHash,
    createdAt,
    signedAt,
    signerName,
    signerEmail,
    signatureHash,
    consentText,
  } = row;
  return {
    id,
    title,
    body,
    pdfName,
    pdfHash,
    contentHash,
    signerName,
    signerEmail,
    signatureHash,
    consentText,
    invoiceSnapshot: invoiceSnapshot as unknown as InvoiceContractSnapshot,
    createdAt: createdAt.toISOString(),
    signedAt: signedAt?.toISOString() || null,
    stale: currentSnapshot
      ? canonicalContractJson(invoiceSnapshot) !==
        canonicalContractJson(currentSnapshot)
      : false,
  };
}
export async function listInvoiceContracts(invoice: InvoiceRecord) {
  const rows = await prisma.invoiceContract.findMany({
    where: { invoiceId: invoice.id },
    select: publicContractSelect,
    orderBy: { createdAt: "asc" },
  });
  return rows.map((row) =>
    contractItem(row, buildContractInvoiceSnapshot(invoice)),
  );
}
export async function attachInvoiceContract(
  invoiceId: string,
  templateId: string,
  actor: AppApiActor,
) {
  const invoice = await requireContractInvoice(invoiceId, actor, true);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${invoice.id} FOR UPDATE`;
    const current = await tx.invoice.findUniqueOrThrow({
      where: { id: invoice.id },
      select: invoiceSelect,
    });
    const template = await tx.invoiceContractTemplate.findFirst({
      where: { id: templateId, orgId: invoice.orgId, archivedAt: null },
    });
    if (!template)
      throw new AppApiError(
        "Contract template not found in this workspace.",
        404,
      );
    if (
      (await tx.invoiceContract.count({ where: { invoiceId } })) >=
      CONTRACTS_PER_INVOICE_LIMIT
    )
      throw new AppApiError("Attach up to five contracts to an invoice.", 400);
    if (
      await tx.invoiceContract.findUnique({
        where: { invoiceId_templateId: { invoiceId, templateId } },
      })
    )
      throw new AppApiError("This contract is already attached.", 409);
    const snapshot = buildContractInvoiceSnapshot(current);
    const pdfHash = template.pdfData
      ? digestContractValue(template.pdfData)
      : null;
    const contentHash = digestContractValue(
      JSON.stringify({
        title: template.title,
        body: template.body,
        pdfHash,
        invoice: snapshot,
      }),
    );
    const row = await tx.invoiceContract.create({
      data: {
        invoiceId,
        templateId,
        title: template.title,
        body: template.body,
        pdfData: template.pdfData,
        pdfName: template.pdfName,
        pdfHash,
        invoiceSnapshot: snapshot as unknown as Prisma.InputJsonValue,
        contentHash,
        createdByUserId: actor.id,
      },
      select: publicContractSelect,
    });
    return contractItem(row, snapshot);
  });
}
export async function removeInvoiceContract(
  invoiceId: string,
  contractId: string,
  actor: AppApiActor,
) {
  await requireContractInvoice(invoiceId, actor, true);
  const removed = await prisma.invoiceContract.deleteMany({
    where: { id: contractId, invoiceId, signedAt: null },
  });
  if (!removed.count)
    throw new AppApiError(
      "Signed contracts are preserved and cannot be removed. Refresh to see the latest status.",
      409,
    );
}
async function createLink(contractId: string, baseUrl: string) {
  const token = randomBytes(32).toString("hex");
  await prisma.invoiceContractLink.create({
    data: {
      contractId,
      tokenHash: digestContractValue(token),
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
  });
  return `${baseUrl.replace(/\/$/, "")}/invoice-contract/${token}`;
}
export async function createContractLinkForActor(
  invoiceId: string,
  contractId: string,
  baseUrl: string,
  actor: AppApiActor,
) {
  await requireContractInvoice(invoiceId, actor, true);
  const contract = await prisma.invoiceContract.findFirst({
    where: { id: contractId, invoiceId },
    select: { id: true },
  });
  if (!contract) throw new AppApiError("Contract not found.", 404);
  return createLink(contract.id, baseUrl);
}
export async function createInvoiceContractDeliveryLinks(
  invoiceId: string,
  baseUrl: string,
  expectedIds?: readonly string[],
) {
  const invoice = await prisma.invoice.findUnique({
    where: { id: invoiceId },
    select: invoiceSelect,
  });
  if (!invoice) throw new AppApiError("Invoice not found.", 404);
  const contracts = await listInvoiceContracts(invoice);
  if (
    expectedIds &&
    (expectedIds.length !== contracts.length ||
      !contracts.every((contract) => expectedIds.includes(contract.id)))
  ) {
    throw new AppApiError(
      "The attached agreements changed. Close this email preview, refresh contract status, and review the attachments before sending.",
      409,
    );
  }
  if (contracts.some((c) => !c.signedAt && c.stale))
    throw new AppApiError(
      "The invoice changed after a contract was attached. Remove the unsigned contract and attach a fresh copy before sending.",
      409,
    );
  return Promise.all(
    contracts.map(async (c) => ({
      title: c.title,
      signed: Boolean(c.signedAt),
      url: await createLink(c.id, baseUrl),
    })),
  );
}
export async function getPublicInvoiceContract(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token))
    throw new AppApiError(
      "This contract link is unavailable or expired. Ask the business for a new link.",
      404,
    );
  const link = await prisma.invoiceContractLink.findUnique({
    where: { tokenHash: digestContractValue(token) },
    include: { contract: { include: { invoice: { select: invoiceSelect } } } },
  });
  if (!link || link.expiresAt.getTime() <= Date.now())
    throw new AppApiError(
      "This contract link is unavailable or expired. Ask the business for a new link.",
      404,
    );
  return {
    link,
    contract: contractItem(
      link.contract,
      buildContractInvoiceSnapshot(link.contract.invoice),
    ),
  };
}
export async function signInvoiceContract(
  token: string,
  input: {
    name?: unknown;
    email?: unknown;
    consent?: unknown;
    contentHash?: unknown;
    reviewedPdf?: unknown;
  },
  metadata: { ip: string; userAgent: string },
) {
  let signer;
  try {
    signer = normalizeContractSigner(input);
  } catch (e) {
    throw new AppApiError(
      e instanceof Error ? e.message : "Check your signature details.",
      400,
    );
  }
  const { link } = await getPublicInvoiceContract(token);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${link.contract.invoiceId} FOR UPDATE`;
    const current = await tx.invoiceContractLink.findUnique({
      where: { id: link.id },
      include: {
        contract: { include: { invoice: { select: invoiceSelect } } },
      },
    });
    if (!current || current.expiresAt.getTime() <= Date.now())
      throw new AppApiError(
        "This contract link has expired. Ask the business for a new link.",
        410,
      );
    if (current.contract.signedAt) return contractItem(current.contract);
    if (current.contract.pdfData && input.reviewedPdf !== true)
      throw new AppApiError(
        "Confirm that you have reviewed the attached PDF before signing.",
        400,
      );
    const contract = contractItem(
      current.contract,
      buildContractInvoiceSnapshot(current.contract.invoice),
    );
    if (input.contentHash !== contract.contentHash)
      throw new AppApiError(
        "The document does not match your review. Refresh before signing.",
        409,
      );
    if (contract.stale)
      throw new AppApiError(
        "The invoice has changed. Ask the business to send an updated contract before signing.",
        409,
      );
    const signedAt = new Date();
    const signatureHash = digestContractValue(
      JSON.stringify({
        contractId: contract.id,
        contentHash: contract.contentHash,
        name: signer.name,
        email: signer.email,
        consent: CONTRACT_CONSENT,
        signedAt: signedAt.toISOString(),
      }),
    );
    const result = await tx.invoiceContract.updateMany({
      where: { id: contract.id, signedAt: null },
      data: {
        signedAt,
        signerName: signer.name,
        signerEmail: signer.email,
        consentText: CONTRACT_CONSENT,
        signatureHash,
        signedIpHash: metadata.ip ? digestContractValue(metadata.ip) : null,
        signedUserAgent: metadata.userAgent.slice(0, 500),
      },
    });
    if (!result.count)
      throw new AppApiError(
        "A signature was just recorded. Refresh to view it.",
        409,
      );
    return contractItem(
      await tx.invoiceContract.findUniqueOrThrow({
        where: { id: contract.id },
        select: publicContractSelect,
      }),
    );
  });
}
