import { z } from "zod";
import { verifySessionTokenHash } from "@privesauna/booking-engine";
import { prisma } from "@privesauna/db";
import {
  createBookingCheckout,
  createObjectStorageWriter,
  createPaymentProvider,
} from "@privesauna/payments";
import {
  ADMIN_MODERATION_ROLES,
  ApiError,
  canAccessPartnerOrg,
  hasAdminPermission,
  parseEnv,
} from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimits } from "@/lib/rate-limit";
import { buildLocalizedUrl, parseLocaleCookieHeader } from "@/i18n/urls";

export const dynamic = "force-dynamic";

const checkoutSchema = z.object({
  sessionToken: z.string().min(8).max(128).optional(),
  locale: z.enum(["nl", "en", "de"]).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return runApiHandler(async () => {
    const { id } = await context.params;
    await enforceRateLimits([
      {
        request,
        scope: "booking-payments-ip",
        limit: 10,
        windowMs: 60_000,
      },
      {
        request,
        scope: "booking-payments-booking",
        limit: 6,
        windowMs: 60_000,
        subjectKey: id,
      },
    ]);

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
    const sessionToken =
      parsed.data.sessionToken ??
      request.headers.get("x-session-token")?.trim() ??
      null;
    if (!principal && !sessionToken) {
      throw new ApiError(401, "UNAUTHORIZED", "Authenticatie of geldig sessietoken vereist.");
    }

    const booking = await prisma.booking.findUnique({
      where: { id },
      include: {
        suite: { include: { location: true } },
        hold: true,
        customer: { select: { locale: true } },
      },
    });
    if (!booking) {
      throw new ApiError(404, "NOT_FOUND", "Boeking niet gevonden.");
    }

    const isOwner = principal !== null && booking.customerId === principal.userId;
    const isStaff =
      principal !== null &&
      ((canAccessPartnerOrg(principal, booking.partnerOrgId) &&
        canAccessPartnerOrg(principal, booking.suite.location.partnerOrgId)) ||
        hasAdminPermission(principal, ADMIN_MODERATION_ROLES));
    const isGuest =
      booking.customerId === null &&
      verifySessionTokenHash(sessionToken, booking.hold?.sessionTokenHash);
    if (!isOwner && !isStaff && !isGuest) {
      throw new ApiError(403, "FORBIDDEN", "Geen toegang tot betaling van deze boeking.");
    }

    const env = parseEnv();
    const appUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const activeLocale =
      parsed.data.locale ??
      parseLocaleCookieHeader(request.headers.get("cookie")) ??
      booking.customer?.locale ??
      "nl";
    const result = await createBookingCheckout({
      bookingId: id,
      idempotencyKey,
      redirectUrl: buildLocalizedUrl(appUrl, activeLocale, `/boekingen/${id}`),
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
