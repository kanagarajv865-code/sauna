import { z } from "zod";
import { prisma } from "@privesauna/db";
import { createCommissionRule } from "@privesauna/payments";
import { ADMIN_FINANCE_ROLES, ApiError } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const commissionRuleSchema = z
  .object({
    scope: z.enum(["GLOBAL", "PARTNER", "LOCATION"]),
    partnerOrgId: z.string().min(1).nullable(),
    locationId: z.string().min(1).nullable(),
    commissionBps: z.number().int().min(0).max(5000),
    effectiveFrom: z.string().datetime({ offset: true }),
    effectiveTo: z.string().datetime({ offset: true }).nullable(),
  })
  .superRefine((value, ctx) => {
    const expectsPartner = value.scope === "PARTNER";
    const expectsLocation = value.scope === "LOCATION";
    if (expectsPartner !== (value.partnerOrgId !== null)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["partnerOrgId"], message: "Partner hoort alleen bij scope PARTNER." });
    }
    if (expectsLocation !== (value.locationId !== null)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["locationId"], message: "Locatie hoort alleen bij scope LOCATION." });
    }
    if (value.effectiveTo !== null && new Date(value.effectiveTo) <= new Date(value.effectiveFrom)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["effectiveTo"], message: "Einddatum moet na startdatum liggen." });
    }
  });

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_FINANCE_ROLES,
      { sensitive: true },
    );

    const body: unknown = await request.json().catch(() => null);
    const parsed = commissionRuleSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige commissieregel.", {
        issues: parsed.error.issues,
      });
    }

    if (parsed.data.partnerOrgId) {
      const partner = await prisma.partnerOrganization.findUnique({
        where: { id: parsed.data.partnerOrgId },
        select: { id: true },
      });
      if (!partner) {
        throw new ApiError(404, "NOT_FOUND", "Partnerorganisatie niet gevonden.");
      }
    }

    if (parsed.data.locationId) {
      const location = await prisma.location.findUnique({
        where: { id: parsed.data.locationId },
        select: { id: true },
      });
      if (!location) {
        throw new ApiError(404, "NOT_FOUND", "Locatie niet gevonden.");
      }
    }

    const rule = await createCommissionRule({
      scope: parsed.data.scope,
      partnerOrgId: parsed.data.partnerOrgId,
      locationId: parsed.data.locationId,
      commissionBps: parsed.data.commissionBps,
      effectiveFrom: new Date(parsed.data.effectiveFrom),
      effectiveTo: parsed.data.effectiveTo ? new Date(parsed.data.effectiveTo) : null,
      createdByAdminId: principal.userId,
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: principal.userId,
        actorRole: principal.platformRole,
        partnerOrgId: rule.partnerOrgId,
        action: "admin.commission_rule.create",
        targetType: "commission_rule",
        targetId: rule.id,
        metadataJson: {
          scope: rule.scope,
          partnerOrgId: rule.partnerOrgId,
          locationId: rule.locationId,
          commissionBps: rule.commissionBps,
          effectiveFrom: rule.effectiveFrom.toISOString(),
          effectiveTo: rule.effectiveTo?.toISOString() ?? null,
        },
      },
    });

    return { rule };
  }, 201);
}
