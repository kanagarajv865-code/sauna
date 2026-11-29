import { z } from "zod";
import { createBookingHold, resolveBookingPolicy } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import { ApiError, parseEnv } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const createHoldSchema = z.object({
  suiteId: z.string().min(1),
  guestStartUtc: z.string().datetime({ offset: true }),
  guestEndUtc: z.string().datetime({ offset: true }),
  guestCount: z.number().int().min(1).max(24),
  addonIds: z.array(z.string().min(1)).max(20).optional(),
  sessionToken: z.string().min(8).max(128).optional(),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "holds-create",
      limit: 40,
      windowMs: 60_000,
    });

    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Header Idempotency-Key is verplicht voor het reserveren van een tijdslot.",
      );
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = createHoldSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige reserveringsaanvraag.", {
        issues: parsed.error.issues,
      });
    }

    const principal = await getServerAuthPrincipal(request.headers);
    const env = parseEnv();

    let extrasCents = 0;
    const uniqueAddonIds = [...new Set(parsed.data.addonIds ?? [])];
    if (uniqueAddonIds.length > 0) {
      const suite = await prisma.suite.findUnique({
        where: { id: parsed.data.suiteId },
        select: { id: true, locationId: true },
      });
      if (!suite) {
        throw new ApiError(404, "NOT_FOUND", "Suite niet gevonden.");
      }
      const addons = await prisma.addonExtra.findMany({
        where: {
          id: { in: uniqueAddonIds },
          locationId: suite.locationId,
          isActive: true,
          OR: [{ suiteId: null }, { suiteId: suite.id }],
        },
      });
      if (addons.length !== uniqueAddonIds.length) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "Een of meer gekozen extra's zijn niet beschikbaar voor deze suite.",
        );
      }
      for (const addon of addons) {
        extrasCents +=
          addon.pricingUnit === "PER_GUEST"
            ? addon.priceCents * parsed.data.guestCount
            : addon.priceCents;
      }
    }

    const hold = await createBookingHold({
      suiteId: parsed.data.suiteId,
      guestStartUtc: new Date(parsed.data.guestStartUtc),
      guestEndUtc: new Date(parsed.data.guestEndUtc),
      guestCount: parsed.data.guestCount,
      extrasCents,
      idempotencyKey,
      userId: principal?.userId ?? null,
      sessionToken: parsed.data.sessionToken ?? null,
      policy: resolveBookingPolicy(env),
      redisUrl: env.REDIS_URL,
    });

    return { hold };
  }, 201);
}
