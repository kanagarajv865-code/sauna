-- Phase 4: Calendar Integrations, Encrypted Token Vault, Sync Logs, Transactional Outbox & Booking Conflicts

-- New Enums
CREATE TYPE "CalendarSyncDirection" AS ENUM ('INBOUND', 'OUTBOUND', 'WATCH_RENEW');
CREATE TYPE "CalendarSyncStatus" AS ENUM ('SUCCESS', 'PARTIAL', 'FAILED', 'SKIPPED');
CREATE TYPE "OutboundEventStatus" AS ENUM ('PENDING', 'SYNCED', 'FAILED', 'DELETED');
CREATE TYPE "CalendarOutboxOperation" AS ENUM ('CREATE', 'UPDATE', 'DELETE');
CREATE TYPE "CalendarOutboxStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'DEAD_LETTER');
CREATE TYPE "BookingConflictType" AS ENUM (
  'EXTERNAL_OVERLAP_WITH_CONFIRMED_BOOKING',
  'PARTNER_EDITED_EXTERNALLY',
  'LATE_PAYMENT_SLOT_CONFLICT'
);
CREATE TYPE "ConflictSeverity" AS ENUM ('HIGH', 'CRITICAL');
CREATE TYPE "ConflictStatus" AS ENUM ('OPEN', 'RESOLVED', 'DISMISSED');

-- Extend suites with optional outbound iCal token hash
ALTER TABLE "suites"
  ADD COLUMN "outbound_ical_token_hash" TEXT;

CREATE UNIQUE INDEX "suites_outbound_ical_token_hash_key"
  ON "suites"("outbound_ical_token_hash");

-- Extend calendar_connections with OAuth/iCal vault, cursors, webhooks & failure tracking
ALTER TABLE "calendar_connections"
  ADD COLUMN "external_calendar_id" TEXT,
  ADD COLUMN "external_account_email" TEXT,
  ADD COLUMN "ical_url_enc" TEXT,
  ADD COLUMN "ical_etag" TEXT,
  ADD COLUMN "ical_last_modified" TEXT,
  ADD COLUMN "access_token_enc" TEXT,
  ADD COLUMN "refresh_token_enc" TEXT,
  ADD COLUMN "token_expires_at" TIMESTAMPTZ(6),
  ADD COLUMN "sync_cursor" TEXT,
  ADD COLUMN "webhook_channel_id" TEXT,
  ADD COLUMN "webhook_resource_id" TEXT,
  ADD COLUMN "webhook_secret_enc" TEXT,
  ADD COLUMN "webhook_expires_at" TIMESTAMPTZ(6),
  ADD COLUMN "consecutive_failures" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "last_attempted_sync_at" TIMESTAMPTZ(6);

CREATE UNIQUE INDEX "calendar_connections_webhook_channel_id_key"
  ON "calendar_connections"("webhook_channel_id");

CREATE INDEX "calendar_connections_provider_webhook_expires_at_idx"
  ON "calendar_connections"("provider", "webhook_expires_at");

