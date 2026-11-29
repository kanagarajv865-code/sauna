import { PrismaClient } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";

const prisma = new PrismaClient();

/**
 * Local development synthetic seed (Phase 2 Foundation).
 * Uses clearly synthetic placeholder accounts only — zero competitor data,
 * zero real customer PII, zero fake reviews or fake availability.
 */
const DEV_DEFAULT_PASSWORD = "LocalDevPassword123!";

async function upsertUserWithCredential(input: {
  id: string;
  email: string;
  name: string;
  platformRole: "CUSTOMER" | "ADMIN" | "SUPER_ADMIN" | "SUPPORT" | "FINANCE";
  mfaEnabled?: boolean;
}) {
  const passwordHash = await hashPassword(DEV_DEFAULT_PASSWORD);

  const user = await prisma.user.upsert({
    where: { email: input.email },
    update: {
      name: input.name,
      platformRole: input.platformRole,
      mfaEnabled: input.mfaEnabled ?? false,
      emailVerified: true,
    },
    create: {
      id: input.id,
      email: input.email,
      name: input.name,
      platformRole: input.platformRole,
      mfaEnabled: input.mfaEnabled ?? false,
      emailVerified: true,
      locale: "nl",
    },
  });

  await prisma.account.upsert({
    where: {
      providerId_accountId: {
        providerId: "credential",
        accountId: user.id,
      },
    },
    update: {
      password: passwordHash,
    },
    create: {
      providerId: "credential",
      accountId: user.id,
      userId: user.id,
      password: passwordHash,
    },
  });

  return user;
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to run local dev seed in production.");
  }

  const customer = await upsertUserWithCredential({
    id: "dev_user_customer",
    email: "klant@example.local",
    name: "Synthetic Demo Klant",
    platformRole: "CUSTOMER",
  });

  const partnerOwnerAlpha = await upsertUserWithCredential({
    id: "dev_user_partner_alpha",
    email: "partner-alpha@example.local",
    name: "Synthetic Partner Alpha",
    platformRole: "CUSTOMER",
  });

  const partnerOwnerBeta = await upsertUserWithCredential({
    id: "dev_user_partner_beta",
    email: "partner-beta@example.local",
    name: "Synthetic Partner Beta",
    platformRole: "CUSTOMER",
  });

  const admin = await upsertUserWithCredential({
    id: "dev_user_admin",
    email: "admin@example.local",
    name: "Synthetic Platform Admin",
    platformRole: "SUPER_ADMIN",
    mfaEnabled: true,
  });

  const orgAlpha = await prisma.partnerOrganization.upsert({
    where: { slug: "synthetic-wellness-alpha" },
    update: { status: "ACTIVE" },
    create: {
      id: "dev_org_alpha",
      slug: "synthetic-wellness-alpha",
      legalName: "Synthetic Wellness Alpha B.V.",
      tradeName: "Synthetic Wellness Alpha (Dev)",
      countryCode: "NL",
      status: "ACTIVE",
      payoutSchedule: "BIWEEKLY",
    },
  });

  const orgBeta = await prisma.partnerOrganization.upsert({
    where: { slug: "synthetic-wellness-beta" },
    update: { status: "ACTIVE" },
    create: {
      id: "dev_org_beta",
      slug: "synthetic-wellness-beta",
      legalName: "Synthetic Wellness Beta B.V.",
      tradeName: "Synthetic Wellness Beta (Dev)",
      countryCode: "NL",
      status: "ACTIVE",
      payoutSchedule: "WEEKLY",
    },
  });

  await prisma.partnerMember.upsert({
    where: {
      partnerOrgId_userId: {
        partnerOrgId: orgAlpha.id,
        userId: partnerOwnerAlpha.id,
      },
    },
    update: { role: "OWNER" },
    create: {
      partnerOrgId: orgAlpha.id,
      userId: partnerOwnerAlpha.id,
      role: "OWNER",
    },
  });

  await prisma.partnerMember.upsert({
    where: {
      partnerOrgId_userId: {
        partnerOrgId: orgBeta.id,
        userId: partnerOwnerBeta.id,
      },
    },
    update: { role: "OWNER" },
    create: {
      partnerOrgId: orgBeta.id,
      userId: partnerOwnerBeta.id,
      role: "OWNER",
    },
  });

  await prisma.auditLog.create({
    data: {
      actorUserId: admin.id,
      actorRole: admin.platformRole,
      action: "FOUNDATION_SEED_COMPLETED",
      targetType: "SYSTEM",
      metadataJson: {
        seededUsers: [customer.email, partnerOwnerAlpha.email, partnerOwnerBeta.email, admin.email],
      },
    },
  });

  console.log("Synthetic local dev seed completed.");
  console.log("Demo accounts (password: LocalDevPassword123!):");
  console.log("  Customer:      klant@example.local");
  console.log("  Partner Alpha: partner-alpha@example.local");
  console.log("  Partner Beta:  partner-beta@example.local");
  console.log("  Admin:         admin@example.local");
}

main()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
