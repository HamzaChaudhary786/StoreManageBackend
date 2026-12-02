"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ensureScannerSchema = ensureScannerSchema;
const prisma_1 = require("./prisma");
let schemaReady = false;
let inflightPromise = null;
/**
 * Ensures the Udhar scanner columns and CustomerKhataPhoto table exist in PostgreSQL (safe & idempotent).
 * Runs at most once per server/serverless instance once all schema objects are verified.
 */
async function ensureScannerSchema() {
    if (schemaReady)
        return true;
    if (inflightPromise)
        return inflightPromise;
    inflightPromise = (async () => {
        try {
            const rows = await prisma_1.prisma.$queryRaw `
        SELECT
          COUNT(*)::int AS col_count,
          COALESCE(SUM(CASE WHEN table_name = 'UdharTransaction' AND column_name = 'transactionDate' THEN 1 ELSE 0 END), 0)::int AS has_tx_date,
          (SELECT COUNT(*)::int FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('CustomerKhataPhoto', 'AppSetting', 'IdempotencyRecord', 'UdharScanDataset', 'CustomerAlias', 'ProductAlias')) AS extra_tables
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (
            (table_name = 'Order' AND column_name = 'discount')
            OR
            (table_name = 'UdharTransaction' AND column_name IN ('transactionDate', 'takenBy', 'source', 'hasMissingPrice', 'stockDeducted', 'scanRawText', 'photoId', 'discount'))
            OR
            (table_name = 'UdharItem' AND column_name IN ('itemName', 'unit', 'takenBy', 'totalPrice', 'isPriceMissing', 'rawText'))
          )
      `;
            const row = rows[0];
            if (row && Number(row.col_count) >= 15 && Number(row.extra_tables) >= 6) {
                schemaReady = true;
                return true;
            }
            const hadTxDateBefore = Boolean(row && Number(row.has_tx_date) > 0);
            const statements = [
                `CREATE TABLE IF NOT EXISTS "AppSetting" (
          "key" TEXT NOT NULL,
          "value" TEXT NOT NULL,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
        )`,
                `CREATE TABLE IF NOT EXISTS "IdempotencyRecord" (
          "key" TEXT NOT NULL,
          "method" TEXT NOT NULL,
          "path" TEXT NOT NULL,
          "statusCode" INTEGER NOT NULL,
          "responseBody" TEXT NOT NULL,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "IdempotencyRecord_pkey" PRIMARY KEY ("key")
        )`,
                `CREATE TABLE IF NOT EXISTS "UdharScanDataset" (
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
        )`,
                `CREATE TABLE IF NOT EXISTS "CustomerAlias" (
          "id" TEXT NOT NULL,
          "customerId" TEXT NOT NULL,
          "aliasName" TEXT NOT NULL,
          "normalizedAlias" TEXT NOT NULL,
          "relationHint" TEXT,
          "usageCount" INTEGER NOT NULL DEFAULT 1,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "CustomerAlias_pkey" PRIMARY KEY ("id")
        )`,
                `CREATE TABLE IF NOT EXISTS "ProductAlias" (
          "id" TEXT NOT NULL,
          "productId" TEXT NOT NULL,
          "aliasName" TEXT NOT NULL,
          "normalizedAlias" TEXT NOT NULL,
          "usageCount" INTEGER NOT NULL DEFAULT 1,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "ProductAlias_pkey" PRIMARY KEY ("id")
        )`,
                `CREATE UNIQUE INDEX IF NOT EXISTS "CustomerAlias_customerId_normalizedAlias_key" ON "CustomerAlias"("customerId", "normalizedAlias")`,
                `CREATE UNIQUE INDEX IF NOT EXISTS "ProductAlias_productId_normalizedAlias_key" ON "ProductAlias"("productId", "normalizedAlias")`,
                `ALTER TABLE "CustomerAlias" DROP CONSTRAINT IF EXISTS "CustomerAlias_customerId_fkey"`,
                `ALTER TABLE "CustomerAlias" ADD CONSTRAINT "CustomerAlias_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
                `ALTER TABLE "ProductAlias" DROP CONSTRAINT IF EXISTS "ProductAlias_productId_fkey"`,
                `ALTER TABLE "ProductAlias" ADD CONSTRAINT "ProductAlias_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
                `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "discount" DOUBLE PRECISION NOT NULL DEFAULT 0`,
                `ALTER TABLE "UdharTransaction" ADD COLUMN IF NOT EXISTS "discount" DOUBLE PRECISION NOT NULL DEFAULT 0`,
                `CREATE INDEX IF NOT EXISTS "Product_categoryId_idx" ON "Product"("categoryId")`,
                `CREATE INDEX IF NOT EXISTS "Product_stock_idx" ON "Product"("stock")`,
                `CREATE INDEX IF NOT EXISTS "Order_createdAt_idx" ON "Order"("createdAt")`,
                `CREATE INDEX IF NOT EXISTS "StockLog_productId_createdAt_idx" ON "StockLog"("productId", "createdAt")`,
                `CREATE INDEX IF NOT EXISTS "AdminNotification_isRead_createdAt_idx" ON "AdminNotification"("isRead", "createdAt")`,
                `CREATE INDEX IF NOT EXISTS "PaymentLog_customerId_createdAt_idx" ON "PaymentLog"("customerId", "createdAt")`,
                `CREATE INDEX IF NOT EXISTS "IdempotencyRecord_createdAt_idx" ON "IdempotencyRecord"("createdAt")`,
                `CREATE INDEX IF NOT EXISTS "UdharScanDataset_createdAt_idx" ON "UdharScanDataset"("createdAt")`,
                `CREATE INDEX IF NOT EXISTS "UdharScanDataset_approvedForTraining_correctionRate_idx" ON "UdharScanDataset"("approvedForTraining", "correctionRate")`,
                `CREATE TABLE IF NOT EXISTS "CustomerKhataPhoto" (
          "id" TEXT NOT NULL,
          "customerId" TEXT NOT NULL,
          "imageData" TEXT NOT NULL,
          "mimeType" TEXT NOT NULL DEFAULT 'image/jpeg',
          "imageHash" TEXT NOT NULL,
          "contentSignature" TEXT,
          "pageLabel" TEXT,
          "rawTranscript" TEXT,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "CustomerKhataPhoto_pkey" PRIMARY KEY ("id")
        )`,
                `CREATE UNIQUE INDEX IF NOT EXISTS "CustomerKhataPhoto_customerId_imageHash_key" ON "CustomerKhataPhoto"("customerId", "imageHash")`,
                `CREATE INDEX IF NOT EXISTS "CustomerKhataPhoto_customerId_createdAt_idx" ON "CustomerKhataPhoto"("customerId", "createdAt")`,
                `CREATE INDEX IF NOT EXISTS "UdharTransaction_customerId_transactionDate_idx" ON "UdharTransaction"("customerId", "transactionDate")`,
                `CREATE INDEX IF NOT EXISTS "UdharTransaction_photoId_idx" ON "UdharTransaction"("photoId")`,
                `CREATE INDEX IF NOT EXISTS "UdharItem_udharTransactionId_idx" ON "UdharItem"("udharTransactionId")`,
                `CREATE INDEX IF NOT EXISTS "UdharItem_productId_idx" ON "UdharItem"("productId")`,
                `ALTER TABLE "CustomerKhataPhoto" DROP CONSTRAINT IF EXISTS "CustomerKhataPhoto_customerId_fkey"`,
                `ALTER TABLE "CustomerKhataPhoto" ADD CONSTRAINT "CustomerKhataPhoto_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE`,
                `ALTER TABLE "UdharTransaction" ADD COLUMN IF NOT EXISTS "transactionDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP`,
                `ALTER TABLE "UdharTransaction" ADD COLUMN IF NOT EXISTS "takenBy" TEXT`,
                `ALTER TABLE "UdharTransaction" ADD COLUMN IF NOT EXISTS "source" TEXT NOT NULL DEFAULT 'MANUAL'`,
                `ALTER TABLE "UdharTransaction" ADD COLUMN IF NOT EXISTS "hasMissingPrice" BOOLEAN NOT NULL DEFAULT false`,
                `ALTER TABLE "UdharTransaction" ADD COLUMN IF NOT EXISTS "stockDeducted" BOOLEAN NOT NULL DEFAULT true`,
                `ALTER TABLE "UdharTransaction" ADD COLUMN IF NOT EXISTS "scanRawText" TEXT`,
                `ALTER TABLE "UdharTransaction" ADD COLUMN IF NOT EXISTS "photoId" TEXT`,
                ...(!hadTxDateBefore ? [`UPDATE "UdharTransaction" SET "transactionDate" = "createdAt"`] : []),
                `ALTER TABLE "UdharTransaction" DROP CONSTRAINT IF EXISTS "UdharTransaction_photoId_fkey"`,
                `ALTER TABLE "UdharTransaction" ADD CONSTRAINT "UdharTransaction_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "CustomerKhataPhoto"("id") ON DELETE SET NULL ON UPDATE CASCADE`,
                `ALTER TABLE "UdharItem" DROP CONSTRAINT IF EXISTS "UdharItem_productId_fkey"`,
                `ALTER TABLE "UdharItem" ALTER COLUMN "productId" DROP NOT NULL`,
                `ALTER TABLE "UdharItem" ADD COLUMN IF NOT EXISTS "itemName" TEXT`,
                `ALTER TABLE "UdharItem" ADD COLUMN IF NOT EXISTS "unit" TEXT`,
                `ALTER TABLE "UdharItem" ADD COLUMN IF NOT EXISTS "takenBy" TEXT`,
                `ALTER TABLE "UdharItem" ADD COLUMN IF NOT EXISTS "totalPrice" DOUBLE PRECISION`,
                `ALTER TABLE "UdharItem" ADD COLUMN IF NOT EXISTS "isPriceMissing" BOOLEAN NOT NULL DEFAULT false`,
                `ALTER TABLE "UdharItem" ADD COLUMN IF NOT EXISTS "rawText" TEXT`,
                `ALTER TABLE "UdharItem" ADD CONSTRAINT "UdharItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE`,
            ];
            for (const sql of statements) {
                await prisma_1.prisma.$executeRawUnsafe(sql);
            }
            schemaReady = true;
            return true;
        }
        catch (err) {
            console.error('[ensureScannerSchema] Auto-migration check failed:', err?.message || err);
            return false;
        }
        finally {
            inflightPromise = null;
        }
    })();
    return inflightPromise;
}
//# sourceMappingURL=ensureScannerSchema.js.map