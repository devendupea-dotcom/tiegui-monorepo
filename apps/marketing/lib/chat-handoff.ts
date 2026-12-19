import type { Business } from "./planner";

export const CHAT_HANDOFF_KEY = "tiegui-chat-handoff-v1";
const DAY_MS = 24 * 60 * 60 * 1000;

export function makeChatHandoff(messages: { role: string; content: string }[]) {
  const notes = messages
    .filter((message) => message.role === "user")
    .map((message) => message.content.trim())
    .filter(Boolean)
    .join("\n\n");
  const industry = /auto shop|transmission|mechanic|car repair/i.test(notes)
    ? "Auto services"
    : /landscap|lawn|hardscap/i.test(notes)
      ? "Landscaping & trades"
      : /therapist|therapy practice|coaching/i.test(notes)
        ? "Therapy & coaching"
        : /real estate|realtor/i.test(notes)
          ? "Real estate"
          : "";
  // Leave pricing and timing in the notes. The planner asks visitors to
  // choose their own ranges before submitting a brief.
  return { business: { challenge: notes.slice(0, 1500), industry }, savedAt: Date.now() };
}

export function readChatHandoff(raw: string | null): Partial<Business> | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    const age = Date.now() - value?.savedAt;
    if (typeof value?.savedAt !== "number" || age < -60000 || age > DAY_MS) return null;
    const challenge = value.business?.challenge;
    if (typeof challenge !== "string" || !challenge.trim() || challenge.length > 1500) return null;
    // Recompute the industry so storage cannot fill unrelated form fields.
    return makeChatHandoff([{ role: "user", content: challenge }]).business;
  } catch {
    return null;
  }
}
