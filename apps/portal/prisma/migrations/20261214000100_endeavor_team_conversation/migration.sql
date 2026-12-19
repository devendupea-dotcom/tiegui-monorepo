-- CreateTable
CREATE TABLE "BuyerTeamMessage" (
    "id" TEXT NOT NULL,
    "buyerProjectId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "replyToId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BuyerTeamMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuyerTeamReceipt" (
    "messageId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "staffName" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BuyerTeamReceipt_pkey" PRIMARY KEY ("messageId","staffId")
);

-- CreateIndex
CREATE INDEX "BuyerTeamMessage_buyerProjectId_createdAt_id_idx" ON "BuyerTeamMessage"("buyerProjectId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "BuyerTeamMessage_buyerProjectId_replyToId_idx" ON "BuyerTeamMessage"("buyerProjectId", "replyToId");

-- CreateIndex
CREATE UNIQUE INDEX "BuyerTeamMessage_buyerProjectId_id_key" ON "BuyerTeamMessage"("buyerProjectId", "id");

-- AddForeignKey
ALTER TABLE "BuyerTeamMessage" ADD CONSTRAINT "BuyerTeamMessage_buyerProjectId_fkey" FOREIGN KEY ("buyerProjectId") REFERENCES "BuyerProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerTeamMessage" ADD CONSTRAINT "BuyerTeamMessage_buyerProjectId_replyToId_fkey" FOREIGN KEY ("buyerProjectId", "replyToId") REFERENCES "BuyerTeamMessage"("buyerProjectId", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuyerTeamReceipt" ADD CONSTRAINT "BuyerTeamReceipt_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "BuyerTeamMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;
