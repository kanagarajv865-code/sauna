import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  assertBookingReplayOwnership,
  assertHoldOwnership,
  verifySessionTokenHash,
} from "@privesauna/booking-engine";
import {
  ADMIN_APPROVALS_READ_ROLES,
  ADMIN_AUDIT_ROLES,
  ADMIN_FINANCE_ROLES,
  ADMIN_MODERATION_ROLES,
  ADMIN_OPERATIONS_ROLES,
  ADMIN_PROMO_WRITE_ROLES,
  ADMIN_REFUND_ROLES,
  ApiError,
  assertAdminAccess,
  assertAnyPartnerAccess,
  assertAuthenticated,
  assertCustomerResourceOwner,
  assertPartnerOrgAccess,
  hasAdminPermission,
  PARTNER_MANAGER_ROLES,
  type AuthPrincipal,
} from "@privesauna/shared";

const customerPrincipal: AuthPrincipal = {
  userId: "user_customer_1",
  email: "klant@example.local",
  name: "Klant Een",
  locale: "nl",
  platformRole: "CUSTOMER",
  mfaEnabled: false,
  partnerMemberships: [],
};

const partnerAlphaOwner: AuthPrincipal = {
  userId: "user_partner_a",
  email: "alpha@example.local",
  name: "Partner Alpha",
  locale: "nl",
  platformRole: "CUSTOMER",
  mfaEnabled: false,
  partnerMemberships: [
    {
      partnerOrgId: "org_alpha",
      partnerOrgSlug: "alpha",
      partnerOrgTradeName: "Alpha Dev",
      partnerOrgStatus: "ACTIVE",
      role: "OWNER",
    },
  ],
};

const partnerAlphaStaff: AuthPrincipal = {
  ...partnerAlphaOwner,
  userId: "user_partner_a_staff",
  partnerMemberships: [
    {
      partnerOrgId: "org_alpha",
      partnerOrgSlug: "alpha",
      partnerOrgTradeName: "Alpha Dev",
      partnerOrgStatus: "ACTIVE",
      role: "STAFF",
    },
  ],
};

const adminWithMfa: AuthPrincipal = {
  userId: "user_admin_1",
  email: "admin@example.local",
  name: "Platform Admin",
  locale: "nl",
  platformRole: "SUPER_ADMIN",
  mfaEnabled: true,
  partnerMemberships: [],
};

const supportWithoutMfa: AuthPrincipal = {
  userId: "user_support_1",
  email: "support@example.local",
  name: "Support Agent",
  locale: "nl",
  platformRole: "SUPPORT",
  mfaEnabled: false,
  partnerMemberships: [],
};

const financeWithMfa: AuthPrincipal = {
  userId: "user_finance_1",
  email: "finance@example.local",
  name: "Finance Controller",
  locale: "nl",
  platformRole: "FINANCE",
  mfaEnabled: true,
  partnerMemberships: [],
};

const opsAdminWithMfa: AuthPrincipal = {
  userId: "user_admin_ops",
  email: "ops@example.local",
  name: "Operations Admin",
  locale: "nl",
  platformRole: "ADMIN",
  mfaEnabled: true,
  partnerMemberships: [],
};

