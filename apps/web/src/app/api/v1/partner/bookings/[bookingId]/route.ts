import { z } from "zod";
import { cancelBooking } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import {
  createObjectStorageWriter,
  createPaymentProvider,
  refundBookingPayment,
} from "@privesauna/payments";
import { ApiError, assertPartnerOrgAccess, parseEnv } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const partnerBookingActionSchema = z.object({
  action: z.enum(["MARK_COMPLETED", "MARK_NO_SHOW", "CANCEL_BY_PARTNER"]),
  reason: z.string().trim().max(500).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ bookingId: string }> },
) {
  return runApiHandler(async () => {
    const { bookingId } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);

    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    assertPartnerOrgAccess(principal, booking.partnerOrgId);

    const body: unknown = await request.json().catch(() => null);
    const parsed = partnerBookingActionSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige boekingsactie.", {
        issues: parsed.error.issues,
      });
    }

    const { action, reason } = parsed.data;

    if (action === "CANCEL_BY_PARTNER") {
      const cancellation = await cancelBooking({
        bookingId: booking.id,
        cancelledBy: "PARTNER",
        actorUserId: principal!.userId,
        ...(reason ? { reason } : {}),
      });

      let autoRefund = null;
      if (cancellation.refundDecision.refundableCents > 0) {
        const env = parseEnv();
        autoRefund = await refundBookingPayment({
          bookingId: booking.id,
          amountCents: cancellation.refundDecision.refundableCents,
          reason: reason ?? "Geannuleerd door partner",
          initiatedByUserId: principal!.userId,
          idempotencyKey: `partner-cancel-refund-${booking.id}`,
          provider: createPaymentProvider(env),
          storage: createObjectStorageWriter(env),
        }).catch(() => null);
      }

      return { booking: cancellation.booking, autoRefund };
    }

    if (booking.status !== "CONFIRMED") {
      throw new ApiError(
        409,
        "INVALID_STATE_TRANSITION",
        "Alleen bevestigde boekingen kunnen als afgerond of no-show worden gemarkeerd.",
      );
    }

    const nextStatus = action === "MARK_COMPLETED" ? "COMPLETED" : "NO_SHOW";

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.booking.update({
        where: { id: booking.id },
        data: { status: nextStatus },
      });

      await tx.bookingStatusHistory.create({
        data: {
          bookingId: booking.id,
          fromStatus: booking.status,
          toStatus: nextStatus,
          actorUserId: principal!.userId,
          reason: reason ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: principal!.userId,
          actorRole: principal!.platformRole,
          partnerOrgId: booking.partnerOrgId,
          action: `PARTNER_BOOKING_${nextStatus}`,
          targetType: "BOOKING",
          targetId: booking.id,
          metadataJson: { reason: reason ?? null },
        },
      });

      return row;
    });

    return {
      booking: {
        id: updated.id,
        bookingNumber: updated.bookingNumber,
        status: updated.status,
      },
    };
  });
}
