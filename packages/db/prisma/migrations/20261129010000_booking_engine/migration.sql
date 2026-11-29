-- =============================================================================
-- EigenSauna Phase 3 — Booking Engine Migration
-- =============================================================================
-- Includes:
--   - Locations (with PostGIS geography point + GiST index)
--   - Suites (suite-level resources with prep/cleaning buffers)
--   - SuiteDurationOption, SuiteWeeklySchedule, SuiteAvailabilityOverride
--   - SuiteDailyAvailability (search acceleration table)
--   - CalendarConnection (health gate for fail-closed availability)
--   - BookingHold, Booking, BookingStatusHistory
--   - ResourceAllocation with PostgreSQL EXCLUDE USING gist double-booking lock
-- =============================================================================

CREATE TYPE "LocationStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'REJECTED');
CREATE TYPE "CancellationPolicyType" AS ENUM ('FLEXIBLE', 'MODERATE', 'STRICT', 'CUSTOM');
CREATE TYPE "SuiteStatus" AS ENUM ('DRAFT', 'ACTIVE', 'MAINTENANCE', 'ARCHIVED');
CREATE TYPE "HoldStatus" AS ENUM ('ACTIVE', 'CONVERTED', 'EXPIRED', 'RELEASED');
CREATE TYPE "BookingSource" AS ENUM ('WEB', 'PARTNER_MANUAL');
CREATE TYPE "BookingStatus" AS ENUM (
  'PENDING_PAYMENT',
  'CONFIRMED',
  'CANCELLED_BY_CUSTOMER',
  'CANCELLED_BY_PARTNER',
  'CANCELLED_BY_ADMIN',
  'COMPLETED',
  'NO_SHOW',
  'EXPIRED',
  'REFUNDED'
);
CREATE TYPE "CalendarProvider" AS ENUM ('GOOGLE', 'MICROSOFT', 'ICAL');
CREATE TYPE "CalendarAccessMode" AS ENUM ('READ_WRITE', 'READ_ONLY');
CREATE TYPE "CalendarHealthStatus" AS ENUM ('HEALTHY', 'DEGRADED', 'STALE', 'DISCONNECTED');

