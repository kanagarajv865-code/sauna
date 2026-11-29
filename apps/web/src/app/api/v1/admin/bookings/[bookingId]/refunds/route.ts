import { z } from "zod";
import {
  createObjectStorageWriter,
  createPaymentProvider,
  refundBookingPayment,
} from "@privesauna/payments";
import { ApiError, assertAdminAccess, parseEnv } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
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
    const principal = assertAdminAccess(await getServerAuthPrincipal(request.headers));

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
    return refundBookingPayment({
      bookingId,
      ...(parsed.data.amountCents === undefined ? {} : { amountCents: parsed.data.amountCents }),
      reason: parsed.data.reason,
      idempotencyKey: `admin:${idempotencyKey}`,
      initiatedByUserId: principal.userId,
      provider: createPaymentProvider(env),
      storage: createObjectStorageWriter(env),
    });
  }, 201);
}
