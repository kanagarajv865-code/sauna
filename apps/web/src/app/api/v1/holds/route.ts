import { z } from "zod";
import { createBookingHold, resolveBookingPolicy } from "@privesauna/booking-engine";
import { ApiError, parseEnv } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const createHoldSchema = z.object({
  suiteId: z.string().min(1),
  guestStartUtc: z.string().datetime({ offset: true }),
  guestEndUtc: z.string().datetime({ offset: true }),
  guestCount: z.number().int().min(1).max(24),
  sessionToken: z.string().min(8).max(128).optional(),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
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

    const hold = await createBookingHold({
      suiteId: parsed.data.suiteId,
      guestStartUtc: new Date(parsed.data.guestStartUtc),
      guestEndUtc: new Date(parsed.data.guestEndUtc),
      guestCount: parsed.data.guestCount,
      idempotencyKey,
      userId: principal?.userId ?? null,
      sessionToken: parsed.data.sessionToken ?? null,
      policy: resolveBookingPolicy(env),
      redisUrl: env.REDIS_URL,
    });

    return { hold };
  }, 201);
}
