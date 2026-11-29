import { z } from "zod";
import { cancelBooking } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import {
  createObjectStorageWriter,
  createPaymentProvider,
  refundBookingPayment,
} from "@privesauna/payments";
import {
  ADMIN_MODERATION_ROLES,
  ApiError,
  assertAdminAccess,
  assertAuthenticated,
  canAccessPartnerOrg,
  hasAdminPermission,
  isAdminMfaRequired,
  parseEnv,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { notifyBookingCancelled } from "@/lib/booking-notifications";
import { enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const cancelSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return runApiHandler(async () => {
    const { id } = await context.params;
    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    await enforceRateLimits([
      {
        request,
        scope: "booking-cancel-ip",
        limit: 10,
        windowMs: 60_000,
      },
      {
        request,
        scope: "booking-cancel-user",
        limit: 10,
        windowMs: 60_000,
        subjectKey: principal.userId,
      },
    ]);

    const body: unknown = await request.json().catch(() => ({}));
    const parsed = cancelSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige annuleringsaanvraag.", {
        issues: parsed.error.issues,
      });
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: { suite: { include: { location: true } } },
    });

    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    const partnerOrgId = booking.suite.location.partnerOrgId;
    let cancelledBy: "CUSTOMER" | "PARTNER" | "ADMIN";
    if (booking.customerId === principal.userId) {
      cancelledBy = "CUSTOMER";
    } else if (
      canAccessPartnerOrg(principal, booking.partnerOrgId) &&
      canAccessPartnerOrg(principal, partnerOrgId)
    ) {
      cancelledBy = "PARTNER";
    } else if (hasAdminPermission(principal, ADMIN_MODERATION_ROLES)) {
      assertAdminAccess(principal, {
        allowedRoles: ADMIN_MODERATION_ROLES,
        requireMfa: isAdminMfaRequired(),
      });
      cancelledBy = "ADMIN";
    } else {
      throw new ApiError(403, "FORBIDDEN", "Je mag deze boeking niet annuleren.");
    }

    const cancellation = await cancelBooking({
      bookingId: id,
      cancelledBy,
      actorUserId: principal.userId,
      partnerOrgId: cancelledBy === "PARTNER" ? partnerOrgId : null,
      reason: parsed.data.reason ?? null,
    });

    const paid = await prisma.booking.findUniqueOrThrow({
      where: { id },
      select: { amountPaidCents: true },
    });
    const refundCents = Math.min(
      cancellation.refundDecision.refundableCents,
      paid.amountPaidCents,
    );
    if (refundCents <= 0) {
      await notifyBookingCancelled(id, { refundCents: 0, reason: parsed.data.reason ?? null });
      return { ...cancellation, refund: null, refundPending: false };
    }

    const env = parseEnv();
    try {
      const refund = await refundBookingPayment({
        bookingId: id,
        amountCents: refundCents,
        reason: `Annulering door ${cancelledBy.toLowerCase()}`,
        idempotencyKey: `cancel:${id}`,
        initiatedByUserId: principal.userId,
        provider: createPaymentProvider(env),
        storage: createObjectStorageWriter(env),
      });
      await notifyBookingCancelled(id, {
        refundCents: refund.refundedCents,
        reason: parsed.data.reason ?? null,
      });
      return {
        ...cancellation,
        booking: { ...cancellation.booking, status: refund.bookingStatus },
        refund,
        refundPending: false,
      };
    } catch (error) {
      await notifyBookingCancelled(id, { reason: parsed.data.reason ?? null });
      if (!(error instanceof ApiError)) {
        throw error;
      }
      return { ...cancellation, refund: null, refundPending: true };
    }
  });
}
