import { AppApiError } from "./app-api-error";
import { prisma } from "./prisma";
import {
  buildScopedClientMutationIdempotencyKey,
  claimClientMutationReceipt,
  storeClientMutationReceiptResponse,
} from "./client-mutation-receipts";

const IDEMPOTENT_ROUTE = "/api/jobs/[jobId]/notes";

// Both entry points authorize the actor and validate the trimmed text first.
export async function saveJobNote({ orgId, leadId, userId, body, key }: {
  orgId: string;
  leadId: string;
  userId: string;
  body: string;
  key: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    const receipt = key ? await claimClientMutationReceipt(tx, {
      orgId,
      route: IDEMPOTENT_ROUTE,
      idempotencyKey: buildScopedClientMutationIdempotencyKey(`note:${userId}:${leadId}`, key),
    }) : null;
    if (receipt?.status === "completed") {
      const prior = receipt.responseJson as { note?: { body?: unknown } } | null;
      if (prior?.note?.body !== body) {
        throw new AppApiError("This save already belongs to another note.", 422);
      }
      return receipt.responseJson;
    }
    if (receipt?.status === "in_flight") throw new AppApiError("This note is being saved.", 409);

    const note = await tx.leadNote.create({
      data: {
        orgId,
        leadId,
        createdByUserId: userId,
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
}
