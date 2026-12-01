export type ConversationContextMessage = {
  direction: "INBOUND" | "OUTBOUND";
  body: string;
  status?: "QUEUED" | "SENT" | "DELIVERED" | "FAILED" | null;
};

/** Input is newest first. Bound both history length and message size before model use. */
export function buildRecentConversationContext(
  messages: ConversationContextMessage[],
) {
  return messages
    .filter(
      (message) =>
        message.direction === "INBOUND" ||
        message.status === "SENT" ||
        message.status === "DELIVERED",
    )
    .slice(0, 8)
    .reverse()
    .map((message) => ({
      role:
        message.direction === "INBOUND"
          ? ("customer" as const)
          : ("business" as const),
      text: message.body.replace(/\s+/g, " ").trim().slice(0, 800),
    }))
    .filter((message) => message.text.length > 0);
}
