"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared/money";
import { useRouter } from "@/i18n/navigation";
import { getNextRovingIndex } from "@/lib/a11y";
import { getFacilityLabel, type PublicLocationDetail } from "@/lib/storefront-shared";
import { resolveInitialSuiteSelection } from "@/lib/suite-detail-helpers";
import {
  clampGuestCount,
  computeClientQuotePreview,
  dedupeFacilities,
  formatDurationLabel,
  formatGuestCapacity,
  getEffectiveDurationOptions,
  getSuiteMinPriceCents,
  isValidLocalDateString,
  resolveDurationPricing,
  resolveInitialDurationMins,
  type ClientQuoteBreakdown,
} from "@/lib/suite-detail";
import {
  classifyApiError,
  isOfflineOrServerError,
  type StorefrontErrorKind,
} from "@/lib/storefront-states";
import {
  addDaysIso,
  buildWeekDateOptions,
  formatShortDutchDate,
  getUnavailableReasonMessage,
  groupSlotsByDaypart,
  type SlotItem,
} from "@/lib/booking-funnel-helpers";
import {
  AlertCircleIcon,
  ArrowRightIcon,
  CheckIcon,
  ClockIcon,
  PaymentMethodsStrip,
  PriceBreakdownList,
  ShieldCheckIcon,
  UsersIcon,
} from "./booking-funnel-chrome";
import { ApiErrorState, SlotGridSkeleton } from "./states";

const GUEST_TOKEN_STORAGE_KEY = "eigensauna_guest_session_token";

const ADDON_CATEGORY_NL: Record<string, string> = {
  FOOD_DRINK: "Eten & drinken",
  WELLNESS: "Wellness",
  ROMANCE: "Romantisch",
  ACCESSORY: "Comfort",
  OTHER: "Extra",
};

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

export interface SuiteQuoteSnapshot {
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
}

interface QuoteResponse {
  quote?: SuiteQuoteSnapshot;
  error?: { message?: string };
}

export interface InitialSuiteAvailability {
  suiteId: string;
  date: string;
  durationMins: number;
  bookable: boolean;
  unavailableReason?: string;
  slots: SlotItem[];
}

