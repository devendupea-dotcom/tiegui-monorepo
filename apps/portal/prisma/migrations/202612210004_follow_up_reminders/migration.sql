-- Keep reminders separate from legacy and automatic follow-up timers.
-- Existing dates have no reliable source marker. Do not rewrite them.
ALTER TABLE "Lead" ADD COLUMN "manualFollowUpAt" TIMESTAMP(3);
CREATE INDEX "Lead_orgId_manualFollowUpAt_idx" ON "Lead"("orgId", "manualFollowUpAt");
ALTER TABLE "Estimate"
    ADD COLUMN "followUpSnoozedUntil" TIMESTAMP(3),
    ADD COLUMN "followUpCompletedAt" TIMESTAMP(3);