-- Imported external calendar events
CREATE TABLE "external_calendar_events" (
  "id" TEXT NOT NULL,
  "connection_id" TEXT NOT NULL,
  "suite_id" TEXT NOT NULL,
  "external_event_id" TEXT NOT NULL,
  "etag" TEXT,
  "title" TEXT,
  "start_utc" TIMESTAMPTZ(6) NOT NULL,
  "end_utc" TIMESTAMPTZ(6) NOT NULL,
  "is_busy" BOOLEAN NOT NULL DEFAULT true,
  "is_deleted" BOOLEAN NOT NULL DEFAULT false,
  "has_conflict" BOOLEAN NOT NULL DEFAULT false,
  "linked_booking_id" TEXT,
  "raw_payload_json" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "external_calendar_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "external_calendar_events_connection_id_fkey"
    FOREIGN KEY ("connection_id") REFERENCES "calendar_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "external_calendar_events_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "external_calendar_events_connection_id_external_event_id_key"
  ON "external_calendar_events"("connection_id", "external_event_id");

CREATE INDEX "external_calendar_events_suite_id_is_deleted_start_utc_idx"
  ON "external_calendar_events"("suite_id", "is_deleted", "start_utc");

-- Link resource_allocations -> external_calendar_events
ALTER TABLE "resource_allocations"
  ADD COLUMN "external_event_id" TEXT;

CREATE UNIQUE INDEX "resource_allocations_external_event_id_key"
  ON "resource_allocations"("external_event_id");

ALTER TABLE "resource_allocations"
  ADD CONSTRAINT "resource_allocations_external_event_id_fkey"
  FOREIGN KEY ("external_event_id") REFERENCES "external_calendar_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Outbound calendar event tracking
CREATE TABLE "outbound_calendar_events" (
  "id" TEXT NOT NULL,
  "connection_id" TEXT NOT NULL,
  "booking_id" TEXT NOT NULL,
  "external_event_id" TEXT,
  "etag" TEXT,
  "last_synced_hash" TEXT,
  "status" "OutboundEventStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "last_error" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "outbound_calendar_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "outbound_calendar_events_connection_id_fkey"
    FOREIGN KEY ("connection_id") REFERENCES "calendar_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "outbound_calendar_events_booking_id_fkey"
    FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "outbound_calendar_events_connection_id_booking_id_key"
  ON "outbound_calendar_events"("connection_id", "booking_id");

CREATE INDEX "outbound_calendar_events_booking_id_status_idx"
  ON "outbound_calendar_events"("booking_id", "status");

-- Transactional outbox for guaranteed outbound calendar propagation
CREATE TABLE "calendar_outbox_jobs" (
  "id" TEXT NOT NULL,
  "suite_id" TEXT NOT NULL,
  "booking_id" TEXT NOT NULL,
  "operation" "CalendarOutboxOperation" NOT NULL,
  "status" "CalendarOutboxStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 8,
  "next_retry_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_error" TEXT,
  "payload_json" JSONB,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "calendar_outbox_jobs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "calendar_outbox_jobs_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "calendar_outbox_jobs_booking_id_fkey"
    FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "calendar_outbox_jobs_status_next_retry_at_idx"
  ON "calendar_outbox_jobs"("status", "next_retry_at");

CREATE INDEX "calendar_outbox_jobs_booking_id_created_at_idx"
  ON "calendar_outbox_jobs"("booking_id", "created_at");

-- Sync telemetry logs
CREATE TABLE "calendar_sync_logs" (
  "id" TEXT NOT NULL,
  "connection_id" TEXT NOT NULL,
  "direction" "CalendarSyncDirection" NOT NULL,
  "status" "CalendarSyncStatus" NOT NULL,
  "events_imported" INTEGER NOT NULL DEFAULT 0,
  "events_updated" INTEGER NOT NULL DEFAULT 0,
  "events_deleted" INTEGER NOT NULL DEFAULT 0,
  "conflicts_detected" INTEGER NOT NULL DEFAULT 0,
  "duration_ms" INTEGER NOT NULL DEFAULT 0,
  "error_code" TEXT,
  "error_message" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "calendar_sync_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "calendar_sync_logs_connection_id_fkey"
    FOREIGN KEY ("connection_id") REFERENCES "calendar_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "calendar_sync_logs_connection_id_created_at_idx"
  ON "calendar_sync_logs"("connection_id", "created_at");

-- Booking conflict records for Partner & Admin resolution
CREATE TABLE "booking_conflicts" (
  "id" TEXT NOT NULL,
  "suite_id" TEXT NOT NULL,
  "booking_id" TEXT,
  "external_event_id" TEXT,
  "connection_id" TEXT,
  "conflict_type" "BookingConflictType" NOT NULL,
  "severity" "ConflictSeverity" NOT NULL DEFAULT 'HIGH',
  "status" "ConflictStatus" NOT NULL DEFAULT 'OPEN',
  "summary" TEXT NOT NULL,
  "details_json" JSONB,
  "resolved_by_user_id" TEXT,
  "resolved_at" TIMESTAMPTZ(6),
  "resolution_notes" TEXT,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "booking_conflicts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "booking_conflicts_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "booking_conflicts_booking_id_fkey"
    FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "booking_conflicts_external_event_id_fkey"
    FOREIGN KEY ("external_event_id") REFERENCES "external_calendar_events"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "booking_conflicts_connection_id_fkey"
    FOREIGN KEY ("connection_id") REFERENCES "calendar_connections"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "booking_conflicts_status_severity_created_at_idx"
  ON "booking_conflicts"("status", "severity", "created_at");

CREATE INDEX "booking_conflicts_suite_id_status_idx"
  ON "booking_conflicts"("suite_id", "status");
