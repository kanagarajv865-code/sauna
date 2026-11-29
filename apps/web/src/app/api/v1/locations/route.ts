import { z } from "zod";
import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";
import { searchPublicLocations } from "@/lib/storefront";
import {
  DEFAULT_GEO_RADIUS_KM,
  isValidLocalDateString,
  parseFacilityParam,
} from "@/lib/storefront-shared";

export const dynamic = "force-dynamic";

const searchQuerySchema = z
  .object({
    q: z.string().trim().max(120).optional(),
    city: z.string().trim().max(80).optional(),
    date: z
      .string()
      .refine(isValidLocalDateString, "Datum moet een geldige kalenderdatum (YYYY-MM-DD) zijn.")
      .optional(),
    duration_mins: z.coerce.number().int().min(30).max(1440).optional(),
    guests: z.coerce.number().int().min(1).max(24).optional(),
    min_price_cents: z.coerce.number().int().min(0).optional(),
    max_price_cents: z.coerce.number().int().min(0).optional(),
    facilities: z.string().max(400).optional(),
    available_today: z.enum(["true", "false"]).optional(),
    lat: z.coerce.number().min(-90).max(90).optional(),
    lng: z.coerce.number().min(-180).max(180).optional(),
    radius_km: z.coerce.number().min(1).max(250).optional(),
    sort: z
      .enum(["recommended", "price_asc", "price_desc", "rating", "distance"])
      .optional(),
  })
  .superRefine((data, ctx) => {
    if ((data.lat !== undefined) !== (data.lng !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [data.lat === undefined ? "lat" : "lng"],
        message: "Geef zowel breedtegraad (lat) als lengtegraad (lng) op.",
      });
    }
    if (
      data.min_price_cents !== undefined &&
      data.max_price_cents !== undefined &&
      data.min_price_cents > data.max_price_cents
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["min_price_cents"],
        message: "Minimale prijs mag niet hoger zijn dan de maximale prijs.",
      });
    }
  });

export async function GET(request: Request) {
  return runApiHandler(async () => {
    const url = new URL(request.url);
    const hasAvailabilityFanout =
      Boolean(url.searchParams.get("date")?.trim()) ||
      url.searchParams.get("available_today") === "true";

    await enforceRateLimit({
      request,
      scope: hasAvailabilityFanout ? "locations-search-availability" : "locations-search",
      limit: hasAvailabilityFanout ? 25 : 60,
      windowMs: 60_000,
    });

    const raw: Record<string, string | undefined> = {};
    for (const [k, v] of url.searchParams.entries()) {
      if (k === "facilities") continue;
      if (v.trim() !== "") raw[k] = v;
    }

    const facilityValues = url.searchParams
      .getAll("facilities")
      .map((v) => v.trim())
      .filter(Boolean);
    if (facilityValues.length > 0) {
      raw.facilities = facilityValues.join(",");
    }

    const parsed = searchQuerySchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige zoekparameters.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
    const facilities = parseFacilityParam(d.facilities);
    const hasGeo = d.lat !== undefined && d.lng !== undefined;

    return searchPublicLocations({
      ...(d.q ? { q: d.q } : {}),
      ...(d.city ? { city: d.city } : {}),
      ...(d.date ? { date: d.date } : {}),
      ...(d.duration_mins !== undefined ? { durationMins: d.duration_mins } : {}),
      ...(d.guests !== undefined ? { guests: d.guests } : {}),
      ...(d.min_price_cents !== undefined ? { minPriceCents: d.min_price_cents } : {}),
      ...(d.max_price_cents !== undefined ? { maxPriceCents: d.max_price_cents } : {}),
      ...(facilities.length > 0 ? { facilities } : {}),
      ...(d.available_today === "true" ? { availableToday: true } : {}),
      ...(hasGeo
        ? {
            lat: d.lat,
            lng: d.lng,
            radiusKm: d.radius_km ?? DEFAULT_GEO_RADIUS_KM,
          }
        : {}),
      ...(d.sort ? { sort: d.sort } : {}),
    });
  });
}
