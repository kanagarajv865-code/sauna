import { z } from "zod";
import { prisma } from "@privesauna/db";
import {
  createObjectStorageWriter,
  createPaymentProvider,
  refundBookingPayment,
} from "@privesauna/payments";
import { ADMIN_REFUND_ROLES, ApiError, parseEnv } from "@privesauna/shared";
import { assertAdminRouteAccess, getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const refundSchema = z.object({
  amountCents: z.number().int().positive().optional(),
  reason: z.string().trim().min(3).max(500),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ bookingId: string }> },
) {
  return runApiHandler(async () => {
    const { bookingId } = await context.params;
    const principal = assertAdminRouteAccess(
      await getServerAuthPrincipal(request.headers),
      ADMIN_REFUND_ROLES,
      { sensitive: true },
    );

    await enforceRateLimit({
      request,
      scope: "admin-refunds-post",
      limit: 20,
      windowMs: 60_000,
      subjectKey: principal.userId,
    });

    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ApiError(400, "VALIDATION_ERROR", "Header Idempotency-Key is verplicht voor een terugbetaling.");
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = refundSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige terugbetalingsaanvraag.", {
        issues: parsed.error.issues,
      });
    }

    const env = parseEnv();
    const result = await refundBookingPayment({
      bookingId,
      ...(parsed.data.amountCents === undefined ? {} : { amountCents: parsed.data.amountCents }),
      reason: parsed.data.reason,
      idempotencyKey: `admin:${idempotencyKey}`,
      initiatedByUserId: principal.userId,
      provider: createPaymentProvider(env),
      storage: createObjectStorageWriter(env),
    });

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      select: { partnerOrgId: true },
    });

    await prisma.auditLog.create({
      data: {
        actorUserId: principal.userId,
        actorRole: principal.platformRole,
        partnerOrgId: booking?.partnerOrgId ?? null,
        action: "admin.booking.refund",
        targetType: "booking",
        targetId: bookingId,
        metadataJson: {
          refundedCents: result.refundedCents,
          bookingStatus: result.bookingStatus,
          reason: parsed.data.reason,
          refundIds: result.refunds.map((r) => r.refundId),
        },
      },
    });

    return result;
  }, 201);
}
