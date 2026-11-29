import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@privesauna/db";
import {
  assertAuthenticated,
  sanitizeContentDispositionFilename,
  toErrorEnvelope,
} from "@privesauna/shared";
import { getServerAuthPrincipal } from "@/lib/rbac";
import { enforceRateLimits } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * GDPR Art. 15 & 20: portable JSON export of the authenticated customer's personal data.
 */
export async function GET(request: Request) {
  try {
    const principal = await getServerAuthPrincipal(request.headers);
    assertAuthenticated(principal);

    await enforceRateLimits([
      {
        request,
        scope: "gdpr-export-ip",
        limit: 10,
        windowMs: 15 * 60_000,
      },
      {
        request,
        scope: "gdpr-export-user",
        limit: 5,
        windowMs: 15 * 60_000,
        subjectKey: principal.userId,
      },
    ]);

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
    const responseHeaders: Record<string, string> = { "x-request-id": requestId };
    if (
      body.error.code === "RATE_LIMITED" &&
      body.error.details &&
      typeof body.error.details.headers === "object" &&
      body.error.details.headers !== null
    ) {
      const { headers: rateHeaders, ...restDetails } = body.error.details;
      for (const [k, v] of Object.entries(rateHeaders as Record<string, unknown>)) {
        if (typeof v === "string") {
          responseHeaders[k] = v;
        }
      }
      body.error.details = restDetails;
    }
    return NextResponse.json(body, { status: statusCode, headers: responseHeaders });
  }
}
