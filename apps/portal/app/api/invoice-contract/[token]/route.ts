import {
  getPublicInvoiceContract,
  signInvoiceContract,
} from "@/lib/invoice-contract-store";
import {
  contractApiError,
  contractJson,
  limitPublicContractRequest,
} from "@/lib/invoice-contract-api";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ token: string }> };
export async function GET(req: Request, props: Context) {
  try {
    const { token } = await props.params;
    await limitPublicContractRequest(req, token);
    const { contract } = await getPublicInvoiceContract(token);
    return contractJson({ ok: true, contract });
  } catch (e) {
    return contractApiError(e);
  }
}
export async function POST(req: Request, props: Context) {
  try {
    const { token } = await props.params;
    const ip = await limitPublicContractRequest(req, token, true);
    const input = await req.json().catch(() => null);
    const contract = await signInvoiceContract(token, input || {}, {
      ip,
      userAgent: req.headers.get("user-agent") || "",
    });
    return contractJson({ ok: true, contract });
  } catch (e) {
    return contractApiError(e);
  }
}
