import type { Attachment } from "resend";
import { prisma } from "./prisma";
import { assertStagingSafety } from "./staging-safety";
import { randomUUID } from "node:crypto";

export function isEmailDeliveryConfigured(): boolean {
  assertStagingSafety();
  return true; // Captured locally, never delivered.
}

export async function sendEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  from?: string;
  attachments?: Attachment[];
  idempotencyKey?: string;
  timeoutMs?: number;
}): Promise<void> {
  assertStagingSafety();
  // Do not retain message bodies, tokens, or attachments; test recipients/subjects only.
  await prisma.$executeRaw`INSERT INTO "StagingEmailCapture" ("id", "recipient", "subject", "attachmentCount")
    VALUES (${randomUUID()}, ${params.to}, ${params.subject}, ${params.attachments?.length ?? 0})`;
}
