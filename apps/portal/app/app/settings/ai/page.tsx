import { redirect } from "next/navigation";
import { requireSessionUser } from "@/lib/session";
import ClaudePanel from "./claude-panel";

export const dynamic = "force-dynamic";

export default async function PersonalAiPage() {
  // This connection belongs to the signed-in person across workspaces.
  const user = await requireSessionUser("/app/settings/ai");
  if (!user.id) redirect("/login?next=%2Fapp%2Fsettings%2Fai");
  return <ClaudePanel key={user.id} actorId={user.id} />;
}
