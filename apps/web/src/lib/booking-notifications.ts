import { prisma } from "@privesauna/db";
import {
  normalizeNotificationLocale,
  sendTransactionalNotification,
} from "@privesauna/notifications";
import { parseEnv } from "@privesauna/shared";
import { buildLocalizedUrl } from "@/i18n/urls";

const CANCELLED_BOOKING_STATUSES = new Set([
  "CANCELLED_BY_CUSTOMER",
  "CANCELLED_BY_PARTNER",
  "CANCELLED_BY_ADMIN",
  "REFUNDED",
]);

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
              orderBy: { createdAt: "asc" },
              include: { user: { select: { email: true, name: true, locale: true } } },
              take: 1,
            },
          },
        },
      },
    });
    if (!booking || booking.status !== "CONFIRMED") return;

    const appUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
    const guestLocale = normalizeNotificationLocale(booking.customer?.locale);
    await sendTransactionalNotification({
      idempotencyKey: `booking-confirmed-guest:${booking.id}`,
      templateKey: "BOOKING_CONFIRMED_GUEST",
      locale: guestLocale,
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
        actionUrl: buildLocalizedUrl(appUrl, guestLocale, "/account"),
      },
    });

    const partnerOwner = booking.partnerOrg.members[0]?.user ?? null;
    if (partnerOwner?.email) {
      const partnerLocale = normalizeNotificationLocale(partnerOwner.locale);
      await sendTransactionalNotification({
        idempotencyKey: `booking-confirmed-partner:${booking.id}`,
        templateKey: "BOOKING_CONFIRMED_PARTNER",
        locale: partnerLocale,
        recipientEmail: partnerOwner.email,
        recipientName: partnerOwner.name ?? booking.partnerOrg.tradeName,
        bookingId: booking.id,
        partnerOrgId: booking.partnerOrgId,
        payload: {
          bookingNumber: booking.bookingNumber,
          locationName: booking.location.name,
          suiteName: booking.suite.name,
          startUtc: booking.guestStartUtc,
          totalCents: booking.totalCents,
          actionUrl: buildLocalizedUrl(appUrl, partnerLocale, "/partner/boekingen"),
        },
      });
    }
  } catch (error) {
    console.error("[notifications] notifyBookingConfirmed failed", { bookingId, error });
  }
}

export async function notifyBookingCancelled(
  bookingId: string,
  options?: { refundCents?: number | null; reason?: string | null },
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
              orderBy: { createdAt: "asc" },
              include: { user: { select: { email: true, name: true, locale: true } } },
              take: 1,
            },
          },
        },
      },
    });
    if (!booking || !CANCELLED_BOOKING_STATUSES.has(booking.status)) return;

    const guestLocale = normalizeNotificationLocale(booking.customer?.locale);
    await sendTransactionalNotification({
      idempotencyKey: `booking-cancelled-guest:${booking.id}`,
      templateKey: "BOOKING_CANCELLED_GUEST",
      locale: guestLocale,
      recipientEmail: booking.customerEmail,
      recipientName: booking.customerName,
      bookingId: booking.id,
      partnerOrgId: booking.partnerOrgId,
      payload: {
        bookingNumber: booking.bookingNumber,
        locationName: booking.location.name,
        suiteName: booking.suite.name,
        startUtc: booking.guestStartUtc,
        ...(typeof options?.refundCents === "number"
          ? { refundCents: options.refundCents }
          : {}),
        reason: options?.reason ?? null,
      },
    });

    const partnerOwner = booking.partnerOrg.members[0]?.user ?? null;
    if (partnerOwner?.email) {
      const partnerLocale = normalizeNotificationLocale(partnerOwner.locale);
      await sendTransactionalNotification({
        idempotencyKey: `booking-cancelled-partner:${booking.id}`,
        templateKey: "BOOKING_CANCELLED_PARTNER",
        locale: partnerLocale,
        recipientEmail: partnerOwner.email,
        recipientName: partnerOwner.name ?? booking.partnerOrg.tradeName,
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
  } catch (error) {
    console.error("[notifications] notifyBookingCancelled failed", { bookingId, error });
  }
}
