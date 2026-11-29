import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@privesauna/db";
import {
  assertHoldCallerAuthorized,
  cancelBooking,
  createBookingFromHold,
  createBookingHold,
  releaseBookingHold,
  releaseManualBlock,
  rescheduleBooking,
  verifySessionTokenHash,
} from "@privesauna/booking-engine";
import { ApiError } from "@privesauna/shared";
import {
  assertSafeTenantMediaUrl,
  sanitizePartnerOrgDir,
} from "../../apps/web/src/lib/partner-context";

const REPO_ROOT = path.resolve(__dirname, "../..");

function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function collectFiles(dir: string, predicate: (filePath: string) => boolean): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === "dist") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, predicate));
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

async function expectApiError(
  fn: () => Promise<unknown> | unknown,
  expectedStatus: number,
  expectedCode?: string,
) {
  try {
    await fn();
    expect.unreachable(`Expected ApiError(${expectedStatus}, ${expectedCode ?? "*"})`);
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    const apiErr = err as ApiError;
    expect(apiErr.statusCode).toBe(expectedStatus);
    if (expectedCode) {
      expect(apiErr.code).toBe(expectedCode);
    }
  }
}

describe("Tenant & customer isolation — Hold ownership & timing-safe token verification", () => {
  it("verifies session tokens in constant time and rejects invalid/missing inputs", () => {
    const token = "a".repeat(48);
    const hash = sha256(token);

    expect(verifySessionTokenHash(token, hash)).toBe(true);
    expect(verifySessionTokenHash("b".repeat(48), hash)).toBe(false);
    expect(verifySessionTokenHash("", hash)).toBe(false);
    expect(verifySessionTokenHash(null, hash)).toBe(false);
    expect(verifySessionTokenHash(token, null)).toBe(false);
    expect(verifySessionTokenHash(token, "short")).toBe(false);
  });

  it("blocks cross-user, unauthenticated, and guest-token takeovers on user-owned holds", () => {
    const userHold = {
      userId: "user_victim",
      sessionTokenHash: sha256("stale_browser_token_123456"),
    };

    // Matching user succeeds
    expect(() =>
      assertHoldCallerAuthorized(userHold, { userId: "user_victim" }, "denied"),
    ).not.toThrow();

    // Unauthenticated caller cannot hijack user-owned hold
    expect(() =>
      assertHoldCallerAuthorized(userHold, { userId: null, sessionToken: null }, "denied"),
    ).toThrowError(ApiError);

    // Unauthenticated caller WITH stale browser sessionToken still cannot hijack user-owned hold
    expect(() =>
      assertHoldCallerAuthorized(
        userHold,
        { userId: null, sessionToken: "stale_browser_token_123456" },
        "denied",
      ),
    ).toThrowError(ApiError);

    // Different authenticated user cannot hijack user-owned hold
    expect(() =>
      assertHoldCallerAuthorized(
        userHold,
        { userId: "user_attacker", sessionToken: "stale_browser_token_123456" },
        "denied",
      ),
    ).toThrowError(ApiError);
  });

  it("blocks logged-in attacker and wrong-token guest on guest-owned holds while permitting guest sign-in handoff", () => {
    const guestToken = "guest_secret_token_9876543210";
    const guestHold = {
      userId: null,
      sessionTokenHash: sha256(guestToken),
    };

    // Guest with matching token succeeds
    expect(() =>
      assertHoldCallerAuthorized(guestHold, { userId: null, sessionToken: guestToken }, "denied"),
    ).not.toThrow();

    // Guest who signed in mid-checkout AND supplies matching sessionToken succeeds
    expect(() =>
      assertHoldCallerAuthorized(
        guestHold,
        { userId: "user_new_signup", sessionToken: guestToken },
        "denied",
      ),
    ).not.toThrow();

    // Logged-in attacker WITHOUT guest's sessionToken is blocked (previously bypassed!)
    expect(() =>
      assertHoldCallerAuthorized(
        guestHold,
        { userId: "user_attacker", sessionToken: null },
        "denied",
      ),
    ).toThrowError(ApiError);

    // Unauthenticated caller with no or wrong token is blocked
    expect(() =>
      assertHoldCallerAuthorized(guestHold, { userId: null, sessionToken: null }, "denied"),
    ).toThrowError(ApiError);
    expect(() =>
      assertHoldCallerAuthorized(
        guestHold,
        { userId: null, sessionToken: "wrong_token_12345678" },
        "denied",
      ),
    ).toThrowError(ApiError);
  });
});

