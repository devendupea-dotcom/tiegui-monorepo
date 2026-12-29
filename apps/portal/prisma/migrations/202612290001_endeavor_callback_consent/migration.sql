CREATE TABLE "EndeavorCallbackConsent" (
    "callSid" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "caller" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "disclosure" TEXT NOT NULL,
    "offeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pressedAt" TIMESTAMP(3),
    "phoneRequestedAt" TIMESTAMP(3),
    "digits" TEXT,
    "introMessageId" TEXT,
    "replyMessageId" TEXT,
    CONSTRAINT "EndeavorCallbackConsent_pkey" PRIMARY KEY ("callSid")
);

CREATE INDEX "EndeavorCallbackConsent_orgId_leadId_offeredAt_idx"
ON "EndeavorCallbackConsent"("orgId", "leadId", "offeredAt");
