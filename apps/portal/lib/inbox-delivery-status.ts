import { mapTwilioLifecycleStatus } from "./sms-lifecycle";
import type { MessageStatus } from "@prisma/client";
/** Linked message status is authoritative; event metadata is a send-time snapshot. */
export function resolveInboxDeliveryStatus(input: {
  messageStatus?: MessageStatus | null;
  metadataStatus?: string | null;
  providerStatus?: string | null;
}): string | undefined {
  return input.messageStatus || mapTwilioLifecycleStatus(input.providerStatus) || mapTwilioLifecycleStatus(input.metadataStatus) || undefined;
}
