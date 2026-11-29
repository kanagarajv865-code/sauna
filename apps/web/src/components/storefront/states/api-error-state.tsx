"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";
import type { StorefrontErrorKind } from "@/lib/storefront-states";

export function ApiErrorState({
  kind = "server",
  variant = "panel",
  titleOverride,
  bodyOverride,
  kickerOverride,
  retrying = false,
  onRetry,
  secondaryHref,
  secondaryLabel,
}: {
  kind?: StorefrontErrorKind | undefined;
  variant?: "panel" | "inline" | undefined;
  titleOverride?: string | undefined;
  bodyOverride?: string | undefined;
  kickerOverride?: string | undefined;
  retrying?: boolean | undefined;
  onRetry?: (() => void) | undefined;
  secondaryHref?: string | undefined;
  secondaryLabel?: string | undefined;
}) {
  const t = useTranslations("states.apiError");
  const [browserOffline, setBrowserOffline] = React.useState(false);
  const [reconnected, setReconnected] = React.useState(false);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    setBrowserOffline(!window.navigator.onLine);

    const handleOffline = () => {
      setBrowserOffline(true);
      setReconnected(false);
    };
    const handleOnline = () => {
      setBrowserOffline(false);
      setReconnected(true);
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  const effectiveKind: StorefrontErrorKind = browserOffline ? "offline" : kind;
  const isOffline = effectiveKind === "offline";
  const isRateLimited = effectiveKind === "rate_limited";

  const kicker =
    kickerOverride ??
    (isOffline
      ? t("kickerOffline")
      : isRateLimited
        ? t("kickerRateLimited")
        : t("kickerServer"));

  const title =
    titleOverride ??
    (isOffline
      ? t("titleOffline")
      : isRateLimited
        ? t("titleRateLimited")
        : t("titleServer"));

  const body =
    bodyOverride ??
    (isOffline
      ? t("bodyOffline")
      : isRateLimited
        ? t("bodyRateLimited")
        : t("bodyServer"));

  const accentBorder = isOffline || isRateLimited ? "border-l-ochre" : "border-l-terracotta";
  const outerBorder = isOffline || isRateLimited ? "border-ochre-border" : "border-terracotta-border";
  const dotColor = isOffline || isRateLimited ? "bg-ochre" : "bg-terracotta";
  const kickerColor = isOffline || isRateLimited ? "text-ochre" : "text-terracotta";

  if (variant === "inline") {
    return (
      <div
        role="alert"
        className={`rounded-xl border ${outerBorder} border-l-[3px] ${accentBorder} bg-canvas-warm p-4`}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className={`type-kicker inline-flex items-center gap-2 text-[0.65rem] ${kickerColor}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
              <span>{kicker}</span>
            </div>
            <p className="font-serif text-base text-charcoal">{title}</p>
            <p className="text-xs leading-relaxed text-charcoal-soft">{body}</p>
            {reconnected ? (
              <p className="pt-0.5 text-xs font-medium text-sage">{t("reconnectedNotice")}</p>
            ) : null}
          </div>

          {onRetry ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={retrying}
              onClick={onRetry}
              className="shrink-0 self-start"
            >
              {retrying ? t("retryingCta") : t("retryCta")}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <section
      role="alert"
      className={`overflow-hidden rounded-2xl border ${outerBorder} border-l-[3px] ${accentBorder} bg-surface-elevated shadow-[var(--ps-shadow-soft)]`}
    >
      <div className="space-y-6 p-6 sm:p-9">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className={`type-kicker inline-flex items-center gap-2 ${kickerColor}`}>
            <span className={`h-2 w-2 rounded-full ${dotColor}`} aria-hidden="true" />
            <span>{kicker}</span>
          </div>

          {browserOffline ? (
            <span className="rounded-full border border-ochre-border bg-ochre-soft px-3 py-0.5 font-mono text-[11px] font-medium text-ochre">
              {t("offlineStatusTag")}
            </span>
          ) : null}
        </div>

        <div className="max-w-2xl space-y-2.5">
          <h2 className="type-heading text-2xl font-normal text-charcoal sm:text-3xl">{title}</h2>
          <p className="type-lead text-sm text-charcoal-soft sm:text-[0.95rem]">{body}</p>
          {reconnected ? (
            <p className="pt-1 text-xs font-medium text-sage">{t("reconnectedNotice")}</p>
          ) : null}
        </div>

        <div className="flex flex-col gap-4 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-ink-muted">{t("reassurance")}</p>

          <div className="flex flex-wrap items-center gap-3">
            {onRetry ? (
              <Button type="button" variant="charcoal" disabled={retrying} onClick={onRetry}>
                {retrying ? t("retryingCta") : t("retryCta")}
              </Button>
            ) : null}
            {secondaryHref ? (
              <Button asChild variant="outline">
                <Link href={secondaryHref}>{secondaryLabel ?? t("homeCta")}</Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
