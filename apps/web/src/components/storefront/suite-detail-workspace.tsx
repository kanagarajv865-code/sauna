"use client";

import * as React from "react";
import { Badge, Button, Card, CardContent } from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared";
import { Link } from "@/i18n/navigation";
import { getFacilityLabel, type PublicLocationDetail } from "@/lib/storefront-shared";
import {
  computeReviewCategoryAverages,
  formatDurationHoursLabel,
  formatReviewDateDutch,
  resolveInitialSuiteSelection,
  type VenueVisualVariant,
} from "@/lib/suite-detail-helpers";
import { getSuiteMinPriceCents } from "@/lib/suite-detail";
import { SuiteBookingWidget } from "./suite-booking-widget";
import { VenueVisual } from "./venue-visual";
import {
  CheckIcon,
  CleaningSparkleIcon,
  ClockIcon,
  FACILITY_DESCRIPTIONS,
  FacilityIcon,
  LiveCalendarIcon,
  MapPinIcon,
  PrivacyLockIcon,
  ShieldCheckIcon,
  StarFilledIcon,
  TransparentPriceIcon,
  UsersIcon,
} from "./wellness-icons";

const SUITE_VARIANTS: readonly VenueVisualVariant[] = [
  "timber",
  "thermal",
  "sanctuary",
  "courtyard",
];

