import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

export function inboxServerError(operation: string, error: unknown, message: string) {
  const reference = randomUUID();
  // Error messages/stacks can contain query values and customer data.
  // Record a safe database error code and a correlation reference instead.
  const code = error && typeof error === "object" && "code" in error &&
    typeof error.code === "string" && /^P\d{4}$/.test(error.code) ? error.code : undefined;
  console.error("Inbox request failed", { operation, reference, code });
  return NextResponse.json({ ok: false, error: `${message} Reference: ${reference}`, reference }, { status: 500 });
}
