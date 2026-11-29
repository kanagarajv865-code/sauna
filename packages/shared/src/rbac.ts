import { type AppEnv, parseEnv } from "./env";
import { ApiError } from "./errors";

export const PLATFORM_ROLES = [
  "CUSTOMER",
  "ADMIN",
  "SUPER_ADMIN",
  "SUPPORT",
  "FINANCE",
] as const;

export type PlatformRole = (typeof PLATFORM_ROLES)[number];

export const ADMIN_PLATFORM_ROLES: readonly PlatformRole[] = [
  "ADMIN",
  "SUPER_ADMIN",
  "SUPPORT",
  "FINANCE",
] as const;

export const ADMIN_OPERATIONS_ROLES: readonly PlatformRole[] = [
  "ADMIN",
  "SUPER_ADMIN",
] as const;

export const ADMIN_PRIVILEGED_ROLES: readonly PlatformRole[] = ADMIN_OPERATIONS_ROLES;

export const ADMIN_APPROVALS_READ_ROLES: readonly PlatformRole[] = [
  "ADMIN",
  "SUPER_ADMIN",
  "SUPPORT",
] as const;

export const ADMIN_MODERATION_ROLES: readonly PlatformRole[] = [
  "ADMIN",
  "SUPER_ADMIN",
  "SUPPORT",
] as const;

export const ADMIN_FINANCE_ROLES: readonly PlatformRole[] = [
  "ADMIN",
  "SUPER_ADMIN",
  "FINANCE",
] as const;

export const ADMIN_REFUND_ROLES: readonly PlatformRole[] = [
  "ADMIN",
  "SUPER_ADMIN",
  "FINANCE",
  "SUPPORT",
] as const;

export const ADMIN_AUDIT_ROLES: readonly PlatformRole[] = [
  "ADMIN",
  "SUPER_ADMIN",
  "FINANCE",
] as const;

export const ADMIN_PROMO_WRITE_ROLES: readonly PlatformRole[] = [
  "ADMIN",
  "SUPER_ADMIN",
] as const;

export function isAdminMfaRequired(env?: Pick<AppEnv, "REQUIRE_ADMIN_MFA">): boolean {
  return Boolean((env ?? parseEnv()).REQUIRE_ADMIN_MFA);
}

export const PARTNER_MEMBER_ROLES = ["OWNER", "MANAGER", "STAFF"] as const;
export type PartnerMemberRole = (typeof PARTNER_MEMBER_ROLES)[number];

export const PARTNER_MANAGER_ROLES: readonly PartnerMemberRole[] = [
  "OWNER",
  "MANAGER",
] as const;

export interface PartnerMembershipSummary {
  partnerOrgId: string;
  partnerOrgSlug: string;
  partnerOrgTradeName: string;
  partnerOrgStatus: "ONBOARDING" | "ACTIVE" | "SUSPENDED";
  role: PartnerMemberRole;
}

export interface AuthPrincipal {
  userId: string;
  email: string;
  name: string;
  locale: "nl" | "en" | "de";
  platformRole: PlatformRole;
  mfaEnabled: boolean;
  partnerMemberships: readonly PartnerMembershipSummary[];
}

export function isAdminRole(role: PlatformRole): boolean {
  return ADMIN_PLATFORM_ROLES.includes(role);
}

export function hasAdminPermission(
  principal: AuthPrincipal | null | undefined,
  allowedRoles: readonly PlatformRole[] = ADMIN_PLATFORM_ROLES,
): boolean {
  if (!principal) {
    return false;
  }
  return allowedRoles.includes(principal.platformRole);
}

export function assertAuthenticated(
  principal: AuthPrincipal | null | undefined,
): asserts principal is AuthPrincipal {
  if (!principal) {
    throw new ApiError(401, "UNAUTHORIZED", "Authenticatie vereist.");
  }
}

export function assertAdminAccess(
  principal: AuthPrincipal | null | undefined,
  options?: {
    allowedRoles?: readonly PlatformRole[];
    requireMfa?: boolean;
  },
): AuthPrincipal {
  assertAuthenticated(principal);

  if (!isAdminRole(principal.platformRole)) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Geen toegang tot het beheerdersportaal.",
    );
  }

  const allowed = options?.allowedRoles ?? ADMIN_PLATFORM_ROLES;
  if (!allowed.includes(principal.platformRole)) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Onvoldoende beheerdersrechten voor deze actie.",
    );
  }

  if (options?.requireMfa && !principal.mfaEnabled) {
    throw new ApiError(
      403,
      "MFA_REQUIRED",
      "Tweefactorauthenticatie (MFA) is vereist voor deze beheerdersactie.",
    );
  }

  return principal;
}

export function canAccessPartnerOrg(
  principal: AuthPrincipal | null | undefined,
  partnerOrgId: string,
  allowedRoles: readonly PartnerMemberRole[] = PARTNER_MEMBER_ROLES,
): boolean {
  if (!principal) {
    return false;
  }
  const membership = principal.partnerMemberships.find(
    (m) => m.partnerOrgId === partnerOrgId,
  );
  if (!membership) {
    return false;
  }
  if (membership.partnerOrgStatus === "SUSPENDED") {
    return false;
  }
  return allowedRoles.includes(membership.role);
}

/**
 * Enforces strict multi-tenant partner isolation:
 * - Unauthenticated callers -> 401 UNAUTHORIZED
 * - Callers without membership in `partnerOrgId` (including other partners or customers) -> 403 TENANT_ISOLATION_VIOLATION
 * - Callers whose partner organization is SUSPENDED -> 403 FORBIDDEN
 * - Callers whose role is below `allowedRoles` -> 403 FORBIDDEN
 *
 * Platform admins do NOT implicitly bypass partner-portal tenant checks;
 * admin support operations belong under `/api/v1/admin/*` with audit logging.
 */
export function assertPartnerOrgAccess(
  principal: AuthPrincipal | null | undefined,
  partnerOrgId: string,
  allowedRoles: readonly PartnerMemberRole[] = PARTNER_MEMBER_ROLES,
): PartnerMembershipSummary {
  assertAuthenticated(principal);

  const membership = principal.partnerMemberships.find(
    (m) => m.partnerOrgId === partnerOrgId,
  );

  if (!membership) {
    throw new ApiError(
      403,
      "TENANT_ISOLATION_VIOLATION",
      "Geen toegang tot deze partnerorganisatie.",
    );
  }

  if (membership.partnerOrgStatus === "SUSPENDED") {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Deze partnerorganisatie is momenteel gepauzeerd.",
    );
  }

  if (!allowedRoles.includes(membership.role)) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Onvoldoende partnerrechten voor deze actie.",
    );
  }

  return membership;
}

export function assertAnyPartnerAccess(
  principal: AuthPrincipal | null | undefined,
): readonly PartnerMembershipSummary[] {
  assertAuthenticated(principal);

  const activeMemberships = principal.partnerMemberships.filter(
    (m) => m.partnerOrgStatus !== "SUSPENDED",
  );

  if (activeMemberships.length === 0) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Geen actieve partnertoegang voor dit account.",
    );
  }

  return activeMemberships;
}

export function assertCustomerResourceOwner(
  principal: AuthPrincipal | null | undefined,
  ownerUserId: string,
): AuthPrincipal {
  assertAuthenticated(principal);

  if (principal.userId !== ownerUserId && !isAdminRole(principal.platformRole)) {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "Geen toegang tot gegevens van een andere gebruiker.",
    );
  }

  return principal;
}
