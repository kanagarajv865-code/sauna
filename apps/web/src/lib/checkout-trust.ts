import { type AppLocale } from "@/i18n/routing";

export type CancellationPolicyKey = "FLEXIBLE" | "MODERATE" | "STRICT" | "CUSTOM";
export type RefundTier = "FULL" | "PARTIAL" | "NONE";
export type MilestoneStatus = "active" | "upcoming" | "passed";

export interface CancellationPolicyRule {
  type: CancellationPolicyKey;
  freeCancelHoursBefore: number;
  partialCancelHoursBefore: number;
  partialRefundPercent: number;
}

export interface CancellationMilestone {
  tier: RefundTier;
  refundPercent: number;
  cutoffUtc: Date | null;
  cutoffLabel: string | null;
  status: MilestoneStatus;
}

export interface CancellationTimeline {
  policy: CancellationPolicyRule;
  currentTier: RefundTier;
  hoursUntilStart: number;
  freeUntilUtc: Date;
  partialUntilUtc: Date;
  freeUntilLabel: string;
  partialUntilLabel: string;
  milestones: [CancellationMilestone, CancellationMilestone, CancellationMilestone];
}

export type HoldCountdownPhase = "calm" | "soon" | "urgent" | "expired";

export interface HoldCountdownState {
  remainingSeconds: number;
  totalSeconds: number;
  formatted: string;
  progressPercent: number;
  phase: HoldCountdownPhase;
  announcementMilestone: 300 | 120 | 60 | 0 | null;
}

export interface CheckoutPricingInput {
  baseDurationPriceCents?: number;
  extraGuestsCents?: number;
  extrasCents?: number;
  discountCents?: number;
  vatCents?: number;
  totalCents?: number;
}

export interface AllInPricingSummaryData {
  baseDurationPriceCents: number | null;
  extraGuestsCents: number;
  extrasCents: number;
  discountCents: number;
  bookingFeeCents: 0;
  vatCents: number;
  totalCents: number;
  depositBps: number;
  depositDueCents: number;
  remainingBalanceCents: number;
}

export type CheckoutErrorKind =
  | "hold_expired"
  | "slot_unavailable"
  | "session_access"
  | "hold_not_found"
  | "booking_not_found"
  | "booking_access"
  | "booking_load_failed"
  | "rate_limited"
  | "payment_provider"
  | "network"
  | "generic";

export type CheckoutRecoveryAction = "choose_slot" | "retry" | "sign_in" | "browse";

export interface ClassifiedCheckoutError {
  kind: CheckoutErrorKind;
  noChargeReassurance: boolean;
  postPaymentReassurance: boolean;
  primaryAction: CheckoutRecoveryAction;
  rawDetail: string | null;
}

const DEFAULT_HOLD_SECONDS = 12 * 60;

const LOCALE_INTL_MAP: Record<AppLocale, string> = {
  nl: "nl-NL",
  en: "en-GB",
  de: "de-DE",
};

/**
 * Mirrors packages/booking-engine/src/pricing.ts#buildCancellationPolicySnapshot
 * so customer-facing timelines always match server refund enforcement.
 */
export function getCancellationPolicyRule(
  rawType: string | null | undefined,
  customPolicyJson?: unknown,
): CancellationPolicyRule {
  const normalized = (rawType ?? "MODERATE").toUpperCase();
  if (normalized === "FLEXIBLE") {
    return {
      type: "FLEXIBLE",
      freeCancelHoursBefore: 24,
      partialCancelHoursBefore: 6,
      partialRefundPercent: 50,
    };
  }
  if (normalized === "STRICT") {
    return {
      type: "STRICT",
      freeCancelHoursBefore: 168,
      partialCancelHoursBefore: 48,
      partialRefundPercent: 50,
    };
  }
  if (normalized === "CUSTOM") {
    const raw =
      customPolicyJson && typeof customPolicyJson === "object"
        ? (customPolicyJson as Record<string, unknown>)
        : {};
    const free =
      typeof raw.freeCancelHoursBefore === "number" ? raw.freeCancelHoursBefore : 48;
    const partial =
      typeof raw.partialCancelHoursBefore === "number" ? raw.partialCancelHoursBefore : 24;
    const percent =
      typeof raw.partialRefundPercent === "number" ? raw.partialRefundPercent : 50;
    return {
      type: "CUSTOM",
      freeCancelHoursBefore: Math.max(0, free),
      partialCancelHoursBefore: Math.max(0, partial),
      partialRefundPercent: Math.min(100, Math.max(0, percent)),
    };
  }
  return {
    type: "MODERATE",
    freeCancelHoursBefore: 48,
    partialCancelHoursBefore: 24,
    partialRefundPercent: 50,
  };
}

