# EigenSauna

> *Vind jouw perfecte privé sauna — rustig, transparant en direct online geboekt.*

Multi-vendor private-sauna booking marketplace for the Netherlands (`nl` default, structured for `en` and `de`).

> **Internal package scope note:** Workspace package scopes (`@privesauna/*`) and default local Docker database/user names remain unchanged in this phase to keep diffs focused and are scheduled for a dedicated internal cleanup rename. All customer-facing branding, UI copy, metadata, and domain defaults use **EigenSauna** (`eigensauna.nl`).

## Repository Structure

```text
sauna/
├── apps/
│   ├── web/                       # Next.js 15 App Router (Storefront, /partner, /admin, /api/v1)
│   └── worker/                    # Dedicated BullMQ worker & scheduler (hold-expiry-reaper + health)
├── packages/
│   ├── db/                        # Prisma schema, SQL migrations (btree_gist + postgis + GiST exclusion), RBAC queries, dev seed
│   ├── shared/                    # Zod env config, RBAC guards, EUR-cent money helpers, Luxon Europe/Amsterdam DST time helpers
│   ├── ui/                        # Quiet-luxury wellness design tokens & accessible UI primitives
│   ├── booking-engine/            # Phase 3 core booking engine (availability, holds, GiST exclusion locks, bookings, cancel/reschedule, manual blocks)
│   ├── calendar-sync/             # Phase 4 skeleton (Google/Microsoft/iCal adapter interfaces & stubs)
│   ├── payments/                  # Phase 5 skeleton (Mollie & R2/local storage adapter interfaces & stubs)
│   └── notifications/             # Phase 8 skeleton (Postmark/Resend/console email adapter interfaces & stubs)
├── tests/
│   ├── unit/                      # RBAC, env switchover, money/DST/buffer/state-machine, i18n key parity tests
│   └── integration/               # Real PostgreSQL GiST exclusion, 20-way parallel hold race, cancel/reschedule, & multi-tenant RBAC tests
├── docker-compose.yml             # Local Postgres 16 (btree_gist + postgis) & Redis 7
└── .env.example                   # Local vs. production env configuration guide
```

## Phase 3 Booking Engine Invariants

- **Database-enforced double-booking prevention:** `resource_allocations` enforces `EXCLUDE USING gist (suite_id WITH =, occupied_range WITH &&) WHERE (status = 'ACTIVE')` using half-open `[effective_start_utc, effective_end_utc)` `TSTZRANGE` intervals that include prep and cleaning buffers (`30m` default cleaning buffer, `30m` default slot granularity).
- **Concurrency & holds:** Per-suite PostgreSQL advisory locks (`pg_advisory_xact_lock`) + lazy stale-hold expiry + optional fast-fail Redis mutex + BullMQ `hold-expiry-reaper` (60s cadence). Default hold TTL is `12` minutes (`15` minutes hard cap during checkout).
- **DST & timezone safety:** All instants stored in UTC (`TIMESTAMPTZ`); all scheduling windows calculated with IANA `Europe/Amsterdam` via Luxon, stepping monotonically in UTC across spring-forward and fall-back transitions.
- **Fail-closed external calendar gate:** Suites with external calendar connections that are `STALE`, `DISCONNECTED`, or older than `30` minutes fail closed (`bookable: false` / `503 CALENDAR_UNAVAILABLE`).
- **Atomic reschedule & late-payment guard:** Reschedules update the active allocation in place in a single transaction (rolling back cleanly on `23P01` collision so the original booking stays intact); late payment confirmations after hold expiry never double-book and return `CONFLICT_REQUIRES_REFUND` on collision.

### Booking Engine API Routes (`/api/v1`)

- `GET /api/v1/suites/:suiteId/availability?date=YYYY-MM-DD&duration_mins=120`
- `POST /api/v1/suites/:suiteId/quote`
- `POST /api/v1/holds` (requires `Idempotency-Key` header)
- `DELETE /api/v1/holds/:holdId`
- `POST /api/v1/bookings` (requires `Idempotency-Key` header)
- `GET /api/v1/bookings/:id`
- `POST /api/v1/bookings/:id/cancel`
- `POST /api/v1/bookings/:id/reschedule`
- `POST /api/v1/partner/suites/:suiteId/blocks` & `DELETE /api/v1/partner/suites/:suiteId/blocks?allocationId=...`

## Running Locally (Free / Private / Sandbox Only)

### Prerequisites

