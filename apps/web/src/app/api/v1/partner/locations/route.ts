import crypto from "node:crypto";
import { z } from "zod";
import { prisma, type Prisma } from "@privesauna/db";
import {
  ApiError,
  assertAnyPartnerAccess,
  EUROPE_AMSTERDAM_TZ,
  localDateStringToDbDate,
  utcToLocalDateString,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import {
  assertSafeTenantMediaUrl,
  resolvePartnerOrgAccess,
  slugifyDutch,
} from "@/lib/partner-context";
import { enforceRateLimits } from "@/lib/rate-limit";
import { safeNullableImageUrlSchema } from "@/lib/partner-validation";

export const dynamic = "force-dynamic";

const createLocationSchema = z.object({
  orgId: z.string().optional(),
  name: z.string().trim().min(2).max(160),
  addressLine1: z.string().trim().min(3).max(200),
  postcode: z.string().trim().min(4).max(12),
  city: z.string().trim().min(2).max(100),
  province: z.string().trim().max(100).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  summary: z.string().trim().max(400).optional(),
  description: z.string().trim().max(4000).optional(),
  directions: z.string().trim().max(2000).optional(),
  facilities: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  cancellationPolicyType: z.enum(["FLEXIBLE", "MODERATE", "STRICT"]).default("MODERATE"),
  depositBps: z.number().int().min(0).max(10000).default(0),
  coverImageUrl: safeNullableImageUrlSchema.optional(),
});

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    const url = new URL(request.url);
    const membership = resolvePartnerOrgAccess(principal, url.searchParams.get("orgId"));
    const todayDbDate = localDateStringToDbDate(
      utcToLocalDateString(new Date(), EUROPE_AMSTERDAM_TZ),
    );

    const locations = await prisma.location.findMany({
      where: { partnerOrgId: membership.partnerOrgId },
      include: {
        suites: {
          include: {
            durationOptions: { orderBy: { durationMins: "asc" } },
            weeklySchedules: { orderBy: { dayOfWeek: "asc" } },
            availabilityOverrides: {
              where: { localDate: { gte: todayDbDate } },
              orderBy: { localDate: "asc" },
              take: 30,
            },
          },
          orderBy: { name: "asc" },
        },
        addonExtras: { orderBy: { name: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });

    return { partnerOrgId: membership.partnerOrgId, locations };
  });
}

export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);
    const body: unknown = await request.json().catch(() => null);
    const parsed = createLocationSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige locatiegegevens.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
    const membership = resolvePartnerOrgAccess(principal, d.orgId, ["OWNER", "MANAGER"]);
    await enforceRateLimits([
      {
        request,
        scope: "partner-location-create-ip",
        limit: 20,
        windowMs: 60 * 60_000,
      },
      {
        request,
        scope: "partner-location-create-org",
        limit: 15,
        windowMs: 60 * 60_000,
        subjectKey: membership.partnerOrgId,
      },
    ]);
    assertSafeTenantMediaUrl(d.coverImageUrl, membership.partnerOrgId);
    const suffix = crypto.randomBytes(3).toString("hex");
    const slug = `${slugifyDutch(d.name) || "locatie"}-${suffix}`;

    const location = await prisma.$transaction(async (tx) => {
      const created = await tx.location.create({
        data: {
          partnerOrgId: membership.partnerOrgId,
          slug,
          name: d.name,
          addressLine1: d.addressLine1,
          postcode: d.postcode.toUpperCase(),
          city: d.city,
          province: d.province ?? null,
          latitude: d.latitude ?? null,
          longitude: d.longitude ?? null,
          summary: d.summary ?? null,
          description: d.description ?? null,
          directions: d.directions ?? null,
          facilities: d.facilities ?? [],
          cancellationPolicyType: d.cancellationPolicyType,
          depositBps: d.depositBps,
          coverImageUrl: d.coverImageUrl ?? null,
          status: "DRAFT",
        },
      });

      if (d.latitude !== undefined && d.longitude !== undefined) {
        await tx.$executeRaw`
          UPDATE "locations"
          SET "geo_point" = ST_SetSRID(ST_MakePoint(${d.longitude}, ${d.latitude}), 4326)::geography
          WHERE "id" = ${created.id}
        `;
      }

      await tx.auditLog.create({
        data: {
          actorUserId: principal!.userId,
          actorRole: principal!.platformRole,
          partnerOrgId: membership.partnerOrgId,
          action: "PARTNER_LOCATION_CREATED",
          targetType: "LOCATION",
          targetId: created.id,
          metadataJson: { name: created.name, city: created.city } as Prisma.InputJsonValue,
        },
      });

      return created;
    });

    return { location };
  }, 201);
}
