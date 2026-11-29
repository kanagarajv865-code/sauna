import {
  EUROPE_AMSTERDAM_TZ,
  formatAmsterdamTime,
  localDateTimeToUtc,
  utcToLocalDateString,
} from "@privesauna/shared";

export type PartnerBadgeTone =
  | "bronze"
  | "sand"
  | "charcoal"
  | "sage"
  | "ochre"
  | "terracotta";

export interface StatusMeta {
  label: string;
  tone: PartnerBadgeTone;
}

const BOOKING_STATUS_MAP: Record<string, StatusMeta> = {
  CONFIRMED: { label: "Bevestigd", tone: "sage" },
  COMPLETED: { label: "Afgerond", tone: "sage" },
  PENDING_PAYMENT: { label: "Wacht op betaling", tone: "ochre" },
  CANCELLED_BY_CUSTOMER: { label: "Geannuleerd door gast", tone: "terracotta" },
  CANCELLED_BY_PARTNER: { label: "Geannuleerd door partner", tone: "terracotta" },
  CANCELLED_BY_ADMIN: { label: "Geannuleerd door beheer", tone: "terracotta" },
  NO_SHOW: { label: "No-show", tone: "terracotta" },
  EXPIRED: { label: "Verlopen", tone: "sand" },
  REFUNDED: { label: "Terugbetaald", tone: "bronze" },
  PARTIALLY_REFUNDED: { label: "Deels terugbetaald", tone: "bronze" },
};

const LOCATION_STATUS_MAP: Record<string, StatusMeta> = {
  ACTIVE: { label: "Live & boekbaar", tone: "sage" },
  PENDING_APPROVAL: { label: "In beoordeling", tone: "ochre" },
  DRAFT: { label: "Concept", tone: "sand" },
  PAUSED: { label: "Gepauzeerd", tone: "bronze" },
  REJECTED: { label: "Afgewezen", tone: "terracotta" },
};

const SUITE_STATUS_MAP: Record<string, StatusMeta> = {
  ACTIVE: { label: "Actief", tone: "sage" },
  MAINTENANCE: { label: "Onderhoud", tone: "ochre" },
  DRAFT: { label: "Concept", tone: "sand" },
  ARCHIVED: { label: "Gearchiveerd", tone: "sand" },
};

const PARTNER_ORG_STATUS_MAP: Record<string, StatusMeta> = {
  ACTIVE: { label: "Actieve partner", tone: "sage" },
  ONBOARDING: { label: "In aanmelding", tone: "ochre" },
  SUSPENDED: { label: "Opgeschort", tone: "terracotta" },
};

const PAYOUT_STATUS_MAP: Record<string, StatusMeta> = {
  PAID: { label: "Uitbetaald", tone: "sage" },
  APPROVED: { label: "Goedgekeurd", tone: "bronze" },
  DRAFT: { label: "In voorbereiding", tone: "sand" },
};

const ROLE_LABELS: Record<string, string> = {
  OWNER: "Eigenaar",
  MANAGER: "Manager",
  STAFF: "Medewerker",
};

const PAYOUT_SCHEDULE_LABELS: Record<string, string> = {
  WEEKLY: "Wekelijks",
  BIWEEKLY: "Tweewekelijks",
  MONTHLY: "Maandelijks",
};

const INVOICE_TYPE_LABELS: Record<string, string> = {
  CUSTOMER_BOOKING: "Klantfactuur",
  PARTNER_COMMISSION: "Commissiefactuur",
  PARTNER_SUBSCRIPTION: "Abonnementsfactuur",
  CREDIT_NOTE: "Creditnota",
};

const ADDON_CATEGORY_LABELS: Record<string, string> = {
  ROMANTIC: "Romantisch",
  MASSAGE: "Massage",
  FOOD_DRINK: "Eten & drinken",
  LINENS: "Linnen & badjassen",
  OTHER: "Overig",
};

const CANCELLATION_POLICY_LABELS: Record<string, string> = {
  FLEXIBLE: "Flexibel (48u gratis)",
  MODERATE: "Gemiddeld (72u gratis)",
  STRICT: "Strikt (7 dagen gratis)",
  CUSTOM: "Maatwerk",
};

const CALENDAR_PROVIDER_LABELS: Record<string, string> = {
  GOOGLE: "Google Calendar",
  MICROSOFT: "Microsoft 365",
  ICAL: "iCal-feed",
};

const CONFLICT_SEVERITY_MAP: Record<string, StatusMeta> = {
  CRITICAL: { label: "Kritiek", tone: "terracotta" },
  HIGH: { label: "Hoog", tone: "ochre" },
};

