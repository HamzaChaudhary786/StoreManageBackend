-- CreateTable
CREATE TABLE IF NOT EXISTS "CustomerKhataPhoto" (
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
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerKhataPhoto_customerId_imageHash_key" ON "CustomerKhataPhoto"("customerId", "imageHash");

-- AddForeignKey
ALTER TABLE "CustomerKhataPhoto"
  DROP CONSTRAINT IF EXISTS "CustomerKhataPhoto_customerId_fkey",
  ADD CONSTRAINT "CustomerKhataPhoto_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable UdharTransaction
ALTER TABLE "UdharTransaction" ADD COLUMN IF NOT EXISTS "photoId" TEXT;

-- AddForeignKey
ALTER TABLE "UdharTransaction"
  DROP CONSTRAINT IF EXISTS "UdharTransaction_photoId_fkey",
  ADD CONSTRAINT "UdharTransaction_photoId_fkey" FOREIGN KEY ("photoId") REFERENCES "CustomerKhataPhoto"("id") ON DELETE SET NULL ON UPDATE CASCADE;
