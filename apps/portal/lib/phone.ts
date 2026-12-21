export function normalizeE164(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("+")) {
    const digits = trimmed.slice(1).replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) return null;
    return `+${digits}`;
  }

  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) {
    return `+1${digits}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return `+${digits}`;
  }

  return null;
}

// Manual entry may include common formatting, but should not silently strip
// letters, extensions or multiple plus signs into a different customer's number.
export function normalizeManualLeadPhone(value: string): string | null {
  const input = value.trim();
  if (!/^\+?[\d().\s-]+$/.test(input)) return null;
  const normalized = normalizeE164(input);
  return normalized && /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}