export function getBookingStatusMeta(status: string): StatusMeta {
  return BOOKING_STATUS_MAP[status] ?? { label: status, tone: "sand" };
}

export function getLocationStatusMeta(status: string): StatusMeta {
  return LOCATION_STATUS_MAP[status] ?? { label: status, tone: "sand" };
}

export function getSuiteStatusMeta(status: string): StatusMeta {
  return SUITE_STATUS_MAP[status] ?? { label: status, tone: "sand" };
}

export function getPartnerOrgStatusMeta(status: string): StatusMeta {
  return PARTNER_ORG_STATUS_MAP[status] ?? { label: status, tone: "sand" };
}

export function getPayoutStatusMeta(status: string): StatusMeta {
  return PAYOUT_STATUS_MAP[status] ?? { label: status, tone: "sand" };
}

export function getPartnerRoleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

export function getPayoutScheduleLabel(schedule: string): string {
  return PAYOUT_SCHEDULE_LABELS[schedule] ?? schedule;
}

export function getInvoiceTypeLabel(invoiceType: string): string {
  return INVOICE_TYPE_LABELS[invoiceType] ?? invoiceType;
}

export function getAddonCategoryLabel(category: string): string {
  return ADDON_CATEGORY_LABELS[category] ?? category;
}

export function getCancellationPolicyLabel(policy: string): string {
  return CANCELLATION_POLICY_LABELS[policy] ?? policy;
}

export function getCalendarProviderLabel(provider: string): string {
  return CALENDAR_PROVIDER_LABELS[provider] ?? provider;
}

export function getCalendarHealthMeta(
  healthStatus: string,
  displaySyncedBadge: boolean,
): StatusMeta {
  if (displaySyncedBadge) {
    return { label: "Gesynchroniseerd", tone: "sage" };
  }
  switch (healthStatus) {
    case "HEALTHY":
      return { label: "Wacht op sync", tone: "ochre" };
    case "DEGRADED":
      return { label: "Vertraagd", tone: "ochre" };
    case "STALE":
      return { label: "Verouderd", tone: "terracotta" };
    case "DISCONNECTED":
      return { label: "Ontkoppeld", tone: "terracotta" };
    default:
      return { label: healthStatus, tone: "terracotta" };
  }
}

export function getConflictSeverityMeta(severity: string): StatusMeta {
  return CONFLICT_SEVERITY_MAP[severity] ?? { label: severity, tone: "terracotta" };
}

export function formatDutchDuration(mins: number): string {
  if (!Number.isFinite(mins) || mins <= 0) return "0 min";
  const rounded = Math.round(mins);
  if (rounded < 60) return `${rounded} min`;
  const hours = Math.floor(rounded / 60);
  const rem = rounded % 60;
  if (rem === 0) return `${hours} uur`;
  if (rem === 30) return `${hours},5 uur`;
  return `${hours}u ${rem}m`;
}

export function getAmsterdamTodayIso(now: Date = new Date()): string {
  return utcToLocalDateString(now, EUROPE_AMSTERDAM_TZ);
}

/**
 * Pure calendar-day shift on a YYYY-MM-DD date without local timezone or DST drift.
 */
export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const dt = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays),
  );
  return dt.toISOString().slice(0, 10);
}

export function getCalendarDayRange(fromDate: string, numDays: number): string[] {
  const safeCount = Math.max(1, Math.min(31, Math.round(numDays)));
  return Array.from({ length: safeCount }, (_, i) => shiftIsoDate(fromDate, i));
}

export function getEventLocalDateAmsterdam(isoUtc: string): string {
  const dt = new Date(isoUtc);
  if (Number.isNaN(dt.getTime())) return isoUtc.slice(0, 10);
  return utcToLocalDateString(dt, EUROPE_AMSTERDAM_TZ);
}

export function formatAmsterdamShortTime(isoUtc: string): string {
  const dt = new Date(isoUtc);
  if (Number.isNaN(dt.getTime())) return "--:--";
  return formatAmsterdamTime(dt, EUROPE_AMSTERDAM_TZ);
}

export interface DutchDayHeader {
  isoDate: string;
  weekdayShort: string;
  dayNumber: string;
  monthShort: string;
  isToday: boolean;
  isWeekend: boolean;
}

