import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasLocale } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Badge } from "@privesauna/ui";
import {
  addDaysToLocalDate,
  EUROPE_AMSTERDAM_TZ,
  formatEuroCents,
  parseEnv,
  serializeJsonLd,
  utcToLocalDateString,
} from "@privesauna/shared";
import { calculateSuiteQuote, getSuiteAvailability } from "@privesauna/booking-engine";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { buildLocaleAlternates, buildLocalizedUrl } from "@/i18n/urls";
import { SuiteGalleryShowcase } from "@/components/storefront/suite-gallery-showcase";
import { SuiteDetailWorkspace } from "@/components/storefront/suite-detail-workspace";
import type {
  InitialSuiteAvailability,
  InitialSuiteQuote,
} from "@/components/storefront/suite-booking-widget";
import { MapPinIcon, StarFilledIcon } from "@/components/storefront/wellness-icons";
import {
  CANCELLATION_POLICY_SUMMARY,
  getPublicLocationBySlug,
} from "@/lib/storefront";
import {
  buildBreadcrumbJsonLd,
  buildFaqJsonLd,
  buildLocalBusinessJsonLd,
  findSeoRegion,
} from "@/lib/seo";
import {
  buildGallerySlides,
  resolveInitialSuiteSelection,
} from "@/lib/suite-detail-helpers";
import {
  clampGuestCount,
  collectLocationAmenities,
  formatDepositPercentage,
  getLocationMinPriceSummary,
  parseRequestedBookingDate,
  resolveInitialDurationMins,
} from "@/lib/suite-detail";

export const dynamic = "force-dynamic";

function firstParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function parsePositiveInt(value: string | string[] | undefined): number | undefined {
  const raw = firstParam(value);
  if (!raw) return undefined;
  const num = Number(raw);
  return Number.isInteger(num) && num > 0 ? num : undefined;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  const location = await getPublicLocationBySlug(slug);
  if (!location) {
    const tNotFound = await getTranslations({ locale: activeLocale, namespace: "notFound" });
    return {
      title: `${tNotFound("title")} — EigenSauna`,
      robots: { index: false, follow: false },
    };
  }
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const canonical = buildLocalizedUrl(baseUrl, activeLocale, `/sauna/${location.slug}`);
  const desc =
    location.description?.slice(0, 155) ??
    `Boek ${location.name} in ${location.city} met live beschikbaarheid en transparante all-in prijzen op EigenSauna.`;
  const title = `${location.name} (${location.city}) — EigenSauna`;
  return {
    title,
    description: desc,
    alternates: {
      canonical,
      languages: buildLocaleAlternates(baseUrl, `/sauna/${location.slug}`),
    },
    openGraph: {
      title,
      description: desc,
      url: canonical,
      siteName: "EigenSauna",
      type: "website",
      ...(location.coverImageUrl
        ? { images: [{ url: location.coverImageUrl, alt: location.name }] }
        : {}),
    },
  };
}

