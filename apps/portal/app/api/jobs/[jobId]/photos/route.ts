import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  AppApiError,
  assertCanMutateLeadJob,
  requireAppApiActor,
} from "@/lib/app-api-permissions";
import { createLeadPhoto, prepareLeadPhoto } from "@/lib/lead-photos";
import {
  buildScopedClientMutationIdempotencyKey,
  claimClientMutationReceipt,
  normalizeClientMutationIdempotencyKey,
  storeClientMutationReceiptResponse,
} from "@/lib/client-mutation-receipts";

type RouteContext = {
  params: Promise<{ jobId: string }>;
};

export async function POST(req: Request, props: RouteContext) {
  const params = await props.params;
  try {
    const actor = await requireAppApiActor();
    const expectedActor = req.headers.get("X-TieGui-Actor");
    if (expectedActor !== null && expectedActor !== actor.id) {
      throw new AppApiError("Sign in to the original account to add these photos.", 403);
    }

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

    const suppliedKey = req.headers.get("Idempotency-Key");
    if (suppliedKey !== null) {
      const normalizedKey = normalizeClientMutationIdempotencyKey(suppliedKey);
      if (!normalizedKey)
        throw new AppApiError("Invalid photo retry key.", 400);
      const route = "job-photo";
      const idempotencyKey = buildScopedClientMutationIdempotencyKey(
        `${route}:${lead.id}:${actor.id}`,
        normalizedKey,
      );
      const result = await prisma.$transaction(
        async (tx) => {
          const claim = await claimClientMutationReceipt(tx, {
            orgId: lead.orgId,
            route,
            idempotencyKey,
          });
          if (claim.status === "completed") return claim.responseJson;
          if (claim.status !== "acquired") {
            throw new AppApiError(
              "Photo is still saving. Try again shortly.",
              409,
            );
          }
          const data = await prepareLeadPhoto({
            req,
            orgId: lead.orgId,
            leadId: lead.id,
            actorId: actor.id,
            verifyStoredPhoto: true,
            photoDb: tx,
            storageRetryKey: idempotencyKey,
            fallbackFileName: "job-photo",
          });
          const photo = await tx.leadPhoto.create({
            data,
            select: { id: true },
          });
          const response = { ok: true, photo };
          await storeClientMutationReceiptResponse(tx, {
            receiptId: claim.receiptId,
            responseJson: response,
          });
          return response;
        },
        { timeout: 22_000 },
      );
      return NextResponse.json(result, {
        headers: { "Cache-Control": "private, no-store" },
      });
    }
    const created = await createLeadPhoto({
      req,
      orgId: lead.orgId,
      leadId: lead.id,
      actorId: actor.id,
      fallbackFileName: "job-photo",
    });

    return NextResponse.json({ ok: true, photo: created });
  } catch (error) {
    if (error instanceof AppApiError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status },
      );
    }

    return NextResponse.json({ ok: false, error: "Failed to upload photo." }, { status: 500 });
  }
}
