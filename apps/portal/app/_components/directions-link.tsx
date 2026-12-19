import { buildDirectionsHref } from "@/lib/lead-location";

export default function DirectionsLink({
  address,
  className = "btn secondary",
}: {
  address: string | null | undefined;
  className?: string;
}) {
  const href = buildDirectionsHref(address);
  if (!href) return null;

  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      referrerPolicy="no-referrer"
    >
      Directions
    </a>
  );
}
