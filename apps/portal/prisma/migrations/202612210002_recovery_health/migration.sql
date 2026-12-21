-- Additive. Apply before deploying application code. Independent of team chat.
ALTER TABLE "NotificationDispatch"
    ADD COLUMN "failedAt" TIMESTAMP(3),
    ADD COLUMN "failureCode" TEXT,
    ADD COLUMN "retryRequestedAt" TIMESTAMP(3);
CREATE INDEX "NotificationDispatch_failedAt_nextAttemptAt_idx" ON "NotificationDispatch"("failedAt", "nextAttemptAt");

CREATE TABLE "SmsConsentCommand" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "phoneE164" TEXT NOT NULL,
    "keyword" TEXT NOT NULL CHECK ("keyword" IN ('STOP', 'START')),
    "sequence" BIGSERIAL NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SmsConsentCommand_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SmsConsentCommand_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "SmsConsentCommand_sequence_key" ON "SmsConsentCommand"("sequence");
CREATE INDEX "SmsConsentCommand_orgId_phoneE164_sequence_idx" ON "SmsConsentCommand"("orgId", "phoneE164", "sequence");
CREATE INDEX "SmsConsentCommand_createdAt_idx" ON "SmsConsentCommand"("createdAt");

CREATE TABLE "SystemHealthEvent" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    CONSTRAINT "SystemHealthEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SystemHealthEvent_code_resolvedAt_lastSeenAt_idx" ON "SystemHealthEvent"("code","resolvedAt","lastSeenAt");
CREATE INDEX "SystemHealthEvent_lastSeenAt_idx" ON "SystemHealthEvent"("lastSeenAt");
