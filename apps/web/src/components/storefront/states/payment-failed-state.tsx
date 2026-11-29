"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared/money";
import { Link } from "@/i18n/navigation";
import {
  formatPaymentMethodLabel,
  type DetectedPaymentFailure,
} from "@/lib/storefront-states";

export function PaymentFailedState({
  failure,
  bookingNumber,
  locationSlug,
  remainingCents,
  retrying,
  onRetryPayment,
}: {
  failure: DetectedPaymentFailure;
  bookingNumber: string;
  locationSlug: string;
  remainingCents: number;
  retrying: boolean;
  onRetryPayment?: (() => void) | undefined;
}) {
  const t = useTranslations("states.paymentFailed");

  const title =
    failure.kind === "CANCELED"
      ? t("titleCanceled")
      : failure.kind === "EXPIRED"
        ? t("titleExpired")
        : t("titleFailed");

  const body = failure.bookingExpired
    ? t("bodyBookingExpired")
    : failure.kind === "CANCELED"
      ? t("bodyCanceled")
      : failure.kind === "EXPIRED"
        ? t("bodyExpired")
        : t("bodyFailed");

  const methodLabel = formatPaymentMethodLabel(failure.method);

  return (
    <section
      role="alert"
      className="overflow-hidden rounded-2xl border border-terracotta-border border-l-[3px] border-l-terracotta bg-surface-elevated shadow-[var(--ps-shadow-soft)]"
    >
      <div className="space-y-6 p-6 sm:p-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="max-w-2xl space-y-2.5">
            <div className="type-kicker inline-flex items-center gap-2 text-terracotta">
              <span className="h-1.5 w-1.5 rounded-full bg-terracotta" aria-hidden="true" />
              <span>{t("kicker")}</span>
            </div>

            <h2 className="type-heading text-2xl font-normal text-charcoal sm:text-[1.75rem]">
              {title}
            </h2>

            <p className="type-lead text-sm text-charcoal-soft">{body}</p>
          </div>

          <div className="rounded-xl border border-border bg-canvas px-4 py-3 text-xs md:min-w-[220px]">
            <dl className="space-y-1.5">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-ink-muted">{t("referenceLabel")}</dt>
                <dd className="type-numeric font-mono font-medium text-charcoal">
                  {bookingNumber}
                </dd>
              </div>
              {methodLabel ? (
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-ink-muted">{t("methodLabel")}</dt>
                  <dd className="font-medium text-charcoal">{methodLabel}</dd>
                </div>
              ) : null}
              <div className="flex items-center justify-between gap-4 border-t border-border/75 pt-1.5">
                <dt className="text-ink-muted">
                  {failure.canRetry ? t("openBalanceLabel") : t("attemptAmountLabel")}
                </dt>
                <dd className="type-numeric font-medium text-charcoal">
                  {formatEuroCents(failure.canRetry ? remainingCents : failure.amountCents)}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="flex flex-col gap-4 border-t border-border/80 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-ink-muted">{t("reassuranceNoCharge")}</p>

          <div className="flex flex-wrap items-center gap-3">
            {failure.canRetry && onRetryPayment ? (
              <Button
                type="button"
                variant="charcoal"
                disabled={retrying}
                onClick={onRetryPayment}
              >
                {retrying
                  ? t("retryingCta")
                  : `${t("retryCta")} · ${formatEuroCents(remainingCents)}`}
              </Button>
            ) : (
              <Button asChild variant="charcoal">
                <Link href={`/sauna/${locationSlug}`}>{t("pickNewSlotCta")}</Link>
              </Button>
            )}

            <Button asChild variant="outline">
              <Link href={failure.canRetry ? "/account" : "/zoeken"}>
                {failure.canRetry ? t("backToAccountCta") : t("browseAllCta")}
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
