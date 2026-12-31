import { receiveMetaInboxEvent, verifyMetaInboxSubscription } from "@/lib/meta-inbox-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return verifyMetaInboxSubscription(request);
}

export async function POST(request: Request) {
  return receiveMetaInboxEvent(request, async (messages) => {
    // An inbox event is never consent for SMS, AI replies or lead recovery.
    const { ingestMetaMessages } = await import("@/lib/meta-inbox-store");
    await ingestMetaMessages(messages);
  });
}
