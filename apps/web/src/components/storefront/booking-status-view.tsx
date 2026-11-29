"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@privesauna/ui";
import { formatAmsterdamDateTime, formatAmsterdamTime } from "@privesauna/shared/format";
import { formatEuroCents } from "@privesauna/shared/money";
import { Link } from "@/i18n/navigation";
import {
  CheckoutErrorRecovery,
  CheckoutStepHeader,
  PaymentTrustReassurance,
} from "@/components/storefront/checkout-trust-chrome";
import {
  classifyCheckoutError,
  type ClassifiedCheckoutError,
} from "@/lib/checkout-trust";
import {
  classifyApiError,
  detectPaymentFailure,
  isOfflineOrServerError,
  resolveBookingActionRetry,
  type BookingFailedAction,
  type StorefrontErrorKind,
} from "@/lib/storefront-states";
import {
  buildBookingIcs,
  computeBookingReceiptBreakdown,
  formatDutchDuration,
  formatDutchLongDate,
  getNextRadiogroupIndex,
} from "@/lib/booking-funnel-helpers";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CalendarIcon,
  CancellationTimeline,
  CheckCircleIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  CreditCardIcon,
  DownloadIcon,
  LockIcon,
  MapPinIcon,
  PrinterIcon,
  ShieldCheckIcon,
  UsersIcon,
} from "./booking-funnel-chrome";
import {
  ApiErrorState,
  BookingStatusSkeleton,
  PaymentFailedState,
} from "./states";

const GUEST_TOKEN_STORAGE_KEY = "eigensauna_guest_session_token";

