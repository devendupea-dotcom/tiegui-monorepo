import { requireAppApiActor, AppApiError } from "@/lib/app-api-permissions";
import {
  requireContractInvoice,
  listInvoiceContracts,
  attachInvoiceContract,
  removeInvoiceContract,
  createContractLinkForActor,
} from "@/lib/invoice-contract-store";
import { contractApiError, contractJson } from "@/lib/invoice-contract-api";
import { getBaseUrlFromRequest } from "@/lib/urls";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ invoiceId: string }> };
export async function GET(_req: Request, props: Context) {
  try {
    const actor = await requireAppApiActor();
    const { invoiceId } = await props.params;
    const invoice = await requireContractInvoice(invoiceId, actor);
    return contractJson({
      ok: true,
      contracts: await listInvoiceContracts(invoice),
    });
  } catch (e) {
    return contractApiError(e);
  }
}
export async function POST(req: Request, props: Context) {
  try {
    const actor = await requireAppApiActor();
    const { invoiceId } = await props.params;
    const data = await req.json().catch(() => null);
    if (data?.action === "link" && typeof data.contractId === "string")
      return contractJson({
        ok: true,
        url: await createContractLinkForActor(
          invoiceId,
          data.contractId,
          getBaseUrlFromRequest(req),
          actor,
        ),
      });
    if (typeof data?.templateId !== "string")
      throw new AppApiError("Choose a contract template.", 400);
    return contractJson(
      {
        ok: true,
        contract: await attachInvoiceContract(
          invoiceId,
          data.templateId,
          actor,
        ),
      },
      201,
    );
  } catch (e) {
    return contractApiError(e);
  }
}
export async function DELETE(req: Request, props: Context) {
  try {
    const actor = await requireAppApiActor();
    const { invoiceId } = await props.params;
    await removeInvoiceContract(
      invoiceId,
      new URL(req.url).searchParams.get("contractId") || "",
      actor,
    );
    return contractJson({ ok: true });
  } catch (e) {
    return contractApiError(e);
  }
}
