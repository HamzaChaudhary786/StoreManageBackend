ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "discount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "UdharTransaction" ADD COLUMN IF NOT EXISTS "discount" DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "IdempotencyRecord" (
  "key" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "path" TEXT NOT NULL,
  "statusCode" INTEGER NOT NULL,
  "responseBody" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("key")
);

CREATE TABLE IF NOT EXISTS "UdharScanDataset" (
  "id" TEXT NOT NULL,
  "photoId" TEXT,
  "customerId" TEXT,
  "modelUsed" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'gemini',
  "detectedLanguages" TEXT,
  "aiRawOutputJson" TEXT NOT NULL,
  "humanFinalJson" TEXT NOT NULL,
  "correctionRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "fieldCount" INTEGER NOT NULL DEFAULT 0,
  "editedFieldCount" INTEGER NOT NULL DEFAULT 0,
  "approvedForTraining" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UdharScanDataset_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "CustomerAlias" (
  "id" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "aliasName" TEXT NOT NULL,
  "normalizedAlias" TEXT NOT NULL,
  "relationHint" TEXT,
  "usageCount" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerAlias_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ProductAlias" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "aliasName" TEXT NOT NULL,
  "normalizedAlias" TEXT NOT NULL,
  "usageCount" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ProductAlias_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerAlias_customerId_normalizedAlias_key" ON "CustomerAlias"("customerId", "normalizedAlias");
CREATE UNIQUE INDEX IF NOT EXISTS "ProductAlias_productId_normalizedAlias_key" ON "ProductAlias"("productId", "normalizedAlias");
CREATE INDEX IF NOT EXISTS "Product_categoryId_idx" ON "Product"("categoryId");
CREATE INDEX IF NOT EXISTS "Product_stock_idx" ON "Product"("stock");
CREATE INDEX IF NOT EXISTS "CustomerKhataPhoto_customerId_createdAt_idx" ON "CustomerKhataPhoto"("customerId", "createdAt");
CREATE INDEX IF NOT EXISTS "UdharTransaction_customerId_transactionDate_idx" ON "UdharTransaction"("customerId", "transactionDate");
CREATE INDEX IF NOT EXISTS "UdharTransaction_photoId_idx" ON "UdharTransaction"("photoId");
CREATE INDEX IF NOT EXISTS "UdharItem_udharTransactionId_idx" ON "UdharItem"("udharTransactionId");
CREATE INDEX IF NOT EXISTS "UdharItem_productId_idx" ON "UdharItem"("productId");
CREATE INDEX IF NOT EXISTS "Order_createdAt_idx" ON "Order"("createdAt");
CREATE INDEX IF NOT EXISTS "StockLog_productId_createdAt_idx" ON "StockLog"("productId", "createdAt");
CREATE INDEX IF NOT EXISTS "AdminNotification_isRead_createdAt_idx" ON "AdminNotification"("isRead", "createdAt");
CREATE INDEX IF NOT EXISTS "PaymentLog_customerId_createdAt_idx" ON "PaymentLog"("customerId", "createdAt");
CREATE INDEX IF NOT EXISTS "IdempotencyRecord_createdAt_idx" ON "IdempotencyRecord"("createdAt");
CREATE INDEX IF NOT EXISTS "UdharScanDataset_createdAt_idx" ON "UdharScanDataset"("createdAt");
CREATE INDEX IF NOT EXISTS "UdharScanDataset_approvedForTraining_correctionRate_idx" ON "UdharScanDataset"("approvedForTraining", "correctionRate");

ALTER TABLE "CustomerAlias" DROP CONSTRAINT IF EXISTS "CustomerAlias_customerId_fkey";
ALTER TABLE "CustomerAlias" ADD CONSTRAINT "CustomerAlias_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ProductAlias" DROP CONSTRAINT IF EXISTS "ProductAlias_productId_fkey";
ALTER TABLE "ProductAlias" ADD CONSTRAINT "ProductAlias_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
