import { BodyTooLarge, readBody } from "../../../lib/request-body";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

const CONTACT_MAX_BODY_BYTES = 40 * 1024;
const DEFAULT_WEBSITE_LEAD_ENDPOINT =
  "https://app.tieguisolutions.com/api/public/website-leads";
const SMS_CONSENT_TEXT =
  "I agree to receive customer service and appointment text messages from TieGui Solutions at the phone number provided. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Mobile information will not be shared with third parties for marketing or promotional purposes. See our Privacy Policy and Terms.";

type ContactPayload = {
  servicePath?: unknown;
  projectBudget?: unknown;
  projectTiming?: unknown;
  decisionRole?: unknown;
  name?: unknown;
  company?: unknown;
  email?: unknown;
  phone?: unknown;
  challenge?: unknown;
  plannerBrief?: unknown;
  submissionId?: unknown;
  websiteTrap?: unknown;
  smsConsent?: unknown;
  sourcePath?: unknown;
  pageTitle?: unknown;
  referrer?: unknown;
  attribution?: unknown;
};

function jsonError(message: string, status: number) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

async function readLimitedJson(req: Request): Promise<ContactPayload> {
  const payload: unknown = JSON.parse(
    await readBody(req, CONTACT_MAX_BODY_BYTES),
  );
  if (!payload || typeof payload !== "object" || Array.isArray(payload))
    throw new Error("Invalid payload");
  return payload as ContactPayload;
}

function readString(
  input: ContactPayload,
  key: keyof ContactPayload,
  maxLength: number,
  required = false,
): string {
  const value = input[key];
  if (typeof value !== "string") {
    if (required) throw new Error(`missing_${String(key)}`);
    return "";
  }

  const trimmed = value.trim();
  if (required && !trimmed) throw new Error(`missing_${String(key)}`);
  if (trimmed.length > maxLength) throw new Error(`${String(key)}_too_long`);
  return trimmed;
}

function normalizeAttribution(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const output: Record<string, string> = {};
  for (const [key, entryValue] of Object.entries(value)) {
    const trimmedKey = key.trim();
    if (!trimmedKey || trimmedKey.length > 64 || typeof entryValue !== "string")
      continue;

    const trimmedValue = entryValue.trim();
    if (!trimmedValue) continue;
    output[trimmedKey] = trimmedValue.slice(0, 400);
  }

  return output;
}

function createWebsiteLeadSignature(input: {
  secret: string;
  timestamp: string;
  sourceId: string;
  rawBody: string;
}) {
  return createHmac("sha256", input.secret)
    .update(`${input.timestamp}.${input.sourceId}.${input.rawBody}`, "utf8")
    .digest("hex");
}

