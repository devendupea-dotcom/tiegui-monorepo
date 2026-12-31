import { AppApiError, requireAppApiActor, resolveActorOrgId } from "@/lib/app-api-permissions";
import { boundedRequestBody } from "@/lib/bounded-request-body";
import { replyOriginAllowed, validMetaReply } from "@/lib/meta-reply-input";
import { submitMetaReply } from "@/lib/meta-reply-store";

const codes = {
  accepted: 200,
  simulated: 200,
  forbidden: 403,
  invalid: 400,
  limited: 429,
  failed: 422,
  uncertain: 409,
  disabled: 409,
  stale: 409,
  paused: 409,
  unavailable: 409,
  expired: 409,
};

function respond(status: keyof typeof codes) {
  return Response.json(
    { status },
    { status: codes[status], headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function POST(req: Request) {
  if (!replyOriginAllowed(req)) return respond("forbidden");
  if (
    req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json" ||
    new URL(req.url).search
  )
    return respond("invalid");
  let input: unknown;
  try {
    const bytes = await boundedRequestBody(req, 16 * 1024);
    if (!bytes) return respond("invalid");
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return respond("invalid");
  }
  if (!validMetaReply(input)) return respond("invalid");
  try {
    const actor = await requireAppApiActor();
    if (actor.internalUser || actor.id !== input.actorId) return respond("forbidden");
    const orgId = await resolveActorOrgId({ actor, requestedOrgId: input.orgId });
    if (orgId !== input.orgId) return respond("forbidden");
    return respond(await submitMetaReply({ id: actor.id, orgId }, input));
  } catch (error) {
    // Never expose raw database/provider errors or encourage a blind retry.
    return respond(error instanceof AppApiError ? "forbidden" : "uncertain");
  }
}