export interface InitialSuiteQuote {
  suiteId: string;
  durationMins: number;
  guestCount: number;
  quote: SuiteQuoteSnapshot;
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
  initialAvailability = null,
  initialQuote = null,
}: {
  location: PublicLocationDetail;
  defaultDate: string;
  minDate: string;
  defaultSuiteId?: string | undefined;
  defaultGuests?: number | undefined;
  defaultDurationMins?: number | undefined;
  selectedSuiteId?: string | undefined;
  onSelectSuite?: ((suiteId: string) => void) | undefined;
  initialAvailability?: InitialSuiteAvailability | null;
  initialQuote?: InitialSuiteQuote | null;
}) {
  const router = useRouter();
  const tLoading = useTranslations("states.loading");
  const widgetRef = React.useRef<HTMLDivElement | null>(null);
  const slotSectionRef = React.useRef<HTMLFieldSetElement | null>(null);
  const submitCtaRef = React.useRef<HTMLDivElement | null>(null);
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

  const initialDuration = initialSuite
    ? resolveInitialDurationMins(initialSuite, defaultDurationMins)
    : 120;
  const initialGuests = initialSuite ? clampGuestCount(defaultGuests, initialSuite) : 2;

  const [date, setDate] = React.useState<string>(defaultDate);
  const [durationMins, setDurationMins] = React.useState<number>(initialDuration);
  const [guestCount, setGuestCount] = React.useState<number>(initialGuests);
  const [selectedAddonIds, setSelectedAddonIds] = React.useState<string[]>([]);

  const hasHydratedAvailability =
    initialAvailability !== null &&
    selectedSuite !== null &&
    initialAvailability.suiteId === selectedSuite.id &&
    initialAvailability.date === defaultDate &&
    initialAvailability.durationMins === initialDuration;

  const hasHydratedQuote =
    initialQuote !== null &&
    selectedSuite !== null &&
    initialQuote.suiteId === selectedSuite.id &&
    initialQuote.durationMins === initialDuration &&
    initialQuote.guestCount === initialGuests;

  const [slots, setSlots] = React.useState<SlotItem[]>(
    hasHydratedAvailability ? initialAvailability.slots : [],
  );
  const [bookable, setBookable] = React.useState<boolean>(
    hasHydratedAvailability ? initialAvailability.bookable : true,
  );
  const [blockedReason, setBlockedReason] = React.useState<string | null>(
    hasHydratedAvailability ? initialAvailability.unavailableReason ?? null : null,
  );
  const [loadingSlots, setLoadingSlots] = React.useState<boolean>(!hasHydratedAvailability);
  const [slotsErrorKind, setSlotsErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const [slotsReloadTick, setSlotsReloadTick] = React.useState<number>(0);
  const [selectedSlotStart, setSelectedSlotStart] = React.useState<string | null>(null);
  const [serverQuoteState, setServerQuoteState] = React.useState<{
    key: string;
    quote: ClientQuoteBreakdown;
  } | null>(() => {
    if (!hasHydratedQuote || !selectedSuite || !initialQuote) return null;
    const initialPricing = resolveDurationPricing(selectedSuite, initialDuration);
    const q = initialQuote.quote;
    return {
      key: `${selectedSuite.id}:${initialDuration}:${initialGuests}:0`,
      quote: {
        durationMins: q.durationMins ?? initialDuration,
        guestCount: q.guestCount ?? initialGuests,
        includedGuests: q.includedGuests ?? initialPricing.includedGuests,
        extraGuestCount: q.extraGuestCount,
        extraGuestPriceCents: initialPricing.extraGuestPriceCents,
        baseDurationPriceCents: q.baseDurationPriceCents,
        extraGuestsCents: q.extraGuestsCents,
        extrasCents: q.extrasCents,
        discountCents: q.discountCents,
        subtotalCents: q.subtotalCents,
        vatRateBps: q.vatRateBps ?? 2100,
        vatCents: q.vatCents,
        totalCents: q.totalCents,
      },
    };
  });
  const [quoteSyncing, setQuoteSyncing] = React.useState<boolean>(false);
  const [submitting, setSubmitting] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string | null>(null);
  const [errorKind, setErrorKind] = React.useState<StorefrontErrorKind | null>(null);
  const hydratedAvailConsumedRef = React.useRef<boolean>(false);
  const hydratedQuoteConsumedRef = React.useRef<boolean>(false);
  const [inlineCtaVisible, setInlineCtaVisible] = React.useState<boolean>(false);

  // Track visibility of the in-card Reserve button so the sticky mobile CTA never duplicates it
  React.useEffect(() => {
    const target = submitCtaRef.current;
    if (!target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setInlineCtaVisible(entry.isIntersecting);
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [selectedSuite?.id]);
  const suiteRadioRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const durationRadioRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const slotRadioRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());

  const weekDates = React.useMemo(() => buildWeekDateOptions(minDate, 7), [minDate]);
  const groupedSlots = React.useMemo(() => groupSlotsByDaypart(slots), [slots]);
  const orderedSlots = React.useMemo(
    () => groupedSlots.flatMap((group) => group.slots),
    [groupedSlots],
  );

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

  const effectiveAddonIds = React.useMemo(
    () => selectedAddonIds.filter((id) => suiteAddons.some((addon) => addon.id === id)),
    [selectedAddonIds, suiteAddons],
  );

  const maxDate = React.useMemo(() => {
    if (!selectedSuite) return undefined;
    return addDaysIso(minDate, selectedSuite.maxAdvanceDays);
  }, [minDate, selectedSuite]);
  const selectedExtrasCents = React.useMemo(() => {
    return suiteAddons
      .filter((a) => effectiveAddonIds.includes(a.id))
      .reduce(
        (sum, addon) =>
          sum +
          (addon.pricingUnit === "PER_GUEST"
            ? addon.priceCents * effectiveGuestCount
            : addon.priceCents),
        0,
      );
  }, [suiteAddons, effectiveAddonIds, effectiveGuestCount]);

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

    if (
      !hydratedAvailConsumedRef.current &&
      slotsReloadTick === 0 &&
      initialAvailability &&
      initialAvailability.suiteId === selectedSuite.id &&
      initialAvailability.date === date &&
      initialAvailability.durationMins === effectiveDurationMins
    ) {
      hydratedAvailConsumedRef.current = true;
      setLoadingSlots(false);
      return;
    }
    hydratedAvailConsumedRef.current = true;

    const controller = new AbortController();
    setLoadingSlots(true);
    setSlots([]);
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
        if (controller.signal.aborted) return;
        React.startTransition(() => {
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
            setBlockedReason(json.error?.message ?? "Geen beschikbaarheid gevonden.");
            return;
          }
          setBookable(json.availability.bookable);
          setBlockedReason(json.availability.unavailableReason ?? null);
          setSlots(json.availability.slots);
        });
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
          return;
        }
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
        if (!controller.signal.aborted) setLoadingSlots(false);
      });

    return () => {
      controller.abort();
    };
  }, [selectedSuite, date, effectiveDurationMins, initialAvailability, slotsReloadTick]);

  React.useEffect(() => {
    if (!selectedSuite || !activeDurationPricing || !quoteKey) return;

    if (
      !hydratedQuoteConsumedRef.current &&
      initialQuote &&
      initialQuote.suiteId === selectedSuite.id &&
      initialQuote.durationMins === effectiveDurationMins &&
      initialQuote.guestCount === effectiveGuestCount &&
      selectedExtrasCents === 0
    ) {
      hydratedQuoteConsumedRef.current = true;
      setQuoteSyncing(false);
      return;
    }
    hydratedQuoteConsumedRef.current = true;

    const controller = new AbortController();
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
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as QuoteResponse;
      })
      .then((json) => {
        if (controller.signal.aborted || !json?.quote) return;
        const q = json.quote;
        React.startTransition(() => {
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
        });
      })
      .catch(() => {
        // Fall back to deterministic localQuote preview silently.
      })
      .finally(() => {
        if (!controller.signal.aborted) setQuoteSyncing(false);
      });

    return () => {
      controller.abort();
    };
  }, [
    selectedSuite,
    activeDurationPricing,
    quoteKey,
    effectiveDurationMins,
    effectiveGuestCount,
    selectedExtrasCents,
    initialQuote,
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
          addonIds: effectiveAddonIds,
          sessionToken,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        hold?: { holdId: string };
        error?: { code?: string; message?: string };
      };
      if (!res.ok || !json.hold) {
        if (res.status === 409 || res.status === 503) {
          setSelectedSlotStart(null);
          setSlotsReloadTick((tick) => tick + 1);
        }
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

  function handleStickyCtaAction() {
    if (selectedSlot) {
      void handleReserveHold();
      return;
    }
    const target = slotSectionRef.current ?? widgetRef.current;
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (!selectedSuite || !activeDurationPricing) {
    return (
      <Card>
        <CardContent className="p-6 text-sm text-ink-muted">
          Deze locatie heeft momenteel geen actieve suites.
        </CardContent>
      </Card>
    );
  }

  const displayHeadlineCents =
    activeQuote?.totalCents ?? getSuiteMinPriceCents(selectedSuite);
  const selectedSuiteFacilities = dedupeFacilities(selectedSuite.facilities);
  const vatPercent = activeQuote ? Math.round(activeQuote.vatRateBps / 100) : 21;
  const extraGuestCountPreview = Math.max(
    0,
    effectiveGuestCount - activeDurationPricing.includedGuests,
  );
  const hasLowAvailability = !loadingSlots && bookable && slots.length > 0 && slots.length <= 3;

  const fallbackFocusSlotStart =
    selectedSlotStart && orderedSlots.some((s) => s.startUtc === selectedSlotStart)
      ? selectedSlotStart
      : (orderedSlots[0]?.startUtc ?? null);

  function handleSuiteKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const nextIndex = getNextRovingIndex(event.key, index, location.suites.length, "both");
    if (nextIndex === null) return;
    event.preventDefault();
    const nextSuite = location.suites[nextIndex];
    if (nextSuite) {
      handleSelectSuite(nextSuite.id);
      suiteRadioRefs.current[nextIndex]?.focus();
    }
  }

  function handleDurationKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const nextIndex = getNextRovingIndex(
      event.key,
      index,
      effectiveDurationOptions.length,
      "horizontal",
    );
    if (nextIndex === null) return;
    event.preventDefault();
    const nextOption = effectiveDurationOptions[nextIndex];
    if (nextOption) {
      setDurationMins(nextOption.durationMins);
      durationRadioRefs.current[nextIndex]?.focus();
    }
  }

  function handleSlotKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, slotStartUtc: string) {
    const currentIndex = orderedSlots.findIndex((s) => s.startUtc === slotStartUtc);
    if (currentIndex < 0) return;
    const nextIndex = getNextRovingIndex(event.key, currentIndex, orderedSlots.length, "both");
    if (nextIndex === null) return;
    event.preventDefault();
    const nextSlot = orderedSlots[nextIndex];
    if (nextSlot) {
      setSelectedSlotStart(nextSlot.startUtc);
      slotRadioRefs.current.get(nextSlot.startUtc)?.focus();
    }
  }

  const stickySubtitle = selectedSlot
    ? `${selectedSuite.name} · ${selectedSlot.startLocalTime}–${selectedSlot.endLocalTime}`
    : loadingSlots
      ? `${selectedSuite.name} · Tijden ophalen...`
      : slots.length > 0
        ? `${selectedSuite.name} · ${slots.length} tijden vrij`
        : `${selectedSuite.name} · Kies datum & tijd`;

  return (
    <>
      <div ref={widgetRef} id="boeken-concierge" className="scroll-mt-24">
        <Card
          id="boeken"
          className="scroll-mt-24 overflow-hidden border-border-strong/90 bg-surface-elevated shadow-[var(--ps-shadow-card)]"
        >
          <CardHeader className="border-b border-border/80 bg-surface/55 pb-4">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-bronze-ink">
                  Live reserveren · Stap 1 van 3
                </p>
                <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="type-price font-serif text-3xl tracking-tight text-charcoal tabular-nums">
                    {formatEuroCents(displayHeadlineCents)}
                  </span>
                  <span className="text-xs text-ink-muted">
                    {activeQuote
                      ? `all-in incl. ${vatPercent}% BTW`
                      : `vanaf incl. ${vatPercent}% BTW`}
                  </span>
                </div>
              </div>
              <Badge tone="sage" className="shrink-0 whitespace-nowrap">
                € 0 boekingskosten
              </Badge>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-charcoal-soft">
              <CardTitle className="font-sans text-xs font-semibold text-charcoal">
                {selectedSuite.name}
              </CardTitle>
              <span className="inline-flex items-center gap-1.5">
                <ClockIcon className="h-3.5 w-3.5 text-bronze" />
                {formatDurationLabel(effectiveDurationMins)}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <UsersIcon className="h-3.5 w-3.5 text-bronze" />
                {formatGuestCapacity(selectedSuite.minGuests, selectedSuite.maxGuests)}
              </span>
            </div>
          </CardHeader>

          <CardContent className="space-y-6 pt-5">
            {/* Step 1: Suite Selection */}
            <fieldset className="space-y-2.5">
              <legend
                id="booking-suite-legend"
                className="text-xs font-semibold uppercase tracking-[0.12em] text-charcoal-soft"
              >
                1. Kies jouw privé suite
              </legend>
              <p className="text-[11px] text-ink-muted">
                {location.suites.length}{" "}
                {location.suites.length === 1 ? "suite beschikbaar" : "suites beschikbaar"}
              </p>
              <div
                role="radiogroup"
                aria-labelledby="booking-suite-legend"
                className={`grid gap-2.5 ${location.suites.length > 1 ? "sm:grid-cols-2" : "grid-cols-1"}`}
              >
                {location.suites.map((suite, idx) => {
                  const active = suite.id === selectedSuite.id;
                  const suiteMinPrice = getSuiteMinPriceCents(suite);
                  const suiteFacs = dedupeFacilities(suite.facilities);
                  const hiddenCount = Math.max(0, suiteFacs.length - 3);
                  return (
                    <button
                      key={suite.id}
                      ref={(el) => {
                        suiteRadioRefs.current[idx] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      tabIndex={active ? 0 : -1}
                      onClick={() => handleSelectSuite(suite.id)}
                      onKeyDown={(e) => handleSuiteKeyDown(e, idx)}
                      className={`group relative min-h-[48px] rounded-xl border p-3.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 ${
                        active
                          ? "border-bronze bg-bronze-soft/45 shadow-sm ring-1 ring-bronze/35"
                          : "border-border bg-canvas/85 hover:border-border-strong hover:bg-surface/65"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-serif text-base leading-snug text-charcoal">
                          {suite.name}
                        </span>
                        <span
                          aria-hidden="true"
                          className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                            active
                              ? "border-bronze bg-bronze text-canvas"
                              : "border-border-strong bg-surface-elevated"
                          }`}
                        >
                          {active ? <CheckIcon className="h-2.5 w-2.5" /> : null}
                        </span>
                      </div>
                      <p className="type-numeric mt-1 text-xs font-medium text-bronze-ink">
                        v.a. {formatEuroCents(suiteMinPrice)}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-muted">
                        {formatGuestCapacity(suite.minGuests, suite.maxGuests)} ·{" "}
                        {suite.cleaningBufferMins} min buffer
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
            </fieldset>

            {/* Step 2: 7-Day Quick-Pick Strip + Full Calendar Picker */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <Label
                  htmlFor="booking-date"
                  className="text-xs font-semibold uppercase tracking-[0.12em] text-charcoal-soft"
                >
                  2. Kies je datum
                </Label>
                <span className="text-xs font-medium capitalize text-charcoal">
                  {isValidLocalDateString(date) ? formatShortDutchDate(date) : "Kies een datum"}
                </span>
              </div>
              <div
                role="group"
                aria-label="Snelkeuze datum"
                className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1"
              >
                {weekDates.map((opt) => {
                  const active = date === opt.isoDate;
                  return (
                    <button
                      key={opt.isoDate}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setDate(opt.isoDate)}
                      className={`flex min-h-[48px] min-w-[68px] shrink-0 flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 ${
                        active
                          ? "border-charcoal bg-charcoal text-canvas shadow-sm"
                          : "border-border bg-canvas/85 text-charcoal hover:border-border-strong hover:bg-surface/70"
                      }`}
                    >
                      <span
                        className={`text-[10px] font-medium uppercase tracking-wider ${
                          active ? "text-canvas/80" : "text-ink-muted"
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span className="type-numeric mt-0.5 text-xs font-semibold tabular-nums">
                        {opt.sublabel}
                      </span>
                    </button>
                  );
                })}
              </div>
              <Input
                id="booking-date"
                type="date"
                min={minDate}
                max={maxDate}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-label="Kies een andere datum"
                className="rounded-xl border-border-strong/80 bg-canvas"
              />
            </div>
            {/* Step 3 & 4: Duration + Guests */}
            <div className="grid gap-4 sm:grid-cols-[1.25fr_0.95fr]">
              <fieldset className="min-w-0 space-y-2">
                <legend
                  id="booking-duration-legend"
                  className="text-xs font-semibold uppercase tracking-[0.12em] text-charcoal-soft"
                >
                  3. Duur
                </legend>
                <div
                  role="radiogroup"
                  aria-labelledby="booking-duration-legend"
                  className="flex flex-wrap gap-2"
                >
                  {effectiveDurationOptions.map((opt, idx) => {
                    const active = effectiveDurationMins === opt.durationMins;
                    return (
                      <button
                        key={opt.durationMins}
                        ref={(el) => {
                          durationRadioRefs.current[idx] = el;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        tabIndex={active ? 0 : -1}
                        onClick={() => setDurationMins(opt.durationMins)}
                        onKeyDown={(e) => handleDurationKeyDown(e, idx)}
                        className={`type-numeric min-h-[48px] min-w-[84px] flex-1 rounded-xl border px-3 py-2 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 ${
                          active
                            ? "border-bronze bg-bronze-soft/55 text-charcoal shadow-sm ring-1 ring-bronze/35"
                            : "border-border bg-canvas/85 text-charcoal-soft hover:border-border-strong"
                        }`}
                      >
                        <div className="text-xs font-semibold text-charcoal">
                          {formatDurationLabel(opt.durationMins)}
                        </div>
                        <div className="text-[11px] tabular-nums text-ink-muted">
                          {formatEuroCents(opt.priceCents)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="min-w-0 space-y-2">
                <span
                  id="booking-guests-label"
                  className="block text-xs font-semibold uppercase tracking-[0.12em] text-charcoal-soft"
                >
                  4. Gasten
                </span>
                <div
                  role="group"
                  aria-labelledby="booking-guests-label"
                  className="flex min-h-[54px] items-center justify-between rounded-xl border border-border-strong/80 bg-canvas/85 px-2"
                >
                  <button
                    type="button"
                    aria-label="Minder gasten"
                    disabled={effectiveGuestCount <= selectedSuite.minGuests}
                    onClick={() =>
                      setGuestCount((c) =>
                        Math.max(selectedSuite.minGuests, clampGuestCount(c, selectedSuite) - 1),
                      )
                    }
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-border-strong bg-surface-elevated text-base font-medium text-charcoal transition hover:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <span aria-hidden="true">−</span>
                  </button>
                  <div
                    className="px-1 text-center"
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                  >
                    <div className="type-numeric text-sm font-semibold tabular-nums text-charcoal">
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
                    className="flex h-11 w-11 items-center justify-center rounded-full border border-border-strong bg-surface-elevated text-base font-medium text-charcoal transition hover:border-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <span aria-hidden="true">+</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Step 5: Live Time Slots Grouped by Daypart (reserved min-height for 0 CLS) */}
            <fieldset
              ref={slotSectionRef}
              className="min-h-[120px] scroll-mt-24 space-y-3 border-t border-border/70 pt-5"
              aria-busy={loadingSlots}
            >
              <legend
                id="booking-slots-legend"
                className="text-xs font-semibold uppercase tracking-[0.12em] text-charcoal-soft"
              >
                5. Live tijdslots (NL-tijd)
              </legend>
              <div className="flex items-center justify-end">
                <span role="status" aria-live="polite" aria-atomic="true">
                  {loadingSlots ? (
                    <span className="text-[11px] text-ink-muted">Agenda synchroniseren...</span>
                  ) : hasLowAvailability ? (
                    <Badge tone="ochre">
                      Nog maar {slots.length} {slots.length === 1 ? "plek" : "plekken"} vrij
                    </Badge>
                  ) : (
                    <span className="type-numeric rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-charcoal-soft">
                      {slots.length} {slots.length === 1 ? "tijd vrij" : "tijden vrij"}
                    </span>
                  )}
                </span>
              </div>

              {!isValidLocalDateString(date) ? (
                <div className="rounded-xl border border-ochre-border bg-ochre-soft/75 p-4 text-xs leading-relaxed text-charcoal-soft">
                  Kies een geldige datum om beschikbare tijdslots te bekijken.
                </div>
              ) : loadingSlots && slots.length === 0 ? (
                <SlotGridSkeleton label={tLoading("slots")} />
              ) : slotsErrorKind ? (
                <ApiErrorState
                  kind={slotsErrorKind}
                  variant="inline"
                  retrying={loadingSlots}
                  onRetry={() => setSlotsReloadTick((tick) => tick + 1)}
                />
              ) : !bookable || slots.length === 0 ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="space-y-3 rounded-xl border border-ochre-border bg-ochre-soft/75 p-4 text-xs leading-relaxed text-charcoal-soft"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0 text-ochre" />
                    <p>{getUnavailableReasonMessage(blockedReason)}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-[44px]"
                    onClick={() => setDate((current) => addDaysIso(current, 1))}
                  >
                    <span>Bekijk volgende dag ({formatShortDutchDate(addDaysIso(date, 1))})</span>
                    <ArrowRightIcon className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <div
                  role="radiogroup"
                  aria-labelledby="booking-slots-legend"
                  className={`space-y-3.5 transition-opacity ${
                    loadingSlots ? "pointer-events-none opacity-60" : "opacity-100"
                  }`}
                >
                  {groupedSlots.map((group) => (
                    <div key={group.key} className="space-y-1.5">
                      <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-muted">
                        {group.label}
                      </p>
                      <div className="grid grid-cols-2 gap-2 min-[380px]:grid-cols-3 sm:grid-cols-4">
                        {group.slots.map((slot) => {
                          const active = slot.startUtc === selectedSlotStart;
                          const isTabStop = slot.startUtc === fallbackFocusSlotStart;
                          return (
                            <button
                              key={slot.startUtc}
                              ref={(el) => {
                                if (el) {
                                  slotRadioRefs.current.set(slot.startUtc, el);
                                } else {
                                  slotRadioRefs.current.delete(slot.startUtc);
                                }
                              }}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              aria-label={`Tijdslot ${slot.startLocalTime} tot ${slot.endLocalTime}`}
                              tabIndex={isTabStop ? 0 : -1}
                              onClick={() => setSelectedSlotStart(slot.startUtc)}
                              onKeyDown={(e) => handleSlotKeyDown(e, slot.startUtc)}
                              className={`type-numeric flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 ${
                                active
                                  ? "border-charcoal bg-charcoal text-canvas shadow-sm ring-2 ring-charcoal/20"
                                  : "border-border-strong/75 bg-canvas/85 text-charcoal hover:border-bronze hover:bg-bronze-soft/35"
                              }`}
                            >
                              <div className="text-[13px] font-semibold leading-tight tabular-nums">
                                {slot.startLocalTime}
                              </div>
                              <div
                                className={`text-[10px] tabular-nums ${
                                  active ? "text-canvas/80" : "text-ink-muted"
                                }`}
                              >
                                tot {slot.endLocalTime}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </fieldset>

            {/* Step 6: Optional Rituals & Add-ons */}
            {suiteAddons.length > 0 ? (
              <fieldset className="space-y-2.5 border-t border-border/70 pt-5">
                <legend className="text-xs font-semibold uppercase tracking-[0.12em] text-charcoal-soft">
                  6. Optionele extra&apos;s &amp; arrangementen
                </legend>
                <div className="space-y-2">
                  {suiteAddons.map((addon) => {
                    const checked = effectiveAddonIds.includes(addon.id);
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
                    const checkboxId = `booking-addon-${addon.id}`;
                    return (
                      <label
                        key={addon.id}
                        htmlFor={checkboxId}
                        className={`flex min-h-[52px] cursor-pointer items-start justify-between gap-3 rounded-xl border p-3.5 text-sm transition-all focus-within:ring-2 focus-within:ring-bronze ${
                          checked
                            ? "border-bronze bg-bronze-soft/40 ring-1 ring-bronze/25"
                            : "border-border bg-canvas/80 hover:border-border-strong"
                        }`}
                      >
                        <div className="flex min-w-0 items-start gap-3">
                          <input
                            id={checkboxId}
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedAddonIds((prev) =>
                                e.target.checked
                                  ? [...new Set([...prev, addon.id])]
                                  : prev.filter((id) => id !== addon.id),
                              )
                            }
                            className="mt-0.5 h-5 w-5 shrink-0 rounded accent-[var(--ps-bronze)] focus-visible:outline-none"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-charcoal">{addon.name}</span>
                              {ADDON_CATEGORY_NL[addon.category] ? (
                                <span className="rounded-full bg-surface px-1.5 py-0.5 text-[10px] text-ink-muted">
                                  {ADDON_CATEGORY_NL[addon.category]}
                                </span>
                              ) : null}
                            </div>
                            {addon.description ? (
                              <div className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                                {addon.description}
                              </div>
                            ) : null}
                          </div>
                        </div>
                        <div className="type-numeric shrink-0 text-right text-xs font-semibold tabular-nums text-charcoal">
                          +{formatEuroCents(addonTotal)}
                          <div className="text-[10px] font-normal text-ink-muted">{unitLabel}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            {/* Transparent Receipt Breakdown (reserved min-height for 0 CLS) */}
            {activeQuote ? (
              <div
                className="min-h-[124px] rounded-2xl border border-border bg-surface/55 p-4"
                aria-live="polite"
              >
                <PriceBreakdownList
                  baseLabel={`${selectedSuite.name} · ${formatDurationLabel(effectiveDurationMins)} (incl. ${activeQuote.includedGuests} ${activeQuote.includedGuests === 1 ? "persoon" : "personen"})`}
                  baseDurationPriceCents={activeQuote.baseDurationPriceCents}
                  extraGuestCount={activeQuote.extraGuestCount}
                  extraGuestsCents={activeQuote.extraGuestsCents}
                  extrasLabel={`Gekozen extra's (${effectiveAddonIds.length})`}
                  extrasCents={activeQuote.extrasCents}
                  discountCents={activeQuote.discountCents}
                  vatCents={activeQuote.vatCents}
                  totalCents={activeQuote.totalCents}
                  depositBps={location.depositBps}
                />
                {quoteSyncing ? (
                  <p className="mt-2 text-[11px] text-ink-muted">Prijs controleren...</p>
                ) : null}
              </div>
            ) : null}

            {error ? (
              isOfflineOrServerError(errorKind) ? (
                <ApiErrorState kind={errorKind ?? "server"} variant="inline" />
              ) : (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-terracotta-border bg-terracotta-soft px-3.5 py-2.5 text-xs text-terracotta"
                >
                  <AlertCircleIcon className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )
            ) : null}

            <div ref={submitCtaRef} className="space-y-3">
              <Button
                type="button"
                size="lg"
                variant="charcoal"
                className="h-auto min-h-[48px] w-full whitespace-normal rounded-xl px-4 py-3 text-center text-sm leading-snug tracking-wide shadow-sm"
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
                <ShieldCheckIcon className="h-3.5 w-3.5 shrink-0 text-sage" />
                <span>
                  Tijdslot wordt 12 min exclusief vastgehouden · Nog geen afschrijving
                </span>
              </p>
              <div className="border-t border-border/70 pt-3">
                <PaymentMethodsStrip compact />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Sticky mobile & tablet booking CTA bar (320px–1023px) */}
      {!inlineCtaVisible ? (
        <div
          role="region"
          aria-label="Snelle reserveringsbalk"
          className="safe-bottom-bar fixed inset-x-0 bottom-0 z-30 border-t border-border-strong/90 bg-canvas/95 px-4 pt-3 shadow-[0_-12px_32px_-16px_rgba(31,29,26,0.22)] backdrop-blur-md lg:hidden"
        >
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5">
                <span className="type-price text-xl font-normal text-charcoal sm:text-2xl">
                  {activeQuote
                    ? formatEuroCents(displayHeadlineCents)
                    : `v.a. ${formatEuroCents(displayHeadlineCents)}`}
                </span>
                <span className="text-[11px] text-ink-muted">all-in</span>
              </div>
              <p className="truncate text-xs text-charcoal-soft">{stickySubtitle}</p>
            </div>

            <Button
              type="button"
              size="lg"
              variant={selectedSlot ? "primary" : "charcoal"}
              disabled={submitting}
              onClick={handleStickyCtaAction}
              className="min-h-[48px] shrink-0 px-4 sm:px-6"
            >
              {submitting
                ? "Vastleggen..."
                : selectedSlot
                  ? "Reserveer nu"
                  : "Kies tijdslot"}
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
