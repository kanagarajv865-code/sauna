import { getSuiteAvailability } from "@privesauna/booking-engine";
import { prisma, type Prisma } from "@privesauna/db";
import { EUROPE_AMSTERDAM_TZ, utcToLocalDateString } from "@privesauna/shared";
import {
  CANCELLATION_POLICY_SUMMARY,
  DEFAULT_GEO_RADIUS_KM,
  FACILITY_OPTIONS,
  formatDepositLabel,
  formatDurationLabel,
  formatShortDutchDate,
  getFacilityLabel,
  isValidLocalDateString,
  matchFacilitySlugsByTerm,
  normalizeDutchPostcodeTerms,
  pickPreviewSlots,
  resolveSuiteEffectiveFacilities,
  resolveSuiteMatchingPricing,
  sortPublicLocationCards,
  type FacilityOption,
  type LocationSearchFilters,
  type PublicLocationCard,
  type PublicLocationDetail,
} from "./storefront-shared";
import { dedupeFacilities, parseFaqsJson, parseGalleryJson } from "./suite-detail";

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

export async function searchPublicLocations(
  filters: LocationSearchFilters = {},
): Promise<{
  locations: PublicLocationCard[];
  effectiveDate: string | null;
  totalCount: number;
}> {
  const effectiveDate = filters.availableToday
    ? utcToLocalDateString(new Date(), EUROPE_AMSTERDAM_TZ)
    : filters.date && isValidLocalDateString(filters.date)
      ? filters.date
      : null;

  if (
    filters.minPriceCents !== undefined &&
    filters.maxPriceCents !== undefined &&
    filters.minPriceCents > filters.maxPriceCents
  ) {
    return { locations: [], totalCount: 0, effectiveDate };
  }

  let geoDistances: Map<string, number> | null = null;
  if (filters.lat !== undefined && filters.lng !== undefined) {
    const radiusKm = filters.radiusKm ?? DEFAULT_GEO_RADIUS_KM;
    const radiusMeters = radiusKm * 1000;
    const rows = await prisma.$queryRaw<Array<{ id: string; distance_m: number }>>`
      SELECT l.id,
             ST_Distance(
               COALESCE(
                 l.geo_point,
                 ST_SetSRID(ST_MakePoint(l.longitude, l.latitude), 4326)::geography
               ),
               ST_SetSRID(ST_MakePoint(${filters.lng}, ${filters.lat}), 4326)::geography
             ) AS distance_m
      FROM locations l
      INNER JOIN partner_organizations p ON p.id = l.partner_org_id
      WHERE l.status = 'ACTIVE'
        AND p.status = 'ACTIVE'
        AND (
          (
            l.geo_point IS NOT NULL
            AND ST_DWithin(
              l.geo_point,
              ST_SetSRID(ST_MakePoint(${filters.lng}, ${filters.lat}), 4326)::geography,
              ${radiusMeters}
            )
          )
          OR (
            l.geo_point IS NULL
            AND l.latitude IS NOT NULL
            AND l.longitude IS NOT NULL
            AND ST_DWithin(
              ST_SetSRID(ST_MakePoint(l.longitude, l.latitude), 4326)::geography,
              ST_SetSRID(ST_MakePoint(${filters.lng}, ${filters.lat}), 4326)::geography,
              ${radiusMeters}
            )
          )
        )
    `;
    geoDistances = new Map(
      rows.map((row) => [row.id, Math.round(Number(row.distance_m) / 100) / 10]),
    );
    if (geoDistances.size === 0) {
      return { locations: [], effectiveDate, totalCount: 0 };
    }
  }

  const where: Prisma.LocationWhereInput = {
    status: "ACTIVE",
    partnerOrg: { status: "ACTIVE" },
    suites: { some: { status: "ACTIVE" } },
  };

  if (geoDistances) {
    where.id = { in: [...geoDistances.keys()] };
  }

  if (filters.city?.trim()) {
    where.city = { equals: filters.city.trim(), mode: "insensitive" };
  }

  const andClauses: Prisma.LocationWhereInput[] = [];

  if (filters.q?.trim()) {
    const term = filters.q.trim();
    const postcodeVariants = normalizeDutchPostcodeTerms(term);
    const matchedFacilities = matchFacilitySlugsByTerm(term);

    const orClauses: Prisma.LocationWhereInput[] = [
      { name: { contains: term, mode: "insensitive" } },
      { city: { contains: term, mode: "insensitive" } },
      { province: { contains: term, mode: "insensitive" } },
      { postcode: { contains: term, mode: "insensitive" } },
      { summary: { contains: term, mode: "insensitive" } },
      { description: { contains: term, mode: "insensitive" } },
      {
        suites: {
          some: {
            status: "ACTIVE",
            OR: [
              { name: { contains: term, mode: "insensitive" } },
              { description: { contains: term, mode: "insensitive" } },
            ],
          },
        },
      },
    ];

    for (const pc of postcodeVariants) {
      orClauses.push({ postcode: { contains: pc, mode: "insensitive" } });
    }

    if (matchedFacilities.length > 0) {
      orClauses.push({ facilities: { hasSome: matchedFacilities } });
      orClauses.push({
        suites: {
          some: {
            status: "ACTIVE",
            facilities: { hasSome: matchedFacilities },
          },
        },
      });
    }

    andClauses.push({ OR: orClauses });
  }

  const requestedFacilities =
    filters.facilities
      ?.map((f) => f.trim().toLowerCase())
      .filter(Boolean) ?? [];

  if (requestedFacilities.length > 0) {
    for (const fac of requestedFacilities) {
      andClauses.push({
        OR: [
          { facilities: { has: fac } },
          {
            suites: {
              some: {
                status: "ACTIVE",
                facilities: { has: fac },
              },
            },
          },
        ],
      });
    }
  }

  if (andClauses.length > 0) {
    where.AND = andClauses;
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
    const eligibleEntries: Array<{
      suite: (typeof loc.suites)[number];
      effectivePriceCents: number;
      matchedDurationMins: number;
      effectiveFacilities: Set<string>;
    }> = [];

    for (const suite of loc.suites) {
      const effectiveFacilities = resolveSuiteEffectiveFacilities(
        loc.facilities,
        loc.suites,
        suite,
      );

      if (
        requestedFacilities.length > 0 &&
        !requestedFacilities.every((fac) => effectiveFacilities.has(fac))
      ) {
        continue;
      }

      const priceMatch = resolveSuiteMatchingPricing(suite, {
        ...(filters.durationMins !== undefined ? { durationMins: filters.durationMins } : {}),
        ...(filters.guests !== undefined ? { guests: filters.guests } : {}),
        ...(filters.minPriceCents !== undefined ? { minPriceCents: filters.minPriceCents } : {}),
        ...(filters.maxPriceCents !== undefined ? { maxPriceCents: filters.maxPriceCents } : {}),
      });

      if (priceMatch === null) {
        continue;
      }

      eligibleEntries.push({
        suite,
        effectivePriceCents: priceMatch.priceCents,
        matchedDurationMins: priceMatch.durationMins,
        effectiveFacilities,
      });
    }

    if (eligibleEntries.length === 0) continue;

    let finalEntries = eligibleEntries;
    let availableSlotCount: number | null = null;
    let earliestSlotTime: string | null = null;
    let previewSlots: string[] = [];

    if (effectiveDate) {
      const hasPriceBound =
        filters.minPriceCents !== undefined || filters.maxPriceCents !== undefined;
      const checks = await Promise.all(
        eligibleEntries.map((entry) => {
          const durationForAvailability =
            filters.durationMins ?? (hasPriceBound ? entry.matchedDurationMins : undefined);
          return getSuiteAvailability({
            suiteId: entry.suite.id,
            localDate: effectiveDate,
            ...(durationForAvailability !== undefined
              ? { durationMins: durationForAvailability }
              : {}),
          });
        }),
      );

      const bookableEntries: typeof eligibleEntries = [];
      let slots = 0;
      let earliestUtcMs: number | null = null;
      let earliestLocal: string | null = null;
      const allStartTimes: string[] = [];

      for (let idx = 0; idx < eligibleEntries.length; idx++) {
        const entry = eligibleEntries[idx]!;
        const avail = checks[idx]!;
        if (!avail.bookable || avail.slots.length === 0) continue;
        bookableEntries.push(entry);
        slots += avail.slots.length;
        for (const slot of avail.slots) {
          allStartTimes.push(slot.startLocalTime);
        }
        const first = avail.slots[0];
        if (first) {
          const firstMs = new Date(first.startUtc).getTime();
          if (earliestUtcMs === null || firstMs < earliestUtcMs) {
            earliestUtcMs = firstMs;
            earliestLocal = first.startLocalTime;
          }
        }
      }

      if (bookableEntries.length === 0 || slots === 0) {
        continue;
      }

      finalEntries = bookableEntries;
      availableSlotCount = slots;
      earliestSlotTime = earliestLocal;
      previewSlots = pickPreviewSlots(allStartTimes, 4);
    }

    const cheapestEntry = finalEntries.reduce((best, cur) =>
      cur.effectivePriceCents < best.effectivePriceCents ||
      (cur.effectivePriceCents === best.effectivePriceCents &&
        cur.matchedDurationMins < best.matchedDurationMins)
        ? cur
        : best,
    );
    const minPriceCents = cheapestEntry.effectivePriceCents;
    const minDurationMins = cheapestEntry.matchedDurationMins;
    const matchedDurationOption = cheapestEntry.suite.durationOptions.find(
      (o) => o.durationMins === cheapestEntry.matchedDurationMins,
    );
    const includedGuests =
      matchedDurationOption?.includedGuests ?? cheapestEntry.suite.includedGuests;
    const cleaningBufferMins = Math.min(...finalEntries.map((e) => e.suite.cleaningBufferMins));
    const maxGuests = Math.max(...finalEntries.map((e) => e.suite.maxGuests));
    const combinedFacilities: string[] = [];
    const seenFacilities = new Set<string>();
    for (const entry of finalEntries) {
      for (const fac of entry.effectiveFacilities) {
        if (!seenFacilities.has(fac)) {
          seenFacilities.add(fac);
          combinedFacilities.push(fac);
        }
      }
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
      facilities: combinedFacilities,
      cancellationPolicyType: loc.cancellationPolicyType,
      depositBps: loc.depositBps,
      featuredRank: loc.featuredRank,
      ratingAvg: loc.ratingAvg,
      reviewCount: loc.reviewCount,
      minPriceCents,
      minDurationMins,
      includedGuests,
      cleaningBufferMins,
      maxGuests,
      suiteCount: finalEntries.length,
      availableDate: effectiveDate,
      availableSlotCount,
      earliestSlotTime,
      previewSlots,
      distanceKm: geoDistances?.get(loc.id) ?? null,
    });
  }

  const sortedCards = sortPublicLocationCards(cards, filters.sort ?? "recommended");

  return {
    locations: sortedCards,
    effectiveDate,
    totalCount: sortedCards.length,
  };
}

export async function getPublicLocationBySlug(
  slug: string,
): Promise<PublicLocationDetail | null> {
  const loc = await prisma.location.findFirst({
    where: { slug, status: "ACTIVE", partnerOrg: { status: "ACTIVE" } },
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

  const mergedFacilities = [
    ...new Set([
      ...loc.facilities,
      ...loc.suites.flatMap((s) => s.facilities),
    ]),
  ];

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
    facilities: dedupeFacilities(mergedFacilities),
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
    gallery: parseGalleryJson(loc.galleryJson),
    faqs: parseFaqsJson(loc.faqsJson),
    suites: loc.suites.map((s) => ({
      id: s.id,
      slug: s.slug,
      name: s.name,
      description: s.description,
      facilities: dedupeFacilities(s.facilities),
      coverImageUrl: s.coverImageUrl,
      minGuests: s.minGuests,
      maxGuests: s.maxGuests,
      includedGuests: s.includedGuests,
      basePriceCents: s.basePriceCents,
      extraGuestPriceCents: s.extraGuestPriceCents,
      minDurationMins: s.minDurationMins,
      maxDurationMins: s.maxDurationMins,
      maxAdvanceDays: s.maxAdvanceDays,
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
