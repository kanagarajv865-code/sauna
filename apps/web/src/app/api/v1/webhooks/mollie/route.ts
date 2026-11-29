import { z } from "zod";
import { prisma } from "@privesauna/db";
import {
  createObjectStorageWriter,
  createPaymentProvider,
  reconcileProviderPayment,
} from "@privesauna/payments";
import { ApiError, parseEnv } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";
import { notifyBookingConfirmed } from "@/lib/booking-notifications";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const webhookSchema = z.object({
  id: z.string().regex(/^tr_[A-Za-z0-9_-]{1,80}$/),
});

/**
 * Mollie posts only the payment id. The status is never trusted from the request; the
 * payment is re-read from the provider. Provider failures return 5xx so Mollie retries.
 */
export async function POST(request: Request) {
  return runApiHandler(async () => {
    await enforceRateLimit({
      request,
      scope: "webhook-mollie-ip",
      limit: 120,
      windowMs: 60_000,
    });

    const form = await request.formData().catch(() => null);
    const parsed = webhookSchema.safeParse({ id: form?.get("id") ?? undefined });
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige webhook-aanvraag.");
    }

    await enforceRateLimit({
      request,
      scope: "webhook-mollie-payment",
      limit: 20,
      windowMs: 60_000,
      subjectKey: parsed.data.id,
    });

    const env = parseEnv();
    const result = await reconcileProviderPayment({
      externalPaymentId: parsed.data.id,
      provider: createPaymentProvider(env),
      storage: createObjectStorageWriter(env),
    });

    if (
      result.outcome === "BOOKING_CONFIRMED" ||
      result.outcome === "LATE_PAYMENT_REACQUIRED"
    ) {
      const payment = await prisma.payment.findUnique({
        where: { externalPaymentId: parsed.data.id },
        select: { bookingId: true },
      });
      if (payment) {
        await notifyBookingConfirmed(payment.bookingId);
      }
    }

    return { received: true, outcome: result.outcome };
  });
}
