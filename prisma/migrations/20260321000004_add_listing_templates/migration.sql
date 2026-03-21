-- CreateTable
CREATE TABLE "ListingTemplate" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" DOUBLE PRECISION,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "shippingProfileId" INTEGER,
    "taxonomyId" INTEGER NOT NULL DEFAULT 2078,
    "whoMade" TEXT NOT NULL DEFAULT 'i_did',
    "whenMade" TEXT NOT NULL DEFAULT '2020_2024',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ListingTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ListingTemplate_userId_idx" ON "ListingTemplate"("userId");

-- AddForeignKey
ALTER TABLE "ListingTemplate" ADD CONSTRAINT "ListingTemplate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
