import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthPrincipal } from "@privesauna/shared";

const mockState = vi.hoisted(() => ({
  principal: null as AuthPrincipal | null,
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("@/lib/auth", () => ({
  auth: {
    api: {
      getSession: vi.fn(async () =>
        mockState.principal ? { user: { id: mockState.principal.userId } } : null,
      ),
    },
  },
}));

const rateLimitResult = {
  allowed: true,
  remaining: 99,
  limit: 100,
  resetAtMs: Date.now() + 60_000,
  headers: {},
};

vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: vi.fn(async () => rateLimitResult),
  enforceRateLimits: vi.fn(async () => rateLimitResult),
  hashRateLimitSubject: vi.fn((value: string) =>
    crypto.createHash("sha256").update(value.trim().toLowerCase()).digest("hex").slice(0, 24),
  ),
}));

vi.mock("@/lib/booking-notifications", () => ({
  notifyBookingConfirmed: vi.fn(async () => undefined),
  notifyBookingCancelled: vi.fn(async () => undefined),
}));

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
  },
  bookingHold: {
    findUnique: vi.fn(),
    count: vi.fn(async () => 0),
  },
  booking: {
    findUnique: vi.fn(),
  },
  payment: {
    findUnique: vi.fn(),
  },
  giftVoucher: {
    findUnique: vi.fn(),
    create: vi.fn(),
  },
  referralCode: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
  },
  referralAttribution: {
    upsert: vi.fn(),
  },
  location: {
    findUnique: vi.fn(),
  },
  suite: {
    findUnique: vi.fn(),
  },
  calendarConnection: {
    findUnique: vi.fn(),
  },
  review: {
    findUnique: vi.fn(),
  },
  partnerOrganization: {
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
  },
  auditLog: {
    create: vi.fn(),
  },
}));

vi.mock("@privesauna/db", () => ({
  prisma: prismaMock,
  loadAuthPrincipalByUserId: vi.fn(async () => mockState.principal),
  checkDatabaseHealth: vi.fn(async () => ({
    connected: true,
    extensions: { btree_gist: true, postgis: true },
  })),
  getAdminPlatformSummary: vi.fn(async () => ({})),
}));

const createBookingHoldMock = vi.hoisted(() =>
  vi.fn(async (input: { userId?: string | null; sessionToken?: string | null }) => ({
    holdId: "hold_new",
    userId: input.userId ?? null,
    sessionToken: input.sessionToken ?? null,
  })),
);
const releaseBookingHoldMock = vi.hoisted(() =>
  vi.fn(async ({ holdId }: { holdId: string }) => ({ holdId, released: true })),
);
const createBookingFromHoldMock = vi.hoisted(() =>
  vi.fn(async () => ({
    booking: { id: "bk_1" },
    holdExpiresAtUtc: new Date().toISOString(),
    idempotentReplay: false,
  })),
);

vi.mock("@privesauna/booking-engine", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createBookingHold: createBookingHoldMock,
    releaseBookingHold: releaseBookingHoldMock,
    createBookingFromHold: createBookingFromHoldMock,
  };
});

import { assertHoldOwnership } from "@privesauna/booking-engine";
import { signOAuthState } from "@privesauna/calendar-sync";
import { POST as createHoldPost } from "@/app/api/v1/holds/route";
import { DELETE as deleteHold, GET as getHold } from "@/app/api/v1/holds/[holdId]/route";
import { POST as createBookingPost } from "@/app/api/v1/bookings/route";
import { GET as getBooking } from "@/app/api/v1/bookings/[id]/route";
import { POST as createPaymentPost } from "@/app/api/v1/bookings/[id]/payments/route";
import { POST as stubSimulatePost } from "@/app/api/v1/payments/stub/simulate/route";
import { POST as createVoucherPost } from "@/app/api/v1/vouchers/route";
import { GET as getReferrals, POST as postReferrals } from "@/app/api/v1/referrals/route";
import { PATCH as patchPartnerLocation } from "@/app/api/v1/partner/locations/[locationId]/route";
import { PATCH as patchPartnerSuite } from "@/app/api/v1/partner/suites/[suiteId]/route";
import { GET as getPartnerFinance } from "@/app/api/v1/partner/finance/route";
import { DELETE as deletePartnerCalendar } from "@/app/api/v1/partner/calendars/[connectionId]/route";
import { GET as oauthCallbackGet } from "@/app/api/v1/partner/calendars/oauth/[provider]/callback/route";
import { POST as adminCreatePayouts } from "@/app/api/v1/admin/payouts/route";
import { PATCH as adminPartnerStatus } from "@/app/api/v1/admin/partners/[orgId]/status/route";
import { PATCH as adminModerateReview } from "@/app/api/v1/admin/reviews/[reviewId]/route";
import { GET as adminOverviewGet } from "@/app/api/v1/admin/overview/route";

