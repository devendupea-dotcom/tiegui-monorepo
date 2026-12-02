ALTER TABLE "Lead" ADD COLUMN "deletedAt" TIMESTAMP(3);

CREATE INDEX "Lead_orgId_deletedAt_idx" ON "Lead"("orgId", "deletedAt");
