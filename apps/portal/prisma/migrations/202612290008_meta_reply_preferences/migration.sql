-- AlterTable
ALTER TABLE "MetaInboxThread" ADD COLUMN     "replyResumedAt" TIMESTAMP(3),
ADD COLUMN     "replyStoppedAt" TIMESTAMP(3);
