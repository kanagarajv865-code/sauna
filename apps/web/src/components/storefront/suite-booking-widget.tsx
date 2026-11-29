"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared";
import { useRouter } from "@/i18n/navigation";
import { getFacilityLabel, type PublicLocationDetail } from "@/lib/storefront-shared";
import {
  buildQuickDateOptions,
  clampGuestsForSuite,
  formatDurationHoursLabel,
  formatShortDutchDate,
  groupSlotsByDaypart,
  resolveDurationForSuite,
  resolveInitialSuiteSelection,
  type SlotItem,
} from "@/lib/suite-detail-helpers";
import {
  classifyApiError,
  isOfflineOrServerError,
  type StorefrontErrorKind,
} from "@/lib/storefront-states";
import { ApiErrorState, SlotGridSkeleton } from "./states";
import { CheckIcon, ClockIcon, ShieldCheckIcon, UsersIcon } from "./wellness-icons";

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
  selectedSuiteId: controlledSuiteId,
  onSelectSuite,
  defaultGuests,
  defaultDurationMins,
}: {
  location: PublicLocationDetail;
  defaultDate: string;
  minDate: string;
  selectedSuiteId?: string;
  onSelectSuite?: (suiteId: string) => void;
  defaultGuests?: number;
  defaultDurationMins?: number;
}) {
  const router = useRouter();
  const tLoading = useTranslations("states.loading");
  const initialSuite =
    (controlledSuiteId
      ? location.suites.find((s) => s.id === controlledSuiteId)
      : undefined) ??
    resolveInitialSuiteSelection(location.suites, {
      defaultGuests,
      defaultDurationMins,
    });

  const [internalSuiteId, setInternalSuiteId] = React.useState<string>(
    initialSuite?.id ?? "",
  );
  const activeSuiteId = controlledSuiteId ?? internalSuiteId;
  const setSelectedSuiteId = React.useCallback(
    (suiteId: string) => {
      setInternalSuiteId(suiteId);
      onSelectSuite?.(suiteId);
    },
    [onSelectSuite],
  );

  const selectedSuite =
    location.suites.find((s) => s.id === activeSuiteId) ?? location.suites[0] ?? null;

  const [date, setDate] = React.useState<string>(defaultDate);
  const [durationMins, setDurationMins] = React.useState<number>(() =>
    resolveDurationForSuite(initialSuite, defaultDurationMins),
  );
  const [guestCount, setGuestCount] = React.useState<number>(() =>
    clampGuestsForSuite(initialSuite, defaultGuests),
  );
  const [selectedAddonIds, setSelectedAddonIds] = React.useState<string[]>([]);
  const [slots, setSlots] = React.useState<SlotItem[]>([]);
  const [bookable, setBookable] = React.useState<boolean>(true);
  const [blockedReason, setBlockedReason] = React.useState<string | null>(null);
  const [loadingSlots, setLoadingSlots] = React.useState<boolean>(false);
  const [slotsErrorKind, setSlotsErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const [slotsReloadTick, setSlotsReloadTick] = React.useState<number>(0);
  const [selectedSlotStart, setSelectedSlotStart] = React.useState<string | null>(null);
  const [quote, setQuote] = React.useState<QuoteResponse["quote"] | null>(null);
  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errorKind, setErrorKind] = React.useState<StorefrontErrorKind | null>(null);

  const quickDates = React.useMemo(() => buildQuickDateOptions(minDate), [minDate]);
  const groupedSlots = React.useMemo(() => groupSlotsByDaypart(slots), [slots]);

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
    setErrorKind(null);
    setSlotsErrorKind(null);

    fetch(
      `/api/v1/suites/${selectedSuite.id}/availability?date=${encodeURIComponent(
        date,
      )}&duration_mins=${durationMins}`,
      { cache: "no-store" },
    )
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as AvailabilityResponse;
        if (!active) return;
        if (!res.ok) {
          const kind = classifyApiError({
            status: res.status,
            isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
          });
          setSlots([]);
          setBookable(false);
          if (isOfflineOrServerError(kind)) {
            setSlotsErrorKind(kind);
            setBlockedReason(null);
          } else {
            setBlockedReason(json.error?.message ?? "Beschikbaarheid kon niet worden geladen.");
          }
          return;
        }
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
      .catch((err) => {
        if (!active) return;
        setSlots([]);
        setBookable(false);
        setBlockedReason(null);
        setSlotsErrorKind(
          classifyApiError({
            error: err,
            isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
          }),
        );
      })
      .finally(() => {
        if (active) setLoadingSlots(false);
      });

    return () => {
      active = false;
    };
  }, [selectedSuite, date, durationMins, slotsReloadTick]);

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
    setErrorKind(null);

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
      const json = (await res.json().catch(() => ({}))) as {
        hold?: { holdId: string };
        error?: { message?: string };
      };
      if (!res.ok || !json.hold) {
        setErrorKind(
          classifyApiError({
            status: res.status,
            isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
          }),
        );
        setError(json.error?.message ?? "Dit tijdslot kon niet worden vastgehouden.");
        return;
      }
      router.push(`/boeken/${json.hold.holdId}`);
    } catch (err) {
      setErrorKind(
        classifyApiError({
          error: err,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        }),
      );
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

  const durationOptions =
    selectedSuite.durationOptions.length > 0
      ? selectedSuite.durationOptions
      : [
          {
            durationMins: selectedSuite.minDurationMins,
            priceCents: selectedSuite.basePriceCents,
            includedGuests: selectedSuite.includedGuests,
            extraGuestPriceCents: selectedSuite.extraGuestPriceCents,
          },
        ];

  const displayHeadlineCents = quote?.totalCents ?? selectedSuite.basePriceCents;
  const depositDueCents =
    quote && location.depositBps > 0
      ? Math.round((quote.totalCents * location.depositBps) / 10_000)
      : 0;
  const extraGuestCountPreview = Math.max(0, guestCount - selectedSuite.includedGuests);

  return (
    <Card
      id="boeken-concierge"
      className="overflow-hidden rounded-[1.5rem] border-border-strong/75 bg-surface-elevated shadow-[0_24px_54px_-28px_rgba(31,29,26,0.22)]"
    >
      {/* Editorial Concierge Price Header */}
      <CardHeader className="border-b border-border/80 bg-gradient-to-b from-surface/75 to-surface-elevated pb-5 pt-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-bronze-ink">
              Live reserveren
            </p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-serif text-3xl tracking-tight text-charcoal">
                {formatEuroCents(displayHeadlineCents)}
              </span>
              <span className="text-xs text-ink-muted">
                {quote ? "all-in incl. BTW" : "vanaf incl. BTW"}
              </span>
            </div>
          </div>
          <Badge tone="sage" className="gap-1.5 py-1">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--ps-sage)]" />
            Direct bevestigd
          </Badge>
        </div>

        <CardTitle className="sr-only">Kies suite &amp; live tijdslot</CardTitle>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <ClockIcon className="h-3.5 w-3.5 text-bronze" />
            {selectedSuite.cleaningBufferMins} min schoonmaakbuffer
          </span>
          <span className="inline-flex items-center gap-1.5">
            <UsersIcon className="h-3.5 w-3.5 text-bronze" />
            {selectedSuite.minGuests}–{selectedSuite.maxGuests} gasten
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-6 pt-6">
        {/* Step 1: Suite selector */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs uppercase tracking-[0.12em] text-ink-muted">
              1. Privé suite
            </Label>
            <span className="text-[11px] text-ink-muted">
              {location.suites.length}{" "}
              {location.suites.length === 1 ? "suite beschikbaar" : "suites"}
            </span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {location.suites.map((suite) => {
              const active = suite.id === selectedSuite.id;
              return (
                <button
                  key={suite.id}
                  type="button"
                  onClick={() => setSelectedSuiteId(suite.id)}
                  className={`group relative rounded-xl border p-3.5 text-left transition-all ${
                    active
                      ? "border-bronze bg-bronze-soft/45 shadow-sm ring-1 ring-bronze/35"
                      : "border-border bg-canvas/80 hover:border-border-strong hover:bg-surface/40"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-serif text-base font-medium leading-snug text-charcoal">
                      {suite.name}
                    </span>
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                        active
                          ? "border-bronze bg-bronze text-canvas"
                          : "border-border-strong bg-surface-elevated text-transparent"
                      }`}
                    >
                      <CheckIcon className="h-2.5 w-2.5" />
                    </span>
                  </div>
                  <p className="mt-1 text-xs font-medium text-bronze-ink">
                    v.a. {formatEuroCents(suite.basePriceCents)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    {suite.minGuests}–{suite.maxGuests} gasten · {suite.cleaningBufferMins}m buffer
                  </p>
                  {suite.facilities.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {suite.facilities.slice(0, 2).map((fac) => (
                        <span
                          key={fac}
                          className="rounded-full bg-surface-elevated/90 px-2 py-0.5 text-[10px] text-charcoal-soft"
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

        {/* Step 2: Date with quick-select chips */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="booking-date" className="text-xs uppercase tracking-[0.12em] text-ink-muted">
              2. Datum
            </Label>
            <span className="text-xs font-medium text-charcoal">
              {formatShortDutchDate(date)}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {quickDates.map((opt) => {
              const active = date === opt.isoDate;
              return (
                <button
                  key={opt.isoDate}
                  type="button"
                  onClick={() => setDate(opt.isoDate)}
                  className={`rounded-xl border px-2.5 py-2 text-center transition-all ${
                    active
                      ? "border-charcoal bg-charcoal text-canvas shadow-sm"
                      : "border-border bg-canvas text-charcoal hover:border-border-strong"
                  }`}
                >
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className={`text-[10px] ${active ? "text-canvas/75" : "text-ink-muted"}`}>
                    {opt.sublabel}
                  </div>
                </button>
              );
            })}
          </div>
          <Input
            id="booking-date"
            type="date"
            min={minDate}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="h-10 rounded-xl border-border-strong/80 bg-canvas text-sm"
          />
        </div>

        {/* Step 3 & 4: Segmented Duration Pills + Guest Stepper */}
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-[0.12em] text-ink-muted">
              3. Duur
            </Label>
            <div className="flex flex-wrap gap-2">
              {durationOptions.map((opt) => {
                const active = durationMins === opt.durationMins;
                return (
                  <button
                    key={opt.durationMins}
                    type="button"
                    onClick={() => setDurationMins(opt.durationMins)}
                    className={`type-numeric flex-1 min-w-[84px] rounded-xl border px-3 py-2 text-left transition-all ${
                      active
                        ? "border-bronze bg-bronze-soft/50 ring-1 ring-bronze/30"
                        : "border-border bg-canvas hover:border-border-strong"
                    }`}
                  >
                    <div className="text-xs font-semibold text-charcoal">
                      {formatDurationHoursLabel(opt.durationMins)}
                    </div>
                    <div className="text-[11px] text-ink-muted">
                      {formatEuroCents(opt.priceCents)}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs uppercase tracking-[0.12em] text-ink-muted">
              4. Gasten
            </Label>
            <div className="flex h-[54px] items-center justify-between rounded-xl border border-border-strong/80 bg-canvas px-3">
              <button
                type="button"
                aria-label="Minder gasten"
                disabled={guestCount <= selectedSuite.minGuests}
                onClick={() => setGuestCount((c) => Math.max(selectedSuite.minGuests, c - 1))}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-elevated text-base font-medium text-charcoal transition hover:border-charcoal disabled:cursor-not-allowed disabled:opacity-35"
              >
                −
              </button>
              <div className="text-center">
                <div className="text-sm font-semibold text-charcoal">
                  {guestCount} {guestCount === 1 ? "gast" : "gasten"}
                </div>
                <div className="text-[10px] text-ink-muted">
                  {extraGuestCountPreview > 0 && selectedSuite.extraGuestPriceCents > 0
                    ? `+${formatEuroCents(
                        extraGuestCountPreview * selectedSuite.extraGuestPriceCents,
                      )} extra`
                    : `t/m ${selectedSuite.includedGuests} inbegrepen`}
                </div>
              </div>
              <button
                type="button"
                aria-label="Meer gasten"
                disabled={guestCount >= selectedSuite.maxGuests}
                onClick={() => setGuestCount((c) => Math.min(selectedSuite.maxGuests, c + 1))}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-elevated text-base font-medium text-charcoal transition hover:border-charcoal disabled:cursor-not-allowed disabled:opacity-35"
              >
                +
              </button>
            </div>
          </div>
        </div>

        {/* Step 5: Live time slots grouped by daypart */}
        <div className="space-y-3 border-t border-border/70 pt-5">
          <div className="flex items-center justify-between">
            <Label className="text-xs uppercase tracking-[0.12em] text-ink-muted">
              5. Live tijdslot (NL tijd)
            </Label>
            {loadingSlots ? (
              <span className="text-xs text-ink-muted">Beschikbaarheid ophalen...</span>
            ) : (
              <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-medium text-charcoal-soft">
                {slots.length} {slots.length === 1 ? "tijd vrij" : "tijden vrij"}
              </span>
            )}
          </div>

          {loadingSlots ? (
            <SlotGridSkeleton label={tLoading("slots")} />
          ) : slotsErrorKind ? (
            <ApiErrorState
              kind={slotsErrorKind}
              variant="inline"
              retrying={loadingSlots}
              onRetry={() => setSlotsReloadTick((tick) => tick + 1)}
            />
          ) : !bookable || slots.length === 0 ? (
            <div className="rounded-xl border border-ochre-border bg-ochre-soft p-4 text-xs leading-relaxed text-charcoal-soft">
              {blockedReason
                ? `Momenteel niet boekbaar op deze datum (${blockedReason}). Kies een andere datum of suite.`
                : "Geen vrije tijdslots meer op deze datum. Probeer gerust morgen of een andere duur."}
            </div>
          ) : (
            <div className="space-y-3.5">
              {groupedSlots.map((group) => (
                <div key={group.key} className="space-y-1.5">
                  <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-muted">
                    {group.label}
                  </p>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {group.slots.map((slot) => {
                      const active = slot.startUtc === selectedSlotStart;
                      return (
                        <button
                          key={slot.startUtc}
                          type="button"
                          onClick={() => setSelectedSlotStart(slot.startUtc)}
                          className={`rounded-xl border px-2 py-2.5 text-center transition-all ${
                            active
                              ? "border-charcoal bg-charcoal text-canvas shadow-sm ring-2 ring-charcoal/20"
                              : "border-border-strong/75 bg-canvas text-charcoal hover:border-bronze hover:bg-bronze-soft/25"
                          }`}
                        >
                          <div className="text-xs font-semibold tabular-nums">
                            {slot.startLocalTime}
                          </div>
                          <div
                            className={`text-[10px] tabular-nums ${
                              active ? "text-canvas/75" : "text-ink-muted"
                            }`}
                          >
                            – {slot.endLocalTime}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Optional Add-ons */}
        {suiteAddons.length > 0 ? (
          <div className="space-y-2.5 border-t border-border/70 pt-5">
            <Label className="text-xs uppercase tracking-[0.12em] text-ink-muted">
              Verfijn jouw sessie (optioneel)
            </Label>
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
                    className={`flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-3.5 text-sm transition-all ${
                      checked
                        ? "border-bronze bg-bronze-soft/40 ring-1 ring-bronze/25"
                        : "border-border bg-canvas/70 hover:border-border-strong"
                    }`}
                  >
                    <div className="flex items-start gap-3">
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
                        className="mt-0.5 h-4 w-4 rounded accent-[var(--ps-bronze)]"
                      />
                      <div>
                        <p className="font-medium text-charcoal">{addon.name}</p>
                        {addon.description ? (
                          <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                            {addon.description}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div className="shrink-0 text-right text-xs font-semibold text-charcoal tabular-nums">
                      +{formatEuroCents(addonTotal)}
                      <div className="text-[10px] font-normal text-ink-muted">
                        {addon.pricingUnit === "PER_GUEST" ? "per gast" : "per sessie"}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Transparent Receipt Breakdown */}
        {quote ? (
          <div className="type-numeric space-y-2.5 rounded-2xl border border-border bg-surface/55 p-4 text-sm">
            <div className="flex justify-between text-xs text-charcoal-soft">
              <span>
                {selectedSuite.name} · {formatDurationHoursLabel(durationMins)}
              </span>
              <span className="tabular-nums">{formatEuroCents(quote.baseDurationPriceCents)}</span>
            </div>
            {quote.extraGuestsCents > 0 ? (
              <div className="flex justify-between text-xs text-charcoal-soft">
                <span>Extra gasten ({quote.extraGuestCount}×)</span>
                <span className="tabular-nums">{formatEuroCents(quote.extraGuestsCents)}</span>
              </div>
            ) : null}
            {quote.extrasCents > 0 ? (
              <div className="flex justify-between text-xs text-charcoal-soft">
                <span>Gekozen extra&apos;s ({selectedAddonIds.length})</span>
                <span className="tabular-nums">{formatEuroCents(quote.extrasCents)}</span>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between border-t border-dashed border-border-strong/70 pt-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-charcoal">
                  Totaalprijs all-in
                </p>
                <p className="text-[11px] text-ink-muted">
                  Incl. {formatEuroCents(quote.vatCents)} BTW (21%)
                </p>
              </div>
              <span className="type-price text-2xl font-normal tracking-tight text-charcoal tabular-nums">
                {formatEuroCents(quote.totalCents)}
              </span>
            </div>
            {depositDueCents > 0 ? (
              <p className="rounded-lg bg-surface-elevated/85 px-3 py-2 text-[11px] text-charcoal-soft">
                Aanbetaling mogelijk ({(location.depositBps / 100).toFixed(0)}%):{" "}
                <strong className="text-charcoal">{formatEuroCents(depositDueCents)}</strong> nu
                online, restant op locatie.
              </p>
            ) : null}
          </div>
        ) : null}

        {error ? (
          isOfflineOrServerError(errorKind) ? (
            <ApiErrorState kind={errorKind ?? "server"} variant="inline" />
          ) : (
            <div
              role="alert"
              className="rounded-xl border border-terracotta-border bg-terracotta-soft px-3.5 py-2.5 text-xs text-terracotta"
            >
              {error}
            </div>
          )
        ) : null}

        <div className="space-y-2.5">
          <Button
            type="button"
            size="lg"
            variant="charcoal"
            className="h-12 w-full rounded-xl text-sm tracking-wide shadow-sm"
            disabled={!selectedSlot || submitting}
            onClick={handleReserveHold}
          >
            {submitting
              ? "Tijdslot wordt vastgelegd..."
              : selectedSlot
                ? `Reserveer ${selectedSlot.startLocalTime}–${selectedSlot.endLocalTime}`
                : "Kies eerst een beschikbaar tijdslot"}
          </Button>
          <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-ink-muted">
            <ShieldCheckIcon className="h-3.5 w-3.5 text-[var(--ps-sage)]" />
            12 minuten exclusief vastgehouden · Geen verborgen boekingskosten
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
