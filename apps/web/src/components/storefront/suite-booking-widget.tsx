"use client";

import * as React from "react";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared";
import { useRouter } from "@/i18n/navigation";
import { getFacilityLabel, type PublicLocationDetail } from "@/lib/storefront-shared";

const GUEST_TOKEN_STORAGE_KEY = "eigensauna_guest_session_token";

function getOrCreateGuestSessionToken(): string {
  if (typeof window === "undefined") return "";
  let token = window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY);
  if (!token || token.length < 16) {
    const bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    token = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    window.sessionStorage.setItem(GUEST_TOKEN_STORAGE_KEY, token);
  }
  return token;
}

interface SlotItem {
  startUtc: string;
  endUtc: string;
  startLocalTime: string;
  endLocalTime: string;
  durationMins: number;
}

interface AvailabilityResponse {
  availability?: {
    bookable: boolean;
    unavailableReason?: string;
    slots: SlotItem[];
  };
  error?: { message?: string };
}

interface QuoteResponse {
  quote?: {
    baseDurationPriceCents: number;
    extraGuestCount: number;
    extraGuestsCents: number;
    extrasCents: number;
    discountCents: number;
    subtotalCents: number;
    vatCents: number;
    totalCents: number;
  };
  error?: { message?: string };
}

export function SuiteBookingWidget({
  location,
  defaultDate,
  minDate,
}: {
  location: PublicLocationDetail;
  defaultDate: string;
  minDate: string;
}) {
  const router = useRouter();
  const [selectedSuiteId, setSelectedSuiteId] = React.useState<string>(
    location.suites[0]?.id ?? "",
  );
  const selectedSuite =
    location.suites.find((s) => s.id === selectedSuiteId) ?? location.suites[0] ?? null;

  const [date, setDate] = React.useState<string>(defaultDate);
  const [durationMins, setDurationMins] = React.useState<number>(
    selectedSuite?.durationOptions[0]?.durationMins ?? selectedSuite?.minDurationMins ?? 120,
  );
  const [guestCount, setGuestCount] = React.useState<number>(
    selectedSuite ? Math.min(2, selectedSuite.maxGuests) : 2,
  );
  const [selectedAddonIds, setSelectedAddonIds] = React.useState<string[]>([]);
  const [slots, setSlots] = React.useState<SlotItem[]>([]);
  const [bookable, setBookable] = React.useState<boolean>(true);
  const [blockedReason, setBlockedReason] = React.useState<string | null>(null);
  const [loadingSlots, setLoadingSlots] = React.useState<boolean>(false);
  const [selectedSlotStart, setSelectedSlotStart] = React.useState<string | null>(null);
  const [quote, setQuote] = React.useState<QuoteResponse["quote"] | null>(null);
  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string | null>(null);

  const suiteAddons = React.useMemo(
    () =>
      location.addonExtras.filter(
        (addon) => addon.suiteId === null || addon.suiteId === selectedSuite?.id,
      ),
    [location.addonExtras, selectedSuite?.id],
  );

  const selectedExtrasCents = React.useMemo(() => {
    return suiteAddons
      .filter((a) => selectedAddonIds.includes(a.id))
      .reduce(
        (sum, addon) =>
          sum + (addon.pricingUnit === "PER_GUEST" ? addon.priceCents * guestCount : addon.priceCents),
        0,
      );
  }, [suiteAddons, selectedAddonIds, guestCount]);

  React.useEffect(() => {
    if (!selectedSuite) return;
    const validDurations = selectedSuite.durationOptions.map((o) => o.durationMins);
    if (validDurations.length > 0 && !validDurations.includes(durationMins)) {
      setDurationMins(validDurations[0]!);
    }
    if (guestCount > selectedSuite.maxGuests) {
      setGuestCount(selectedSuite.maxGuests);
    } else if (guestCount < selectedSuite.minGuests) {
      setGuestCount(selectedSuite.minGuests);
    }
    setSelectedAddonIds((prev) =>
      prev.filter((id) =>
        location.addonExtras.some(
          (a) => a.id === id && (a.suiteId === null || a.suiteId === selectedSuite.id),
        ),
      ),
    );
  }, [selectedSuite, durationMins, guestCount, location.addonExtras]);

  React.useEffect(() => {
    if (!selectedSuite || !date) return;
    let active = true;
    setLoadingSlots(true);
    setSelectedSlotStart(null);
    setError(null);

    fetch(
      `/api/v1/suites/${selectedSuite.id}/availability?date=${encodeURIComponent(
        date,
      )}&duration_mins=${durationMins}`,
      { cache: "no-store" },
    )
      .then((res) => res.json() as Promise<AvailabilityResponse>)
      .then((json) => {
        if (!active) return;
        if (!json.availability) {
          setSlots([]);
          setBookable(false);
          setBlockedReason(json.error?.message ?? "Beschikbaarheid kon niet worden geladen.");
          return;
        }
        setBookable(json.availability.bookable);
        setBlockedReason(json.availability.unavailableReason ?? null);
        setSlots(json.availability.slots);
      })
      .catch(() => {
        if (!active) return;
        setSlots([]);
        setBookable(false);
        setBlockedReason("Netwerkfout bij ophalen van live tijdslots.");
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [selectedSuite, date, durationMins]);

  React.useEffect(() => {
    if (!selectedSuite) return;
    let active = true;
    fetch(`/api/v1/suites/${selectedSuite.id}/quote`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        durationMins,
        guestCount,
        extrasCents: selectedExtrasCents,
      }),
    })
      .then((res) => res.json() as Promise<QuoteResponse>)
      .then((json) => {
        if (!active) return;
        setQuote(json.quote ?? null);
      })
      .catch(() => {
        if (active) setQuote(null);
      });

    return () => {
      active = false;
    };
  }, [selectedSuite, durationMins, guestCount, selectedExtrasCents]);

  const selectedSlot = slots.find((s) => s.startUtc === selectedSlotStart) ?? null;

  async function handleReserveHold() {
    if (!selectedSuite || !selectedSlot) return;
    setSubmitting(true);
    setError(null);

    try {
      const sessionToken = getOrCreateGuestSessionToken();
      const idempotencyKey = `hold-${selectedSuite.id}-${selectedSlot.startUtc}-${crypto.randomUUID()}`;
      const res = await fetch("/api/v1/holds", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": idempotencyKey,
        },
        body: JSON.stringify({
          suiteId: selectedSuite.id,
          guestStartUtc: selectedSlot.startUtc,
          guestEndUtc: selectedSlot.endUtc,
          guestCount,
          addonIds: selectedAddonIds,
          sessionToken,
        }),
      });
      const json = (await res.json()) as {
        hold?: { holdId: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.hold) {
        throw new Error(json.error?.message ?? "Dit tijdslot kon niet worden vastgehouden.");
      }
      router.push(`/boeken/${json.hold.holdId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reserveren mislukt.");
    } finally {
      setSubmitting(false);
    }
  }

  if (!selectedSuite) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-ink-muted">
          Deze locatie heeft momenteel geen boekbare suites.
        </CardContent>
      </Card>
    );
  }

  const depositDueCents =
    quote && location.depositBps > 0
      ? Math.round((quote.totalCents * location.depositBps) / 10_000)
      : 0;

  return (
    <Card className="border-border-strong/80 bg-surface-elevated">
      <CardHeader className="border-b border-border/70 pb-4">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="text-2xl">Kies suite &amp; live tijdslot</CardTitle>
          <Badge tone="sage">Direct bevestigd</Badge>
        </div>
        <p className="text-xs text-ink-muted">
          Inclusief {selectedSuite.cleaningBufferMins} min schoonmaakbuffer tussen gasten en 21% BTW.
        </p>
      </CardHeader>

      <CardContent className="space-y-6 pt-5">
        <div className="space-y-2">
          <Label>1. Kies je privé suite</Label>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {location.suites.map((suite) => {
              const active = suite.id === selectedSuite.id;
              return (
                <button
                  key={suite.id}
                  type="button"
                  onClick={() => setSelectedSuiteId(suite.id)}
                  className={`rounded-lg border p-3.5 text-left transition-colors ${
                    active
                      ? "border-bronze bg-bronze-soft/50"
                      : "border-border bg-canvas hover:border-border-strong"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-charcoal">{suite.name}</span>
                    <span className="text-xs font-medium text-bronze-ink">
                      v.a. {formatEuroCents(suite.basePriceCents)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">
                    {suite.minGuests}–{suite.maxGuests} gasten · {suite.cleaningBufferMins} min
                    buffer
                  </p>
                  {suite.facilities.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {suite.facilities.slice(0, 3).map((fac) => (
                        <span
                          key={fac}
                          className="rounded bg-surface px-1.5 py-0.5 text-[10px] text-charcoal-soft"
                        >
                          {getFacilityLabel(fac)}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="booking-date">2. Datum</Label>
            <Input
              id="booking-date"
              type="date"
              min={minDate}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="booking-duration">3. Duur</Label>
            <select
              id="booking-duration"
              value={durationMins}
              onChange={(e) => setDurationMins(Number(e.target.value))}
              className="flex h-11 w-full rounded-md border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal"
            >
              {(selectedSuite.durationOptions.length > 0
                ? selectedSuite.durationOptions
                : [
                    {
                      durationMins: selectedSuite.minDurationMins,
                      priceCents: selectedSuite.basePriceCents,
                    },
                  ]
              ).map((opt) => (
                <option key={opt.durationMins} value={opt.durationMins}>
                  {opt.durationMins / 60} uur ({formatEuroCents(opt.priceCents)})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="booking-guests">4. Gasten</Label>
            <select
              id="booking-guests"
              value={guestCount}
              onChange={(e) => setGuestCount(Number(e.target.value))}
              className="flex h-11 w-full rounded-md border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal"
            >
              {Array.from(
                { length: selectedSuite.maxGuests - selectedSuite.minGuests + 1 },
                (_, idx) => selectedSuite.minGuests + idx,
              ).map((count) => (
                <option key={count} value={count}>
                  {count} {count === 1 ? "persoon" : "personen"}
                  {count > selectedSuite.includedGuests && selectedSuite.extraGuestPriceCents > 0
                    ? ` (+${formatEuroCents(
                        (count - selectedSuite.includedGuests) * selectedSuite.extraGuestPriceCents,
                      )})`
                    : ""}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label>5. Kies een beschikbaar tijdslot (Europe/Amsterdam)</Label>
            {loadingSlots ? (
              <span className="text-xs text-ink-muted">Laden...</span>
            ) : (
              <span className="text-xs text-ink-muted">{slots.length} tijden vrij</span>
            )}
          </div>

          {!loadingSlots && (!bookable || slots.length === 0) ? (
            <div className="rounded-lg border border-ochre/40 bg-ochre-soft/60 p-4 text-xs text-charcoal-soft">
              {blockedReason
                ? `Momenteel niet boekbaar op deze datum (${blockedReason}). Kies een andere datum of suite.`
                : "Geen vrije tijdslots meer op deze datum. Kies gerust een andere dag of duur."}
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
              {slots.map((slot) => {
                const active = slot.startUtc === selectedSlotStart;
                return (
                  <button
                    key={slot.startUtc}
                    type="button"
                    onClick={() => setSelectedSlotStart(slot.startUtc)}
                    className={`type-numeric rounded-md border px-2.5 py-2 text-center text-xs font-medium transition-colors ${
                      active
                        ? "border-charcoal bg-charcoal text-surface-elevated"
                        : "border-border-strong bg-canvas text-charcoal hover:border-bronze"
                    }`}
                  >
                    <div>{slot.startLocalTime}</div>
                    <div className={`text-[10px] ${active ? "text-surface" : "text-ink-muted"}`}>
                      tot {slot.endLocalTime}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {suiteAddons.length > 0 ? (
          <div className="space-y-2 border-t border-border/70 pt-4">
            <Label>Optionele extra&apos;s</Label>
            <div className="space-y-2">
              {suiteAddons.map((addon) => {
                const checked = selectedAddonIds.includes(addon.id);
                const addonTotal =
                  addon.pricingUnit === "PER_GUEST"
                    ? addon.priceCents * guestCount
                    : addon.priceCents;
                return (
                  <label
                    key={addon.id}
                    className={`flex cursor-pointer items-start justify-between gap-3 rounded-lg border p-3 text-sm transition-colors ${
                      checked ? "border-bronze bg-bronze-soft/40" : "border-border bg-canvas"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedAddonIds((prev) =>
                            e.target.checked
                              ? [...prev, addon.id]
                              : prev.filter((id) => id !== addon.id),
                          )
                        }
                        className="mt-0.5 h-4 w-4 accent-[var(--ps-bronze)]"
                      />
                      <div>
                        <p className="font-medium text-charcoal">{addon.name}</p>
                        {addon.description ? (
                          <p className="text-xs text-ink-muted">{addon.description}</p>
                        ) : null}
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-xs font-medium text-charcoal">
                      +{formatEuroCents(addonTotal)}
                      <div className="text-[10px] font-normal text-ink-muted">
                        {addon.pricingUnit === "PER_GUEST" ? "per gast" : "per boeking"}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}

        {quote ? (
          <div className="type-numeric space-y-2 rounded-lg border border-border bg-surface/60 p-4 text-sm">
            <div className="flex justify-between text-charcoal-soft">
              <span>
                {selectedSuite.name} ({durationMins / 60} uur)
              </span>
              <span>{formatEuroCents(quote.baseDurationPriceCents)}</span>
            </div>
            {quote.extraGuestsCents > 0 ? (
              <div className="flex justify-between text-charcoal-soft">
                <span>Extra gasten ({quote.extraGuestCount}x)</span>
                <span>{formatEuroCents(quote.extraGuestsCents)}</span>
              </div>
            ) : null}
            {quote.extrasCents > 0 ? (
              <div className="flex justify-between text-charcoal-soft">
                <span>Gekozen extra&apos;s</span>
                <span>{formatEuroCents(quote.extrasCents)}</span>
              </div>
            ) : null}
            <div className="flex justify-between border-t border-border pt-2 font-medium text-charcoal">
              <span>Totaalprijs (all-in, incl. 21% BTW)</span>
              <span className="type-price text-2xl font-normal">{formatEuroCents(quote.totalCents)}</span>
            </div>
            <p className="text-[11px] text-ink-muted">
              Waarvan {formatEuroCents(quote.vatCents)} BTW (21%). Geen verborgen boekingskosten.
              {depositDueCents > 0
                ? ` Nu te betalen aanbetaling (${(location.depositBps / 100).toFixed(
                    0,
                  )}%): ${formatEuroCents(depositDueCents)}.`
                : ""}
            </p>
          </div>
        ) : null}

        {error ? (
          <div className="rounded-md border border-terracotta/40 bg-terracotta-soft px-3.5 py-2.5 text-xs text-terracotta">
            {error}
          </div>
        ) : null}

        <Button
          type="button"
          size="lg"
          className="w-full"
          disabled={!selectedSlot || submitting}
          onClick={handleReserveHold}
        >
          {submitting
            ? "Tijdslot vastleggen..."
            : selectedSlot
              ? `Reserveer ${selectedSlot.startLocalTime}–${selectedSlot.endLocalTime} (12 min vastgehouden)`
              : "Kies eerst een tijdslot"}
        </Button>
      </CardContent>
    </Card>
  );
}
