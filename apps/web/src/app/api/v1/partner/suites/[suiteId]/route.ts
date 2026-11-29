import { z } from "zod";
import { recomputeSuiteDailyAvailability } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import {
  addLocalDays,
  ApiError,
  assertAnyPartnerAccess,
  assertPartnerOrgAccess,
  EUROPE_AMSTERDAM_TZ,
  localDateStringToDbDate,
  PARTNER_MANAGER_ROLES,
  utcToLocalDateString,
} from "@privesauna/shared";
import { assertSafeTenantMediaUrl } from "@/lib/partner-context";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import {
  assertValidAvailabilityOverride,
  assertValidLocalDate,
  assertValidScheduleWindow,
  HHMM_REGEX,
  LOCAL_DATE_REGEX,
  resolveAndValidateSuiteInvariants,
  safeNullableImageUrlSchema,
} from "@/lib/partner-validation";

export const dynamic = "force-dynamic";

const updateSuiteSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  facilities: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  coverImageUrl: safeNullableImageUrlSchema.optional(),
  minGuests: z.number().int().min(1).max(24).optional(),
  maxGuests: z.number().int().min(1).max(24).optional(),
  includedGuests: z.number().int().min(1).max(24).optional(),
  basePriceCents: z.number().int().min(1000).max(500_000).optional(),
  extraGuestPriceCents: z.number().int().min(0).max(100_000).optional(),
  minDurationMins: z.number().int().min(60).max(720).optional(),
  maxDurationMins: z.number().int().min(60).max(1440).optional(),
  slotGranularityMins: z.number().int().min(15).max(120).optional(),
  prepBufferMins: z.number().int().min(0).max(120).optional(),
  cleaningBufferMins: z.number().int().min(0).max(180).optional(),
  allowCleaningAfterClose: z.boolean().optional(),
  minLeadTimeMins: z.number().int().min(0).max(10080).optional(),
  maxAdvanceDays: z.number().int().min(1).max(365).optional(),
  status: z.enum(["DRAFT", "ACTIVE", "MAINTENANCE", "ARCHIVED"]).optional(),
  durationOptions: z
    .array(
      z.object({
        durationMins: z.number().int().min(60).max(1440),
        priceCents: z.number().int().min(1000).max(500_000),
        includedGuests: z.number().int().min(1).max(24),
        extraGuestPriceCents: z.number().int().min(0).max(100_000),
        isActive: z.boolean().default(true),
      }),
    )
    .max(12)
    .optional(),
  weeklySchedules: z
    .array(
      z.object({
        dayOfWeek: z.number().int().min(1).max(7),
        openLocalTime: z.string().regex(HHMM_REGEX),
        closeLocalTime: z.string().regex(HHMM_REGEX),
        isClosed: z.boolean(),
      }),
    )
    .max(7)
    .optional(),
  upsertOverride: z
    .object({
      localDate: z.string().regex(LOCAL_DATE_REGEX),
      isClosed: z.boolean(),
      openLocalTime: z.string().regex(HHMM_REGEX).nullable().optional(),
      closeLocalTime: z.string().regex(HHMM_REGEX).nullable().optional(),
      reason: z.string().trim().max(200).nullable().optional(),
    })
    .optional(),
  deleteOverrideDate: z.string().regex(LOCAL_DATE_REGEX).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ suiteId: string }> },
) {
  return runApiHandler(async () => {
    const { suiteId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAnyPartnerAccess(principal);

    const existing = await prisma.suite.findUnique({
      where: { id: suiteId },
      include: { location: true },
    });
    if (!existing) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }

    assertPartnerOrgAccess(principal, existing.location.partnerOrgId, PARTNER_MANAGER_ROLES);

    const body: unknown = await request.json().catch(() => null);
    const parsed = updateSuiteSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige suitewijziging.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
    assertSafeTenantMediaUrl(d.coverImageUrl, existing.location.partnerOrgId);

    const { resolvedIncludedGuests } = resolveAndValidateSuiteInvariants(existing, {
      minGuests: d.minGuests,
      maxGuests: d.maxGuests,
      includedGuests: d.includedGuests,
      minDurationMins: d.minDurationMins,
      maxDurationMins: d.maxDurationMins,
      durationOptions: d.durationOptions,
    });

    if (d.weeklySchedules !== undefined) {
      for (const sched of d.weeklySchedules) {
        assertValidScheduleWindow({
          openLocalTime: sched.openLocalTime,
          closeLocalTime: sched.closeLocalTime,
          isClosed: sched.isClosed,
          label: `Dag ${sched.dayOfWeek}`,
        });
      }
    }

    const upsertOverrideDbDate = d.upsertOverride
      ? assertValidAvailabilityOverride(d.upsertOverride)
      : null;

    const deleteOverrideDbDate = d.deleteOverrideDate
      ? assertValidLocalDate(d.deleteOverrideDate)
      : null;

    const todayLocal = utcToLocalDateString(new Date(), EUROPE_AMSTERDAM_TZ);
    const todayDbDate = localDateStringToDbDate(todayLocal);

    const updated = await prisma.$transaction(async (tx) => {
      await tx.suite.update({
        where: { id: existing.id },
        data: {
          ...(d.name !== undefined ? { name: d.name } : {}),
          ...(d.description !== undefined ? { description: d.description } : {}),
          ...(d.facilities !== undefined ? { facilities: d.facilities } : {}),
          ...(d.coverImageUrl !== undefined ? { coverImageUrl: d.coverImageUrl } : {}),
          ...(d.minGuests !== undefined ? { minGuests: d.minGuests } : {}),
          ...(d.maxGuests !== undefined ? { maxGuests: d.maxGuests } : {}),
          ...(resolvedIncludedGuests !== undefined
            ? { includedGuests: resolvedIncludedGuests }
            : {}),
          ...(d.basePriceCents !== undefined ? { basePriceCents: d.basePriceCents } : {}),
          ...(d.extraGuestPriceCents !== undefined
            ? { extraGuestPriceCents: d.extraGuestPriceCents }
            : {}),
          ...(d.minDurationMins !== undefined ? { minDurationMins: d.minDurationMins } : {}),
          ...(d.maxDurationMins !== undefined ? { maxDurationMins: d.maxDurationMins } : {}),
          ...(d.slotGranularityMins !== undefined
            ? { slotGranularityMins: d.slotGranularityMins }
            : {}),
          ...(d.prepBufferMins !== undefined ? { prepBufferMins: d.prepBufferMins } : {}),
          ...(d.cleaningBufferMins !== undefined
            ? { cleaningBufferMins: d.cleaningBufferMins }
            : {}),
          ...(d.allowCleaningAfterClose !== undefined
            ? { allowCleaningAfterClose: d.allowCleaningAfterClose }
            : {}),
          ...(d.minLeadTimeMins !== undefined ? { minLeadTimeMins: d.minLeadTimeMins } : {}),
          ...(d.maxAdvanceDays !== undefined ? { maxAdvanceDays: d.maxAdvanceDays } : {}),
          ...(d.status !== undefined ? { status: d.status } : {}),
        },
      });

      if (d.durationOptions !== undefined) {
        for (const opt of d.durationOptions) {
          await tx.suiteDurationOption.upsert({
            where: {
              suiteId_durationMins: { suiteId: existing.id, durationMins: opt.durationMins },
            },
            update: {
              priceCents: opt.priceCents,
              includedGuests: opt.includedGuests,
              extraGuestPriceCents: opt.extraGuestPriceCents,
              isActive: opt.isActive,
            },
            create: {
              suiteId: existing.id,
              durationMins: opt.durationMins,
              priceCents: opt.priceCents,
              includedGuests: opt.includedGuests,
              extraGuestPriceCents: opt.extraGuestPriceCents,
              isActive: opt.isActive,
            },
          });
        }
      }

      if (d.weeklySchedules !== undefined) {
        for (const sched of d.weeklySchedules) {
          await tx.suiteWeeklySchedule.upsert({
            where: {
              suiteId_dayOfWeek: { suiteId: existing.id, dayOfWeek: sched.dayOfWeek },
            },
            update: {
              openLocalTime: sched.openLocalTime,
              closeLocalTime: sched.closeLocalTime,
              isClosed: sched.isClosed,
            },
            create: {
              suiteId: existing.id,
              dayOfWeek: sched.dayOfWeek,
              openLocalTime: sched.openLocalTime,
              closeLocalTime: sched.closeLocalTime,
              isClosed: sched.isClosed,
            },
          });
        }
      }

      if (d.upsertOverride && upsertOverrideDbDate) {
        await tx.suiteAvailabilityOverride.upsert({
          where: { suiteId_localDate: { suiteId: existing.id, localDate: upsertOverrideDbDate } },
          update: {
            isClosed: d.upsertOverride.isClosed,
            openLocalTime: d.upsertOverride.isClosed ? null : (d.upsertOverride.openLocalTime ?? null),
            closeLocalTime: d.upsertOverride.isClosed ? null : (d.upsertOverride.closeLocalTime ?? null),
            reason: d.upsertOverride.reason ?? null,
          },
          create: {
            suiteId: existing.id,
            localDate: upsertOverrideDbDate,
            isClosed: d.upsertOverride.isClosed,
            openLocalTime: d.upsertOverride.isClosed ? null : (d.upsertOverride.openLocalTime ?? null),
            closeLocalTime: d.upsertOverride.isClosed ? null : (d.upsertOverride.closeLocalTime ?? null),
            reason: d.upsertOverride.reason ?? null,
          },
        });
      }

      if (deleteOverrideDbDate) {
        await tx.suiteAvailabilityOverride.deleteMany({
          where: {
            suiteId: existing.id,
            localDate: deleteOverrideDbDate,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId: principal!.userId,
          actorRole: principal!.platformRole,
          partnerOrgId: existing.location.partnerOrgId,
          action: "PARTNER_SUITE_UPDATED",
          targetType: "SUITE",
          targetId: existing.id,
          metadataJson: { fields: Object.keys(d) },
        },
      });

      return tx.suite.findUniqueOrThrow({
        where: { id: existing.id },
        include: {
          durationOptions: { orderBy: { durationMins: "asc" } },
          weeklySchedules: { orderBy: { dayOfWeek: "asc" } },
          availabilityOverrides: {
            where: { localDate: { gte: todayDbDate } },
            orderBy: { localDate: "asc" },
          },
        },
      });
    });

    // Recompute near-term daily availability cache whenever any availability/pricing setting changes
    const datesToRecompute = new Set<string>();
    if (d.upsertOverride) datesToRecompute.add(d.upsertOverride.localDate);
    if (d.deleteOverrideDate) datesToRecompute.add(d.deleteOverrideDate);
    const affectsGeneralAvailability =
      d.weeklySchedules !== undefined ||
      d.cleaningBufferMins !== undefined ||
      d.prepBufferMins !== undefined ||
      d.allowCleaningAfterClose !== undefined ||
      d.slotGranularityMins !== undefined ||
      d.minLeadTimeMins !== undefined ||
      d.maxAdvanceDays !== undefined ||
      d.minDurationMins !== undefined ||
      d.maxDurationMins !== undefined ||
      d.basePriceCents !== undefined ||
      d.durationOptions !== undefined ||
      d.status !== undefined;

    if (affectsGeneralAvailability) {
      for (let i = 0; i < 14; i++) {
        datesToRecompute.add(addLocalDays(todayLocal, i, EUROPE_AMSTERDAM_TZ));
      }
    }
    if (datesToRecompute.size > 0) {
      await recomputeSuiteDailyAvailability({
        suiteId: existing.id,
        localDates: [...datesToRecompute],
      }).catch(() => null);
    }

    return { suite: updated };
  });
}