function sha256(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

const customerA: AuthPrincipal = {
  userId: "user_customer_a",
  email: "anna@example.nl",
  name: "Anna",
  locale: "nl",
  platformRole: "CUSTOMER",
  mfaEnabled: false,
  partnerMemberships: [],
};

const customerB: AuthPrincipal = {
  userId: "user_customer_b",
  email: "bram@example.nl",
  name: "Bram",
  locale: "nl",
  platformRole: "CUSTOMER",
  mfaEnabled: false,
  partnerMemberships: [],
};

const partnerStaff: AuthPrincipal = {
  userId: "user_partner_staff",
  email: "staff@partner.nl",
  name: "Staff",
  locale: "nl",
  platformRole: "CUSTOMER",
  mfaEnabled: false,
  partnerMemberships: [
    {
      partnerOrgId: "org_alpha",
      partnerOrgSlug: "alpha",
      partnerOrgTradeName: "Spa Alpha",
      partnerOrgStatus: "ACTIVE",
      role: "STAFF",
    },
  ],
};

const partnerOwner: AuthPrincipal = {
  userId: "user_partner_owner",
  email: "owner@partner.nl",
  name: "Owner",
  locale: "nl",
  platformRole: "CUSTOMER",
  mfaEnabled: false,
  partnerMemberships: [
    {
      partnerOrgId: "org_alpha",
      partnerOrgSlug: "alpha",
      partnerOrgTradeName: "Spa Alpha",
      partnerOrgStatus: "ACTIVE",
      role: "OWNER",
    },
  ],
};

const supportAdmin: AuthPrincipal = {
  userId: "user_support",
  email: "support@eigensauna.nl",
  name: "Support",
  locale: "nl",
  platformRole: "SUPPORT",
  mfaEnabled: true,
  partnerMemberships: [],
};

const financeAdminNoMfa: AuthPrincipal = {
  userId: "user_finance_nomfa",
  email: "finance@eigensauna.nl",
  name: "Finance",
  locale: "nl",
  platformRole: "FINANCE",
  mfaEnabled: false,
  partnerMemberships: [],
};

const financeAdminWithMfa: AuthPrincipal = {
  ...financeAdminNoMfa,
  mfaEnabled: true,
};

const superAdminNoMfa: AuthPrincipal = {
  userId: "user_super_nomfa",
  email: "super@eigensauna.nl",
  name: "Super",
  locale: "nl",
  platformRole: "SUPER_ADMIN",
  mfaEnabled: false,
  partnerMemberships: [],
};

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  vi.clearAllMocks();
  mockState.principal = null;
  process.env = { ...ORIGINAL_ENV };
  prismaMock.bookingHold.count.mockResolvedValue(0);
  prismaMock.user.findUnique.mockResolvedValue(null);
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("Domain guard: assertHoldOwnership", () => {
  it("blocks unauthenticated, cross-user, and shared-sessionToken bypass on user-owned holds", () => {
    const sharedBrowserToken = "shared-browser-session-token-123456";
    const hold = {
      userId: "user_customer_a",
      sessionTokenHash: sha256(sharedBrowserToken),
    };
    expect(() => assertHoldOwnership({ hold })).toThrowError(/andere gebruiker/);
    // Even with a matching sessionTokenHash, guest token MUST NOT bypass userId ownership
    expect(() =>
      assertHoldOwnership({ hold, sessionToken: sharedBrowserToken }),
    ).toThrowError(/andere gebruiker/);
    expect(() =>
      assertHoldOwnership({
        hold,
        actorUserId: "user_customer_b",
        sessionToken: sharedBrowserToken,
      }),
    ).toThrowError(/andere gebruiker/);
    expect(() =>
      assertHoldOwnership({ hold, actorUserId: "user_customer_a" }),
    ).not.toThrow();
    expect(() =>
      assertHoldOwnership({ hold, allowAdminOverride: true }),
    ).not.toThrow();
  });

  it("blocks unauthenticated and logged-in cross-user hijacking of guest holds", () => {
    const secret = "guest-session-secret-0123456789abcdef";
    const hold = { userId: null, sessionTokenHash: sha256(secret) };
    expect(() => assertHoldOwnership({ hold })).toThrowError(/Ongeldige sessie/);
    expect(() =>
      assertHoldOwnership({ hold, actorUserId: "user_customer_b" }),
    ).toThrowError(/Ongeldige sessie/);
    expect(() =>
      assertHoldOwnership({ hold, sessionToken: "wrong-token-12345678" }),
    ).toThrowError(/Ongeldige sessie/);
    expect(() => assertHoldOwnership({ hold, sessionToken: secret })).not.toThrow();
    expect(() =>
      assertHoldOwnership({ hold, actorUserId: "user_customer_a", sessionToken: secret }),
    ).not.toThrow();
  });
});

describe("HTTP /api/v1 holds, bookings & payments authz guards", () => {
  it("POST /api/v1/holds rejects unauthenticated requests without sessionToken (401) and omits sessionToken when authenticated", async () => {
    const unauthRes = await createHoldPost(
      new Request("http://localhost:3000/api/v1/holds", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": "hold-idem-12345678",
        },
        body: JSON.stringify({
          suiteId: "suite_1",
          guestStartUtc: "2027-02-01T10:00:00.000Z",
          guestEndUtc: "2027-02-01T12:00:00.000Z",
          guestCount: 2,
        }),
      }),
    );
    expect(unauthRes.status).toBe(401);

    mockState.principal = customerA;
    const authRes = await createHoldPost(
      new Request("http://localhost:3000/api/v1/holds", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": "hold-idem-auth-12345678",
        },
        body: JSON.stringify({
          suiteId: "suite_1",
          guestStartUtc: "2027-02-01T10:00:00.000Z",
          guestEndUtc: "2027-02-01T12:00:00.000Z",
          guestCount: 2,
          sessionToken: "shared-browser-token-12345678",
        }),
      }),
    );
    expect(authRes.status).toBe(201);
    expect(createBookingHoldMock).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: customerA.userId,
        sessionToken: null,
      }),
    );
  });

  it("DELETE & GET /api/v1/holds/[holdId] reject guest sessionToken when hold is owned by a user (403)", async () => {
    const sharedBrowserToken = "shared-browser-token-98765432";
    prismaMock.bookingHold.findUnique.mockResolvedValue({
      id: "hold_user_a",
      userId: customerA.userId,
      sessionTokenHash: sha256(sharedBrowserToken),
      status: "ACTIVE",
      expiresAtUtc: new Date("2027-02-01T10:15:00.000Z"),
      suiteId: "suite_1",
      guestStartUtc: new Date("2027-02-01T10:00:00.000Z"),
      guestEndUtc: new Date("2027-02-01T12:00:00.000Z"),
      durationMins: 120,
      guestCount: 2,
      totalCents: 13000,
      pricingSnapshotJson: {},
      suite: {
        name: "Nordic",
        locationId: "loc_1",
        location: {
          slug: "utrecht",
          name: "Spa Utrecht",
          city: "Utrecht",
          cancellationPolicyType: "MODERATE",
          depositBps: 0,
        },
      },
      booking: null,
    });

    // Unauthenticated caller with browser sessionToken after logout
    const unauthDel = await deleteHold(
      new Request("http://localhost:3000/api/v1/holds/hold_user_a", {
        method: "DELETE",
        headers: { "x-session-token": sharedBrowserToken },
      }),
      { params: Promise.resolve({ holdId: "hold_user_a" }) },
    );
    expect(unauthDel.status).toBe(403);
    expect(releaseBookingHoldMock).not.toHaveBeenCalled();

    // Another logged-in user on the same browser with the same sessionToken
    mockState.principal = customerB;
    const otherUserGet = await getHold(
      new Request("http://localhost:3000/api/v1/holds/hold_user_a", {
        headers: { "x-session-token": sharedBrowserToken },
      }),
      { params: Promise.resolve({ holdId: "hold_user_a" }) },
    );
    expect(otherUserGet.status).toBe(403);
  });

  it("DELETE /api/v1/holds/[holdId] rejects unauthenticated requests without token before DB lookup (401)", async () => {
    const res = await deleteHold(
      new Request("http://localhost:3000/api/v1/holds/hold_1", { method: "DELETE" }),
      { params: Promise.resolve({ holdId: "hold_1" }) },
    );

    expect(res.status).toBe(401);
    expect(prismaMock.bookingHold.findUnique).not.toHaveBeenCalled();
    expect(releaseBookingHoldMock).not.toHaveBeenCalled();
  });

  it("DELETE /api/v1/holds/[holdId] blocks logged-in attacker from releasing a guest hold (403) and allows valid guest token", async () => {
    const secret = "real-guest-token-12345678";
    mockState.principal = customerB;
    prismaMock.bookingHold.findUnique.mockResolvedValue({
      id: "hold_guest_1",
      userId: null,
      sessionTokenHash: sha256(secret),
    });

    const attackerRes = await deleteHold(
      new Request("http://localhost:3000/api/v1/holds/hold_guest_1", { method: "DELETE" }),
      { params: Promise.resolve({ holdId: "hold_guest_1" }) },
    );
    expect(attackerRes.status).toBe(403);
    expect(releaseBookingHoldMock).not.toHaveBeenCalled();

    mockState.principal = null;
    const guestRes = await deleteHold(
      new Request("http://localhost:3000/api/v1/holds/hold_guest_1", {
        method: "DELETE",
        headers: { "x-session-token": secret },
      }),
      { params: Promise.resolve({ holdId: "hold_guest_1" }) },
    );
    expect(guestRes.status).toBe(200);
    expect(releaseBookingHoldMock).toHaveBeenCalledTimes(1);
  });

  it("POST /api/v1/bookings rejects unauthenticated hijack without token (401), cross-user guest hijack (403), and sessionToken bypass on user-owned hold (403)", async () => {
    const sharedToken = "shared-browser-token-abcdef12";
    const reqInit = {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "idempotency-key": "bk-idem-12345678",
      },
      body: JSON.stringify({
        holdId: "hold_victim",
        customerName: "Attacker",
        customerEmail: "attacker@example.nl",
      }),
    };

    const unauthRes = await createBookingPost(
      new Request("http://localhost:3000/api/v1/bookings", reqInit),
    );
    expect(unauthRes.status).toBe(401);
    expect(prismaMock.bookingHold.findUnique).not.toHaveBeenCalled();

    mockState.principal = customerB;
    prismaMock.bookingHold.findUnique.mockResolvedValue({
      id: "hold_victim",
      userId: null,
      sessionTokenHash: sha256("victim-guest-token-999999"),
    });
    const hijackRes = await createBookingPost(
      new Request("http://localhost:3000/api/v1/bookings", reqInit),
    );
    expect(hijackRes.status).toBe(403);

    // User-owned hold with sessionTokenHash stored must NOT be convertible via sessionToken alone
    mockState.principal = null;
    prismaMock.bookingHold.findUnique.mockResolvedValue({
      id: "hold_victim",
      userId: customerA.userId,
      sessionTokenHash: sha256(sharedToken),
    });
    const tokenBypassRes = await createBookingPost(
      new Request("http://localhost:3000/api/v1/bookings", {
        ...reqInit,
        body: JSON.stringify({
          holdId: "hold_victim",
          customerName: "Attacker",
          customerEmail: "attacker@example.nl",
          sessionToken: sharedToken,
        }),
      }),
    );
    expect(tokenBypassRes.status).toBe(403);
    expect(createBookingFromHoldMock).not.toHaveBeenCalled();
  });

  it("GET /api/v1/bookings/[id] blocks guest sessionToken bypass on a customer-owned booking (403)", async () => {
    const sharedToken = "shared-browser-token-booking-1234";
    prismaMock.booking.findUnique.mockResolvedValue({
      id: "bk_customer_a",
      customerId: customerA.userId,
      suite: { location: { partnerOrgId: "org_alpha" } },
      hold: { sessionTokenHash: sha256(sharedToken) },
    });

    const unauthWithToken = await getBooking(
      new Request("http://localhost:3000/api/v1/bookings/bk_customer_a", {
        headers: { "x-session-token": sharedToken },
      }),
      { params: Promise.resolve({ id: "bk_customer_a" }) },
    );
    expect(unauthWithToken.status).toBe(403);

    mockState.principal = customerB;
    const otherUserWithToken = await getBooking(
      new Request("http://localhost:3000/api/v1/bookings/bk_customer_a", {
        headers: { "x-session-token": sharedToken },
      }),
      { params: Promise.resolve({ id: "bk_customer_a" }) },
    );
    expect(otherUserWithToken.status).toBe(403);
  });

  it("GET /api/v1/bookings/[id], POST /bookings/[id]/payments & POST /payments/stub/simulate reject unauthenticated requests before DB lookup (401)", async () => {
    const getRes = await getBooking(
      new Request("http://localhost:3000/api/v1/bookings/bk_1"),
      { params: Promise.resolve({ id: "bk_1" }) },
    );
    expect(getRes.status).toBe(401);
    expect(prismaMock.booking.findUnique).not.toHaveBeenCalled();

    const payRes = await createPaymentPost(
      new Request("http://localhost:3000/api/v1/bookings/bk_1/payments", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": "pay-idem-12345678",
        },
        body: JSON.stringify({}),
      }),
      { params: Promise.resolve({ id: "bk_1" }) },
    );
    expect(payRes.status).toBe(401);
    expect(prismaMock.booking.findUnique).not.toHaveBeenCalled();

    process.env.PAYMENTS_PROVIDER = "stub";
    const simRes = await stubSimulatePost(
      new Request("http://localhost:3000/api/v1/payments/stub/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ externalPaymentId: "tr_stub_1234", outcome: "paid" }),
      }),
    );
    expect(simRes.status).toBe(401);
    expect(prismaMock.payment.findUnique).not.toHaveBeenCalled();
  });
});

