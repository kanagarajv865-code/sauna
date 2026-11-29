import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@privesauna/shared";

const {
  mockEnforceRateLimit,
  mockEnforceRateLimits,
  mockGetServerAuthPrincipal,
  mockValidateDiscountCode,
  mockTx,
  mockPrisma,
} = vi.hoisted(() => {
  const tx = {
    $executeRaw: vi.fn(),
    referralCode: {
      findUnique: vi.fn(),
    },
    referralAttribution: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    booking: {
      findFirst: vi.fn(),
    },
  };
  return {
    mockEnforceRateLimit: vi.fn(),
    mockEnforceRateLimits: vi.fn(),
    mockGetServerAuthPrincipal: vi.fn(),
    mockValidateDiscountCode: vi.fn(),
    mockTx: tx,
    mockPrisma: {
      referralCode: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
        create: vi.fn(),
      },
      referralAttribution: {
        findFirst: vi.fn(),
      },
      user: {
        findUnique: vi.fn(),
      },
      suite: {
        findUnique: vi.fn(),
      },
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    },
  };
});

vi.mock("@/lib/rate-limit", () => ({
  enforceRateLimit: (...args: unknown[]) => mockEnforceRateLimit(...args),
  enforceRateLimits: (...args: unknown[]) => mockEnforceRateLimits(...args),
  hashRateLimitSubject: (value: string) => `hash:${value.trim().toLowerCase()}`,
}));

vi.mock("@/lib/rbac", () => ({
  getServerAuthPrincipal: (...args: unknown[]) => mockGetServerAuthPrincipal(...args),
  runApiHandler: async (handler: () => Promise<unknown>) => {
    try {
      const result = await handler();
      if (result instanceof Response) return result;
      return Response.json(result, { status: 200 });
    } catch (error) {
      if (error instanceof ApiError) {
        return Response.json(
          { error: { code: error.code, message: error.message } },
          { status: error.statusCode },
        );
      }
      throw error;
    }
  },
}));

vi.mock("@/lib/seo", () => ({
  generateReferralCode: (name: string) => `ES-REF-${name.slice(0, 4).toUpperCase()}-1234`,
}));

vi.mock("@privesauna/db", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    prisma: mockPrisma,
  };
});

vi.mock("@privesauna/booking-engine", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    validateDiscountCode: (...args: unknown[]) => mockValidateDiscountCode(...args),
  };
});

import {
  GET as referralsGet,
  POST as referralsPost,
} from "../../apps/web/src/app/api/v1/referrals/route";
import { POST as quotePost } from "../../apps/web/src/app/api/v1/suites/[suiteId]/quote/route";

