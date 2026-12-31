export function checked(input: Buffer): Promise<Buffer>;
export function format(
  input: Buffer,
): "jpeg" | "png" | "webp" | "heif" | "gif" | "tiff" | undefined;
export const geo: RegExp;
