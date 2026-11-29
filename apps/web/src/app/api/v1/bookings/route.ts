import { z } from "zod";
import { createBookingFromHold } from "@privesauna/booking-engine";
import { ApiError } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit, hashRateLimitSubject } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const createBookingSchema = z.object({
  holdId: z.string().min(1),
  customerName: z.string().trim().min(2).max(160),
  customerEmail: z.string().trim().email().max(254),
  customerPhone: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(1000).optional(),
  sessionToken: z.string().min(8).max(128).optional(),
});

export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "bookings-create",
      limit: 15,
      windowMs: 60_000,
    });

    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Header Idempotency-Key is verplicht voor het aanmaken van een boeking.",
      );
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = createBookingSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige boekingsgegevens.", {
        issues: parsed.error.issues,
      });
    }

    const principal = await getServerAuthPrincipal(request.headers);
    if (!principal && !parsed.data.sessionToken) {
      throw new ApiError(401, "UNAUTHORIZED", "Authenticatie of geldig sessietoken vereist.");
    }

    const actorKey = principal
      ? `user:${principal.userId}`
      : parsed.data.sessionToken
        ? `session:${hashRateLimitSubject(parsed.data.sessionToken)}`
        : null;
    if (actorKey) {
      await enforceRateLimit({
        request,
        scope: "bookings-create-actor",
        limit: 10,
        windowMs: 60_000,
        subjectKey: actorKey,
      });
    }

    const result = await createBookingFromHold({
      holdId: parsed.data.holdId,
      idempotencyKey,
      customerUserId: principal?.userId ?? null,
      sessionToken: parsed.data.sessionToken ?? null,
      requireOwnershipProof: true,
      customerName: parsed.data.customerName,
      customerEmail: parsed.data.customerEmail,
      customerPhone: parsed.data.customerPhone ?? null,
      notes: parsed.data.notes ?? null,
    });

    return result;
  }, 201);
}