describe("Tenant & customer isolation — Booking-engine domain guards", () => {
  it("blocks cross-user and cross-guest Idempotency-Key replay on createBookingHold", async () => {
    const victimHold = {
      id: "hold_victim_1",
      suiteId: "suite_1",
      suite: { locationId: "loc_1" },
      userId: "user_victim",
      sessionTokenHash: null,
      status: "ACTIVE",
      guestStartUtc: new Date("2026-12-01T14:00:00Z"),
      guestEndUtc: new Date("2026-12-01T16:00:00Z"),
      effectiveStartUtc: new Date("2026-12-01T14:00:00Z"),
      effectiveEndUtc: new Date("2026-12-01T16:30:00Z"),
      guestCount: 2,
      expiresAtUtc: new Date("2026-12-01T13:00:00Z"),
      maxExpiresAtUtc: new Date("2026-12-01T13:15:00Z"),
      pricingSnapshotJson: { currency: "EUR", totalCents: 12000 },
    };

    const mockClient = {
      bookingHold: {
        findUnique: vi.fn().mockResolvedValue(victimHold),
      },
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: "alloc_victim_1",
          guest_start_utc: victimHold.guestStartUtc,
          guest_end_utc: victimHold.guestEndUtc,
          effective_start_utc: victimHold.effectiveStartUtc,
          effective_end_utc: victimHold.effectiveEndUtc,
        },
      ]),
    } as unknown as PrismaClient;

    await expectApiError(
      () =>
        createBookingHold({
          suiteId: "suite_1",
          guestStartUtc: new Date("2026-12-01T14:00:00Z"),
          guestEndUtc: new Date("2026-12-01T16:00:00Z"),
          guestCount: 2,
          idempotencyKey: "predictable-key-1",
          userId: "user_attacker",
          now: new Date("2026-12-01T12:00:00Z"),
          client: mockClient,
        }),
      403,
      "FORBIDDEN",
    );

    // Same user replay is allowed
    const replayed = await createBookingHold({
      suiteId: "suite_1",
      guestStartUtc: new Date("2026-12-01T14:00:00Z"),
      guestEndUtc: new Date("2026-12-01T16:00:00Z"),
      guestCount: 2,
      idempotencyKey: "predictable-key-1",
      userId: "user_victim",
      now: new Date("2026-12-01T12:00:00Z"),
      client: mockClient,
    });
    expect(replayed.idempotentReplay).toBe(true);
    expect(replayed.holdId).toBe("hold_victim_1");
  });

  it("blocks cross-user and unauthenticated Idempotency-Key replay on createBookingFromHold", async () => {
    const existingBooking = {
      id: "bk_victim_1",
      bookingNumber: "ES-2026-0001",
      suiteId: "suite_1",
      locationId: "loc_1",
      partnerOrgId: "org_a",
      customerId: "user_victim",
      status: "PENDING_PAYMENT",
      guestStartUtc: new Date("2026-12-01T14:00:00Z"),
      guestEndUtc: new Date("2026-12-01T16:00:00Z"),
      effectiveStartUtc: new Date("2026-12-01T14:00:00Z"),
      effectiveEndUtc: new Date("2026-12-01T16:30:00Z"),
      durationMins: 120,
      guestCount: 2,
      subtotalCents: 10000,
      extrasCents: 0,
      discountCents: 0,
      vatCents: 900,
      totalCents: 10900,
      depositDueCents: 3000,
      amountPaidCents: 0,
      hold: {
        userId: "user_victim",
        sessionTokenHash: null,
        expiresAtUtc: new Date("2026-12-01T13:00:00Z"),
      },
    };

    const mockClient = {
      booking: {
        findUnique: vi.fn().mockResolvedValue(existingBooking),
      },
    } as unknown as PrismaClient;

    // Different authenticated user cannot replay booking Idempotency-Key
    await expectApiError(
      () =>
        createBookingFromHold({
          holdId: "hold_other",
          idempotencyKey: "shared-booking-key",
          customerUserId: "user_attacker",
          customerName: "Attacker",
          customerEmail: "attacker@example.local",
          client: mockClient,
        }),
      403,
      "FORBIDDEN",
    );

    // Unauthenticated guest cannot replay user-owned booking Idempotency-Key
    await expectApiError(
      () =>
        createBookingFromHold({
          holdId: "hold_other",
          idempotencyKey: "shared-booking-key",
          customerUserId: null,
          sessionToken: "guest_token_12345678",
          customerName: "Attacker",
          customerEmail: "attacker@example.local",
          client: mockClient,
        }),
      403,
      "FORBIDDEN",
    );

    // Original owner succeeds
    const ok = await createBookingFromHold({
      holdId: "hold_victim",
      idempotencyKey: "shared-booking-key",
      customerUserId: "user_victim",
      customerName: "Victim",
      customerEmail: "victim@example.local",
      client: mockClient,
    });
    expect(ok.idempotentReplay).toBe(true);
    expect(ok.booking.id).toBe("bk_victim_1");
  });

  it("blocks releasing another user's or guest's hold in releaseBookingHold unless isAdmin is true", async () => {
    const guestHold = {
      id: "hold_guest_1",
      suiteId: "suite_1",
      userId: null,
      sessionTokenHash: sha256("real_guest_token_12345"),
      status: "ACTIVE",
      guestStartUtc: new Date("2026-12-01T14:00:00Z"),
      suite: { location: { timezone: "Europe/Amsterdam" } },
    };

    const tx = {
      bookingHold: {
        findUnique: vi.fn().mockResolvedValue(guestHold),
        update: vi.fn().mockResolvedValue({ ...guestHold, status: "RELEASED" }),
      },
      $executeRaw: vi.fn().mockResolvedValue(1),
      $queryRaw: vi.fn().mockResolvedValue([]),
      suite: { findUnique: vi.fn().mockResolvedValue(null) },
    };
    const mockClient = {
      $transaction: vi.fn((cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
      suite: {
        findUnique: vi.fn().mockResolvedValue({
          id: "suite_1",
          locationId: "loc_1",
          minDurationMins: 120,
          status: "ACTIVE",
          location: { status: "PAUSED", timezone: "Europe/Amsterdam" },
          durationOptions: [],
          weeklySchedules: [],
          calendarConnections: [],
        }),
      },
      suiteDailyAvailability: { upsert: vi.fn().mockResolvedValue({}) },
    } as unknown as PrismaClient;

    // Logged-in attacker without guest token cannot release guest hold
    await expectApiError(
      () =>
        releaseBookingHold({
          holdId: "hold_guest_1",
          actorUserId: "user_attacker",
          sessionToken: null,
          client: mockClient,
        }),
      403,
      "FORBIDDEN",
    );

    // Admin override can release another actor's hold
    const adminResult = await releaseBookingHold({
      holdId: "hold_guest_1",
      actorUserId: "admin_user_1",
      sessionToken: null,
      isAdmin: true,
      client: mockClient,
    });
    expect(adminResult).toEqual({ holdId: "hold_guest_1", released: true });
    expect(tx.bookingHold.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "hold_guest_1" },
        data: expect.objectContaining({ status: "RELEASED", releaseReason: "ADMIN_CANCELLED" }),
      }),
    );
  });

  it("fails closed on partner/customer cancelBooking and rescheduleBooking tenant mismatches", async () => {
    const bookingRow = {
      id: "bk_1",
      bookingNumber: "ES-2026-0002",
      suiteId: "suite_a",
      locationId: "loc_a",
      partnerOrgId: "org_a",
      customerId: "user_victim",
      status: "CONFIRMED",
      guestStartUtc: new Date("2026-12-05T14:00:00Z"),
      guestEndUtc: new Date("2026-12-05T16:00:00Z"),
      effectiveStartUtc: new Date("2026-12-05T14:00:00Z"),
      effectiveEndUtc: new Date("2026-12-05T16:30:00Z"),
      durationMins: 120,
      guestCount: 2,
      subtotalCents: 10000,
      extrasCents: 0,
      discountCents: 0,
      vatCents: 900,
      totalCents: 10900,
      depositDueCents: 3000,
      amountPaidCents: 10900,
      cancellationPolicySnapshotJson: {
        policyType: "MODERATE",
        fullRefundHoursBefore: 72,
        partialRefundHoursBefore: 24,
        partialRefundPercent: 50,
      },
      suite: {
        id: "suite_a",
        locationId: "loc_a",
        location: { partnerOrgId: "org_a", timezone: "Europe/Amsterdam" },
      },
    };

    const tx = {
      booking: { findUnique: vi.fn().mockResolvedValue(bookingRow) },
    };
    const mockClient = {
      $transaction: vi.fn((cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaClient;

    // Missing partnerOrgId must fail closed (prevents silent undefined !== org_a edge cases)
    await expectApiError(
      () =>
        cancelBooking({
          bookingId: "bk_1",
          cancelledBy: "PARTNER",
          actorUserId: "user_partner_b",
          partnerOrgId: null,
          client: mockClient,
        }),
      403,
      "FORBIDDEN",
    );

    // Cross-tenant partnerOrgId must fail closed
    await expectApiError(
      () =>
        cancelBooking({
          bookingId: "bk_1",
          cancelledBy: "PARTNER",
          actorUserId: "user_partner_b",
          partnerOrgId: "org_b",
          client: mockClient,
        }),
      403,
      "FORBIDDEN",
    );

    // Customer cancellation without actorUserId on customer-owned booking must fail closed
    await expectApiError(
      () =>
        cancelBooking({
          bookingId: "bk_1",
          cancelledBy: "CUSTOMER",
          actorUserId: null,
          client: mockClient,
        }),
      403,
      "FORBIDDEN",
    );

    // Same fail-closed guarantees on rescheduleBooking
    await expectApiError(
      () =>
        rescheduleBooking({
          bookingId: "bk_1",
          newGuestStartUtc: new Date("2026-12-06T14:00:00Z"),
          newGuestEndUtc: new Date("2026-12-06T16:00:00Z"),
          actorRole: "PARTNER",
          actorUserId: "user_partner_b",
          partnerOrgId: "org_b",
          client: mockClient,
        }),
      403,
      "FORBIDDEN",
    );

    await expectApiError(
      () =>
        rescheduleBooking({
          bookingId: "bk_1",
          newGuestStartUtc: new Date("2026-12-06T14:00:00Z"),
          newGuestEndUtc: new Date("2026-12-06T16:00:00Z"),
          actorRole: "CUSTOMER",
          actorUserId: null,
          client: mockClient,
        }),
      403,
      "FORBIDDEN",
    );
  });

  it("blocks cross-org and cross-suite block deletion in releaseManualBlock", async () => {
    const blockRow = {
      id: "alloc_1",
      suite_id: "suite_a_1",
      partner_org_id: "org_a",
      kind: "MANUAL_BLOCK",
      status: "ACTIVE",
      guest_start_utc: new Date("2026-12-01T10:00:00Z"),
      timezone: "Europe/Amsterdam",
    };

    const tx = {
      $queryRaw: vi.fn().mockResolvedValue([blockRow]),
    };
    const mockClient = {
      $transaction: vi.fn((cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as PrismaClient;

    // Cross-org block release -> 403
    await expectApiError(
      () =>
        releaseManualBlock({
          allocationId: "alloc_1",
          partnerOrgId: "org_b",
          suiteId: "suite_a_1",
          client: mockClient,
        }),
      403,
      "FORBIDDEN",
    );

    // Same-org, wrong-suite block release -> 404
    await expectApiError(
      () =>
        releaseManualBlock({
          allocationId: "alloc_1",
          partnerOrgId: "org_a",
          suiteId: "suite_a_2",
          client: mockClient,
        }),
      404,
      "NOT_FOUND",
    );
  });
});

describe("Tenant & customer isolation — Partner media URL sanitization", () => {
  it("allows own-org uploads on exact origin, safe relative paths, and external https URLs", () => {
    expect(sanitizePartnerOrgDir("org_alpha-1")).toBe("org_alpha-1");
    expect(() =>
      assertSafeTenantMediaUrl("/uploads/partner/org_alpha-1/1700000-abc123.webp", "org_alpha-1"),
    ).not.toThrow();
    expect(() =>
      assertSafeTenantMediaUrl(
        "/api/v1/uploads/partner/org_alpha-1/1700000-abc123.webp",
        "org_alpha-1",
      ),
    ).not.toThrow();
    expect(() =>
      assertSafeTenantMediaUrl(
        "https://eigensauna.nl/uploads/partner/org_alpha-1/1700000-abc123.webp",
        "org_alpha-1",
        { trustedOrigins: ["https://eigensauna.nl"] },
      ),
    ).not.toThrow();
    expect(() =>
      assertSafeTenantMediaUrl(
        "https://eigensauna.nl/api/v1/uploads/partner/org_alpha-1/1700000-abc123.webp",
        "org_alpha-1",
        { trustedOrigins: ["https://eigensauna.nl"] },
      ),
    ).not.toThrow();
    expect(() => assertSafeTenantMediaUrl("/images/hero.jpg", "org_alpha-1")).not.toThrow();
    expect(() =>
      assertSafeTenantMediaUrl("https://cdn.example.com/photos/sauna.jpg", "org_alpha-1"),
    ).not.toThrow();
    expect(() => assertSafeTenantMediaUrl(null, "org_alpha-1")).not.toThrow();
  });

  it("blocks cross-tenant /uploads/partner references, origin spoofing, encoding/slash bypasses, and unsafe schemes", async () => {
    const opts = { trustedOrigins: ["https://eigensauna.nl"] };

    await expectApiError(
      () => assertSafeTenantMediaUrl("/uploads/partner/org_beta/photo.jpg", "org_alpha", opts),
      403,
      "TENANT_ISOLATION_VIOLATION",
    );
    await expectApiError(
      () =>
        assertSafeTenantMediaUrl(
          "https://eigensauna.nl/uploads/partner/org_beta/photo.jpg",
          "org_alpha",
          opts,
        ),
      403,
      "TENANT_ISOLATION_VIOLATION",
    );
    // Double-slash, dot-segment, casing, percent-encoded, and prefixed path bypasses
    await expectApiError(
      () => assertSafeTenantMediaUrl("/uploads//partner/org_beta/photo.jpg", "org_alpha", opts),
      403,
      "TENANT_ISOLATION_VIOLATION",
    );
    await expectApiError(
      () =>
        assertSafeTenantMediaUrl(
          "https://eigensauna.nl/uploads//partner/org_beta/photo.jpg",
          "org_alpha",
          opts,
        ),
      403,
      "TENANT_ISOLATION_VIOLATION",
    );
    await expectApiError(
      () => assertSafeTenantMediaUrl("/%75ploads/partner/org_beta/photo.jpg", "org_alpha", opts),
      403,
      "TENANT_ISOLATION_VIOLATION",
    );
    await expectApiError(
      () =>
        assertSafeTenantMediaUrl(
          "/uploads/partner/%6f%72%67_beta/photo.jpg",
          "org_alpha",
          opts,
        ),
      403,
      "TENANT_ISOLATION_VIOLATION",
    );
    await expectApiError(
      () => assertSafeTenantMediaUrl("/Uploads/Partner/org_beta/photo.jpg", "org_alpha", opts),
      403,
      "TENANT_ISOLATION_VIOLATION",
    );
    await expectApiError(
      () =>
        assertSafeTenantMediaUrl("/api/v1/uploads/partner/org_beta/photo.jpg", "org_alpha", opts),
      403,
      "TENANT_ISOLATION_VIOLATION",
    );
    // Exact origin mismatch on /uploads/partner/ even with matching org segment
    await expectApiError(
      () =>
        assertSafeTenantMediaUrl(
          "https://eigensauna.nl.evil.example/uploads/partner/org_alpha/photo.jpg",
          "org_alpha",
          opts,
        ),
      403,
      "TENANT_ISOLATION_VIOLATION",
    );
    await expectApiError(
      () =>
        assertSafeTenantMediaUrl(
          "https://eigensauna.nl@evil.example/uploads/partner/org_alpha/photo.jpg",
          "org_alpha",
          opts,
        ),
      400,
      "VALIDATION_ERROR",
    );
    // Non-canonical own-org paths (nested dirs, double slash, query smuggling, traversal)
    await expectApiError(
      () =>
        assertSafeTenantMediaUrl(
          "/uploads/partner/org_alpha/../org_beta/photo.jpg",
          "org_alpha",
          opts,
        ),
      400,
      "VALIDATION_ERROR",
    );
    await expectApiError(
      () =>
        assertSafeTenantMediaUrl(
          "/uploads/partner/org_alpha/%2e%2e/org_beta/photo.jpg",
          "org_alpha",
          opts,
        ),
      400,
      "VALIDATION_ERROR",
    );
    await expectApiError(
      () => assertSafeTenantMediaUrl("/uploads/partner/org_alpha/sub/photo.jpg", "org_alpha", opts),
      400,
      "VALIDATION_ERROR",
    );
    await expectApiError(
      () => assertSafeTenantMediaUrl("/uploads//partner/org_alpha/photo.jpg", "org_alpha", opts),
      400,
      "VALIDATION_ERROR",
    );
    await expectApiError(
      () =>
        assertSafeTenantMediaUrl("/api/v2/uploads/partner/org_alpha/photo.jpg", "org_alpha", opts),
      400,
      "VALIDATION_ERROR",
    );
    await expectApiError(
      () =>
        assertSafeTenantMediaUrl(
          "https://eigensauna.nl.evil.example/api/v1/uploads/partner/org_alpha/photo.jpg",
          "org_alpha",
          opts,
        ),
      403,
      "TENANT_ISOLATION_VIOLATION",
    );
    await expectApiError(
      () => assertSafeTenantMediaUrl("//evil.example/tracker.png", "org_alpha", opts),
      400,
      "VALIDATION_ERROR",
    );
    await expectApiError(
      () => assertSafeTenantMediaUrl("javascript:alert(1)", "org_alpha", opts),
      400,
      "VALIDATION_ERROR",
    );
    await expectApiError(
      () => assertSafeTenantMediaUrl("data:image/svg+xml,<svg/>", "org_alpha", opts),
      400,
      "VALIDATION_ERROR",
    );
    await expectApiError(() => sanitizePartnerOrgDir("../../../"), 400, "VALIDATION_ERROR");
  });
});

describe("Tenant & customer isolation — Static API route invariants", () => {
  it("verifies every /api/v1/partner route checks partner auth before any Prisma lookup or multipart parse", () => {
    const partnerDir = path.join(REPO_ROOT, "apps/web/src/app/api/v1/partner");
    const routes = collectFiles(partnerDir, (f) => f.endsWith("/route.ts"));
    expect(routes.length).toBeGreaterThanOrEqual(20);

    const authGateRegex =
      /\b(assertAnyPartnerAccess|resolvePartnerOrgAccess|assertPartnerOrgAccess|assertAuthenticated|getPartnerOrganizationForPrincipal|listPartnerOrganizationsForPrincipal)\s*\(/;

    for (const routeFile of routes) {
      const rel = path.relative(REPO_ROOT, routeFile);
      const content = fs.readFileSync(routeFile, "utf8");
      const handlerMatches = [...content.matchAll(/export async function (GET|POST|PATCH|PUT|DELETE)\b/g)];
      expect(handlerMatches.length, `${rel} should export at least one handler`).toBeGreaterThan(0);

      for (let i = 0; i < handlerMatches.length; i++) {
        const start = handlerMatches[i]!.index!;
        const end = handlerMatches[i + 1]?.index ?? content.length;
        const body = content.slice(start, end);

        const authIdx = body.search(authGateRegex);
        expect(authIdx, `${rel} ${handlerMatches[i]![1]} must enforce an auth/tenant guard`).toBeGreaterThan(-1);

        const firstPrismaIdx = body.search(/\bprisma\./);
        if (firstPrismaIdx !== -1) {
          expect(
            authIdx,
            `${rel} ${handlerMatches[i]![1]} must check auth before querying prisma.*`,
          ).toBeLessThan(firstPrismaIdx);
        }

        const firstFormDataIdx = body.search(/request\.formData\s*\(/);
        if (firstFormDataIdx !== -1) {
          expect(
            authIdx,
            `${rel} ${handlerMatches[i]![1]} must check auth before parsing multipart formData`,
          ).toBeLessThan(firstFormDataIdx);
        }
      }
    }
  });

  it("forbids non-constant-time equality checks on sessionTokenHash across API routes", () => {
    const apiDir = path.join(REPO_ROOT, "apps/web/src/app/api");
    const routes = collectFiles(apiDir, (f) => f.endsWith("/route.ts"));

    for (const routeFile of routes) {
      const rel = path.relative(REPO_ROOT, routeFile);
      const content = fs.readFileSync(routeFile, "utf8");
      expect(
        content,
        `${rel} must use constant-time verifySessionTokenHash instead of ===/!== on sessionTokenHash`,
      ).not.toMatch(/hashSessionToken\([^)]*\)\s*={2,3}\s*[^;]*sessionTokenHash|sessionTokenHash\s*={2,3}\s*hashSessionToken/);
    }
  });

  it("verifies critical IDOR regression fixes remain intact in route handlers", () => {
    const partnerBookingRoute = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/app/api/v1/partner/bookings/[bookingId]/route.ts"),
      "utf8",
    );
    expect(partnerBookingRoute).toMatch(/partnerOrgId:\s*booking\.partnerOrgId/);

    const partnerBlocksRoute = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/app/api/v1/partner/suites/[suiteId]/blocks/route.ts"),
      "utf8",
    );
    expect(partnerBlocksRoute).toMatch(/suiteId:\s*suite\.id/);

    const oauthCallbackRoute = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/app/api/v1/partner/calendars/oauth/[provider]/callback/route.ts"),
      "utf8",
    );
    expect(oauthCallbackRoute).toMatch(/state\.userId\s*!==\s*principal!\.userId/);
    expect(oauthCallbackRoute).toMatch(/suite\.location\.partnerOrgId\s*!==\s*state\.partnerOrgId/);

    const promoValidateRoute = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/app/api/v1/promos/validate/route.ts"),
      "utf8",
    );
    expect(promoValidateRoute).toMatch(/validateDiscountCode\(/);
    expect(promoValidateRoute).toMatch(/partnerOrgId:\s*parsed\.data\.partnerOrgId\s*\?\?\s*null/);

    const discountsEngine = fs.readFileSync(
      path.join(REPO_ROOT, "packages/booking-engine/src/discounts.ts"),
      "utf8",
    );
    expect(discountsEngine).toMatch(
      /if\s*\(\s*promo\.partnerOrgId\s*&&\s*promo\.partnerOrgId\s*!==\s*input\.partnerOrgId\s*\)/,
    );

    const referralsRoute = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/app/api/v1/referrals/route.ts"),
      "utf8",
    );
    expect(referralsRoute).not.toMatch(/getServerAuthPrincipal\(\s*\)/);
    expect(referralsRoute).toMatch(/assertAuthenticated\(\s*principal\s*\)/);
    expect(referralsRoute).toMatch(/if\s*\(\s*!principal\s*&&\s*!isStubMode\s*\)/);
    expect(referralsRoute).toMatch(/accepted:\s*true/);
    expect(referralsRoute).not.toMatch(/if\s*\(\s*existing\s*\|\|\s*registeredOwner\s*\)\s*\{\s*throw/);

    const holdByIdRoute = fs.readFileSync(
      path.join(REPO_ROOT, "apps/web/src/app/api/v1/holds/[holdId]/route.ts"),
      "utf8",
    );
    expect(holdByIdRoute).toMatch(
      /releaseBookingHold\(\{[\s\S]*\ballowAdminOverride:\s*hasAdminPermission\(principal,\s*ADMIN_MODERATION_ROLES\)/,
    );
  });
});
