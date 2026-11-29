import type { Prisma, PrismaClient } from "@prisma/client";
import {
  ADMIN_AUDIT_ROLES,
  assertAdminAccess,
  assertAnyPartnerAccess,
  assertPartnerOrgAccess,
  hasAdminPermission,
  type AuthPrincipal,
  type PartnerMemberRole,
  type PlatformRole,
} from "@privesauna/shared";
import { prisma } from "./client";

export async function loadAuthPrincipalByUserId(
  userId: string,
  client: PrismaClient = prisma,
): Promise<AuthPrincipal | null> {
  const user = await client.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      locale: true,
      platformRole: true,
      mfaEnabled: true,
      anonymizedAt: true,
      partnerMemberships: {
        select: {
          role: true,
          partnerOrg: {
            select: {
              id: true,
              slug: true,
              tradeName: true,
              status: true,
            },
          },
        },
      },
    },
  });

  if (!user || user.anonymizedAt !== null) {
    return null;
  }

  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    locale: user.locale,
    platformRole: user.platformRole,
    mfaEnabled: user.mfaEnabled,
    partnerMemberships: user.partnerMemberships.map((membership) => ({
      partnerOrgId: membership.partnerOrg.id,
      partnerOrgSlug: membership.partnerOrg.slug,
      partnerOrgTradeName: membership.partnerOrg.tradeName,
      partnerOrgStatus: membership.partnerOrg.status,
      role: membership.role,
    })),
  };
}

export async function listPartnerOrganizationsForPrincipal(
  principal: AuthPrincipal | null | undefined,
  client: PrismaClient = prisma,
) {
  const activeMemberships = assertAnyPartnerAccess(principal);
  const allowedOrgIds = activeMemberships.map((m) => m.partnerOrgId);

  return client.partnerOrganization.findMany({
    where: {
      id: { in: allowedOrgIds },
      status: { not: "SUSPENDED" },
    },
    select: {
      id: true,
      slug: true,
      legalName: true,
      tradeName: true,
      countryCode: true,
      status: true,
      payoutSchedule: true,
      createdAt: true,
      members: {
        where: { userId: principal!.userId },
        select: { role: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });
}

export async function getPartnerOrganizationForPrincipal(
  principal: AuthPrincipal | null | undefined,
  partnerOrgId: string,
  options?: {
    allowedRoles?: readonly PartnerMemberRole[];
    client?: PrismaClient;
  },
) {
  assertPartnerOrgAccess(principal, partnerOrgId, options?.allowedRoles);
  const client = options?.client ?? prisma;

  return client.partnerOrganization.findFirst({
    where: {
      id: partnerOrgId,
      members: {
        some: {
          userId: principal!.userId,
        },
      },
    },
    select: {
      id: true,
      slug: true,
      legalName: true,
      tradeName: true,
      kvkNumber: true,
      vatNumber: true,
      countryCode: true,
      status: true,
      payoutSchedule: true,
      createdAt: true,
      members: {
        select: {
          id: true,
          role: true,
          user: {
            select: {
              id: true,
              name: true,
              email: true,
            },
          },
        },
      },
    },
  });
}

export async function getAdminPlatformSummary(
  principal: AuthPrincipal | null | undefined,
  options?: {
    allowedRoles?: readonly PlatformRole[];
    requireMfa?: boolean;
    client?: PrismaClient;
  },
) {
  const admin = assertAdminAccess(principal, options);
  const client = options?.client ?? prisma;
  const canReadAudit = hasAdminPermission(admin, ADMIN_AUDIT_ROLES);

  const [userCount, partnerOrgCount, activePartnerOrgCount, recentAuditLogs] =
    await Promise.all([
      client.user.count(),
      client.partnerOrganization.count(),
      client.partnerOrganization.count({ where: { status: "ACTIVE" } }),
      canReadAudit
        ? client.auditLog.findMany({
            take: 10,
            orderBy: { createdAt: "desc" },
            select: {
              id: true,
              action: true,
              targetType: true,
              targetId: true,
              actorRole: true,
              createdAt: true,
            },
          })
        : Promise.resolve([]),
    ]);

  return {
    totals: {
      users: userCount,
      partnerOrganizations: partnerOrgCount,
      activePartnerOrganizations: activePartnerOrgCount,
    },
    recentAuditLogs,
  };
}

export async function recordAuditLog(
  input: {
    actorUserId?: string;
    actorRole: PlatformRole;
    partnerOrgId?: string;
    action: string;
    targetType: string;
    targetId?: string;
    metadataJson?: Prisma.InputJsonValue;
    ipAddress?: string;
  },
  client: PrismaClient = prisma,
) {
  return client.auditLog.create({
    data: {
      actorUserId: input.actorUserId ?? null,
      actorRole: input.actorRole,
      partnerOrgId: input.partnerOrgId ?? null,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      ...(input.metadataJson !== undefined
        ? { metadataJson: input.metadataJson }
        : {}),
      ipAddress: input.ipAddress ?? null,
    },
  });
}
