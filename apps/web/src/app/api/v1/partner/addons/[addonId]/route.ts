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

const updateAddonSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  priceCents: z.number().int().min(0).max(200_000).optional(),
  pricingUnit: z.enum(["PER_BOOKING", "PER_GUEST"]).optional(),
  category: z.enum(["ROMANTIC", "MASSAGE", "FOOD_DRINK", "LINENS", "OTHER"]).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ addonId: string }> },
) {
  return runApiHandler(async () => {
    const { addonId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const existing = await prisma.addonExtra.findUnique({
      where: { id: addonId },
      include: { location: true },
    });
    if (!existing) {
      throw new ApiError(404, "NOT_FOUND", "Extra niet gevonden.");
    }
    assertPartnerOrgAccess(principal, existing.location.partnerOrgId, PARTNER_MANAGER_ROLES);

    const body: unknown = await request.json().catch(() => null);
    const parsed = updateAddonSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige wijziging.", {
        issues: parsed.error.issues,
      });
    }
    const d = parsed.data;
    const addon = await prisma.addonExtra.update({
      where: { id: existing.id },
      data: {
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.description !== undefined ? { description: d.description } : {}),
        ...(d.priceCents !== undefined ? { priceCents: d.priceCents } : {}),
        ...(d.pricingUnit !== undefined ? { pricingUnit: d.pricingUnit } : {}),
        ...(d.category !== undefined ? { category: d.category } : {}),
        ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
      },
    });
    return { addon };
  });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ addonId: string }> },
) {
  return runApiHandler(async () => {
    const { addonId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const existing = await prisma.addonExtra.findUnique({
      where: { id: addonId },
      include: { location: true },
    });
    if (!existing) {
      throw new ApiError(404, "NOT_FOUND", "Extra niet gevonden.");
    }
    assertPartnerOrgAccess(principal, existing.location.partnerOrgId, PARTNER_MANAGER_ROLES);

    await prisma.addonExtra.delete({ where: { id: existing.id } });
    return { deleted: true, id: existing.id };
  });
}
