import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared/money";
import { Link } from "@/i18n/navigation";
import { VenueVisual } from "@/components/storefront/venue-visual";
import type { PublicLocationCard } from "@/lib/storefront-shared";

export interface RegionVenueCardLabels {
  newBadge: string;
  suiteSingular: string;
  suitePlural: string;
  maxGuests: (count: number) => string;
  fromLabel: string;
  onRequest: string;
  viewAvailability: string;
  distanceLabel: (km: string) => string;
  policyLabel: (policyType: string) => string;
  facilityLabel: (slug: string) => string;
}

export function RegionVenueCard({
  location,
  labels,
  priority = false,
}: {
  location: PublicLocationCard;
  labels: RegionVenueCardLabels;
  priority?: boolean;
}) {
  const visibleFacilities = location.facilities.slice(0, 4);
  const extraFacilityCount = Math.max(0, location.facilities.length - visibleFacilities.length);
  const suiteCountText = `${location.suiteCount} ${
    location.suiteCount === 1 ? labels.suiteSingular : labels.suitePlural
  }`;

  return (
    <Card className="ps-card-interactive group flex flex-col overflow-hidden border-border/90 bg-surface-elevated">
      <Link
        href={`/sauna/${location.slug}`}
        className="relative block overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-inset"
      >
        <VenueVisual
          slug={location.slug}
          label={location.name}
          imageUrl={location.coverImageUrl}
          priority={priority}
          sizes="(min-width: 1024px) 360px, (min-width: 768px) 50vw, 100vw"
          className="ps-media-drift h-52 w-full"
        />

        {/* Subtle editorial pills over media */}
        <div className="pointer-events-none absolute inset-x-3 top-3 flex items-start justify-between gap-2">
          {location.distanceKm !== null ? (
            <span className="type-numeric ps-tabular rounded-full bg-[#191613]/78 px-2.5 py-1 text-[11px] font-medium text-[#faf8f4] backdrop-blur-sm">
              {labels.distanceLabel(location.distanceKm.toFixed(1))}
            </span>
          ) : (
            <span />
          )}

          {location.reviewCount > 0 ? (
            <Badge
              tone="sage"
              className="type-numeric ps-tabular bg-[#faf8f4]/95 text-[#2d4a39] shadow-sm backdrop-blur-sm"
            >
              ★ {location.ratingAvg.toFixed(1)} ({location.reviewCount})
            </Badge>
          ) : (
            <Badge
              tone="sand"
              className="bg-[#faf8f4]/95 text-charcoal shadow-sm backdrop-blur-sm"
            >
              {labels.newBadge}
            </Badge>
          )}
        </div>
      </Link>

      <CardHeader className="flex-1 space-y-2.5 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
          <span className="font-medium text-charcoal-soft">
            {location.city}
            {location.province ? `, ${location.province}` : ""}
          </span>
          <span className="text-[11px] text-ink-muted">
            {labels.policyLabel(location.cancellationPolicyType)}
          </span>
        </div>

        <CardTitle className="text-[1.4rem] leading-snug">
          <Link
            href={`/sauna/${location.slug}`}
            className="transition-colors hover:text-bronze focus-visible:outline-none focus-visible:underline"
          >
            {location.name}
          </Link>
        </CardTitle>

        {location.summary ? (
          <CardDescription className="line-clamp-2 text-[13px] leading-relaxed">
            {location.summary}
          </CardDescription>
        ) : null}

        <div className="type-numeric flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-0.5 text-xs text-ink-muted">
          <span>{suiteCountText}</span>
          {location.maxGuests > 0 ? (
            <>
              <span aria-hidden="true" className="text-border-strong">
                ·
              </span>
              <span>{labels.maxGuests(location.maxGuests)}</span>
            </>
          ) : null}
        </div>

        {visibleFacilities.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {visibleFacilities.map((facilitySlug) => (
              <span
                key={facilitySlug}
                className="rounded-full border border-border/70 bg-surface/80 px-2.5 py-0.5 text-[11px] font-medium text-charcoal-soft"
              >
                {labels.facilityLabel(facilitySlug)}
              </span>
            ))}
            {extraFacilityCount > 0 ? (
              <span className="type-numeric rounded-full bg-surface/50 px-2 py-0.5 text-[11px] font-medium text-ink-muted">
                +{extraFacilityCount}
              </span>
            ) : null}
          </div>
        ) : null}
      </CardHeader>

      <CardContent className="flex items-end justify-between gap-3 border-t border-border/70 bg-surface/25 pt-4">
        <div>
          <p className="type-kicker text-[0.65rem] text-ink-muted">{labels.fromLabel}</p>
          <p className="type-price text-2xl font-normal text-charcoal">
            {location.minPriceCents !== null && location.minPriceCents > 0
              ? formatEuroCents(location.minPriceCents)
              : labels.onRequest}
          </p>
        </div>

        <Button asChild size="sm" variant="charcoal">
          <Link href={`/sauna/${location.slug}`}>{labels.viewAvailability}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
