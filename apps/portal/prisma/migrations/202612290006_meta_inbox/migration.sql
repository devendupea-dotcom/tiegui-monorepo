-- CreateTable
CREATE TABLE "MetaInboxAccount" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "linkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReceivedAt" TIMESTAMP(3),

    CONSTRAINT "MetaInboxAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaInboxAccountAction" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "accountKey" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MetaInboxAccountAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaInboxThread" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "accountKey" TEXT NOT NULL,
    "participantId" TEXT NOT NULL,
    "lastAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "unread" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MetaInboxThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MetaInboxMessage" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "accountKey" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "echo" BOOLEAN NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unread" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "MetaInboxMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MetaInboxAccount_orgId_active_idx" ON "MetaInboxAccount"("orgId", "active");

-- CreateIndex
CREATE UNIQUE INDEX "MetaInboxAccount_channel_accountId_key" ON "MetaInboxAccount"("channel", "accountId");

-- CreateIndex
CREATE UNIQUE INDEX "MetaInboxAccount_orgId_id_key" ON "MetaInboxAccount"("orgId", "id");

-- CreateIndex
CREATE INDEX "MetaInboxAccountAction_orgId_accountKey_createdAt_idx" ON "MetaInboxAccountAction"("orgId", "accountKey", "createdAt");

-- CreateIndex
CREATE INDEX "MetaInboxThread_orgId_lastAt_id_idx" ON "MetaInboxThread"("orgId", "lastAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MetaInboxThread_orgId_accountKey_participantId_key" ON "MetaInboxThread"("orgId", "accountKey", "participantId");

-- CreateIndex
CREATE UNIQUE INDEX "MetaInboxThread_orgId_accountKey_id_key" ON "MetaInboxThread"("orgId", "accountKey", "id");

-- CreateIndex
CREATE INDEX "MetaInboxMessage_orgId_threadId_occurredAt_id_idx" ON "MetaInboxMessage"("orgId", "threadId", "occurredAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "MetaInboxMessage_accountKey_providerId_key" ON "MetaInboxMessage"("accountKey", "providerId");

-- AddForeignKey
ALTER TABLE "MetaInboxAccount" ADD CONSTRAINT "MetaInboxAccount_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaInboxAccountAction" ADD CONSTRAINT "MetaInboxAccountAction_orgId_accountKey_fkey" FOREIGN KEY ("orgId", "accountKey") REFERENCES "MetaInboxAccount"("orgId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaInboxThread" ADD CONSTRAINT "MetaInboxThread_orgId_accountKey_fkey" FOREIGN KEY ("orgId", "accountKey") REFERENCES "MetaInboxAccount"("orgId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MetaInboxMessage" ADD CONSTRAINT "MetaInboxMessage_orgId_accountKey_threadId_fkey" FOREIGN KEY ("orgId", "accountKey", "threadId") REFERENCES "MetaInboxThread"("orgId", "accountKey", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MetaInboxAccount" ADD CHECK ("channel" IN ('FACEBOOK','INSTAGRAM'));
ALTER TABLE "MetaInboxAccountAction" ADD CHECK ("action" IN ('LINK','DISCONNECT'));
ALTER TABLE "MetaInboxThread" ADD CHECK ("unread" >= 0);
ALTER TABLE "MetaInboxMessage" ADD CHECK ("kind" IN ('TEXT','SHARE','ATTACHMENT','UNSUPPORTED','DELETED'));
