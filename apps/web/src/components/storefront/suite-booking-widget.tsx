"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared";
import { useRouter } from "@/i18n/navigation";
import { getFacilityLabel, type PublicLocationDetail } from "@/lib/storefront-shared";
import {
  buildQuickDateOptions,
  formatShortDutchDate,
  groupSlotsByDaypart,
  resolveInitialSuiteSelection,
  type SlotItem,
} from "@/lib/suite-detail-helpers";
import {
  classifyApiError,
  isOfflineOrServerError,
  type StorefrontErrorKind,
} from "@/lib/storefront-states";
import { ApiErrorState, SlotGridSkeleton } from "./states";
import {
  clampGuestCount,
  computeClientQuotePreview,
  computeDepositBreakdown,
  dedupeFacilities,
  formatDurationLabel,
  formatGuestCapacity,
  formatUnavailableReason,
  getEffectiveDurationOptions,
  getSuiteMinPriceCents,
  isValidLocalDateString,
  resolveDurationPricing,
  resolveInitialDurationMins,
  type ClientQuoteBreakdown,
} from "@/lib/suite-detail";
import { CheckIcon, ClockIcon, ShieldCheckIcon, UsersIcon } from "./wellness-icons";

const GUEST_TOKEN_STORAGE_KEY = "eigensauna_guest_session_token";

function generateRandomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function getOrCreateGuestSessionToken(): string {
  if (typeof window === "undefined") return "";
  try {
    let token = window.sessionStorage.getItem(GUEST_TOKEN_STORAGE_KEY);
    if (!token || token.length < 16) {
      token = generateRandomHex(24);
      window.sessionStorage.setItem(GUEST_TOKEN_STORAGE_KEY, token);
    }
    return token;
  } catch {
    return generateRandomHex(24);
  }
}

function createIdempotencySuffix(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return generateRandomHex(16);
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
    durationMins?: number;
    guestCount?: number;
    includedGuests?: number;
    baseDurationPriceCents: number;
    extraGuestCount: number;
    extraGuestsCents: number;
    extrasCents: number;
    discountCents: number;
    subtotalCents: number;
    vatRateBps?: number;
    vatCents: number;
    totalCents: number;
  };
  error?: { message?: string };
}

