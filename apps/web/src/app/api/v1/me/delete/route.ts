import crypto from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { prisma } from "@privesauna/db";
import { ApiError, assertAuthenticated } from "@privesauna/shared";
import { getServerAuthPrincipal, runApiHandler } from "@/lib/rbac";
import { enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const deleteSchema = z.object({
  confirmPhrase: z.literal("VERWIJDER MIJN ACCOUNT"),
});

/**
 * GDPR Art. 17: anonymizes personal data and revokes sessions/credentials while
 * retaining legally required Dutch fiscal booking/invoice ledger rows without PII.
 */
export async function POST(request: Request) {
  return runApiHandler(async () => {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    await enforceRateLimits([
      {
        request,
        scope: "gdpr-delete-ip",
        limit: 10,
        windowMs: 60 * 60_000,
      },
      {
        request,
        scope: "gdpr-delete-user",
        limit: 5,
        windowMs: 60 * 60_000,
        subjectKey: principal.userId,
      },
    ]);

    const body: unknown = await request.json().catch(() => null);
    const parsed = deleteSchema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        'Typ exact "VERWIJDER MIJN ACCOUNT" om te bevestigen.',
      );
    }

    const activeBookingCount = await prisma.booking.count({
      where: {
        customerId: principal.userId,
        status: { in: ["PENDING_PAYMENT", "CONFIRMED"] },
        guestEndUtc: { gt: new Date() },
      },
    });
    if (activeBookingCount > 0) {
      throw new ApiError(
        409,
        "CONFLICT",
        "Annuleer of rond eerst je aankomende boekingen af voordat je je account verwijdert.",
        { activeBookingCount },
      );
    }

    const now = new Date();
    const anonSlug = crypto.randomBytes(8).toString("hex");
    const anonymizedEmail = `anon-${anonSlug}@deleted.eigensauna.invalid`;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: principal.userId },
        data: {
          name: "Verwijderd account",
          email: anonymizedEmail,
          phone: null,
          image: null,
          marketingOptIn: false,
          anonymizedAt: now,
        },
      });

      const userBookings = await tx.booking.findMany({
        where: { customerId: principal.userId },
        select: { id: true, customerEmail: true },
      });
      const bookingIds = userBookings.map((b) => b.id);
      const guestEmails = Array.from(
        new Set([
          principal.email.trim().toLowerCase(),
          ...userBookings.map((b) => b.customerEmail.trim().toLowerCase()),
        ]),
      );

      await tx.booking.updateMany({
        where: { customerId: principal.userId },
        data: {
          customerName: "Geanonimiseerde gast",
          customerEmail: anonymizedEmail,
          customerPhone: null,
        },
      });

      const notificationScope = {
        OR: [
          { recipientEmail: { equals: principal.email.trim(), mode: "insensitive" as const } },
          ...(bookingIds.length > 0
            ? [{ bookingId: { in: bookingIds }, recipientEmail: { in: guestEmails } }]
            : []),
        ],
      };
      await tx.notificationLog.updateMany({
        where: { ...notificationScope, status: "PENDING" },
        data: {
          status: "SUPPRESSED",
          lastError: "Suppressed after GDPR account anonymization",
        },
      });
      await tx.notificationLog.updateMany({
        where: notificationScope,
        data: {
          recipientEmail: anonymizedEmail,
          recipientName: null,
          textBody: "[Geanonimiseerd conform AVG Art. 17]",
          htmlBody: "<p>[Geanonimiseerd conform AVG Art. 17]</p>",
        },
      });

      await tx.session.deleteMany({ where: { userId: principal.userId } });
      await tx.account.deleteMany({ where: { userId: principal.userId } });

      await tx.auditLog.create({
        data: {
          actorUserId: principal.userId,
          actorRole: principal.platformRole,
          action: "GDPR_ACCOUNT_ANONYMIZED",
          targetType: "USER",
          targetId: principal.userId,
          metadataJson: { anonymizedAt: now.toISOString() },
        },
      });
    });

    const cookieStore = await cookies();
    for (const cookieName of [
      "better-auth.session_token",
      "__Secure-better-auth.session_token",
      "better-auth.session_data",
      "__Secure-better-auth.session_data",
      "better-auth.dont_remember",
      "__Secure-better-auth.dont_remember",
    ]) {
      cookieStore.delete(cookieName);
    }

    return { anonymized: true, anonymizedAt: now.toISOString() };
  });
}
