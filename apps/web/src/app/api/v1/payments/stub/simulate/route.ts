import crypto from "node:crypto";
import { z } from "zod";
import { prisma } from "@privesauna/db";
import {
  createObjectStorageWriter,
  getSharedStubProvider,
  reconcileProviderPayment,
} from "@privesauna/payments";
import { ApiError, canAccessPartnerOrg, isAdminRole, parseEnv } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { notifyBookingConfirmed } from "@/lib/booking-notifications";

export const dynamic = "force-dynamic";

const simulateSchema = z.object({
  externalPaymentId: z.string().min(4).max(100),
  outcome: z.enum(["paid", "failed", "canceled", "expired"]),
  method: z.enum(["ideal", "bancontact", "creditcard"]).optional(),
  sessionToken: z.string().min(8).max(128).optional(),
});

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Local sandbox-only payment completion simulator. Strictly disabled whenever
 * PAYMENTS_PROVIDER !== "stub" so it can never be invoked in real/Mollie mode.
 */
export async function POST(request: Request) {
  return runApiHandler(async () => {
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

    const payment = await prisma.payment.findUnique({
      where: { externalPaymentId: parsed.data.externalPaymentId },
      include: {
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

    const principal = await getServerAuthPrincipal(request.headers);
    const isOwner = principal !== null && payment.booking.customerId === principal.userId;
    const isStaff =
      principal !== null &&
      (canAccessPartnerOrg(principal, payment.booking.suite.location.partnerOrgId) ||
        isAdminRole(principal.platformRole));
    const guestHash = payment.booking.hold?.sessionTokenHash ?? null;
    const isGuest =
      guestHash !== null &&
      parsed.data.sessionToken !== undefined &&
      hashSessionToken(parsed.data.sessionToken) === guestHash;

    if (!isOwner && !isStaff && !isGuest) {
      throw new ApiError(403, "FORBIDDEN", "Geen toegang tot deze sandbox-betaling.");
    }

    const stub = getSharedStubProvider();
    const statusMap = {
      OPEN: "open",
      PENDING: "pending",
      PAID: "paid",
      FAILED: "failed",
      CANCELED: "canceled",
      EXPIRED: "expired",
    } as const;
    stub.hydratePayment({
      id: payment.externalPaymentId,
      status: statusMap[payment.status],
      amountCents: payment.amountCents,
      method: payment.method,
      checkoutUrl: payment.checkoutUrl,
      expiresAt: payment.expiresAt,
      paidAt: payment.paidAt,
      metadata: { bookingId: payment.bookingId },
    });
    stub.setPaymentStatus(parsed.data.externalPaymentId, parsed.data.outcome, {
      ...(parsed.data.method ? { method: parsed.data.method } : {}),
    });

    const reconciled = await reconcileProviderPayment({
      externalPaymentId: parsed.data.externalPaymentId,
      provider: stub,
      storage: createObjectStorageWriter(env),
    });

    if (parsed.data.outcome === "paid") {
      await notifyBookingConfirmed(payment.bookingId);
    }

    return {
      simulated: true,
      bookingId: payment.bookingId,
      reconciled,
    };
  });
}
