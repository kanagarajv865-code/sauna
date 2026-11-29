-- Phase 8: Transactional Notifications & Reminder Automation

CREATE TYPE "NotificationTemplateKey" AS ENUM (
  'BOOKING_CONFIRMED_GUEST',
  'BOOKING_CONFIRMED_PARTNER',
  'BOOKING_CANCELLED_GUEST',
  'BOOKING_CANCELLED_PARTNER',
  'BOOKING_REMINDER_24H',
  'BOOKING_REMINDER_2H',
  'REVIEW_INVITE',
  'CONFLICT_ALERT',
  'PARTNER_LOCATION_APPROVED',
  'PARTNER_LOCATION_REJECTED',
  'PAYOUT_STATEMENT'
);

CREATE TYPE "NotificationStatus" AS ENUM (
  'PENDING',
  'SENT',
  'SUPPRESSED',
  'FAILED'
);

CREATE TABLE "notification_logs" (
  "id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "template_key" "NotificationTemplateKey" NOT NULL,
  "locale" TEXT NOT NULL DEFAULT 'nl',
  "recipient_email" TEXT NOT NULL,
  "recipient_name" TEXT,
  "subject" TEXT NOT NULL,
  "text_body" TEXT NOT NULL,
  "html_body" TEXT NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'console',
  "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
  "external_message_id" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "booking_id" TEXT,
  "partner_org_id" TEXT,
  "scheduled_for" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sent_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,

  CONSTRAINT "notification_logs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "notification_logs_idempotency_key_key" ON "notification_logs"("idempotency_key");
CREATE INDEX "notification_logs_status_scheduled_for_idx" ON "notification_logs"("status", "scheduled_for");
CREATE INDEX "notification_logs_booking_id_idx" ON "notification_logs"("booking_id");
CREATE INDEX "notification_logs_partner_org_id_idx" ON "notification_logs"("partner_org_id");
