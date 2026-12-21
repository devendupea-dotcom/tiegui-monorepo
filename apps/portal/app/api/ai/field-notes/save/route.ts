import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hasLeadSeedSignal } from "@/lib/lead-seed-review";
import { scheduleWorkspacePush } from "@/lib/workspace-push";
import { reserveNextEstimateNumber } from "@/lib/estimates-store";
import {
  claimClientMutationReceipt,
  normalizeClientMutationIdempotencyKey,
  storeClientMutationReceiptResponse,
} from "@/lib/client-mutation-receipts";
import {
  buildFieldNotesEstimateDraft,
  buildFieldNotesLeadSummary,
  normalizeParsedFieldNotes,
  parseFieldNotesPhone,
  parseQuoteAmountToCents,
  type ParsedFieldNotes,
} from "@/lib/field-notes";
import { capturePortalError, trackPortalEvent } from "@/lib/telemetry";
import {
  AppApiError,
  assertCanCreateOrganicLead,
  assertCanMutateLeadJob,
  assertOrgWriteAccess,
  requireAppApiActor,
  resolveActorOrgId,
} from "@/lib/app-api-permissions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SaveFieldNotesPayload = {
  orgId?: unknown;
  linkedLeadId?: unknown;
  mode?: unknown;
  phone?: unknown;
  email?: unknown;
  data?: unknown;
};

type SavedFieldNotes = {
  lead: { id: string; customerId: string | null };
  estimateId: string | null;
  replayed?: boolean;
};

