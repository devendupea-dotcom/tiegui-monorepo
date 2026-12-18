// Match all of the existing sales seed markers. No public workspace switch.
export const practiceWorkspace = {
  name: "Cascade Outdoor Living Demo",
  email: "hello@cascadeoutdoor.demo",
  licenseNumber: "DEMO-CASCADOL-826QZ",
  website: "https://cascadeoutdoor.demo",
} as const;

// Only suppress the legacy automated failure loop on the seeded account.
// Keep manual failures and every real workspace's history visible.
export const failedSampleNudge = {
  org: practiceWorkspace,
  type: "SYSTEM_NUDGE",
  status: "FAILED",
} as const;

export const practiceSource = "Referral from completed North Tacoma project";
export const practicePhone = "+15005550103";
export const isPracticeNumber = (phone: string) =>
  /^\+1500555010[1-6]$/.test(phone);

export function sampleReply(body: string) {
  if (/\b(gate|access|park|parking|driveway)\b/i.test(body))
    return "The side gate will be unlocked and the driveway will be clear for the crew.";
  if (/\b(quote|estimate|price|cost|wall|pricing)\b|\$\d/i.test(body))
    return "Thanks! Could you include the materials and labor separately so I can compare them?";
  if (
    /\b(time|schedule|morning|afternoon|monday|visit|arrive|today|tomorrow)\b/i.test(
      body,
    )
  )
    return "That works for me. Please text when you're on your way.";
  return "Thanks for the update! Let me know if you need anything else from me.";
}