describe("HTTP /api/v1/vouchers & /api/v1/referrals authz guards & storefront compatibility", () => {
  const voucherBody = JSON.stringify({
    amountCents: 10_000,
    purchaserName: "Anna",
    purchaserEmail: "anna@example.nl",
    recipientName: "Bram",
  });

  it("POST /api/v1/vouchers keeps public sandbox GiftVoucherClient working in stub mode while restricting live mode to finance admins", async () => {
    prismaMock.giftVoucher.create.mockResolvedValue({
      id: "v_1",
      code: "ES-GIFT-TEST",
      initialAmountCents: 10_000,
      remainingAmountCents: 10_000,
      recipientName: "Bram",
      expiresAt: new Date("2028-11-29T00:00:00.000Z"),
    });

    process.env.PAYMENTS_PROVIDER = "stub";
    const guestStub = await createVoucherPost(
      new Request("http://localhost:3000/api/v1/vouchers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: voucherBody,
      }),
    );
    expect(guestStub.status).toBe(201);

    process.env.PAYMENTS_PROVIDER = "mollie";
    process.env.NODE_ENV = "production";
    process.env.REQUIRE_ADMIN_MFA = "true";

    mockState.principal = null;
    const unauthLive = await createVoucherPost(
      new Request("http://localhost:3000/api/v1/vouchers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: voucherBody,
      }),
    );
    expect(unauthLive.status).toBe(401);

    mockState.principal = customerA;
    const customerLive = await createVoucherPost(
      new Request("http://localhost:3000/api/v1/vouchers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: voucherBody,
      }),
    );
    expect(customerLive.status).toBe(403);

    mockState.principal = supportAdmin;
    const supportLive = await createVoucherPost(
      new Request("http://localhost:3000/api/v1/vouchers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: voucherBody,
      }),
    );
    expect(supportLive.status).toBe(403);

    mockState.principal = financeAdminNoMfa;
    const financeNoMfaLive = await createVoucherPost(
      new Request("http://localhost:3000/api/v1/vouchers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: voucherBody,
      }),
    );
    expect(financeNoMfaLive.status).toBe(403);

    mockState.principal = financeAdminWithMfa;
    const financeMfaLive = await createVoucherPost(
      new Request("http://localhost:3000/api/v1/vouchers", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: voucherBody,
      }),
    );
    expect(financeMfaLive.status).toBe(201);
  });

  it("GET & POST /api/v1/referrals return identical stub-mode responses without leaking existence and gate live mode", async () => {
    const getUnauth = await getReferrals(new Request("http://localhost:3000/api/v1/referrals"));
    expect(getUnauth.status).toBe(401);

    // In stub mode, anonymous POST /api/v1/referrals MUST return the exact same
    // status and JSON payload for fresh emails, existing referral codes, and
    // existing user accounts so callers cannot enumerate accounts or codes.
    process.env.PAYMENTS_PROVIDER = "stub";
    prismaMock.referralCode.findFirst.mockResolvedValue(null);
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.referralCode.create.mockResolvedValue({
      code: "ES-GUEST-1234",
      ownerName: "Gast",
      rewardCents: 1500,
      friendRewardCents: 1500,
    });
    const freshEmailAttempt = await postReferrals(
      new Request("http://localhost:3000/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ownerEmail: "fresh-guest@example.nl", ownerName: "Gast" }),
      }),
    );
    expect(freshEmailAttempt.status).toBe(200);
    const freshEmailBody = (await freshEmailAttempt.json()) as Record<string, unknown>;
    expect(freshEmailBody).toEqual({
      accepted: true,
      message: expect.any(String),
    });
    expect(freshEmailBody).not.toHaveProperty("code");
    expect(prismaMock.referralCode.create).toHaveBeenCalledTimes(1);

    // Existing referral code MUST NOT disclose the code, MUST NOT create a duplicate,
    // and MUST return an identical status and JSON body to a fresh email.
    prismaMock.referralCode.create.mockClear();
    prismaMock.referralCode.findFirst.mockResolvedValue({
      id: "ref_secret",
      code: "ES-SECRET-9999",
      ownerUserId: "user_victim",
      ownerEmail: "victim@example.nl",
      ownerName: "Victim",
      rewardCents: 1500,
      friendRewardCents: 1500,
      _count: { attributions: 3 },
    });
    prismaMock.user.findUnique.mockResolvedValue(null);
    const existingCodeAttempt = await postReferrals(
      new Request("http://localhost:3000/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ownerEmail: "victim@example.nl", ownerName: "Attacker" }),
      }),
    );
    expect(existingCodeAttempt.status).toBe(freshEmailAttempt.status);
    const existingCodeBody = (await existingCodeAttempt.json()) as Record<string, unknown>;
    expect(existingCodeBody).toEqual(freshEmailBody);
    expect(JSON.stringify(existingCodeBody)).not.toContain("ES-SECRET-9999");
    expect(prismaMock.referralCode.create).not.toHaveBeenCalled();

    // Existing registered account MUST NOT create a squatted guest referral code
    // and MUST return an identical status and JSON body to a fresh email and existing code.
    prismaMock.referralCode.create.mockClear();
    prismaMock.referralCode.findFirst.mockResolvedValue(null);
    prismaMock.user.findUnique.mockResolvedValue({ id: "user_registered" });
    const existingAccountAttempt = await postReferrals(
      new Request("http://localhost:3000/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ownerEmail: "registered@example.nl", ownerName: "Attacker" }),
      }),
    );
    expect(existingAccountAttempt.status).toBe(freshEmailAttempt.status);
    const existingAccountBody = (await existingAccountAttempt.json()) as Record<string, unknown>;
    expect(existingAccountBody).toEqual(freshEmailBody);
    expect(prismaMock.referralCode.create).not.toHaveBeenCalled();

    // In live mode (PAYMENTS_PROVIDER !== "stub"), anonymous POST /api/v1/referrals
    // returns 401 before touching the database (no email oracle)
    process.env.PAYMENTS_PROVIDER = "mollie";
    prismaMock.referralCode.findFirst.mockClear();
    prismaMock.user.findUnique.mockClear();
    const liveUnauthAttempt = await postReferrals(
      new Request("http://localhost:3000/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ownerEmail: "brand-new@example.nl", ownerName: "Anon" }),
      }),
    );
    expect(liveUnauthAttempt.status).toBe(401);
    const liveUnauthBody = (await liveUnauthAttempt.json()) as {
      error?: { code?: string; message?: string };
    };
    expect(liveUnauthBody.error?.code).toBe("UNAUTHORIZED");
    expect(prismaMock.referralCode.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();

    // Unauthenticated callers MUST NOT be able to claim / upsert ReferralAttribution rows
    // (rejected with 401 in both stub and live modes before touching the database)
    process.env.PAYMENTS_PROVIDER = "stub";
    prismaMock.referralCode.findUnique.mockClear();
    prismaMock.referralAttribution.upsert.mockClear();
    const unauthClaimStub = await postReferrals(
      new Request("http://localhost:3000/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "claim",
          code: "ES-FRIEND-1234",
          referredEmail: "victim@example.nl",
        }),
      }),
    );
    expect(unauthClaimStub.status).toBe(401);
    expect(prismaMock.referralCode.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.referralAttribution.upsert).not.toHaveBeenCalled();

    // Authenticated user cannot issue for another email or claim on behalf of a different email (403)
    mockState.principal = customerA;
    const issueOtherEmail = await postReferrals(
      new Request("http://localhost:3000/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ownerEmail: "victim@example.nl", ownerName: "Klant A" }),
      }),
    );
    expect(issueOtherEmail.status).toBe(403);

    const claimOtherEmail = await postReferrals(
      new Request("http://localhost:3000/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "claim",
          code: "ES-FRIEND-1234",
          referredEmail: "victim@example.nl",
        }),
      }),
    );
    expect(claimOtherEmail.status).toBe(403);
    expect(prismaMock.referralAttribution.upsert).not.toHaveBeenCalled();
  });
});