function generateClientId(): string {
  if (typeof window !== "undefined" && typeof window.crypto?.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

interface BookingDetailPayload {
  paymentsProvider: string;
  booking: {
    id: string;
    bookingNumber: string;
    locationSlug: string;
    locationName: string;
    locationCity: string;
    suiteName: string;
    customerName: string;
    customerEmail: string;
    customerPhone?: string | null;
    guestStartUtc: string;
    guestEndUtc: string;
    durationMins: number;
    guestCount: number;
    status: string;
    holdExpired?: boolean;
    holdExpiresAtUtc?: string | null;
    subtotalCents: number;
    extrasCents: number;
    discountCents: number;
    appliedDiscount?: {
      kind: "PROMO" | "VOUCHER" | "REFERRAL";
      code: string;
      discountCents: number;
      status: string;
    } | null;
    vatCents: number;
    totalCents: number;
    depositDueCents: number;
    amountPaidCents: number;
    cancellationPolicy?: {
      type?: string;
      freeCancelHoursBefore?: number;
      partialCancelHoursBefore?: number;
      partialRefundPercent?: number;
    } | null;
    payments: Array<{
      id: string;
      externalPaymentId: string;
      provider: string;
      paymentType: string;
      status: string;
      amountCents: number;
      method: string | null;
      checkoutUrl: string | null;
      paidAt: string | null;
      createdAt?: string | null;
    }>;
    refunds: Array<{
      id: string;
      amountCents: number;
      status: string;
      reason: string;
    }>;
    invoices: Array<{
      id: string;
      invoiceNumber: string;
      invoiceType: string;
      totalCents: number;
    }>;
  };
}

const STATUS_TONE: Record<string, "sage" | "bronze" | "ochre" | "terracotta" | "sand"> = {
  CONFIRMED: "sage",
  COMPLETED: "sage",
  PENDING_PAYMENT: "ochre",
  CANCELLED_BY_CUSTOMER: "sand",
  CANCELLED_BY_PARTNER: "terracotta",
  CANCELLED_BY_ADMIN: "terracotta",
  EXPIRED: "terracotta",
  NO_SHOW: "terracotta",
  REFUNDED: "bronze",
};

const SANDBOX_METHODS = [
  {
    id: "ideal" as const,
    label: "iDEAL | Wero",
    sublabel: "Direct via je Nederlandse bank",
    recommended: true,
  },
  {
    id: "bancontact" as const,
    label: "Bancontact",
    sublabel: "Belgische bankkaart of app",
    recommended: false,
  },
  {
    id: "creditcard" as const,
    label: "Kaart / Apple Pay",
    sublabel: "Visa, Mastercard of Apple Pay",
    recommended: false,
  },
];

function downloadBookingIcs(booking: BookingDetailPayload["booking"]) {
  const ics = buildBookingIcs(booking);
  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `eigensauna-${booking.bookingNumber.toLowerCase()}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function BookingStatusView({
  bookingId,
  stubPaymentParam,
}: {
  bookingId: string;
  stubPaymentParam: string | null;
}) {
  const locale = useLocale();
  const tLoading = useTranslations("states.loading");
  const tApiError = useTranslations("states.apiError");
  const t = useTranslations("booking");
  const [data, setData] = React.useState<BookingDetailPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<ClassifiedCheckoutError | null>(null);
  const [errorKind, setErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const [simMethod, setSimMethod] = React.useState<"ideal" | "bancontact" | "creditcard">("ideal");
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [actionMessage, setActionMessage] = React.useState<{
    tone: "success" | "warning" | "error";
    text: string;
  } | null>(null);
  const [actionErrorKind, setActionErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const [failedAction, setFailedAction] = React.useState<BookingFailedAction | null>(null);
  const [copiedNumber, setCopiedNumber] = React.useState(false);

  const methodRadioRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const loadBooking = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setErrorKind(null);
    const token =
      typeof window !== "undefined" ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY) : null;
    try {
      const res = await fetch(`/api/v1/bookings/${encodeURIComponent(bookingId)}`, {
        cache: "no-store",
        headers: token ? { "x-session-token": token } : {},
      });
      const json = (await res.json().catch(() => ({}))) as Partial<BookingDetailPayload> & {
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.booking) {
        setErrorKind(
          classifyApiError({
            status: res.status,
            isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
          }),
        );
        setLoadError(
          classifyCheckoutError({
            status: res.status,
            code: json.error?.code,
            message: json.error?.message,
            stage: "booking_status",
          }),
        );
        return;
      }
      setData(json as BookingDetailPayload);
    } catch (err) {
      setErrorKind(
        classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        }),
      );
      setLoadError(
        classifyCheckoutError({
          message: err instanceof Error ? err.message : undefined,
          stage: "booking_status",
        }),
      );
    } finally {
      setLoading(false);
    }
  }, [bookingId]);

  React.useEffect(() => {
    void loadBooking();
  }, [loadBooking]);

  async function handleCopyBookingNumber(bookingNumber: string) {
    try {
      await navigator.clipboard.writeText(bookingNumber);
      setCopiedNumber(true);
      window.setTimeout(() => setCopiedNumber(false), 2000);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
  }

  function handleMethodKeyDown(event: React.KeyboardEvent, index: number) {
    const next = getNextRadiogroupIndex(index, SANDBOX_METHODS.length, event.key);
    if (next === null) return;
    event.preventDefault();
    const targetMethod = SANDBOX_METHODS[next];
    if (targetMethod) {
      setSimMethod(targetMethod.id);
      methodRadioRefs.current[next]?.focus();
    }
  }

  async function handleStubSimulate(
    externalPaymentId: string,
    outcome: "paid" | "failed" | "canceled",
  ) {
    setBusyAction(outcome);
    setActionMessage(null);
    setActionErrorKind(null);
    setFailedAction(null);
    const token =
      typeof window !== "undefined" ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY) : null;
    try {
      const res = await fetch("/api/v1/payments/stub/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          externalPaymentId,
          outcome,
          method: simMethod,
          ...(token ? { sessionToken: token } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        reconciled?: { outcome?: string };
        error?: { message?: string };
      };
      if (!res.ok) {
        const kind = classifyApiError({
          status: res.status,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        });
        if (isOfflineOrServerError(kind)) {
          setActionErrorKind(kind);
          setFailedAction({ type: "stub_simulate", externalPaymentId, outcome });
        } else {
          setActionErrorKind(null);
        }
        setActionMessage({
          tone: "error",
          text: json.error?.message ?? t("simError"),
        });
        return;
      }
      const reconciledOutcome = json.reconciled?.outcome;
      if (reconciledOutcome === "AUTO_REFUNDED") {
        setActionMessage({
          tone: "warning",
          text: t("simAutoRefundedMessage"),
        });
      } else if (reconciledOutcome === "LATE_PAYMENT_REACQUIRED") {
        setActionMessage({
          tone: "success",
          text: t("simLateReacquiredMessage"),
        });
      } else if (reconciledOutcome === "BOOKING_CONFIRMED" || outcome === "paid") {
        setActionMessage({
          tone: "success",
          text: t("simPaidMessage"),
        });
      } else if (outcome === "canceled") {
        setActionMessage({
          tone: "warning",
          text: "Betaling geannuleerd. Je kunt opnieuw betalen zolang je tijdelijke reservering nog actief is.",
        });
      } else {
        setActionMessage({
          tone: "error",
          text: "Betaling mislukt. Probeer het opnieuw zolang je tijdelijke reservering nog actief is.",
        });
      }
      await loadBooking();
    } catch (err) {
      setActionErrorKind(
        classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        }),
      );
      setFailedAction({ type: "stub_simulate", externalPaymentId, outcome });
      setActionMessage({
        tone: "error",
        text: err instanceof Error ? err.message : t("simError"),
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleStartRemainingPayment() {
    if (!data) return;
    const hasPendingAttempt = data.booking.payments.some(
      (p) => p.status === "OPEN" || p.status === "PENDING",
    );
    if (hasPendingAttempt) {
      await loadBooking();
      return;
    }
    setBusyAction("retry");
    setActionMessage(null);
    setActionErrorKind(null);
    setFailedAction(null);
    const token =
      typeof window !== "undefined" ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY) : null;
    try {
      const res = await fetch(`/api/v1/bookings/${data.booking.id}/payments`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `pay-${data.booking.id}-${generateClientId()}`,
        },
        body: JSON.stringify({
          ...(token ? { sessionToken: token } : {}),
          ...(locale === "nl" || locale === "en" || locale === "de" ? { locale } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        payment?: { checkoutUrl: string | null };
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.payment) {
        if (res.status === 410 || json.error?.code === "HOLD_EXPIRED") {
          await loadBooking();
        }
        const kind = classifyApiError({
          status: res.status,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        });
        if (isOfflineOrServerError(kind)) {
          setActionErrorKind(kind);
          setFailedAction({ type: "start_payment" });
        } else {
          setActionErrorKind(null);
        }
        setActionMessage({
          tone: "error",
          text: json.error?.message ?? t("paymentStartError"),
        });
        return;
      }
      if (json.payment.checkoutUrl) {
        window.location.assign(json.payment.checkoutUrl);
      } else {
        await loadBooking();
      }
    } catch (err) {
      setActionErrorKind(
        classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        }),
      );
      setFailedAction({ type: "start_payment" });
      setActionMessage({
        tone: "error",
        text: err instanceof Error ? err.message : t("paymentStartError"),
      });
    } finally {
      setBusyAction(null);
    }
  }

  if (loading) {
    return <BookingStatusSkeleton label={tLoading("booking")} />;
  }

  if (loadError || !data) {
    if (isOfflineOrServerError(errorKind)) {
      return (
        <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
          <CheckoutStepHeader currentStep={3} />
          <ApiErrorState
            kind={errorKind ?? "server"}
            variant="panel"
            retrying={loading}
            onRetry={() => void loadBooking()}
            secondaryHref="/zoeken"
            secondaryLabel={tApiError("searchCta")}
          />
        </div>
      );
    }

    const fallbackError =
      loadError ??
      classifyCheckoutError({
        status: 500,
        stage: "booking_status",
      });

    return (
      <div className="mx-auto max-w-2xl px-4 py-10 sm:px-6 sm:py-12">
        <CheckoutStepHeader currentStep={3} />
        <CheckoutErrorRecovery
          error={fallbackError}
          variant="card"
          onRetry={() => void loadBooking()}
        />
      </div>
    );
  }

  const { booking, paymentsProvider } = data;
  const statusKey = `status_${booking.status}`;
  const statusLabel = t.has(statusKey) ? t(statusKey) : t("statusUnknown");
  const statusTone = STATUS_TONE[booking.status] ?? ("sand" as const);
  const isConfirmed = booking.status === "CONFIRMED" || booking.status === "COMPLETED";
  const isPending = booking.status === "PENDING_PAYMENT";
  const isCancelledOrExpired =
    booking.status.startsWith("CANCELLED") ||
    booking.status === "EXPIRED" ||
    booking.status === "REFUNDED";

  const openStubPayment =
    paymentsProvider === "stub"
      ? booking.payments.find(
          (p) =>
            p.provider === "stub" &&
            (p.status === "OPEN" || p.status === "PENDING") &&
            (!stubPaymentParam || p.externalPaymentId === stubPaymentParam),
        ) ??
        booking.payments.find(
          (p) => p.provider === "stub" && (p.status === "OPEN" || p.status === "PENDING"),
        )
      : null;

  const hasOpenPayment = booking.payments.some(
    (p) => p.status === "OPEN" || p.status === "PENDING",
  );
  const grossPaidCents = booking.payments
    .filter((p) => p.status === "PAID")
    .reduce((sum, p) => sum + p.amountCents, 0);
  const effectivePaidCents = Math.max(booking.amountPaidCents, grossPaidCents);
  const remainingCents = Math.max(0, booking.totalCents - effectivePaidCents);
  const isInitialDepositCharge =
    booking.status === "PENDING_PAYMENT" &&
    effectivePaidCents === 0 &&
    booking.depositDueCents > 0 &&
    booking.depositDueCents < booking.totalCents;
  const nextChargeCents = isInitialDepositCharge ? booking.depositDueCents : remainingCents;
  const isPendingWithExpiredHold =
    booking.status === "PENDING_PAYMENT" && Boolean(booking.holdExpired);
  const canStartNewPayment =
    !hasOpenPayment &&
    !isPendingWithExpiredHold &&
    remainingCents > 0 &&
    (booking.status === "PENDING_PAYMENT" || booking.status === "CONFIRMED");
  const paymentFailure = openStubPayment ? null : detectPaymentFailure(booking);
  const retryPlan = resolveBookingActionRetry({
    failedAction,
    hasOpenPayment,
    openStubPaymentId: openStubPayment?.externalPaymentId ?? null,
    remainingCents,
    canStartNewPayment,
  });

  function handleActionErrorRetry() {
    if (retryPlan.mode === "retry_stub_simulate") {
      void handleStubSimulate(retryPlan.externalPaymentId, retryPlan.outcome);
      return;
    }
    if (retryPlan.mode === "start_payment") {
      void handleStartRemainingPayment();
      return;
    }
    void loadBooking();
  }

  const receipt = computeBookingReceiptBreakdown({
    subtotalCents: booking.subtotalCents,
    extrasCents: booking.extrasCents,
    discountCents: booking.discountCents,
    vatCents: booking.vatCents,
    totalCents: booking.totalCents,
  });

  const startDate = new Date(booking.guestStartUtc);
  const endDate = new Date(booking.guestEndUtc);
  const startTimeNl = formatAmsterdamTime(startDate);
  const endTimeNl = formatAmsterdamTime(endDate);
  const selectedMethodInfo =
    SANDBOX_METHODS.find((m) => m.id === simMethod) ?? SANDBOX_METHODS[0]!;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <CheckoutStepHeader currentStep={3} />
      {/* Hero status banner */}
      <div
        className={`rounded-2xl border p-6 sm:p-7 ${
          isConfirmed
            ? "border-sage/35 bg-sage-soft/55"
            : isPending
              ? "border-ochre/45 bg-ochre-soft/60"
              : "border-border-strong bg-surface/75"
        }`}
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={statusTone}>{statusLabel}</Badge>
              <button
                type="button"
                onClick={() => void handleCopyBookingNumber(booking.bookingNumber)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-border-strong bg-surface-elevated px-3 py-1 font-mono text-xs font-medium text-charcoal transition-colors hover:border-bronze focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                title="Kopieer boekingsnummer"
              >
                <span>{booking.bookingNumber}</span>
                {copiedNumber ? (
                  <CheckIcon className="h-3.5 w-3.5 text-sage" />
                ) : (
                  <CopyIcon className="h-3.5 w-3.5 text-ink-muted" />
                )}
              </button>
              {copiedNumber ? (
                <span className="text-[11px] font-medium text-sage">Gekopieerd</span>
              ) : null}
            </div>

            <h1 className="type-display break-words text-2xl text-charcoal sm:text-4xl">
              {isConfirmed
                ? "Je privé sauna is gereserveerd"
                : isPending
                  ? "Rond je betaling af"
                  : t("heading", { number: booking.bookingNumber })}
            </h1>

            <p className="flex flex-wrap items-center gap-1.5 text-sm text-charcoal-soft">
              <MapPinIcon className="h-4 w-4 shrink-0 text-bronze" />
              <span className="font-medium text-charcoal">{booking.locationName}</span>
              <span>· {booking.suiteName}</span>
              <span>({booking.locationCity})</span>
            </p>

            {isConfirmed ? (
              <p className="break-words text-xs text-ink-muted">
                Bevestiging en factuur zijn verstuurd naar{" "}
                <strong className="break-all font-medium text-charcoal">
                  {booking.customerEmail}
                </strong>
                .
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2 print:hidden">
            {isConfirmed ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={() => downloadBookingIcs(booking)}
                >
                  <DownloadIcon className="h-4 w-4" />
                  <span>Zet in agenda (.ics)</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="min-h-[44px]"
                  onClick={() => window.print()}
                >
                  <PrinterIcon className="h-4 w-4" />
                  <span>Printen</span>
                </Button>
              </>
            ) : null}
            <Button asChild variant="outline" size="sm" className="min-h-[44px]">
              <Link href="/account">{t("myBookings")}</Link>
            </Button>
            {isCancelledOrExpired ? (
              <Button asChild size="sm" className="min-h-[44px]">
                <Link href={`/sauna/${booking.locationSlug}`}>
                  <span>Boek opnieuw</span>
                  <ArrowRightIcon className="h-3.5 w-3.5" />
                </Link>
              </Button>
            ) : (
              <Button asChild variant="outline" size="sm" className="min-h-[44px]">
                <Link href={`/sauna/${booking.locationSlug}`}>{t("viewLocation")}</Link>
              </Button>
            )}
          </div>
        </div>
      </div>

      {paymentFailure ? (
        <PaymentFailedState
          failure={paymentFailure}
          bookingNumber={booking.bookingNumber}
          locationSlug={booking.locationSlug}
          remainingCents={nextChargeCents}
          retrying={busyAction === "retry"}
          onRetryPayment={
            paymentFailure.canRetry && !isPendingWithExpiredHold
              ? handleStartRemainingPayment
              : undefined
          }
        />
      ) : null}

      {actionErrorKind ? (
        <ApiErrorState
          kind={actionErrorKind}
          variant="inline"
          retrying={busyAction !== null}
          onRetry={handleActionErrorRetry}
        />
      ) : null}

      {openStubPayment ? (
        <Card className="min-w-0 overflow-hidden border-bronze/60 bg-surface-elevated">
          <CardHeader className="border-b border-border bg-bronze-soft/45">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge tone="bronze">Lokale sandbox-betaling · geen echte afschrijving</Badge>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-bronze-ink">
                <LockIcon className="h-3.5 w-3.5" />
                Mollie Hosted Checkout (simulatie)
              </span>
            </div>
            <CardTitle className="mt-1 text-xl sm:text-2xl">
              Kies je betaalmethode ({formatEuroCents(openStubPayment.amountCents)})
            </CardTitle>
            <CardDescription>
              Selecteer hoe je wilt afrekenen en bevestig de proefbetaling om je boeking direct te
              bevestigen.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 pt-5">
            <div
              className="grid gap-3 sm:grid-cols-3"
              role="radiogroup"
              aria-label="Kies betaalmethode voor proefbetaling"
            >
              {SANDBOX_METHODS.map((m, idx) => {
                const active = simMethod === m.id;
                return (
                  <button
                    key={m.id}
                    ref={(el) => {
                      methodRadioRefs.current[idx] = el;
                    }}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => setSimMethod(m.id)}
                    onKeyDown={(e) => handleMethodKeyDown(e, idx)}
                    className={`rounded-xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 ${
                      active
                        ? "border-charcoal bg-charcoal text-canvas shadow-sm"
                        : "border-border-strong bg-canvas text-charcoal hover:border-bronze"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <CreditCardIcon
                        className={`h-4 w-4 ${active ? "text-bronze-soft" : "text-bronze"}`}
                      />
                      {m.recommended ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            active ? "bg-bronze text-canvas" : "bg-bronze-soft text-bronze-ink"
                          }`}
                        >
                          NL favoriet
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-2.5 text-sm font-semibold">{m.label}</p>
                    <p
                      className={`mt-0.5 text-[11px] ${
                        active ? "text-surface-muted" : "text-ink-muted"
                      }`}
                    >
                      {m.sublabel}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <Button
                type="button"
                size="lg"
                variant="charcoal"
                className="h-auto min-h-[48px] w-full whitespace-normal px-4 py-2.5 text-center leading-snug sm:w-auto"
                disabled={busyAction !== null}
                onClick={() => handleStubSimulate(openStubPayment.externalPaymentId, "paid")}
              >
                <LockIcon className="h-4 w-4 shrink-0" />
                <span>
                  {busyAction === "paid"
                    ? "Betaling verwerken..."
                    : `Betaal ${formatEuroCents(openStubPayment.amountCents)} met ${selectedMethodInfo.label}`}
                </span>
                {busyAction !== "paid" ? <ArrowRightIcon className="h-4 w-4 shrink-0" /> : null}
              </Button>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busyAction !== null}
                  onClick={() => handleStubSimulate(openStubPayment.externalPaymentId, "canceled")}
                >
                  Annuleer betaling
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busyAction !== null}
                  onClick={() => handleStubSimulate(openStubPayment.externalPaymentId, "failed")}
                >
                  Simuleer mislukt
                </Button>
              </div>
            </div>

            <PaymentTrustReassurance compact />
          </CardContent>
        </Card>
      ) : null}

      {actionMessage && !actionErrorKind ? (
        <div
          role="status"
          aria-live="polite"
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3.5 text-sm ${
            actionMessage.tone === "error"
              ? "border-terracotta-border bg-terracotta-soft text-terracotta"
              : actionMessage.tone === "warning"
                ? "border-ochre/50 bg-ochre-soft text-charcoal"
                : "border-sage/40 bg-sage-soft text-charcoal"
          }`}
        >
          {actionMessage.tone === "success" ? (
            <CheckCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-sage" />
          ) : (
            <AlertCircleIcon
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                actionMessage.tone === "warning" ? "text-ochre" : "text-terracotta"
              }`}
            />
          )}
          <span>{actionMessage.text}</span>
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        {/* Left: Reservation details & arrival checklist */}
        <Card className="min-w-0">
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="text-xl">{t("detailsTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5 pt-5">
            <dl className="space-y-3 text-sm">
              <div className="flex items-start justify-between gap-3">
                <dt className="flex shrink-0 items-center gap-1.5 text-ink-muted">
                  <CalendarIcon className="h-4 w-4 text-bronze" />
                  Datum
                </dt>
                <dd className="text-right font-medium capitalize text-charcoal">
                  {formatDutchLongDate(startDate)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex shrink-0 items-center gap-1.5 text-ink-muted">
                  <ClockIcon className="h-4 w-4 text-bronze" />
                  Tijdslot (NL)
                </dt>
                <dd className="type-numeric text-right font-semibold tabular-nums text-charcoal">
                  {startTimeNl} – {endTimeNl} ({formatDutchDuration(booking.durationMins)})
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex shrink-0 items-center gap-1.5 text-ink-muted">
                  <UsersIcon className="h-4 w-4 text-bronze" />
                  Gasten
                </dt>
                <dd className="text-right font-medium text-charcoal">
                  {booking.guestCount} {booking.guestCount === 1 ? "persoon" : "personen"} · 100%
                  privé
                </dd>
              </div>
              <div className="border-t border-border/70 pt-3">
                <div className="flex justify-between gap-3">
                  <dt className="shrink-0 text-ink-muted">Naam gast</dt>
                  <dd className="min-w-0 break-words text-right font-medium text-charcoal">
                    {booking.customerName}
                  </dd>
                </div>
                <div className="mt-2 flex justify-between gap-3">
                  <dt className="shrink-0 text-ink-muted">E-mail</dt>
                  <dd className="min-w-0 break-all text-right text-charcoal">
                    {booking.customerEmail}
                  </dd>
                </div>
                {booking.customerPhone ? (
                  <div className="mt-2 flex justify-between gap-3">
                    <dt className="shrink-0 text-ink-muted">Telefoon</dt>
                    <dd className="min-w-0 break-words text-right text-charcoal">
                      {booking.customerPhone}
                    </dd>
                  </div>
                ) : null}
              </div>
            </dl>

            {booking.cancellationPolicy?.type ? (
              <div className="space-y-2 rounded-xl border border-border bg-surface/55 p-3.5">
                <p className="text-xs font-semibold text-charcoal">Annuleringsvoorwaarden</p>
                <CancellationTimeline
                  policyType={booking.cancellationPolicy.type}
                  customPolicy={booking.cancellationPolicy}
                  compact
                />
              </div>
            ) : null}

            {isConfirmed ? (
              <div className="rounded-xl border border-border bg-surface/65 p-4 text-xs text-charcoal-soft">
                <p className="flex items-center gap-1.5 font-semibold text-charcoal">
                  <ShieldCheckIcon className="h-4 w-4 text-sage" />
                  Handig voor je bezoek
                </p>
                <ul className="mt-2 space-y-1.5 text-ink-muted">
                  <li>• Kom 5 tot 10 minuten voor aanvang aan voor een rustige ontvangst.</li>
                  <li>• De suite is volledig privé en vooraf professioneel gereinigd.</li>
                  <li>• Je ontvangt 24 uur en 2 uur voor aanvang een herinnering per e-mail.</li>
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>

        {/* Right: Mathematically Consistent VAT-Inclusive Receipt, Payments & Invoices */}
        <Card className="min-w-0">
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="text-xl">{t("paymentTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-5 text-sm">
            <dl className="type-numeric space-y-2 text-xs">
              <div className="flex justify-between text-charcoal-soft">
                <dt>Privé sauna &amp; gasten (incl. BTW)</dt>
                <dd className="tabular-nums font-medium text-charcoal">
                  {formatEuroCents(receipt.suiteAndGuestsInclVatCents)}
                </dd>
              </div>
              {receipt.extrasCents > 0 ? (
                <div className="flex justify-between text-charcoal-soft">
                  <dt>Extra&apos;s (incl. BTW)</dt>
                  <dd className="tabular-nums font-medium text-charcoal">
                    {formatEuroCents(receipt.extrasCents)}
                  </dd>
                </div>
              ) : null}
              {receipt.effectiveDiscountCents > 0 ? (
                <div className="flex justify-between text-sage">
                  <dt>
                    {booking.appliedDiscount?.kind === "VOUCHER"
                      ? "Cadeaubon"
                      : booking.appliedDiscount?.kind === "REFERRAL"
                        ? "Vriendenkorting"
                        : "Korting"}
                    {booking.appliedDiscount?.code ? ` (${booking.appliedDiscount.code})` : ""}
                  </dt>
                  <dd className="tabular-nums font-medium">
                    −{formatEuroCents(receipt.effectiveDiscountCents)}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between text-charcoal-soft">
                <dt>Reserveringskosten</dt>
                <dd className="font-medium text-sage">Gratis (€ 0,00)</dd>
              </div>
              <div className="flex items-baseline justify-between border-t border-border pt-2.5 text-sm">
                <dt className="font-semibold text-charcoal">Totaalprijs (all-in)</dt>
                <dd className="type-price text-2xl font-normal tabular-nums text-charcoal">
                  {formatEuroCents(receipt.totalCents)}
                </dd>
              </div>
              <div className="flex justify-between text-[11px] text-ink-muted">
                <dt>Waarvan netto excl. BTW</dt>
                <dd className="tabular-nums">{formatEuroCents(receipt.netExclVatCents)}</dd>
              </div>
              <div className="flex justify-between text-[11px] text-ink-muted">
                <dt>Waarvan BTW (21%)</dt>
                <dd className="tabular-nums">{formatEuroCents(receipt.vatCents)}</dd>
              </div>
              <div className="flex justify-between border-t border-border/70 pt-2 text-sm">
                <dt className="text-ink-muted">Betaald</dt>
                <dd className="font-semibold tabular-nums text-sage">
                  {booking.totalCents === 0 && booking.discountCents > 0
                    ? "Volledig gedekt"
                    : formatEuroCents(effectivePaidCents)}
                </dd>
              </div>
              {remainingCents > 0 &&
              (booking.status === "PENDING_PAYMENT" || booking.status === "CONFIRMED") ? (
                <div className="flex justify-between text-sm">
                  <dt className="text-ink-muted">Openstaand bedrag</dt>
                  <dd className="font-semibold tabular-nums text-ochre">
                    {formatEuroCents(remainingCents)}
                  </dd>
                </div>
              ) : null}
            </dl>

            {!openStubPayment &&
            remainingCents > 0 &&
            (booking.status === "PENDING_PAYMENT" || booking.status === "CONFIRMED") ? (
              isPendingWithExpiredHold ? (
                <div className="space-y-2 rounded-xl border border-terracotta/40 bg-terracotta-soft p-3.5 text-xs text-terracotta">
                  <p>
                    Je tijdelijke reservering is verlopen. Kies opnieuw een beschikbaar tijdslot om
                    te boeken.
                  </p>
                  <Button asChild size="sm" variant="outline" className="w-full">
                    <Link href={`/sauna/${booking.locationSlug}`}>Kies een nieuw tijdslot</Link>
                  </Button>
                </div>
              ) : canStartNewPayment ? (
                <Button
                  type="button"
                  size="md"
                  className="w-full"
                  disabled={busyAction !== null}
                  onClick={handleStartRemainingPayment}
                >
                  <LockIcon className="h-4 w-4" />
                  <span>
                    {busyAction === "retry"
                      ? "Betaling starten..."
                      : isInitialDepositCharge
                        ? `Betaal aanbetaling (${formatEuroCents(nextChargeCents)})`
                        : booking.status === "CONFIRMED"
                          ? `Betaal restbedrag (${formatEuroCents(nextChargeCents)})`
                          : `Betaal openstaand bedrag (${formatEuroCents(nextChargeCents)})`}
                  </span>
                </Button>
              ) : null
            ) : null}

            {booking.payments.length > 0 ? (
              <div className="border-t border-border pt-3">
                <p className="text-xs font-semibold text-charcoal">Betalingsoverzicht</p>
                <ul className="mt-2 space-y-1.5 text-xs text-ink-muted">
                  {booking.payments.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-surface/60 px-3 py-2"
                    >
                      <span>
                        <strong className="font-medium uppercase text-charcoal">
                          {p.method ?? p.provider}
                        </strong>
                        {p.paidAt ? ` · ${formatAmsterdamDateTime(new Date(p.paidAt))}` : ""}
                      </span>
                      <span className="tabular-nums font-medium text-charcoal">
                        {formatEuroCents(p.amountCents)} ({p.status})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {booking.invoices.length > 0 ? (
              <div className="border-t border-border pt-3">
                <p className="text-xs font-semibold text-charcoal">Facturen</p>
                <ul className="mt-1.5 space-y-1 text-xs text-ink-muted">
                  {booking.invoices.map((inv) => (
                    <li key={inv.id} className="flex justify-between">
                      <span>
                        {inv.invoiceNumber} ({inv.invoiceType})
                      </span>
                      <span className="tabular-nums font-medium text-charcoal">
                        {formatEuroCents(inv.totalCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {booking.refunds.length > 0 ? (
              <div className="border-t border-border pt-3">
                <p className="text-xs font-semibold text-charcoal">Terugbetalingen</p>
                <ul className="mt-1.5 space-y-1 text-xs text-ink-muted">
                  {booking.refunds.map((r) => (
                    <li key={r.id} className="flex justify-between">
                      <span>{r.reason}</span>
                      <span className="tabular-nums font-medium text-charcoal">
                        {formatEuroCents(r.amountCents)} ({r.status})
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
