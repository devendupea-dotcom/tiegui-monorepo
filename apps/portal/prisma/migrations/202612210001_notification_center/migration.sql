-- CreateTable
CREATE TABLE "WorkspaceNotification" (
    "id" TEXT NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "orgId" TEXT NOT NULL,
    "kind" TEXT NOT NULL CHECK ("kind" IN ('lead', 'message', 'booking')),
    "eventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspaceNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationRecipient" (
    "notificationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "NotificationRecipient_pkey" PRIMARY KEY ("notificationId","userId")
);

-- CreateTable
CREATE TABLE "NotificationDispatch" (
    "notificationId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL DEFAULT '',
    "binding" TEXT,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseToken" TEXT,

    CONSTRAINT "NotificationDispatch_pkey" PRIMARY KEY ("notificationId","deviceId")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceNotification_sequence_key" ON "WorkspaceNotification"("sequence");

-- CreateIndex
CREATE INDEX "WorkspaceNotification_orgId_sequence_idx" ON "WorkspaceNotification"("orgId", "sequence");

-- CreateIndex
CREATE INDEX "WorkspaceNotification_createdAt_idx" ON "WorkspaceNotification"("createdAt");

-- CreateIndex
CREATE INDEX "NotificationRecipient_userId_readAt_idx" ON "NotificationRecipient"("userId", "readAt");

-- CreateIndex
CREATE INDEX "NotificationDispatch_nextAttemptAt_idx" ON "NotificationDispatch"("nextAttemptAt");

-- AddForeignKey
ALTER TABLE "WorkspaceNotification" ADD CONSTRAINT "WorkspaceNotification_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRecipient" ADD CONSTRAINT "NotificationRecipient_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "WorkspaceNotification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationRecipient" ADD CONSTRAINT "NotificationRecipient_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotificationDispatch" ADD CONSTRAINT "NotificationDispatch_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "WorkspaceNotification"("id") ON DELETE CASCADE ON UPDATE CASCADE;
