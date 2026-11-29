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
  Input,
  Label,
} from "@privesauna/ui";
import { formatAmsterdamDateTime, formatEuroCents } from "@privesauna/shared";
import { Link, useRouter } from "@/i18n/navigation";
import {
  AllInPricingSummary,
  CancellationTimelineCard,
  CheckoutErrorRecovery,
  CheckoutStepHeader,
  HoldCountdownBanner,
  PaymentTrustReassurance,
} from "@/components/storefront/checkout-trust-chrome";
import {
  buildAllInPricingSummary,
  classifyCheckoutError,
  type ClassifiedCheckoutError,
} from "@/lib/checkout-trust";
import {
  classifyApiError,
  isOfflineOrServerError,
  resolveCheckoutLoadState,
  type StorefrontErrorKind,
} from "@/lib/storefront-states";
import {
  ApiErrorState,
  CheckoutSkeleton,
  ExpiredHoldState,
} from "./states";

const GUEST_TOKEN_STORAGE_KEY = "eigensauna_guest_session_token";

interface HoldPayload {
  id: string;
  status: string;
  suiteId: string;
  suiteName: string;
  locationSlug: string;
  locationName: string;
  locationCity: string;
  cancellationPolicyType: string;
  depositBps: number;
  guestStartUtc: string;
  guestEndUtc: string;
  durationMins: number;
  guestCount: number;
  totalCents: number;
  pricing: {
    baseDurationPriceCents?: number;
    extraGuestsCents?: number;
    extrasCents?: number;
    discountCents?: number;
    vatCents?: number;
    totalCents?: number;
  };
  expiresAtUtc: string;
  remainingSeconds: number;
  booking: { id: string; bookingNumber: string; status: string } | null;
}

