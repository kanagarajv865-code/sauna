import { prisma } from "@privesauna/db";
import { sendTransactionalNotification } from "@privesauna/notifications";
import { parseEnv } from "@privesauna/shared";

/**
 * Triggers idempotent guest + partner confirmation emails for a CONFIRMED booking.
 * Never throws so payment/booking workflows are never disrupted by notification errors.
 */
export async function notifyBookingConfirmed(bookingId: string): Promise<void> {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        location: { select: { name: true, city: true } },
        suite: { select: { name: true } },
        customer: { select: { locale: true } },
        partnerOrg: {
          include: {
            members: {
              where: { role: "OWNER" },
              include: { user: { select: { email: true, name: true } } },
              take: 1,
            },
          },
        },
      },
    });
    if (!booking || booking.status !== "CONFIRMED") return;

    const appUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    await sendTransactionalNotification({
      idempotencyKey: `booking-confirmed-guest:${booking.id}`,
      templateKey: "BOOKING_CONFIRMED_GUEST",
      locale: booking.customer?.locale ?? "nl",
      recipientEmail: booking.customerEmail,
      recipientName: booking.customerName,
      bookingId: booking.id,
      partnerOrgId: booking.partnerOrgId,
      payload: {
        bookingNumber: booking.bookingNumber,
        locationName: booking.location.name,
        city: booking.location.city,
        suiteName: booking.suite.name,
        startUtc: booking.guestStartUtc,
        totalCents: booking.totalCents,
        actionUrl: `${appUrl}/nl/account`,
      },
    });

    const partnerEmail = booking.partnerOrg.members[0]?.user.email ?? null;
    if (partnerEmail) {
      await sendTransactionalNotification({
        idempotencyKey: `booking-confirmed-partner:${booking.id}`,
        templateKey: "BOOKING_CONFIRMED_PARTNER",
        locale: "nl",
        recipientEmail: partnerEmail,
        recipientName: booking.partnerOrg.members[0]?.user.name ?? booking.partnerOrg.tradeName,
        bookingId: booking.id,
        partnerOrgId: booking.partnerOrgId,
        payload: {
          bookingNumber: booking.bookingNumber,
          locationName: booking.location.name,
          suiteName: booking.suite.name,
          startUtc: booking.guestStartUtc,
          totalCents: booking.totalCents,
          actionUrl: `${appUrl}/nl/partner/boekingen`,
        },
      });
    }
  } catch {
    // Non-blocking
  }
}

export async function notifyBookingCancelled(
  bookingId: string,
  options?: { refundCents?: number; reason?: string | null },
): Promise<void> {
  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: {
        location: { select: { name: true, city: true } },
        suite: { select: { name: true } },
        customer: { select: { locale: true } },
        partnerOrg: {
          include: {
            members: {
              where: { role: "OWNER" },
              include: { user: { select: { email: true, name: true } } },
              take: 1,
            },
          },
        },
      },
    });
    if (!booking) return;

    await sendTransactionalNotification({
      idempotencyKey: `booking-cancelled-guest:${booking.id}`,
      templateKey: "BOOKING_CANCELLED_GUEST",
      locale: booking.customer?.locale ?? "nl",
      recipientEmail: booking.customerEmail,
      recipientName: booking.customerName,
      bookingId: booking.id,
      partnerOrgId: booking.partnerOrgId,
      payload: {
        bookingNumber: booking.bookingNumber,
        locationName: booking.location.name,
        suiteName: booking.suite.name,
        startUtc: booking.guestStartUtc,
        refundCents: options?.refundCents ?? 0,
        reason: options?.reason ?? null,
      },
    });

    const partnerEmail = booking.partnerOrg.members[0]?.user.email ?? null;
    if (partnerEmail) {
      await sendTransactionalNotification({
        idempotencyKey: `booking-cancelled-partner:${booking.id}`,
        templateKey: "BOOKING_CANCELLED_PARTNER",
        locale: "nl",
        recipientEmail: partnerEmail,
        recipientName: booking.partnerOrg.members[0]?.user.name ?? booking.partnerOrg.tradeName,
        bookingId: booking.id,
        partnerOrgId: booking.partnerOrgId,
        payload: {
          bookingNumber: booking.bookingNumber,
          locationName: booking.location.name,
          suiteName: booking.suite.name,
          startUtc: booking.guestStartUtc,
          reason: options?.reason ?? null,
        },
      });
    }
  } catch {
    // Non-blocking
  }
}
