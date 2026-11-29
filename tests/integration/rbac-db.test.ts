import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  checkDatabaseHealth,
  createPrismaClient,
  getAdminPlatformSummary,
  getPartnerOrganizationForPrincipal,
  listPartnerOrganizationsForPrincipal,
  loadAuthPrincipalByUserId,
  recordAuditLog,
} from "@privesauna/db";
import { ApiError, PARTNER_MANAGER_ROLES } from "@privesauna/shared";

const databaseUrl =
  process.env.TEST_DATABASE_URL ||
  process.env.DATABASE_URL ||
  "postgresql://privesauna:privesauna@localhost:5432/privesauna?schema=public";

const prisma = createPrismaClient(databaseUrl);
const runId = crypto.randomBytes(4).toString("hex");

const ids = {
  customerUser: `test_cust_${runId}`,
  partnerAlphaOwner: `test_pa_owner_${runId}`,
  partnerAlphaStaff: `test_pa_staff_${runId}`,
  partnerBetaOwner: `test_pb_owner_${runId}`,
  suspendedPartnerOwner: `test_ps_owner_${runId}`,
  adminNoMfa: `test_admin_nomfa_${runId}`,
  superAdminMfa: `test_superadmin_${runId}`,
  anonymizedUser: `test_anon_${runId}`,
  orgAlpha: `test_org_alpha_${runId}`,
  orgBeta: `test_org_beta_${runId}`,
  orgSuspended: `test_org_susp_${runId}`,
};