export default async function LocationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale, slug }, sp] = await Promise.all([params, searchParams]);
  const activeLocale = hasLocale(routing.locales, locale) ? locale : routing.defaultLocale;
  setRequestLocale(activeLocale);
  const [location, venueT, policiesT] = await Promise.all([
    getPublicLocationBySlug(slug),
    getTranslations({ locale: activeLocale, namespace: "venue" }),
    getTranslations({ locale: activeLocale, namespace: "policies" }),
  ]);
  if (!location) {
    notFound();
  }

  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL;
  const minPriceSummary = getLocationMinPriceSummary(location);
  const depositPercentLabel = formatDepositPercentage(location.depositBps);
  const hasAmenities = collectLocationAmenities(location).length > 0;
  const fallbackPolicy =
    CANCELLATION_POLICY_SUMMARY[location.cancellationPolicyType] ??
    CANCELLATION_POLICY_SUMMARY.MODERATE!;
  const policyTitleKey = `${location.cancellationPolicyType}_title`;
  const policySummaryKey = `${location.cancellationPolicyType}_summary`;
  const policy = {
    title: policiesT.has(policyTitleKey) ? policiesT(policyTitleKey) : fallbackPolicy.title,
    summary: policiesT.has(policySummaryKey) ? policiesT(policySummaryKey) : fallbackPolicy.summary,
  };
  const localBusinessJsonLd = buildLocalBusinessJsonLd({
    baseUrl,
    locale: activeLocale,
    slug: location.slug,
    name: location.name,
    description: location.description ?? `${location.name} in ${location.city}`,
    city: location.city,
    postcode: location.postcode,
    addressLine1: location.addressLine1,
    latitude: location.latitude,
    longitude: location.longitude,
    ratingAvg: location.ratingAvg,
    reviewCount: location.reviewCount,
    minPriceCents: minPriceSummary?.priceCents ?? null,
    imageUrl: location.coverImageUrl,
  });

  const matchedRegion = findSeoRegion(location.city);
  const cityBreadcrumbHref = matchedRegion
    ? `/regio/${matchedRegion.slug}`
    : `/zoeken?city=${encodeURIComponent(location.city)}`;
  const cityBreadcrumbUrl = matchedRegion
    ? buildLocalizedUrl(baseUrl, activeLocale, `/regio/${matchedRegion.slug}`)
    : `${buildLocalizedUrl(baseUrl, activeLocale, "/zoeken")}?city=${encodeURIComponent(location.city)}`;

  const breadcrumbJsonLd = buildBreadcrumbJsonLd([
    { name: venueT("breadcrumbHome"), url: buildLocalizedUrl(baseUrl, activeLocale, "/") },
    { name: venueT("breadcrumbSearch"), url: buildLocalizedUrl(baseUrl, activeLocale, "/zoeken") },
    {
      name: location.city,
      url: cityBreadcrumbUrl,
    },
    {
      name: location.name,
      url: buildLocalizedUrl(baseUrl, activeLocale, `/sauna/${location.slug}`),
    },
  ]);

  const faqJsonLd =
    location.faqs.length > 0 ? buildFaqJsonLd(location.faqs) : null;

  const tz = location.timezone || EUROPE_AMSTERDAM_TZ;
  const today = utcToLocalDateString(new Date(), tz);
  const tomorrow = addDaysToLocalDate(today, 1, tz);
  const requestedDate = parseRequestedBookingDate(sp.date, today, tomorrow);

  const requestedSuiteSlug = firstParam(sp.suite)?.trim();
  const initialSuite = requestedSuiteSlug
    ? location.suites.find((s) => s.slug === requestedSuiteSlug || s.id === requestedSuiteSlug)
    : undefined;
  const rawGuests = parsePositiveInt(sp.guests);
  const requestedGuests =
    rawGuests !== undefined && rawGuests >= 1 && rawGuests <= 24 ? rawGuests : undefined;
  const rawDuration = parsePositiveInt(sp.duration_mins);
  const requestedDurationMins =
    rawDuration !== undefined && rawDuration >= 30 && rawDuration <= 1440
      ? rawDuration
      : undefined;

  const tGallery = await getTranslations("gallery");
  const gallerySlides = buildGallerySlides(location, {
    coverEyebrow: tGallery("coverEyebrow"),
    coverAlt: (name, city) => tGallery("coverAlt", { location: name, city }),
    impressionEyebrow: tGallery("impressionEyebrow"),
    impressionAlt: (name, index) => tGallery("impressionAlt", { location: name, index }),
    impressionCaption: (name) => tGallery("impressionCaption", { location: name }),
    suiteEyebrow: tGallery("suiteEyebrow"),
    suiteCaption: (suite, min, max) => tGallery("suiteCaption", { suite, min, max }),
    frames: {
      sanctuary: {
        eyebrow: tGallery("frameSanctuaryEyebrow"),
        caption: tGallery("frameSanctuaryCaption"),
      },
      timber: {
        eyebrow: tGallery("frameTimberEyebrow"),
        caption: tGallery("frameTimberCaption"),
      },
      thermal: {
        eyebrow: tGallery("frameThermalEyebrow"),
        caption: tGallery("frameThermalCaption"),
      },
      courtyard: {
        eyebrow: tGallery("frameCourtyardEyebrow"),
        caption: tGallery("frameCourtyardCaption"),
      },
    },
  });

  // Pre-compute initial availability and quote on the server for the initial
  // suite (respecting forwarded search params) so the booking concierge paints
  // ready-to-book without a client fetch waterfall or layout shift.
  let initialAvailability: InitialSuiteAvailability | null = null;
  let initialQuote: InitialSuiteQuote | null = null;
  const defaultSuite =
    initialSuite ??
    resolveInitialSuiteSelection(location.suites, {
      ...(requestedGuests !== undefined ? { defaultGuests: requestedGuests } : {}),
      ...(requestedDurationMins !== undefined
        ? { defaultDurationMins: requestedDurationMins }
        : {}),
    });
  if (defaultSuite) {
    const defaultDurationMins = resolveInitialDurationMins(defaultSuite, requestedDurationMins);
    const defaultGuestCount = clampGuestCount(requestedGuests, defaultSuite);
    try {
      const [avail, quote] = await Promise.all([
        getSuiteAvailability({
          suiteId: defaultSuite.id,
          localDate: requestedDate,
          durationMins: defaultDurationMins,
        }),
        Promise.resolve(
          calculateSuiteQuote({
            suite: defaultSuite,
            durationOptions: defaultSuite.durationOptions.map((opt) => ({
              ...opt,
              isActive: true,
            })),
            durationMins: defaultDurationMins,
            guestCount: defaultGuestCount,
          }),
        ),
      ]);
      initialAvailability = {
        suiteId: defaultSuite.id,
        date: requestedDate,
        durationMins: defaultDurationMins,
        bookable: avail.bookable,
        ...(avail.unavailableReason !== undefined
          ? { unavailableReason: avail.unavailableReason }
          : {}),
        slots: avail.slots.map((s) => ({
          startUtc: s.startUtc,
          endUtc: s.endUtc,
          startLocalTime: s.startLocalTime,
          endLocalTime: s.endLocalTime,
          durationMins: s.durationMins,
        })),
      };
      initialQuote = {
        suiteId: defaultSuite.id,
        durationMins: defaultDurationMins,
        guestCount: defaultGuestCount,
        quote: {
          baseDurationPriceCents: quote.baseDurationPriceCents,
          extraGuestCount: quote.extraGuestCount,
          extraGuestsCents: quote.extraGuestsCents,
          extrasCents: quote.extrasCents,
          discountCents: quote.discountCents,
          subtotalCents: quote.subtotalCents,
          vatCents: quote.vatCents,
          totalCents: quote.totalCents,
        },
      };
    } catch {
      // Fall back to client fetch if availability/quote precomputation fails.
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-7 px-4 pb-28 pt-6 sm:space-y-8 sm:px-6 sm:pt-8 lg:pb-12 lg:pt-10">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(localBusinessJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbJsonLd) }}
      />
      {faqJsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(faqJsonLd) }}
        />
      ) : null}

      {/* Editorial Breadcrumb & Title Header */}
      <header className="space-y-4">
        <nav aria-label="Kruimelpad" className="text-xs text-ink-muted">
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <li>
              <Link
                href="/"
                className="inline-flex min-h-[36px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 sm:min-h-0"
              >
                {venueT("breadcrumbHome")}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link
                href="/zoeken"
                className="inline-flex min-h-[36px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 sm:min-h-0"
              >
                {venueT("breadcrumbSearch")}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link
                href={cityBreadcrumbHref}
                className="inline-flex min-h-[36px] items-center rounded-sm transition-colors hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 sm:min-h-0"
              >
                {location.city}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="truncate font-medium text-charcoal">
              {location.name}
            </li>
          </ol>
        </nav>

        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="bronze">{location.city}</Badge>
              {location.reviewCount > 0 ? (
                <Badge
                  tone="sage"
                  className="type-numeric gap-1"
                  aria-label={`${location.ratingAvg.toFixed(1)} / 5 · ${venueT("verifiedReviews", { count: location.reviewCount })}`}
                >
                  <StarFilledIcon className="h-3 w-3" aria-hidden="true" />
                  {location.ratingAvg.toFixed(1)} ·{" "}
                  {venueT("verifiedReviews", { count: location.reviewCount })}
                </Badge>
              ) : (
                <Badge tone="sand">{venueT("newOnPlatform")}</Badge>
              )}
              {depositPercentLabel ? (
                <Badge tone="sand">
                  {venueT("depositPossible", { percent: depositPercentLabel.replace(/%$/, "") })}
                </Badge>
              ) : null}
            </div>
            <h1 className="type-display text-[1.75rem] font-normal leading-[1.12] tracking-tight text-charcoal min-[390px]:text-3xl sm:text-4xl lg:text-[2.75rem]">
              {location.name}
            </h1>

            <p className="type-numeric flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <MapPinIcon className="h-4 w-4 shrink-0 text-bronze" aria-hidden="true" />
                {location.addressLine1}, {location.postcode} {location.city}
                {location.province ? ` (${location.province})` : ""}
              </span>
              {minPriceSummary ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {venueT("fromAllIn", { price: formatEuroCents(minPriceSummary.priceCents) })}
                  </span>
                </>
              ) : null}
            </p>
          </div>

          <nav
            aria-label={venueT("sectionsNavAria")}
            className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 text-xs text-charcoal-soft sm:flex-wrap sm:overflow-visible sm:pb-0"
          >
            <a
              href="#suites"
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-border bg-surface/60 px-3.5 transition-colors hover:border-border-strong hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 sm:min-h-0 sm:py-1.5"
            >
              {venueT("suitesNav", { count: location.suites.length })}
            </a>
            {hasAmenities ? (
              <a
                href="#faciliteiten"
                className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-border bg-surface/60 px-3.5 transition-colors hover:border-border-strong hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 sm:min-h-0 sm:py-1.5"
              >
                {venueT("facilitiesNav")}
              </a>
            ) : null}
            <a
              href="#voorwaarden"
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-border bg-surface/60 px-3.5 transition-colors hover:border-border-strong hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 sm:min-h-0 sm:py-1.5"
            >
              {venueT("policiesNav")}
            </a>
            <a
              href="#beoordelingen"
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-border bg-surface/60 px-3.5 transition-colors hover:border-border-strong hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 sm:min-h-0 sm:py-1.5"
            >
              {venueT("reviewsNav", { count: location.reviewCount })}
            </a>
          </nav>
        </div>
      </header>

      {/* Full-width Architectural Gallery Mosaic + Mobile Swipe Carousel + Lightbox */}
      <SuiteGalleryShowcase
        slides={gallerySlides}
        locationName={location.name}
        city={location.city}
        suiteCount={location.suites.length}
      />

      {/* Synchronized Editorial Detail & Sticky Concierge */}
      <SuiteDetailWorkspace
        location={location}
        defaultDate={requestedDate}
        minDate={today}
        policy={policy}
        initialSuiteId={initialSuite?.id}
        defaultGuests={requestedGuests}
        defaultDurationMins={requestedDurationMins}
        initialAvailability={initialAvailability}
        initialQuote={initialQuote}
      />
    </div>
  );
}
