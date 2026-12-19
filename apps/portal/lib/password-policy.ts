export const MIN_PASSWORD_LENGTH = 15;
export const MAX_PASSWORD_BYTES = 72;
export const PASSWORD_POLICY_MESSAGE =
  `Use at least ${MIN_PASSWORD_LENGTH} characters and at most ${MAX_PASSWORD_BYTES} UTF-8 bytes. Some characters take more than one byte.`;

export function isPasswordWithinPolicy(password: string): boolean {
  // bcrypt only consumes the first 72 bytes. Never silently truncate a new
  // password. Existing accounts still verify with the original login flow.
  if (password.length > MAX_PASSWORD_BYTES || Array.from(password).length < MIN_PASSWORD_LENGTH) return false;
  return new TextEncoder().encode(password).byteLength <= MAX_PASSWORD_BYTES;
}
