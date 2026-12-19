-- CreateTable
CREATE TABLE "InvoiceContractTemplate" (
    "id" TEXT NOT NULL,
    "orgId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "pdfData" BYTEA,
    "pdfName" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvoiceContractTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceContract" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "templateId" TEXT,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "pdfData" BYTEA,
    "pdfName" TEXT,
    "pdfHash" TEXT,
    "invoiceSnapshot" JSONB NOT NULL,
    "contentHash" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signedAt" TIMESTAMP(3),
    "signerName" TEXT,
    "signerEmail" TEXT,
    "consentText" TEXT,
    "signedIpHash" TEXT,
    "signedUserAgent" TEXT,
    "signatureHash" TEXT,

    CONSTRAINT "InvoiceContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceContractLink" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceContractLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InvoiceContractTemplate_orgId_archivedAt_updatedAt_idx" ON "InvoiceContractTemplate"("orgId", "archivedAt", "updatedAt");

-- CreateIndex
CREATE INDEX "InvoiceContract_invoiceId_createdAt_idx" ON "InvoiceContract"("invoiceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceContract_invoiceId_templateId_key" ON "InvoiceContract"("invoiceId", "templateId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceContractLink_tokenHash_key" ON "InvoiceContractLink"("tokenHash");

-- CreateIndex
CREATE INDEX "InvoiceContractLink_contractId_expiresAt_idx" ON "InvoiceContractLink"("contractId", "expiresAt");

-- AddForeignKey
ALTER TABLE "InvoiceContractTemplate" ADD CONSTRAINT "InvoiceContractTemplate_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceContract" ADD CONSTRAINT "InvoiceContract_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceContract" ADD CONSTRAINT "InvoiceContract_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "InvoiceContractTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceContractLink" ADD CONSTRAINT "InvoiceContractLink_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "InvoiceContract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

