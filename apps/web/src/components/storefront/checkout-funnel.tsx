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
import { formatAmsterdamDateTime, formatAmsterdamTime } from "@privesauna/shared/format";
import { formatEuroCents } from "@privesauna/shared/money";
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
  MAX_CHECKOUT_NOTES_LENGTH,
  validateCheckoutFields,
  type CheckoutFieldErrors,
} from "@/lib/booking-funnel-helpers";
import {
  classifyApiError,
  isOfflineOrServerError,
  resolveCheckoutLoadState,
  type StorefrontErrorKind,
} from "@/lib/storefront-states";
import { formatDurationNl } from "@/lib/storefront-shared";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CalendarIcon,
  ClockIcon,
  LockIcon,
  MapPinIcon,
  UsersIcon,
} from "./booking-funnel-chrome";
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
  partnerOrgId?: string;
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
    vatRateBps?: number;
    vatCents?: number;
    totalCents?: number;
  };
  expiresAtUtc: string;
  remainingSeconds: number;
  booking: { id: string; bookingNumber: string; status: string } | null;
}

interface AppliedDiscount {
  kind: "PROMO" | "VOUCHER" | "REFERRAL";
  code: string;
  description: string;
  discountCents: number;
  finalCents: number;
  remainingAfterCents?: number;
}

