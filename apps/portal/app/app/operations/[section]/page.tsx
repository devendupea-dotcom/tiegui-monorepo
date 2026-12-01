import { notFound, redirect } from "next/navigation";
import { resolveLegacyOperationsLink } from "@/lib/legacy-operations-links";

export default async function LegacyOperationsLink(props: {
  params: Promise<{ section: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ section }, query] = await Promise.all([props.params, props.searchParams]);
  const target = resolveLegacyOperationsLink(section, query);
  if (!target) notFound();
  redirect(target);
}