export function formatAmsterdamCutoff(date: Date, locale: AppLocale = "nl"): string {
  const intlLocale = LOCALE_INTL_MAP[locale] ?? "nl-NL";
  return new Intl.DateTimeFormat(intlLocale, {
    timeZone: "Europe/Amsterdam",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
}

export function buildCancellationTimeline(input: {
  policyType: string | null | undefined;
  customPolicyJson?: unknown;
  guestStartUtc: Date | string;
  now?: Date;
  locale?: AppLocale;
}): CancellationTimeline {
  const policy = getCancellationPolicyRule(input.policyType, input.customPolicyJson);
  const start =
    input.guestStartUtc instanceof Date
      ? input.guestStartUtc
      : new Date(input.guestStartUtc);
  const now = input.now ?? new Date();
  const locale = input.locale ?? "nl";

  const freeUntilUtc = new Date(
    start.getTime() - policy.freeCancelHoursBefore * 60 * 60 * 1000,
  );
  const partialUntilUtc = new Date(
    start.getTime() - policy.partialCancelHoursBefore * 60 * 60 * 1000,
  );

  const hoursUntilStart = (start.getTime() - now.getTime()) / (60 * 60 * 1000);
  const currentTier: RefundTier =
    hoursUntilStart >= policy.freeCancelHoursBefore
      ? "FULL"
      : hoursUntilStart >= policy.partialCancelHoursBefore
        ? "PARTIAL"
        : "NONE";

  const freeUntilLabel = formatAmsterdamCutoff(freeUntilUtc, locale);
  const partialUntilLabel = formatAmsterdamCutoff(partialUntilUtc, locale);

  const milestones: [
    CancellationMilestone,
    CancellationMilestone,
    CancellationMilestone,
  ] = [
    {
      tier: "FULL",
      refundPercent: 100,
      cutoffUtc: freeUntilUtc,
      cutoffLabel: freeUntilLabel,
      status: currentTier === "FULL" ? "active" : "passed",
    },
    {
      tier: "PARTIAL",
      refundPercent: policy.partialRefundPercent,
      cutoffUtc: partialUntilUtc,
      cutoffLabel: partialUntilLabel,
      status:
        currentTier === "PARTIAL"
          ? "active"
          : currentTier === "FULL"
            ? "upcoming"
            : "passed",
    },
    {
      tier: "NONE",
      refundPercent: 0,
      cutoffUtc: null,
      cutoffLabel: null,
      status: currentTier === "NONE" ? "active" : "upcoming",
    },
  ];

  return {
    policy,
    currentTier,
    hoursUntilStart,
    freeUntilUtc,
    partialUntilUtc,
    freeUntilLabel,
    partialUntilLabel,
    milestones,
  };
}

export function formatHoldCountdown(seconds: number): string {
  const clamped = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function getHoldCountdownState(
  remainingSeconds: number,
  totalSeconds: number = DEFAULT_HOLD_SECONDS,
): HoldCountdownState {
  const clampedRemaining = Math.max(0, Math.floor(remainingSeconds));
  const safeTotal = Math.max(1, Math.floor(totalSeconds));
  const progressPercent = Math.min(
    100,
    Math.max(0, Math.round((clampedRemaining / safeTotal) * 100)),
  );

  const phase: HoldCountdownPhase =
    clampedRemaining <= 0
      ? "expired"
      : clampedRemaining < 60
        ? "urgent"
        : clampedRemaining < 180
          ? "soon"
          : "calm";

  const announcementMilestone =
    clampedRemaining === 300 ||
    clampedRemaining === 120 ||
    clampedRemaining === 60 ||
    clampedRemaining === 0
      ? clampedRemaining
      : null;

  return {
    remainingSeconds: clampedRemaining,
    totalSeconds: safeTotal,
    formatted: formatHoldCountdown(clampedRemaining),
    progressPercent,
    phase,
    announcementMilestone,
  };
}

export function buildAllInPricingSummary(input: {
  pricing: CheckoutPricingInput | null | undefined;
  totalCents: number;
  depositBps: number;
}): AllInPricingSummaryData {
  const totalCents = Math.max(0, Math.round(input.totalCents));
  const depositBps = Math.min(10_000, Math.max(0, Math.round(input.depositBps)));
  const pricing = input.pricing ?? {};

  const vatCents =
    typeof pricing.vatCents === "number" && pricing.vatCents >= 0
      ? Math.round(pricing.vatCents)
      : Math.round((totalCents * 21) / 121);

  const depositDueCents =
    depositBps > 0 && depositBps < 10_000
      ? Math.round((totalCents * depositBps) / 10_000)
      : 0;

  return {
    baseDurationPriceCents:
      typeof pricing.baseDurationPriceCents === "number"
        ? Math.round(pricing.baseDurationPriceCents)
        : null,
    extraGuestsCents:
      typeof pricing.extraGuestsCents === "number"
        ? Math.max(0, Math.round(pricing.extraGuestsCents))
        : 0,
    extrasCents:
      typeof pricing.extrasCents === "number"
        ? Math.max(0, Math.round(pricing.extrasCents))
        : 0,
    discountCents:
      typeof pricing.discountCents === "number"
        ? Math.max(0, Math.round(pricing.discountCents))
        : 0,
    bookingFeeCents: 0,
    vatCents,
    totalCents,
    depositBps,
    depositDueCents,
    remainingBalanceCents: depositDueCents > 0 ? Math.max(0, totalCents - depositDueCents) : 0,
  };
}

export function classifyCheckoutError(input: {
  status?: number;
  code?: string | null;
  message?: string | null;
  stage: "load" | "booking" | "payment" | "release" | "booking_status";
}): ClassifiedCheckoutError {
  const code = (input.code ?? "").toUpperCase();
  const message = (input.message ?? "").trim();
  const lower = message.toLowerCase();
  const isBookingStatus = input.stage === "booking_status";
  const isNetworkError =
    /failed to fetch|networkerror|load failed|network|offline|timeout/.test(lower);

  if (isBookingStatus) {
    if (
      input.status === 401 ||
      input.status === 403 ||
      code === "FORBIDDEN" ||
      code === "UNAUTHORIZED" ||
      /geen toegang|forbidden|unauthorized|sessie/.test(lower)
    ) {
      return {
        kind: "booking_access",
        noChargeReassurance: false,
        postPaymentReassurance: true,
        primaryAction: "sign_in",
        rawDetail: message || null,
      };
    }

    if (
      input.status === 404 ||
      code === "NOT_FOUND" ||
      /niet gevonden|not found|bestaat niet/.test(lower)
    ) {
      return {
        kind: "booking_not_found",
        noChargeReassurance: false,
        postPaymentReassurance: true,
        primaryAction: "browse",
        rawDetail: message || null,
      };
    }

    if (
      input.status === 429 ||
      code === "RATE_LIMITED" ||
      /te veel|rate limit|too many/.test(lower)
    ) {
      return {
        kind: "rate_limited",
        noChargeReassurance: false,
        postPaymentReassurance: true,
        primaryAction: "retry",
        rawDetail: message || null,
      };
    }

    if (isNetworkError) {
      return {
        kind: "network",
        noChargeReassurance: false,
        postPaymentReassurance: true,
        primaryAction: "retry",
        rawDetail: message || null,
      };
    }

    return {
      kind: "booking_load_failed",
      noChargeReassurance: false,
      postPaymentReassurance: true,
      primaryAction: "retry",
      rawDetail: message || null,
    };
  }

  if (
    input.status === 410 ||
    code === "HOLD_EXPIRED" ||
    /verlopen|expired|verstreken/.test(lower)
  ) {
    return {
      kind: "hold_expired",
      noChargeReassurance: true,
      postPaymentReassurance: false,
      primaryAction: "choose_slot",
      rawDetail: message || null,
    };
  }

  if (
    input.status === 409 ||
    code === "CONFLICT" ||
    code === "SLOT_UNAVAILABLE" ||
    /bezet|niet meer beschikbaar|conflict|unavailable|already booked/.test(lower)
  ) {
    return {
      kind: "slot_unavailable",
      noChargeReassurance: true,
      postPaymentReassurance: false,
      primaryAction: "choose_slot",
      rawDetail: message || null,
    };
  }

  if (
    input.status === 401 ||
    input.status === 403 ||
    code === "FORBIDDEN" ||
    code === "UNAUTHORIZED" ||
    /geen toegang|forbidden|unauthorized|sessie/.test(lower)
  ) {
    return {
      kind: "session_access",
      noChargeReassurance: true,
      postPaymentReassurance: false,
      primaryAction: "sign_in",
      rawDetail: message || null,
    };
  }

  if (
    input.status === 404 ||
    code === "NOT_FOUND" ||
    /niet gevonden|not found|bestaat niet/.test(lower)
  ) {
    return {
      kind: "hold_not_found",
      noChargeReassurance: true,
      postPaymentReassurance: false,
      primaryAction: "browse",
      rawDetail: message || null,
    };
  }

  if (
    input.status === 429 ||
    code === "RATE_LIMITED" ||
    /te veel|rate limit|too many/.test(lower)
  ) {
    return {
      kind: "rate_limited",
      noChargeReassurance: true,
      postPaymentReassurance: false,
      primaryAction: "retry",
      rawDetail: message || null,
    };
  }

  if (isNetworkError) {
    return {
      kind: "network",
      noChargeReassurance: true,
      postPaymentReassurance: false,
      primaryAction: "retry",
      rawDetail: message || null,
    };
  }

  if (
    input.stage === "payment" ||
    code.startsWith("PAYMENT") ||
    /mollie|betaling starten|payment/.test(lower)
  ) {
    return {
      kind: "payment_provider",
      noChargeReassurance: true,
      postPaymentReassurance: false,
      primaryAction: "retry",
      rawDetail: message || null,
    };
  }

  return {
    kind: "generic",
    noChargeReassurance: true,
    postPaymentReassurance: false,
    primaryAction:
      input.stage === "load" && (input.status === undefined || input.status < 500)
        ? "browse"
        : "retry",
    rawDetail: message || null,
  };
}