describe("RBAC policy guards (unit)", () => {
  it("rejects unauthenticated requests with 401 UNAUTHORIZED", () => {
    expect(() => assertAuthenticated(null)).toThrowError(ApiError);
    try {
      assertAuthenticated(null);
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).statusCode).toBe(401);
      expect((err as ApiError).code).toBe("UNAUTHORIZED");
    }
  });

  it("blocks customer from partner and admin surfaces", () => {
    expect(() => assertAnyPartnerAccess(customerPrincipal)).toThrowError(ApiError);
    expect(() => assertPartnerOrgAccess(customerPrincipal, "org_alpha")).toThrowError(
      ApiError,
    );
    expect(() => assertAdminAccess(customerPrincipal)).toThrowError(ApiError);
  });

  it("enforces strict tenant isolation between partner organizations", () => {
    const allowed = assertPartnerOrgAccess(partnerAlphaOwner, "org_alpha");
    expect(allowed.partnerOrgId).toBe("org_alpha");

    try {
      assertPartnerOrgAccess(partnerAlphaOwner, "org_beta");
      expect.unreachable("Should have rejected cross-tenant access");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).statusCode).toBe(403);
      expect((err as ApiError).code).toBe("TENANT_ISOLATION_VIOLATION");
    }
  });

  it("enforces partner role hierarchy (OWNER/MANAGER vs STAFF)", () => {
    expect(assertPartnerOrgAccess(partnerAlphaStaff, "org_alpha").role).toBe("STAFF");
    expect(() =>
      assertPartnerOrgAccess(partnerAlphaStaff, "org_alpha", PARTNER_MANAGER_ROLES),
    ).toThrowError(ApiError);
  });

  it("does not allow platform admin to implicitly bypass partner tenant guard", () => {
    expect(() => assertPartnerOrgAccess(adminWithMfa, "org_alpha")).toThrowError(
      ApiError,
    );
  });

  it("enforces admin roles and optional MFA requirement", () => {
    expect(assertAdminAccess(adminWithMfa, { requireMfa: true }).userId).toBe(
      "user_admin_1",
    );
    expect(assertAdminAccess(supportWithoutMfa).userId).toBe("user_support_1");

    try {
      assertAdminAccess(supportWithoutMfa, { requireMfa: true });
      expect.unreachable("Should require MFA");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).code).toBe("MFA_REQUIRED");
    }
  });

  it("isolates customer-owned resources to the owner or platform admins", () => {
    expect(
      assertCustomerResourceOwner(customerPrincipal, "user_customer_1").userId,
    ).toBe("user_customer_1");
    expect(
      assertCustomerResourceOwner(adminWithMfa, "user_customer_1").userId,
    ).toBe("user_admin_1");
    expect(() =>
      assertCustomerResourceOwner(partnerAlphaOwner, "user_customer_1"),
    ).toThrowError(ApiError);
  });

  it("enforces least-privilege separation across ADMIN, SUPPORT, and FINANCE roles", () => {
    // SUPPORT: approvals read, moderation/integrations/notifications, and refunds only
    expect(hasAdminPermission(supportWithoutMfa, ADMIN_APPROVALS_READ_ROLES)).toBe(true);
    expect(hasAdminPermission(supportWithoutMfa, ADMIN_MODERATION_ROLES)).toBe(true);
    expect(hasAdminPermission(supportWithoutMfa, ADMIN_REFUND_ROLES)).toBe(true);
    expect(hasAdminPermission(supportWithoutMfa, ADMIN_OPERATIONS_ROLES)).toBe(false);
    expect(hasAdminPermission(supportWithoutMfa, ADMIN_FINANCE_ROLES)).toBe(false);
    expect(hasAdminPermission(supportWithoutMfa, ADMIN_AUDIT_ROLES)).toBe(false);
    expect(hasAdminPermission(supportWithoutMfa, ADMIN_PROMO_WRITE_ROLES)).toBe(false);

    // FINANCE: finance, refunds, and audit logs only — no approvals, moderation, operations, or promo creation
    expect(hasAdminPermission(financeWithMfa, ADMIN_FINANCE_ROLES)).toBe(true);
    expect(hasAdminPermission(financeWithMfa, ADMIN_REFUND_ROLES)).toBe(true);
    expect(hasAdminPermission(financeWithMfa, ADMIN_AUDIT_ROLES)).toBe(true);
    expect(hasAdminPermission(financeWithMfa, ADMIN_APPROVALS_READ_ROLES)).toBe(false);
    expect(hasAdminPermission(financeWithMfa, ADMIN_MODERATION_ROLES)).toBe(false);
    expect(hasAdminPermission(financeWithMfa, ADMIN_OPERATIONS_ROLES)).toBe(false);
    expect(hasAdminPermission(financeWithMfa, ADMIN_PROMO_WRITE_ROLES)).toBe(false);

    // ADMIN & SUPER_ADMIN: full admin matrix
    for (const principal of [opsAdminWithMfa, adminWithMfa]) {
      expect(hasAdminPermission(principal, ADMIN_OPERATIONS_ROLES)).toBe(true);
      expect(hasAdminPermission(principal, ADMIN_APPROVALS_READ_ROLES)).toBe(true);
      expect(hasAdminPermission(principal, ADMIN_MODERATION_ROLES)).toBe(true);
      expect(hasAdminPermission(principal, ADMIN_FINANCE_ROLES)).toBe(true);
      expect(hasAdminPermission(principal, ADMIN_REFUND_ROLES)).toBe(true);
      expect(hasAdminPermission(principal, ADMIN_AUDIT_ROLES)).toBe(true);
      expect(hasAdminPermission(principal, ADMIN_PROMO_WRITE_ROLES)).toBe(true);
    }

    // assertAdminAccess rejects unauthorized admin role with 403 FORBIDDEN
    try {
      assertAdminAccess(supportWithoutMfa, { allowedRoles: ADMIN_FINANCE_ROLES });
      expect.unreachable("SUPPORT must not access finance routes");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).statusCode).toBe(403);
      expect((err as ApiError).code).toBe("FORBIDDEN");
    }

    try {
      assertAdminAccess(financeWithMfa, { allowedRoles: ADMIN_OPERATIONS_ROLES });
      expect.unreachable("FINANCE must not mutate location/partner operations");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).statusCode).toBe(403);
      expect((err as ApiError).code).toBe("FORBIDDEN");
    }

    // Unauthenticated / customer returns false for hasAdminPermission
    expect(hasAdminPermission(null, ADMIN_FINANCE_ROLES)).toBe(false);
    expect(hasAdminPermission(customerPrincipal, ADMIN_APPROVALS_READ_ROLES)).toBe(false);
  });
});

