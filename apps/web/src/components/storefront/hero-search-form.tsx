"use client";

import * as React from "react";
import { useRouter } from "@/i18n/navigation";

const SUGGESTED_REGIONS = [
  "Amsterdam",
  "Utrecht",
  "Rotterdam",
  "Eindhoven",
  "Den Haag",
  "Veluwe",
  "Groningen",
] as const;

export function HeroSearchForm({
  placeLabel,
  placePlaceholder,
  clearPlaceLabel,
  dateLabel,
  guestsLabel,
  guestSingular,
  guestPlural,
  ctaLabel,
  defaultDate,
}: {
  placeLabel: string;
  placePlaceholder: string;
  clearPlaceLabel: string;
  dateLabel: string;
  guestsLabel: string;
  guestSingular: string;
  guestPlural: string;
  ctaLabel: string;
  defaultDate: string;
}) {
  const router = useRouter();
  const [place, setPlace] = React.useState("");
  const [isPending, startTransition] = React.useTransition();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const place = String(formData.get("q") ?? "").trim();
    const date = String(formData.get("date") ?? "").trim();
    const guests = String(formData.get("guests") ?? "").trim();

    const params = new URLSearchParams();
    if (place) params.set("q", place);
    if (date) params.set("date", date);
    if (guests) params.set("guests", guests);
    const qs = params.toString();

    startTransition(() => {
      router.push(qs ? `/zoeken?${qs}` : "/zoeken");
    });
  }

  return (
    <form
      role="search"
      aria-label="Zoek een privé sauna"
      onSubmit={handleSubmit}
      className="rounded-2xl bg-[#faf8f4]/[0.97] p-2 text-charcoal shadow-[0_32px_80px_-26px_rgba(10,8,6,0.74)] ring-1 ring-[#f3e5cf]/30 backdrop-blur-md"
    >
      <div className="grid grid-cols-1 gap-1.5 md:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.85fr)_auto] lg:items-center lg:gap-0">
        {/* Location */}
        <div className="group relative min-w-0 rounded-xl px-3.5 py-2.5 transition-colors hover:bg-surface/65 focus-within:bg-surface/85 focus-within:ring-2 focus-within:ring-inset focus-within:ring-bronze md:col-span-2 lg:col-span-1">
          <label
            htmlFor="hero-place"
            className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted"
          >
            <svg
              className="h-3.5 w-3.5 shrink-0 text-bronze"
              width="14"
              height="14"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M10 17.5s5.5-4.35 5.5-9a5.5 5.5 0 1 0-11 0c0 4.65 5.5 9 5.5 9Z"
              />
              <circle cx="10" cy="8.5" r="2" />
            </svg>
            {placeLabel}
          </label>
          <div className="relative mt-1 flex items-center">
            <input
              id="hero-place"
              name="q"
              type="text"
              list="eigensauna-regions"
              value={place}
              onChange={(e) => setPlace(e.target.value)}
              placeholder={placePlaceholder}
              autoComplete="off"
              className="min-h-[36px] w-full min-w-0 bg-transparent pr-7 text-base font-medium leading-6 text-charcoal placeholder:font-normal placeholder:text-ink-muted focus:outline-none sm:min-h-[28px] sm:text-sm"
            />
            {place.length > 0 ? (
              <button
                type="button"
                onClick={() => setPlace("")}
                aria-label={clearPlaceLabel}
                className="absolute right-0 inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
              >
                <svg viewBox="0 0 16 16" fill="none" className="h-3 w-3" aria-hidden="true">
                  <path
                    d="M4.5 4.5l7 7m0-7-7 7"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            ) : null}
          </div>
          <datalist id="eigensauna-regions">
            {SUGGESTED_REGIONS.map((region) => (
              <option key={region} value={region} />
            ))}
          </datalist>
        </div>

        {/* Date */}
        <div className="group min-w-0 rounded-xl border-t border-border/70 px-3.5 py-2.5 transition-colors hover:bg-surface/65 focus-within:bg-surface/85 focus-within:ring-2 focus-within:ring-inset focus-within:ring-bronze md:border-t-0 lg:rounded-none lg:border-l lg:border-border/80 lg:px-4">
          <label
            htmlFor="hero-date"
            className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted"
          >
            <svg
              className="h-3.5 w-3.5 shrink-0 text-bronze"
              width="14"
              height="14"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
              <path strokeLinecap="round" d="M6.5 2.5v3M13.5 2.5v3M3 8.5h14" />
            </svg>
            {dateLabel}
          </label>
          <input
            id="hero-date"
            name="date"
            type="date"
            min={defaultDate}
            defaultValue=""
            className="mt-1 min-h-[36px] w-full min-w-0 bg-transparent text-base font-medium leading-6 tabular-nums text-charcoal focus:outline-none sm:min-h-[28px] sm:text-sm"
          />
        </div>

        {/* Guests */}
        <div className="group min-w-0 rounded-xl border-t border-border/70 px-3.5 py-2.5 transition-colors hover:bg-surface/65 focus-within:bg-surface/85 focus-within:ring-2 focus-within:ring-inset focus-within:ring-bronze md:border-l md:border-t-0 md:border-border/80 lg:rounded-none lg:px-4">
          <label
            htmlFor="hero-guests"
            className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted"
          >
            <svg
              className="h-3.5 w-3.5 shrink-0 text-bronze"
              width="14"
              height="14"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <circle cx="8" cy="7" r="2.75" />
              <path
                strokeLinecap="round"
                d="M3.25 16c.5-2.6 2.3-4 4.75-4s4.25 1.4 4.75 4M13.25 5.25a2.25 2.25 0 0 1 0 4.5M14.5 12.25c1.55.4 2.65 1.55 3 3.75"
              />
            </svg>
            {guestsLabel}
          </label>
          <div className="relative mt-1 flex items-center">
            <select
              id="hero-guests"
              name="guests"
              defaultValue="2"
              className="min-h-[36px] w-full min-w-0 cursor-pointer appearance-none bg-transparent pr-6 text-base font-medium leading-6 tabular-nums text-charcoal focus:outline-none sm:min-h-[28px] sm:text-sm"
            >
              {[1, 2, 3, 4, 5, 6].map((count) => (
                <option key={count} value={String(count)}>
                  {count} {count === 1 ? guestSingular : guestPlural}
                </option>
              ))}
            </select>
            <svg
              className="pointer-events-none absolute right-0 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
              width="16"
              height="16"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="m6 8 4 4 4-4" />
            </svg>
          </div>
        </div>

        {/* Primary CTA */}
        <div className="pt-1 md:col-span-2 lg:col-span-1 lg:pl-2 lg:pt-0">
          <button
            type="submit"
            disabled={isPending}
            className="group/cta inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl bg-bronze px-5 py-3 text-center text-sm font-medium text-[#faf8f4] shadow-sm transition-colors hover:bg-bronze-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-[#faf8f4] disabled:opacity-80 sm:px-6 lg:h-[56px] lg:whitespace-nowrap"
          >
            <span>{ctaLabel}</span>
            <svg
              className="h-4 w-4 shrink-0 transition-transform duration-300 group-hover/cta:translate-x-0.5 motion-reduce:transform-none motion-reduce:transition-none"
              width="16"
              height="16"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M4.5 10h11m-4.5-4.5 4.5 4.5-4.5 4.5"
              />
            </svg>
          </button>
        </div>
      </div>
    </form>
  );
}
