export type ImageUploadIssue = "empty" | "type" | "size";

export function validateImageUpload(
  file: { size: number; type: string },
  purpose: "field-notes" | "job-photo",
): ImageUploadIssue | null {
  if (file.size <= 0) return "empty";
  const types =
    purpose === "field-notes"
      ? ["image/jpeg", "image/png", "image/webp"]
      : ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
  if (!types.includes(file.type.toLowerCase())) return "type";
  if (file.size > (purpose === "field-notes" ? 8 : 12) * 1024 * 1024)
    return "size";
  return null;
}
