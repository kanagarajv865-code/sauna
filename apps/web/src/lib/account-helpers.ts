import {
  EUROPE_AMSTERDAM_TZ,
  formatAmsterdamTime,
  utcToLocalDateString,
} from "@privesauna/shared";

export type BookingBadgeTone = "sage" | "bronze" | "ochre" | "terracotta" | "sand";

export interface CustomerBookingInvoice {
  id: string;
  invoiceNumber: string;
  invoiceType: string;
  totalCents: number;
}

export interface CustomerBookingReview {
  id: string;
  ratingOverall: number;
  comment: string;
  createdAt?: string;
}

export interface CustomerBookingItem {
  id: string;
  bookingNumber: string;
  status: string;
  locationId?: string;
  locationSlug: string;
  locationName: string;
  locationCity: string;
  coverImageUrl?: string | null;
  cancellationPolicyType?: string;
  suiteId: string;
  suiteName: string;
  guestStartUtc: string;
  guestEndUtc: string;
  durationMins: number;
  guestCount: number;
  totalCents: number;
  amountPaidCents: number;
  depositDueCents?: number;
  remainingCents?: number;
  canCancel: boolean;
  canReschedule: boolean;
  canReview: boolean;
  review: CustomerBookingReview | null;
  invoices: CustomerBookingInvoice[];
  createdAt?: string;
}

export interface CustomerReferralSummary {
  code: string;
  ownerName: string;
  rewardCents: number;
  friendRewardCents: number;
  referralCount: number;
}

export interface BookingStatusMeta {
  label: string;
  tone: BookingBadgeTone;
  description: string;
}

const BOOKING_STATUS_META: Record<string, BookingStatusMeta> = {
  CONFIRMED: {
    label: "Bevestigd",
    tone: "sage",
    description: "Je privé sessie staat definitief vast.",
  },
  PENDING_PAYMENT: {
    label: "Wacht op betaling",
    tone: "ochre",
    description: "Rond je betaling af om je tijdslot definitief te bevestigen.",
  },
  COMPLETED: {
    label: "Afgerond",
    tone: "sage",
    description: "Je verblijf is afgerond.",
  },
  CANCELLED_BY_CUSTOMER: {
    label: "Geannuleerd door jou",
    tone: "sand",
    description: "Deze boeking is door jou geannuleerd.",
  },
  CANCELLED_BY_PARTNER: {
    label: "Geannuleerd door locatie",
    tone: "terracotta",
    description: "Deze boeking is door de locatie geannuleerd.",
  },
  CANCELLED_BY_ADMIN: {
    label: "Geannuleerd",
    tone: "terracotta",
    description: "Deze boeking is geannuleerd.",
  },
  EXPIRED: {
    label: "Verlopen",
    tone: "terracotta",
    description: "De reservering is verlopen voordat de betaling werd afgerond.",
  },
  REFUNDED: {
    label: "Terugbetaald",
    tone: "bronze",
    description: "Het bedrag voor deze boeking is teruggestort.",
  },
  NO_SHOW: {
    label: "Niet verschenen",
    tone: "sand",
    description: "Deze sessie is geregistreerd als niet verschenen.",
  },
};

const ACTIVE_BOOKING_STATUSES = new Set(["PENDING_PAYMENT", "CONFIRMED"]);

export function getBookingStatusMeta(status: string): BookingStatusMeta {
  return (
    BOOKING_STATUS_META[status] ?? {
      label: status,
      tone: "sand",
      description: "",
    }
  );
}

/**
 * Matches server-side cancel eligibility: only active bookings whose start time
 * is still in the future can be cancelled by the customer.
 */
export function canCancelCustomerBooking(
  status: string,
  guestStartUtc: Date | string,
  now: Date = new Date(),
): boolean {
  if (!ACTIVE_BOOKING_STATUSES.has(status)) {
    return false;
  }
  const start = typeof guestStartUtc === "string" ? new Date(guestStartUtc) : guestStartUtc;
  return Number.isFinite(start.getTime()) && start.getTime() > now.getTime();
}

/**
 * Matches `rescheduleBooking` server preconditions: only future CONFIRMED
 * bookings can be rescheduled to another available slot.
 */
