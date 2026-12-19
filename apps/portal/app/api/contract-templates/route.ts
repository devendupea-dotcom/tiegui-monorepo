import { prisma } from "@/lib/prisma";
import {
  AppApiError,
  requireAppApiActor,
  resolveActorOrgId,
  assertOrgReadAccess,
  assertOrgWriteAccess,
  canManageAnyOrgJobs,
} from "@/lib/app-api-permissions";
import {
  normalizeContractText,
  validateContractPdf,
  CONTRACT_PDF_LIMIT,
} from "@/lib/invoice-contracts";
import { contractApiError, contractJson } from "@/lib/invoice-contract-api";
import { checkSlidingWindowLimit } from "@/lib/rate-limit";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  try {
    const actor = await requireAppApiActor();
    const orgId = await resolveActorOrgId({
      actor,
      requestedOrgId: new URL(req.url).searchParams.get("orgId"),
    });
    assertOrgReadAccess(actor, orgId);
    const templates = await prisma.invoiceContractTemplate.findMany({
      where: { orgId, archivedAt: null },
      select: { id: true, title: true, body: true, pdfName: true },
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return contractJson({ ok: true, templates });
  } catch (e) {
    return contractApiError(e);
  }
}
export async function POST(req: Request) {
  try {
    const actor = await requireAppApiActor();
    const rate = await checkSlidingWindowLimit({
      identifier: actor.id,
      prefix: "rl:contract-template:write",
      limit: 20,
      windowSeconds: 60,
    });
    if (!rate.ok)
      throw new AppApiError(
        "Too many uploads. Please wait a minute and try again.",
        429,
      );
    if (
      Number(req.headers.get("content-length")) >
      CONTRACT_PDF_LIMIT + 100_000
    )
      throw new AppApiError("Choose a PDF of up to 3MB.", 413);
    const data = await req.formData();
    const orgId = await resolveActorOrgId({
      actor,
      requestedOrgId: String(data.get("orgId") || ""),
    });
    assertOrgWriteAccess(actor, orgId);
    if (!canManageAnyOrgJobs(actor))
      throw new AppApiError(
        "Only owners and admins can create contracts.",
        403,
      );
    if (
      (await prisma.invoiceContractTemplate.count({
        where: { orgId, archivedAt: null },
      })) >= 100
    )
      throw new AppApiError(
        "Archive an unused template before adding another. You can keep up to 100 active contracts.",
        400,
      );
    const candidate = data.get("pdf");
    let pdfData: Buffer | null = null,
      pdfName: string | null = null;
    if (candidate instanceof File) {
      if (candidate.size <= 0 || candidate.size > CONTRACT_PDF_LIMIT)
        throw new AppApiError("Choose a PDF of up to 3MB.", 400);
      pdfData = Buffer.from(await candidate.arrayBuffer());
      try {
        validateContractPdf(candidate, pdfData);
      } catch (e) {
        throw new AppApiError(
          e instanceof Error ? e.message : "Choose a valid PDF.",
          400,
        );
      }
      pdfName =
        candidate.name.replace(/[^a-zA-Z0-9._ -]/g, "_").slice(0, 160) ||
        "contract.pdf";
    }
    let text;
    try {
      text = normalizeContractText({
        title: data.get("title"),
        body: data.get("body"),
        hasPdf: Boolean(pdfData),
      });
    } catch (e) {
      throw new AppApiError(
        e instanceof Error ? e.message : "Check the contract wording.",
        400,
      );
    }
    const template = await prisma.invoiceContractTemplate.create({
      data: { orgId, ...text, pdfData, pdfName },
      select: { id: true, title: true, body: true, pdfName: true },
    });
    return contractJson({ ok: true, template }, 201);
  } catch (e) {
    return contractApiError(e);
  }
}
export async function DELETE(req: Request) {
  try {
    const actor = await requireAppApiActor();
    const url = new URL(req.url);
    const orgId = await resolveActorOrgId({
      actor,
      requestedOrgId: url.searchParams.get("orgId"),
    });
    assertOrgWriteAccess(actor, orgId);
    if (!canManageAnyOrgJobs(actor))
      throw new AppApiError(
        "Only owners and admins can archive contracts.",
        403,
      );
    const result = await prisma.invoiceContractTemplate.updateMany({
      where: { id: url.searchParams.get("id") || "", orgId, archivedAt: null },
      data: { archivedAt: new Date() },
    });
    if (!result.count) throw new AppApiError("Template not found.", 404);
    return contractJson({ ok: true });
  } catch (e) {
    return contractApiError(e);
  }
}