describe("HTTP /api/v1/partner auth-before-lookup, role granularity & OAuth state binding", () => {
  it("rejects unauthenticated and non-partner callers before DB lookups (no 404 existence oracle)", async () => {
    const unauthLoc = await patchPartnerLocation(
      new Request("http://localhost:3000/api/v1/partner/locations/loc_1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Hack" }),
      }),
      { params: Promise.resolve({ locationId: "loc_1" }) },
    );
    expect(unauthLoc.status).toBe(401);
    expect(prismaMock.location.findUnique).not.toHaveBeenCalled();

    mockState.principal = customerA;
    const customerSuite = await patchPartnerSuite(
      new Request("http://localhost:3000/api/v1/partner/suites/suite_1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Hack" }),
      }),
      { params: Promise.resolve({ suiteId: "suite_1" }) },
    );
    expect(customerSuite.status).toBe(403);
    expect(prismaMock.suite.findUnique).not.toHaveBeenCalled();
  });

  it("restricts partner finance reads and calendar disconnect mutations to OWNER/MANAGER", async () => {
    mockState.principal = partnerStaff;

    const financeRes = await getPartnerFinance(
      new Request("http://localhost:3000/api/v1/partner/finance?orgId=org_alpha"),
    );
    expect(financeRes.status).toBe(403);

    prismaMock.calendarConnection.findUnique.mockResolvedValue({
      id: "conn_1",
      partnerOrgId: "org_alpha",
    });
    const delCalRes = await deletePartnerCalendar(
      new Request("http://localhost:3000/api/v1/partner/calendars/conn_1", { method: "DELETE" }),
      { params: Promise.resolve({ connectionId: "conn_1" }) },
    );
    expect(delCalRes.status).toBe(403);
  });

  it("blocks cross-user OAuth callback state replay", async () => {
    mockState.principal = partnerOwner;
    const foreignState = signOAuthState({
      provider: "GOOGLE",
      suiteId: "suite_1",
      partnerOrgId: "org_alpha",
      userId: "other_user_in_org",
    });

    const res = await oauthCallbackGet(
      new Request(
        `http://localhost:3000/api/v1/partner/calendars/oauth/google/callback?code=abc&state=${encodeURIComponent(foreignState)}`,
      ),
      { params: Promise.resolve({ provider: "google" }) },
    );

    expect(res.status).toBe(403);
  });
});

