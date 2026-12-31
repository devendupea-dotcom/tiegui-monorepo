// Intentionally no runtime override. Resuming requires separate verification and a reviewed change.
export function messagingPausedForReview(org: { id: string; name?: string | null; legalName?: string | null }) {
  return (
    org.id === process.env.ENDEAVOR_ORG_ID?.trim() ||
    [org.name, org.legalName].some((name) =>
      /^endeavor homes (?:nw|northwest)(?: llc)?$/.test(
        (name || "").toLowerCase().replace(/[.,]/g, "").replace(/\s+/g, " ").trim(),
      ),
    )
  );
}
