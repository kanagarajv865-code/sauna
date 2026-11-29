"use client";

import * as React from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@privesauna/ui";
import { formatEuroCents } from "@privesauna/shared";
import { Link } from "@/i18n/navigation";
import {
  formatAmsterdamShortTime,
  formatDutchShortDate,
  getBookingStatusMeta,
  getEventLocalDateAmsterdam,
  getLocationStatusMeta,
  getPartnerOrgStatusMeta,
  getPartnerRoleLabel,
  getPayoutScheduleLabel,
  getSuiteStatusMeta,
} from "@/lib/partner-format";
import {
  PartnerAlert,
  PartnerMetricCard,
  PartnerPageHeader,
  PartnerSkeletonGrid,
  StarRating,
} from "./partner-ui";

interface OrgSummary {
  id: string;
  tradeName: string;
  legalName: string;
  status: string;
  role: string;
}

interface OverviewPayload {
  organization: {
    id: string;
    tradeName: string;
    legalName: string;
    status: string;
    payoutSchedule: string;
  };
  kpis: {
    grossRevenue30dCents: number;
    paidRevenue30dCents: number;
    bookings30dCount: number;
    upcomingBookingsCount: number;
    openConflictsCount: number;
    connectedCalendarsCount: number;
    unhealthyCalendarsCount: number;
    locationsCount: number;
    suitesCount: number;
  };
  locations: Array<{
    id: string;
    slug: string;
    name: string;
    city: string;
    status: string;
    suites: Array<{
      id: string;
      name: string;
      status: string;
      basePriceCents: number;
      maxGuests?: number;
      cleaningBufferMins?: number;
    }>;
  }>;
  upcomingBookings: Array<{
    id: string;
    bookingNumber: string;
    status: string;
    customerName: string;
    suiteName: string;
    locationName: string;
    guestStartUtc: string;
    guestEndUtc?: string;
    guestCount: number;
    totalCents: number;
  }>;
  recentReviews: Array<{
    id: string;
    locationName: string;
    customerFirstName: string;
    ratingOverall: number;
    comment: string;
    partnerReply: string | null;
    createdAt?: string;
  }>;
}

