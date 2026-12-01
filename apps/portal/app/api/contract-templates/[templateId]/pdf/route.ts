import { prisma } from "@/lib/prisma";
import {
  AppApiError,
  requireAppApiActor,
  assertOrgReadAccess,
} from "@/lib/app-api-permissions";
import {
  contractApiError,
  contractResponseHeaders,
} from "@/lib/invoice-contract-api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  _req: Request,
  props: { params: Promise<{ templateId: string }> },
) {
  try {
    const actor = await requireAppApiActor();
    const { templateId } = await props.params;
    const template = await prisma.invoiceContractTemplate.findUnique({
      where: { id: templateId },
    });
    if (!template?.pdfData) throw new AppApiError("PDF not found.", 404);
    assertOrgReadAccess(actor, template.orgId);
    return new Response(new Uint8Array(template.pdfData), {
      headers: {
        ...contractResponseHeaders,
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${(template.pdfName || "contract.pdf").replace(/[^a-zA-Z0-9._ -]/g, "_")}"`,
        "Content-Security-Policy": "sandbox",
      },
    });
  } catch (e) {
    return contractApiError(e);
  }
}
