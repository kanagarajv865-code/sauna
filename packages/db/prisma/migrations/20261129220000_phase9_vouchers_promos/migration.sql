-- Phase 9: Marketing, Promo Codes, Gift Vouchers & Newsletter

CREATE TYPE "PromoDiscountType" AS ENUM ('PERCENT_BPS', 'FIXED_CENTS');
CREATE TYPE "VoucherStatus" AS ENUM ('ACTIVE', 'REDEEMED', 'EXPIRED', 'CANCELLED');

CREATE TABLE "promo_codes" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "discount_type" "PromoDiscountType" NOT NULL,
  "value" INTEGER NOT NULL,
  "min_subtotal_cents" INTEGER NOT NULL DEFAULT 0,
  "max_redemptions" INTEGER,
  "redemption_count" INTEGER NOT NULL DEFAULT 0,
  "valid_from" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "valid_to" TIMESTAMPTZ(6),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "partner_org_id" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "promo_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "promo_codes_code_key" ON "promo_codes"("code");
CREATE INDEX "promo_codes_code_is_active_idx" ON "promo_codes"("code", "is_active");

CREATE TABLE "gift_vouchers" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "initial_amount_cents" INTEGER NOT NULL,
  "remaining_amount_cents" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'EUR',
  "purchaser_name" TEXT NOT NULL,
  "purchaser_email" TEXT NOT NULL,
  "recipient_name" TEXT NOT NULL,
  "recipient_email" TEXT,
  "personal_message" TEXT,
  "status" "VoucherStatus" NOT NULL DEFAULT 'ACTIVE',
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "gift_vouchers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "gift_vouchers_code_key" ON "gift_vouchers"("code");
CREATE INDEX "gift_vouchers_status_expires_at_idx" ON "gift_vouchers"("status", "expires_at");

CREATE TABLE "newsletter_subscribers" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "locale" TEXT NOT NULL DEFAULT 'nl',
  "source" TEXT NOT NULL DEFAULT 'storefront',
  "unsubscribed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "newsletter_subscribers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "newsletter_subscribers_email_key" ON "newsletter_subscribers"("email");