export function PartnerOverviewClient({ organizations }: { organizations: OrgSummary[] }) {
  const [selectedOrgId, setSelectedOrgId] = React.useState<string>(organizations[0]?.id ?? "");
  const [data, setData] = React.useState<OverviewPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!selectedOrgId) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/v1/partner/overview?orgId=${encodeURIComponent(selectedOrgId)}`, {
      cache: "no-store",
    })
      .then((res) => res.json())
      .then((json) => {
        if (!active) return;
        if (json.error) throw new Error(json.error.message ?? "Overzicht laden mislukt.");
        setData(json as OverviewPayload);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Fout bij laden.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedOrgId]);

  const orgStatus = data ? getPartnerOrgStatusMeta(data.organization.status) : null;
  const unansweredReviewsCount = data
    ? data.recentReviews.filter((r) => !r.partnerReply).length
    : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <PartnerPageHeader
        kicker={
          data
            ? `${data.organization.tradeName} · ${getPayoutScheduleLabel(data.organization.payoutSchedule)} uitbetaald`
            : "Partnerportaal"
        }
        title="Partneroverzicht"
        subtitle="Rustig overzicht van je aankomende gasten, suites, agenda-gezondheid en omzet over de afgelopen 30 dagen."
        actions={
          <>
            {organizations.length > 1 ? (
              <select
                aria-label="Selecteer partnerorganisatie"
                value={selectedOrgId}
                onChange={(e) => setSelectedOrgId(e.target.value)}
                className="h-9 rounded-lg border border-border-strong bg-surface-elevated px-3 text-xs font-medium text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.tradeName} ({getPartnerRoleLabel(org.role)})
                  </option>
                ))}
              </select>
            ) : null}
            {orgStatus ? <Badge tone={orgStatus.tone}>{orgStatus.label}</Badge> : null}
            <Button asChild size="sm" variant="outline">
              <Link href="/partner/kalender">Kalender openen</Link>
            </Button>
            <Button asChild size="sm" variant="charcoal">
              <Link href="/partner/locaties">Locaties &amp; suites</Link>
            </Button>
          </>
        }
      />

      {error ? (
        <PartnerAlert
          tone="terracotta"
          title="Overzicht kon niet worden geladen"
          message={error}
        />
      ) : null}

      {loading || !data ? (
        <PartnerSkeletonGrid />
      ) : (
        <>
          {data.kpis.openConflictsCount > 0 || data.kpis.unhealthyCalendarsCount > 0 ? (
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-terracotta/40 bg-terracotta-soft/75 px-5 py-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-terracotta">
                  Aandacht vereist voor agenda-synchronisatie
                </p>
                <p className="text-xs leading-relaxed text-charcoal-soft">
                  {data.kpis.openConflictsCount} open conflict(en) ·{" "}
                  {data.kpis.unhealthyCalendarsCount} verouderde of ongezonde agendakoppeling(en).
                  Verouderde suites worden automatisch geblokkeerd voor online boekingen om dubbele
                  reserveringen te voorkomen.
                </p>
              </div>
              <Button asChild size="sm" variant="charcoal" className="shrink-0">
                <Link href="/partner/kalender">Controleer agenda</Link>
              </Button>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <PartnerMetricCard
              label="Omzet (30 dagen)"
              value={formatEuroCents(data.kpis.grossRevenue30dCents)}
              hint={
                <>
                  {data.kpis.bookings30dCount}{" "}
                  {data.kpis.bookings30dCount === 1 ? "boeking" : "boekingen"} · ontvangen{" "}
                  <span className="font-medium text-charcoal">
                    {formatEuroCents(data.kpis.paidRevenue30dCents)}
                  </span>
                </>
              }
              accent="bronze"
              href="/partner/financien"
            />
            <PartnerMetricCard
              label="Aankomende boekingen"
              value={data.kpis.upcomingBookingsCount}
              hint="Bevestigd of wachtend op betaling"
              href="/partner/boekingen"
            />
            <PartnerMetricCard
              label="Locaties & suites"
              value={
                <>
                  {data.kpis.locationsCount}{" "}
                  <span className="text-xl text-ink-muted">/ {data.kpis.suitesCount}</span>
                </>
              }
              hint={`${data.locations.filter((l) => l.status === "ACTIVE").length} live boekbaar`}
              href="/partner/locaties"
            />
            <PartnerMetricCard
              label="Agendakoppelingen"
              value={data.kpis.connectedCalendarsCount}
              hint={
                data.kpis.connectedCalendarsCount === 0
                  ? "Koppel Google, Microsoft of iCal"
                  : data.kpis.unhealthyCalendarsCount === 0
                    ? "Alle koppelingen gezond & actueel"
                    : `${data.kpis.unhealthyCalendarsCount} koppeling(en) vereist controle`
              }
              accent={
                data.kpis.unhealthyCalendarsCount > 0
                  ? "terracotta"
                  : data.kpis.connectedCalendarsCount > 0
                    ? "sage"
                    : "default"
              }
              href="/partner/kalender"
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border/70 pb-4">
                <div>
                  <CardTitle className="text-xl">Aankomende reserveringen</CardTitle>
                  <CardDescription>
                    Chronologische aankomstlijst in tijdzone Amsterdam
                  </CardDescription>
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link href="/partner/boekingen">Alle reserveringen</Link>
                </Button>
              </CardHeader>
              <CardContent className="pt-5">
                {data.upcomingBookings.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border-strong bg-surface/40 p-6 text-center">
                    <p className="font-serif text-lg text-charcoal">
                      Nog geen aankomende reserveringen
                    </p>
                    <p className="mt-1 text-xs text-ink-muted">
                      Zodra gasten een tijdslot reserveren verschijnen hun aankomsttijden en
                      schoonmaakbuffers direct hier.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {data.upcomingBookings.map((b) => {
                      const statusMeta = getBookingStatusMeta(b.status);
                      const localDate = getEventLocalDateAmsterdam(b.guestStartUtc);
                      const startTime = formatAmsterdamShortTime(b.guestStartUtc);
                      const endTime = b.guestEndUtc
                        ? formatAmsterdamShortTime(b.guestEndUtc)
                        : null;
                      return (
                        <div
                          key={b.id}
                          className="flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-surface/45 px-4 py-3.5 transition-colors hover:border-border-strong sm:flex-row sm:items-center"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[11px] font-semibold text-bronze-ink">
                                {b.bookingNumber}
                              </span>
                              <span className="text-xs text-ink-muted">·</span>
                              <span className="truncate text-sm font-medium text-charcoal">
                                {b.customerName}
                              </span>
                            </div>
                            <p className="text-xs text-ink-muted">
                              <span className="font-medium text-charcoal-soft">{b.suiteName}</span>
                              {" · "}
                              {b.locationName}
                            </p>
                            <p className="type-numeric text-xs text-ink-muted">
                              {formatDutchShortDate(localDate)} · {startTime}
                              {endTime ? `–${endTime}` : ""} · {b.guestCount}{" "}
                              {b.guestCount === 1 ? "gast" : "gasten"}
                            </p>
                          </div>
                          <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                            <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                            <span className="type-price text-base text-charcoal">
                              {formatEuroCents(b.totalCents)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border/70 pb-4">
                <div>
                  <CardTitle className="text-xl">Jouw locaties</CardTitle>
                  <CardDescription>{data.organization.tradeName}</CardDescription>
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link href="/partner/locaties">Beheren</Link>
                </Button>
              </CardHeader>
              <CardContent className="space-y-3.5 pt-5">
                {data.locations.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border-strong bg-surface/40 p-6 text-center">
                    <p className="text-sm text-ink-muted">Nog geen locaties aangemaakt.</p>
                    <Button asChild size="sm" className="mt-3">
                      <Link href="/partner/onboarding">Eerste locatie aanmelden</Link>
                    </Button>
                  </div>
                ) : (
                  data.locations.map((loc) => {
                    const locMeta = getLocationStatusMeta(loc.status);
                    return (
                      <div
                        key={loc.id}
                        className="space-y-2.5 rounded-xl border border-border/80 bg-surface/45 p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-serif text-base font-medium text-charcoal">
                              {loc.name}
                            </p>
                            <p className="text-xs text-ink-muted">{loc.city}</p>
                          </div>
                          <Badge tone={locMeta.tone}>{locMeta.label}</Badge>
                        </div>

                        {loc.suites.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {loc.suites.map((suite) => {
                              const suiteMeta = getSuiteStatusMeta(suite.status);
                              return (
                                <span
                                  key={suite.id}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-elevated px-2.5 py-1 text-[11px] text-charcoal-soft"
                                >
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      suiteMeta.tone === "sage"
                                        ? "bg-sage"
                                        : suiteMeta.tone === "ochre"
                                          ? "bg-ochre"
                                          : "bg-ink-muted/60"
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span className="font-medium text-charcoal">{suite.name}</span>
                                  <span className="type-numeric text-ink-muted">
                                    {formatEuroCents(suite.basePriceCents)}
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <p className="text-xs text-ink-muted">Nog geen suites geconfigureerd.</p>
                        )}

                        {loc.status === "ACTIVE" ? (
                          <div className="pt-0.5">
                            <Link
                              href={`/sauna/${loc.slug}`}
                              className="inline-flex items-center gap-1 text-xs font-medium text-bronze-ink transition-colors hover:text-bronze"
                            >
                              <span>Bekijk publieke pagina</span>
                              <span aria-hidden="true">→</span>
                            </Link>
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="flex flex-col gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2.5">
                  <CardTitle className="text-xl">Recente gastbeoordelingen</CardTitle>
                  {unansweredReviewsCount > 0 ? (
                    <Badge tone="bronze">{unansweredReviewsCount} te beantwoorden</Badge>
                  ) : null}
                </div>
                <CardDescription>
                  Uitsluitend geverifieerde beoordelingen na een afgerond saunabezoek
                </CardDescription>
              </div>
              <Button asChild size="sm" variant="outline">
                <Link href="/partner/boekingen">Beoordelingen beheren</Link>
              </Button>
            </CardHeader>
            <CardContent className="pt-5">
              {data.recentReviews.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  Zodra gasten na hun verblijf een beoordeling plaatsen verschijnt die hier, klaar
                  voor een persoonlijke reactie.
                </p>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {data.recentReviews.map((review) => (
                    <div
                      key={review.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-surface/40 p-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <StarRating rating={review.ratingOverall} />
                            <span className="type-numeric text-xs font-semibold text-charcoal">
                              {review.ratingOverall}/5
                            </span>
                          </div>
                          <Badge tone={review.partnerReply ? "sage" : "ochre"}>
                            {review.partnerReply ? "Beantwoord" : "Wacht op reactie"}
                          </Badge>
                        </div>
                        <p className="text-sm leading-relaxed text-charcoal-soft">
                          &ldquo;{review.comment}&rdquo;
                        </p>
                      </div>
                      <div className="flex items-center justify-between border-t border-border/60 pt-2.5 text-xs text-ink-muted">
                        <span>
                          {review.customerFirstName} · {review.locationName}
                        </span>
                        {review.createdAt ? (
                          <span>{formatDutchShortDate(review.createdAt)}</span>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
