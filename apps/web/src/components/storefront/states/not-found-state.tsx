import * as React from "react";
import { Button } from "@privesauna/ui";
import { Link } from "@/i18n/navigation";

export interface StorefrontNotFoundLabels {
  numeral: string;
  kicker: string;
  title: string;
  titleAccent: string;
  description: string;
  primaryCta: string;
  secondaryCta: string;
  directoryLabel: string;
  linkSearchTitle: string;
  linkSearchBody: string;
  linkTodayTitle: string;
  linkTodayBody: string;
  linkVoucherTitle: string;
  linkVoucherBody: string;
}

export function StorefrontNotFoundState({
  labels,
}: {
  labels: StorefrontNotFoundLabels;
}) {
  const wayfindingLinks = [
    {
      num: "01",
      href: "/zoeken",
      title: labels.linkSearchTitle,
      body: labels.linkSearchBody,
    },
    {
      num: "02",
      href: "/zoeken?available_today=true",
      title: labels.linkTodayTitle,
      body: labels.linkTodayBody,
    },
    {
      num: "03",
      href: "/cadeaubon",
      title: labels.linkVoucherTitle,
      body: labels.linkVoucherBody,
    },
  ] as const;

  return (
    <section className="mx-auto max-w-5xl px-4 py-16 sm:px-6 sm:py-24">
      <div className="grid gap-10 lg:grid-cols-[auto_1fr] lg:items-end lg:gap-14">
        <div className="flex items-baseline gap-4 lg:flex-col lg:items-start lg:gap-3">
          <span
            aria-hidden="true"
            className="type-editorial-italic type-numeric select-none text-7xl leading-none text-bronze opacity-45 sm:text-[6.5rem]"
          >
            {labels.numeral}
          </span>
          <span className="h-px w-16 bg-border-strong lg:w-20" aria-hidden="true" />
        </div>

        <div className="space-y-5">
          <p className="type-kicker text-bronze-ink">{labels.kicker}</p>
          <h1 className="type-display text-4xl font-normal text-charcoal sm:text-5xl">
            {labels.title}{" "}
            <span className="type-editorial-italic text-bronze-ink">{labels.titleAccent}</span>
          </h1>
          <p className="type-lead max-w-2xl text-base text-ink-muted">{labels.description}</p>

          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild variant="charcoal" size="lg">
              <Link href="/">{labels.primaryCta}</Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/zoeken">{labels.secondaryCta}</Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="mt-14 border-t border-border pt-8 sm:mt-16">
        <p className="type-kicker mb-5 text-[0.68rem] text-ink-muted">{labels.directoryLabel}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          {wayfindingLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="group flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface-elevated p-5 transition-colors hover:border-bronze"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="type-editorial-italic type-numeric text-xl text-bronze">
                    {item.num}
                  </span>
                  <span
                    aria-hidden="true"
                    className="text-xs text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-bronze"
                  >
                    →
                  </span>
                </div>
                <h2 className="font-serif text-lg text-charcoal">{item.title}</h2>
                <p className="text-xs leading-relaxed text-ink-muted">{item.body}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
