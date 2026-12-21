-- Unknown numbers are NULL. Never use a shared placeholder as a matching key.
ALTER TABLE "Lead" ALTER COLUMN "phoneE164" DROP NOT NULL;
ALTER TABLE "Customer" ALTER COLUMN "phoneE164" DROP NOT NULL;