export async function POST(req: Request) {
  const endpoint =
    process.env.TIEGUI_WEBSITE_LEAD_ENDPOINT || DEFAULT_WEBSITE_LEAD_ENDPOINT;
  const sourceId = process.env.TIEGUI_WEBSITE_LEAD_SOURCE_ID;
  const secret = process.env.TIEGUI_WEBSITE_LEAD_SOURCE_SECRET;

  if (
    !sourceId ||
    !secret ||
    (process.env.NODE_ENV === "production" && !endpoint.startsWith("https://"))
  ) {
    return jsonError("Contact tracking is not configured.", 503);
  }

  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin)
    return jsonError("Invalid request origin.", 403);
  if (
    !req.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  ) {
    return jsonError("Expected a JSON request.", 415);
  }
  let input: ContactPayload;
  try {
    input = await readLimitedJson(req);
  } catch (error) {
    return error instanceof BodyTooLarge
      ? jsonError("Request is too large.", 413)
      : jsonError("Invalid request.", 400);
  }

  try {
    if (input.websiteTrap)
      return jsonError("Unable to process this request.", 400);
    const servicePath = readString(input, "servicePath", 30);
    if (servicePath && !["website", "content", "systems"].includes(servicePath))
      return jsonError("Choose a valid project focus.", 400);
    const projectBudget = readString(input, "projectBudget", 100);
    const projectTiming = readString(input, "projectTiming", 100);
    const decisionRole = readString(input, "decisionRole", 100);
    if (servicePath && (!projectBudget || !projectTiming || !decisionRole))
      return jsonError(
        "Complete your budget, timeline, and project role.",
        400,
      );
    const plannerBrief = readString(input, "plannerBrief", 2700);
    const submissionId = readString(input, "submissionId", 80);
    const name = readString(input, "name", 120, true);
    const company = readString(input, "company", 120, true);
    const email = readString(input, "email", 160, true);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return jsonError("Please enter a valid email address.", 400);
    const phone = readString(input, "phone", 40, true);
    const phoneDigits = phone.replace(/\D/g, "");
    const minimumDigits = phone.startsWith("+") ? 8 : 10;
    if (phoneDigits.length < minimumDigits || phoneDigits.length > 15) {
      return jsonError(
        "Please enter a complete phone number, including the area code.",
        400,
      );
    }
    const challenge = readString(input, "challenge", 3000, true);
    const sourcePath = readString(input, "sourcePath", 200);
    const pageTitle = readString(input, "pageTitle", 200);
    const referrer = readString(input, "referrer", 400);
    const smsOptIn = input.smsConsent === true;
    const attribution = normalizeAttribution(input.attribution);
    const requestOrigin =
      req.headers.get("origin") || process.env.NEXT_PUBLIC_SITE_URL || "";
    const pageUrl = requestOrigin
      ? `${requestOrigin}${sourcePath || "/contact"}`
      : sourcePath || "/contact";

    const leadPayload = {
      name,
      email,
      phone,
      reason: plannerBrief
        ? "TieGui project blueprint"
        : "TieGui lead path audit",
      message: [
        `Company: ${company}`,
        servicePath
          ? `Service: ${servicePath} | Budget: ${projectBudget} | Timing: ${projectTiming} | Role: ${decisionRole}`
          : null,
        referrer ? `Referrer: ${referrer}` : null,
        "",
        plannerBrief || challenge,
      ]
        .filter((line) => line !== null)
        .join("\n"),
      smsOptIn,
      smsConsentText: smsOptIn ? SMS_CONSENT_TEXT : "",
      smsConsentCapturedAt: smsOptIn ? new Date().toISOString() : "",
      smsConsentPageUrl: smsOptIn ? pageUrl : "",
      sourcePath: sourcePath || "/contact",
      pageTitle: pageTitle || "TieGui contact form",
      attribution: {
        ...attribution,
        company,
        service_path: servicePath,
        project_budget: projectBudget,
        project_timing: projectTiming,
        decision_role: decisionRole,
        referrer,
        lead_route: "organic_content_to_conversion_site",
        form_name: plannerBrief ? "project_planner" : "lead_path_audit",
      },
    };

    // Consent capture time is server-generated and must not change retry identity.
    // Keep reviewed content in the identity so an edited brief is a new submission.
    const retryBody = JSON.stringify({
      ...leadPayload,
      smsConsentCapturedAt: undefined,
    });
    const rawBody = JSON.stringify(leadPayload);
    const timestamp = new Date().toISOString();
    const signature = createWebsiteLeadSignature({
      secret,
      timestamp,
      sourceId,
      rawBody,
    });

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-TieGui-Source-Id": sourceId,
        "X-TieGui-Timestamp": timestamp,
        "X-TieGui-Signature": signature,
        "X-TieGui-Idempotency-Key":
          plannerBrief && submissionId
            ? `marketing-planner:${createHash("sha256").update(`${sourceId}:${submissionId}:${retryBody}`).digest("hex")}`
            : `marketing-contact:${randomUUID()}`,
        ...(requestOrigin ? { Origin: requestOrigin } : {}),
      },
      redirect: "error",
      body: rawBody,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });

    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      return jsonError(
        "Contact request could not be saved. Please try again.",
        502,
      );
    }

    const result = (await response.json()) as { ok?: boolean; leadId?: string };
    if (result.ok === false || !result.leadId) {
      return jsonError(
        "We could not confirm your brief was saved. Please try again.",
        502,
      );
    }
    // Save first. Retrying uses the same lead and email idempotency keys.
    let emailNotificationId: string | undefined;
    if (plannerBrief && process.env.PLANNER_EMAIL_ENABLED === "true") {
      const apiKey = process.env.RESEND_API_KEY?.trim();
      const from = process.env.PLANNER_EMAIL_FROM?.trim();
      try {
        if (!apiKey || !from)
          throw new Error("Email delivery is not configured");
        const notification = await fetch("https://api.resend.com/emails", {
          method: "POST",
          redirect: "error",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
            "Idempotency-Key": `planner-notification:${result.leadId}`,
          },
          body: JSON.stringify({
            from,
            to: ["admin@tieguisolutions.com"],
            reply_to: email,
            subject: `New project brief: ${company.replace(/[\r\n]/g, " ")}`,
            text: [
              "New TieGui project planner submission",
              `Name: ${name}`,
              `Company: ${company}`,
              `Email: ${email}`,
              `Phone: ${phone}`,
              "",
              plannerBrief,
              "",
              `Inquiry reference: ${result.leadId}`,
              "Saved in the TieGui inquiry system.",
            ].join("\n"),
          }),
          signal: AbortSignal.timeout(10000),
        });
        const receipt = (await notification.json()) as { id?: string };
        if (!notification.ok || !receipt.id)
          throw new Error("Email provider rejected notification");
        emailNotificationId = receipt.id;
      } catch {
        // Do not discard a saved lead or claim its notification was sent.
        console.error("Planner notification failed after lead was saved");
        return NextResponse.json(
          {
            ok: false,
            saved: true,
            error:
              "Your brief is saved, but the email notification could not be sent. Please try sending again; your saved inquiry will not be duplicated.",
          },
          { status: 502 },
        );
      }
    }
    return NextResponse.json({
      ok: true,
      emailNotificationSent: Boolean(emailNotificationId),
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("missing_")) {
      return jsonError("Please complete all required fields.", 400);
    }
    if (error instanceof Error && error.message.endsWith("_too_long")) {
      return jsonError("One of the fields is too long.", 400);
    }

    return jsonError(
      "Contact request could not be saved. Please try again.",
      500,
    );
  }
}
