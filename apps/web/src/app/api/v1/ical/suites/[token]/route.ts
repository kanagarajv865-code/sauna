import { NextResponse } from "next/server";
import {
  generateOutboundIcalFeed,
  hashOpaqueToken,
} from "@privesauna/calendar-sync";
import { prisma } from "@privesauna/db";
import { sanitizeContentDispositionFilename } from "@privesauna/shared";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  const { token: rawParam } = await context.params;
  const rawToken = rawParam.replace(/\.ics$/i, "").trim();
  if (!rawToken || rawToken.length < 16) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const tokenHash = hashOpaqueToken(rawToken);
  const suite = await prisma.suite.findUnique({
    where: { outboundIcalTokenHash: tokenHash },
    include: { location: true },
  });

  if (!suite) {
    return new NextResponse("Not Found", { status: 404 });
  }

  const windowStart = new Date(Date.now() - 24 * 60 * 60_000);
  const bookings = await prisma.booking.findMany({
    where: {
      suiteId: suite.id,
      status: "CONFIRMED",
      guestEndUtc: { gte: windowStart },
    },
    orderBy: { guestStartUtc: "asc" },
    take: 500,
    select: {
      id: true,
      bookingNumber: true,
      customerName: true,
      guestCount: true,
      guestStartUtc: true,
      guestEndUtc: true,
      updatedAt: true,
    },
  });

  const ics = generateOutboundIcalFeed({
    suiteName: suite.name,
    locationName: suite.location.name,
    bookings,
  });

  const safeSlug = sanitizeContentDispositionFilename(suite.slug, "suite");

  return new NextResponse(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="eigensauna-${safeSlug}.ics"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
    },
  });
}
