"use client";

import * as React from "react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared";
import {
  CANCELLATION_POLICY_SUMMARY,
  getFacilityLabel,
  type PublicLocationDetail,
} from "@/lib/storefront-shared";
import {
  buildLocationGalleryImages,
  collectLocationAmenities,
  dedupeFacilities,
  formatDepositPercentage,
  formatDurationLabel,
  formatGuestCapacity,
  getEffectiveDurationOptions,
  getLocationMinPriceSummary,
  getSuiteMinPriceCents,
  sanitizeImageUrl,
} from "@/lib/suite-detail";
import { SuiteGallery } from "./suite-gallery";
import { SuiteBookingWidget } from "./suite-booking-widget";
import { VenueVisual } from "./venue-visual";

export function LocationDetailView({
  location,
  defaultDate,
  minDate,
  initialSuiteId,
  initialGuests,
  initialDurationMins,
}: {
  location: PublicLocationDetail;
  defaultDate: string;
  minDate: string;
  initialSuiteId?: string | undefined;
  initialGuests?: number | undefined;
  initialDurationMins?: number | undefined;
}) {
  const [selectedSuiteId, setSelectedSuiteId] = React.useState<string>(
    location.suites.find((s) => s.id === initialSuiteId)?.id ?? location.suites[0]?.id ?? "",
  );

  const galleryImages = React.useMemo(() => buildLocationGalleryImages(location), [location]);
  const allAmenities = React.useMemo(() => collectLocationAmenities(location), [location]);
  const minPriceSummary = React.useMemo(() => getLocationMinPriceSummary(location), [location]);
  const depositPercentLabel = formatDepositPercentage(location.depositBps);

  const policy =
    CANCELLATION_POLICY_SUMMARY[location.cancellationPolicyType] ??
    CANCELLATION_POLICY_SUMMARY.MODERATE!;

  return (
    <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
      <div className="space-y-8">
        <SuiteGallery
          slug={location.slug}
          locationName={location.name}
          images={galleryImages}
          selectedSuiteId={selectedSuiteId}
        />

        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="bronze">{location.city}</Badge>
            {location.reviewCount > 0 ? (
              <Badge tone="sage">
                ★ {location.ratingAvg.toFixed(1)} · {location.reviewCount}{" "}
                {location.reviewCount === 1 ? "geverifieerde review" : "geverifieerde reviews"}
              </Badge>
            ) : (
              <Badge tone="sand">Nieuw op EigenSauna</Badge>
            )}
            {depositPercentLabel ? (
              <Badge tone="sand">{depositPercentLabel} aanbetaling mogelijk</Badge>
            ) : null}
          </div>
          <h1 className="font-serif text-3xl text-charcoal md:text-4xl">{location.name}</h1>
          <p className="text-sm text-ink-muted">
            {location.addressLine1}, {location.postcode} {location.city}
            {location.province ? ` (${location.province})` : ""}
            {minPriceSummary ? (
              <>
                {" "}
                · Vanaf{" "}
                <strong className="text-charcoal">
                  {formatEuroCents(minPriceSummary.priceCents)}
                </strong>{" "}
                incl. BTW ({formatDurationLabel(minPriceSummary.durationMins)}, incl.{" "}
                {minPriceSummary.includedGuests}{" "}
                {minPriceSummary.includedGuests === 1 ? "persoon" : "personen"})
              </>
            ) : null}
          </p>
        </div>

        {location.description ? (
          <section className="space-y-2">
            <h2 className="font-serif text-2xl text-charcoal">Over deze privé sauna</h2>
            <p className="leading-relaxed text-charcoal-soft">{location.description}</p>
          </section>
        ) : null}

        {allAmenities.length > 0 ? (
          <section className="space-y-3">
            <h2 className="font-serif text-2xl text-charcoal">Faciliteiten</h2>
            <div className="flex flex-wrap gap-2">
              {allAmenities.map((fac) => (
                <span
                  key={fac.slug}
                  className="rounded-full border border-border bg-surface/80 px-3.5 py-1.5 text-xs font-medium text-charcoal"
                >
                  {fac.label}
                </span>
              ))}
            </div>
          </section>
        ) : null}

        {location.suites.length > 0 ? (
          <section className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-serif text-2xl text-charcoal">Privé suites &amp; tarieven</h2>
              <span className="text-xs text-ink-muted">Alle prijzen all-in, incl. 21% BTW</span>
            </div>
            <div className="space-y-4">
              {location.suites.map((suite) => {
                const isSelected = suite.id === selectedSuiteId;
                const suiteFacilities = dedupeFacilities(suite.facilities);
                const durationOptions = getEffectiveDurationOptions(suite);
                const minPrice = getSuiteMinPriceCents(suite);
                const hasCustomPerDurationGuests = durationOptions.some(
                  (opt) =>
                    opt.includedGuests !== suite.includedGuests ||
                    opt.extraGuestPriceCents !== suite.extraGuestPriceCents,
                );

                return (
                  <Card
                    key={suite.id}
                    className={
                      isSelected
                        ? "border-bronze bg-surface-elevated shadow-sm"
                        : "border-border bg-surface-elevated"
                    }
                  >
                    <CardContent className="space-y-4 p-5">
                      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex gap-4">
                          {sanitizeImageUrl(suite.coverImageUrl) ? (
                            <div className="h-20 w-28 shrink-0 overflow-hidden rounded-lg border border-border">
                              <VenueVisual
                                slug={`${location.slug}-${suite.slug}`}
                                label={suite.name}
                                imageUrl={suite.coverImageUrl}
                                className="h-full w-full"
                              />
                            </div>
                          ) : null}
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-serif text-xl text-charcoal">{suite.name}</h3>
                              {isSelected ? <Badge tone="bronze">Geselecteerd</Badge> : null}
                            </div>
                            <p className="text-xs text-ink-muted">
                              {formatGuestCapacity(suite.minGuests, suite.maxGuests)} · incl.{" "}
                              {suite.includedGuests}{" "}
                              {suite.includedGuests === 1 ? "persoon" : "personen"}
                              {suite.maxGuests > suite.includedGuests &&
                              suite.extraGuestPriceCents > 0
                                ? ` · extra gast +${formatEuroCents(suite.extraGuestPriceCents)}`
                                : ""}{" "}
                              · {suite.cleaningBufferMins} min schoonmaakbuffer
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end">
                          <div className="text-right">
                            <p className="text-[11px] uppercase tracking-wider text-ink-muted">
                              Vanaf
                            </p>
                            <p className="font-serif text-xl text-charcoal">
                              {formatEuroCents(minPrice)}
                            </p>
                          </div>
                          {!isSelected ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setSelectedSuiteId(suite.id)}
                            >
                              Kies deze suite
                            </Button>
                          ) : null}
                        </div>
                      </div>

                      {suite.description ? (
                        <p className="text-sm leading-relaxed text-charcoal-soft">
                          {suite.description}
                        </p>
                      ) : null}

                      {suiteFacilities.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {suiteFacilities.map((fac) => (
                            <span
                              key={fac}
                              className="rounded-full border border-border/80 bg-surface/70 px-2.5 py-0.5 text-xs text-charcoal-soft"
                            >
                              {getFacilityLabel(fac)}
                            </span>
                          ))}
                        </div>
                      ) : null}

                      <div className="flex flex-wrap gap-2 border-t border-border/70 pt-3">
                        {durationOptions.map((opt) => (
                          <div
                            key={opt.durationMins}
                            className="rounded-md border border-border bg-canvas px-3 py-1.5 text-xs"
                          >
                            <span className="font-medium text-charcoal">
                              {formatDurationLabel(opt.durationMins)}
                            </span>
                            <span className="mx-1.5 text-ink-muted">·</span>
                            <span className="font-medium text-bronze-ink">
                              {formatEuroCents(opt.priceCents)}
                            </span>
                            {hasCustomPerDurationGuests ? (
                              <span className="ml-1.5 text-[11px] text-ink-muted">
                                (incl. {opt.includedGuests} pers.
                                {opt.extraGuestPriceCents > 0
                                  ? `, +${formatEuroCents(opt.extraGuestPriceCents)} p.p.`
                                  : ""}
                                )
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-lg">{policy.title}</CardTitle>
              <CardDescription>{policy.summary}</CardDescription>
            </CardHeader>
          </Card>
          {location.directions ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-lg">Bereikbaarheid &amp; parkeren</CardTitle>
                <CardDescription>{location.directions}</CardDescription>
              </CardHeader>
            </Card>
          ) : null}
        </section>

        {location.faqs.length > 0 ? (
          <section className="space-y-3">
            <h2 className="font-serif text-2xl text-charcoal">Veelgestelde vragen</h2>
            <div className="space-y-2.5">
              {location.faqs.map((faq, idx) => (
                <details
                  key={idx}
                  className="rounded-lg border border-border bg-surface-elevated p-4"
                >
                  <summary className="cursor-pointer font-medium text-charcoal">
                    {faq.question}
                  </summary>
                  <p className="mt-2 text-sm leading-relaxed text-ink-muted">{faq.answer}</p>
                </details>
              ))}
            </div>
          </section>
        ) : null}

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-2xl text-charcoal">Geverifieerde beoordelingen</h2>
            <span className="text-xs text-ink-muted">Alleen na afgerond verblijf</span>
          </div>
          {location.reviews.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-sm text-ink-muted">
                Nog geen geverifieerde beoordelingen geplaatst voor deze locatie. Na een afgeronde
                reservering kun je via Mijn account een review delen.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {location.reviews.map((review) => (
                <Card key={review.id}>
                  <CardContent className="space-y-2 p-5">
                    <div className="flex items-center justify-between text-xs text-ink-muted">
                      <span className="font-medium text-charcoal">
                        {review.customerFirstName} · {review.suiteName}
                      </span>
                      <Badge tone="sage">★ {review.ratingOverall}/5</Badge>
                    </div>
                    <p className="text-sm leading-relaxed text-charcoal-soft">{review.comment}</p>
                    <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-ink-muted">
                      <span>Hygiëne {review.ratingCleanliness}/5</span>
                      <span>Privacy {review.ratingPrivacy}/5</span>
                      <span>Faciliteiten {review.ratingFacilities}/5</span>
                      <span>Prijs-kwaliteit {review.ratingValue}/5</span>
                    </div>
                    {review.partnerReply ? (
                      <div className="mt-2 rounded-md border border-border bg-surface/60 p-3 text-xs text-charcoal-soft">
                        <span className="font-medium text-charcoal">Reactie van locatie: </span>
                        {review.partnerReply}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="lg:sticky lg:top-24">
        <SuiteBookingWidget
          location={location}
          defaultDate={defaultDate}
          minDate={minDate}
          selectedSuiteId={selectedSuiteId}
          onSelectSuite={setSelectedSuiteId}
          defaultGuests={initialGuests}
          defaultDurationMins={initialDurationMins}
        />
      </div>
    </div>
  );
}