describe("Hold & idempotency replay ownership enforcement (unit)", () => {
  const token = "guest-session-token-123456";
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");

  it("compares session token hashes safely via verifySessionTokenHash", () => {
    expect(verifySessionTokenHash(token, tokenHash)).toBe(true);
    expect(verifySessionTokenHash("wrong-token-abcdef", tokenHash)).toBe(false);
    expect(verifySessionTokenHash(null, tokenHash)).toBe(false);
    expect(verifySessionTokenHash(token, "short-invalid-hash")).toBe(false);
  });

  it("blocks unauthenticated or mismatched callers from hijacking a user-owned hold", () => {
    const userHold = { userId: "user_owner", sessionTokenHash: tokenHash };

    expect(() =>
      assertHoldOwnership({
        hold: userHold,
        actorUserId: null,
        sessionToken: null,
      }),
    ).toThrowError(ApiError);

    expect(() =>
      assertHoldOwnership({
        hold: userHold,
        actorUserId: null,
        sessionToken: token,
      }),
    ).toThrowError(ApiError);

    expect(() =>
      assertHoldOwnership({
        hold: userHold,
        actorUserId: "user_attacker",
        sessionToken: token,
      }),
    ).toThrowError(ApiError);

    expect(() =>
      assertHoldOwnership({
        hold: userHold,
        actorUserId: "user_owner",
        sessionToken: null,
      }),
    ).not.toThrow();
  });

  it("enforces sessionToken matching on guest-owned holds and allows login upgrade", () => {
    const guestHold = { userId: null, sessionTokenHash: tokenHash };

    // Missing sessionToken must be rejected (prevents unauthenticated release/hijack)
    expect(() =>
      assertHoldOwnership({
        hold: guestHold,
        actorUserId: null,
        sessionToken: null,
      }),
    ).toThrowError(ApiError);

    // Wrong sessionToken must be rejected
    expect(() =>
      assertHoldOwnership({
        hold: guestHold,
        actorUserId: null,
        sessionToken: "wrong-token-abcdef",
      }),
    ).toThrowError(ApiError);

    // Matching sessionToken succeeds for guest or newly signed-in user
    expect(() =>
      assertHoldOwnership({
        hold: guestHold,
        actorUserId: null,
        sessionToken: token,
      }),
    ).not.toThrow();

    expect(() =>
      assertHoldOwnership({
        hold: guestHold,
        actorUserId: "user_signed_in_mid_checkout",
        sessionToken: token,
      }),
    ).not.toThrow();
  });

  it("supports admin override and strict proof mode for public API routes", () => {
    expect(() =>
      assertHoldOwnership({
        hold: { userId: "user_owner", sessionTokenHash: null },
        actorUserId: "user_admin_1",
        allowAdminOverride: true,
      }),
    ).not.toThrow();

    expect(() =>
      assertHoldOwnership({
        hold: { userId: null, sessionTokenHash: null },
        actorUserId: null,
        sessionToken: null,
        requireOwnershipProof: true,
      }),
    ).toThrowError(ApiError);

    expect(() =>
      assertHoldOwnership({
        hold: { userId: null, sessionTokenHash: null },
        actorUserId: null,
        sessionToken: null,
        requireOwnershipProof: false,
      }),
    ).not.toThrow();
  });

  it("denies idempotency replay for guest bookings when hold is purged and proof is required", () => {
    // Guest booking whose hold was purged (hold === null, customerId === null)
    expect(() =>
      assertBookingReplayOwnership({
        booking: { customerId: null, hold: null },
        actorUserId: null,
        sessionToken: null,
        requireOwnershipProof: true,
      }),
    ).toThrowError(ApiError);

    expect(() =>
      assertBookingReplayOwnership({
        booking: { customerId: null, hold: null },
        actorUserId: "some_other_user",
        sessionToken: token,
        requireOwnershipProof: true,
      }),
    ).toThrowError(ApiError);

    // Authenticated booking replay without hold requires matching customerId
    expect(() =>
      assertBookingReplayOwnership({
        booking: { customerId: "user_owner", hold: null },
        actorUserId: null,
        requireOwnershipProof: true,
      }),
    ).toThrowError(ApiError);

    expect(() =>
      assertBookingReplayOwnership({
        booking: { customerId: "user_owner", hold: null },
        actorUserId: "user_owner",
        requireOwnershipProof: true,
      }),
    ).not.toThrow();

    // Guest booking with intact hold verifies constant-time session token
    expect(() =>
      assertBookingReplayOwnership({
        booking: {
          customerId: null,
          hold: { userId: null, sessionTokenHash: tokenHash },
        },
        actorUserId: null,
        sessionToken: token,
        requireOwnershipProof: true,
      }),
    ).not.toThrow();

    expect(() =>
      assertBookingReplayOwnership({
        booking: {
          customerId: null,
          hold: { userId: null, sessionTokenHash: tokenHash },
        },
        actorUserId: null,
        sessionToken: "wrong-token",
        requireOwnershipProof: true,
      }),
    ).toThrowError(ApiError);
  });
});
