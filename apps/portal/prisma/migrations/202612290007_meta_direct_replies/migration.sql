-- AlterTable
ALTER TABLE "MetaInboxMessage" ADD COLUMN     "eventTimeVerified" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MetaInboxReply" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "accountKey" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "clientKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MetaInboxReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MetaInboxReply_orgId_threadId_status_idx" ON "MetaInboxReply"("orgId", "threadId", "status");

-- CreateIndex
CREATE INDEX "MetaInboxReply_accountKey_createdAt_idx" ON "MetaInboxReply"("accountKey", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MetaInboxReply_orgId_actorId_clientKey_key" ON "MetaInboxReply"("orgId", "actorId", "clientKey");

-- CreateIndex
CREATE UNIQUE INDEX "MetaInboxReply_accountKey_providerId_key" ON "MetaInboxReply"("accountKey", "providerId");

-- AddForeignKey
ALTER TABLE "MetaInboxReply" ADD CONSTRAINT "MetaInboxReply_orgId_accountKey_threadId_fkey" FOREIGN KEY ("orgId", "accountKey", "threadId") REFERENCES "MetaInboxThread"("orgId", "accountKey", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MetaInboxReply" ADD CHECK (
  ("status" IN ('SIMULATED','ACCEPTED') AND "providerId" IS NOT NULL)
  OR ("status" IN ('UNCERTAIN','FAILED') AND "providerId" IS NULL)
);
CREATE UNIQUE INDEX "MetaInboxReply_one_unresolved" ON "MetaInboxReply" ("threadId") WHERE "status" = 'UNCERTAIN';
