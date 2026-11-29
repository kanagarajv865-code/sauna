import { getSuiteAvailability } from "@privesauna/booking-engine";
import { prisma, type Prisma } from "@privesauna/db";
import { EUROPE_AMSTERDAM_TZ, utcToLocalDateString } from "@privesauna/shared";
import {
  CANCELLATION_POLICY_SUMMARY,
  FACILITY_OPTIONS,
  formatDepositLabel,
  formatDurationLabel,
  formatShortDutchDate,
  getFacilityLabel,
  pickPreviewSlots,
  type FacilityOption,
  type LocationSearchFilters,
  type PublicLocationCard,
  type PublicLocationDetail,
} from "./storefront-shared";

export {
  CANCELLATION_POLICY_SUMMARY,
  FACILITY_OPTIONS,
  formatDepositLabel,
  formatDurationLabel,
  formatShortDutchDate,
  getFacilityLabel,
  pickPreviewSlots,
  type FacilityOption,
  type LocationSearchFilters,
  type PublicLocationCard,
  type PublicLocationDetail,
};

function parseJsonArray<T>(raw: unknown): T[] {
  return Array.isArray(raw) ? (raw as T[]) : [];
}

export async function searchPublicLocations(
  filters: LocationSearchFilters = {},
): Promise<{
  locations: PublicLocationCard[];
  effectiveDate: string | null;
  totalCount: number;
}> {
  const effectiveDate = filters.availableToday
    ? utcToLocalDateString(new Date(), EUROPE_AMSTERDAM_TZ)
    : filters.date ?? null;

  let geoDistances: Map<string, number> | null = null;
  if (
    filters.lat !== undefined &&
    filters.lng !== undefined &&
    filters.radiusKm !== undefined
  ) {
    const radiusMeters = filters.radiusKm * 1000;
    const rows = await prisma.$queryRaw<Array<{ id: string; distance_m: number }>>`
      SELECT id,
             ST_Distance(
               geo_point,
               ST_SetSRID(ST_MakePoint(${filters.lng}, ${filters.lat}), 4326)::geography
             ) AS distance_m
      FROM locations
      WHERE status = 'ACTIVE'
        AND geo_point IS NOT NULL
        AND ST_DWithin(
          geo_point,
          ST_SetSRID(ST_MakePoint(${filters.lng}, ${filters.lat}), 4326)::geography,
          ${radiusMeters}
        )
    `;
    geoDistances = new Map(rows.map((row) => [row.id, Math.round(row.distance_m / 100) / 10]));
    if (geoDistances.size === 0) {
      return { locations: [], effectiveDate, totalCount: 0 };
    }
  }

  const where: Prisma.LocationWhereInput = {
    status: "ACTIVE",
    suites: { some: { status: "ACTIVE" } },
  };

  if (geoDistances) {
    where.id = { in: [...geoDistances.keys()] };
  }

  if (filters.city?.trim()) {
    where.city = { equals: filters.city.trim(), mode: "insensitive" };
  }

  if (filters.q?.trim()) {
    const term = filters.q.trim();
    where.OR = [
      { name: { contains: term, mode: "insensitive" } },
      { city: { contains: term, mode: "insensitive" } },
      { province: { contains: term, mode: "insensitive" } },
      { postcode: { contains: term, mode: "insensitive" } },
      { summary: { contains: term, mode: "insensitive" } },
    ];
  }

  if (filters.facilities && filters.facilities.length > 0) {
    where.facilities = { hasEvery: filters.facilities };
  }

  const rawLocations = await prisma.location.findMany({
    where,
    include: {
      suites: {
        where: { status: "ACTIVE" },
        include: {
          durationOptions: {
            where: { isActive: true },
            orderBy: { durationMins: "asc" },
          },
        },
        orderBy: { basePriceCents: "asc" },
      },
    },
  });

  const cards: PublicLocationCard[] = [];

  for (const loc of rawLocations) {
    const eligibleSuites = loc.suites.filter((suite) => {
      if (filters.guests !== undefined) {
        if (filters.guests < suite.minGuests || filters.guests > suite.maxGuests) {
          return false;
        }
      }
      if (filters.durationMins !== undefined) {
        const hasOption =
          suite.durationOptions.length > 0
            ? suite.durationOptions.some((o) => o.durationMins === filters.durationMins)
            : filters.durationMins >= suite.minDurationMins &&
              filters.durationMins <= suite.maxDurationMins;
        if (!hasOption) return false;
      }
      return true;
    });

    if (eligibleSuites.length === 0) continue;

    let minPriceCents = Number.POSITIVE_INFINITY;
    let minDurationMins = filters.durationMins ?? 120;
    let includedGuests = 2;

    for (const suite of eligibleSuites) {
      let suitePrice = suite.basePriceCents;
      let suiteDuration = suite.minDurationMins;
      let suiteIncluded = suite.includedGuests;

      if (filters.durationMins !== undefined) {
        const opt = suite.durationOptions.find((o) => o.durationMins === filters.durationMins);
        if (opt) {
          suitePrice = opt.priceCents;
          suiteDuration = opt.durationMins;
          suiteIncluded = opt.includedGuests;
        } else {
          suiteDuration = filters.durationMins;
        }
      } else if (suite.durationOptions.length > 0) {
        const cheapest = suite.durationOptions.reduce((best, cur) =>
          cur.priceCents < best.priceCents ? cur : best,
        );
        suitePrice = cheapest.priceCents;
        suiteDuration = cheapest.durationMins;
        suiteIncluded = cheapest.includedGuests;
      }

      if (suitePrice < minPriceCents) {
        minPriceCents = suitePrice;
        minDurationMins = suiteDuration;
        includedGuests = suiteIncluded;
      }
    }

    if (filters.minPriceCents !== undefined && minPriceCents < filters.minPriceCents) {
      continue;
    }
    if (filters.maxPriceCents !== undefined && minPriceCents > filters.maxPriceCents) {
      continue;
    }

    let availableSlotCount: number | null = null;
    let earliestSlotTime: string | null = null;
    let previewSlots: string[] = [];

    if (effectiveDate) {
      const checks = await Promise.all(
        eligibleSuites.map((suite) =>
          getSuiteAvailability({
            suiteId: suite.id,
            localDate: effectiveDate,
            ...(filters.durationMins !== undefined ? { durationMins: filters.durationMins } : {}),
          }),
        ),
      );
      let slots = 0;
      let earliest: string | null = null;
      const allStartTimes: string[] = [];
      for (const avail of checks) {
        if (!avail.bookable) continue;
        slots += avail.slots.length;
        for (const slot of avail.slots) {
          allStartTimes.push(slot.startLocalTime);
        }
        const first = avail.slots[0];
        if (first && (earliest === null || first.startLocalTime < earliest)) {
          earliest = first.startLocalTime;
        }
      }
      if (slots === 0) {
        continue;
      }
      availableSlotCount = slots;
      earliestSlotTime = earliest;
      previewSlots = pickPreviewSlots(allStartTimes, 4);
    }

    cards.push({
      id: loc.id,
      slug: loc.slug,
      name: loc.name,
      city: loc.city,
      province: loc.province,
      postcode: loc.postcode,
      addressLine1: loc.addressLine1,
      latitude: loc.latitude,
      longitude: loc.longitude,
      summary: loc.summary,
      coverImageUrl: loc.coverImageUrl,
      facilities: loc.facilities,
      cancellationPolicyType: loc.cancellationPolicyType,
      depositBps: loc.depositBps,
      featuredRank: loc.featuredRank,
      ratingAvg: loc.ratingAvg,
      reviewCount: loc.reviewCount,
      minPriceCents,
      minDurationMins,
      includedGuests,
      cleaningBufferMins: Math.min(...eligibleSuites.map((s) => s.cleaningBufferMins)),
      maxGuests: Math.max(...eligibleSuites.map((s) => s.maxGuests)),
      suiteCount: eligibleSuites.length,
      availableDate: effectiveDate,
      availableSlotCount,
      earliestSlotTime,
      previewSlots,
      distanceKm: geoDistances?.get(loc.id) ?? null,
    });
  }

  const sort = filters.sort ?? "recommended";
  cards.sort((a, b) => {
    if (sort === "price_asc") return a.minPriceCents - b.minPriceCents;
    if (sort === "price_desc") return b.minPriceCents - a.minPriceCents;
    if (sort === "rating") {
      if (b.ratingAvg !== a.ratingAvg) return b.ratingAvg - a.ratingAvg;
      return b.reviewCount - a.reviewCount;
    }
    const rankA = a.featuredRank ?? 9999;
    const rankB = b.featuredRank ?? 9999;
    if (rankA !== rankB) return rankA - rankB;
    return a.minPriceCents - b.minPriceCents;
  });

  return {
    locations: cards,
    effectiveDate,
    totalCount: cards.length,
  };
}

