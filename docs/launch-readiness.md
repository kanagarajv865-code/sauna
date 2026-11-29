# EigenSauna — Launch Readiness & Security Runbook

This runbook documents the production go-live gates, environment switchover requirements, security controls, GDPR/AVG compliance checks, and incident recovery playbooks for **EigenSauna**.

---

## 1. Environment Switchover Matrix (Local Stub -> NL/EU Production)

All external providers are controlled exclusively via environment variables (`packages/shared/src/env.ts`) and verified pre-launch by `auditProductionReadiness(env)` (`packages/shared/src/security.ts`).

| Subsystem | Local Development | Production (NL/EU) | Required Variables |
| --- | --- | --- | --- |
| **Database** | Local PostgreSQL 16 (`btree_gist` + `postgis`) | Managed EU PostgreSQL (Neon / Supabase / RDS EU) | `DATABASE_URL` (`sslmode=require`), verify `btree_gist` & `postgis` extensions |
| **Cache / Locks / Rate Limits** | Local Redis 7 | Managed EU Redis (`rediss://`) | `REDIS_URL` |
| **Auth & Sessions** | Local secret + HTTP localhost | High-entropy >= 32-char secret + HTTPS origin | `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL` |
| **Envelope Encryption** | Dev fallback | Dedicated 32-byte AES-256-GCM key | `ENCRYPTION_KEY_BASE64` (`openssl rand -base64 32`) |
| **Payments** | `PAYMENTS_PROVIDER=stub` (sandbox simulator) | `PAYMENTS_PROVIDER=mollie` (iDEAL, Bancontact, Creditcard) | `MOLLIE_API_KEY` (`live_...`), `MOLLIE_WEBHOOK_URL` (`https://.../api/v1/webhooks/mollie`) |
| **Transactional Email** | `EMAIL_PROVIDER=console` | `EMAIL_PROVIDER=postmark` or `resend` | `POSTMARK_SERVER_TOKEN` or `RESEND_API_KEY`, `EMAIL_FROM` (verified SPF/DKIM/DMARC) |
| **Object Storage (Invoices & Photos)** | `STORAGE_PROVIDER=local` | `STORAGE_PROVIDER=r2` (EU jurisdiction) | `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` |
| **Calendar Sync** | `CALENDAR_PROVIDER_MODE=stub` | `CALENDAR_PROVIDER_MODE=live` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` |

> **Hard Safety Invariant:** `/api/v1/payments/stub/simulate` automatically returns `404` whenever `PAYMENTS_PROVIDER !== "stub"`.

---

## 2. Pre-Launch Security Checklist

- [ ] **HTTP Security Headers (`apps/web/next.config.ts` & `apps/web/src/middleware.ts`)**: Verified per-request cryptographic nonce `Content-Security-Policy` (`script-src 'self' 'nonce-...' 'strict-dynamic'`, `script-src-attr 'none'`, `frame-src 'none'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, tight `img-src`/`connect-src`, `upgrade-insecure-requests` in HTTPS production only), runtime-gated `Strict-Transport-Security` (2-year HSTS + `includeSubDomains; preload`, disabled in `DEMO_MODE` / HTTP localhost), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `X-DNS-Prefetch-Control: off`, `X-Permitted-Cross-Domain-Policies: none`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`, `Origin-Agent-Cluster: ?1`, `poweredByHeader: false`, plus strict `default-src 'none'` CSP on `/api/*`, `/uploads/*`, `/robots.txt`, and `/sitemap.xml`.
- [ ] **API Cache Hygiene**: All `/api/*` responses include `Cache-Control: no-store, max-age=0`, `Pragma: no-cache`, and strict non-HTML `Content-Security-Policy`.
- [ ] **Rate Limiting & Abuse Hardening (`apps/web/src/lib/rate-limit.ts`, `packages/booking-engine/src/redis-lock.ts`)**: Redis-backed atomic ZSET sliding-window rate limiter with scope-partitioned eviction-resistant in-memory fallback and anti-spoofing `extractClientIp()` protecting:
  - `GET/POST /api/auth/*` (120 req/min/IP on GET; 10 req/min/IP + 10 req/15min per hashed email on credential POST paths; 30 req/min/IP on other auth POST)
  - `POST /api/v1/holds` (15 req/min/IP + 10 req/min/actor + 6 req/min/IP+suite + max 3 concurrent active holds per actor)
  - `POST /api/v1/bookings` (15 req/min/IP + 10 req/min/actor) & booking payment/cancel/reschedule/lookup routes
  - `GET/POST /api/v1/vouchers`, `POST /api/v1/promos/validate`, `GET/POST /api/v1/referrals`, `POST /api/v1/newsletter`, `POST /api/v1/reviews`
  - Public search/availability/quote/iCal/health routes, inbound webhooks (Mollie, Google, Microsoft with payload & validationToken bounds), GDPR export/delete, and partner/admin side-effect endpoints
  - Direct sandbox voucher issuance (`POST /api/v1/vouchers`) and payment simulation (`/api/v1/payments/stub/simulate`) are both gated strictly to `PAYMENTS_PROVIDER=stub`.
- [ ] **Upload Validation**: Partner photo uploads verify authentic binary magic bytes (`JPEG`, `PNG`, `WebP`) in `detectImageMagicMime()` in addition to size limits (5 MB) and MIME matching.
- [ ] **RBAC & Multi-Tenant Isolation**:
  - Every `/api/v1/admin/*` route enforces `assertAdminAccess` (platform role + MFA in production).
  - Every `/api/v1/partner/*` route enforces authentication + `PartnerMember` org scoping (`TENANT_ISOLATION_VIOLATION` on cross-org access).
  - Every `/api/v1/me/*` route enforces authenticated self-ownership.
- [ ] **SSRF Protection**: iCal feed imports validate protocol (`https://`), reject credentials/non-standard ports, resolve DNS, block loopback/private/link-local/metadata IP ranges, bound redirects, and enforce payload size & timeout caps.
- [ ] **Encrypted Secrets at Rest**: Partner IBANs (`ibanEnc`), OAuth tokens (`accessTokenEnc`, `refreshTokenEnc`), and MFA secrets (`mfaSecretEnc`) are encrypted with AES-256-GCM and never serialized in API responses or logs (`redactSensitiveFields`).
- [ ] **No Raw SQL Injection Surface**: Static guardrail tests assert zero `$queryRawUnsafe` or `$executeRawUnsafe` calls across `apps/` and `packages/`.

---

## 3. GDPR / AVG Compliance Verification

- [ ] **Data Subject Export (`GET /api/v1/me/export`)**: Authenticated customer can download their complete profile, bookings, and review data in JSON format.
- [ ] **Right to Erasure (`POST /api/v1/me/delete`)**: Anonymizes customer PII (`name`, `email`, `phone`, `notes`) while preserving statutory 7-year Dutch financial/VAT ledger & invoice integrity (`Belastingdienst` retention obligation).
- [ ] **EU Data Residency**: Confirm database, Redis, R2 bucket, and email processor regions are pinned to EU datacenters with executed DPAs (Data Processing Agreements).
- [ ] **Privacy & Cookie Policy**: No third-party ad/tracking pixels loaded without explicit consent.

---

## 4. Health Monitoring & Incident Playbooks

### Readiness Probe (`GET /api/v1/health`)
- Returns HTTP `200` (`status: "ok"`) when PostgreSQL is reachable with `btree_gist` + `postgis` extensions active.
- Returns HTTP `503` (`status: "degraded"`) if PostgreSQL or required GiST/PostGIS extensions fail — configure load balancer/orchestrator health checks to stop routing traffic on `503`.
- Reports Redis connectivity (`redis.connected`, `redis.latencyMs`), active adapter switchover status, and `productionReadiness` error/warning counts (without exposing raw secrets or connection URLs).

### Playbook A — Stale External Calendar Sync
1. Inspect `/admin` -> **Calendar Monitor** (`GET /api/v1/admin/calendars/monitor`) for stale connections or dead-letter outbox jobs.
2. Replay failed outbox jobs via `POST /api/v1/admin/calendars/outbox/[jobId]/replay` or trigger manual pull sync via `POST /api/v1/partner/calendars/[connectionId]/sync`.
3. Note: Fail-closed staleness guard automatically prevents online bookings on suites whose external calendar sync exceeds `CALENDAR_STALENESS_THRESHOLD_MINS`.

### Playbook B — External Double-Booking Conflict
1. Locate open conflicts in `/admin` -> **Conflicten** (`BookingConflict`).
2. Contact partner & guest to either reschedule (`POST /api/v1/bookings/[id]/reschedule`) or cancel with full refund (`POST /api/v1/admin/bookings/[bookingId]/refunds`).
3. Mark conflict resolved with audit note (`POST /api/v1/admin/conflicts/[conflictId]/resolve`).

### Playbook C — Payment Webhook Delay / Missed Webhook
1. Background worker (`apps/worker`) runs `reconcileStalePayments` periodically to poll Mollie directly for any `PENDING` payment older than threshold.
2. Late payments received after hold expiration automatically verify slot availability: if still free, the booking is confirmed (`LATE_PAYMENT_REACQUIRED`); if taken, a `BookingConflict` is raised and automated refund/ops alert is triggered.

### Playbook D — Database Point-in-Time Recovery (PITR)
1. Enable continuous WAL archiving / 14+ day PITR on managed EU PostgreSQL before launch.
2. Run quarterly restore drills into a staging database and execute `pnpm test` against the restored snapshot to validate GiST exclusion constraints and ledger balance invariants (`SUM(debit_cents) == SUM(credit_cents)`).

---

## 5. Automated QA Verification Suite

Run before every production release:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter @privesauna/worker check
pnpm build
```

Verified automated suites include:
- **Booking Engine & Concurrency (`booking-engine-concurrency.test.ts`, `booking-chaos-regression.test.ts`)**: 30-way concurrent hold storm, cleaning-buffer boundary enforcement, DST transition safety, hold-expiry reap & re-acquisition race.
- **Calendar Sync & SSRF (`calendar-sync-ssrf-ical.test.ts`, `booking-calendar-12-scenarios.test.ts`)**: 12 end-to-end two-way sync & fail-closed scenarios, private-IP SSRF rejection.
- **Payments, Ledger & Finance (`payments-ledger-mollie.test.ts`, `payments-finance.test.ts`)**: Double-entry balance invariance, idempotent concurrent webhook reconciliation, idempotent refunds, over-refund blocking, payout batching & VAT invoices.
- **Security Hardening & RBAC (`security-hardening.test.ts`, `rbac.test.ts`, `rbac-db.test.ts`, `admin-notifications.test.ts`)**: Security headers/CSP, magic-byte upload checks, rate limiting, production env audit, static route-guard & secret-hygiene verification.
- **i18n & Storefront (`i18n-parity.test.ts`, `customer-storefront.test.ts`, `partner-dashboard.test.ts`)**: Exact NL/EN/DE key parity, booking checkout flow, partner management & GDPR export/anonymization.
