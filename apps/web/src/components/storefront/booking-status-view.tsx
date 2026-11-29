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
import { formatAmsterdamDateTime, formatEuroCents } from "@privesauna/shared";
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
  ApiErrorState,
  BookingStatusSkeleton,
  PaymentFailedState,
} from "./states";

const GUEST_TOKEN_STORAGE_KEY = "eigensauna_guest_session_token";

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
    guestStartUtc: string;
    guestEndUtc: string;
    durationMins: number;
    guestCount: number;
    status: string;
    subtotalCents: number;
    extrasCents: number;
    vatCents: number;
    totalCents: number;
    depositDueCents: number;
    amountPaidCents: number;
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

const STATUS_BADGE: Record<
  string,
  { label: string; tone: "sage" | "bronze" | "ochre" | "terracotta" | "sand" }
> = {
  CONFIRMED: { label: "Bevestigd", tone: "sage" },
  COMPLETED: { label: "Afgerond", tone: "sage" },
  PENDING_PAYMENT: { label: "Wacht op betaling", tone: "ochre" },
  CANCELLED_BY_CUSTOMER: { label: "Geannuleerd door jou", tone: "sand" },
  CANCELLED_BY_PARTNER: { label: "Geannuleerd door locatie", tone: "terracotta" },
  CANCELLED_BY_ADMIN: { label: "Geannuleerd", tone: "terracotta" },
  EXPIRED: { label: "Verlopen", tone: "terracotta" },
  REFUNDED: { label: "Terugbetaald", tone: "bronze" },
};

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
  const [data, setData] = React.useState<BookingDetailPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<ClassifiedCheckoutError | null>(null);
  const [errorKind, setErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const [simMethod, setSimMethod] = React.useState<"ideal" | "bancontact" | "creditcard">("ideal");
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [actionMessage, setActionMessage] = React.useState<string | null>(null);
  const [actionErrorKind, setActionErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const [failedAction, setFailedAction] = React.useState<BookingFailedAction | null>(null);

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
        setActionMessage(json.error?.message ?? "Sandbox-simulatie mislukt.");
        return;
      }
      const reconciledOutcome = json.reconciled?.outcome;
      if (reconciledOutcome === "AUTO_REFUNDED") {
        setActionMessage(
          "Het tijdslot was niet meer beschikbaar; de sandbox-betaling is automatisch terugbetaald.",
        );
      } else if (
        reconciledOutcome === "BOOKING_CONFIRMED" ||
        reconciledOutcome === "LATE_PAYMENT_REACQUIRED"
      ) {
        setActionMessage("Sandbox-betaling geslaagd. Je boeking is direct bevestigd.");
      } else if (outcome === "paid") {
        setActionMessage("Sandbox-betaling verwerkt.");
      } else {
        setActionMessage(null);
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
      setActionMessage(err instanceof Error ? err.message : "Simulatie mislukt.");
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
          "idempotency-key": `pay-${data.booking.id}-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({
          locale,
          ...(token ? { sessionToken: token } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        payment?: { checkoutUrl: string | null };
        error?: { message?: string };
      };
      if (!res.ok || !json.payment) {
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
        setActionMessage(json.error?.message ?? "Nieuwe betaling starten mislukt.");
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
      setActionMessage(err instanceof Error ? err.message : "Betaling starten mislukt.");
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
  const badge = STATUS_BADGE[booking.status] ?? { label: booking.status, tone: "sand" as const };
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
  const canStartNewPayment =
    !hasOpenPayment &&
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

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <CheckoutStepHeader currentStep={3} />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Badge tone={badge.tone}>{badge.label}</Badge>
          <h1 className="mt-2 break-words font-serif text-2xl text-charcoal sm:text-3xl">
            Boeking {booking.bookingNumber}
          </h1>
          <p className="text-sm text-ink-muted">
            {booking.locationName} · {booking.suiteName} ({booking.locationCity})
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/account">Mijn boekingen</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/sauna/${booking.locationSlug}`}>Bekijk locatie</Link>
          </Button>
        </div>
      </div>

      {paymentFailure ? (
        <PaymentFailedState
          failure={paymentFailure}
          bookingNumber={booking.bookingNumber}
          locationSlug={booking.locationSlug}
          remainingCents={remainingCents}
          retrying={busyAction === "retry"}
          onRetryPayment={paymentFailure.canRetry ? handleStartRemainingPayment : undefined}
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
        <Card className="border-bronze bg-bronze-soft/50">
          <CardHeader>
            <Badge tone="bronze" className="w-fit">
              Lokale sandbox-betaling (geen echte betaling)
            </Badge>
            <CardTitle className="text-xl sm:text-2xl">
              Rond je proefbetaling af ({formatEuroCents(openStubPayment.amountCents)})
            </CardTitle>
            <CardDescription>
              EigenSauna draait lokaal in stub-modus. Kies een betaalmethode en simuleer het
              resultaat van de Mollie Hosted Checkout.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "ideal", label: "iDEAL" },
                  { id: "bancontact", label: "Bancontact" },
                  { id: "creditcard", label: "Kaart / Apple Pay" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSimMethod(m.id)}
                  className={`rounded-md border px-4 py-2 text-xs font-medium transition-colors ${
                    simMethod === m.id
                      ? "border-charcoal bg-charcoal text-surface-elevated"
                      : "border-border-strong bg-surface-elevated text-charcoal"
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:gap-3">
              <Button
                type="button"
                className="h-auto min-h-11 w-full whitespace-normal px-4 py-2.5 text-center leading-snug sm:w-auto"
                disabled={busyAction !== null}
                onClick={() => handleStubSimulate(openStubPayment.externalPaymentId, "paid")}
              >
                {busyAction === "paid" ? "Verwerken..." : "Betaal succesvol (sandbox)"}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={busyAction !== null}
                onClick={() => handleStubSimulate(openStubPayment.externalPaymentId, "canceled")}
              >
                Annuleer betaling
              </Button>
              <Button
                type="button"
                variant="outline"
                className="w-full sm:w-auto"
                disabled={busyAction !== null}
                onClick={() => handleStubSimulate(openStubPayment.externalPaymentId, "failed")}
              >
                Simuleer mislukt
              </Button>
            </div>

            <PaymentTrustReassurance compact />
          </CardContent>
        </Card>
      ) : null}

      {actionMessage && !actionErrorKind ? (
        <div className="rounded-lg border border-sage/40 bg-sage-soft px-4 py-3 text-sm text-charcoal">
          {actionMessage}
        </div>
      ) : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-xl">Reserveringsdetails</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-muted">Aankomst</dt>
                <dd className="text-right font-medium text-charcoal">
                  {formatAmsterdamDateTime(new Date(booking.guestStartUtc))}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-muted">Vertrek</dt>
                <dd className="text-right font-medium text-charcoal">
                  {formatAmsterdamDateTime(new Date(booking.guestEndUtc))}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-muted">Duur</dt>
                <dd className="text-right text-charcoal">{booking.durationMins / 60} uur</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-muted">Gasten</dt>
                <dd className="text-right text-charcoal">{booking.guestCount} personen</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-muted">Gast</dt>
                <dd className="break-words text-right text-charcoal">{booking.customerName}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-muted">E-mail</dt>
                <dd className="break-all text-right text-charcoal">{booking.customerEmail}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle className="text-xl">Betaling &amp; factuur</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <dl className="space-y-2">
              <div className="flex justify-between">
                <dt className="text-ink-muted">Totaalprijs (incl. BTW)</dt>
                <dd className="font-serif text-lg text-charcoal">
                  {formatEuroCents(booking.totalCents)}
                </dd>
              </div>
              <div className="flex justify-between text-xs text-ink-muted">
                <dt>Waarvan BTW (21%)</dt>
                <dd>{formatEuroCents(booking.vatCents)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-muted">Betaald</dt>
                <dd className="font-medium text-sage">
                  {formatEuroCents(booking.amountPaidCents)}
                </dd>
              </div>
              {remainingCents > 0 &&
              (booking.status === "PENDING_PAYMENT" || booking.status === "CONFIRMED") ? (
                <div className="flex justify-between">
                  <dt className="text-ink-muted">Openstaand bedrag</dt>
                  <dd className="font-medium text-ochre">{formatEuroCents(remainingCents)}</dd>
                </div>
              ) : null}
            </dl>

            {canStartNewPayment ? (
              <Button
                type="button"
                size="sm"
                className="w-full"
                disabled={busyAction !== null}
                onClick={handleStartRemainingPayment}
              >
                {busyAction === "retry"
                  ? "Betaling starten..."
                  : `Betaal openstaand bedrag (${formatEuroCents(remainingCents)})`}
              </Button>
            ) : null}

            {booking.invoices.length > 0 ? (
              <div className="border-t border-border pt-3">
                <p className="text-xs font-medium text-charcoal">Facturen</p>
                <ul className="mt-1.5 space-y-1 text-xs text-ink-muted">
                  {booking.invoices.map((inv) => (
                    <li key={inv.id} className="flex justify-between">
                      <span>
                        {inv.invoiceNumber} ({inv.invoiceType})
                      </span>
                      <span>{formatEuroCents(inv.totalCents)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {booking.refunds.length > 0 ? (
              <div className="border-t border-border pt-3">
                <p className="text-xs font-medium text-charcoal">Terugbetalingen</p>
                <ul className="mt-1.5 space-y-1 text-xs text-ink-muted">
                  {booking.refunds.map((r) => (
                    <li key={r.id} className="flex justify-between">
                      <span>{r.reason}</span>
                      <span>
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