export function CheckoutFunnel({
  holdId,
  initialUser,
}: {
  holdId: string;
  initialUser: { name: string; email: string } | null;
}) {
  const router = useRouter();
  const locale = useLocale();
  const t = useTranslations("checkoutTrust");
  const tLoading = useTranslations("states.loading");
  const tApiError = useTranslations("states.apiError");
  const tHoldAccess = useTranslations("states.holdAccess");
  const [hold, setHold] = React.useState<HoldPayload | null>(null);
  const [remainingSeconds, setRemainingSeconds] = React.useState<number>(0);
  const [holdTotalSeconds, setHoldTotalSeconds] = React.useState<number>(720);
  const deadlineMsRef = React.useRef<number | null>(null);

  const [loading, setLoading] = React.useState<boolean>(true);
  const [loadError, setLoadError] = React.useState<ClassifiedCheckoutError | null>(null);
  const [loadErrorMessage, setLoadErrorMessage] = React.useState<string | null>(null);
  const [loadErrorKind, setLoadErrorKind] = React.useState<StorefrontErrorKind | null>(null);

  const [customerName, setCustomerName] = React.useState<string>(initialUser?.name ?? "");
  const [customerEmail, setCustomerEmail] = React.useState<string>(initialUser?.email ?? "");
  const [customerPhone, setCustomerPhone] = React.useState<string>("");
  const [notes, setNotes] = React.useState<string>("");
  const [acceptedTerms, setAcceptedTerms] = React.useState<boolean>(false);
  const [termsValidationError, setTermsValidationError] = React.useState<boolean>(false);
  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [releasing, setReleasing] = React.useState<boolean>(false);
  const [submitError, setSubmitError] = React.useState<ClassifiedCheckoutError | null>(null);
  const [submitErrorKind, setSubmitErrorKind] = React.useState<StorefrontErrorKind | null>(null);

  const loadHold = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setLoadErrorMessage(null);
    setLoadErrorKind(null);

    const token =
      typeof window !== "undefined" ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY) : null;

    try {
      const res = await fetch(`/api/v1/holds/${encodeURIComponent(holdId)}`, {
        cache: "no-store",
        headers: token ? { "x-session-token": token } : {},
      });
      const json = (await res.json().catch(() => ({}))) as {
        hold?: HoldPayload;
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.hold) {
        const kind = classifyApiError({
          status: res.status,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        });
        setLoadErrorKind(kind);
        setLoadErrorMessage(json.error?.message ?? null);
        setLoadError(
          classifyCheckoutError({
            status: res.status,
            code: json.error?.code,
            message: json.error?.message,
            stage: "load",
          }),
        );
        return;
      }

      const safeRemaining = Math.max(0, Math.floor(json.hold.remainingSeconds));
      deadlineMsRef.current = Date.now() + safeRemaining * 1000;
      setHold(json.hold);
      setRemainingSeconds(safeRemaining);
      setHoldTotalSeconds(Math.max(720, safeRemaining));
    } catch (err: unknown) {
      const kind = classifyApiError({
        error: err,
        isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
      });
      setLoadErrorKind(kind);
      setLoadErrorMessage(err instanceof Error ? err.message : null);
      setLoadError(
        classifyCheckoutError({
          message: err instanceof Error ? err.message : undefined,
          stage: "load",
        }),
      );
    } finally {
      setLoading(false);
    }
  }, [holdId]);

  React.useEffect(() => {
    void loadHold();
  }, [loadHold]);

  React.useEffect(() => {
    if (!hold || hold.status !== "ACTIVE") return;
    const deadlineMs =
      deadlineMsRef.current ?? new Date(hold.expiresAtUtc).getTime();

    const timer = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setRemainingSeconds(next);
      if (next <= 0) {
        setHold((prev) => (prev ? { ...prev, status: "EXPIRED" } : prev));
        window.clearInterval(timer);
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hold]);

  async function submitCheckout() {
    if (!hold || hold.status !== "ACTIVE") return;
    if (!acceptedTerms) {
      setTermsValidationError(true);
      return;
    }

    setTermsValidationError(false);
    setSubmitting(true);
    setSubmitError(null);
    setSubmitErrorKind(null);

    try {
      const sessionToken =
        typeof window !== "undefined"
          ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY) ?? undefined
          : undefined;

      const bookingRes = await fetch("/api/v1/bookings", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `book-${hold.id}`,
        },
        body: JSON.stringify({
          holdId: hold.id,
          customerName: customerName.trim(),
          customerEmail: customerEmail.trim(),
          ...(customerPhone.trim() ? { customerPhone: customerPhone.trim() } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(sessionToken ? { sessionToken } : {}),
        }),
      });
      const bookingJson = (await bookingRes.json().catch(() => ({}))) as {
        booking?: { id: string; bookingNumber: string };
        error?: { code?: string; message?: string };
      };
      if (!bookingRes.ok || !bookingJson.booking) {
        const classified = classifyCheckoutError({
          status: bookingRes.status,
          code: bookingJson.error?.code,
          message: bookingJson.error?.message,
          stage: "booking",
        });
        if (classified.kind === "hold_expired") {
          setHold((prev) => (prev ? { ...prev, status: "EXPIRED" } : prev));
          setRemainingSeconds(0);
        }
        setSubmitErrorKind(
          classifyApiError({
            status: bookingRes.status,
            isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
          }),
        );
        setSubmitError(classified);
        return;
      }

      const paymentRes = await fetch(`/api/v1/bookings/${bookingJson.booking.id}/payments`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `pay-${bookingJson.booking.id}-initial`,
        },
        body: JSON.stringify({
          locale,
          ...(sessionToken ? { sessionToken } : {}),
        }),
      });
      const paymentJson = (await paymentRes.json().catch(() => ({}))) as {
        payment?: { id: string; checkoutUrl: string | null };
        error?: { code?: string; message?: string };
      };
      if (!paymentRes.ok || !paymentJson.payment) {
        setSubmitErrorKind(
          classifyApiError({
            status: paymentRes.status,
            isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
          }),
        );
        setSubmitError(
          classifyCheckoutError({
            status: paymentRes.status,
            code: paymentJson.error?.code,
            message: paymentJson.error?.message,
            stage: "payment",
          }),
        );
        return;
      }

      if (paymentJson.payment.checkoutUrl) {
        window.location.assign(paymentJson.payment.checkoutUrl);
      } else {
        router.push(`/boekingen/${bookingJson.booking.id}`);
      }
    } catch (err) {
      setSubmitErrorKind(
        classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        }),
      );
      setSubmitError(
        classifyCheckoutError({
          message: err instanceof Error ? err.message : undefined,
          stage: "booking",
        }),
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleCheckoutSubmit(event: React.FormEvent) {
    event.preventDefault();
    void submitCheckout();
  }

  async function handleReleaseHold() {
    if (!hold) return;
    setReleasing(true);
    try {
      const token =
        typeof window !== "undefined"
          ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY)
          : null;
      await fetch(`/api/v1/holds/${encodeURIComponent(hold.id)}`, {
        method: "DELETE",
        headers: token ? { "x-session-token": token } : {},
      });
      router.push(`/sauna/${hold.locationSlug}`);
    } catch (err) {
      setSubmitErrorKind(
        classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        }),
      );
      setSubmitError(
        classifyCheckoutError({
          message: err instanceof Error ? err.message : undefined,
          stage: "release",
        }),
      );
    } finally {
      setReleasing(false);
    }
  }

  if (loading) {
    return <CheckoutSkeleton label={tLoading("checkout")} />;
  }

  if (loadError || !hold) {
    const resolution = resolveCheckoutLoadState(loadErrorKind);

    if (resolution === "api_error") {
      return (
        <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
          <CheckoutStepHeader currentStep={2} />
          <ApiErrorState
            kind={loadErrorKind ?? "server"}
            variant="panel"
            retrying={loading}
            onRetry={() => void loadHold()}
            secondaryHref="/zoeken"
            secondaryLabel={tApiError("searchCta")}
          />
        </div>
      );
    }

    if (resolution === "missing") {
      return (
        <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
          <CheckoutStepHeader currentStep={2} />
          <ExpiredHoldState missing />
        </div>
      );
    }

    if (resolution === "forbidden") {
      return (
        <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
          <CheckoutStepHeader currentStep={2} />
          <Card className="border-border-strong bg-surface-elevated shadow-[var(--ps-shadow-soft)]">
            <CardHeader className="space-y-2">
              <p className="type-kicker text-bronze-ink">{tHoldAccess("kicker")}</p>
              <CardTitle className="font-serif text-2xl font-normal text-charcoal">
                {tHoldAccess("title")}
              </CardTitle>
              <CardDescription className="text-sm leading-relaxed text-charcoal-soft">
                {loadErrorMessage ?? tHoldAccess("description")}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button asChild variant="charcoal">
                <Link href="/inloggen">{tHoldAccess("signInCta")}</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/zoeken">{tHoldAccess("searchCta")}</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      );
    }

    const fallbackError =
      loadError ??
      classifyCheckoutError({
        status: 400,
        message: loadErrorMessage ?? undefined,
        stage: "load",
      });

    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <CheckoutStepHeader currentStep={2} />
        <CheckoutErrorRecovery
          error={fallbackError}
          variant="card"
          onRetry={() => void loadHold()}
        />
      </div>
    );
  }

  if (hold.booking) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <CheckoutStepHeader currentStep={3} />
        <Card>
          <CardHeader>
            <Badge tone="sage" className="w-fit">
              {t("form.alreadyBookedBadge")}
            </Badge>
            <CardTitle>
              {t("form.alreadyBookedTitle", { number: hold.booking.bookingNumber })}
            </CardTitle>
            <CardDescription>
              {t("form.alreadyBookedBody", { status: hold.booking.status })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <Link href={`/boekingen/${hold.booking.id}`}>{t("form.goToBooking")}</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isExpired = hold.status !== "ACTIVE" || remainingSeconds <= 0;
  const pricingSummary = buildAllInPricingSummary({
    pricing: hold.pricing,
    totalCents: hold.totalCents,
    depositBps: hold.depositBps,
  });

  const hoursFormatted =
    hold.durationMins % 60 === 0
      ? String(hold.durationMins / 60)
      : (hold.durationMins / 60).toFixed(1).replace(".", ",");

  if (isExpired) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <CheckoutStepHeader currentStep={2} />
        <ExpiredHoldState
          hold={{
            locationName: hold.locationName,
            locationSlug: hold.locationSlug,
            locationCity: hold.locationCity,
            suiteName: hold.suiteName,
            guestStartUtc: hold.guestStartUtc,
            durationMins: hold.durationMins,
            guestCount: hold.guestCount,
          }}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <CheckoutStepHeader currentStep={2} />

      <HoldCountdownBanner
        remainingSeconds={remainingSeconds}
        totalSeconds={holdTotalSeconds}
      />

      <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
        <div className="min-w-0 space-y-5">
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle className="text-2xl">{t("form.title")}</CardTitle>
              <CardDescription>{t("form.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCheckoutSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="checkout-name">{t("form.nameLabel")}</Label>
                  <Input
                    id="checkout-name"
                    required
                    minLength={2}
                    autoComplete="name"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder={t("form.namePlaceholder")}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="checkout-email">{t("form.emailLabel")}</Label>
                  <Input
                    id="checkout-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder={t("form.emailPlaceholder")}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="checkout-phone">{t("form.phoneLabel")}</Label>
                  <Input
                    id="checkout-phone"
                    type="tel"
                    autoComplete="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder={t("form.phonePlaceholder")}
                  />
                  <p className="text-[11px] text-ink-muted">{t("form.phoneHint")}</p>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="checkout-notes">{t("form.notesLabel")}</Label>
                  <textarea
                    id="checkout-notes"
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={t("form.notesPlaceholder")}
                    className="w-full rounded-md border border-border-strong bg-surface-elevated px-3.5 py-2 text-sm text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                  />
                </div>

                <label
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3.5 text-xs text-charcoal-soft transition-colors ${
                    termsValidationError
                      ? "border-terracotta/50 bg-terracotta-soft/70"
                      : "border-border bg-surface/50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => {
                      setAcceptedTerms(e.target.checked);
                      if (e.target.checked) setTermsValidationError(false);
                    }}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--ps-bronze)]"
                  />
                  <span>
                    {t("form.termsPrefix")}{" "}
                    <strong className="text-charcoal">{hold.locationName}</strong>.
                  </span>
                </label>

                {termsValidationError ? (
                  <p role="alert" className="text-xs font-medium text-terracotta">
                    {t("form.termsRequired")}
                  </p>
                ) : null}

                {submitError ? (
                  isOfflineOrServerError(submitErrorKind) ? (
                    <ApiErrorState
                      kind={submitErrorKind ?? "server"}
                      variant="inline"
                      retrying={submitting}
                      onRetry={() => void submitCheckout()}
                    />
                  ) : (
                    <CheckoutErrorRecovery
                      error={submitError}
                      locationSlug={hold.locationSlug}
                      onRetry={() => void submitCheckout()}
                    />
                  )
                ) : null}

                <div className="flex flex-col gap-3 pt-2 sm:flex-row">
                  <Button
                    type="submit"
                    size="lg"
                    className="h-auto min-h-12 w-full whitespace-normal px-4 py-2.5 text-center leading-snug sm:flex-1"
                    disabled={submitting}
                  >
                    {submitting
                      ? t("form.submitLoading")
                      : pricingSummary.depositDueCents > 0
                        ? t("form.submitDeposit", {
                            amount: formatEuroCents(pricingSummary.depositDueCents),
                          })
                        : t("form.submitFull", {
                            amount: formatEuroCents(pricingSummary.totalCents),
                          })}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="h-auto min-h-12 w-full whitespace-normal px-4 py-2.5 text-center leading-snug sm:w-auto sm:shrink-0"
                    disabled={releasing || submitting}
                    onClick={handleReleaseHold}
                  >
                    {releasing ? t("form.releasingHold") : t("form.releaseHold")}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <PaymentTrustReassurance />
        </div>

        <Card className="min-w-0 bg-surface/60 lg:sticky lg:top-24">
          <CardHeader>
            <Badge tone="bronze" className="w-fit">
              {t("summary.badge")}
            </Badge>
            <CardTitle className="text-xl">{hold.locationName}</CardTitle>
            <CardDescription>
              {hold.suiteName} · {hold.locationCity}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 text-sm">
            <dl className="space-y-2 border-b border-border pb-4 text-xs">
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-muted">{t("summary.arrival")}</dt>
                <dd className="text-right font-medium text-charcoal">
                  {formatAmsterdamDateTime(new Date(hold.guestStartUtc))}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-muted">{t("summary.duration")}</dt>
                <dd className="text-right font-medium text-charcoal">
                  {t("summary.hoursUnit", { hours: hoursFormatted })}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-muted">{t("summary.guests")}</dt>
                <dd className="text-right font-medium text-charcoal">
                  {hold.guestCount === 1
                    ? t("summary.guestSingular")
                    : t("summary.guestPlural", { count: hold.guestCount })}
                </dd>
              </div>
            </dl>

            <AllInPricingSummary
              pricing={hold.pricing}
              totalCents={hold.totalCents}
              depositBps={hold.depositBps}
            />

            <CancellationTimelineCard
              policyType={hold.cancellationPolicyType}
              guestStartUtc={hold.guestStartUtc}
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