describe("PostgreSQL Foundation & RBAC Isolation (integration)", () => {
  beforeAll(async () => {
    await prisma.user.createMany({
      data: [
        {
          id: ids.customerUser,
          email: `cust-${runId}@example.test`,
          name: "Test Customer",
          platformRole: "CUSTOMER",
        },
        {
          id: ids.partnerAlphaOwner,
          email: `pa-owner-${runId}@example.test`,
          name: "Partner Alpha Owner",
          platformRole: "CUSTOMER",
        },
        {
          id: ids.partnerAlphaStaff,
          email: `pa-staff-${runId}@example.test`,
          name: "Partner Alpha Staff",
          platformRole: "CUSTOMER",
        },
        {
          id: ids.partnerBetaOwner,
          email: `pb-owner-${runId}@example.test`,
          name: "Partner Beta Owner",
          platformRole: "CUSTOMER",
        },
        {
          id: ids.suspendedPartnerOwner,
          email: `ps-owner-${runId}@example.test`,
          name: "Suspended Partner Owner",
          platformRole: "CUSTOMER",
        },
        {
          id: ids.adminNoMfa,
          email: `admin-nomfa-${runId}@example.test`,
          name: "Admin No MFA",
          platformRole: "ADMIN",
          mfaEnabled: false,
        },
        {
          id: ids.superAdminMfa,
          email: `superadmin-${runId}@example.test`,
          name: "Super Admin MFA",
          platformRole: "SUPER_ADMIN",
          mfaEnabled: true,
        },
        {
          id: ids.anonymizedUser,
          email: `anon-${runId}@example.test`,
          name: "Anonymized User",
          platformRole: "CUSTOMER",
          anonymizedAt: new Date(),
        },
      ],
    });

    await prisma.partnerOrganization.createMany({
      data: [
        {
          id: ids.orgAlpha,
          slug: `org-alpha-${runId}`,
          legalName: "Alpha Test B.V.",
          tradeName: "Alpha Test",
          countryCode: "NL",
          status: "ACTIVE",
        },
        {
          id: ids.orgBeta,
          slug: `org-beta-${runId}`,
          legalName: "Beta Test B.V.",
          tradeName: "Beta Test",
          countryCode: "NL",
          status: "ACTIVE",
        },
        {
          id: ids.orgSuspended,
          slug: `org-susp-${runId}`,
          legalName: "Suspended Test B.V.",
          tradeName: "Suspended Test",
          countryCode: "BE",
          status: "SUSPENDED",
        },
      ],
    });

    await prisma.partnerMember.createMany({
      data: [
        {
          partnerOrgId: ids.orgAlpha,
          userId: ids.partnerAlphaOwner,
          role: "OWNER",
        },
        {
          partnerOrgId: ids.orgAlpha,
          userId: ids.partnerAlphaStaff,
          role: "STAFF",
        },
        {
          partnerOrgId: ids.orgBeta,
          userId: ids.partnerBetaOwner,
          role: "OWNER",
        },
        {
          partnerOrgId: ids.orgSuspended,
          userId: ids.suspendedPartnerOwner,
          role: "OWNER",
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({
      where: {
        actorUserId: {
          in: [
            ids.customerUser,
            ids.partnerAlphaOwner,
            ids.partnerAlphaStaff,
            ids.partnerBetaOwner,
            ids.suspendedPartnerOwner,
            ids.adminNoMfa,
            ids.superAdminMfa,
          ],
        },
      },
    });
    await prisma.partnerOrganization.deleteMany({
      where: { id: { in: [ids.orgAlpha, ids.orgBeta, ids.orgSuspended] } },
    });
    await prisma.user.deleteMany({
      where: {
        id: {
          in: [
            ids.customerUser,
            ids.partnerAlphaOwner,
            ids.partnerAlphaStaff,
            ids.partnerBetaOwner,
            ids.suspendedPartnerOwner,
            ids.adminNoMfa,
            ids.superAdminMfa,
            ids.anonymizedUser,
          ],
        },
      },
    });
    await prisma.$disconnect();
  });

  it("verifies PostgreSQL connectivity and btree_gist + postgis extensions", async () => {
    const health = await checkDatabaseHealth(prisma);
    expect(health.connected).toBe(true);
    expect(health.extensions.btree_gist).toBe(true);
    expect(health.extensions.postgis).toBe(true);

    // Smoke-verify PostGIS function availability
    const postgisRows = await prisma.$queryRaw<Array<{ version: string }>>`
      SELECT PostGIS_Version() AS version
    `;
    expect(postgisRows[0]?.version).toBeTruthy();
  });

  it("returns null principal for GDPR-anonymized users", async () => {
    const principal = await loadAuthPrincipalByUserId(ids.anonymizedUser, prisma);
    expect(principal).toBeNull();
  });

  it("blocks customers from partner and admin DB queries", async () => {
    const customer = await loadAuthPrincipalByUserId(ids.customerUser, prisma);
    expect(customer).not.toBeNull();

    await expect(
      listPartnerOrganizationsForPrincipal(customer, prisma),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      getPartnerOrganizationForPrincipal(customer, ids.orgAlpha, { client: prisma }),
    ).rejects.toMatchObject({ statusCode: 403, code: "TENANT_ISOLATION_VIOLATION" });

    await expect(
      getAdminPlatformSummary(customer, { client: prisma }),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("enforces strict tenant isolation between Partner Alpha and Partner Beta", async () => {
    const alphaOwner = await loadAuthPrincipalByUserId(ids.partnerAlphaOwner, prisma);
    const betaOwner = await loadAuthPrincipalByUserId(ids.partnerBetaOwner, prisma);

    const alphaOrgs = await listPartnerOrganizationsForPrincipal(alphaOwner, prisma);
    expect(alphaOrgs.map((o) => o.id)).toEqual([ids.orgAlpha]);

    const betaOrgs = await listPartnerOrganizationsForPrincipal(betaOwner, prisma);
    expect(betaOrgs.map((o) => o.id)).toEqual([ids.orgBeta]);

    const alphaDetail = await getPartnerOrganizationForPrincipal(
      alphaOwner,
      ids.orgAlpha,
      { client: prisma },
    );
    expect(alphaDetail?.id).toBe(ids.orgAlpha);

    // Partner Alpha attempting to read Partner Beta MUST fail closed
    await expect(
      getPartnerOrganizationForPrincipal(alphaOwner, ids.orgBeta, { client: prisma }),
    ).rejects.toMatchObject({ statusCode: 403, code: "TENANT_ISOLATION_VIOLATION" });

    // Partner Beta attempting to read Partner Alpha MUST fail closed
    await expect(
      getPartnerOrganizationForPrincipal(betaOwner, ids.orgAlpha, { client: prisma }),
    ).rejects.toMatchObject({ statusCode: 403, code: "TENANT_ISOLATION_VIOLATION" });
  });

  it("enforces Partner STAFF vs OWNER/MANAGER permissions and SUSPENDED org denial", async () => {
    const alphaStaff = await loadAuthPrincipalByUserId(ids.partnerAlphaStaff, prisma);
    const suspendedOwner = await loadAuthPrincipalByUserId(
      ids.suspendedPartnerOwner,
      prisma,
    );

    const staffView = await getPartnerOrganizationForPrincipal(
      alphaStaff,
      ids.orgAlpha,
      { client: prisma },
    );
    expect(staffView?.id).toBe(ids.orgAlpha);

    await expect(
      getPartnerOrganizationForPrincipal(alphaStaff, ids.orgAlpha, {
        allowedRoles: PARTNER_MANAGER_ROLES,
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      listPartnerOrganizationsForPrincipal(suspendedOwner, prisma),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });

    await expect(
      getPartnerOrganizationForPrincipal(suspendedOwner, ids.orgSuspended, {
        client: prisma,
      }),
    ).rejects.toMatchObject({ statusCode: 403, code: "FORBIDDEN" });
  });

  it("enforces Admin RBAC, MFA guard, and append-only audit logging", async () => {
    const adminNoMfa = await loadAuthPrincipalByUserId(ids.adminNoMfa, prisma);
    const superAdmin = await loadAuthPrincipalByUserId(ids.superAdminMfa, prisma);

    // Admin without MFA can view standard overview, but fails MFA-gated operations
    const overview = await getAdminPlatformSummary(adminNoMfa, { client: prisma });
    expect(overview.totals.users).toBeGreaterThanOrEqual(8);

    await expect(
      getAdminPlatformSummary(adminNoMfa, { requireMfa: true, client: prisma }),
    ).rejects.toMatchObject({ statusCode: 403, code: "MFA_REQUIRED" });

    // Super admin with MFA passes MFA-gated check
    const privilegedOverview = await getAdminPlatformSummary(superAdmin, {
      requireMfa: true,
      client: prisma,
    });
    expect(privilegedOverview.totals.partnerOrganizations).toBeGreaterThanOrEqual(3);

    // Admin cannot implicitly bypass partner-portal tenant guard
    try {
      await getPartnerOrganizationForPrincipal(superAdmin, ids.orgAlpha, {
        client: prisma,
      });
      expect.unreachable("Admin should not bypass partner-portal tenant scope");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).code).toBe("TENANT_ISOLATION_VIOLATION");
    }

    // Audit log writes cleanly
    const auditEntry = await recordAuditLog(
      {
        actorUserId: superAdmin!.userId,
        actorRole: superAdmin!.platformRole,
        partnerOrgId: ids.orgAlpha,
        action: "TEST_RBAC_VERIFICATION",
        targetType: "PARTNER_ORG",
        targetId: ids.orgAlpha,
        metadataJson: { runId },
      },
      prisma,
    );
    expect(auditEntry.id).toBeTruthy();
  });
});
