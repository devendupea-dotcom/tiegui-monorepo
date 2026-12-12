"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ComponentProps } from "react";
import { buildWorkspaceHref, workspaceNavigationContext } from "@/lib/workspace-tools";

type Props = Omit<ComponentProps<typeof Link>, "href"> & {
  href: string;
  defaultOrgId?: string | null;
};

export default function WorkspaceLink({ href, defaultOrgId, ...props }: Props) {
  const searchParams = useSearchParams();
  return <Link {...props} href={buildWorkspaceHref(href, workspaceNavigationContext(searchParams, defaultOrgId))} />;
}
