import { z } from "zod";
import {
  createObjectStorageWriter,
  createPaymentProvider,
  reconcileProviderPayment,
} from "@privesauna/payments";
import { ApiError, parseEnv } from "@privesauna/shared";
import { runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const webhookSchema = z.object({
  id: z.string().regex(/^tr_[A-Za-z0-9_]{1,80}$/),
});

/**
 * Mollie posts only the payment id. The status is never trusted from the request; the
 * payment is re-read from the provider. Provider failures return 5xx so Mollie retries.
 */
export async function POST(request: Request) {
  return runApiHandler(async () => {
    const form = await request.formData().catch(() => null);
    const parsed = webhookSchema.safeParse({ id: form?.get("id") ?? undefined });
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige webhook-aanvraag.");
    }

    const env = parseEnv();
    const result = await reconcileProviderPayment({
      externalPaymentId: parsed.data.id,
      provider: createPaymentProvider(env),
      storage: createObjectStorageWriter(env),
    });
    return { received: true, outcome: result.outcome };
  });
}
