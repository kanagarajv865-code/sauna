import { describe, expect, it } from "vitest";
import {
  ApiError,
  assertAdminAccess,
  assertAnyPartnerAccess,
  assertAuthenticated,
  assertCustomerResourceOwner,
  assertPartnerOrgAccess,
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
});