// Isolated 1Hz countdown wrapper so ticking never re-renders the checkout form inputs (INP).
const LiveHoldCountdownBanner = React.memo(function LiveHoldCountdownBanner({
  expiresAtUtc,
  initialRemainingSeconds,
  totalSeconds,
  isExpired,
  onExpire,
}: {
  expiresAtUtc: string;
  initialRemainingSeconds: number;
  totalSeconds: number;
  isExpired: boolean;
  onExpire: () => void;
}) {
  const [remainingSeconds, setRemainingSeconds] = React.useState<number>(initialRemainingSeconds);

  React.useEffect(() => {
    setRemainingSeconds(initialRemainingSeconds);
  }, [initialRemainingSeconds, expiresAtUtc]);

  React.useEffect(() => {
    if (isExpired) return;
    const deadlineMs = Date.now() + Math.max(0, Math.floor(initialRemainingSeconds)) * 1000;
    const timer = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setRemainingSeconds(next);
      if (next <= 0) {
        window.clearInterval(timer);
        onExpire();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAtUtc, initialRemainingSeconds, isExpired, onExpire]);

  return (
    <HoldCountdownBanner
      remainingSeconds={isExpired ? 0 : remainingSeconds}
      totalSeconds={totalSeconds}
    />
  );
});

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
  const bookingT = useTranslations("booking");
  const [hold, setHold] = React.useState<HoldPayload | null>(null);
  const [holdTotalSeconds, setHoldTotalSeconds] = React.useState<number>(720);
  const [loading, setLoading] = React.useState<boolean>(true);
  const [loadError, setLoadError] = React.useState<ClassifiedCheckoutError | null>(null);
  const [loadErrorMessage, setLoadErrorMessage] = React.useState<string | null>(null);
  const [loadErrorKind, setLoadErrorKind] = React.useState<StorefrontErrorKind | null>(null);

  const [customerName, setCustomerName] = React.useState<string>(initialUser?.name ?? "");
  const [customerEmail, setCustomerEmail] = React.useState<string>(initialUser?.email ?? "");
  const [customerPhone, setCustomerPhone] = React.useState<string>("");
  const [notes, setNotes] = React.useState<string>("");
  const [acceptedTerms, setAcceptedTerms] = React.useState<boolean>(false);
  const [fieldErrors, setFieldErrors] = React.useState<CheckoutFieldErrors>({});
  const [validationBanner, setValidationBanner] = React.useState<boolean>(false);
  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [releasing, setReleasing] = React.useState<boolean>(false);
  const [submitError, setSubmitError] = React.useState<ClassifiedCheckoutError | null>(null);
  const [submitErrorKind, setSubmitErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const termsCheckboxRef = React.useRef<HTMLInputElement | null>(null);

  const [discountInput, setDiscountInput] = React.useState<string>("");
  const [validatingDiscount, setValidatingDiscount] = React.useState<boolean>(false);
  const [discountError, setDiscountError] = React.useState<string | null>(null);
  const [appliedDiscount, setAppliedDiscount] = React.useState<AppliedDiscount | null>(null);

  const loadAbortRef = React.useRef<AbortController | null>(null);

  const loadHold = React.useCallback(async () => {
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;

    setLoading(true);
    setLoadError(null);
    setLoadErrorMessage(null);
    setLoadErrorKind(null);

    const token =
      typeof window !== "undefined" ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY) : null;

    try {
      const res = await fetch(`/api/v1/holds/${encodeURIComponent(holdId)}`, {
        cache: "no-store",
        signal: controller.signal,
        headers: token ? { "x-session-token": token } : {},
      });
      const json = (await res.json().catch(() => ({}))) as {
        hold?: HoldPayload;
        error?: { code?: string; message?: string };
      };
      if (controller.signal.aborted) return;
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
      setHold(json.hold);
      setHoldTotalSeconds(Math.max(720, safeRemaining));
    } catch (err: unknown) {
      if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
        return;
      }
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
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [holdId]);

  React.useEffect(() => {
    void loadHold();
    return () => {
      loadAbortRef.current?.abort();
    };
  }, [loadHold]);

  const handleHoldExpired = React.useCallback(() => {
    setHold((prev) => (prev ? { ...prev, status: "EXPIRED", remainingSeconds: 0 } : prev));
  }, []);

  async function handleApplyDiscount() {
    if (!hold) return;
    const trimmed = discountInput.trim();
    if (!trimmed) {
      setDiscountError("Voer een kortings-, cadeaubon- of vriendencode in.");
      return;
    }

    setValidatingDiscount(true);
    setDiscountError(null);
    try {
      const res = await fetch("/api/v1/promos/validate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: trimmed,
          subtotalCents: hold.totalCents,
          ...(hold.partnerOrgId ? { partnerOrgId: hold.partnerOrgId } : {}),
          ...(customerEmail.trim() ? { customerEmail: customerEmail.trim() } : {}),
        }),
      });
      const json = (await res.json()) as Partial<AppliedDiscount> & {
        error?: { message?: string };
      };
      if (
        !res.ok ||
        !json.code ||
        json.discountCents === undefined ||
        json.finalCents === undefined ||
        !json.kind
      ) {
        throw new Error(json.error?.message ?? "Code kon niet worden toegepast.");
      }
      setAppliedDiscount({
        kind: json.kind,
        code: json.code,
        description: json.description ?? "Korting toegepast",
        discountCents: json.discountCents,
        finalCents: json.finalCents,
        ...(json.remainingAfterCents !== undefined
          ? { remainingAfterCents: json.remainingAfterCents }
          : {}),
      });
      setDiscountInput(json.code);
    } catch (err) {
      setAppliedDiscount(null);
      setDiscountError(err instanceof Error ? err.message : "Code ongeldig.");
    } finally {
      setValidatingDiscount(false);
    }
  }

  function handleRemoveDiscount() {
    setAppliedDiscount(null);
    setDiscountError(null);
    setDiscountInput("");
  }

  async function submitCheckout() {
    if (!hold || hold.status !== "ACTIVE") return;
    const errors = validateCheckoutFields({
      name: customerName,
      email: customerEmail,
      phone: customerPhone,
      acceptedTerms,
    });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setValidationBanner(true);
      if (errors.terms && !errors.name && !errors.email && !errors.phone) {
        termsCheckboxRef.current?.focus();
      }
      return;
    }

    setValidationBanner(false);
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
          ...(appliedDiscount ? { discountCode: appliedDiscount.code } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
          ...(sessionToken ? { sessionToken } : {}),
        }),
      });
      const bookingJson = (await bookingRes.json().catch(() => ({}))) as {
        booking?: { id: string; bookingNumber: string; status: string; totalCents: number };
        error?: { code?: string; message?: string };
      };
      if (!bookingRes.ok || !bookingJson.booking) {
        const classified = classifyCheckoutError({
          status: bookingRes.status,
          code: bookingJson.error?.code,
          message: bookingJson.error?.message,
          stage: "booking",
        });
        if (
          classified.kind === "hold_expired" ||
          bookingRes.status === 410 ||
          bookingJson.error?.code === "HOLD_EXPIRED"
        ) {
          setHold((prev) => (prev ? { ...prev, status: "EXPIRED", remainingSeconds: 0 } : prev));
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

      // If 100% covered by voucher/promo/referral, booking is already CONFIRMED — skip payment checkout.
      if (bookingJson.booking.status === "CONFIRMED" || bookingJson.booking.totalCents === 0) {
        router.push(`/boekingen/${bookingJson.booking.id}`);
        return;
      }

      const paymentRes = await fetch(`/api/v1/bookings/${bookingJson.booking.id}/payments`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `pay-${bookingJson.booking.id}-initial`,
        },
        body: JSON.stringify({
          ...(sessionToken ? { sessionToken } : {}),
          ...(locale === "nl" || locale === "en" || locale === "de" ? { locale } : {}),
        }),
      });
      const paymentJson = (await paymentRes.json().catch(() => ({}))) as {
        payment?: { id: string; checkoutUrl: string | null };
        error?: { code?: string; message?: string };
      };
      if (!paymentRes.ok || !paymentJson.payment) {
        const classified = classifyCheckoutError({
          status: paymentRes.status,
          code: paymentJson.error?.code,
          message: paymentJson.error?.message,
          stage: "payment",
        });
        if (
          classified.kind === "hold_expired" ||
          paymentRes.status === 410 ||
          paymentJson.error?.code === "HOLD_EXPIRED"
        ) {
          setHold((prev) => (prev ? { ...prev, status: "EXPIRED", remainingSeconds: 0 } : prev));
        }
        setSubmitErrorKind(
          classifyApiError({
            status: paymentRes.status,
            isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
          }),
        );
        setSubmitError(classified);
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
    setSubmitError(null);
    try {
      const token =
        typeof window !== "undefined"
          ? window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY)
          : null;
      const res = await fetch(`/api/v1/holds/${encodeURIComponent(hold.id)}`, {
        method: "DELETE",
        headers: token ? { "x-session-token": token } : {},
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(json.error?.message ?? "Tijdslot kon niet worden vrijgegeven.");
      }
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
      <div className="safe-bottom mx-auto max-w-2xl px-4 py-12 sm:px-6">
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
    const statusKey = `status_${hold.booking.status}`;
    const bookingStatusLabel = bookingT.has(statusKey)
      ? bookingT(statusKey)
      : bookingT("statusUnknown");
    const isTerminalUnavailable =
      hold.booking.status === "EXPIRED" ||
      hold.booking.status.startsWith("CANCELLED") ||
      hold.booking.status === "REFUNDED";
    return (
      <div className="safe-bottom mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <CheckoutStepHeader currentStep={3} />
        <Card>
          <CardHeader>
            <Badge tone={isTerminalUnavailable ? "terracotta" : "sage"} className="w-fit">
              {isTerminalUnavailable ? bookingStatusLabel : t("form.alreadyBookedBadge")}
            </Badge>
            <h1 className="font-serif text-2xl font-medium text-charcoal">
              {t("form.alreadyBookedTitle", { number: hold.booking.bookingNumber })}
            </h1>
            <CardDescription>
              {t("form.alreadyBookedBody", { status: bookingStatusLabel })}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            <Button asChild className="min-h-[44px]">
              <Link href={`/boekingen/${hold.booking.id}`}>{t("form.goToBooking")}</Link>
            </Button>
            {isTerminalUnavailable ? (
              <Button asChild variant="outline" className="min-h-[44px]">
                <Link href={`/sauna/${hold.locationSlug}`}>Kies een nieuw tijdslot</Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      </div>
    );
  }

  const isExpired = hold.status !== "ACTIVE" || hold.remainingSeconds <= 0;
  const effectiveTotalCents = appliedDiscount ? appliedDiscount.finalCents : hold.totalCents;
  const vatRateBps = hold.pricing.vatRateBps ?? 2100;
  const effectiveVatCents = appliedDiscount
    ? effectiveTotalCents -
      Math.floor((effectiveTotalCents * 10_000) / (10_000 + vatRateBps) + 0.5)
    : hold.pricing.vatCents;
  const effectivePricing = {
    ...hold.pricing,
    ...(appliedDiscount ? { discountCents: appliedDiscount.discountCents } : {}),
    ...(effectiveVatCents !== undefined ? { vatCents: effectiveVatCents } : {}),
    totalCents: effectiveTotalCents,
  };
  const pricingSummary = buildAllInPricingSummary({
    pricing: effectivePricing,
    totalCents: effectiveTotalCents,
    depositBps: effectiveTotalCents > 0 ? hold.depositBps : 0,
  });

  if (isExpired) {
    return (
      <div className="safe-bottom mx-auto max-w-4xl px-4 py-12 sm:px-6">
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
  const startDate = new Date(hold.guestStartUtc);
  const endDate = new Date(hold.guestEndUtc);
  const startTimeNl = formatAmsterdamTime(startDate);
  const endTimeNl = formatAmsterdamTime(endDate);

  const orderSummaryContent = (
    <div className="space-y-5 text-sm">
      <dl className="space-y-2.5 border-b border-border pb-4 text-xs">
        <div className="flex justify-between gap-3">
          <dt className="flex shrink-0 items-center gap-1.5 text-ink-muted">
            <CalendarIcon className="h-3.5 w-3.5 text-bronze" />
            <span>{t("summary.arrival")}</span>
          </dt>
          <dd className="text-right font-medium text-charcoal">
            {formatAmsterdamDateTime(startDate)}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="flex shrink-0 items-center gap-1.5 text-ink-muted">
            <ClockIcon className="h-3.5 w-3.5 text-bronze" />
            <span>{t("summary.timeSlot")}</span>
          </dt>
          <dd className="type-numeric text-right font-semibold tabular-nums text-charcoal">
            {startTimeNl} – {endTimeNl} ({formatDurationNl(hold.durationMins)})
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="flex shrink-0 items-center gap-1.5 text-ink-muted">
            <UsersIcon className="h-3.5 w-3.5 text-bronze" />
            <span>{t("summary.guests")}</span>
          </dt>
          <dd className="text-right font-medium text-charcoal">
            {hold.guestCount === 1
              ? t("summary.guestSingular")
              : t("summary.guestPlural", { count: hold.guestCount })}
          </dd>
        </div>
      </dl>

      <AllInPricingSummary
        pricing={effectivePricing}
        totalCents={effectiveTotalCents}
        depositBps={effectiveTotalCents > 0 ? hold.depositBps : 0}
      />

      <CancellationTimelineCard
        policyType={hold.cancellationPolicyType}
        guestStartUtc={hold.guestStartUtc}
      />
    </div>
  );

  return (
    <div className="safe-bottom mx-auto max-w-5xl px-4 pb-12 pt-5 sm:px-6 sm:pt-8">
      <CheckoutStepHeader currentStep={2} />

      <LiveHoldCountdownBanner
        expiresAtUtc={hold.expiresAtUtc}
        initialRemainingSeconds={hold.remainingSeconds}
        totalSeconds={holdTotalSeconds}
        isExpired={isExpired}
        onExpire={handleHoldExpired}
      />

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-start lg:gap-8">
        {/* Compact collapsible order summary above form on mobile & tablet */}
        <details className="rounded-xl border border-border bg-surface/75 lg:hidden">
          <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-bronze-ink">
                {t("summary.badge")}
              </p>
              <p className="truncate text-sm font-medium text-charcoal">
                {hold.locationName} · {hold.suiteName}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="type-price text-xl font-normal text-charcoal">
                {formatEuroCents(effectiveTotalCents)}
              </span>
              <span className="text-xs text-ink-muted" aria-hidden="true">
                ▾
              </span>
            </div>
          </summary>
          <div className="border-t border-border/80 px-4 py-4">{orderSummaryContent}</div>
        </details>

        <div className="min-w-0 space-y-5">
          <Card className="min-w-0 overflow-hidden">
            <CardHeader className="border-b border-border/70 bg-surface/40">
              <CardTitle className="text-2xl">{t("form.title")}</CardTitle>
              <CardDescription>{t("form.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="pt-6">
              <form
                aria-label={t("form.title")}
                onSubmit={handleCheckoutSubmit}
                noValidate
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="checkout-name">{t("form.nameLabel")}</Label>
                  <Input
                    id="checkout-name"
                    name="name"
                    required
                    minLength={2}
                    autoComplete="name"
                    value={customerName}
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? "checkout-name-error" : undefined}
                    onChange={(e) => {
                      setCustomerName(e.target.value);
                      if (fieldErrors.name) {
                        setFieldErrors((prev) => ({ ...prev, name: undefined }));
                        setValidationBanner(false);
                      }
                    }}
                    placeholder={t("form.namePlaceholder")}
                    className={
                      fieldErrors.name ? "border-terracotta focus-visible:ring-terracotta" : ""
                    }
                  />
                  {fieldErrors.name ? (
                    <p id="checkout-name-error" className="text-xs text-terracotta">
                      {t("form.nameError")}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="checkout-email">{t("form.emailLabel")}</Label>
                  <Input
                    id="checkout-email"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    value={customerEmail}
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={fieldErrors.email ? "checkout-email-error" : undefined}
                    onChange={(e) => {
                      setCustomerEmail(e.target.value);
                      if (fieldErrors.email) {
                        setFieldErrors((prev) => ({ ...prev, email: undefined }));
                        setValidationBanner(false);
                      }
                    }}
                    placeholder={t("form.emailPlaceholder")}
                    className={
                      fieldErrors.email ? "border-terracotta focus-visible:ring-terracotta" : ""
                    }
                  />
                  {fieldErrors.email ? (
                    <p id="checkout-email-error" className="text-xs text-terracotta">
                      {t("form.emailError")}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="checkout-phone">{t("form.phoneLabel")}</Label>
                  <Input
                    id="checkout-phone"
                    name="tel"
                    type="tel"
                    autoComplete="tel"
                    value={customerPhone}
                    aria-invalid={Boolean(fieldErrors.phone)}
                    aria-describedby={
                      fieldErrors.phone ? "checkout-phone-error" : "checkout-phone-hint"
                    }
                    onChange={(e) => {
                      setCustomerPhone(e.target.value);
                      if (fieldErrors.phone) {
                        setFieldErrors((prev) => ({ ...prev, phone: undefined }));
                        setValidationBanner(false);
                      }
                    }}
                    placeholder={t("form.phonePlaceholder")}
                    className={
                      fieldErrors.phone ? "border-terracotta focus-visible:ring-terracotta" : ""
                    }
                  />
                  {fieldErrors.phone ? (
                    <p id="checkout-phone-error" className="text-xs text-terracotta">
                      {t("form.phoneError")}
                    </p>
                  ) : (
                    <p id="checkout-phone-hint" className="text-[11px] text-ink-muted">
                      {t("form.phoneHint")}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="checkout-discount">
                    Kortingscode, cadeaubon of vriendencode (optioneel)
                  </Label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      id="checkout-discount"
                      value={discountInput}
                      onChange={(e) => {
                        setDiscountInput(e.target.value);
                        if (appliedDiscount) setAppliedDiscount(null);
                        if (discountError) setDiscountError(null);
                      }}
                      disabled={validatingDiscount || submitting}
                      placeholder="Bijv. WELKOM10 of ES-CADEAU-XXXX-XXXX"
                      className="min-w-0 flex-1 uppercase"
                    />
                    {appliedDiscount ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-[44px] w-full shrink-0 sm:w-auto"
                        onClick={handleRemoveDiscount}
                        disabled={submitting}
                      >
                        Verwijder
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-[44px] w-full shrink-0 sm:w-auto"
                        onClick={handleApplyDiscount}
                        disabled={validatingDiscount || submitting || !discountInput.trim()}
                      >
                        {validatingDiscount ? "Check..." : "Toepassen"}
                      </Button>
                    )}
                  </div>
                  {discountError ? (
                    <p className="text-xs text-terracotta">{discountError}</p>
                  ) : null}
                  {appliedDiscount ? (
                    <p className="text-xs text-sage">
                      {appliedDiscount.description} ({appliedDiscount.code}):{" "}
                      <strong>-{formatEuroCents(appliedDiscount.discountCents)}</strong>
                      {appliedDiscount.remainingAfterCents !== undefined &&
                      appliedDiscount.remainingAfterCents > 0
                        ? ` · Restsaldo na boeking: ${formatEuroCents(appliedDiscount.remainingAfterCents)}`
                        : ""}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="checkout-notes">{t("form.notesLabel")}</Label>
                    <span className="text-[11px] tabular-nums text-ink-muted">
                      {notes.length}/{MAX_CHECKOUT_NOTES_LENGTH}
                    </span>
                  </div>
                  <textarea
                    id="checkout-notes"
                    rows={3}
                    maxLength={MAX_CHECKOUT_NOTES_LENGTH}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder={t("form.notesPlaceholder")}
                    className="w-full min-w-0 rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2.5 text-base text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="checkout-terms"
                    className={`flex min-h-[52px] cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-xs text-charcoal-soft transition-colors focus-within:ring-2 focus-within:ring-bronze ${
                      fieldErrors.terms
                        ? "border-terracotta/50 bg-terracotta-soft/75"
                        : "border-border bg-surface/50 hover:border-border-strong"
                    }`}
                  >
                    <input
                      ref={termsCheckboxRef}
                      id="checkout-terms"
                      type="checkbox"
                      checked={acceptedTerms}
                      aria-invalid={Boolean(fieldErrors.terms)}
                      aria-describedby={fieldErrors.terms ? "checkout-terms-error" : undefined}
                      onChange={(e) => {
                        setAcceptedTerms(e.target.checked);
                        if (e.target.checked && fieldErrors.terms) {
                          setFieldErrors((prev) => ({ ...prev, terms: undefined }));
                          setValidationBanner(false);
                        }
                      }}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--ps-bronze)] focus-visible:outline-none"
                    />
                    <span className="leading-relaxed">
                      {t("form.termsPrefix")}{" "}
                      <strong className="text-charcoal">{hold.locationName}</strong>.
                    </span>
                  </label>

                  {fieldErrors.terms ? (
                    <p
                      id="checkout-terms-error"
                      role="alert"
                      className="text-xs font-medium text-terracotta"
                    >
                      {t("form.termsRequired")}
                    </p>
                  ) : null}
                </div>

                {validationBanner ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-terracotta-border bg-terracotta-soft px-3.5 py-2.5 text-xs text-terracotta"
                  >
                    <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{t("form.validationSummary")}</span>
                  </div>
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
                    variant="charcoal"
                    className="h-auto min-h-[48px] w-full whitespace-normal px-4 py-3 text-center leading-snug sm:flex-1"
                    disabled={submitting}
                  >
                    <LockIcon className="h-4 w-4 shrink-0" />
                    <span>
                      {submitting
                        ? t("form.submitLoading")
                        : pricingSummary.depositDueCents > 0
                          ? t("form.submitDeposit", {
                              amount: formatEuroCents(pricingSummary.depositDueCents),
                            })
                          : t("form.submitFull", {
                              amount: formatEuroCents(pricingSummary.totalCents),
                            })}
                    </span>
                    {!submitting ? <ArrowRightIcon className="h-4 w-4 shrink-0" /> : null}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="h-auto min-h-[48px] w-full whitespace-normal px-4 py-2.5 text-center leading-snug sm:w-auto sm:shrink-0"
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

        {/* Desktop sticky order summary */}
        <Card className="hidden min-w-0 overflow-hidden border-border-strong/80 bg-surface/60 lg:sticky lg:top-24 lg:block">
          <CardHeader className="border-b border-border/70 bg-surface-elevated/85">
            <Badge tone="bronze" className="w-fit">
              {t("summary.badge")}
            </Badge>
            <CardTitle className="mt-1.5 text-xl">{hold.locationName}</CardTitle>
            <CardDescription className="flex items-center gap-1.5">
              <MapPinIcon className="h-3.5 w-3.5 shrink-0 text-bronze" />
              <span>
                {hold.suiteName} · {hold.locationCity}
              </span>
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">{orderSummaryContent}</CardContent>
        </Card>
      </div>
    </div>
  );
}
