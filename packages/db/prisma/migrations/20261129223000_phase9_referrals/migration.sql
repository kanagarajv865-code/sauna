-- Phase 9: Referrals scaffolding

CREATE TYPE "ReferralStatus" AS ENUM ('PENDING', 'QUALIFIED', 'REWARDED', 'EXPIRED');

CREATE TABLE "referral_codes" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "owner_user_id" TEXT,
  "owner_email" TEXT NOT NULL,
  "owner_name" TEXT NOT NULL,
  "reward_cents" INTEGER NOT NULL DEFAULT 1500,
  "friend_reward_cents" INTEGER NOT NULL DEFAULT 1500,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "referral_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "referral_codes_code_key" ON "referral_codes"("code");
CREATE INDEX "referral_codes_owner_email_idx" ON "referral_codes"("owner_email");

CREATE TABLE "referral_attributions" (
  "id" TEXT NOT NULL,
  "referral_code_id" TEXT NOT NULL,
  "referred_email" TEXT NOT NULL,
  "referred_name" TEXT,
  "booking_id" TEXT,
  "status" "ReferralStatus" NOT NULL DEFAULT 'PENDING',
  "reward_cents" INTEGER NOT NULL DEFAULT 1500,
  "qualified_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "referral_attributions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "referral_attributions_referral_code_id_referred_email_key" ON "referral_attributions"("referral_code_id", "referred_email");
CREATE INDEX "referral_attributions_referred_email_idx" ON "referral_attributions"("referred_email");

ALTER TABLE "referral_attributions"
  ADD CONSTRAINT "referral_attributions_referral_code_id_fkey"
  FOREIGN KEY ("referral_code_id") REFERENCES "referral_codes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
