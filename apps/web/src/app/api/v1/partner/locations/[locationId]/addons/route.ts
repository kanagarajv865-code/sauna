import { z } from "zod";
import { prisma } from "@privesauna/db";
import {
  ApiError,
  assertAnyPartnerAccess,
  assertPartnerOrgAccess,
  PARTNER_MANAGER_ROLES,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const createAddonSchema = z.object({
  suiteId: z.string().nullable().optional(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  priceCents: z.number().int().min(0).max(200_000),
  pricingUnit: z.enum(["PER_BOOKING", "PER_GUEST"]).default("PER_BOOKING"),
  category: z.enum(["ROMANTIC", "MASSAGE", "FOOD_DRINK", "LINENS", "OTHER"]).default("OTHER"),
  isActive: z.boolean().default(true),
});

export async function GET(
  request: Request,
  context: { params: Promise<{ locationId: string }> },
) {
  return runApiHandler(async () => {
    const { locationId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const location = await prisma.location.findUnique({ where: { id: locationId } });
    if (!location) {
      throw new ApiError(404, "NOT_FOUND", "Locatie niet gevonden.");
    }
    assertPartnerOrgAccess(principal, location.partnerOrgId);

    const addons = await prisma.addonExtra.findMany({
      where: { locationId: location.id },
      orderBy: { name: "asc" },
    });
    return { addons };
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ locationId: string }> },
) {
  return runApiHandler(async () => {
    const { locationId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const location = await prisma.location.findUnique({ where: { id: locationId } });
    if (!location) {
      throw new ApiError(404, "NOT_FOUND", "Locatie niet gevonden.");
    }
    assertPartnerOrgAccess(principal, location.partnerOrgId, PARTNER_MANAGER_ROLES);

    const body: unknown = await request.json().catch(() => null);
    const parsed = createAddonSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige extra-gegevens.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
    if (d.suiteId) {
      const suite = await prisma.suite.findUnique({ where: { id: d.suiteId } });
      if (!suite || suite.locationId !== location.id) {
        throw new ApiError(400, "VALIDATION_ERROR", "Geselecteerde suite hoort niet bij deze locatie.");
      }
    }

    const addon = await prisma.addonExtra.create({
      data: {
        locationId: location.id,
        suiteId: d.suiteId ?? null,
        name: d.name,
        description: d.description ?? null,
        priceCents: d.priceCents,
        pricingUnit: d.pricingUnit,
        category: d.category,
        isActive: d.isActive,
      },
    });

    return { addon };
  }, 201);
}