describe("Referrals API auth & ownership enforcement", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnforceRateLimit.mockResolvedValue({ allowed: true });
    mockEnforceRateLimits.mockResolvedValue([]);
    mockGetServerAuthPrincipal.mockResolvedValue(null);
  });

  it("rejects unauthenticated GET without ?code with 401", async () => {
    const res = await referralsGet(new Request("http://localhost/api/v1/referrals"));
    expect(res.status).toBe(401);
    expect(mockPrisma.referralCode.findFirst).not.toHaveBeenCalled();
  });

  it("rejects unauthenticated referral claim with 401 and prevents email squatting", async () => {
    const res = await referralsPost(
      new Request("http://localhost/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "claim",
          code: "ES-REF-ALICE-1111",
          referredEmail: "victim@example.nl",
        }),
      }),
    );

    expect(res.status).toBe(401);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(mockTx.referralAttribution.upsert).not.toHaveBeenCalled();
  });

  it("rejects authenticated referral claim for a different email with 403", async () => {
    mockGetServerAuthPrincipal.mockResolvedValue({
      userId: "user_attacker",
      email: "attacker@example.nl",
      name: "Attacker",
      platformRole: "CUSTOMER",
    });

    const res = await referralsPost(
      new Request("http://localhost/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "claim",
          code: "ES-REF-ALICE-1111",
          referredEmail: "victim@example.nl",
        }),
      }),
    );

    expect(res.status).toBe(403);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(mockTx.referralAttribution.upsert).not.toHaveBeenCalled();
  });

  it("allows authenticated user to claim a referral code for their own email", async () => {
    mockGetServerAuthPrincipal.mockResolvedValue({
      userId: "user_bob",
      email: "bob@example.nl",
      name: "Bob",
      platformRole: "CUSTOMER",
    });
    mockTx.referralCode.findUnique.mockResolvedValue({
      id: "ref_1",
      code: "ES-REF-ALICE-1111",
      ownerName: "Alice",
      ownerEmail: "alice@example.nl",
      ownerUserId: "user_alice",
      isActive: true,
      rewardCents: 1500,
      friendRewardCents: 1500,
    });
    mockTx.referralAttribution.findMany.mockResolvedValue([]);
    mockTx.booking.findFirst.mockResolvedValue(null);
    mockTx.referralAttribution.upsert.mockResolvedValue({
      id: "attr_1",
      referralCodeId: "ref_1",
      referredEmail: "bob@example.nl",
      referredUserId: "user_bob",
      status: "PENDING",
    });

    const res = await referralsPost(
      new Request("http://localhost/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "claim",
          code: "es-ref-alice-1111",
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(mockTx.$executeRaw).toHaveBeenCalledTimes(1);
    expect(mockTx.referralAttribution.upsert).toHaveBeenCalledTimes(1);
  });

  it("rejects unauthenticated referral lookup/issue with 401 in live mode without querying DB", async () => {
    const prevProvider = process.env.PAYMENTS_PROVIDER;
    process.env.PAYMENTS_PROVIDER = "mollie";
    try {
      mockPrisma.referralCode.findFirst.mockResolvedValue({
        id: "ref_guest",
        code: "ES-REF-GUEST-9999",
        ownerEmail: "guest@example.nl",
        ownerUserId: null,
        isActive: false,
        referredDiscountCents: 1500,
        referrerRewardCents: 1500,
        attributions: [],
      });

      const res = await referralsPost(
        new Request("http://localhost/api/v1/referrals", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ownerName: "Guest User",
            ownerEmail: "guest@example.nl",
          }),
        }),
      );

      expect(res.status).toBe(401);
      expect(mockPrisma.referralCode.findFirst).not.toHaveBeenCalled();
    } finally {
      if (prevProvider === undefined) {
        delete process.env.PAYMENTS_PROVIDER;
      } else {
        process.env.PAYMENTS_PROVIDER = prevProvider;
      }
    }
  });

  it("blind-accepts unauthenticated referral issue in stub mode without returning guest codes or leaking isActive", async () => {
    const prevProvider = process.env.PAYMENTS_PROVIDER;
    process.env.PAYMENTS_PROVIDER = "stub";
    try {
      mockPrisma.referralCode.findFirst.mockResolvedValue({
        id: "ref_guest",
      });
      mockPrisma.user.findUnique.mockResolvedValue(null);

      const res = await referralsPost(
        new Request("http://localhost/api/v1/referrals", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ownerName: "Guest User",
            ownerEmail: "guest@example.nl",
          }),
        }),
      );

      expect(res.status).toBe(200);
      const body = (await res.json()) as Record<string, unknown>;
      expect(body.accepted).toBe(true);
      expect(body.code).toBeUndefined();
      expect(body.isActive).toBeUndefined();
      expect(mockPrisma.referralCode.create).not.toHaveBeenCalled();
    } finally {
      if (prevProvider === undefined) {
        delete process.env.PAYMENTS_PROVIDER;
      } else {
        process.env.PAYMENTS_PROVIDER = prevProvider;
      }
    }
  });

  it("rejects authenticated referral lookup/issue for another user's email with 403 without querying their record", async () => {
    mockGetServerAuthPrincipal.mockResolvedValue({
      userId: "user_attacker",
      email: "attacker@example.nl",
      name: "Attacker",
      platformRole: "CUSTOMER",
    });

    const res = await referralsPost(
      new Request("http://localhost/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ownerEmail: "victim@example.nl",
        }),
      }),
    );

    expect(res.status).toBe(403);
    expect(mockPrisma.referralCode.findFirst).not.toHaveBeenCalled();
    expect(mockPrisma.referralCode.create).not.toHaveBeenCalled();
  });

  it("backfills ownerUserId when authenticated email owner retrieves their legacy guest-created code", async () => {
    mockGetServerAuthPrincipal.mockResolvedValue({
      userId: "user_guest",
      email: "guest@example.nl",
      name: "Guest",
      platformRole: "CUSTOMER",
    });
    mockPrisma.referralCode.findFirst.mockResolvedValue({
      id: "ref_guest",
      code: "ES-REF-GUEST-9999",
      ownerName: "Guest",
      ownerEmail: "guest@example.nl",
      ownerUserId: null,
      isActive: true,
      rewardCents: 1500,
      friendRewardCents: 1500,
      _count: { attributions: 0 },
    });
    mockPrisma.referralCode.update.mockResolvedValue({});

    const res = await referralsPost(
      new Request("http://localhost/api/v1/referrals", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ownerEmail: "guest@example.nl",
        }),
      }),
    );

    expect(res.status).toBe(200);
    expect(mockPrisma.referralCode.update).toHaveBeenCalledWith({
      where: { id: "ref_guest" },
      data: { ownerUserId: "user_guest" },
    });
  });
});

