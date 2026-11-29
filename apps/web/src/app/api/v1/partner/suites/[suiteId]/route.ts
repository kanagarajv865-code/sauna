import { z } from "zod";
import { recomputeSuiteDailyAvailability } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import {
  ApiError,
  assertPartnerOrgAccess,
  EUROPE_AMSTERDAM_TZ,
  isSafeMediaImageUrl,
  localDateStringToDbDate,
  utcToLocalDateString,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const HHMM = /^([01]\d|2[0-3]):[0-5]\d|24:00$/;

const updateSuiteSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  facilities: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  coverImageUrl: z
    .string()
    .trim()
    .max(500)
    .refine(isSafeMediaImageUrl, "Ongeldige of onveilige afbeeldings-URL.")
    .nullable()
    .optional(),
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
        openLocalTime: z.string().regex(HHMM),
        closeLocalTime: z.string().regex(HHMM),
        isClosed: z.boolean(),
      }),
    )
    .max(7)
    .optional(),
  upsertOverride: z
    .object({
      localDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      isClosed: z.boolean(),
      openLocalTime: z.string().regex(HHMM).nullable().optional(),
      closeLocalTime: z.string().regex(HHMM).nullable().optional(),
      reason: z.string().trim().max(200).nullable().optional(),
    })
    .optional(),
  deleteOverrideDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ suiteId: string }> },
) {
  return runApiHandler(async () => {
    const { suiteId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);

    const existing = await prisma.suite.findUnique({
      where: { id: suiteId },
      include: { location: true },
    });
    if (!existing) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }

    assertPartnerOrgAccess(principal, existing.location.partnerOrgId, ["OWNER", "MANAGER"]);

    const body: unknown = await request.json().catch(() => null);
    const parsed = updateSuiteSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige suitewijziging.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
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
          ...(d.includedGuests !== undefined ? { includedGuests: d.includedGuests } : {}),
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

      if (d.upsertOverride) {
        const dbDate = localDateStringToDbDate(d.upsertOverride.localDate);
        await tx.suiteAvailabilityOverride.upsert({
          where: { suiteId_localDate: { suiteId: existing.id, localDate: dbDate } },
          update: {
            isClosed: d.upsertOverride.isClosed,
            openLocalTime: d.upsertOverride.isClosed ? null : (d.upsertOverride.openLocalTime ?? null),
            closeLocalTime: d.upsertOverride.isClosed ? null : (d.upsertOverride.closeLocalTime ?? null),
            reason: d.upsertOverride.reason ?? null,
          },
          create: {
            suiteId: existing.id,
            localDate: dbDate,
            isClosed: d.upsertOverride.isClosed,
            openLocalTime: d.upsertOverride.isClosed ? null : (d.upsertOverride.openLocalTime ?? null),
            closeLocalTime: d.upsertOverride.isClosed ? null : (d.upsertOverride.closeLocalTime ?? null),
            reason: d.upsertOverride.reason ?? null,
          },
        });
      }

      if (d.deleteOverrideDate) {
        await tx.suiteAvailabilityOverride.deleteMany({
          where: {
            suiteId: existing.id,
            localDate: localDateStringToDbDate(d.deleteOverrideDate),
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
            where: { localDate: { gte: new Date(Date.now() - 86_400_000) } },
            orderBy: { localDate: "asc" },
          },
        },
      });
    });

    // Recompute near-term daily availability cache when schedule/buffers/override changed
    const datesToRecompute = new Set<string>();
    if (d.upsertOverride) datesToRecompute.add(d.upsertOverride.localDate);
    if (d.deleteOverrideDate) datesToRecompute.add(d.deleteOverrideDate);
    if (
      d.weeklySchedules !== undefined ||
      d.cleaningBufferMins !== undefined ||
      d.prepBufferMins !== undefined ||
      d.status !== undefined
    ) {
      for (let i = 0; i < 7; i++) {
        datesToRecompute.add(
          utcToLocalDateString(new Date(Date.now() + i * 86_400_000), EUROPE_AMSTERDAM_TZ),
        );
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
