export type StorefrontErrorKind =
  | "offline"
  | "server"
  | "rate_limited"
  | "not_found"
  | "forbidden"
  | "validation";

export type PaymentFailureKind = "FAILED" | "CANCELED" | "EXPIRED";

export interface DetectedPaymentFailure {
  kind: PaymentFailureKind;
  method: string | null;
  amountCents: number;
  bookingExpired: boolean;
  canRetry: boolean;
}

export type CheckoutLoadResolution =
  | "api_error"
  | "forbidden"
  | "missing"
  | "generic_error";

export type BookingFailedAction =
  | {
      type: "stub_simulate";
      externalPaymentId: string;
      outcome: "paid" | "failed" | "canceled";
    }
  | {
      type: "start_payment";
    };

export type BookingActionRetryPlan =
  | {
      mode: "retry_stub_simulate";
      externalPaymentId: string;
      outcome: "paid" | "failed" | "canceled";
    }
  | {
      mode: "start_payment";
    }
  | {
      mode: "reload_booking";
    };

const OFFLINE_ERROR_PATTERN =
  /failed to fetch|load failed|networkerror|network request failed|fetch failed|internet disconnected|offline|aborted|econnrefused|etimedout/i;

const NON_FAILURE_BOOKING_STATUSES = new Set([
  "CONFIRMED",
  "COMPLETED",
  "NO_SHOW",
  "REFUNDED",
  "CANCELLED_BY_CUSTOMER",
  "CANCELLED_BY_PARTNER",
  "CANCELLED_BY_ADMIN",
]);

const FAILURE_PAYMENT_STATUSES = new Set(["FAILED", "CANCELED", "EXPIRED"]);

export function classifyApiError(input: {
  status?: number | null;
  error?: unknown;
  isOnline?: boolean;
}): StorefrontErrorKind {
  const { status, error, isOnline } = input;

  if (isOnline === false) {
    return "offline";
  }

  if (typeof status === "number" && status > 0) {
    if (status === 429) return "rate_limited";
    if (status >= 500) return "server";
    if (status === 404 || status === 410) return "not_found";
    if (status === 401 || status === 403) return "forbidden";
    if (status >= 400 && status < 500) return "validation";
  }

  if (error instanceof DOMException && error.name === "AbortError") {
    return "offline";
  }

  if (error instanceof TypeError) {
    return "offline";
  }

  if (error instanceof Error && OFFLINE_ERROR_PATTERN.test(error.message)) {
    return "offline";
  }

  if (typeof error === "string" && OFFLINE_ERROR_PATTERN.test(error)) {
    return "offline";
  }

  return "server";
}

export function isOfflineOrServerError(kind: StorefrontErrorKind | null): boolean {
  return kind === "offline" || kind === "server" || kind === "rate_limited";
}

export function resolveCheckoutLoadState(
  kind: StorefrontErrorKind | null,
): CheckoutLoadResolution {
  if (isOfflineOrServerError(kind)) {
    return "api_error";
  }
  if (kind === "forbidden") {
    return "forbidden";
  }
  if (kind === "not_found") {
    return "missing";
  }
  return "generic_error";
}

export function resolveBookingActionRetry(input: {
  failedAction: BookingFailedAction | null;
  hasOpenPayment: boolean;
  openStubPaymentId: string | null;
  remainingCents: number;
  canStartNewPayment: boolean;
}): BookingActionRetryPlan {
  const {
    failedAction,
    hasOpenPayment,
    openStubPaymentId,
    remainingCents,
    canStartNewPayment,
  } = input;

  // Never create a duplicate payment while an open/pending payment attempt exists.
  if (hasOpenPayment || openStubPaymentId) {
    if (
      failedAction?.type === "stub_simulate" &&
      openStubPaymentId &&
      failedAction.externalPaymentId === openStubPaymentId
    ) {
      return {
        mode: "retry_stub_simulate",
        externalPaymentId: openStubPaymentId,
        outcome: failedAction.outcome,
      };
    }
    return { mode: "reload_booking" };
  }

  if (
    failedAction?.type === "start_payment" &&
    remainingCents > 0 &&
    canStartNewPayment
  ) {
    return { mode: "start_payment" };
  }

  return { mode: "reload_booking" };
}

function parsePaymentTimestamp(payment: {
  createdAt?: string | null;
  paidAt?: string | null;
}): number | null {
  const raw = payment.createdAt ?? payment.paidAt ?? null;
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : ms;
}

export function detectPaymentFailure(booking: {
  status: string;
  totalCents: number;
  amountPaidCents: number;
  payments: Array<{
    status: string;
    amountCents: number;
    method: string | null;
    createdAt?: string | null;
    paidAt?: string | null;
  }>;
}): DetectedPaymentFailure | null {
  if (NON_FAILURE_BOOKING_STATUSES.has(booking.status)) {
    return null;
  }

  const hasOpenPayment = booking.payments.some(
    (payment) => payment.status === "OPEN" || payment.status === "PENDING",
  );
  if (hasOpenPayment) {
    return null;
  }

  const grossPaidCents = booking.payments
    .filter((payment) => payment.status === "PAID")
    .reduce((sum, payment) => sum + payment.amountCents, 0);
  const effectivePaidCents = Math.max(booking.amountPaidCents, grossPaidCents);
  const remainingCents = Math.max(0, booking.totalCents - effectivePaidCents);

  // Order payments newest-first when timestamps are present; otherwise rely on API order (desc).
  const hasTimestamps = booking.payments.some((p) => parsePaymentTimestamp(p) !== null);
  const orderedPayments = hasTimestamps
    ? [...booking.payments].sort((a, b) => {
        const aTime = parsePaymentTimestamp(a) ?? -Infinity;
        const bTime = parsePaymentTimestamp(b) ?? -Infinity;
        return bTime - aTime;
      })
    : booking.payments;

  // Only inspect payment attempts newer than the latest PAID attempt so a newer
  // successful payment supersedes historical failures.
  const latestPaidIndex = orderedPayments.findIndex(
    (payment) => payment.status === "PAID",
  );
  const candidates =
    latestPaidIndex >= 0
      ? orderedPayments.slice(0, latestPaidIndex)
      : orderedPayments;

  const latestFailed = candidates.find((payment) =>
    FAILURE_PAYMENT_STATUSES.has(payment.status),
  );

  if (latestFailed) {
    const bookingExpired = booking.status === "EXPIRED";
    return {
      kind: latestFailed.status as PaymentFailureKind,
      method: latestFailed.method,
      amountCents: latestFailed.amountCents,
      bookingExpired,
      canRetry:
        !bookingExpired &&
        booking.status === "PENDING_PAYMENT" &&
        remainingCents > 0,
    };
  }

  if (booking.status === "EXPIRED" && remainingCents > 0) {
    return {
      kind: "EXPIRED",
      method: null,
      amountCents: remainingCents,
      bookingExpired: true,
      canRetry: false,
    };
  }

  return null;
}

export function normalizeVoucherCodeInput(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export function formatPaymentMethodLabel(method: string | null): string | null {
  if (!method) return null;
  const normalized = method.trim().toLowerCase();
  switch (normalized) {
    case "ideal":
      return "iDEAL";
    case "bancontact":
      return "Bancontact";
    case "creditcard":
      return "Creditcard";
    case "applepay":
      return "Apple Pay";
    default:
      return method;
  }
}