function normalizeOptionalText(
  value: unknown,
  maxLength: number,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function buildRedirectPath(input: {
  leadId: string;
  orgId: string;
  internalUser: boolean;
  estimateId?: string | null;
}): string {
  const path = input.estimateId
    ? `/app/estimates/${input.estimateId}`
    : `/app/jobs/${input.leadId}`;
  if (!input.internalUser) {
    return path;
  }

  const target = new URL(path, "https://app.tieguisolutions.com");
  target.searchParams.set("orgId", input.orgId);
  return `${target.pathname}?${target.searchParams.toString()}`;
}

function normalizeSaveMode(value: unknown): "lead" | "estimate" {
  return value === "estimate" ? "estimate" : "lead";
}

function toMeasurementRows(
  data: ParsedFieldNotes,
  orgId: string,
  leadId: string,
  actorId: string,
) {
  return data.measurements
    .filter((row) => row.label || row.value)
    .map((row) => ({
      orgId,
      leadId,
      createdByUserId: actorId,
      label: row.label || "Measurement",
      value: row.value || row.notes || "TBD",
      unit: row.unit || null,
      notes: row.notes || null,
    }));
}

export async function POST(req: Request) {
  try {
    const actor = await requireAppApiActor();
    const payload = (await req
      .json()
      .catch(() => null)) as SaveFieldNotesPayload | null;

    if (!payload) {
      throw new AppApiError("Invalid JSON payload.", 400);
    }

    const orgId = await resolveActorOrgId({
      actor,
      requestedOrgId:
        typeof payload.orgId === "string" ? payload.orgId : undefined,
    });

    const linkedLeadId = normalizeOptionalText(payload.linkedLeadId, 128);
    if (payload.linkedLeadId !== undefined && !linkedLeadId)
      throw new AppApiError("Invalid lead.", 400);
    if (linkedLeadId)
      await assertCanMutateLeadJob({ actor, orgId, leadId: linkedLeadId });
    else await assertCanCreateOrganicLead(actor, orgId);

    const mode = normalizeSaveMode(payload.mode);
    if (mode === "estimate") assertOrgWriteAccess(actor, orgId);
    const rawKey = req.headers.get("idempotency-key");
    const key = normalizeClientMutationIdempotencyKey(rawKey);
    if (rawKey && !key)
      throw new AppApiError("Invalid save request identifier.", 400);
    const data = normalizeParsedFieldNotes(payload.data);
    const customerName = data.customer_name.trim();
    const phoneE164 = parseFieldNotesPhone(payload.phone);
    const email = normalizeOptionalText(payload.email, 320);

    if (!customerName) {
      throw new AppApiError("Customer name is required before saving.", 400);
    }

    if (phoneE164 === undefined) {
      throw new AppApiError("Enter a valid phone number or leave it blank.", 400);
    }

    const leadSummary = buildFieldNotesLeadSummary(data);
    const estimatedRevenueCents = parseQuoteAmountToCents(data.quote_amount);
    if (estimatedRevenueCents !== null && estimatedRevenueCents > 2147483647)
      throw new AppApiError(
        "Check the quote. Amounts over $21,474,836.47 cannot be saved.",
        422,
      );
    const invoiceDraftText =
      mode === "estimate"
        ? buildFieldNotesEstimateDraft({
            data,
            phoneE164,
          })
        : null;

    const created = await prisma.$transaction(
      async (tx): Promise<SavedFieldNotes> => {
        const receipt = key
          ? await claimClientMutationReceipt(tx, {
              orgId,
              route: "field-notes-save",
              idempotencyKey: `field-notes:${actor.id}:${key}`,
            })
          : null;
        if (receipt?.status === "completed")
          return {
            ...(receipt.responseJson as unknown as SavedFieldNotes),
            replayed: true,
          };
        if (receipt?.status === "in_flight")
          throw new AppApiError(
            "This scan is already saving. Please wait and retry.",
            409,
          );
        if (
          mode === "estimate" &&
          (estimatedRevenueCents === null || estimatedRevenueCents <= 0)
        ) {
          throw new AppApiError(
            "Enter a reviewed price above $0 to save an estimate, or save these notes as a lead.",
            422,
          );
        }

        // Resolve inside the transaction and only after checking for a completed replay.
        // Shared numbers are intentional in some workspaces; never choose a customer by recency.
        if (phoneE164) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${orgId}), hashtext(${phoneE164}))`;
        }
        let lead: { id: string; orgId: string; customerId: string | null };
        if (linkedLeadId) {
          const existing = await tx.lead.findFirst({
            where: {
              id: linkedLeadId,
              orgId,
              phoneE164,
              deletedAt: null,
              customer: { orgId, phoneE164, name: customerName },
            },
            select: { id: true, orgId: true, customerId: true },
          });
          if (!existing)
            throw new AppApiError(
              "The customer or lead changed. Reopen the profile before saving.",
              422,
            );
          lead = existing;
        } else {
          // Missing numbers never identify a customer. Only an explicit
          // profile link above can attach a phone-free scan to an existing one.
          const matches = phoneE164
            ? await tx.customer.findMany({
                where: { orgId, phoneE164 },
                take: 2,
                select: { id: true, name: true },
              })
            : [];
          if (matches.length > 1) {
            throw new AppApiError(
              "More than one customer uses this phone number. Check the number or open the existing customer's lead in the CRM.",
              422,
            );
          }
          const customer =
            matches[0] ||
            (await tx.customer.create({
              data: {
                orgId,
                createdByUserId: actor.id,
                name: customerName,
                phoneE164,
                email,
                addressLine: data.site_address || null,
              },
              select: {
                id: true,
                name: true,
              },
            }));

          lead = await tx.lead.create({
            data: {
              orgId,
              customerId: customer.id,
              createdByUserId: actor.id,
              assignedToUserId: actor.id,
              contactName: customerName,
              phoneE164,
              businessType: data.project_type || null,
              sourceType: "ORGANIC",
              sourceDetail: "AI field notes scanner",
              sourceChannel: "OTHER",
              attributionLocked: true,
              commissionEligible: false,
              leadSource: "OTHER",
              intakeLocationText: data.site_address || null,
              intakeWorkTypeText: data.project_type || null,
              estimatedRevenueCents,
              invoiceStatus: invoiceDraftText ? "DRAFT_READY" : "NONE",
              invoiceDraftText,
              notes: leadSummary,
            },
            select: {
              id: true,
              orgId: true,
              customerId: true,
            },
          });
        }

        if (leadSummary) {
          await tx.leadNote.create({
            data: {
              orgId,
              leadId: lead.id,
              createdByUserId: actor.id,
              body: leadSummary,
            },
          });
        }

        const measurementRows = toMeasurementRows(
          data,
          orgId,
          lead.id,
          actor.id,
        );
        if (measurementRows.length > 0) {
          await tx.leadMeasurement.createMany({
            data: measurementRows,
          });
        }

        // Save the customer, measurements and reviewed, priced estimate together.
        let estimateId: string | null = null;
        if (mode === "estimate") {
          const total =
            estimatedRevenueCents === null ? 0 : estimatedRevenueCents / 100;
          const estimate = await tx.estimate.create({
            data: {
              orgId,
              leadId: lead.id,
              createdByUserId: actor.id,
              estimateNumber: await reserveNextEstimateNumber(tx, orgId),
              status: "DRAFT",
              title: data.project_type || `Estimate for ${customerName}`,
              customerName,
              siteAddress: data.site_address || null,
              projectType: data.project_type || null,
              description: data.scope_of_work || null,
              notes: leadSummary,
              subtotal: total,
              total,
              ...(total > 0
                ? {
                    lineItems: {
                      create: {
                        type: "CUSTOM_MATERIAL",
                        name: data.project_type || "Reviewed project scope",
                        description: data.scope_of_work || null,
                        quantity: 1,
                        unit: "project",
                        unitPrice: total,
                        total,
                      },
                    },
                  }
                : {}),
              activities: {
                create: {
                  type: "CREATED",
                  actorUserId: actor.id,
                  metadata: { source: "field-notes" },
                },
              },
            },
            select: { id: true },
          });
          estimateId = estimate.id;
          await tx.lead.update({
            where: { id: lead.id },
            data: {
              latestEstimateId: estimate.id,
              estimateCount: linkedLeadId ? { increment: 1 } : 1,
            },
          });
        }

        const result = {
          lead: { id: lead.id, customerId: lead.customerId },
          estimateId,
        };
        if (receipt?.status === "acquired")
          await storeClientMutationReceiptResponse(tx, {
            receiptId: receipt.receiptId,
            responseJson: result,
          });
        if (!linkedLeadId && !hasLeadSeedSignal({
          contactName: customerName, businessType: data.project_type, notes: leadSummary,
        })) {
          await scheduleWorkspacePush({ orgId, kind: "lead", eventId: lead.id, actorUserId: actor.id }, tx);
        }
        return result;
      },
    );

    if (!created.replayed && !linkedLeadId) {
      await trackPortalEvent("Lead Created", {
        orgId,
        actorId: actor.id,
        leadId: created.lead.id,
        source: "field-notes",
        saveMode: mode,
      }).catch((error) => {
        console.error("Field note save analytics unavailable.", {
          message: error instanceof Error ? error.name : "unknown",
        });
      });
    }

    return NextResponse.json({
      ok: true,
      leadId: created.lead.id,
      customerId: created.lead.customerId,
      estimateId: created.estimateId,
      redirectTo: buildRedirectPath({
        leadId: created.lead.id,
        orgId,
        internalUser: actor.internalUser,
        estimateId: created.estimateId,
      }),
      saveMode: mode,
    });
  } catch (error) {
    await capturePortalError(error, {
      route: "POST /api/ai/field-notes/save",
    });

    if (error instanceof AppApiError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: error.status },
      );
    }

    return NextResponse.json(
      { ok: false, error: "Could not confirm that these notes were saved." },
      { status: 500 },
    );
  }
}
