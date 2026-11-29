-- Atomic promo, voucher & referral redemption ledger per booking

CREATE TYPE "DiscountKind" AS ENUM ('PROMO', 'VOUCHER', 'REFERRAL');
CREATE TYPE "DiscountRedemptionStatus" AS ENUM ('APPLIED', 'QUALIFIED', 'PARTIALLY_REVERSED', 'REVERSED');

CREATE TABLE "booking_discount_redemptions" (
  "id" TEXT NOT NULL,
  "booking_id" TEXT NOT NULL,
  "kind" "DiscountKind" NOT NULL,
  "code" TEXT NOT NULL,
  "discount_cents" INTEGER NOT NULL,
  "restored_cents" INTEGER NOT NULL DEFAULT 0,
  "status" "DiscountRedemptionStatus" NOT NULL DEFAULT 'APPLIED',
  "promo_code_id" TEXT,
  "gift_voucher_id" TEXT,
  "referral_code_id" TEXT,
  "referral_attribution_id" TEXT,
  "reversed_at" TIMESTAMPTZ(6),
  "reversal_reason" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "booking_discount_redemptions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "booking_discount_redemptions_booking_id_key" ON "booking_discount_redemptions"("booking_id");
CREATE INDEX "booking_discount_redemptions_promo_code_id_idx" ON "booking_discount_redemptions"("promo_code_id");
CREATE INDEX "booking_discount_redemptions_gift_voucher_id_idx" ON "booking_discount_redemptions"("gift_voucher_id");
CREATE INDEX "booking_discount_redemptions_referral_code_id_idx" ON "booking_discount_redemptions"("referral_code_id");

ALTER TABLE "booking_discount_redemptions"
  ADD CONSTRAINT "booking_discount_redemptions_booking_id_fkey"
  FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