export function SuiteBookingWidget({
  location,
  defaultDate,
  minDate,
  defaultSuiteId,
  defaultGuests,
  defaultDurationMins,
  selectedSuiteId: controlledSuiteId,
  onSelectSuite,
}: {
  location: PublicLocationDetail;
  defaultDate: string;
  minDate: string;
  defaultSuiteId?: string | undefined;
  defaultGuests?: number | undefined;
  defaultDurationMins?: number | undefined;
  selectedSuiteId?: string | undefined;
  onSelectSuite?: ((suiteId: string) => void) | undefined;
}) {
  const router = useRouter();
  const tLoading = useTranslations("states.loading");
  const initialSuite =
    location.suites.find((s) => s.id === (controlledSuiteId ?? defaultSuiteId)) ??
    resolveInitialSuiteSelection(location.suites, {
      ...(defaultGuests !== undefined ? { defaultGuests } : {}),
      ...(defaultDurationMins !== undefined ? { defaultDurationMins } : {}),
    });

  const [uncontrolledSuiteId, setUncontrolledSuiteId] = React.useState<string>(
    initialSuite?.id ?? "",
  );
  const activeSuiteId = controlledSuiteId ?? uncontrolledSuiteId;
  const selectedSuite =
    location.suites.find((s) => s.id === activeSuiteId) ?? location.suites[0] ?? null;

  const [date, setDate] = React.useState<string>(defaultDate);
  const [durationMins, setDurationMins] = React.useState<number>(() =>
    initialSuite ? resolveInitialDurationMins(initialSuite, defaultDurationMins) : 120,
  );
  const [guestCount, setGuestCount] = React.useState<number>(() =>
    initialSuite ? clampGuestCount(defaultGuests, initialSuite) : 2,
  );
  const [selectedAddonIds, setSelectedAddonIds] = React.useState<string[]>([]);
  const [slots, setSlots] = React.useState<SlotItem[]>([]);
  const [bookable, setBookable] = React.useState<boolean>(true);
  const [blockedReason, setBlockedReason] = React.useState<string | null>(null);
  const [loadingSlots, setLoadingSlots] = React.useState<boolean>(false);
  const [slotsErrorKind, setSlotsErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const [slotsReloadTick, setSlotsReloadTick] = React.useState<number>(0);
  const [selectedSlotStart, setSelectedSlotStart] = React.useState<string | null>(null);
  const [serverQuoteState, setServerQuoteState] = React.useState<{
    key: string;
    quote: ClientQuoteBreakdown;
  } | null>(null);
  const [quoteSyncing, setQuoteSyncing] = React.useState<boolean>(false);
  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errorKind, setErrorKind] = React.useState<StorefrontErrorKind | null>(null);

  const quickDates = React.useMemo(() => buildQuickDateOptions(minDate), [minDate]);
  const groupedSlots = React.useMemo(() => groupSlotsByDaypart(slots), [slots]);

  const effectiveDurationOptions = React.useMemo(
    () => (selectedSuite ? getEffectiveDurationOptions(selectedSuite) : []),
    [selectedSuite],
  );

  const effectiveDurationMins = React.useMemo(() => {
    if (!selectedSuite) return durationMins;
    if (effectiveDurationOptions.some((o) => o.durationMins === durationMins)) {
      return durationMins;
    }
    return effectiveDurationOptions[0]?.durationMins ?? selectedSuite.minDurationMins;
  }, [selectedSuite, effectiveDurationOptions, durationMins]);

  const effectiveGuestCount = React.useMemo(
    () => (selectedSuite ? clampGuestCount(guestCount, selectedSuite) : guestCount),
    [selectedSuite, guestCount],
  );

  const suiteAddons = React.useMemo(
    () =>
      location.addonExtras.filter(
        (addon) => addon.suiteId === null || addon.suiteId === selectedSuite?.id,
      ),
    [location.addonExtras, selectedSuite?.id],
  );

  const effectiveSelectedAddonIds = React.useMemo(
    () => selectedAddonIds.filter((id) => suiteAddons.some((addon) => addon.id === id)),
    [selectedAddonIds, suiteAddons],
  );

  const selectedExtrasCents = React.useMemo(() => {
    return suiteAddons
      .filter((a) => effectiveSelectedAddonIds.includes(a.id))
      .reduce(
        (sum, addon) =>
          sum +
          (addon.pricingUnit === "PER_GUEST"
            ? addon.priceCents * effectiveGuestCount
            : addon.priceCents),
        0,
      );
  }, [suiteAddons, effectiveSelectedAddonIds, effectiveGuestCount]);

  const activeDurationPricing = React.useMemo(
    () => (selectedSuite ? resolveDurationPricing(selectedSuite, effectiveDurationMins) : null),
    [selectedSuite, effectiveDurationMins],
  );

  const localQuote = React.useMemo(() => {
    if (!selectedSuite) return null;
    return computeClientQuotePreview({
      suite: selectedSuite,
      durationMins: effectiveDurationMins,
      guestCount: effectiveGuestCount,
      extrasCents: selectedExtrasCents,
    });
  }, [selectedSuite, effectiveDurationMins, effectiveGuestCount, selectedExtrasCents]);

  const quoteKey = selectedSuite
    ? `${selectedSuite.id}:${effectiveDurationMins}:${effectiveGuestCount}:${selectedExtrasCents}`
    : "";

  const prevSuiteIdRef = React.useRef<string | undefined>(selectedSuite?.id);

  // Sync raw widget state whenever selectedSuite changes from either the widget
  // selector or an external suite card in SuiteDetailWorkspace.
  React.useEffect(() => {
    if (!selectedSuite || prevSuiteIdRef.current === selectedSuite.id) return;
    prevSuiteIdRef.current = selectedSuite.id;
    setDurationMins((prev) => resolveInitialDurationMins(selectedSuite, prev));
    setGuestCount((prev) => clampGuestCount(prev, selectedSuite));
    setSelectedAddonIds((prev) =>
      prev.filter((id) =>
        location.addonExtras.some(
          (a) => a.id === id && (a.suiteId === null || a.suiteId === selectedSuite.id),
        ),
      ),
    );
  }, [selectedSuite, location.addonExtras]);

  const handleSelectSuite = React.useCallback(
    (suiteId: string) => {
      const nextSuite = location.suites.find((s) => s.id === suiteId);
      if (controlledSuiteId === undefined) {
        setUncontrolledSuiteId(suiteId);
      }
      onSelectSuite?.(suiteId);
      if (nextSuite) {
        prevSuiteIdRef.current = nextSuite.id;
        setDurationMins((prev) => resolveInitialDurationMins(nextSuite, prev));
        setGuestCount((prev) => clampGuestCount(prev, nextSuite));
        setSelectedAddonIds((prev) =>
          prev.filter((id) =>
            location.addonExtras.some(
              (a) => a.id === id && (a.suiteId === null || a.suiteId === nextSuite.id),
            ),
          ),
        );
      }
    },
    [controlledSuiteId, location.addonExtras, location.suites, onSelectSuite],
  );

  React.useEffect(() => {
    if (!selectedSuite || !isValidLocalDateString(date)) {
      setSlots([]);
      setSelectedSlotStart(null);
      setLoadingSlots(false);
      return;
    }

    const controller = new AbortController();
    let active = true;
    setLoadingSlots(true);
    setSelectedSlotStart(null);
    setError(null);
    setErrorKind(null);
    setSlotsErrorKind(null);

    fetch(
      `/api/v1/suites/${selectedSuite.id}/availability?date=${encodeURIComponent(
        date,
      )}&duration_mins=${effectiveDurationMins}`,
      { cache: "no-store", signal: controller.signal },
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
        if (!active || (err instanceof DOMException && err.name === "AbortError")) return;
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
      controller.abort();
    };
  }, [selectedSuite, date, effectiveDurationMins, slotsReloadTick]);

  React.useEffect(() => {
    if (!selectedSuite || !activeDurationPricing || !quoteKey) return;
    const controller = new AbortController();
    let active = true;
    setQuoteSyncing(true);

    fetch(`/api/v1/suites/${selectedSuite.id}/quote`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        durationMins: effectiveDurationMins,
        guestCount: effectiveGuestCount,
        extrasCents: selectedExtrasCents,
      }),
    })
      .then((res) => res.json() as Promise<QuoteResponse>)
      .then((json) => {
        if (!active || !json.quote) return;
        const q = json.quote;
        setServerQuoteState({
          key: quoteKey,
          quote: {
            durationMins: q.durationMins ?? effectiveDurationMins,
            guestCount: q.guestCount ?? effectiveGuestCount,
            includedGuests: q.includedGuests ?? activeDurationPricing.includedGuests,
            extraGuestCount: q.extraGuestCount,
            extraGuestPriceCents: activeDurationPricing.extraGuestPriceCents,
            baseDurationPriceCents: q.baseDurationPriceCents,
            extraGuestsCents: q.extraGuestsCents,
            extrasCents: q.extrasCents,
            discountCents: q.discountCents,
            subtotalCents: q.subtotalCents,
            vatRateBps: q.vatRateBps ?? 2100,
            vatCents: q.vatCents,
            totalCents: q.totalCents,
          },
        });
      })
      .catch(() => {
        // Fall back to deterministic localQuote preview silently.
      })
      .finally(() => {
        if (active) setQuoteSyncing(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    selectedSuite,
    activeDurationPricing,
    quoteKey,
    effectiveDurationMins,
    effectiveGuestCount,
    selectedExtrasCents,
  ]);

  const selectedSlot = slots.find((s) => s.startUtc === selectedSlotStart) ?? null;
  const activeQuote =
    serverQuoteState && serverQuoteState.key === quoteKey
      ? serverQuoteState.quote
      : localQuote;

  async function handleReserveHold() {
    if (!selectedSuite || !selectedSlot) return;
    setSubmitting(true);
    setError(null);
    setErrorKind(null);

    try {
      const sessionToken = getOrCreateGuestSessionToken();
      const idempotencyKey = `hold-${selectedSuite.id}-${selectedSlot.startUtc}-${createIdempotencySuffix()}`;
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
          guestCount: effectiveGuestCount,
          addonIds: effectiveSelectedAddonIds,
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

  if (!selectedSuite || !activeDurationPricing) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-ink-muted">
          Deze locatie heeft momenteel geen boekbare suites.
        </CardContent>
      </Card>
    );
  }

  const displayHeadlineCents =
    activeQuote?.totalCents ?? getSuiteMinPriceCents(selectedSuite);
  const deposit = activeQuote
    ? computeDepositBreakdown(activeQuote.totalCents, location.depositBps)
    : null;
  const selectedSuiteFacilities = dedupeFacilities(selectedSuite.facilities);
  const vatPercent = activeQuote ? Math.round(activeQuote.vatRateBps / 100) : 21;
  const extraGuestCountPreview = Math.max(
    0,
    effectiveGuestCount - activeDurationPricing.includedGuests,
  );

  return (
    <Card
      id="boeken-concierge"
      className="overflow-hidden rounded-[1.5rem] border-border-strong/75 bg-surface-elevated shadow-[0_24px_54px_-28px_rgba(31,29,26,0.22)]"
    >
      {/* Editorial Concierge Price Header */}
      <CardHeader className="border-b border-border/80 bg-gradient-to-b from-surface/75 to-surface-elevated pb-5 pt-6">
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="min-w-0">
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-bronze-ink">
              Live reserveren
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="type-price font-serif text-3xl tracking-tight text-charcoal">
                {formatEuroCents(displayHeadlineCents)}
              </span>
              <span className="text-xs text-ink-muted">
                {activeQuote ? `all-in incl. ${vatPercent}% BTW` : `vanaf incl. ${vatPercent}% BTW`}
              </span>
            </div>
          </div>
          <Badge tone="sage" className="shrink-0 gap-1.5 whitespace-nowrap py-1">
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
            {formatGuestCapacity(selectedSuite.minGuests, selectedSuite.maxGuests)}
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
              const suiteMinPrice = getSuiteMinPriceCents(suite);
              const suiteFacs = dedupeFacilities(suite.facilities);
              const hiddenCount = Math.max(0, suiteFacs.length - 3);
              return (
                <button
                  key={suite.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectSuite(suite.id)}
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
                    v.a. {formatEuroCents(suiteMinPrice)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    {formatGuestCapacity(suite.minGuests, suite.maxGuests)} · {suite.cleaningBufferMins} min buffer
                  </p>
                  {suiteFacs.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {suiteFacs.slice(0, 3).map((fac) => (
                        <span
                          key={fac}
                          className="rounded-full bg-surface-elevated/90 px-2 py-0.5 text-[10px] text-charcoal-soft"
                        >
                          {getFacilityLabel(fac)}
                        </span>
                      ))}
                      {hiddenCount > 0 ? (
                        <span className="rounded bg-surface px-1.5 py-0.5 text-[10px] font-medium text-bronze-ink">
                          +{hiddenCount} meer
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </button>
              );
            })}
          </div>

          {selectedSuite.description || selectedSuiteFacilities.length > 3 ? (
            <div className="rounded-lg border border-border/70 bg-surface/50 p-3 text-xs text-charcoal-soft">
              {selectedSuite.description ? (
                <p className="leading-relaxed">{selectedSuite.description}</p>
              ) : null}
              {selectedSuiteFacilities.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-1">
                  {selectedSuiteFacilities.map((fac) => (
                    <span
                      key={fac}
                      className="rounded-full border border-border/70 bg-surface-elevated px-2 py-0.5 text-[10px] text-charcoal-soft"
                    >
                      {getFacilityLabel(fac)}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Step 2: Date with quick-select chips */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="booking-date" className="text-xs uppercase tracking-[0.12em] text-ink-muted">
              2. Datum
            </Label>
            <span className="text-xs font-medium text-charcoal">
              {isValidLocalDateString(date) ? formatShortDutchDate(date) : "Kies een datum"}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {quickDates.map((opt) => {
              const active = date === opt.isoDate;
              return (
                <button
                  key={opt.isoDate}
                  type="button"
                  aria-pressed={active}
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
              {effectiveDurationOptions.map((opt) => {
                const active = effectiveDurationMins === opt.durationMins;
                return (
                  <button
                    key={opt.durationMins}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDurationMins(opt.durationMins)}
                    className={`type-numeric flex-1 min-w-[84px] rounded-xl border px-3 py-2 text-left transition-all ${
                      active
                        ? "border-bronze bg-bronze-soft/50 ring-1 ring-bronze/30"
                        : "border-border bg-canvas hover:border-border-strong"
                    }`}
                  >
                    <div className="text-xs font-semibold text-charcoal">
                      {formatDurationLabel(opt.durationMins)}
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
                disabled={effectiveGuestCount <= selectedSuite.minGuests}
                onClick={() =>
                  setGuestCount((c) =>
                    Math.max(selectedSuite.minGuests, clampGuestCount(c, selectedSuite) - 1),
                  )
                }
                className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-surface-elevated text-base font-medium text-charcoal transition hover:border-charcoal disabled:cursor-not-allowed disabled:opacity-35"
              >
                −
              </button>
              <div className="text-center">
                <div className="text-sm font-semibold text-charcoal">
                  {effectiveGuestCount} {effectiveGuestCount === 1 ? "gast" : "gasten"}
                </div>
                <div className="text-[10px] text-ink-muted">
                  {extraGuestCountPreview > 0 && activeDurationPricing.extraGuestPriceCents > 0
                    ? `+${formatEuroCents(
                        extraGuestCountPreview * activeDurationPricing.extraGuestPriceCents,
                      )} extra`
                    : `t/m ${activeDurationPricing.includedGuests} inbegrepen`}
                </div>
              </div>
              <button
                type="button"
                aria-label="Meer gasten"
                disabled={effectiveGuestCount >= selectedSuite.maxGuests}
                onClick={() =>
                  setGuestCount((c) =>
                    Math.min(selectedSuite.maxGuests, clampGuestCount(c, selectedSuite) + 1),
                  )
                }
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

          {!isValidLocalDateString(date) ? (
            <div className="rounded-xl border border-ochre-border bg-ochre-soft p-4 text-xs leading-relaxed text-charcoal-soft">
              Kies een geldige datum om beschikbare tijdslots te bekijken.
            </div>
          ) : loadingSlots ? (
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
              {formatUnavailableReason(blockedReason)}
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
                          aria-pressed={active}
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
                const checked = effectiveSelectedAddonIds.includes(addon.id);
                const addonTotal =
                  addon.pricingUnit === "PER_GUEST"
                    ? addon.priceCents * effectiveGuestCount
                    : addon.priceCents;
                const unitLabel =
                  addon.pricingUnit === "PER_GUEST"
                    ? effectiveGuestCount > 1
                      ? `${effectiveGuestCount} × ${formatEuroCents(addon.priceCents)} p.p.`
                      : `${formatEuroCents(addon.priceCents)} per gast`
                    : "per boeking";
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
                              ? [...new Set([...prev, addon.id])]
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
                      <div className="text-[10px] font-normal text-ink-muted">{unitLabel}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Transparent Receipt Breakdown */}
        {activeQuote ? (
          <div
            className="type-numeric space-y-2.5 rounded-2xl border border-border bg-surface/55 p-4 text-sm"
            aria-live="polite"
          >
            <div className="flex justify-between gap-3 text-xs text-charcoal-soft">
              <span>
                {selectedSuite.name} · {formatDurationLabel(effectiveDurationMins)} (incl.{" "}
                {activeQuote.includedGuests}{" "}
                {activeQuote.includedGuests === 1 ? "persoon" : "personen"})
              </span>
              <span className="shrink-0 tabular-nums">
                {formatEuroCents(activeQuote.baseDurationPriceCents)}
              </span>
            </div>
            {activeQuote.extraGuestsCents > 0 ? (
              <div className="flex justify-between gap-3 text-xs text-charcoal-soft">
                <span>
                  Extra gasten ({activeQuote.extraGuestCount} ×{" "}
                  {formatEuroCents(activeQuote.extraGuestPriceCents)})
                </span>
                <span className="shrink-0 tabular-nums">
                  {formatEuroCents(activeQuote.extraGuestsCents)}
                </span>
              </div>
            ) : null}
            {activeQuote.extrasCents > 0 ? (
              <div className="flex justify-between gap-3 text-xs text-charcoal-soft">
                <span>Gekozen extra&apos;s ({effectiveSelectedAddonIds.length})</span>
                <span className="shrink-0 tabular-nums">
                  {formatEuroCents(activeQuote.extrasCents)}
                </span>
              </div>
            ) : null}
            {activeQuote.discountCents > 0 ? (
              <div className="flex justify-between gap-3 text-xs text-sage">
                <span>Korting</span>
                <span className="shrink-0 tabular-nums">
                  −{formatEuroCents(activeQuote.discountCents)}
                </span>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between gap-3 border-t border-dashed border-border-strong/70 pt-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.1em] text-charcoal">
                  Totaalprijs all-in
                </p>
                <p className="text-[11px] text-ink-muted">
                  Incl. {formatEuroCents(activeQuote.vatCents)} BTW ({vatPercent}%).
                  {quoteSyncing ? " Prijs controleren..." : ""}
                </p>
              </div>
              <span className="type-price shrink-0 text-2xl font-normal tracking-tight text-charcoal tabular-nums">
                {formatEuroCents(activeQuote.totalCents)}
              </span>
            </div>
            {deposit ? (
              <p className="rounded-lg bg-surface-elevated/85 px-3 py-2 text-[11px] text-charcoal-soft">
                Nu te betalen aanbetaling ({deposit.percentLabel}):{" "}
                <strong className="text-charcoal">
                  {formatEuroCents(deposit.depositDueCents)}
                </strong>{" "}
                · Restbedrag later: {formatEuroCents(deposit.remainingCents)}.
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
            className="h-auto min-h-12 w-full whitespace-normal rounded-xl px-4 py-2.5 text-center text-sm leading-snug tracking-wide shadow-sm"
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
