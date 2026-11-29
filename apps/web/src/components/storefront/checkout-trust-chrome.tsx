"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import { Badge, Button } from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared/money";
import { Link } from "@/i18n/navigation";
import { type AppLocale } from "@/i18n/routing";
import {
  buildAllInPricingSummary,
  buildCancellationTimeline,
  getHoldCountdownState,
  type CheckoutPricingInput,
  type ClassifiedCheckoutError,
} from "@/lib/checkout-trust";

function LockIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <rect
        x="4.25"
        y="8.75"
        width="11.5"
        height="8"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path
        d="M6.75 8.75V6.5a3.25 3.25 0 0 1 6.5 0v2.25"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ShieldCheckIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <path
        d="M10 2.5 16 5v4.5c0 3.7-2.55 6.85-6 8-3.45-1.15-6-4.3-6-8V5l6-2.5Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="m7.25 10.1 1.9 1.9 3.6-3.8"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ClockIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <circle cx="10" cy="10" r="7.25" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M10 6v4.25l2.75 1.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function CheckoutStepHeader({ currentStep }: { currentStep: 1 | 2 | 3 }) {
  const t = useTranslations("checkoutTrust");

  const steps = [
    { num: 1 as const, label: t("step1") },
    { num: 2 as const, label: t("step2") },
    { num: 3 as const, label: t("step3") },
  ];

  return (
    <div className="mb-6 space-y-4">
      <div className="flex flex-col gap-3 border-b border-border/80 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-charcoal-soft">
          <LockIcon className="h-3.5 w-3.5 text-bronze" />
          <span className="type-kicker text-ink-muted">{t("kicker")}</span>
        </div>

        <ol
          aria-label={t("stepsAria")}
          className="flex flex-wrap items-center gap-2 text-xs sm:gap-3"
        >
          {steps.map((step, index) => {
            const done = step.num < currentStep;
            const active = step.num === currentStep;
            return (
              <li key={step.num} className="flex items-center gap-2">
                <span
                  aria-current={active ? "step" : undefined}
                  className={
                    active
                      ? "inline-flex items-center gap-1.5 rounded-full border border-bronze/50 bg-bronze-soft/80 px-3 py-1 font-medium text-charcoal"
                      : done
                        ? "inline-flex items-center gap-1.5 rounded-full bg-[var(--ps-sage-soft)] px-2.5 py-1 font-medium text-[var(--ps-sage)]"
                        : "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-ink-muted"
                  }
                >
                  <span
                    className={
                      active
                        ? "inline-flex h-4 w-4 items-center justify-center rounded-full bg-charcoal text-[10px] font-semibold text-canvas"
                        : done
                          ? "inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--ps-sage)] text-[10px] font-semibold text-canvas"
                          : "inline-flex h-4 w-4 items-center justify-center rounded-full border border-border-strong text-[10px] font-medium text-ink-muted"
                    }
                  >
                    {done ? "✓" : step.num}
                  </span>
                  <span>{step.label}</span>
                </span>
                {index < steps.length - 1 ? (
                  <span aria-hidden="true" className="hidden h-px w-4 bg-border-strong sm:block" />
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[var(--ps-sage)]" aria-hidden="true" />
          {t("guaranteePrivate")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-bronze" aria-hidden="true" />
          {t("guaranteeNoFees")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-1.5 w-1.5 rounded-full bg-charcoal" aria-hidden="true" />
          {t("guaranteeInstant")}
        </span>
      </div>
    </div>
  );
}

export function HoldCountdownBanner({
  remainingSeconds,
  totalSeconds = 720,
}: {
  remainingSeconds: number;
  totalSeconds?: number;
}) {
  const t = useTranslations("checkoutTrust.countdown");
  const state = getHoldCountdownState(remainingSeconds, totalSeconds);

  const [srAnnouncement, setSrAnnouncement] = React.useState<string>("");
  React.useEffect(() => {
    if (state.announcementMilestone === 0) {
      setSrAnnouncement(t("announceExpired"));
    } else if (state.announcementMilestone !== null) {
      setSrAnnouncement(t("announceRemaining", { time: state.formatted }));
    }
  }, [state.announcementMilestone, state.formatted, t]);

  const containerStyle =
    state.phase === "expired"
      ? "border-[var(--ps-terracotta)]/45 bg-[var(--ps-terracotta-soft)]"
      : state.phase === "urgent"
        ? "border-[var(--ps-terracotta)]/45 bg-[var(--ps-terracotta-soft)]/80"
        : state.phase === "soon"
          ? "border-[var(--ps-ochre)]/50 bg-[var(--ps-ochre-soft)]"
          : "border-bronze/35 bg-bronze-soft/55";

  const barStyle =
    state.phase === "expired" || state.phase === "urgent"
      ? "bg-[var(--ps-terracotta)]"
      : state.phase === "soon"
        ? "bg-[var(--ps-ochre)]"
        : "bg-bronze";

  const timerPillStyle =
    state.phase === "expired" || state.phase === "urgent"
      ? "border-[var(--ps-terracotta)]/35 bg-surface-elevated text-[var(--ps-terracotta)]"
      : state.phase === "soon"
        ? "border-[var(--ps-ochre)]/40 bg-surface-elevated text-[var(--ps-ochre)]"
        : "border-bronze/30 bg-surface-elevated text-charcoal";

  const title =
    state.phase === "expired"
      ? t("expiredTitle")
      : state.phase === "urgent"
        ? t("urgentTitle")
        : state.phase === "soon"
          ? t("soonTitle")
          : t("calmTitle");

  const body =
    state.phase === "expired"
      ? t("expiredBody")
      : state.phase === "urgent"
        ? t("urgentBody")
        : state.phase === "soon"
          ? t("soonBody")
          : t("calmBody");

  return (
    <section
      aria-label={t("label")}
      className={`mb-6 overflow-hidden rounded-2xl border transition-colors ${containerStyle}`}
    >
      <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span
            className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-elevated/90 text-charcoal shadow-sm"
            aria-hidden="true"
          >
            <ClockIcon className="h-4 w-4" />
          </span>
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-charcoal">{title}</p>
            <p className="text-xs leading-relaxed text-charcoal-soft">{body}</p>
          </div>
        </div>

        <div
          role="timer"
          aria-label={t("label")}
          className={`type-numeric inline-flex shrink-0 items-center gap-2 self-start rounded-xl border px-3.5 py-2 font-mono text-xl font-semibold tracking-tight sm:self-center ${timerPillStyle}`}
        >
          <span
            className={`h-2 w-2 rounded-full ${barStyle}`}
            aria-hidden="true"
          />
          <span>{state.formatted}</span>
        </div>
      </div>

      <div className="h-1 w-full bg-charcoal/10" aria-hidden="true">
        <div
          className={`h-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${barStyle}`}
          style={{ width: `${state.progressPercent}%` }}
        />
      </div>

      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {srAnnouncement}
      </p>
    </section>
  );
}

export function CancellationTimelineCard({
  policyType,
  guestStartUtc,
}: {
  policyType: string;
  guestStartUtc: string;
}) {
  const t = useTranslations("checkoutTrust.cancellation");
  const locale = useLocale() as AppLocale;
  const timeline = React.useMemo(
    () =>
      buildCancellationTimeline({
        policyType,
        guestStartUtc,
        locale,
      }),
    [policyType, guestStartUtc, locale],
  );

  const policyLabel =
    timeline.policy.type === "FLEXIBLE"
      ? t("policyFlexible")
      : timeline.policy.type === "STRICT"
        ? t("policyStrict")
        : timeline.policy.type === "CUSTOM"
          ? t("policyCustom")
          : t("policyModerate");

  return (
    <div className="space-y-3.5 rounded-xl border border-border bg-surface-elevated p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-charcoal">
          {t("heading")}
        </p>
        <Badge tone="bronze">{policyLabel}</Badge>
      </div>

      {timeline.currentTier !== "FULL" ? (
        <p className="rounded-lg border border-[var(--ps-ochre)]/35 bg-[var(--ps-ochre-soft)] px-3 py-2 text-xs text-charcoal-soft">
          {t("lastMinuteNotice")}
        </p>
      ) : null}

      <ol className="space-y-2.5">
        {timeline.milestones.map((milestone) => {
          const isActive = milestone.status === "active";
          const isPassed = milestone.status === "passed";

          const dotClass =
            milestone.tier === "FULL"
              ? isPassed
                ? "bg-border-strong"
                : "bg-[var(--ps-sage)]"
              : milestone.tier === "PARTIAL"
                ? isPassed
                  ? "bg-border-strong"
                  : "bg-[var(--ps-ochre)]"
                : "bg-[var(--ps-terracotta)]";

          const title =
            milestone.tier === "FULL"
              ? t("tierFullTitle")
              : milestone.tier === "PARTIAL"
                ? t("tierPartialTitle", { percent: milestone.refundPercent })
                : t("tierNoneTitle");

          const detail =
            milestone.tier === "FULL"
              ? t("tierFullUntil", { cutoff: timeline.freeUntilLabel })
              : milestone.tier === "PARTIAL"
                ? t("tierPartialUntil", { cutoff: timeline.partialUntilLabel })
                : t("tierNoneAfter", { cutoff: timeline.partialUntilLabel });

          return (
            <li
              key={milestone.tier}
              className={`flex items-start gap-3 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                isActive
                  ? "border border-bronze/35 bg-bronze-soft/40"
                  : isPassed
                    ? "opacity-55"
                    : "bg-surface/40"
              }`}
            >
              <span
                className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`}
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span
                    className={`font-medium ${
                      isPassed ? "line-through text-ink-muted" : "text-charcoal"
                    }`}
                  >
                    {title}
                  </span>
                  {isActive ? (
                    <span className="rounded-full bg-charcoal px-2 py-0.5 text-[10px] font-medium text-canvas">
                      {t("currentBadge")}
                    </span>
                  ) : isPassed ? (
                    <span className="text-[10px] text-ink-muted">{t("passedBadge")}</span>
                  ) : null}
                </div>
                <p className="mt-0.5 text-ink-muted">{detail}</p>
              </div>
            </li>
          );
        })}
      </ol>

      <p className="flex items-start gap-2 border-t border-border/70 pt-3 text-[11px] leading-relaxed text-ink-muted">
        <ShieldCheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ps-sage)]" />
        <span>{t("partnerGuarantee")}</span>
      </p>
    </div>
  );
}

export function AllInPricingSummary({
  pricing,
  totalCents,
  depositBps,
}: {
  pricing: CheckoutPricingInput | null | undefined;
  totalCents: number;
  depositBps: number;
}) {
  const t = useTranslations("checkoutTrust.summary");
  const summary = buildAllInPricingSummary({ pricing, totalCents, depositBps });
  const depositPercent = Math.round(summary.depositBps / 100);

  return (
    <div className="type-numeric space-y-2 text-xs">
      {summary.baseDurationPriceCents !== null ? (
        <div className="flex justify-between text-charcoal-soft">
          <span>{t("basePrice")}</span>
          <span>{formatEuroCents(summary.baseDurationPriceCents)}</span>
        </div>
      ) : null}
      {summary.extraGuestsCents > 0 ? (
        <div className="flex justify-between text-charcoal-soft">
          <span>{t("extraGuests")}</span>
          <span>{formatEuroCents(summary.extraGuestsCents)}</span>
        </div>
      ) : null}
      {summary.extrasCents > 0 ? (
        <div className="flex justify-between text-charcoal-soft">
          <span>{t("extras")}</span>
          <span>{formatEuroCents(summary.extrasCents)}</span>
        </div>
      ) : null}
      {summary.discountCents > 0 ? (
        <div className="flex justify-between text-[var(--ps-sage)]">
          <span>{t("discount")}</span>
          <span>−{formatEuroCents(summary.discountCents)}</span>
        </div>
      ) : null}

      <div className="flex justify-between text-charcoal-soft">
        <span>{t("bookingFee")}</span>
        <span className="font-medium text-[var(--ps-sage)]">{t("bookingFeeFree")}</span>
      </div>

      <div className="flex items-baseline justify-between border-t border-border pt-3 text-sm font-medium text-charcoal">
        <span>{t("totalLabel")}</span>
        <span className="type-price text-2xl font-normal text-charcoal">
          {formatEuroCents(summary.totalCents)}
        </span>
      </div>

      <p className="text-[11px] text-ink-muted">
        {t("vatIncluded", { vat: formatEuroCents(summary.vatCents) })}
      </p>

      {summary.depositDueCents > 0 ? (
        <div className="mt-2 space-y-1.5 rounded-lg border border-bronze/35 bg-bronze-soft/45 p-3">
          <div className="flex justify-between font-medium text-charcoal">
            <span>{t("depositNow", { percent: depositPercent })}</span>
            <span>{formatEuroCents(summary.depositDueCents)}</span>
          </div>
          <div className="flex justify-between text-ink-muted">
            <span>{t("remainingLater")}</span>
            <span>{formatEuroCents(summary.remainingBalanceCents)}</span>
          </div>
        </div>
      ) : null}

      <p className="pt-1 text-[11px] leading-relaxed text-ink-muted">
        {t("cleaningBufferNote")}
      </p>
    </div>
  );
}

export function PaymentTrustReassurance({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("checkoutTrust.payments");

  return (
    <div
      className={`rounded-xl border border-border bg-surface/65 ${
        compact ? "p-3.5" : "p-4"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LockIcon className="h-3.5 w-3.5 text-[var(--ps-sage)]" />
          <span className="text-xs font-semibold text-charcoal">{t("heading")}</span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-surface-elevated px-2.5 py-0.5 text-[10px] font-medium tracking-wide text-charcoal-soft">
          {t("sslBadge")}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-border-strong/70 bg-surface-elevated px-2.5 py-1 text-[11px] font-semibold tracking-tight text-charcoal">
          <span
            className="inline-block h-2 w-2 rounded-full bg-[#cc0066]"
            aria-hidden="true"
          />
          {t("idealLabel")}
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-md border border-border-strong/70 bg-surface-elevated px-2.5 py-1 text-[11px] font-semibold tracking-tight text-charcoal">
          <span
            className="inline-block h-2 w-2 rounded-full bg-[#005498]"
            aria-hidden="true"
          />
          {t("bancontactLabel")}
        </span>
        <span className="inline-flex items-center rounded-md border border-border-strong/70 bg-surface-elevated px-2.5 py-1 text-[11px] font-medium text-charcoal-soft">
          {t("cardLabel")}
        </span>
        <span className="inline-flex items-center rounded-md border border-border-strong/70 bg-surface-elevated px-2.5 py-1 text-[11px] font-medium text-charcoal-soft">
          {t("applePayLabel")}
        </span>
      </div>

      {!compact ? (
        <p className="mt-2.5 text-xs leading-relaxed text-ink-muted">
          {t("reassurance")}
        </p>
      ) : null}

      <p className="mt-2 text-[11px] font-medium text-charcoal-soft">{t("noSurcharge")}</p>
    </div>
  );
}

export function CheckoutErrorRecovery({
  error,
  locationSlug,
  onRetry,
  variant = "inline",
}: {
  error: ClassifiedCheckoutError;
  locationSlug?: string | null;
  onRetry?: () => void;
  variant?: "inline" | "card";
}) {
  const t = useTranslations("checkoutTrust.errors");
  const title = t(`${error.kind}.title`);
  const body = t(`${error.kind}.body`);

  const actionButton =
    error.primaryAction === "choose_slot" && locationSlug ? (
      <Button asChild size="sm" variant="charcoal">
        <Link href={`/sauna/${locationSlug}`}>{t("chooseSlotCta")}</Link>
      </Button>
    ) : error.primaryAction === "sign_in" ? (
      <Button asChild size="sm" variant="charcoal">
        <Link href="/inloggen">{t("signInCta")}</Link>
      </Button>
    ) : error.primaryAction === "retry" && onRetry ? (
      <Button type="button" size="sm" variant="charcoal" onClick={onRetry}>
        {t("retryCta")}
      </Button>
    ) : (
      <Button asChild size="sm" variant="charcoal">
        <Link href="/zoeken">{t("browseCta")}</Link>
      </Button>
    );

  const secondaryButton =
    error.primaryAction === "sign_in" || error.primaryAction === "choose_slot" ? (
      <Button asChild size="sm" variant="outline">
        <Link href="/zoeken">{t("browseCta")}</Link>
      </Button>
    ) : locationSlug && error.primaryAction === "retry" ? (
      <Button asChild size="sm" variant="outline">
        <Link href={`/sauna/${locationSlug}`}>{t("chooseSlotCta")}</Link>
      </Button>
    ) : null;

  return (
    <div
      role="alert"
      className={
        variant === "card"
          ? "rounded-2xl border border-[var(--ps-terracotta)]/35 bg-surface-elevated p-6 shadow-sm"
          : "rounded-xl border border-[var(--ps-terracotta)]/40 bg-[var(--ps-terracotta-soft)] p-4"
      }
    >
      <div className="space-y-1.5">
        <p className="text-sm font-semibold text-charcoal">{title}</p>
        <p className="text-xs leading-relaxed text-charcoal-soft">{body}</p>
        {error.noChargeReassurance ? (
          <p className="flex items-center gap-1.5 pt-1 text-xs font-medium text-[var(--ps-sage)]">
            <ShieldCheckIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{t("noChargeReassurance")}</span>
          </p>
        ) : error.postPaymentReassurance ? (
          <p className="flex items-center gap-1.5 pt-1 text-xs font-medium text-charcoal-soft">
            <ShieldCheckIcon className="h-3.5 w-3.5 shrink-0 text-bronze" />
            <span>{t("bookingStatusReassurance")}</span>
          </p>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        {actionButton}
        {secondaryButton}
      </div>
    </div>
  );
}