export function canRescheduleCustomerBooking(
  status: string,
  guestStartUtc: Date | string,
  now: Date = new Date(),
): boolean {
  if (status !== "CONFIRMED") {
    return false;
  }
  const start = typeof guestStartUtc === "string" ? new Date(guestStartUtc) : guestStartUtc;
  return Number.isFinite(start.getTime()) && start.getTime() > now.getTime();
}

/**
 * Mirrors `/api/v1/me/delete`'s active-booking definition:
 * status in (PENDING_PAYMENT, CONFIRMED) and session end time is still in the future.
 */
export function isUpcomingBooking(
  booking: Pick<CustomerBookingItem, "status" | "guestEndUtc">,
  now: Date = new Date(),
): boolean {
  if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) {
    return false;
  }
  const end = new Date(booking.guestEndUtc);
  return Number.isFinite(end.getTime()) && end.getTime() > now.getTime();
}

/**
 * Splits customer bookings into:
 * - `upcoming`: active bookings still upcoming/ongoing, sorted soonest first
 * - `past`: completed, past, expired, cancelled or refunded bookings, sorted newest first
 */
export function partitionCustomerBookings<
  T extends Pick<CustomerBookingItem, "status" | "guestStartUtc" | "guestEndUtc">,
>(bookings: readonly T[], now: Date = new Date()): { upcoming: T[]; past: T[] } {
  const upcoming: T[] = [];
  const past: T[] = [];

  for (const booking of bookings) {
    if (isUpcomingBooking(booking, now)) {
      upcoming.push(booking);
    } else {
      past.push(booking);
    }
  }

  upcoming.sort(
    (a, b) => new Date(a.guestStartUtc).getTime() - new Date(b.guestStartUtc).getTime(),
  );
  past.sort(
    (a, b) => new Date(b.guestStartUtc).getTime() - new Date(a.guestStartUtc).getTime(),
  );

  return { upcoming, past };
}

export function getRemainingCents(totalCents: number, amountPaidCents: number): number {
  return Math.max(0, totalCents - amountPaidCents);
}

export function formatDurationDutch(durationMins: number): string {
  if (durationMins < 60) {
    return `${durationMins} min`;
  }
  const hours = Math.floor(durationMins / 60);
  const mins = durationMins % 60;
  if (mins === 0) {
    return `${hours} uur`;
  }
  if (mins === 30) {
    return `${hours},5 uur`;
  }
  return `${hours} uur ${mins} min`;
}

export function formatGuestCountDutch(guestCount: number): string {
  return guestCount === 1 ? "1 gast" : `${guestCount} gasten`;
}

export function formatBookingDateRangeAmsterdam(
  startUtc: Date | string,
  endUtc: Date | string,
): { dateLabel: string; timeRange: string } {
  const start = typeof startUtc === "string" ? new Date(startUtc) : startUtc;
  const end = typeof endUtc === "string" ? new Date(endUtc) : endUtc;

  const dateLabel = new Intl.DateTimeFormat("nl-NL", {
    timeZone: EUROPE_AMSTERDAM_TZ,
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(start);

  const timeRange = `${formatAmsterdamTime(start)} – ${formatAmsterdamTime(end)}`;
  return { dateLabel, timeRange };
}

export function getFirstName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) {
    return "gast";
  }
  return trimmed.split(/\s+/)[0] ?? trimmed;
}

export function getDefaultRescheduleDate(
  guestStartUtc: Date | string,
  now: Date = new Date(),
): string {
  const todayLocal = utcToLocalDateString(now);
  const start = typeof guestStartUtc === "string" ? new Date(guestStartUtc) : guestStartUtc;
  if (!Number.isFinite(start.getTime())) {
    return todayLocal;
  }
  const bookingLocal = utcToLocalDateString(start);
  return bookingLocal >= todayLocal ? bookingLocal : todayLocal;
}

export function buildReferralShareUrl(origin: string, code: string): string {
  const cleanOrigin = origin.replace(/\/+$/, "");
  return `${cleanOrigin}/zoeken?ref=${encodeURIComponent(code.trim().toUpperCase())}`;
}
