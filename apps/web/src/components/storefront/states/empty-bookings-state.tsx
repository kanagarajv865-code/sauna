"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";

export function EmptyBookingsState() {
  const t = useTranslations("states.emptyBookings");

  const promises = [
    {
      num: t("promise1Num"),
      title: t("promise1Title"),
      body: t("promise1Body"),
    },
    {
      num: t("promise2Num"),
      title: t("promise2Title"),
      body: t("promise2Body"),
    },
    {
      num: t("promise3Num"),
      title: t("promise3Title"),
      body: t("promise3Body"),
    },
  ] as const;

  return (
    <section
      role="status"
      className="overflow-hidden rounded-2xl border border-border-strong/70 bg-surface-elevated shadow-[var(--ps-shadow-soft)]"
    >
      <div className="bg-surface/65 px-6 py-8 sm:px-10 sm:py-10">
        <div className="max-w-2xl space-y-3">
          <div className="type-kicker inline-flex items-center gap-2.5 text-bronze-ink">
            <span className="h-px w-6 bg-bronze" aria-hidden="true" />
            <span>{t("kicker")}</span>
          </div>

          <h2 className="type-display text-3xl font-normal text-charcoal sm:text-4xl">
            {t("title")}{" "}
            <span className="type-editorial-italic text-bronze-ink">{t("titleAccent")}</span>
          </h2>

          <p className="type-lead text-sm text-charcoal-soft sm:text-base">{t("description")}</p>
        </div>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Button asChild variant="charcoal" size="lg">
            <Link href="/zoeken">{t("primaryCta")}</Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link href="/zoeken?available_today=true">{t("secondaryCta")}</Link>
          </Button>
          <Link
            href="/cadeaubon"
            className="ml-1 inline-flex items-center gap-1.5 text-xs font-medium text-bronze-ink underline-offset-4 hover:underline"
          >
            <span>{t("voucherCta")}</span>
            <span aria-hidden="true">→</span>
          </Link>
        </div>
      </div>

      <div className="grid divide-y divide-border/80 border-t border-border sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {promises.map((item) => (
          <div key={item.num} className="space-y-1.5 px-6 py-5 sm:px-7">
            <span className="type-editorial-italic type-numeric text-xl text-bronze">
              {item.num}
            </span>
            <p className="font-serif text-base text-charcoal">{item.title}</p>
            <p className="text-xs leading-relaxed text-ink-muted">{item.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
