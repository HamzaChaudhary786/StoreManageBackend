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
          (SELECT COUNT(*)::int FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'CustomerKhataPhoto') AS photo_table,
          (SELECT COUNT(*)::int FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'AppSetting') AS setting_table
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND (
            (table_name = 'UdharTransaction' AND column_name IN ('transactionDate', 'takenBy', 'source', 'hasMissingPrice', 'stockDeducted', 'scanRawText', 'photoId'))
            OR
            (table_name = 'UdharItem' AND column_name IN ('itemName', 'unit', 'takenBy', 'totalPrice', 'isPriceMissing', 'rawText'))
          )
      `;
            const row = rows[0];
            if (row && Number(row.col_count) >= 13 && Number(row.photo_table) >= 1 && Number(row.setting_table) >= 1) {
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