export function formatDutchDayHeader(
  isoDate: string,
  todayIso: string = getAmsterdamTodayIso(),
): DutchDayHeader {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return {
      isoDate,
      weekdayShort: "",
      dayNumber: isoDate,
      monthShort: "",
      isToday: isoDate === todayIso,
      isWeekend: false,
    };
  }
  const middayUtc = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  const weekdayIndex = middayUtc.getUTCDay();
  const weekdayShort = new Intl.DateTimeFormat("nl-NL", {
    weekday: "short",
    timeZone: "UTC",
  })
    .format(middayUtc)
    .replace(/\.$/, "");
  const monthShort = new Intl.DateTimeFormat("nl-NL", {
    month: "short",
    timeZone: "UTC",
  })
    .format(middayUtc)
    .replace(/\.$/, "");

  return {
    isoDate,
    weekdayShort,
    dayNumber: String(Number(match[3])),
    monthShort,
    isToday: isoDate === todayIso,
    isWeekend: weekdayIndex === 0 || weekdayIndex === 6,
  };
}

function resolveAmsterdamLocalDate(isoDateOrUtc: string): string {
  if (isoDateOrUtc.includes("T")) {
    const dt = new Date(isoDateOrUtc);
    if (!Number.isNaN(dt.getTime())) {
      return utcToLocalDateString(dt, EUROPE_AMSTERDAM_TZ);
    }
  }
  return isoDateOrUtc.slice(0, 10);
}

export function formatDutchShortDate(isoDateOrUtc: string): string {
  const datePart = resolveAmsterdamLocalDate(isoDateOrUtc);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) return isoDateOrUtc;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return new Intl.DateTimeFormat("nl-NL", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

export function formatDutchDateRange(startIso: string, endIso: string): string {
  const s = resolveAmsterdamLocalDate(startIso);
  const e = resolveAmsterdamLocalDate(endIso);
  const sm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  const em = /^(\d{4})-(\d{2})-(\d{2})$/.exec(e);
  if (!sm || !em) return `${s} t/m ${e}`;
  const startDt = new Date(Date.UTC(Number(sm[1]), Number(sm[2]) - 1, Number(sm[3]), 12));
  const endDt = new Date(Date.UTC(Number(em[1]), Number(em[2]) - 1, Number(em[3]), 12));
  if (sm[1] === em[1]) {
    const startFmt = new Intl.DateTimeFormat("nl-NL", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(startDt);
    const endFmt = new Intl.DateTimeFormat("nl-NL", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(endDt);
    return `${startFmt} – ${endFmt}`;
  }
  return `${formatDutchShortDate(s)} – ${formatDutchShortDate(e)}`;
}

/**
 * Converts a `<input type="datetime-local">` value (`YYYY-MM-DDTHH:mm`) interpreted explicitly
 * in `Europe/Amsterdam` (CET/CEST with DST handling) into a UTC ISO string.
 */
export function amsterdamWallClockToUtcIso(dateTimeLocal: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/.exec(dateTimeLocal.trim());
  if (!match) return null;
  try {
    return localDateTimeToUtc(match[1]!, match[2]!, EUROPE_AMSTERDAM_TZ).toISOString();
  } catch {
    return null;
  }
}

/**
 * Extracts the absolute outbound iCal URL from the partner calendar rotation API payload.
 * Handles both `{ outboundIcalFeed: { feedPath } }` (current API) and legacy `{ feedUrl }`.
 */
export function extractOutboundIcalUrl(
  payload: {
    outboundIcalFeed?: { feedPath?: string; token?: string };
    feedUrl?: string;
  },
  origin: string,
): string | null {
  const raw = payload.outboundIcalFeed?.feedPath ?? payload.feedUrl;
  if (!raw || typeof raw !== "string") return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  const cleanOrigin = origin.replace(/\/$/, "");
  const cleanPath = raw.startsWith("/") ? raw : `/${raw}`;
  return `${cleanOrigin}${cleanPath}`;
}

/**
 * Formats a YYYY-MM-DD local date + HH:mm into a datetime-local input value (YYYY-MM-DDTHH:mm).
 */
export function toDateTimeLocalValue(isoDate: string, timeHHmm: string): string {
  return `${isoDate}T${timeHHmm}`;
}

export function computePayoutComposition(input: {
  grossCents: number;
  commissionCents: number;
  refundCents: number;
  netCents: number;
}): { netPct: number; commissionPct: number; refundPct: number } {
  const gross = Math.max(0, input.grossCents);
  if (gross <= 0) {
    return { netPct: 0, commissionPct: 0, refundPct: 0 };
  }
  const net = Math.max(0, input.netCents);
  const commission = Math.max(0, input.commissionCents);
  const refund = Math.max(0, input.refundCents);
  const totalParts = Math.max(gross, net + commission + refund);
  return {
    netPct: Math.min(100, Math.round((net / totalParts) * 100)),
    commissionPct: Math.min(100, Math.round((commission / totalParts) * 100)),
    refundPct: Math.min(100, Math.round((refund / totalParts) * 100)),
  };
}