-- CreateTable: locations
CREATE TABLE "locations" (
    "id" TEXT NOT NULL,
    "partner_org_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "LocationStatus" NOT NULL DEFAULT 'DRAFT',
    "address_line1" TEXT NOT NULL,
    "postcode" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "province" TEXT,
    "country_code" "CountryCode" NOT NULL DEFAULT 'NL',
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "geo_point" geography(Point, 4326),
    "timezone" TEXT NOT NULL DEFAULT 'Europe/Amsterdam',
    "cancellation_policy_type" "CancellationPolicyType" NOT NULL DEFAULT 'MODERATE',
    "cancellation_policy_json" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "locations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "locations_slug_key" ON "locations"("slug");
CREATE INDEX "locations_partner_org_id_idx" ON "locations"("partner_org_id");
CREATE INDEX "locations_status_city_idx" ON "locations"("status", "city");
CREATE INDEX "locations_geo_point_gist_idx" ON "locations" USING gist ("geo_point");

-- CreateTable: suites
CREATE TABLE "suites" (
    "id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "min_guests" INTEGER NOT NULL DEFAULT 1,
    "max_guests" INTEGER NOT NULL DEFAULT 2,
    "included_guests" INTEGER NOT NULL DEFAULT 2,
    "base_price_cents" INTEGER NOT NULL,
    "extra_guest_price_cents" INTEGER NOT NULL DEFAULT 0,
    "min_duration_mins" INTEGER NOT NULL DEFAULT 120,
    "max_duration_mins" INTEGER NOT NULL DEFAULT 240,
    "slot_granularity_mins" INTEGER NOT NULL DEFAULT 30,
    "prep_buffer_mins" INTEGER NOT NULL DEFAULT 0,
    "cleaning_buffer_mins" INTEGER NOT NULL DEFAULT 30,
    "allow_cleaning_after_close" BOOLEAN NOT NULL DEFAULT true,
    "min_lead_time_mins" INTEGER NOT NULL DEFAULT 60,
    "max_advance_days" INTEGER NOT NULL DEFAULT 180,
    "external_calendar_staleness_mins" INTEGER NOT NULL DEFAULT 30,
    "status" "SuiteStatus" NOT NULL DEFAULT 'DRAFT',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "suites_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_suite_guests" CHECK ("min_guests" >= 1 AND "max_guests" >= "min_guests"),
    CONSTRAINT "chk_suite_buffers" CHECK ("prep_buffer_mins" >= 0 AND "cleaning_buffer_mins" >= 0),
    CONSTRAINT "chk_suite_granularity" CHECK ("slot_granularity_mins" > 0)
);

CREATE UNIQUE INDEX "suites_location_id_slug_key" ON "suites"("location_id", "slug");
CREATE INDEX "suites_location_id_status_idx" ON "suites"("location_id", "status");

-- CreateTable: suite_duration_options
CREATE TABLE "suite_duration_options" (
    "id" TEXT NOT NULL,
    "suite_id" TEXT NOT NULL,
    "duration_mins" INTEGER NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "included_guests" INTEGER NOT NULL DEFAULT 2,
    "extra_guest_price_cents" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "suite_duration_options_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "suite_duration_options_suite_id_duration_mins_key" ON "suite_duration_options"("suite_id", "duration_mins");

-- CreateTable: suite_weekly_schedules
CREATE TABLE "suite_weekly_schedules" (
    "id" TEXT NOT NULL,
    "suite_id" TEXT NOT NULL,
    "day_of_week" INTEGER NOT NULL,
    "open_local_time" TEXT NOT NULL,
    "close_local_time" TEXT NOT NULL,
    "is_closed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "suite_weekly_schedules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_weekly_day_of_week" CHECK ("day_of_week" BETWEEN 1 AND 7)
);

CREATE UNIQUE INDEX "suite_weekly_schedules_suite_id_day_of_week_key" ON "suite_weekly_schedules"("suite_id", "day_of_week");

-- CreateTable: suite_availability_overrides
CREATE TABLE "suite_availability_overrides" (
    "id" TEXT NOT NULL,
    "suite_id" TEXT NOT NULL,
    "local_date" DATE NOT NULL,
    "open_local_time" TEXT,
    "close_local_time" TEXT,
    "is_closed" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "suite_availability_overrides_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "suite_availability_overrides_suite_id_local_date_key" ON "suite_availability_overrides"("suite_id", "local_date");

-- CreateTable: suite_daily_availability
CREATE TABLE "suite_daily_availability" (
    "id" TEXT NOT NULL,
    "suite_id" TEXT NOT NULL,
    "local_date" DATE NOT NULL,
    "is_bookable" BOOLEAN NOT NULL DEFAULT false,
    "earliest_start_utc" TIMESTAMPTZ(6),
    "available_slot_count" INTEGER NOT NULL DEFAULT 0,
    "min_price_cents" INTEGER,
    "recomputed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "suite_daily_availability_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "suite_daily_availability_suite_id_local_date_key" ON "suite_daily_availability"("suite_id", "local_date");
CREATE INDEX "suite_daily_availability_local_date_is_bookable_idx" ON "suite_daily_availability"("local_date", "is_bookable");

-- CreateTable: calendar_connections
CREATE TABLE "calendar_connections" (
    "id" TEXT NOT NULL,
    "partner_org_id" TEXT NOT NULL,
    "suite_id" TEXT NOT NULL,
    "provider" "CalendarProvider" NOT NULL,
    "access_mode" "CalendarAccessMode" NOT NULL,
    "external_calendar_name" TEXT,
    "apply_buffers_to_external" BOOLEAN NOT NULL DEFAULT true,
    "health_status" "CalendarHealthStatus" NOT NULL DEFAULT 'HEALTHY',
    "last_synced_at" TIMESTAMPTZ(6),
    "last_error_code" TEXT,
    "last_error_message" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "calendar_connections_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "calendar_connections_suite_id_health_status_idx" ON "calendar_connections"("suite_id", "health_status");

-- CreateTable: booking_holds
CREATE TABLE "booking_holds" (
    "id" TEXT NOT NULL,
    "suite_id" TEXT NOT NULL,
    "user_id" TEXT,
    "session_token_hash" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "guest_start_utc" TIMESTAMPTZ(6) NOT NULL,
    "guest_end_utc" TIMESTAMPTZ(6) NOT NULL,
    "effective_start_utc" TIMESTAMPTZ(6) NOT NULL,
    "effective_end_utc" TIMESTAMPTZ(6) NOT NULL,
    "duration_mins" INTEGER NOT NULL,
    "guest_count" INTEGER NOT NULL,
    "total_cents" INTEGER NOT NULL,
    "pricing_snapshot_json" JSONB NOT NULL,
    "expires_at_utc" TIMESTAMPTZ(6) NOT NULL,
    "max_expires_at_utc" TIMESTAMPTZ(6) NOT NULL,
    "status" "HoldStatus" NOT NULL DEFAULT 'ACTIVE',
    "release_reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "booking_holds_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "booking_holds_idempotency_key_key" ON "booking_holds"("idempotency_key");
CREATE INDEX "booking_holds_suite_id_status_expires_at_utc_idx" ON "booking_holds"("suite_id", "status", "expires_at_utc");

-- CreateTable: bookings
CREATE TABLE "bookings" (
    "id" TEXT NOT NULL,
    "booking_number" TEXT NOT NULL,
    "suite_id" TEXT NOT NULL,
    "location_id" TEXT NOT NULL,
    "partner_org_id" TEXT NOT NULL,
    "customer_id" TEXT,
    "customer_name" TEXT NOT NULL,
    "customer_email" TEXT NOT NULL,
    "customer_phone" TEXT,
    "source" "BookingSource" NOT NULL DEFAULT 'WEB',
    "status" "BookingStatus" NOT NULL DEFAULT 'PENDING_PAYMENT',
    "guest_start_utc" TIMESTAMPTZ(6) NOT NULL,
    "guest_end_utc" TIMESTAMPTZ(6) NOT NULL,
    "effective_start_utc" TIMESTAMPTZ(6) NOT NULL,
    "effective_end_utc" TIMESTAMPTZ(6) NOT NULL,
    "duration_mins" INTEGER NOT NULL,
    "guest_count" INTEGER NOT NULL,
    "subtotal_cents" INTEGER NOT NULL,
    "extras_cents" INTEGER NOT NULL DEFAULT 0,
    "discount_cents" INTEGER NOT NULL DEFAULT 0,
    "vat_cents" INTEGER NOT NULL,
    "total_cents" INTEGER NOT NULL,
    "cancellation_policy_snapshot_json" JSONB NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "hold_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "bookings_booking_number_key" ON "bookings"("booking_number");
CREATE UNIQUE INDEX "bookings_idempotency_key_key" ON "bookings"("idempotency_key");
CREATE UNIQUE INDEX "bookings_hold_id_key" ON "bookings"("hold_id");
CREATE INDEX "bookings_suite_id_guest_start_utc_idx" ON "bookings"("suite_id", "guest_start_utc");
CREATE INDEX "bookings_partner_org_id_status_idx" ON "bookings"("partner_org_id", "status");
CREATE INDEX "bookings_customer_id_created_at_idx" ON "bookings"("customer_id", "created_at");

-- CreateTable: booking_status_history
CREATE TABLE "booking_status_history" (
    "id" TEXT NOT NULL,
    "booking_id" TEXT NOT NULL,
    "from_status" "BookingStatus",
    "to_status" "BookingStatus" NOT NULL,
    "actor_user_id" TEXT,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_status_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "booking_status_history_booking_id_created_at_idx" ON "booking_status_history"("booking_id", "created_at");

-- CreateTable: resource_allocations (THE DOUBLE-BOOKING FORTRESS)
CREATE TABLE "resource_allocations" (
    "id" TEXT NOT NULL,
    "suite_id" TEXT NOT NULL,
    "kind" "AllocationKind" NOT NULL,
    "status" "AllocationStatus" NOT NULL DEFAULT 'ACTIVE',
    "guest_start_utc" TIMESTAMPTZ(6) NOT NULL,
    "guest_end_utc" TIMESTAMPTZ(6) NOT NULL,
    "occupied_range" TSTZRANGE NOT NULL,
    "hold_id" TEXT,
    "booking_id" TEXT,
    "manual_block_reason" TEXT,
    "created_by_user_id" TEXT,
    "expires_at_utc" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "resource_allocations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "chk_guest_order" CHECK ("guest_end_utc" > "guest_start_utc"),
    CONSTRAINT "chk_occupied_valid" CHECK (NOT isempty("occupied_range") AND lower_inc("occupied_range") AND NOT upper_inc("occupied_range")),
    CONSTRAINT "chk_occupied_covers_guest" CHECK ("occupied_range" @> tstzrange("guest_start_utc", "guest_end_utc", '[)')),
    CONSTRAINT "chk_hold_requires_expiry" CHECK ("kind" <> 'HOLD' OR "expires_at_utc" IS NOT NULL)
);

-- THE DOUBLE-BOOKING INVARIANT:
-- Guarantees zero overlapping ACTIVE allocations for the same suite_id.
ALTER TABLE "resource_allocations"
  ADD CONSTRAINT "no_overlapping_active_suite_allocations"
  EXCLUDE USING gist (
    "suite_id" WITH =,
    "occupied_range" WITH &&
  )
  WHERE ("status" = 'ACTIVE');

CREATE UNIQUE INDEX "resource_allocations_hold_id_key" ON "resource_allocations"("hold_id");
CREATE UNIQUE INDEX "resource_allocations_booking_id_key" ON "resource_allocations"("booking_id");
CREATE INDEX "resource_allocations_suite_id_status_idx" ON "resource_allocations"("suite_id", "status");
CREATE INDEX "idx_allocations_suite_active_range"
  ON "resource_allocations" USING gist ("suite_id", "occupied_range")
  WHERE ("status" = 'ACTIVE');
CREATE INDEX "idx_allocations_expiring_holds"
  ON "resource_allocations" ("expires_at_utc")
  WHERE ("kind" = 'HOLD' AND "status" = 'ACTIVE');

-- AddForeignKey
ALTER TABLE "locations" ADD CONSTRAINT "locations_partner_org_id_fkey"
    FOREIGN KEY ("partner_org_id") REFERENCES "partner_organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "suites" ADD CONSTRAINT "suites_location_id_fkey"
    FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "suite_duration_options" ADD CONSTRAINT "suite_duration_options_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "suite_weekly_schedules" ADD CONSTRAINT "suite_weekly_schedules_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "suite_availability_overrides" ADD CONSTRAINT "suite_availability_overrides_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "suite_daily_availability" ADD CONSTRAINT "suite_daily_availability_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "calendar_connections" ADD CONSTRAINT "calendar_connections_partner_org_id_fkey"
    FOREIGN KEY ("partner_org_id") REFERENCES "partner_organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "calendar_connections" ADD CONSTRAINT "calendar_connections_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "booking_holds" ADD CONSTRAINT "booking_holds_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "booking_holds" ADD CONSTRAINT "booking_holds_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bookings" ADD CONSTRAINT "bookings_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "bookings" ADD CONSTRAINT "bookings_location_id_fkey"
    FOREIGN KEY ("location_id") REFERENCES "locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "bookings" ADD CONSTRAINT "bookings_partner_org_id_fkey"
    FOREIGN KEY ("partner_org_id") REFERENCES "partner_organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customer_id_fkey"
    FOREIGN KEY ("customer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "bookings" ADD CONSTRAINT "bookings_hold_id_fkey"
    FOREIGN KEY ("hold_id") REFERENCES "booking_holds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "booking_status_history" ADD CONSTRAINT "booking_status_history_booking_id_fkey"
    FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_suite_id_fkey"
    FOREIGN KEY ("suite_id") REFERENCES "suites"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_hold_id_fkey"
    FOREIGN KEY ("hold_id") REFERENCES "booking_holds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "resource_allocations" ADD CONSTRAINT "resource_allocations_booking_id_fkey"
    FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;
