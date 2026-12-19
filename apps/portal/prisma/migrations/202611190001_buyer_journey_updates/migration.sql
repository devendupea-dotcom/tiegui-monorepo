ALTER TABLE "BuyerProject"
  ADD COLUMN "buildCity" TEXT,
  ADD COLUMN "buildZip" TEXT,
  ADD COLUMN "buildAddress" TEXT,
  ADD COLUMN "buildParcel" TEXT,
  ADD COLUMN "originalInquiry" TEXT,
  ADD COLUMN "journeyCompletedAt" TIMESTAMP(3);

ALTER TABLE "BuyerProjectShareLink" ADD COLUMN "expiresAt" TIMESTAMP(3);

CREATE TABLE "BuyerJourneyUpdate" (
  "id" TEXT NOT NULL,
  "buyerProjectId" TEXT NOT NULL,
  "stage" "BuyerProjectStage" NOT NULL,
  "kind" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "author" TEXT NOT NULL,
  "reviewedBy" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "videoKey" TEXT,
  "videoType" TEXT,
  "emailState" TEXT NOT NULL DEFAULT 'NOT_REQUESTED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BuyerJourneyUpdate_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BuyerJourneyUpdate_buyerProjectId_fkey" FOREIGN KEY ("buyerProjectId") REFERENCES "BuyerProject"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "BuyerJourneyUpdate_buyerProjectId_createdAt_idx" ON "BuyerJourneyUpdate"("buyerProjectId", "createdAt");