describe("HTTP /api/v1/admin least-privilege roles & opt-in MFA enforcement", () => {
  it("blocks SUPPORT from finance payouts and partner status changes (403)", async () => {
    mockState.principal = supportAdmin;

    const payoutsRes = await adminCreatePayouts(
      new Request("http://localhost:3000/api/v1/admin/payouts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          periodStart: "2026-11-01T00:00:00.000Z",
          periodEnd: "2026-11-15T00:00:00.000Z",
        }),
      }),
    );
    expect(payoutsRes.status).toBe(403);

    const statusRes = await adminPartnerStatus(
      new Request("http://localhost:3000/api/v1/admin/partners/org_alpha/status", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "SUSPENDED" }),
      }),
      { params: Promise.resolve({ orgId: "org_alpha" }) },
    );
    expect(statusRes.status).toBe(403);
  });

  it("blocks FINANCE from review moderation (403)", async () => {
    mockState.principal = financeAdminWithMfa;

    const modRes = await adminModerateReview(
      new Request("http://localhost:3000/api/v1/admin/reviews/rev_1", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "HIDDEN" }),
      }),
      { params: Promise.resolve({ reviewId: "rev_1" }) },
    );
    expect(modRes.status).toBe(403);
  });

  it("does not lock out non-MFA admins in production unless REQUIRE_ADMIN_MFA=true", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.REQUIRE_ADMIN_MFA;
    mockState.principal = superAdminNoMfa;

    const defaultProdRes = await adminOverviewGet(
      new Request("http://localhost:3000/api/v1/admin/overview"),
    );
    expect(defaultProdRes.status).toBe(200);

    process.env.REQUIRE_ADMIN_MFA = "true";
    const optInMfaRes = await adminOverviewGet(
      new Request("http://localhost:3000/api/v1/admin/overview"),
    );
    expect(optInMfaRes.status).toBe(403);
    const body = (await optInMfaRes.json()) as { error?: { code?: string } };
    expect(body.error?.code).toBe("MFA_REQUIRED");
  });

  it("enforces MFA by default in production on sensitive admin routes and supports REQUIRE_ADMIN_MFA opt-in outside production", async () => {
    const { assertAdminRouteAccess } = await import("@/lib/rbac");

    // In production, sensitive admin routes require MFA even when REQUIRE_ADMIN_MFA is unset
    process.env.NODE_ENV = "production";
    delete process.env.REQUIRE_ADMIN_MFA;
    mockState.principal = superAdminNoMfa;

    const prodSensitiveNoMfa = await adminPartnerStatus(
      new Request("http://localhost:3000/api/v1/admin/partners/org_alpha/status", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: "SUSPENDED" }),
      }),
      { params: Promise.resolve({ orgId: "org_alpha" }) },
    );
    expect(prodSensitiveNoMfa.status).toBe(403);
    const prodBody = (await prodSensitiveNoMfa.json()) as { error?: { code?: string } };
    expect(prodBody.error?.code).toBe("MFA_REQUIRED");

    // Direct guard check: MFA-verified admin passes in production, non-MFA fails
    expect(() =>
      assertAdminRouteAccess(superAdminNoMfa, ["SUPER_ADMIN"], { sensitive: true }),
    ).toThrow(/MFA/i);
    expect(
      assertAdminRouteAccess(financeAdminWithMfa, ["FINANCE", "SUPER_ADMIN"], { sensitive: true })
        .userId,
    ).toBe(financeAdminWithMfa.userId);

    // Outside production, sensitive routes allow non-MFA by default unless REQUIRE_ADMIN_MFA=true
    process.env.NODE_ENV = "test";
    delete process.env.REQUIRE_ADMIN_MFA;
    expect(
      assertAdminRouteAccess(superAdminNoMfa, ["SUPER_ADMIN"], { sensitive: true }).userId,
    ).toBe(superAdminNoMfa.userId);

    process.env.REQUIRE_ADMIN_MFA = "true";
    expect(() =>
      assertAdminRouteAccess(superAdminNoMfa, ["SUPER_ADMIN"], { sensitive: true }),
    ).toThrow(/MFA/i);
  });
});
