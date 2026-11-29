import crypto from "node:crypto";
import { z } from "zod";
import { recomputeSuiteDailyAvailability } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import {
  addLocalDays,
  ApiError,
  assertAnyPartnerAccess,
  assertPartnerOrgAccess,
  EUROPE_AMSTERDAM_TZ,
  PARTNER_MANAGER_ROLES,
  utcToLocalDateString,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { assertSafeTenantMediaUrl, slugifyDutch } from "@/lib/partner-context";
import { safeNullableImageUrlSchema } from "@/lib/partner-validation";

export const dynamic = "force-dynamic";

const createSuiteSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000).optional(),
  facilities: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  coverImageUrl: safeNullableImageUrlSchema.optional(),
  minGuests: z.number().int().min(1).max(24).default(1),
  maxGuests: z.number().int().min(1).max(24).default(4),
  includedGuests: z.number().int().min(1).max(24).default(2),
  basePriceCents: z.number().int().min(1000).max(500_000),
  extraGuestPriceCents: z.number().int().min(0).max(100_000).default(2500),
  minDurationMins: z.number().int().min(60).max(720).default(120),
  maxDurationMins: z.number().int().min(60).max(1440).default(240),
  slotGranularityMins: z.number().int().min(15).max(120).default(30),
  prepBufferMins: z.number().int().min(0).max(120).default(0),
  cleaningBufferMins: z.number().int().min(0).max(180).default(30),
  minLeadTimeMins: z.number().int().min(0).max(10080).default(60),
  maxAdvanceDays: z.number().int().min(1).max(365).default(180),
  status: z.enum(["DRAFT", "ACTIVE", "MAINTENANCE", "ARCHIVED"]).default("ACTIVE"),
});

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
    const parsed = createSuiteSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige suitegegevens.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
    assertSafeTenantMediaUrl(d.coverImageUrl, location.partnerOrgId);
    if (d.minGuests > d.maxGuests || d.minDurationMins > d.maxDurationMins) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Minimum aantal gasten of duur mag niet groter zijn dan het maximum.",
      );
    }

    const suffix = crypto.randomBytes(2).toString("hex");
    const slug = `${slugifyDutch(d.name) || "suite"}-${suffix}`;

    const suite = await prisma.$transaction(async (tx) => {
      const created = await tx.suite.create({
        data: {
          locationId: location.id,
          slug,
          name: d.name,
          description: d.description ?? null,
          facilities: d.facilities ?? [],
          coverImageUrl: d.coverImageUrl ?? null,
          minGuests: d.minGuests,
          maxGuests: d.maxGuests,
          includedGuests: Math.max(d.minGuests, Math.min(d.includedGuests, d.maxGuests)),
          basePriceCents: d.basePriceCents,
          extraGuestPriceCents: d.extraGuestPriceCents,
          minDurationMins: d.minDurationMins,
          maxDurationMins: d.maxDurationMins,
          slotGranularityMins: d.slotGranularityMins,
          prepBufferMins: d.prepBufferMins,
          cleaningBufferMins: d.cleaningBufferMins,
          minLeadTimeMins: d.minLeadTimeMins,
          maxAdvanceDays: d.maxAdvanceDays,
          status: d.status,
        },
      });

      // Seed default duration options & Mon-Sun opening hours so suite is immediately configurable
      const defaultDurations = [
        { durationMins: 120, priceCents: d.basePriceCents },
        { durationMins: 180, priceCents: Math.round(d.basePriceCents * 1.4) },
        { durationMins: 240, priceCents: Math.round(d.basePriceCents * 1.75) },
      ].filter((opt) => opt.durationMins >= d.minDurationMins && opt.durationMins <= d.maxDurationMins);

      if (defaultDurations.length === 0) {
        defaultDurations.push({ durationMins: d.minDurationMins, priceCents: d.basePriceCents });
      }

      for (const opt of defaultDurations) {
        await tx.suiteDurationOption.create({
          data: {
            suiteId: created.id,
            durationMins: opt.durationMins,
            priceCents: opt.priceCents,
            includedGuests: created.includedGuests,
            extraGuestPriceCents: created.extraGuestPriceCents,
            isActive: true,
          },
        });
      }

      for (let day = 1; day <= 7; day++) {
        await tx.suiteWeeklySchedule.create({
          data: {
            suiteId: created.id,
            dayOfWeek: day,
            openLocalTime: "09:00",
            closeLocalTime: "23:00",
            isClosed: false,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: principal!.userId,
          actorRole: principal!.platformRole,
          partnerOrgId: location.partnerOrgId,
          action: "PARTNER_SUITE_CREATED",
          targetType: "SUITE",
          targetId: created.id,
          metadataJson: { locationId: location.id, name: created.name },
        },
      });

      return tx.suite.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          durationOptions: { orderBy: { durationMins: "asc" } },
          weeklySchedules: { orderBy: { dayOfWeek: "asc" } },
          availabilityOverrides: { orderBy: { localDate: "asc" } },
        },
      });
    });

    if (suite.status === "ACTIVE") {
      const todayLocal = utcToLocalDateString(new Date(), EUROPE_AMSTERDAM_TZ);
      const localDates = Array.from({ length: 7 }, (_, i) =>
        addLocalDays(todayLocal, i, EUROPE_AMSTERDAM_TZ),
      );
      await recomputeSuiteDailyAvailability({
        suiteId: suite.id,
        localDates,
      }).catch(() => null);
    }

    return { suite };
  }, 201);
}
