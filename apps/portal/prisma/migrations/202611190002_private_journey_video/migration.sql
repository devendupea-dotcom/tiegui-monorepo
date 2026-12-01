CREATE TABLE "BuyerJourneyVideo" (
  "id" TEXT NOT NULL,
  "buyerProjectId" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sealedAt" TIMESTAMP(3),
  CONSTRAINT "BuyerJourneyVideo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BuyerJourneyVideo_size_check" CHECK ("size" BETWEEN 1 AND 12582912),
  CONSTRAINT "BuyerJourneyVideo_project_fkey" FOREIGN KEY ("buyerProjectId") REFERENCES "BuyerProject"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "BuyerJourneyVideo_buyerProjectId_createdAt_idx" ON "BuyerJourneyVideo"("buyerProjectId", "createdAt");
CREATE TABLE "BuyerJourneyVideoChunk" (
  "videoId" TEXT NOT NULL,
  "part" INTEGER NOT NULL,
  "data" BYTEA NOT NULL,
  CONSTRAINT "BuyerJourneyVideoChunk_pkey" PRIMARY KEY ("videoId", "part"),
  CONSTRAINT "BuyerJourneyVideoChunk_size_check" CHECK ("part" BETWEEN 0 AND 11 AND octet_length("data") BETWEEN 1 AND 1048576),
  CONSTRAINT "BuyerJourneyVideoChunk_videoId_fkey" FOREIGN KEY ("videoId") REFERENCES "BuyerJourneyVideo"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
