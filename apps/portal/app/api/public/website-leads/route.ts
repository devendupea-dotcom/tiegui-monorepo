import { healthIncident } from "@/lib/system-health-events";
import { Prisma, type LeadSourceChannel } from "@prisma/client";
import { NextResponse } from "next/server";
import { DUPEA_SOURCE, mirrorBooking, validBooking } from "@/lib/dupea-booking";
import { getClientIpFromHeaders } from "@/lib/auth-rate-limit";
import { hasLeadSeedSignal } from "@/lib/lead-seed-review";
import { scheduleWorkspacePush } from "@/lib/workspace-push";
import { createBuyerProjectForWebsiteLead } from "@/lib/buyer-projects";
import { decryptIntegrationToken } from "@/lib/integrations/crypto";
import { prisma } from "@/lib/prisma";
import { recordManualSmsConsentChange } from "@/lib/sms-consent";
import {
  classifyWebsiteLeadReceiptReplay,
  hashWebsiteLeadRequestBody,
  hashWebsiteLeadSourceSecret,
  normalizeWebsiteLeadPayload,
  parseWebsiteLeadAuthHeaders,
  parseWebsiteLeadTimestamp,
  validateWebsiteLeadOrigin,
  verifyWebsiteLeadSignature,
  type NormalizedWebsiteLeadPayload,
  WEBSITE_LEAD_MAX_BODY_BYTES,
} from "@/lib/public-website-leads";
import { findRecentWebsiteIntakeLead, lockInboundLeadPhone } from "@/lib/website-intake-dedupe";
import { checkSlidingWindowLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

class WebsiteLeadRouteError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type VerifiedWebsiteLeadSource = {
  id: string;
  orgId: string;
  portalVertical: "CONTRACTOR" | "HOMEBUILDER";
  encryptedSecret: string;
  hashedSecret: string;
  allowedOrigin: string | null;
  rateLimitKey: string | null;
};

type NormalizedPayload = NormalizedWebsiteLeadPayload;

function jsonError(
  message: string,
  status: number,
  extraHeaders?: HeadersInit,
) {
  return NextResponse.json(
    { ok: false, error: message },
    {
      status,
      headers: extraHeaders,
    },
  );
}

function inferSourceChannel(
  attribution: Record<string, string>,
): LeadSourceChannel {
  const utmSource = (attribution.utm_source || attribution.utmSource || "")
    .trim()
    .toLowerCase();
  const utmMedium = (attribution.utm_medium || attribution.utmMedium || "")
    .trim()
    .toLowerCase();
  const paidMedium = [
    "cpc",
    "ppc",
    "paid",
    "paid_social",
    "paid-social",
  ].includes(utmMedium);

  if (
    ["facebook", "instagram", "meta"].includes(utmSource) ||
    attribution.fbclid
  ) {
    return "META_ADS";
  }

  if (utmSource === "google" || (paidMedium && utmSource)) {
    return "GOOGLE_ADS";
  }

  if (utmMedium === "organic" || utmSource === "organic") {
    return "ORGANIC";
  }

  return "OTHER";
}

function buildLeadNote(input: NormalizedPayload) {
  const listing = input.listingContext;
  const lines = [
    "Website inquiry from signed website lead source.",
    input.reason ? `Reason: ${input.reason}` : null,
    input.buildCity ? `Build city: ${input.buildCity}` : null,
    input.buildZip ? `Build ZIP: ${input.buildZip}` : null,
    input.buildAddress ? `Build address: ${input.buildAddress}` : null,
    input.buildParcel ? `Build parcel: ${input.buildParcel}` : null,
    input.budgetRange ? `Budget range: ${input.budgetRange}` : null,
    input.financingNeeded ? `Financing: ${input.financingNeeded}` : null,
    input.timeline ? `Timeline: ${input.timeline}` : null,
    listing?.title ? `Selected home: ${listing.title}` : null,
    listing?.homeType ? `Home type: ${listing.homeType}` : null,
    listing?.priceLabel ? `Price reference: ${listing.priceLabel}` : null,
    listing?.sqft ? `Square feet: ${listing.sqft.toLocaleString()}` : null,
    input.listingSlug ? `Listing slug: ${input.listingSlug}` : null,
    input.sourcePath ? `Source path: ${input.sourcePath}` : null,
    input.pageTitle ? `Page title: ${input.pageTitle}` : null,
    input.phoneCallback ? `Phone callback requested: ${input.phoneCallback.text}` : null,
    input.phoneCallback ? `Phone callback requested at: ${input.phoneCallback.requestedAt}` : null,
    input.phoneCallback ? `Phone callback request version: ${input.phoneCallback.version}` : null,
    `SMS opt-in: ${input.smsOptIn ? "Yes" : "No"}`,
    input.smsConsentVersion ? `SMS consent version: ${input.smsConsentVersion}` : null,
    input.smsOptIn && input.smsConsentText
      ? `SMS consent text: ${input.smsConsentText}`
      : null,
    input.smsOptIn && input.smsConsentCapturedAt
      ? `SMS consent captured at: ${input.smsConsentCapturedAt}`
      : null,
    input.smsOptIn && input.smsConsentPageUrl
      ? `SMS consent page: ${input.smsConsentPageUrl}`
      : null,
    input.message ? ["", input.message].join("\n") : null,
    Object.keys(input.attribution).length
      ? [
          "",
          "Attribution:",
          ...Object.entries(input.attribution).map(
            ([key, value]) => `${key}: ${value}`,
          ),
        ].join("\n")
      : null,
  ].filter(Boolean);

  return lines.join("\n").slice(0, 5000);
}

function getPublicBaseUrl(req: Request): string {
  const forwardedProto = req.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const forwardedHost = req.headers
    .get("x-forwarded-host")
    ?.split(",")[0]
    ?.trim();
  if (forwardedHost) {
    return `${forwardedProto || "https"}://${forwardedHost}`;
  }
  return new URL(req.url).origin;
}

function parseConsentCapturedAt(value: string): Date {
  const parsed = value ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : new Date();
}

async function enforceRateLimit(input: {
  identifier: string;
  prefix: string;
  limit: number;
  windowSeconds: number;
}): Promise<NextResponse | null> {
  const rate = await checkSlidingWindowLimit(input);
  if (rate.ok) return null;

  return jsonError("Too many website lead requests. Try again shortly.", 429, {
    "Retry-After": String(rate.retryAfterSeconds),
  });
}

async function readLimitedBody(req: Request): Promise<string> {
  const contentLength = req.headers.get("content-length");
  if (contentLength) {
    const parsedLength = Number(contentLength);
    if (
      Number.isFinite(parsedLength) &&
      parsedLength > WEBSITE_LEAD_MAX_BODY_BYTES
    ) {
      throw new WebsiteLeadRouteError(
        "Website lead payload is too large.",
        413,
      );
    }
  }

  const rawBody = await req.text();
  if (Buffer.byteLength(rawBody, "utf8") > WEBSITE_LEAD_MAX_BODY_BYTES) {
    throw new WebsiteLeadRouteError("Website lead payload is too large.", 413);
  }

  return rawBody;
}

async function loadVerifiedSource(
  sourceId: string,
): Promise<VerifiedWebsiteLeadSource> {
  const source = await prisma.websiteLeadSource.findUnique({
    where: { id: sourceId },
    select: {
      id: true,
      orgId: true,
      encryptedSecret: true,
      hashedSecret: true,
      allowedOrigin: true,
      active: true,
      rateLimitKey: true,
      org: {
        select: {
          id: true,
          portalVertical: true,
        },
      },
    },
  });

  if (!source) {
    throw new WebsiteLeadRouteError("Unknown website lead source.", 401);
  }
  if (!source.active) {
    throw new WebsiteLeadRouteError("Website lead source is inactive.", 403);
  }
  if (!source.org) {
    throw new WebsiteLeadRouteError(
      "Website lead source organization is missing.",
      404,
    );
  }

  return {
    id: source.id,
    orgId: source.orgId,
    portalVertical: source.org.portalVertical,
    encryptedSecret: source.encryptedSecret,
    hashedSecret: source.hashedSecret,
    allowedOrigin: source.allowedOrigin,
    rateLimitKey: source.rateLimitKey,
  };
}

async function createLeadForSubmission(input: {
  source: VerifiedWebsiteLeadSource;
  idempotencyKey: string;
  requestHash: string;
  payload: NormalizedPayload;
  publicBaseUrl: string;
}): Promise<{
  status: 200 | 201;
  leadId: string;
  customerId: string;
  buyerProjectId?: string;
  projectTrackingUrl?: string;
  matchedExistingLead?: boolean;
}> {
  try {
    return await prisma.$transaction(async (tx) => {
      const at = new Date();
      const { phoneE164 } = input.payload;
      if (phoneE164) await lockInboundLeadPhone(tx, input.source.orgId, phoneE164);

      const existingReceipt = await tx.websiteLeadSubmissionReceipt.findUnique({
        where: {
          sourceId_idempotencyKey: {
            sourceId: input.source.id,
            idempotencyKey: input.idempotencyKey,
          },
        },
        select: {
          requestHash: true,
          createdLeadId: true,
          createdCustomerId: true,
          createdBuyerProjectId: true,
        },
      });
      const replayState = classifyWebsiteLeadReceiptReplay(
        existingReceipt,
        input.requestHash,
      );
      if (replayState === "conflict") {
        throw new WebsiteLeadRouteError(
          "Idempotency key already used with a different request.",
          409,
        );
      }
      if (replayState === "pending") {
        throw new WebsiteLeadRouteError(
          "Idempotent submission is already being processed.",
          409,
        );
      }
      if (
        replayState === "duplicate" &&
        existingReceipt?.createdLeadId &&
        existingReceipt.createdCustomerId
      ) {
        return {
          status: 200,
          leadId: existingReceipt.createdLeadId,
          customerId: existingReceipt.createdCustomerId,
          buyerProjectId: existingReceipt.createdBuyerProjectId || undefined,
        };
      }

      const receipt = await tx.websiteLeadSubmissionReceipt.create({
        data: {
          sourceId: input.source.id,
          orgId: input.source.orgId,
          idempotencyKey: input.idempotencyKey,
          requestHash: input.requestHash,
        },
        select: { id: true },
      });

      // A missing phone must never match an unrelated customer with a null number.
      // Signed receipt keys still make retries of the same request idempotent.
      const repeat = phoneE164 ? await findRecentWebsiteIntakeLead(tx, {
        orgId: input.source.orgId,
        phoneE164,
        at,
        name: input.payload.name,
        reason: input.payload.reason,
        message: input.payload.message,
      }) : null;
      const matchedCustomer = repeat?.lead.customerId
        ? await tx.customer.findFirst({
            where: { id: repeat.lead.customerId, orgId: input.source.orgId },
            select: { id: true, name: true, email: true },
          })
        : null;

      const existingCustomer = matchedCustomer || (phoneE164 ? await tx.customer.findFirst({
        where: {
          orgId: input.source.orgId,
          phoneE164,
          ...(repeat ? { name: { equals: input.payload.name, mode: "insensitive" } } : {}),
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, name: true, email: true },
      }) : null);

      const customer = existingCustomer
        ? repeat ? existingCustomer : await tx.customer.update({
            where: { id: existingCustomer.id },
            data: {
              name: existingCustomer.name || input.payload.name,
              email: existingCustomer.email || input.payload.email || null,
            },
            select: { id: true },
          })
        : await tx.customer.create({
            data: {
              orgId: input.source.orgId,
              name: input.payload.name,
              phoneE164,
              email: input.payload.email || null,
            },
            select: { id: true },
          });

      const sourceChannel = inferSourceChannel(input.payload.attribution);
      const utmSource =
        input.payload.attribution.utm_source ||
        input.payload.attribution.utmSource ||
        null;
      const utmMedium =
        input.payload.attribution.utm_medium ||
        input.payload.attribution.utmMedium ||
        null;
      const utmCampaign =
        input.payload.attribution.utm_campaign ||
        input.payload.attribution.utmCampaign ||
        null;
      const sourceDetail = [
        input.payload.reason || "Website inquiry",
        input.payload.listingSlug
          ? `listing:${input.payload.listingSlug}`
          : null,
        input.payload.sourcePath || null,
      ]
        .filter(Boolean)
        .join(" | ")
        .slice(0, 500);
      const note = buildLeadNote(input.payload);

      const lead = repeat ? repeat.lead : await tx.lead.create({
        data: {
          orgId: input.source.orgId,
          customerId: customer.id,
          contactName: input.payload.name,
          phoneE164,
          city: input.payload.buildCity || null,
          intakeLocationText:
            input.payload.buildAddress || input.payload.buildParcel || null,
          sourceType: "ORGANIC",
          sourceChannel,
          sourceDetail: sourceDetail || null,
          utmSource,
          utmMedium,
          utmCampaign,
          businessType: input.payload.reason || null,
          leadSource: "FORM",
          lastInboundAt: new Date(),
          notes: note,
        },
        select: { id: true },
      });

      if (repeat) {
        await tx.lead.updateMany({
          where: { id: lead.id, orgId: input.source.orgId, OR: [{ lastInboundAt: null }, { lastInboundAt: { lt: at } }] },
          data: { lastInboundAt: at },
        });
      }
      await tx.leadNote.create({
        data: {
          orgId: input.source.orgId,
          leadId: lead.id,
          body: repeat
            ? [
                repeat.conflict
                  ? "Repeat website inquiry — name or service differs; review before contacting."
                  : "Repeat website inquiry — matched by phone.",
                `Submitted name: ${input.payload.name}`,
                input.payload.email ? `Submitted email: ${input.payload.email}` : null,
                note,
              ].filter(Boolean).join("\n")
            : note,
        },
      });

      if (input.payload.phoneCallback) {
        await tx.lead.updateMany({
          where: {
            id: lead.id, orgId: input.source.orgId,
            OR: [{ manualFollowUpAt: null }, { manualFollowUpAt: { gt: at } }],
          },
          data: { manualFollowUpAt: at },
        });
      }

      if (phoneE164 && input.payload.smsOptIn && (!repeat || (repeat.sameNamedContact && !repeat.conflict && !repeat.incomingIsSeed))) {
        await recordManualSmsConsentChange({
          client: tx,
          orgId: input.source.orgId,
          phoneE164,
          leadId: lead.id,
          customerId: customer.id,
          status: "OPTED_IN",
          keyword: "WEB_FORM",
          body: input.payload.smsConsentText,
          occurredAt: parseConsentCapturedAt(
            input.payload.smsConsentCapturedAt,
          ),
          metadataJson: {
            consentMethod: "signed_website_lead_form",
            websiteLeadSourceId: input.source.id,
            websiteLeadIdempotencyKey: input.idempotencyKey,
            smsConsentText: input.payload.smsConsentText,
            ...(input.payload.smsConsentVersion ? {
              smsConsentVersion: input.payload.smsConsentVersion,
              smsConsentScope: "website_inquiry",
            } : {}),
            smsConsentCapturedAt: input.payload.smsConsentCapturedAt || null,
            smsConsentPageUrl: input.payload.smsConsentPageUrl || null,
            sourcePath: input.payload.sourcePath || null,
          },
        });
      }

      const buyerProject =
        !repeat && input.source.portalVertical === "HOMEBUILDER"
          ? await createBuyerProjectForWebsiteLead({
              tx,
              orgId: input.source.orgId,
              customerId: customer.id,
              leadId: lead.id,
              payload: input.payload,
              publicBaseUrl: input.publicBaseUrl,
            })
          : null;

      await tx.websiteLeadSubmissionReceipt.update({
        where: { id: receipt.id },
        data: {
          createdLeadId: lead.id,
          createdCustomerId: customer.id,
          createdBuyerProjectId: buyerProject?.buyerProjectId || null,
        },
      });

      await tx.websiteLeadSource.update({
        where: { id: input.source.id },
        data: { lastUsedAt: new Date() },
      });

      if (!repeat && !hasLeadSeedSignal({
        contactName: input.payload.name,
        businessType: input.payload.reason,
        notes: input.payload.message,
      })) {
        await scheduleWorkspacePush({ orgId: input.source.orgId, kind: "lead", eventId: lead.id }, tx);
      }

      return {
        status: repeat ? 200 : 201,
        matchedExistingLead: Boolean(repeat),
        leadId: lead.id,
        customerId: customer.id,
        buyerProjectId: buyerProject?.buyerProjectId,
        projectTrackingUrl: buyerProject?.projectTrackingUrl,
      };
    });
  } catch (error) {
    if (error instanceof WebsiteLeadRouteError) {
      throw error;
    }
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      const receipt = await prisma.websiteLeadSubmissionReceipt.findUnique({
        where: {
          sourceId_idempotencyKey: {
            sourceId: input.source.id,
            idempotencyKey: input.idempotencyKey,
          },
        },
        select: {
          requestHash: true,
          createdLeadId: true,
          createdCustomerId: true,
          createdBuyerProjectId: true,
        },
      });
      const replayState = classifyWebsiteLeadReceiptReplay(
        receipt,
        input.requestHash,
      );
      if (
        replayState === "duplicate" &&
        receipt?.createdLeadId &&
        receipt.createdCustomerId
      ) {
        return {
          status: 200,
          leadId: receipt.createdLeadId,
          customerId: receipt.createdCustomerId,
          buyerProjectId: receipt.createdBuyerProjectId || undefined,
        };
      }
      throw new WebsiteLeadRouteError(
        replayState === "conflict"
          ? "Idempotency key already used with a different request."
          : "Idempotent submission is already being processed.",
        409,
      );
    }
    throw error;
  }
}

