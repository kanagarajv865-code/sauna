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
import { formatAmsterdamDateTime, formatEuroCents } from "@privesauna/shared";
import { Link } from "@/i18n/navigation";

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
    suites: Array<{ id: string; name: string; status: string; basePriceCents: number }>;
  }>;
  upcomingBookings: Array<{
    id: string;
    bookingNumber: string;
    status: string;
    customerName: string;
    suiteName: string;
    locationName: string;
    guestStartUtc: string;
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

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl text-charcoal">Partneroverzicht</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Live status van je locaties, suites, agenda-koppelingen en aankomende reserveringen.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {organizations.length > 1 ? (
            <select
              value={selectedOrgId}
              onChange={(e) => setSelectedOrgId(e.target.value)}
              className="h-10 rounded-md border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal"
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.tradeName} ({org.role})
                </option>
              ))}
            </select>
          ) : null}
          <Button asChild size="sm">
            <Link href="/partner/locaties">Locaties &amp; suites beheren</Link>
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-4 py-3 text-sm text-terracotta">
          {error}
        </div>
      ) : null}

      {loading || !data ? (
        <Card>
          <CardContent className="p-8 text-sm text-ink-muted">Partnergegevens laden...</CardContent>
        </Card>
      ) : (
        <>
          {(data.kpis.openConflictsCount > 0 || data.kpis.unhealthyCalendarsCount > 0) ? (
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-terracotta/50 bg-terracotta-soft/80 px-5 py-4 text-sm text-terracotta sm:flex-row sm:items-center">
              <div>
                <p className="font-semibold">Aandacht vereist voor agenda-synchronisatie</p>
                <p className="text-xs">
                  {data.kpis.openConflictsCount} open conflict(en) · {data.kpis.unhealthyCalendarsCount} ongezonde/verouderde agenkoppeling(en). Verouderde suites worden automatisch geblokkeerd voor online boekingen.
                </p>
              </div>
              <Button asChild size="sm" variant="outline">
                <Link href="/partner/kalender">Open Kalender &amp; Sync</Link>
              </Button>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Omzet (30 dagen)</CardDescription>
                <CardTitle className="type-price text-3xl font-normal">
                  {formatEuroCents(data.kpis.grossRevenue30dCents)}
                </CardTitle>
              </CardHeader>
              <CardContent className="type-numeric text-xs text-ink-muted">
                {data.kpis.bookings30dCount} bevestigde/afgeronde boekingen
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Aankomende boekingen</CardDescription>
                <CardTitle className="type-price text-3xl font-normal">
                  {data.kpis.upcomingBookingsCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-ink-muted">
                Bevestigd of in afwachting van betaling
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Locaties &amp; suites</CardDescription>
                <CardTitle className="type-price text-3xl font-normal">
                  {data.kpis.locationsCount} / {data.kpis.suitesCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-ink-muted">
                Actieve en concept-locaties
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>Agendakoppelingen</CardDescription>
                <CardTitle className="type-price text-3xl font-normal">
                  {data.kpis.connectedCalendarsCount}
                </CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-ink-muted">
                {data.kpis.unhealthyCalendarsCount === 0
                  ? "Alle koppelingen gezond"
                  : `${data.kpis.unhealthyCalendarsCount} vereist controle`}
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-xl">Aankomende reserveringen</CardTitle>
                  <CardDescription>Chronologisch overzicht</CardDescription>
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link href="/partner/boekingen">Alles bekijken</Link>
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.upcomingBookings.length === 0 ? (
                  <p className="text-sm text-ink-muted">Geen aankomende boekingen gevonden.</p>
                ) : (
                  data.upcomingBookings.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface/50 px-3.5 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium text-charcoal">
                          {b.bookingNumber} · {b.customerName}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {b.locationName} ({b.suiteName}) ·{" "}
                          {formatAmsterdamDateTime(new Date(b.guestStartUtc))} · {b.guestCount} gasten
                        </p>
                      </div>
                      <div className="text-right">
                        <Badge tone={b.status === "CONFIRMED" ? "sage" : "ochre"}>
                          {b.status}
                        </Badge>
                        <div className="mt-1 text-xs font-medium text-charcoal">
                          {formatEuroCents(b.totalCents)}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle className="text-xl">Jouw locaties</CardTitle>
                  <CardDescription>{data.organization.tradeName}</CardDescription>
                </div>
                <Button asChild size="sm" variant="outline">
                  <Link href="/partner/locaties">Beheren</Link>
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {data.locations.map((loc) => (
                  <div
                    key={loc.id}
                    className="rounded-lg border border-border bg-surface/50 p-3.5 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium text-charcoal">
                        {loc.name} <span className="text-xs text-ink-muted">({loc.city})</span>
                      </p>
                      <Badge tone={loc.status === "ACTIVE" ? "sage" : "bronze"}>
                        {loc.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">
                      {loc.suites.length} suite(s):{" "}
                      {loc.suites.map((s) => `${s.name} (${formatEuroCents(s.basePriceCents)})`).join(", ") || "Nog geen suites"}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