- Node.js `>= 22`
- pnpm `10.x`
- Docker & Docker Compose (for PostgreSQL 16 + PostGIS + `btree_gist` and Redis 7)

### 1. Start Local Infrastructure

```bash
cp .env.example .env
pnpm docker:up
```

Verify Postgres and Redis are healthy:

```bash
docker compose ps
```

### 2. Install Dependencies, Run Migrations & Seed Demo Accounts

```bash
pnpm install
pnpm db:generate
pnpm db:migrate:deploy
pnpm db:seed
```

The Prisma SQL migrations enable `btree_gist` and `postgis` and install the `no_overlapping_active_suite_allocations` GiST exclusion constraint on `resource_allocations`.

Synthetic local dev accounts created by `pnpm db:seed` (all use password `LocalDevPassword123!`):

| Role | Email | Access |
|---|---|---|
| Customer | `klant@example.local` | Storefront & `/api/v1/me` |
| Partner Alpha (Owner) | `partner-alpha@example.local` | `/partner` (isolated to Org Alpha only, includes 2 synthetic dev suites) |
| Partner Beta (Owner) | `partner-beta@example.local` | `/partner` (isolated to Org Beta only) |
| Platform Super Admin | `admin@example.local` | `/admin` (MFA-enabled flag set for local dev) |

### 3. Run Web App & Worker

```bash
# Terminal 1 — Next.js storefront, /partner, /admin & Better Auth API
pnpm dev:web

# Terminal 2 — BullMQ worker (hold-expiry-reaper + health heartbeat)
pnpm dev:worker
```

Open:
- Storefront (`nl` default): `http://localhost:3000` (also `/en` and `/de`)
- Sign in: `http://localhost:3000/inloggen`
- Partner Portal: `http://localhost:3000/partner`
- Admin Console: `http://localhost:3000/admin`
- Health & adapter check: `http://localhost:3000/api/v1/health`

### 4. Run Quality Checks & Tests

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter @privesauna/worker check
pnpm build
```

## Switching to Production Services (Env-Only Switchover)

Every external service is isolated behind environment variables and thin adapter interfaces. Moving from local Docker/sandbox to the approved EU production topology requires **environment configuration only** (no application code rewrites):

| Subsystem | Local Dev Default | Target EU Production Service | Env Variables to Switch |
|---|---|---|---|
| **Web / API** | `localhost:3000` | Vercel EU (`fra1`) | `NEXT_PUBLIC_APP_URL`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET` |
| **PostgreSQL 16+** | Docker `postgis/postgis:16-3.4` | Supabase EU (`eu-central-1`) or Neon EU | `DATABASE_URL` (pooled), `DIRECT_URL` (migrations) |
| **Redis / BullMQ** | Docker `redis:7-alpine` | Fly.io (`ams`) or Railway EU TCP Redis (`rediss://`) | `REDIS_URL` (TLS auto-detected on `rediss://`) |
| **Worker** | Local `apps/worker` | Always-on Fly.io / Railway EU Node container | `DATABASE_URL`, `REDIS_URL` |
| **Payments** | `PAYMENTS_PROVIDER="stub"` | Mollie (single platform merchant + payout ledger, Phase 5) | `PAYMENTS_PROVIDER="mollie"`, `MOLLIE_API_KEY`, `MOLLIE_WEBHOOK_URL` |
| **Email** | `EMAIL_PROVIDER="console"` | Postmark or Resend (Phase 8) | `EMAIL_PROVIDER`, `EMAIL_FROM`, `POSTMARK_SERVER_TOKEN` / `RESEND_API_KEY` |
| **Storage / Media** | `STORAGE_PROVIDER="local"` | Cloudflare R2 (EU jurisdiction) | `STORAGE_PROVIDER="r2"`, `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_BASE_URL` |
| **Maps** | `MAPS_PROVIDER="stub"` | MapLibre GL + MapTiler EU | `MAPS_PROVIDER="maptiler"`, `NEXT_PUBLIC_MAPTILER_API_KEY` |
| **Calendars** | `CALENDAR_PROVIDER_MODE="stub"` | Google Calendar / Microsoft Graph / iCal (Phase 4) | `CALENDAR_PROVIDER_MODE="live"`, `GOOGLE_CLIENT_*`, `MICROSOFT_CLIENT_*`, `ENCRYPTION_KEY_BASE64` |

> **Safety guardrail:** Do not enable live payments, real customer emails, or public production deploys without explicit owner approval.
