import {
  assertAnyPartnerAccess,
  assertPartnerOrgAccess,
  type AuthPrincipal,
  type PartnerMemberRole,
  type PartnerMembershipSummary,
} from "@privesauna/shared";

export function resolvePartnerOrgAccess(
  principal: AuthPrincipal | null | undefined,
  requestedOrgId?: string | null,
  allowedRoles?: readonly PartnerMemberRole[],
): PartnerMembershipSummary {
  if (requestedOrgId && requestedOrgId.trim().length > 0) {
    return assertPartnerOrgAccess(principal, requestedOrgId.trim(), allowedRoles);
  }
  const active = assertAnyPartnerAccess(principal);
  const first = active[0]!;
  return assertPartnerOrgAccess(principal, first.partnerOrgId, allowedRoles);
}

export function slugifyDutch(input: string): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}
