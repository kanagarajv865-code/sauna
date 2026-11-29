import { z } from "zod";
import { prisma, type Prisma } from "@privesauna/db";
import {
  ApiError,
  assertAnyPartnerAccess,
  assertPartnerOrgAccess,
  PARTNER_MANAGER_ROLES,
} from "@privesauna/shared";
import { assertSafeTenantMediaUrl } from "@/lib/partner-context";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import {
  assertValidPartnerLocationStatusTransition,
  safeImageUrlSchema,
  safeNullableImageUrlSchema,
} from "@/lib/partner-validation";

export const dynamic = "force-dynamic";

const updateLocationSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  addressLine1: z.string().trim().min(3).max(200).optional(),
  postcode: z.string().trim().min(4).max(12).optional(),
  city: z.string().trim().min(2).max(100).optional(),
  province: z.string().trim().max(100).nullable().optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  summary: z.string().trim().max(400).nullable().optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  directions: z.string().trim().max(2000).nullable().optional(),
  facilities: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  cancellationPolicyType: z.enum(["FLEXIBLE", "MODERATE", "STRICT"]).optional(),
  depositBps: z.number().int().min(0).max(10000).optional(),
  coverImageUrl: safeNullableImageUrlSchema.optional(),
  gallery: z
    .array(z.object({ url: safeImageUrlSchema, alt: z.string().trim().max(200) }))
    .max(20)
    .optional(),
  faqs: z
    .array(z.object({ question: z.string().trim().min(3).max(300), answer: z.string().trim().min(3).max(1500) }))
    .max(20)
    .optional(),
  // Partners can submit DRAFT -> PENDING_APPROVAL or pause ACTIVE -> PAUSED, never self-activate
  status: z.enum(["DRAFT", "PENDING_APPROVAL", "PAUSED"]).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ locationId: string }> },
) {
  return runApiHandler(async () => {
    const { locationId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const existing = await prisma.location.findUnique({ where: { id: locationId } });
    if (!existing) {
      throw new ApiError(404, "NOT_FOUND", "Locatie niet gevonden.");
    }

    assertPartnerOrgAccess(principal, existing.partnerOrgId, PARTNER_MANAGER_ROLES);

    const body: unknown = await request.json().catch(() => null);
    const parsed = updateLocationSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige locatiewijziging.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
    if (d.status !== undefined) {
      assertValidPartnerLocationStatusTransition(existing.status, d.status);
    }

    assertSafeTenantMediaUrl(d.coverImageUrl, existing.partnerOrgId);
    if (d.gallery) {
      for (const item of d.gallery) {
        assertSafeTenantMediaUrl(item.url, existing.partnerOrgId);
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const loc = await tx.location.update({
        where: { id: existing.id },
        data: {
          ...(d.name !== undefined ? { name: d.name } : {}),
          ...(d.addressLine1 !== undefined ? { addressLine1: d.addressLine1 } : {}),
          ...(d.postcode !== undefined ? { postcode: d.postcode.toUpperCase() } : {}),
          ...(d.city !== undefined ? { city: d.city } : {}),
          ...(d.province !== undefined ? { province: d.province } : {}),
          ...(d.latitude !== undefined ? { latitude: d.latitude } : {}),
          ...(d.longitude !== undefined ? { longitude: d.longitude } : {}),
          ...(d.summary !== undefined ? { summary: d.summary } : {}),
          ...(d.description !== undefined ? { description: d.description } : {}),
          ...(d.directions !== undefined ? { directions: d.directions } : {}),
          ...(d.facilities !== undefined ? { facilities: d.facilities } : {}),
          ...(d.cancellationPolicyType !== undefined
            ? { cancellationPolicyType: d.cancellationPolicyType }
            : {}),
          ...(d.depositBps !== undefined ? { depositBps: d.depositBps } : {}),
          ...(d.coverImageUrl !== undefined ? { coverImageUrl: d.coverImageUrl } : {}),
          ...(d.gallery !== undefined ? { galleryJson: d.gallery as Prisma.InputJsonValue } : {}),
          ...(d.faqs !== undefined ? { faqsJson: d.faqs as Prisma.InputJsonValue } : {}),
          ...(d.status !== undefined ? { status: d.status } : {}),
        },
      });

      const lat = d.latitude !== undefined ? d.latitude : existing.latitude;
      const lng = d.longitude !== undefined ? d.longitude : existing.longitude;
      if (d.latitude !== undefined || d.longitude !== undefined) {
        if (lat !== null && lng !== null) {
          await tx.$executeRaw`
            UPDATE "locations"
            SET "geo_point" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
            WHERE "id" = ${loc.id}
          `;
        } else {
          await tx.$executeRaw`
            UPDATE "locations"
            SET "geo_point" = NULL
            WHERE "id" = ${loc.id}
          `;
        }
      }

      await tx.auditLog.create({
        data: {
          actorUserId: principal!.userId,
          actorRole: principal!.platformRole,
          partnerOrgId: existing.partnerOrgId,
          action: "PARTNER_LOCATION_UPDATED",
          targetType: "LOCATION",
          targetId: loc.id,
          metadataJson: { fields: Object.keys(d) },
        },
      });

      return loc;
    });

    return { location: updated };
  });
}
