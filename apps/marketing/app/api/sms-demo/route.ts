import { BodyTooLarge, readBody } from "../../../lib/request-body";
import { createHmac } from "node:crypto";
import { NextResponse } from "next/server";
export const maxDuration = 45;
export async function POST(req: Request) {
  const error = (message: string, status: number) =>
    NextResponse.json({ ok: false, error: message }, { status });
  if (process.env.SMS_DEMO_ENABLED !== "true")
    return error(
      "The live texting demo is not available yet. Try the on-page examples.",
      503,
    );
  const secret = process.env.SMS_DEMO_SHARED_SECRET;
  const endpoint = process.env.SMS_DEMO_START_ENDPOINT;
  if (
    !secret ||
    !endpoint ||
    !/^https:\/\/app\.tieguisolutions\.com\/api\/public\/sms-demo\/start$/.test(
      endpoint,
    )
  )
    return error("The live demo is unavailable.", 503);
  if (req.headers.get("origin") !== "https://www.tieguisolutions.com")
    return error("Invalid request origin.", 403);
  try {
    const raw = await readBody(req, 4096);
    const input = JSON.parse(raw);
    if (input.websiteTrap) return error("Unable to process request.", 400);
    const ip = req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
    if (!ip) return error("Unable to verify this request.", 403);
    const payload = JSON.stringify({
      scenario: input.scenario,
      phone: input.phone,
      consent: input.consent,
      consentVersion: "sms-demo-v1",
      token: input.token,
      requestId: input.requestId,
      ipHash: createHmac("sha256", secret).update(ip).digest("hex"),
    });
    const timestamp = String(Date.now());
    const signature = createHmac("sha256", secret)
      .update(`${timestamp}.${payload}`)
      .digest("hex");
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Demo-Time": timestamp,
        "X-Demo-Signature": signature,
      },
      body: payload,
      redirect: "error",
      signal: AbortSignal.timeout(35000),
    });
    const data = await res.json();
    return NextResponse.json(
      { ok: data.ok === true, ...(data.error ? { error: data.error } : {}) },
      { status: res.status },
    );
  } catch (cause) {
    if (cause instanceof BodyTooLarge) return error("Request too large.", 413);
    if (cause instanceof SyntaxError) return error("Invalid request.", 400);
    return error(
      "We couldn’t confirm the text was sent. Check your phone before trying again.",
      502,
    );
  }
}
