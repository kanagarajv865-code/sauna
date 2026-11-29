import { z } from "zod";
import { verifySessionTokenHash } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import {
  createObjectStorageWriter,
  getSharedStubProvider,
  reconcileProviderPayment,
} from "@privesauna/payments";
import {
  ADMIN_MODERATION_ROLES,
  ApiError,
  canAccessPartnerOrg,
  hasAdminPermission,
  parseEnv,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { notifyBookingConfirmed } from "@/lib/booking-notifications";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const simulateSchema = z.object({
  externalPaymentId: z.string().min(4).max(100),
  outcome: z.enum(["paid", "failed", "canceled", "expired"]),
  method: z.enum(["ideal", "bancontact", "creditcard"]).optional(),
  sessionToken: z.string().min(8).max(128).optional(),
});

const TARGET_LOCAL_STATUS = {
  paid: "PAID",
  failed: "FAILED",
  canceled: "CANCELED",
  expired: "EXPIRED",
} as const;

const PROVIDER_PAYMENT_STATUS = {
  OPEN: "open",
  PENDING: "pending",
  PAID: "paid",
  FAILED: "failed",
  CANCELED: "canceled",
  EXPIRED: "expired",
} as const;

const PROVIDER_REFUND_STATUS = {
  PENDING: "pending",
  REFUNDED: "refunded",
  FAILED: "failed",
} as const;

const TERMINAL_LOCAL_STATUSES = new Set(["PAID", "FAILED", "CANCELED", "EXPIRED"]);
/**
 * Local sandbox-only payment completion simulator. Strictly disabled whenever
 * PAYMENTS_PROVIDER !== "stub" so it can never be invoked in real/Mollie mode.
 */
export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "payments-stub-simulate",
      limit: 20,
      windowMs: 60_000,
    });

    const env = parseEnv();
    if (env.PAYMENTS_PROVIDER !== "stub") {
      throw new ApiError(404, "NOT_FOUND", "Sandbox-simulator is alleen beschikbaar in stub-modus.");
    }

    const body: unknown = await request.json().catch(() => null);
    const parsed = simulateSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige sandbox-simulatieaanvraag.", {
        issues: parsed.error.issues,
      });
    }

    const principal = await getServerAuthPrincipal(request.headers);
    const sessionToken =
      parsed.data.sessionToken ??
      request.headers.get("x-session-token")?.trim() ??
      null;
    if (!principal && !sessionToken) {
      throw new ApiError(401, "UNAUTHORIZED", "Authenticatie of geldig sessietoken vereist.");
    }

    const payment = await prisma.payment.findUnique({
      where: { externalPaymentId: parsed.data.externalPaymentId },
      include: {
        refunds: true,
        booking: {
          include: {
            suite: { include: { location: true } },
            hold: { select: { sessionTokenHash: true } },
          },
        },
      },
    });
    if (!payment || payment.provider !== "stub") {
      throw new ApiError(404, "NOT_FOUND", "Sandbox-betaling niet gevonden.");
    }

    const isOwner = principal !== null && payment.booking.customerId === principal.userId;
    const isStaff =
      principal !== null &&
      ((canAccessPartnerOrg(principal, payment.booking.partnerOrgId) &&
        canAccessPartnerOrg(principal, payment.booking.suite.location.partnerOrgId)) ||
        hasAdminPermission(principal, ADMIN_MODERATION_ROLES));
    const isGuest =
      payment.booking.customerId === null &&
      verifySessionTokenHash(sessionToken, payment.booking.hold?.sessionTokenHash);

    if (!isOwner && !isStaff && !isGuest) {
      throw new ApiError(403, "FORBIDDEN", "Geen toegang tot deze sandbox-betaling.");
    }

    const targetStatus = TARGET_LOCAL_STATUS[parsed.data.outcome];
    if (TERMINAL_LOCAL_STATUSES.has(payment.status) && payment.status !== targetStatus) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Deze sandbox-betaling heeft al een definitieve status en kan niet opnieuw worden gewijzigd.",
        { currentStatus: payment.status, requestedStatus: targetStatus },
      );
    }

    const stub = getSharedStubProvider();
    stub.hydratePayment({
      id: payment.externalPaymentId,
      status: PROVIDER_PAYMENT_STATUS[payment.status],
      amountCents: payment.amountCents,
      method: payment.method,
      checkoutUrl: payment.checkoutUrl,
      expiresAt: payment.expiresAt,
      paidAt: payment.paidAt,
      idempotencyKey: payment.idempotencyKey,
      metadata: { bookingId: payment.bookingId, paymentType: payment.paymentType },
      refunds: payment.refunds
        .filter((r): r is typeof r & { externalRefundId: string } => r.externalRefundId !== null)
        .map((r) => ({
          id: r.externalRefundId,
          status: PROVIDER_REFUND_STATUS[r.status],
          amountCents: r.amountCents,
          idempotencyKey: r.idempotencyKey,
        })),
    });
    stub.setPaymentStatus(parsed.data.externalPaymentId, parsed.data.outcome, {
      ...(parsed.data.method ? { method: parsed.data.method } : {}),
    });

    const reconciled = await reconcileProviderPayment({
      externalPaymentId: parsed.data.externalPaymentId,
      provider: stub,
      storage: createObjectStorageWriter(env),
    });

    if (
      reconciled.outcome === "BOOKING_CONFIRMED" ||
      reconciled.outcome === "LATE_PAYMENT_REACQUIRED"
    ) {
      await notifyBookingConfirmed(payment.bookingId);
    }

    return {
      simulated: true,
      bookingId: payment.bookingId,
      reconciled,
    };
  });
}
