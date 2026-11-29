"use client";

import * as React from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@privesauna/ui";
import { Link } from "@/i18n/navigation";

export function PartnerPageHeader({
  kicker,
  title,
  subtitle,
  actions,
}: {
  kicker: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 border-b border-border/80 pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1.5">
        <div className="type-kicker inline-flex items-center gap-2.5 text-[11px] text-bronze">
          <span className="h-px w-5 bg-bronze/70" aria-hidden="true" />
          <span>{kicker}</span>
        </div>
        <h1 className="type-display text-3xl font-normal text-charcoal sm:text-[2.15rem]">
          {title}
        </h1>
        {subtitle ? (
          <p className="max-w-2xl text-sm leading-relaxed text-ink-muted">{subtitle}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2.5">{actions}</div> : null}
    </div>
  );
}

export function PartnerMetricCard({
  label,
  value,
  hint,
  accent,
  href,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  accent?: "default" | "bronze" | "sage" | "ochre" | "terracotta";
  href?: string;
}) {
  const accentBorder =
    accent === "bronze"
      ? "border-bronze/35 bg-gradient-to-b from-bronze-soft/35 to-surface-elevated"
      : accent === "sage"
        ? "border-sage/35 bg-gradient-to-b from-sage-soft/40 to-surface-elevated"
        : accent === "ochre"
          ? "border-ochre/40 bg-gradient-to-b from-ochre-soft/45 to-surface-elevated"
          : accent === "terracotta"
            ? "border-terracotta/40 bg-gradient-to-b from-terracotta-soft/45 to-surface-elevated"
            : "";

  const content = (
    <Card
      className={`h-full transition-all duration-200 ${accentBorder} ${
        href ? "hover:-translate-y-0.5 hover:border-border-strong" : ""
      }`}
    >
      <CardHeader className="pb-2">
        <p className="type-kicker text-[10.5px] text-ink-muted">{label}</p>
        <div className="type-price pt-1 text-3xl font-normal tracking-tight text-charcoal">
          {value}
        </div>
      </CardHeader>
      {hint ? (
        <CardContent className="type-numeric text-xs leading-relaxed text-ink-muted">
          {hint}
        </CardContent>
      ) : null}
    </Card>
  );

  if (href) {
    return (
      <Link href={href} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze rounded-2xl">
        {content}
      </Link>
    );
  }
  return content;
}

export function PartnerAlert({
  tone,
  title,
  message,
  onDismiss,
}: {
  tone: "sage" | "terracotta" | "ochre" | "bronze";
  title?: string;
  message: string;
  onDismiss?: () => void;
}) {
  const styles = {
    sage: "border-sage/35 bg-sage-soft/80 text-charcoal",
    terracotta: "border-terracotta/40 bg-terracotta-soft/85 text-terracotta",
    ochre: "border-ochre/40 bg-ochre-soft/80 text-charcoal",
    bronze: "border-bronze/35 bg-bronze-soft/75 text-charcoal",
  }[tone];

  const dotStyles = {
    sage: "bg-sage",
    terracotta: "bg-terracotta",
    ochre: "bg-ochre",
    bronze: "bg-bronze",
  }[tone];

  return (
    <div
      role={tone === "terracotta" ? "alert" : "status"}
      className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${styles}`}
    >
      <div className="flex items-start gap-2.5">
        <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dotStyles}`} aria-hidden="true" />
        <div className="space-y-0.5">
          {title ? <p className="font-semibold">{title}</p> : null}
          <p className="leading-snug">{message}</p>
        </div>
      </div>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Melding sluiten"
          className="shrink-0 rounded-md px-1.5 py-0.5 text-xs opacity-70 transition-opacity hover:opacity-100"
        >
          ✕
        </button>
      ) : null}
    </div>
  );
}

export function PartnerSkeletonGrid({ cards = 4 }: { cards?: number }) {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: cards }).map((_, i) => (
          <div
            key={i}
            className="h-32 rounded-2xl border border-border bg-surface/60 p-5"
          >
            <div className="h-2.5 w-24 rounded-full bg-surface-muted" />
            <div className="mt-4 h-7 w-28 rounded-md bg-surface-muted" />
            <div className="mt-3 h-2.5 w-36 rounded-full bg-surface-muted/70" />
          </div>
        ))}
      </div>
      <div className="h-64 rounded-2xl border border-border bg-surface/50" />
    </div>
  );
}

export function PartnerAccessCard({ message }: { message?: string | null }) {
  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader>
        <Badge tone="bronze" className="w-fit">
          Partnerportaal
        </Badge>
        <CardTitle className="pt-2 text-2xl">Partnertoegang vereist</CardTitle>
        <CardDescription>
          {message ||
            "Log in met een partneraccount of meld je privésauna aan om dit onderdeel van het portaal te gebruiken."}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/inloggen">Inloggen</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/partner/onboarding">Meld jouw privésauna aan</Link>
        </Button>
      </CardContent>
    </Card>
  );
}

export function StarRating({ rating }: { rating: number }) {
  const clamped = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span
      className="inline-flex items-center gap-0.5 text-bronze"
      aria-label={`${clamped} van 5 sterren`}
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <svg
          key={i}
          viewBox="0 0 16 16"
          className={`h-3.5 w-3.5 ${i < clamped ? "fill-bronze text-bronze" : "fill-surface-muted text-surface-muted"}`}
          aria-hidden="true"
        >
          <path d="M8 1.5l1.94 3.93 4.34.63-3.14 3.06.74 4.32L8 11.4l-3.88 2.04.74-4.32-3.14-3.06 4.34-.63L8 1.5z" />
        </svg>
      ))}
    </span>
  );
}