export async function getPublicLocationBySlug(
  slug: string,
): Promise<PublicLocationDetail | null> {
  const loc = await prisma.location.findFirst({
    where: { slug, status: "ACTIVE" },
    include: {
      suites: {
        where: { status: "ACTIVE" },
        include: {
          durationOptions: {
            where: { isActive: true },
            orderBy: { durationMins: "asc" },
          },
        },
        orderBy: { basePriceCents: "asc" },
      },
      addonExtras: {
        where: { isActive: true },
        orderBy: [{ sortOrder: "asc" }, { priceCents: "asc" }],
      },
      reviews: {
        where: { status: "PUBLISHED" },
        include: {
          customer: { select: { name: true, anonymizedAt: true } },
          suite: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      },
    },
  });

  if (!loc) return null;

  const minPriceCents =
    loc.suites.length > 0
      ? Math.min(
          ...loc.suites.map((s) =>
            s.durationOptions.length > 0
              ? Math.min(...s.durationOptions.map((o) => o.priceCents))
              : s.basePriceCents,
          ),
        )
      : 0;

  return {
    id: loc.id,
    slug: loc.slug,
    name: loc.name,
    city: loc.city,
    province: loc.province,
    postcode: loc.postcode,
    addressLine1: loc.addressLine1,
    latitude: loc.latitude,
    longitude: loc.longitude,
    summary: loc.summary,
    description: loc.description,
    directions: loc.directions,
    timezone: loc.timezone,
    coverImageUrl: loc.coverImageUrl,
    facilities: loc.facilities,
    cancellationPolicyType: loc.cancellationPolicyType,
    depositBps: loc.depositBps,
    featuredRank: loc.featuredRank,
    ratingAvg: loc.ratingAvg,
    reviewCount: loc.reviewCount,
    minPriceCents,
    minDurationMins:
      loc.suites.length > 0
        ? Math.min(...loc.suites.map((s) => s.durationOptions[0]?.durationMins ?? s.minDurationMins))
        : 120,
    includedGuests: loc.suites[0]?.includedGuests ?? 2,
    cleaningBufferMins:
      loc.suites.length > 0 ? Math.min(...loc.suites.map((s) => s.cleaningBufferMins)) : 0,
    maxGuests: loc.suites.length > 0 ? Math.max(...loc.suites.map((s) => s.maxGuests)) : 0,
    suiteCount: loc.suites.length,
    availableDate: null,
    availableSlotCount: null,
    earliestSlotTime: null,
    previewSlots: [],
    distanceKm: null,
    gallery: parseJsonArray<{ url: string; alt: string }>(loc.galleryJson),
    faqs: parseJsonArray<{ question: string; answer: string }>(loc.faqsJson),
    suites: loc.suites.map((s) => ({
      id: s.id,
      slug: s.slug,
      name: s.name,
      description: s.description,
      facilities: s.facilities,
      coverImageUrl: s.coverImageUrl,
      minGuests: s.minGuests,
      maxGuests: s.maxGuests,
      includedGuests: s.includedGuests,
      basePriceCents: s.basePriceCents,
      extraGuestPriceCents: s.extraGuestPriceCents,
      minDurationMins: s.minDurationMins,
      maxDurationMins: s.maxDurationMins,
      cleaningBufferMins: s.cleaningBufferMins,
      durationOptions: s.durationOptions.map((o) => ({
        durationMins: o.durationMins,
        priceCents: o.priceCents,
        includedGuests: o.includedGuests,
        extraGuestPriceCents: o.extraGuestPriceCents,
      })),
    })),
    addonExtras: loc.addonExtras.map((e) => ({
      id: e.id,
      suiteId: e.suiteId,
      name: e.name,
      description: e.description,
      priceCents: e.priceCents,
      pricingUnit: e.pricingUnit,
      category: e.category,
    })),
    reviews: loc.reviews.map((r) => ({
      id: r.id,
      ratingOverall: r.ratingOverall,
      ratingCleanliness: r.ratingCleanliness,
      ratingPrivacy: r.ratingPrivacy,
      ratingFacilities: r.ratingFacilities,
      ratingValue: r.ratingValue,
      comment: r.comment,
      partnerReply: r.partnerReply,
      partnerRepliedAt: r.partnerRepliedAt?.toISOString() ?? null,
      customerFirstName: r.customer.anonymizedAt
        ? "Geverifieerde gast"
        : r.customer.name.split(" ")[0] ?? "Gast",
      suiteName: r.suite.name,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}
