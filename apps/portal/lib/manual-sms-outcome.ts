import type { MessageStatus } from "@prisma/client";

export type ManualSmsRecordedState =
  | "SENT" | "DELIVERED" | "QUEUED" | "SAVED_NOT_SENT" | "UNCONFIRMED" | "FAILED";

export function resolveManualSmsOutcome(input: {
  status: MessageStatus;
  providerMessageSid: string | null;
  providerAcceptedUnknown?: boolean;
}): { deliveryState: ManualSmsRecordedState; hasProviderAcceptance: boolean } {
  if (input.providerAcceptedUnknown) return { deliveryState: "UNCONFIRMED", hasProviderAcceptance: false };
  if (input.status === "FAILED") return { deliveryState: "FAILED", hasProviderAcceptance: false };
  if (!input.providerMessageSid) return {
    deliveryState: input.status === "QUEUED" ? "SAVED_NOT_SENT" : "UNCONFIRMED",
    hasProviderAcceptance: false,
  };
  return { deliveryState: input.status, hasProviderAcceptance: true };
}
