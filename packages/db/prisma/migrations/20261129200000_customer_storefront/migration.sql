-- CreateEnum
CREATE TYPE "AddonPricingUnit" AS ENUM ('PER_BOOKING', 'PER_GUEST');

-- CreateEnum
CREATE TYPE "AddonCategory" AS ENUM ('ROMANTIC', 'MASSAGE', 'FOOD_DRINK', 'LINENS', 'OTHER');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'PUBLISHED', 'HIDDEN');

-- AlterTable
ALTER TABLE "locations"
  ADD COLUMN "summary" TEXT,
  ADD COLUMN "description" TEXT,
  ADD COLUMN "directions" TEXT,
  ADD COLUMN "cover_image_url" TEXT,
  ADD COLUMN "gallery_json" JSONB,
  ADD COLUMN "faqs_json" JSONB,
  ADD COLUMN "facilities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "featured_rank" INTEGER,
  ADD COLUMN "rating_avg" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "review_count" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "suites"
  ADD COLUMN "description" TEXT,
  ADD COLUMN "facilities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "cover_image_url" TEXT;

-- CreateTable
CREATE TABLE "addon_extras" (
    "id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "suite_id" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price_cents" INTEGER NOT NULL,
    "pricing_unit" "AddonPricingUnit" NOT NULL DEFAULT 'PER_BOOKING',
    "vat_rate_bps" INTEGER NOT NULL DEFAULT 2100,
    "category" "AddonCategory" NOT NULL DEFAULT 'OTHER',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "addon_extras_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reviews" (
    "id" TEXT NOT NULL,
    "booking_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "suite_id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "rating_overall" INTEGER NOT NULL,
    "rating_cleanliness" INTEGER NOT NULL,
    "rating_privacy" INTEGER NOT NULL,
    "rating_facilities" INTEGER NOT NULL,
    "rating_value" INTEGER NOT NULL,
    "comment" TEXT NOT NULL,
    "partner_reply" TEXT,
    "partner_replied_at" TIMESTAMPTZ(6),
    "status" "ReviewStatus" NOT NULL DEFAULT 'PUBLISHED',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "addon_extras_location_id_is_active_idx" ON "addon_extras"("location_id", "is_active");

-- CreateIndex
CREATE INDEX "addon_extras_suite_id_is_active_idx" ON "addon_extras"("suite_id", "is_active");

-- CreateIndex
CREATE UNIQUE INDEX "reviews_booking_id_key" ON "reviews"("booking_id");

-- CreateIndex
CREATE INDEX "reviews_location_id_status_created_at_idx" ON "reviews"("location_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "reviews_customer_id_created_at_idx" ON "reviews"("customer_id", "created_at");

-- AddForeignKey
ALTER TABLE "addon_extras" ADD CONSTRAINT "addon_extras_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addon_extras" ADD CONSTRAINT "addon_extras_suite_id_fkey" FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_suite_id_fkey" FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
