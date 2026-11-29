import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@privesauna/db";
import {
  assertAuthenticated,
  sanitizeContentDispositionFilename,
  toErrorEnvelope,
} from "@privesauna/shared";
import { getServerAuthPrincipal } from "@/lib/rbac";

export const dynamic = "force-dynamic";

/**
 * GDPR Art. 15 & 20: portable JSON export of the authenticated customer's personal data.
 */
export async function GET(request: Request) {
  try {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    const [user, bookings, reviews] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: principal.userId },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          locale: true,
          marketingOptIn: true,
          createdAt: true,
          anonymizedAt: true,
        },
      }),
      prisma.booking.findMany({
        where: { customerId: principal.userId },
        select: {
          id: true,
          bookingNumber: true,
          status: true,
          customerName: true,
          customerEmail: true,
          customerPhone: true,
          guestStartUtc: true,
          guestEndUtc: true,
          guestCount: true,
          totalCents: true,
          amountPaidCents: true,
          createdAt: true,
          suite: { select: { name: true, location: { select: { name: true, city: true } } } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.review.findMany({
        where: { customerId: principal.userId },
        select: {
          id: true,
          bookingId: true,
          ratingOverall: true,
          comment: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    await prisma.auditLog.create({
      data: {
        actorUserId: principal.userId,
        actorRole: principal.platformRole,
        action: "GDPR_DATA_EXPORTED",
        targetType: "USER",
        targetId: principal.userId,
      },
    });

    const payload = {
      exportedAt: new Date().toISOString(),
      controller: "EigenSauna",
      user,
      bookings,
      reviews,
    };

    const safeUserId = sanitizeContentDispositionFilename(principal.userId, "user");

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="eigensauna-gegevens-${safeUserId}.json"`,
        "x-content-type-options": "nosniff",
        "cache-control": "no-store, max-age=0",
      },
    });
  } catch (error) {
    const requestId = crypto.randomUUID();
    const { statusCode, body } = toErrorEnvelope(error, requestId);
    return NextResponse.json(body, { status: statusCode, headers: { "x-request-id": requestId } });
  }
}
