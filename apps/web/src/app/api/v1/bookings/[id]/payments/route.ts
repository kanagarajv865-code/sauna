import crypto from "node:crypto";
import { z } from "zod";
import { prisma } from "@privesauna/db";
import {
  createBookingCheckout,
  createObjectStorageWriter,
  createPaymentProvider,
} from "@privesauna/payments";
import {
  ApiError,
  canAccessPartnerOrg,
  isAdminRole,
  parseEnv,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const checkoutSchema = z.object({
  sessionToken: z.string().min(8).max(128).optional(),
});

function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return runApiHandler(async () => {
    const { id } = await context.params;
    const idempotencyKey = request.headers.get("idempotency-key")?.trim();
    if (!idempotencyKey) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Header Idempotency-Key is verplicht voor een betaling.",
      );
    }

    const body: unknown = await request.json().catch(() => ({}));
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(400, "VALIDATION_ERROR", "Ongeldige betaalaanvraag.", {
        issues: parsed.error.issues,
      });
    }

    const principal = await getServerAuthPrincipal(request.headers);
    const booking = await prisma.booking.findUnique({
      where: { id },
      include: { suite: { include: { location: true } }, hold: true },
    });
    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    const isOwner = principal !== null && booking.customerId === principal.userId;
    const isStaff =
      principal !== null &&
      (canAccessPartnerOrg(principal, booking.suite.location.partnerOrgId) ||
        isAdminRole(principal.platformRole));
    const guestTokenHash = booking.hold?.sessionTokenHash ?? null;
    const isGuest =
      guestTokenHash !== null &&
      parsed.data.sessionToken !== undefined &&
      hashSessionToken(parsed.data.sessionToken) === guestTokenHash;
    if (!isOwner && !isStaff && !isGuest) {
      throw new ApiError(403, "FORBIDDEN", "Geen toegang tot betaling van deze boeking.");
    }

    const env = parseEnv();
    const appUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const result = await createBookingCheckout({
      bookingId: id,
      idempotencyKey,
      redirectUrl: `${appUrl}/boekingen/${id}`,
      webhookUrl: env.MOLLIE_WEBHOOK_URL ?? null,
      provider: createPaymentProvider(env),
      storage: createObjectStorageWriter(env),
    });

    return {
      payment: {
        id: result.paymentId,
        type: result.paymentType,
        amountCents: result.amountCents,
        checkoutUrl: result.checkoutUrl,
        reused: result.reused,
      },
    };
  }, 201);
}