describe("Suite quote API discount-code validation rate limiting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnforceRateLimit.mockResolvedValue({ allowed: true });
    mockEnforceRateLimits.mockResolvedValue([]);
    mockGetServerAuthPrincipal.mockResolvedValue(null);
    mockPrisma.suite.findUnique.mockResolvedValue({
      id: "suite_1",
      status: "ACTIVE",
      basePriceCents: 12000,
      includedGuests: 2,
      minGuests: 1,
      maxGuests: 6,
      extraGuestPriceCents: 2500,
      minDurationMins: 60,
      maxDurationMins: 300,
      slotGranularityMins: 30,
      durationOptions: [
        {
          id: "opt_1",
          suiteId: "suite_1",
          durationMins: 120,
          priceCents: 12000,
          includedGuests: 2,
          extraGuestPriceCents: 2500,
          isActive: true,
        },
      ],
      location: {
        id: "loc_1",
        partnerOrgId: "org_1",
        city: "Amsterdam",
        status: "ACTIVE",
      },
    });
  });

  it("applies only base quote rate limit when no discountCode is supplied", async () => {
    const res = await quotePost(
      new Request("http://localhost/api/v1/suites/suite_1/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ durationMins: 120, guestCount: 2 }),
      }),
      { params: Promise.resolve({ suiteId: "suite_1" }) },
    );

    expect(res.status).toBe(200);
    expect(mockEnforceRateLimit).toHaveBeenCalledTimes(1);
    expect(mockEnforceRateLimit).toHaveBeenCalledWith(
      expect.objectContaining({ scope: "suites-quote", limit: 60 }),
    );
    expect(mockEnforceRateLimits).not.toHaveBeenCalled();
    expect(mockValidateDiscountCode).not.toHaveBeenCalled();
  });

  it("enforces promo/voucher brute-force rate-limit buckets before validating a discountCode", async () => {
    mockValidateDiscountCode.mockResolvedValue({
      kind: "PROMO",
      code: "BRUTEFORCE01",
      label: "Test",
      discountCents: 1000,
    });

    const res = await quotePost(
      new Request("http://localhost/api/v1/suites/suite_1/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          durationMins: 120,
          guestCount: 2,
          discountCode: "BRUTEFORCE01",
        }),
      }),
      { params: Promise.resolve({ suiteId: "suite_1" }) },
    );

    expect(res.status).toBe(200);
    expect(mockEnforceRateLimits).toHaveBeenCalledTimes(1);
    expect(mockEnforceRateLimits).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ scope: "promos-validate-min", limit: 15 }),
        expect.objectContaining({ scope: "promos-validate-hour", limit: 60 }),
      ]),
    );
    expect(mockValidateDiscountCode).toHaveBeenCalledTimes(1);
  });

  it("short-circuits with 429 before calling validateDiscountCode when discount rate limit trips", async () => {
    mockEnforceRateLimits.mockRejectedValueOnce(
      new ApiError(429, "RATE_LIMITED", "Te veel verzoeken. Probeer het later opnieuw."),
    );

    const res = await quotePost(
      new Request("http://localhost/api/v1/suites/suite_1/quote", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          durationMins: 120,
          guestCount: 2,
          discountCode: "BRUTEFORCE99",
        }),
      }),
      { params: Promise.resolve({ suiteId: "suite_1" }) },
    );

    expect(res.status).toBe(429);
    expect(mockValidateDiscountCode).not.toHaveBeenCalled();
    expect(mockPrisma.suite.findUnique).not.toHaveBeenCalled();
  });
});
