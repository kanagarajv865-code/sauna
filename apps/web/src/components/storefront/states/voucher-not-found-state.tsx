"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@privesauna/ui";

export function VoucherNotFoundState({
  enteredCode,
  onTryAnother,
  onCreateNew,
}: {
  enteredCode: string;
  onTryAnother: () => void;
  onCreateNew?: (() => void) | undefined;
}) {
  const t = useTranslations("states.voucherNotFound");

  return (
    <div
      role="status"
      aria-live="polite"
      className="overflow-hidden rounded-xl border border-border-strong/80 bg-surface/80"
    >
      <div className="h-[2px] w-full bg-gradient-to-r from-terracotta/70 via-bronze/60 to-transparent" />

      <div className="space-y-4 p-4 sm:p-5">
        <div className="space-y-1.5">
          <p className="type-kicker text-[0.65rem] text-terracotta">{t("kicker")}</p>
          <h3 className="font-serif text-lg text-charcoal">{t("title")}</h3>
          <p className="text-xs leading-relaxed text-charcoal-soft">{t("description")}</p>
        </div>

        <dl className="grid gap-2 rounded-lg border border-border bg-surface-elevated/90 px-3.5 py-2.5 text-xs">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-ink-muted">{t("enteredCodeLabel")}</dt>
            <dd className="type-numeric font-mono font-medium text-charcoal">
              {enteredCode || "—"}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-2">
            <dt className="text-ink-muted">{t("formatLabel")}</dt>
            <dd className="type-numeric font-mono text-[11px] text-ink-muted">
              {t("formatExample")}
            </dd>
          </div>
        </dl>

        <ul className="space-y-1.5 border-t border-border/80 pt-3 text-xs leading-relaxed text-ink-muted">
          <li className="flex items-start gap-2">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-bronze" aria-hidden="true" />
            <span>{t("tip1")}</span>
          </li>
          <li className="flex items-start gap-2">
            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-bronze" aria-hidden="true" />
            <span>{t("tip2")}</span>
          </li>
        </ul>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button type="button" size="sm" variant="outline" onClick={onTryAnother}>
            {t("retryCta")}
          </Button>
          {onCreateNew ? (
            <button
              type="button"
              onClick={onCreateNew}
              className="text-xs font-medium text-bronze-ink underline-offset-4 hover:underline"
            >
              {t("createVoucherCta")}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