export async function POST(req: Request) {
  let submission: string | undefined;
  try {
    const ipRateLimit = await enforceRateLimit({
      identifier: getClientIpFromHeaders(req),
      prefix: "rl:public:website-leads:ip",
      limit: 60,
      windowSeconds: 60,
    });
    if (ipRateLimit) return ipRateLimit;

    const authHeaders = parseWebsiteLeadAuthHeaders(req.headers);
    if (!authHeaders.ok) {
      return jsonError(authHeaders.error, authHeaders.status);
    }

    const timestamp = parseWebsiteLeadTimestamp(authHeaders.value.timestamp);
    if (!timestamp.ok) {
      return jsonError(timestamp.error, timestamp.status);
    }

    const rawBody = await readLimitedBody(req);
    const requestHash = hashWebsiteLeadRequestBody(rawBody);
    const source = await loadVerifiedSource(authHeaders.value.sourceId);

    const sourceRateLimit = await enforceRateLimit({
      identifier: source.rateLimitKey || source.id,
      prefix: "rl:public:website-leads:source",
      limit: 20,
      windowSeconds: 60,
    });
    if (sourceRateLimit) return sourceRateLimit;

    const origin = validateWebsiteLeadOrigin({
      allowedOrigin: source.allowedOrigin,
      originHeader: req.headers.get("origin"),
      refererHeader: req.headers.get("referer"),
    });
    if (!origin.ok) {
      return jsonError(origin.error, origin.status);
    }

    const plaintextSecret = decryptIntegrationToken(source.encryptedSecret);
    if (hashWebsiteLeadSourceSecret(plaintextSecret) !== source.hashedSecret) {
      return jsonError("Website lead source secret is misconfigured.", 500);
    }

    const signatureOk = verifyWebsiteLeadSignature({
      secret: plaintextSecret,
      timestamp: authHeaders.value.timestamp,
      sourceId: source.id,
      rawBody,
      signature: authHeaders.value.signature,
    });
    if (!signatureOk) {
      return jsonError("Invalid website lead signature.", 401);
    }

    const parsedBody = JSON.parse(rawBody) as unknown;
    if (source.id === DUPEA_SOURCE && parsedBody && typeof parsedBody === "object" && "booking" in parsedBody) {
      const { booking, ...contact } = parsedBody;
      const key = authHeaders.value.idempotencyKey;
      if (!validBooking(booking, key)) return jsonError("Invalid booking.", 400);
      const normalized = normalizeWebsiteLeadPayload(contact);
      if (!normalized.ok) return jsonError(normalized.error, normalized.status);
      submission = JSON.stringify([source.id, key]);
      const result = await prisma.$transaction(async tx => {
        await lockInboundLeadPhone(tx, source.orgId, normalized.value.phoneE164);
        return mirrorBooking(tx, source.orgId, normalized.value, booking, requestHash);
      });
      await healthIncident("WEBSITE_INTAKE", submission, false);
      return NextResponse.json({ok:true, sourceId:source.id, bookingKey:key, ...result});
    }
    const payload = normalizeWebsiteLeadPayload(parsedBody, source);
    if (!payload.ok) {
      return jsonError(payload.error, payload.status);
    }

    submission = JSON.stringify([source.id, authHeaders.value.idempotencyKey]);
    const result = await createLeadForSubmission({
      source,
      idempotencyKey: authHeaders.value.idempotencyKey,
      requestHash,
      payload: payload.value,
      publicBaseUrl: getPublicBaseUrl(req),
    });

    await healthIncident("WEBSITE_INTAKE", submission, false);
    return NextResponse.json(
      {
        ok: true,
        leadId: result.leadId,
        customerId: result.customerId,
        buyerProjectId: result.buyerProjectId,
        projectTrackingUrl: result.projectTrackingUrl,
        sourceId: source.id,
        duplicate: result.status === 200 && !result.matchedExistingLead,
        matchedExistingLead: result.matchedExistingLead || undefined,
      },
      { status: result.status },
    );
  } catch (error) {
    if (submission && (!(error instanceof WebsiteLeadRouteError) || error.status >= 500)) {
      await healthIncident("WEBSITE_INTAKE", submission, true);
    }
    if (error instanceof WebsiteLeadRouteError) {
      return jsonError(error.message, error.status);
    }
    if (error instanceof SyntaxError) {
      return jsonError("Invalid JSON payload.", 400);
    }

    return jsonError("Website lead intake failed.", 500);
  }
}
