import { NextResponse } from "next/server";
import {
  AppApiError,
  assertOrgReadAccess,
  requireAppApiActor,
  resolveActorOrgId,
} from "@/lib/app-api-permissions";
import { prisma } from "@/lib/prisma";
import {
  normalizeScopedReferenceQuery,
  SCOPED_REFERENCE_LIMIT,
} from "@/lib/scoped-reference-picker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const actor = await requireAppApiActor();
    const params = new URL(req.url).searchParams;
    const orgId = await resolveActorOrgId({
      actor,
      requestedOrgId: params.get("orgId"),
    });
    assertOrgReadAccess(actor, orgId);
    const query = normalizeScopedReferenceQuery(params.get("q") || "");
    if (query.length < 2) return NextResponse.json({ ok: true, leads: [] });
    const match = { contains: query, mode: "insensitive" as const };
    const digits = query.replace(/\D/g, "");
    const leadRows = await prisma.lead.findMany({
      where: {
        orgId,
        OR: [
          { contactName: match },
          { businessName: match },
          ...(digits.length >= 3 && /^[+0-9(). -]+$/.test(query) ? [{ phoneE164: { contains: digits } }] : []),
        ],
      },
      select: {
        id: true,
        contactName: true,
        businessName: true,
        phoneE164: true,
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: SCOPED_REFERENCE_LIMIT,
    });
    return NextResponse.json({
      ok: true,
      leads: leadRows.map(({ id, contactName, businessName, phoneE164 }) => ({
        id,
        label: contactName || businessName || phoneE164,
        customerName: contactName || businessName || "",
        phoneE164,
      })),
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof AppApiError
            ? error.message
            : "Lead lookup unavailable.",
      },
      { status: error instanceof AppApiError ? error.status : 500 },
    );
  }
}