function CancellationTierVisual({ policyType }: { policyType: string }) {
  const tiers =
    policyType === "FLEXIBLE"
      ? [
          { label: "Tot 48u vooraf", value: "100% gratis", tone: "bg-[var(--ps-sage)]" },
          { label: "48u – 24u", value: "50% retour", tone: "bg-bronze" },
          { label: "< 24u", value: "Geen restitutie", tone: "bg-border-strong" },
        ]
      : policyType === "STRICT"
        ? [
            { label: "Tot 7 dagen", value: "100% gratis", tone: "bg-[var(--ps-sage)]" },
            { label: "< 7 dagen", value: "Geen restitutie", tone: "bg-border-strong" },
          ]
        : [
            { label: "Tot 72u vooraf", value: "100% gratis", tone: "bg-[var(--ps-sage)]" },
            { label: "72u – 24u", value: "50% retour", tone: "bg-bronze" },
            { label: "< 24u", value: "Geen restitutie", tone: "bg-border-strong" },
          ];

  return (
    <div className="mt-4 space-y-2">
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-surface">
        {tiers.map((tier) => (
          <div key={tier.label} className={`h-full flex-1 ${tier.tone} first:rounded-l-full last:rounded-r-full`} />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-3">
        {tiers.map((tier) => (
          <div key={tier.label} className="text-[11px]">
            <p className="font-medium text-charcoal">{tier.label}</p>
            <p className="text-ink-muted">{tier.value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SuiteDetailWorkspace({
  location,
  defaultDate,
  minDate,
  policy,
  initialSuiteId,
  defaultGuests,
  defaultDurationMins,
}: {
  location: PublicLocationDetail;
  defaultDate: string;
  minDate: string;
  policy: { title: string; summary: string };
  initialSuiteId?: string | undefined;
  defaultGuests?: number | undefined;
  defaultDurationMins?: number | undefined;
}) {
  const initialSuite =
    (initialSuiteId
      ? location.suites.find((s) => s.id === initialSuiteId)
      : undefined) ??
    resolveInitialSuiteSelection(location.suites, {
      ...(defaultGuests !== undefined ? { defaultGuests } : {}),
      ...(defaultDurationMins !== undefined ? { defaultDurationMins } : {}),
    });
  const [selectedSuiteId, setSelectedSuiteId] = React.useState<string>(
    initialSuite?.id ?? "",
  );
  const [openFaqIndex, setOpenFaqIndex] = React.useState<number | null>(0);

  const selectedSuite =
    location.suites.find((s) => s.id === selectedSuiteId) ?? location.suites[0] ?? null;

  const minCleaningBuffer =
    location.suites.length > 0
      ? Math.min(...location.suites.map((s) => s.cleaningBufferMins))
      : 30;

  const categoryAverages = React.useMemo(
    () => computeReviewCategoryAverages(location.reviews),
    [location.reviews],
  );

  function handleSelectSuiteAndFocus(suiteId: string, shouldScroll = false) {
    setSelectedSuiteId(suiteId);
    if (shouldScroll && typeof document !== "undefined") {
      document.getElementById("boeken-concierge")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }
  }

  return (
    <>
      {/* 4-Pillar Hospitality Trust Strip */}
      <section
        aria-label="EigenSauna garanties"
        className="grid gap-3 rounded-2xl border border-border bg-surface/55 p-4 sm:grid-cols-2 lg:grid-cols-4 lg:p-5"
      >
        {[
          {
            icon: PrivacyLockIcon,
            title: "100% privé toegang",
            body: "Volledige suite exclusief voor jouw gezelschap",
          },
          {
            icon: CleaningSparkleIcon,
            title: `${minCleaningBuffer} min schoonmaakbuffer`,
            body: "Altijd grondig gereinigd en ververst tussen sessies",
          },
          {
            icon: LiveCalendarIcon,
            title: "Live beschikbaarheid",
            body: "Directe bevestiging zonder dubbele boekingen",
          },
          {
            icon: TransparentPriceIcon,
            title: "All-in incl. 21% BTW",
            body: "Geen verborgen service- of boekingskosten",
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-bronze">
                <Icon className="h-4 w-4" />
              </div>
              <div>
                <p className="text-xs font-semibold text-charcoal">{item.title}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">{item.body}</p>
              </div>
            </div>
          );
        })}
      </section>

      {/* Main 2-Column Editorial + Sticky Booking Concierge Grid */}
      <div className="grid gap-10 pb-20 lg:grid-cols-[1.12fr_0.88fr] lg:items-start lg:pb-8">
        <div className="space-y-12">
          {/* Editorial About Section */}
          {location.description ? (
            <section className="space-y-3">
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-bronze-ink">
                De ervaring
              </p>
              <h2 className="font-serif text-3xl tracking-tight text-charcoal">
                Over {location.name}
              </h2>
              {location.summary ? (
                <p className="font-serif text-lg leading-relaxed text-charcoal">
                  {location.summary}
                </p>
              ) : null}
              <p className="text-[15px] leading-7 text-charcoal-soft">{location.description}</p>
            </section>
          ) : null}

          {/* Interactive Architectural Suite Showcase */}
          {location.suites.length > 0 ? (
            <section id="suites" className="scroll-mt-24 space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-bronze-ink">
                    Privé suites
                  </p>
                  <h2 className="mt-1 font-serif text-3xl tracking-tight text-charcoal">
                    Kies jouw wellness-suite
                  </h2>
                </div>
                <span className="text-xs text-ink-muted">
                  Klik op een suite om direct live tijden te bekijken
                </span>
              </div>

              <div className="space-y-4">
                {location.suites.map((suite, idx) => {
                  const isSelected = suite.id === selectedSuite?.id;
                  const variant = SUITE_VARIANTS[idx % SUITE_VARIANTS.length]!;
                  const minSuitePrice =
                    suite.durationOptions.length > 0
                      ? Math.min(...suite.durationOptions.map((d) => d.priceCents))
                      : suite.basePriceCents;

                  return (
                    <article
                      key={suite.id}
                      className={`overflow-hidden rounded-2xl border bg-surface-elevated transition-all ${
                        isSelected
                          ? "border-bronze shadow-[var(--ps-shadow-soft)] ring-1 ring-bronze/30"
                          : "border-border hover:border-border-strong"
                      }`}
                    >
                      <div className="grid sm:grid-cols-[200px_1fr]">
                        <div className="relative h-44 sm:h-full">
                          <VenueVisual
                            slug={`${location.slug}-${suite.slug}`}
                            label={suite.name}
                            imageUrl={suite.coverImageUrl}
                            variant={variant}
                            className="h-full w-full"
                          />
                          {isSelected ? (
                            <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-charcoal/85 px-2.5 py-1 text-[10px] font-medium uppercase tracking-[0.12em] text-canvas backdrop-blur-sm">
                              <CheckIcon className="h-3 w-3 text-bronze-soft" />
                              Geselecteerd
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-col justify-between gap-4 p-5">
                          <div className="space-y-2.5">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <div>
                                <h3 className="font-serif text-2xl tracking-tight text-charcoal">
                                  {suite.name}
                                </h3>
                                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                                  <span className="inline-flex items-center gap-1">
                                    <UsersIcon className="h-3.5 w-3.5 text-bronze" />
                                    {suite.minGuests}–{suite.maxGuests} gasten
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <ClockIcon className="h-3.5 w-3.5 text-bronze" />
                                    {suite.cleaningBufferMins} min schoonmaakbuffer
                                  </span>
                                </div>
                              </div>
                              <div className="text-right">
                                <p className="text-[11px] uppercase tracking-[0.12em] text-ink-muted">
                                  Vanaf
                                </p>
                                <p className="font-serif text-2xl text-charcoal tabular-nums">
                                  {formatEuroCents(minSuitePrice)}
                                </p>
                              </div>
                            </div>

                            {suite.description ? (
                              <p className="text-sm leading-relaxed text-charcoal-soft">
                                {suite.description}
                              </p>
                            ) : null}

                            {suite.facilities.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                {suite.facilities.map((fac) => (
                                  <span
                                    key={fac}
                                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] font-medium text-charcoal-soft"
                                  >
                                    <FacilityIcon slug={fac} className="h-3.5 w-3.5 text-bronze" />
                                    {getFacilityLabel(fac)}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3.5">
                            <div className="flex flex-wrap gap-1.5">
                              {suite.durationOptions.map((opt) => (
                                <span
                                  key={opt.durationMins}
                                  className="rounded-lg bg-surface/80 px-2.5 py-1 text-[11px] text-charcoal-soft tabular-nums"
                                >
                                  {formatDurationHoursLabel(opt.durationMins)} ·{" "}
                                  <strong className="font-medium text-charcoal">
                                    {formatEuroCents(opt.priceCents)}
                                  </strong>
                                </span>
                              ))}
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant={isSelected ? "charcoal" : "outline"}
                              onClick={() => handleSelectSuiteAndFocus(suite.id, true)}
                            >
                              {isSelected ? "Tijdslot kiezen" : "Selecteer suite"}
                            </Button>
                          </div>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Facilities & Rituals Grid */}
          {location.facilities.length > 0 ? (
            <section id="faciliteiten" className="scroll-mt-24 space-y-5">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-bronze-ink">
                  Faciliteiten &amp; rituelen
                </p>
                <h2 className="mt-1 font-serif text-3xl tracking-tight text-charcoal">
                  Alles voor jouw besloten wellnessmoment
                </h2>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {location.facilities.map((fac) => (
                  <div
                    key={fac}
                    className="flex items-start gap-3.5 rounded-2xl border border-border bg-surface-elevated p-4 transition-colors hover:border-border-strong"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-bronze-soft/55 text-bronze-ink">
                      <FacilityIcon slug={fac} className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-charcoal">
                        {getFacilityLabel(fac)}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                        {FACILITY_DESCRIPTIONS[fac] ??
                          "Beschikbaar in deze privé wellness-locatie"}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Policy & Directions Editorial Split */}
          <section id="voorwaarden" className="scroll-mt-24 space-y-5">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-bronze-ink">
                Praktisch &amp; voorwaarden
              </p>
              <h2 className="mt-1 font-serif text-3xl tracking-tight text-charcoal">
                Heldere afspraken vooraf
              </h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Card className="bg-surface-elevated">
                <CardContent className="p-6">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--ps-sage-soft)] text-[var(--ps-sage)]">
                      <ShieldCheckIcon className="h-4 w-4" />
                    </div>
                    <h3 className="font-serif text-xl text-charcoal">{policy.title}</h3>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-charcoal-soft">
                    {policy.summary}
                  </p>
                  <CancellationTierVisual policyType={location.cancellationPolicyType} />
                </CardContent>
              </Card>

              <Card className="bg-surface-elevated">
                <CardContent className="flex h-full flex-col justify-between p-6">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-bronze-soft/65 text-bronze-ink">
                        <MapPinIcon className="h-4 w-4" />
                      </div>
                      <h3 className="font-serif text-xl text-charcoal">
                        Bereikbaarheid &amp; aankomst
                      </h3>
                    </div>
                    <p className="mt-3 text-sm font-medium text-charcoal">
                      {location.addressLine1}, {location.postcode} {location.city}
                      {location.province ? ` · ${location.province}` : ""}
                    </p>
                    <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                      {location.directions ??
                        "Na bevestiging ontvang je de exacte aankomst- en toegangsinstructies direct per e-mail en in Mijn account."}
                    </p>
                  </div>
                  <div className="mt-4 border-t border-border/70 pt-3">
                    <Link
                      href={`/zoeken?city=${encodeURIComponent(location.city)}`}
                      className="text-xs font-medium text-bronze-ink underline-offset-4 hover:underline"
                    >
                      Meer privé sauna&apos;s in {location.city} bekijken →
                    </Link>
                  </div>
                </CardContent>
              </Card>
            </div>
          </section>

          {/* Quiet-Luxury FAQ Accordion */}
          {location.faqs.length > 0 ? (
            <section id="faq" className="scroll-mt-24 space-y-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-bronze-ink">
                  Goed om te weten
                </p>
                <h2 className="mt-1 font-serif text-3xl tracking-tight text-charcoal">
                  Veelgestelde vragen
                </h2>
              </div>
              <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface-elevated">
                {location.faqs.map((faq, idx) => {
                  const isOpen = openFaqIndex === idx;
                  return (
                    <div key={idx} className="transition-colors">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                        className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left hover:bg-surface/40"
                      >
                        <span className="font-medium text-charcoal">{faq.question}</span>
                        <span
                          aria-hidden="true"
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border text-sm text-bronze-ink transition-transform duration-200 ${
                            isOpen ? "rotate-45 border-bronze bg-bronze-soft/50" : "bg-canvas"
                          }`}
                        >
                          +
                        </span>
                      </button>
                      {isOpen ? (
                        <div className="px-5 pb-5 pr-12 text-sm leading-relaxed text-ink-muted">
                          {faq.answer}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Verified Reviews + Category Breakdown */}
          <section id="beoordelingen" className="scroll-mt-24 space-y-5">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-bronze-ink">
                  Ervaringen van gasten
                </p>
                <h2 className="mt-1 font-serif text-3xl tracking-tight text-charcoal">
                  Geverifieerde beoordelingen
                </h2>
              </div>
              <Badge tone="sand">Uitsluitend na afgerond verblijf</Badge>
            </div>

            {location.reviews.length === 0 ? (
              <Card className="bg-surface/50">
                <CardContent className="flex flex-col gap-2 p-6 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="font-serif text-xl text-charcoal">
                      Nog geen geverifieerde reviews voor deze locatie
                    </p>
                    <p className="mt-1 text-sm text-ink-muted">
                      EigenSauna toont uitsluitend beoordelingen van gasten met een voltooide
                      reservering. Deel na jouw bezoek eenvoudig je ervaring via Mijn account.
                    </p>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <div className="space-y-5">
                {categoryAverages ? (
                  <Card className="bg-surface/55">
                    <CardContent className="grid gap-6 p-6 sm:grid-cols-[170px_1fr] sm:items-center">
                      <div className="space-y-1 border-b border-border pb-4 sm:border-b-0 sm:border-r sm:pb-0 sm:pr-6">
                        <div className="flex items-baseline gap-1.5">
                          <span className="font-serif text-5xl tracking-tight text-charcoal">
                            {location.ratingAvg.toFixed(1)}
                          </span>
                          <span className="text-sm text-ink-muted">/ 5</span>
                        </div>
                        <div className="flex items-center gap-0.5 text-bronze">
                          {Array.from({ length: 5 }).map((_, i) => (
                            <StarFilledIcon
                              key={i}
                              className={`h-3.5 w-3.5 ${
                                i < Math.round(location.ratingAvg)
                                  ? "text-bronze"
                                  : "text-border-strong"
                              }`}
                            />
                          ))}
                        </div>
                        <p className="text-xs text-ink-muted">
                          {location.reviewCount}{" "}
                          {location.reviewCount === 1
                            ? "geverifieerde review"
                            : "geverifieerde reviews"}
                        </p>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        {[
                          { label: "Hygiëne", score: categoryAverages.cleanliness },
                          { label: "Privacy", score: categoryAverages.privacy },
                          { label: "Faciliteiten", score: categoryAverages.facilities },
                          { label: "Prijs-kwaliteit", score: categoryAverages.value },
                        ].map((row) => (
                          <div key={row.label} className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="text-charcoal-soft">{row.label}</span>
                              <span className="font-semibold text-charcoal tabular-nums">
                                {row.score.toFixed(1)}
                              </span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-surface-muted">
                              <div
                                className="h-full rounded-full bg-bronze"
                                style={{ width: `${Math.min(100, (row.score / 5) * 100)}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                ) : null}

                <div className="space-y-4">
                  {location.reviews.map((review) => {
                    const initial = review.customerFirstName.slice(0, 1).toUpperCase() || "G";
                    return (
                      <Card key={review.id} className="bg-surface-elevated">
                        <CardContent className="space-y-3 p-6">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-bronze-soft text-sm font-semibold text-bronze-ink">
                                {initial}
                              </div>
                              <div>
                                <p className="text-sm font-semibold text-charcoal">
                                  {review.customerFirstName}
                                </p>
                                <p className="text-xs text-ink-muted">
                                  {review.suiteName} · {formatReviewDateDutch(review.createdAt)}
                                </p>
                              </div>
                            </div>
                            <Badge tone="sage" className="gap-1">
                              <StarFilledIcon className="h-3 w-3" />
                              {review.ratingOverall}.0
                            </Badge>
                          </div>

                          <p className="text-sm leading-relaxed text-charcoal-soft">
                            {review.comment}
                          </p>

                          <div className="flex flex-wrap gap-2 pt-1 text-[11px] text-ink-muted">
                            <span className="rounded-full bg-surface px-2.5 py-0.5">
                              Hygiëne {review.ratingCleanliness}/5
                            </span>
                            <span className="rounded-full bg-surface px-2.5 py-0.5">
                              Privacy {review.ratingPrivacy}/5
                            </span>
                            <span className="rounded-full bg-surface px-2.5 py-0.5">
                              Faciliteiten {review.ratingFacilities}/5
                            </span>
                            <span className="rounded-full bg-surface px-2.5 py-0.5">
                              Prijs-kwaliteit {review.ratingValue}/5
                            </span>
                          </div>

                          {review.partnerReply ? (
                            <div className="mt-2 rounded-xl border-l-2 border-bronze bg-surface/65 p-4 text-xs leading-relaxed text-charcoal-soft">
                              <p className="font-semibold text-charcoal">
                                Reactie van {location.name}
                              </p>
                              <p className="mt-1">{review.partnerReply}</p>
                            </div>
                          ) : null}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Sticky Right-Hand Booking Concierge */}
        <div className="lg:sticky lg:top-24">
          <SuiteBookingWidget
            location={location}
            defaultDate={defaultDate}
            minDate={minDate}
            defaultSuiteId={initialSuiteId}
            selectedSuiteId={selectedSuite?.id}
            onSelectSuite={setSelectedSuiteId}
            defaultGuests={defaultGuests}
            defaultDurationMins={defaultDurationMins}
          />
        </div>
      </div>

      {/* Mobile Sticky Bottom Quick-Book Bar */}
      {selectedSuite ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-canvas/95 px-4 py-3 backdrop-blur-md lg:hidden">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-xs text-ink-muted">{selectedSuite.name}</p>
              <p className="font-serif text-lg leading-tight text-charcoal">
                Vanaf {formatEuroCents(getSuiteMinPriceCents(selectedSuite))}{" "}
                <span className="font-sans text-[11px] text-ink-muted">all-in</span>
              </p>
            </div>
            <Button
              type="button"
              variant="charcoal"
              size="sm"
              onClick={() => handleSelectSuiteAndFocus(selectedSuite.id, true)}
            >
              Bekijk tijdslots
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
