-- Separate demo storage: no production Lead, Message or ConversationState mutations.
CREATE TABLE "PublicSmsDemoRecipient" (
  "phone" TEXT PRIMARY KEY, "blocked" BOOLEAN NOT NULL DEFAULT false,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE "PublicSmsDemoSession" (
  "id" TEXT PRIMARY KEY, "phone" TEXT NOT NULL, "scenario" TEXT NOT NULL,
  "status" TEXT NOT NULL, "consentVersion" TEXT NOT NULL, "consentText" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(), "expiresAt" TIMESTAMPTZ NOT NULL,
  "history" JSONB NOT NULL DEFAULT '[]', "turns" INTEGER NOT NULL DEFAULT 0,
  "initialMessageSid" TEXT, "ipHash" TEXT NOT NULL
);
CREATE INDEX "PublicSmsDemoSession_phone_created" ON "PublicSmsDemoSession" ("phone", "createdAt" DESC);
CREATE INDEX "PublicSmsDemoSession_ip_created" ON "PublicSmsDemoSession" ("ipHash", "createdAt" DESC);
CREATE TABLE "PublicSmsDemoReceipt" (
  "sid" TEXT PRIMARY KEY, "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE "PublicSmsDemoQuota" (
  "day" TEXT PRIMARY KEY, "starts" INTEGER NOT NULL DEFAULT 0, "aiTurns" INTEGER NOT NULL DEFAULT 0
);
