import {
  buildScopedClientMutationIdempotencyKey,
  claimClientMutationReceipt,
  normalizeClientMutationIdempotencyKey,
  storeClientMutationReceiptResponse,
} from "@/lib/client-mutation-receipts";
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

const IDEMPOTENT_ROUTE = "/api/jobs/[jobId]/notes";

export async function POST(req: Request, props: RouteContext) {
  const params = await props.params;
  try {
    const actor = await requireAppApiActor();
    const offlineUserId = req.headers.get("x-offline-user-id");
    if (offlineUserId !== null && offlineUserId !== actor.id) {
      throw new AppApiError("Sign in to the original account to sync this change.", 403);
    }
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

    const response = await prisma.$transaction(async (tx) => {
      const receipt = key ? await claimClientMutationReceipt(tx, {
        orgId: lead.orgId,
        route: IDEMPOTENT_ROUTE,
        idempotencyKey: buildScopedClientMutationIdempotencyKey(`note:${actor.id}:${lead.id}`, key),
      }) : null;
      if (receipt?.status === "completed") return receipt.responseJson;
      if (receipt?.status === "in_flight") throw new AppApiError("This note is being saved.", 409);

      const note = await tx.leadNote.create({
        data: {
          orgId: lead.orgId,
          leadId: lead.id,
          createdByUserId: actor.id,
          body,
        },
        select: {
          id: true,
          leadId: true,
          body: true,
          createdAt: true,
          createdBy: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      });

      const result = { ok: true, note };
      if (receipt) {
        await storeClientMutationReceiptResponse(tx, {
          receiptId: receipt.receiptId,
          responseJson: JSON.parse(JSON.stringify(result)),
        });
      }
      return result;
    });
    return NextResponse.json(response);
  } catch (error) {
    if (error instanceof AppApiError) {
      return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    }

    return NextResponse.json({ ok: false, error: "Failed to add note." }, { status: 500 });
  }
}
