// Guard against accidentally copying common developer credentials into a prompt.
export function containsCredential(text: string) {
  return /\b(?:sk-(?:ant-|proj-|svcacct-|[\w-]{16,})|[sr]k_(?:live|test)_|gh[pousr]_|github_pat_|xox[baprs]-|AKIA[A-Z0-9]{16}|AIza[\w-]{24,})/i.test(text)
    || /-----BEGIN [\w ]*PRIVATE KEY-----|\bBearer\s+\S+|\beyJ[\w-]+\.[\w-]+\.[\w-]+/i.test(text)
    || /(?:api[_ -]?key|password|secret|token|authorization)["']?\s*[:=]\s*\S|:\/\/[^\s/:]+:[^\s/]+@/i.test(text);
}

// Only the Copy button calls this, while the reviewed textarea is locked.
// A declined clipboard permission leaves the user in control of manual copy.
export async function copyReviewedDraft(draft: string, reviewed: boolean) {
  if (!reviewed || !draft.trim() || containsCredential(draft)) return "blocked";
  try {
    await navigator.clipboard.writeText(draft);
    return "copied";
  } catch {
    return "manual";
  }
}
