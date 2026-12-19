import { getPublicInvoiceContract } from "@/lib/invoice-contract-store";
import { AppApiError } from "@/lib/app-api-permissions";
import {
  contractApiError,
  contractResponseHeaders,
  limitPublicContractRequest,
} from "@/lib/invoice-contract-api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(
  req: Request,
  props: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await props.params;
    await limitPublicContractRequest(req, token);
    const { link } = await getPublicInvoiceContract(token);
    if (!link.contract.pdfData)
      throw new AppApiError("No PDF is attached to this contract.", 404);
    const disposition =
      new URL(req.url).searchParams.get("download") === "1"
        ? "attachment"
        : "inline";
    return new Response(new Uint8Array(link.contract.pdfData), {
      headers: {
        ...contractResponseHeaders,
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${(link.contract.pdfName || "contract.pdf").replace(/[^a-zA-Z0-9._ -]/g, "_")}"`,
        "Content-Security-Policy": "sandbox",
      },
    });
  } catch (e) {
    return contractApiError(e);
  }
}
