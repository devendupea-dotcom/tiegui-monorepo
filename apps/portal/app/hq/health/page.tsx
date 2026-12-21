import { requireInternalUser } from "@/lib/session";
import HealthDashboard from "./health-dashboard";

export const dynamic = "force-dynamic";

export default async function SystemHealthPage() {
  await requireInternalUser("/hq/health");
  return <HealthDashboard />;
}
