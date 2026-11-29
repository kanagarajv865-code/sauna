import { z } from "zod";
import { ApiError } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";
import { searchPublicLocations } from "@/lib/storefront";

export const dynamic = "force-dynamic";

const searchQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  city: z.string().trim().max(80).optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Datum moet formaat YYYY-MM-DD hebben.")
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
  sort: z.enum(["recommended", "price_asc", "price_desc", "rating"]).optional(),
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
      if (v.trim() !== "") raw[k] = v;
    }

    const parsed = searchQuerySchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige zoekparameters.", {
        issues: parsed.error.issues,
      });
    }

    const d = parsed.data;
    const facilities = d.facilities
      ? d.facilities
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;

    return searchPublicLocations({
      ...(d.q ? { q: d.q } : {}),
      ...(d.city ? { city: d.city } : {}),
      ...(d.date ? { date: d.date } : {}),
      ...(d.duration_mins !== undefined ? { durationMins: d.duration_mins } : {}),
      ...(d.guests !== undefined ? { guests: d.guests } : {}),
      ...(d.min_price_cents !== undefined ? { minPriceCents: d.min_price_cents } : {}),
      ...(d.max_price_cents !== undefined ? { maxPriceCents: d.max_price_cents } : {}),
      ...(facilities && facilities.length > 0 ? { facilities } : {}),
      ...(d.available_today === "true" ? { availableToday: true } : {}),
      ...(d.lat !== undefined ? { lat: d.lat } : {}),
      ...(d.lng !== undefined ? { lng: d.lng } : {}),
      ...(d.radius_km !== undefined ? { radiusKm: d.radius_km } : {}),
      ...(d.sort ? { sort: d.sort } : {}),
    });
  });
}
