import { z } from "zod";
import { createBookingFromHold } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import { ApiError } from "@privesauna/shared";
import { notifyBookingConfirmed } from "@/lib/booking-notifications";
import { enforceRateLimit, hashRateLimitSubject } from "@/lib/rate-limit";
import {
  assertHoldRouteAccess,
  assertSessionOrAuth,
  extractSessionToken,
  getServerAuthPrincipal,
  runApiHandler,
} from "@/lib/rbac";

export const dynamic = "force-dynamic";

const optionalDiscountCodeSchema = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(3).max(60).optional(),
);

const createBookingSchema = z.object({
  holdId: z.string().min(1),
  customerName: z.string().trim().min(2).max(160),
  customerEmail: z.string().trim().email().max(254),
  customerPhone: z.string().trim().max(40).optional(),
  discountCode: optionalDiscountCodeSchema,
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
    const sessionToken = extractSessionToken(request, { bodyToken: parsed.data.sessionToken });
    assertSessionOrAuth(principal, sessionToken);

    const hold = await prisma.bookingHold.findUnique({
      where: { id: parsed.data.holdId },
      select: { id: true, userId: true, sessionTokenHash: true },
    });
    if (!hold) {
      throw new ApiError(404, "NOT_FOUND", "Reserveringshold niet gevonden.");
    }

    const access = assertHoldRouteAccess(principal, hold, sessionToken);

    const actorKey = principal
      ? `user:${principal.userId}`
      : sessionToken
        ? `session:${hashRateLimitSubject(sessionToken)}`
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
      sessionToken,
      allowAdminOverride: access.isAdmin,
      requireOwnershipProof: true,
      customerName: parsed.data.customerName,
      customerEmail: parsed.data.customerEmail,
      customerPhone: parsed.data.customerPhone ?? null,
      discountCode: parsed.data.discountCode ?? null,
      notes: parsed.data.notes ?? null,
    });

    if (result.booking.status === "CONFIRMED" && !result.idempotentReplay) {
      await notifyBookingConfirmed(result.booking.id).catch(() => undefined);
    }

    return result;
  }, 201);
}
