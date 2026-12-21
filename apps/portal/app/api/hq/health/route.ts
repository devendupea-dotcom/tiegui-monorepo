import type { NextRequest } from "next/server";
import { healthError, healthOperator, healthResponse } from "@/lib/health-access";
import { getRequestLocale } from "@/lib/i18n";
import { systemHealthReport } from "@/lib/system-health";

export async function GET(request: NextRequest) {
  try {
    if (!await healthOperator()) return healthError(403);
    const summary = request.nextUrl.searchParams.get("summary") === "1";
    const report = await systemHealthReport(await getRequestLocale(), summary);
    return healthResponse(summary ? { count: report.issues.filter(item => item.status !== "unknown").length } : report);
  } catch {
    return healthError(503);
  }
}
