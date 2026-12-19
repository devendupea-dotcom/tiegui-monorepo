"use client";

import { useSearchParams } from "next/navigation";
import { workspaceNavigationContext } from "@/lib/workspace-tools";

export default function WorkspaceTitle({ names, defaultOrgId, fallback }: {
  names: { id: string; name: string }[];
  defaultOrgId: string | null;
  fallback: string;
}) {
  const { orgId } = workspaceNavigationContext(useSearchParams(), defaultOrgId);
  const name = names.find((org) => org.id === orgId)?.name || fallback;
  return <p title={name}>{name}</p>;
}
