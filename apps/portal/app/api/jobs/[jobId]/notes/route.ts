import { normalizeClientMutationIdempotencyKey } from "@/lib/client-mutation-receipts";
import { saveJobNote } from "@/lib/save-job-note";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  AppApiError,
  assertCanMutateLeadJob,
  requireAppApiActor,
} from "@/lib/app-api-permissions";

type RouteContext = {
  params: Promise<{ jobId: string }>;
};

export async function POST(req: Request, props: RouteContext) {
  const params = await props.params;
  let offlineOwnerVerified = false;
  try {
    const actor = await requireAppApiActor();
    const offlineUserId = req.headers.get("x-offline-user-id");
    if (offlineUserId !== null && offlineUserId !== actor.id) {
      throw new AppApiError("Sign in to the original account to sync this change.", 403);
    }
    offlineOwnerVerified = offlineUserId === actor.id;
    const rawKey = req.headers.get("x-idempotency-key");
    const key = normalizeClientMutationIdempotencyKey(rawKey);
    if (rawKey !== null && !key) throw new AppApiError("Invalid idempotency key.", 400);

    const lead = await prisma.lead.findUnique({
      where: { id: params.jobId },
      select: {
        id: true,
        orgId: true,
      },
    });

    if (!lead) {
      throw new AppApiError("Job not found.", 404);
    }

    await assertCanMutateLeadJob({
      actor,
      orgId: lead.orgId,
      leadId: lead.id,
    });

    const payload = (await req.json().catch(() => null)) as { body?: unknown } | null;
    const body = typeof payload?.body === "string" ? payload.body.trim() : "";

    if (!body) {
      throw new AppApiError("Note body is required.", 400);
    }

    if (body.length > 4000) {
      throw new AppApiError("Note body must be 4000 characters or less.", 400);
    }

    const response = await saveJobNote({
      orgId: lead.orgId, leadId: lead.id, userId: actor.id, body, key,
    });
    return NextResponse.json(response);
  } catch (error) {
    if (error instanceof AppApiError) {
      const code = offlineOwnerVerified && error.status === 403 ? "OFFLINE_JOB_FORBIDDEN" : undefined;
      return NextResponse.json({ ok: false, error: error.message, code }, { status: error.status });
    }

    return NextResponse.json({ ok: false, error: "Failed to add note." }, { status: 500 });
  }
}
