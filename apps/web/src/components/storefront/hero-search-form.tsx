"use client";

import * as React from "react";
import { Button, Input, Label } from "@privesauna/ui";
import { useRouter } from "@/i18n/navigation";

export function HeroSearchForm({
  placeLabel,
  placePlaceholder,
  dateLabel,
  guestsLabel,
  ctaLabel,
  defaultDate,
}: {
  placeLabel: string;
  placePlaceholder: string;
  dateLabel: string;
  guestsLabel: string;
  ctaLabel: string;
  defaultDate: string;
}) {
  const router = useRouter();
  const [place, setPlace] = React.useState("");
  const [date, setDate] = React.useState("");
  const [guests, setGuests] = React.useState("2");

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (place.trim()) params.set("q", place.trim());
    if (date) params.set("date", date);
    if (guests) params.set("guests", guests);
    const qs = params.toString();
    router.push(qs ? `/zoeken?${qs}` : "/zoeken");
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-4 md:grid-cols-4 md:items-end">
      <div className="space-y-1.5">
        <Label htmlFor="hero-place">{placeLabel}</Label>
        <Input
          id="hero-place"
          value={place}
          onChange={(e) => setPlace(e.target.value)}
          placeholder={placePlaceholder}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="hero-date">{dateLabel}</Label>
        <Input
          id="hero-date"
          type="date"
          min={defaultDate}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="hero-guests">{guestsLabel}</Label>
        <select
          id="hero-guests"
          value={guests}
          onChange={(e) => setGuests(e.target.value)}
          className="flex h-11 w-full rounded-md border border-border-strong bg-surface-elevated px-3.5 py-2 text-sm text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
        >
          <option value="1">1 persoon</option>
          <option value="2">2 personen</option>
          <option value="3">3 personen</option>
          <option value="4">4 personen</option>
          <option value="5">5 personen</option>
          <option value="6">6 personen</option>
        </select>
      </div>
      <Button type="submit" size="lg" className="w-full">
        {ctaLabel}
      </Button>
    </form>
  );
}
