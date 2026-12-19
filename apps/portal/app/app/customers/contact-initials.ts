export function contactInitials(name: string | null) {
  const parts = name?.trim().split(/\s+/).filter(Boolean) ?? [];
  return parts.slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase() || "·";
}
