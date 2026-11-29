import { prisma, type PrismaClient } from "@privesauna/db";
import { ApiError, enumerateLocalDatesInUtcInterval } from "@privesauna/shared";
import {
  acquireSuiteAdvisoryLock,
  expireStaleHoldsForSuite,
  insertActiveAllocation,
} from "./allocations";
import { recomputeSuiteDailyAvailability } from "./availability";

export interface CreateManualBlockInput {
  suiteId: string;
  partnerOrgId: string;
  actorUserId: string;
  startUtc: Date;
  endUtc: Date;
  reason: string;
  now?: Date;
  client?: PrismaClient;
}

export interface ManualBlockResult {
  allocationId: string;
  suiteId: string;
  startUtc: string;
  endUtc: string;
  reason: string;
}

/**
 * Creates a partner-owned manual block (maintenance, private use, staff absence).
 * Enforces tenant ownership (`partnerOrgId`), expires stale holds, and respects
 * the PostgreSQL GiST exclusion constraint (never silently overwrites active bookings).
 */
export async function createManualBlock(
  input: CreateManualBlockInput,
): Promise<ManualBlockResult> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  if (input.endUtc.getTime() <= input.startUtc.getTime()) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Eindtijd van de blokkade moet na de begintijd liggen.",
    );
  }

  if (!input.reason || input.reason.trim().length < 2) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Geef een reden op voor de handmatige blokkade.",
    );
  }

  const txResult = await client.$transaction(async (tx) => {
    const suite = await tx.suite.findUnique({
      where: { id: input.suiteId },
      include: { location: true },
    });

    if (!suite) {
      throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
    }

    if (suite.location.partnerOrgId !== input.partnerOrgId) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "Je hebt geen toegang om blokkades aan te maken voor deze suite.",
      );
    }

    await acquireSuiteAdvisoryLock(tx, suite.id);
    await expireStaleHoldsForSuite(tx, suite.id, now);

    const allocation = await insertActiveAllocation(tx, {
      suiteId: suite.id,
      kind: "MANUAL_BLOCK",
      guestStartUtc: input.startUtc,
      guestEndUtc: input.endUtc,
      effectiveStartUtc: input.startUtc,
      effectiveEndUtc: input.endUtc,
      manualBlockReason: input.reason.trim(),
      createdByUserId: input.actorUserId,
      now,
    });

    const tz = suite.location.timezone;
    return {
      allocationId: allocation.id,
      suiteId: suite.id,
      affectedDates: enumerateLocalDatesInUtcInterval(input.startUtc, input.endUtc, tz),
    };
  });

  await recomputeSuiteDailyAvailability({
    suiteId: txResult.suiteId,
    localDates: txResult.affectedDates,
    now,
    client,
  });

  return {
    allocationId: txResult.allocationId,
    suiteId: txResult.suiteId,
    startUtc: input.startUtc.toISOString(),
    endUtc: input.endUtc.toISOString(),
    reason: input.reason.trim(),
  };
}

export async function releaseManualBlock(input: {
  allocationId: string;
  partnerOrgId: string;
  suiteId?: string;
  now?: Date;
  client?: PrismaClient;
}): Promise<{ allocationId: string; released: boolean }> {
  const client = input.client ?? prisma;
  const now = input.now ?? new Date();

  const txResult = await client.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        suite_id: string;
        kind: string;
        status: string;
        guest_start_utc: Date;
        guest_end_utc: Date;
        partner_org_id: string;
        timezone: string;
      }>
    >`
      SELECT
        ra."id",
        ra."suite_id",
        ra."kind"::text AS "kind",
        ra."status"::text AS "status",
        ra."guest_start_utc",
        ra."guest_end_utc",
        l."partner_org_id",
        l."timezone"
      FROM "resource_allocations" ra
      JOIN "suites" s ON s."id" = ra."suite_id"
      JOIN "locations" l ON l."id" = s."location_id"
      WHERE ra."id" = ${input.allocationId}
      LIMIT 1
    `;

    const row = rows[0];
    if (!row || row.kind !== "MANUAL_BLOCK") {
      throw new ApiError(404, "NOT_FOUND", "Handmatige blokkade niet gevonden.");
    }

    if (row.partner_org_id !== input.partnerOrgId) {
      throw new ApiError(403, "FORBIDDEN", "Geen toegang tot deze blokkade.");
    }

    if (input.suiteId && row.suite_id !== input.suiteId) {
      throw new ApiError(404, "NOT_FOUND", "Handmatige blokkade niet gevonden voor deze suite.");
    }

    if (row.status !== "ACTIVE") {
      return { released: false, suiteId: row.suite_id, affectedDates: [] as string[] };
    }

    await acquireSuiteAdvisoryLock(tx, row.suite_id);

    await tx.$executeRaw`
      UPDATE "resource_allocations"
      SET "status" = 'RELEASED'::"AllocationStatus",
          "updated_at" = ${now}
      WHERE "id" = ${row.id}
        AND "status" = 'ACTIVE'::"AllocationStatus"
    `;

    return {
      released: true,
      suiteId: row.suite_id,
      affectedDates: enumerateLocalDatesInUtcInterval(
        row.guest_start_utc,
        row.guest_end_utc,
        row.timezone,
      ),
    };
  });

  if (txResult.released) {
    await recomputeSuiteDailyAvailability({
      suiteId: txResult.suiteId,
      localDates: txResult.affectedDates,
      now,
      client,
    });
  }

  return { allocationId: input.allocationId, released: txResult.released };
}
