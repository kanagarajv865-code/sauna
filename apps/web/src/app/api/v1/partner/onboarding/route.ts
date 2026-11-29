import crypto from "node:crypto";
import { z } from "zod";
import { encryptSecret } from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import { ApiError, assertAuthenticated } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { slugifyDutch } from "@/lib/partner-context";
import { enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const onboardingSchema = z.object({
  legalName: z.string().trim().min(2).max(160),
  tradeName: z.string().trim().min(2).max(160),
  kvkNumber: z
    .string()
    .trim()
    .regex(/^\d{8}$/, "KvK-nummer moet uit 8 cijfers bestaan.")
    .optional()
    .or(z.literal("")),
  vatNumber: z.string().trim().max(32).optional().or(z.literal("")),
  iban: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/, "Voer een geldig IBAN in (zonder spaties).")
    .optional()
    .or(z.literal("")),
  accountHolderName: z.string().trim().max(160).optional().or(z.literal("")),
  payoutSchedule: z.enum(["WEEKLY", "BIWEEKLY", "MONTHLY"]).default("BIWEEKLY"),
  firstLocation: z.object({
    name: z.string().trim().min(2).max(160),
    addressLine1: z.string().trim().min(3).max(200),
    postcode: z.string().trim().min(4).max(12),
    city: z.string().trim().min(2).max(100),
    province: z.string().trim().max(100).optional(),
    summary: z.string().trim().max(400).optional(),
  }),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    await enforceRateLimits([
      {
        request,
        scope: "partner-onboarding-ip",
        limit: 10,
        windowMs: 60 * 60_000,
      },
      {
        request,
        scope: "partner-onboarding-user",
        limit: 5,
        windowMs: 60 * 60_000,
        subjectKey: principal.userId,
      },
    ]);

    const body: unknown = await request.json().catch(() => null);
    const parsed = onboardingSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Controleer de ingevulde partnergegevens.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
    const ibanNormalized = d.iban ? d.iban.replace(/\s+/g, "").toUpperCase() : null;
    const ibanEnc =
      ibanNormalized && ibanNormalized.length > 0 ? encryptSecret(ibanNormalized) : null;

    const suffix = crypto.randomBytes(3).toString("hex");
    const orgSlug = `${slugifyDutch(d.tradeName) || "partner"}-${suffix}`;
    const locSlug = `${slugifyDutch(d.firstLocation.name) || "locatie"}-${suffix}`;

    const result = await prisma.$transaction(async (tx) => {
      const org = await tx.partnerOrganization.create({
        data: {
          slug: orgSlug,
          legalName: d.legalName,
          tradeName: d.tradeName,
          kvkNumber: d.kvkNumber || null,
          vatNumber: d.vatNumber || null,
          ibanEnc,
          accountHolderName: d.accountHolderName || null,
          payoutSchedule: d.payoutSchedule,
          status: "ONBOARDING",
        },
      });

      await tx.partnerMember.create({
        data: {
          partnerOrgId: org.id,
          userId: principal.userId,
          role: "OWNER",
        },
      });

      const location = await tx.location.create({
        data: {
          partnerOrgId: org.id,
          slug: locSlug,
          name: d.firstLocation.name,
          addressLine1: d.firstLocation.addressLine1,
          postcode: d.firstLocation.postcode.toUpperCase(),
          city: d.firstLocation.city,
          province: d.firstLocation.province || null,
          summary: d.firstLocation.summary || null,
          status: "DRAFT",
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: principal.userId,
          actorRole: principal.platformRole,
          partnerOrgId: org.id,
          action: "PARTNER_ONBOARDED",
          targetType: "PARTNER_ORGANIZATION",
          targetId: org.id,
          metadataJson: { locationId: location.id, tradeName: org.tradeName },
        },
      });

      return { org, location };
    });

    return {
      organization: {
        id: result.org.id,
        slug: result.org.slug,
        tradeName: result.org.tradeName,
        status: result.org.status,
      },
      location: {
        id: result.location.id,
        slug: result.location.slug,
        name: result.location.name,
        status: result.location.status,
      },
    };
  }, 201);
}
