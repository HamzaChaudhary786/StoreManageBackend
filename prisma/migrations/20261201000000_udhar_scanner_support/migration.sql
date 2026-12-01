-- AlterTable UdharTransaction
ALTER TABLE "UdharTransaction"
  ADD COLUMN IF NOT EXISTS "transactionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "takenBy" TEXT,
  ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN IF NOT EXISTS "hasMissingPrice" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "stockDeducted" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "scanRawText" TEXT;

-- Backfill transactionDate to createdAt for existing transactions
UPDATE "UdharTransaction" SET "transactionDate" = "createdAt";

-- AlterTable UdharItem
ALTER TABLE "UdharItem" DROP CONSTRAINT IF EXISTS "UdharItem_productId_fkey";
ALTER TABLE "UdharItem"
  ALTER COLUMN "productId" DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS "itemName" TEXT,
  ADD COLUMN IF NOT EXISTS "unit" TEXT,
  ADD COLUMN IF NOT EXISTS "takenBy" TEXT,
  ADD COLUMN IF NOT EXISTS "totalPrice" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "isPriceMissing" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "rawText" TEXT;

ALTER TABLE "UdharItem"
  ADD CONSTRAINT "UdharItem_productId_fkey"
  FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
