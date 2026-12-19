import { BodyTooLarge, readBody } from "../../../lib/request-body";
import { NextRequest, NextResponse } from "next/server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
const ready = () =>
  !!(
    process.env.SITE_AI_ENDPOINT?.startsWith("https://") &&
    process.env.SITE_AI_SECRET
  );
export async function GET() {
  if (!ready()) return NextResponse.json({ ready: false }, { headers });
  try {
    const r = await fetch(process.env.SITE_AI_ENDPOINT!, {
      headers: { Authorization: `Bearer ${process.env.SITE_AI_SECRET}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    void r.body?.cancel().catch(() => {});
    return NextResponse.json({ ready: r.ok }, { headers });
  } catch {
    return NextResponse.json({ ready: false }, { headers });
  }
}
export async function POST(request: NextRequest) {
  if (!ready())
    return NextResponse.json(
      { error: "Live chat is being connected. Explore the examples below." },
      { status: 503, headers },
    );
  const origin = request.headers.get("origin");
  if (
    !origin ||
    ![
      "https://www.tieguisolutions.com",
      "https://tieguisolutions.com",
      ...(process.env.NODE_ENV === "development"
        ? ["http://localhost:3038"]
        : []),
    ].includes(origin)
  )
    return NextResponse.json(
      { error: "Please use the demo on our website." },
      { status: 403, headers },
    );
  const ip = process.env.VERCEL
    ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim()
    : "local-preview";
  if (!ip)
    return NextResponse.json(
      { error: "Unable to verify this request." },
      { status: 503, headers },
    );
  try {
    const text = await readBody(request, 12000);
    const r = await fetch(process.env.SITE_AI_ENDPOINT!, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.SITE_AI_SECRET}`,
        "Content-Type": "application/json",
        "X-Demo-Visitor": ip,
      },
      body: text,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(25000),
    });
    if (!r.ok) {
      void r.body?.cancel().catch(() => {});
      return NextResponse.json(
        { error: "Assistant unavailable. Please try later." },
        { status: r.status === 429 ? 429 : 502, headers },
      );
    }
    const data = await r.json();
    if (typeof data?.reply !== "string" || !data.reply.trim()) {
      return NextResponse.json(
        { error: "Assistant unavailable. Please try later." },
        { status: 502, headers },
      );
    }
    return NextResponse.json({ reply: data.reply.slice(0, 1200) }, { headers });
  } catch (error) {
    if (error instanceof BodyTooLarge)
      return NextResponse.json(
        { error: "Message too long." },
        { status: 413, headers },
      );
    return NextResponse.json(
      { error: "Assistant unavailable. Please try later." },
      { status: 503, headers },
    );
  }
}
