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
  Input,
  Label,
} from "@privesauna/ui";
import { formatAmsterdamDateTime, formatEuroCents } from "@privesauna/shared";
import {
  amsterdamWallClockToUtcIso,
  extractOutboundIcalUrl,
  formatDutchDateRange,
  formatDutchDayHeader,
  getAmsterdamTodayIso,
  getBookingStatusMeta,
  getCalendarHealthMeta,
  getCalendarProviderLabel,
  getConflictSeverityMeta,
  shiftIsoDate,
  toDateTimeLocalValue,
} from "@/lib/partner-format";
import {
  buildCalendarDays,
  formatCalendarEventTimeForDay,
  getCalendarEventsForSuiteDay,
} from "@/lib/partner-calendar-helpers";
import {
  PartnerAccessCard,
  PartnerAlert,
  PartnerPageHeader,
  PartnerSkeletonGrid,
} from "./partner-ui";

interface CalendarPayload {
  fromDate: string;
  numDays: number;
  suites: Array<{
    id: string;
    name: string;
    status?: string;
    locationId?: string;
    locationName: string;
    locationCity: string;
    cleaningBufferMins: number;
    hasOutboundIcalFeed: boolean;
    connections: Array<{
      id: string;
      provider: "GOOGLE" | "MICROSOFT" | "ICAL";
      accessMode: "READ_WRITE" | "READ_ONLY";
      externalCalendarName: string | null;
      externalAccountEmail: string | null;
      healthStatus: string;
      displaySyncedBadge: boolean;
      lastSyncedAt: string | null;
      lastErrorMessage: string | null;
    }>;
  }>;
  events: Array<{
    id: string;
    kind: string;
    suiteId: string;
    title: string;
    status: string;
    guestStartUtc: string;
    guestEndUtc: string;
    effectiveEndUtc?: string;
    guestCount?: number | null;
    totalCents?: number | null;
  }>;
  conflicts: Array<{
    id: string;
    suiteName: string;
    conflictType: string;
    severity: string;
    summary: string;
    bookingNumber: string | null;
    customerName: string | null;
    createdAt: string;
  }>;
}

export function PartnerCalendarClient() {
  const todayIso = React.useMemo(() => getAmsterdamTodayIso(), []);
  const [fromDate, setFromDate] = React.useState<string>(() => todayIso);
  const [locationFilter, setLocationFilter] = React.useState<string>("ALL");
  const [data, setData] = React.useState<CalendarPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [accessDenied, setAccessDenied] = React.useState<string | null>(null);
  const [busyAction, setBusyAction] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Manual block form
  const blockFormRef = React.useRef<HTMLDivElement | null>(null);
  const [blockSuiteId, setBlockSuiteId] = React.useState("");
  const [blockStart, setBlockStart] = React.useState("");
  const [blockEnd, setBlockEnd] = React.useState("");
  const [blockReason, setBlockReason] = React.useState("Onderhoud / privégebruik");

  // iCal & OAuth connect form
  const [icalSuiteId, setIcalSuiteId] = React.useState("");
  const [icalUrl, setIcalUrl] = React.useState("");
  const [outboundUrl, setOutboundUrl] = React.useState<string | null>(null);
  const [outboundDisclaimer, setOutboundDisclaimer] = React.useState<string | null>(null);
  const [copiedOutbound, setCopiedOutbound] = React.useState(false);
  const [confirmDisconnectId, setConfirmDisconnectId] = React.useState<string | null>(null);

  const loadCalendar = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    setAccessDenied(null);
    try {
      const res = await fetch(
        `/api/v1/partner/calendar?from=${encodeURIComponent(fromDate)}&days=7`,
        { cache: "no-store" },
      );
      const json = (await res.json()) as CalendarPayload & { error?: { message?: string } };
      if (res.status === 401 || res.status === 403) {
        setAccessDenied(
          json.error?.message ?? "Log in met een partneraccount om de suitekalender te bekijken.",
        );
        return;
      }
      if (!res.ok) throw new Error(json.error?.message ?? "Kalender laden mislukt.");
      setData(json);
      if (json.suites.length > 0) {
        setBlockSuiteId((prev) =>
          prev && json.suites.some((s) => s.id === prev) ? prev : json.suites[0]!.id,
        );
        setIcalSuiteId((prev) =>
          prev && json.suites.some((s) => s.id === prev) ? prev : json.suites[0]!.id,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fout bij laden.");
    } finally {
      setLoading(false);
    }
  }, [fromDate]);

  React.useEffect(() => {
    void loadCalendar();
  }, [loadCalendar]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("oauthConnected");
    const oauthErr = params.get("oauthError");
    if (!connected && !oauthErr) return;

    if (connected) {
      const label = connected === "microsoft" ? "Microsoft 365" : "Google Calendar";
      setNotice(`${label} is succesvol gekoppeld en gesynchroniseerd.`);
    }
    if (oauthErr) {
      setError(oauthErr);
    }

    params.delete("oauthConnected");
    params.delete("oauthError");
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", nextUrl);
  }, []);

  function prefillManualBlock(suiteId: string, isoDate: string) {
    setBlockSuiteId(suiteId);
    setBlockStart(toDateTimeLocalValue(isoDate, "12:00"));
    setBlockEnd(toDateTimeLocalValue(isoDate, "14:00"));
    blockFormRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function handleCreateBlock(e: React.FormEvent) {
    e.preventDefault();
    if (!blockSuiteId || !blockStart || !blockEnd) return;
    const startUtc = amsterdamWallClockToUtcIso(blockStart);
    const endUtc = amsterdamWallClockToUtcIso(blockEnd);
    if (!startUtc || !endUtc) {
      setError("Voer een geldige start- en eindtijd in (tijdzone Amsterdam).");
      return;
    }
    if (Date.parse(endUtc) <= Date.parse(startUtc)) {
      setError("De eindtijd moet na de starttijd liggen.");
      return;
    }

    setError(null);
    setNotice(null);
    setBusyAction("block");
    try {
      const res = await fetch(`/api/v1/partner/suites/${blockSuiteId}/blocks`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          startUtc,
          endUtc,
          reason: blockReason,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Blokkade aanmaken mislukt.");
        return;
      }
      setNotice("Handmatige blokkade toegevoegd aan suite-agenda.");
      setBlockStart("");
      setBlockEnd("");
      await loadCalendar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Blokkade aanmaken mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReleaseBlock(suiteId: string, allocationId: string) {
    setError(null);
    setNotice(null);
    setBusyAction(`release-${allocationId}`);
    try {
      const res = await fetch(
        `/api/v1/partner/suites/${suiteId}/blocks?allocationId=${encodeURIComponent(allocationId)}`,
        { method: "DELETE" },
      );
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Blokkade vrijgeven mislukt.");
        return;
      }
      setNotice("Handmatige blokkade vrijgegeven. Tijdslot is weer beschikbaar.");
      await loadCalendar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Blokkade vrijgeven mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConnectOAuth(provider: "google" | "microsoft") {
    if (!icalSuiteId) return;
    setError(null);
    setNotice(null);
    setBusyAction(`oauth-${provider}`);
    const providerLabel = provider === "google" ? "Google Calendar" : "Microsoft 365";
    try {
      const startRes = await fetch(
        `/api/v1/partner/calendars/oauth/${provider}/start?suiteId=${encodeURIComponent(icalSuiteId)}&format=json`,
        { cache: "no-store" },
      );
      const startJson = (await startRes.json()) as {
        mode?: string;
        authorizationUrl?: string;
        error?: { message?: string };
      };
      if (!startRes.ok || !startJson.authorizationUrl) {
        setError(startJson.error?.message ?? `${providerLabel} koppelen mislukt.`);
        return;
      }

      if (startJson.mode === "stub") {
        // DEMO_MODE / stub adapter returns a local callback URL directly — complete inline without leaving the page.
        const callbackUrl = new URL(startJson.authorizationUrl, window.location.origin);
        callbackUrl.searchParams.set("format", "json");
        const cbRes = await fetch(`${callbackUrl.pathname}${callbackUrl.search}`, {
          cache: "no-store",
        });
        const cbJson = (await cbRes.json()) as { error?: { message?: string } };
        if (!cbRes.ok) {
          setError(cbJson.error?.message ?? `${providerLabel} (demo) koppelen mislukt.`);
          return;
        }
        setNotice(`${providerLabel} (demokoppeling) verbonden en direct gesynchroniseerd.`);
        await loadCalendar();
        return;
      }

      const returnTo = `${window.location.pathname}${window.location.search}`;
      window.location.assign(
        `/api/v1/partner/calendars/oauth/${provider}/start?suiteId=${encodeURIComponent(icalSuiteId)}&redirect=1&returnTo=${encodeURIComponent(returnTo)}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : `${providerLabel} koppelen mislukt.`);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConnectIcal(e: React.FormEvent) {
    e.preventDefault();
    if (!icalSuiteId || !icalUrl) return;
    setError(null);
    setNotice(null);
    setBusyAction("ical");
    try {
      const res = await fetch(`/api/v1/partner/suites/${icalSuiteId}/calendars`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "connect_ical",
          icalUrl,
          applyBuffersToExternal: true,
          syncImmediately: true,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "iCal-koppeling mislukt.");
        return;
      }
      setIcalUrl("");
      setNotice("iCal-feed gekoppeld (alleen-lezen import) en gesynchroniseerd.");
      await loadCalendar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "iCal-koppeling mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRotateOutboundIcal(suiteId: string) {
    setError(null);
    setNotice(null);
    setCopiedOutbound(false);
    setBusyAction("outbound");
    try {
      const res = await fetch(`/api/v1/partner/suites/${suiteId}/calendars`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "rotate_outbound_ical_token" }),
      });
      const json = (await res.json()) as {
        outboundIcalFeed?: { token?: string; feedPath?: string };
        feedUrl?: string;
        disclaimer?: string;
        error?: { message?: string };
      };
      const resolvedUrl = extractOutboundIcalUrl(json, window.location.origin);
      if (!res.ok || !resolvedUrl) {
        setError(json.error?.message ?? "Uitgaande iCal-URL genereren mislukt.");
        return;
      }
      setOutboundUrl(resolvedUrl);
      setOutboundDisclaimer(json.disclaimer ?? null);
      setNotice("Nieuwe geheime uitgaande iCal-feed aangemaakt.");
      await loadCalendar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Uitgaande iCal-URL genereren mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyOutboundUrl() {
    if (!outboundUrl) return;
    try {
      await navigator.clipboard.writeText(outboundUrl);
      setCopiedOutbound(true);
      window.setTimeout(() => setCopiedOutbound(false), 2500);
    } catch {
      setError("Kopiëren naar klembord mislukt. Selecteer de URL handmatig.");
    }
  }

  async function handleTriggerSync(connectionId: string) {
    setError(null);
    setNotice(null);
    setBusyAction(`sync-${connectionId}`);
    try {
      const res = await fetch(`/api/v1/partner/calendars/${connectionId}/sync`, {
        method: "POST",
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Handmatige synchronisatie mislukt.");
        return;
      }
      setNotice("Agendasynchronisatie uitgevoerd.");
      await loadCalendar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Handmatige synchronisatie mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDisconnect(connectionId: string) {
    setError(null);
    setNotice(null);
    setBusyAction(`disconnect-${connectionId}`);
    try {
      const res = await fetch(`/api/v1/partner/calendars/${connectionId}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Ontkoppelen mislukt.");
        return;
      }
      setConfirmDisconnectId(null);
      setNotice("Agendakoppeling ontkoppeld.");
      await loadCalendar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ontkoppelen mislukt.");
    } finally {
      setBusyAction(null);
    }
  }

  const days = React.useMemo(() => buildCalendarDays(fromDate, 7, todayIso), [fromDate, todayIso]);
  const dayHeaders = React.useMemo(
    () => days.map((d) => formatDutchDayHeader(d, todayIso)),
    [days, todayIso],
  );

  const uniqueLocations = React.useMemo(() => {
    if (!data) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const s of data.suites) {
      if (!seen.has(s.locationName)) {
        seen.add(s.locationName);
        result.push(s.locationName);
      }
    }
    return result;
  }, [data]);

  const visibleSuites = React.useMemo(() => {
    if (!data) return [];
    if (locationFilter === "ALL") return data.suites;
    return data.suites.filter((s) => s.locationName === locationFilter);
  }, [data, locationFilter]);

  const allConnections = React.useMemo(
    () =>
      data?.suites.flatMap((suite) =>
        suite.connections.map((conn) => ({ suite, conn })),
      ) ?? [],
    [data],
  );

  if (accessDenied) {
    return <PartnerAccessCard message={accessDenied} />;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <PartnerPageHeader
        kicker="Agenda & synchronisatie"
        title="Multi-Suite Kalender"
        subtitle="Alle reserveringen, schoonmaakbuffers, handmatige blokkades en externe kalenders in één rustig 7-daags overzicht (tijdzone Amsterdam)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-lg border border-border-strong bg-surface-elevated p-0.5">
              <button
                type="button"
                onClick={() => setFromDate((prev) => shiftIsoDate(prev, -7))}
                className="rounded-md px-2.5 py-1.5 text-xs font-medium text-charcoal-soft transition-colors hover:bg-surface hover:text-charcoal"
              >
                ← Vorige
              </button>
              <button
                type="button"
                onClick={() => setFromDate(todayIso)}
                className="rounded-md px-2.5 py-1.5 text-xs font-semibold text-bronze-ink transition-colors hover:bg-bronze-soft/60"
              >
                Vandaag
              </button>
              <button
                type="button"
                onClick={() => setFromDate((prev) => shiftIsoDate(prev, 7))}
                className="rounded-md px-2.5 py-1.5 text-xs font-medium text-charcoal-soft transition-colors hover:bg-surface hover:text-charcoal"
              >
                Volgende →
              </button>
            </div>
            <Input
              id="cal-from"
              aria-label="Startdatum kalender"
              type="date"
              value={fromDate}
              onChange={(e) => {
                if (e.target.value) setFromDate(e.target.value);
              }}
              className="h-9 w-40 text-xs"
            />
          </div>
        }
      />

      {notice ? (
        <PartnerAlert tone="sage" message={notice} onDismiss={() => setNotice(null)} />
      ) : null}
      {error ? (
        <PartnerAlert tone="terracotta" message={error} onDismiss={() => setError(null)} />
      ) : null}

      {data && data.conflicts.length > 0 ? (
        <Card className="border-terracotta/45 bg-terracotta-soft/55">
          <CardHeader className="pb-3">
            <CardTitle className="text-lg text-terracotta">
              Open kalenderconflicten ({data.conflicts.length})
            </CardTitle>
            <CardDescription className="text-charcoal-soft">
              Bevestigde EigenSauna-boekingen worden nooit automatisch geannuleerd. Stem
              onderstaande overlappingen af met de gast of externe agenda.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            {data.conflicts.map((c) => {
              const sev = getConflictSeverityMeta(c.severity);
              return (
                <div
                  key={c.id}
                  className="flex flex-col justify-between gap-2 rounded-xl border border-terracotta/30 bg-surface-elevated p-3.5 sm:flex-row sm:items-center"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={sev.tone}>{sev.label}</Badge>
                      <span className="font-semibold text-charcoal">{c.suiteName}</span>
                      {c.bookingNumber ? (
                        <span className="font-mono text-[11px] text-bronze-ink">
                          {c.bookingNumber}
                        </span>
                      ) : null}
                      {c.customerName ? (
                        <span className="text-ink-muted">({c.customerName})</span>
                      ) : null}
                    </div>
                    <p className="text-charcoal-soft">{c.summary}</p>
                  </div>
                  <span className="type-numeric shrink-0 text-[11px] text-ink-muted">
                    {formatAmsterdamDateTime(new Date(c.createdAt))}
                  </span>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-xl">
              {formatDutchDateRange(days[0]!, days[days.length - 1]!)}
            </CardTitle>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-sage/50 bg-sage-soft" />
                Boeking
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-bronze/50 bg-bronze-soft" />
                Handmatige blokkade
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm border border-border-strong bg-surface" />
                Externe agenda / hold
              </span>
            </div>
          </div>

          {uniqueLocations.length > 1 ? (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setLocationFilter("ALL")}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  locationFilter === "ALL"
                    ? "bg-charcoal text-canvas"
                    : "bg-surface text-charcoal-soft hover:bg-surface-muted"
                }`}
              >
                Alle locaties
              </button>
              {uniqueLocations.map((locName) => (
                <button
                  key={locName}
                  type="button"
                  onClick={() => setLocationFilter(locName)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    locationFilter === locName
                      ? "bg-charcoal text-canvas"
                      : "bg-surface text-charcoal-soft hover:bg-surface-muted"
                  }`}
                >
                  {locName}
                </button>
              ))}
            </div>
          ) : null}
        </CardHeader>

        <CardContent className="overflow-x-auto pt-4">
          {loading || !data ? (
            <PartnerSkeletonGrid cards={2} />
          ) : visibleSuites.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-muted">
              Geen suites gevonden voor deze selectie.
            </p>
          ) : (
            <table className="w-full min-w-[820px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="w-52 py-3 pr-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-muted">
                    Suite
                  </th>
                  {dayHeaders.map((dh) => (
                    <th
                      key={dh.isoDate}
                      className={`px-2 py-2.5 font-normal ${
                        dh.isToday
                          ? "rounded-t-lg bg-bronze-soft/50"
                          : dh.isWeekend
                            ? "bg-surface/45"
                            : ""
                      }`}
                    >
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-[11px] uppercase tracking-wider text-ink-muted">
                          {dh.weekdayShort}
                        </span>
                        <span
                          className={`type-numeric font-serif text-base ${
                            dh.isToday ? "font-semibold text-bronze-ink" : "text-charcoal"
                          }`}
                        >
                          {dh.dayNumber}
                        </span>
                        <span className="text-[11px] text-ink-muted">{dh.monthShort}</span>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/80">
                {visibleSuites.map((suite) => {
                  const syncedCount = suite.connections.filter((c) => c.displaySyncedBadge).length;
                  return (
                    <tr key={suite.id} className="align-top">
                      <td className="py-3.5 pr-3">
                        <p className="font-serif text-sm font-medium text-charcoal">{suite.name}</p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">
                          {suite.locationName} · {suite.locationCity}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="rounded-full bg-surface px-2 py-0.5 text-charcoal-soft">
                            Buffer {suite.cleaningBufferMins}m
                          </span>
                          {suite.connections.length > 0 ? (
                            <span
                              className={`rounded-full px-2 py-0.5 font-medium ${
                                syncedCount === suite.connections.length
                                  ? "bg-sage-soft text-sage"
                                  : "bg-terracotta-soft text-terracotta"
                              }`}
                            >
                              Sync {syncedCount}/{suite.connections.length}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      {dayHeaders.map((dh) => {
                        const dayEvents = getCalendarEventsForSuiteDay(
                          data.events,
                          suite.id,
                          dh.isoDate,
                        );
                        return (
                          <td
                            key={dh.isoDate}
                            className={`group/cell min-w-[106px] space-y-1.5 px-1.5 py-2.5 ${
                              dh.isToday
                                ? "bg-bronze-soft/25"
                                : dh.isWeekend
                                  ? "bg-surface/30"
                                  : ""
                            }`}
                          >
                            {dayEvents.map((ev) => {
                              const timeLabel = formatCalendarEventTimeForDay(
                                ev.guestStartUtc,
                                ev.guestEndUtc,
                                dh.isoDate,
                              );
                              const isBooking = ev.kind === "BOOKING";
                              const isBlock = ev.kind === "MANUAL_BLOCK";
                              const bookingMeta = isBooking
                                ? getBookingStatusMeta(ev.status)
                                : null;

                              return (
                                <div
                                  key={`${ev.id}-${dh.isoDate}`}
                                  className={`rounded-lg border p-2 text-[11px] shadow-[0_1px_2px_rgba(31,29,26,0.04)] ${
                                    isBooking
                                      ? ev.status === "PENDING_PAYMENT"
                                        ? "border-ochre/45 bg-ochre-soft/85 text-charcoal"
                                        : "border-sage/40 bg-sage-soft/90 text-charcoal"
                                      : isBlock
                                        ? "border-bronze/45 bg-bronze-soft/85 text-charcoal"
                                        : "border-border-strong bg-surface text-charcoal-soft"
                                  }`}
                                >
                                  <p className="type-numeric font-semibold text-charcoal">
                                    {timeLabel}
                                  </p>
                                  <p className="mt-0.5 line-clamp-2 leading-snug text-charcoal-soft">
                                    {ev.title}
                                  </p>
                                  {isBooking ? (
                                    <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[10px] text-ink-muted">
                                      <span>
                                        {bookingMeta?.label}
                                        {ev.guestCount ? ` · ${ev.guestCount}p` : ""}
                                      </span>
                                      {typeof ev.totalCents === "number" ? (
                                        <span className="type-numeric font-medium text-charcoal">
                                          {formatEuroCents(ev.totalCents)}
                                        </span>
                                      ) : null}
                                    </div>
                                  ) : null}
                                  {isBlock ? (
                                    <button
                                      type="button"
                                      disabled={busyAction === `release-${ev.id}`}
                                      onClick={() => void handleReleaseBlock(suite.id, ev.id)}
                                      className="mt-1.5 text-[10px] font-semibold text-terracotta hover:underline disabled:opacity-50"
                                    >
                                      {busyAction === `release-${ev.id}`
                                        ? "Vrijgeven..."
                                        : "Blokkade vrijgeven"}
                                    </button>
                                  ) : null}
                                </div>
                              );
                            })}

                            <button
                              type="button"
                              onClick={() => prefillManualBlock(suite.id, dh.isoDate)}
                              className={`w-full rounded-md border border-dashed px-1.5 py-1 text-[10px] font-medium transition-opacity ${
                                dayEvents.length === 0
                                  ? "border-border text-ink-muted/75 hover:border-bronze hover:text-bronze-ink"
                                  : "border-transparent text-ink-muted/0 hover:border-bronze hover:text-bronze-ink group-hover/cell:border-border group-hover/cell:text-ink-muted"
                              }`}
                            >
                              + Blokkeer
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <div ref={blockFormRef}>
          <Card className="h-full">
            <CardHeader className="border-b border-border/70 pb-4">
              <CardTitle className="text-xl">Handmatige blokkade toevoegen</CardTitle>
              <CardDescription>
                Blokkeer direct een tijdslot voor onderhoud, schoonmaak of een telefonische
                reservering. Klik ook op &ldquo;+ Blokkeer&rdquo; in het rooster hierboven om een
                datum vooraf in te vullen.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              <form onSubmit={handleCreateBlock} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="blk-suite">Suite</Label>
                  <select
                    id="blk-suite"
                    value={blockSuiteId}
                    onChange={(e) => setBlockSuiteId(e.target.value)}
                    className="h-10 w-full rounded-lg border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                  >
                    {data?.suites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.locationName} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="blk-start">Starttijd</Label>
                    <Input
                      id="blk-start"
                      type="datetime-local"
                      required
                      value={blockStart}
                      onChange={(e) => setBlockStart(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="blk-end">Eindtijd</Label>
                    <Input
                      id="blk-end"
                      type="datetime-local"
                      required
                      value={blockEnd}
                      onChange={(e) => setBlockEnd(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="blk-reason">Reden</Label>
                  <Input
                    id="blk-reason"
                    required
                    value={blockReason}
                    onChange={(e) => setBlockReason(e.target.value)}
                    placeholder="Bijv. Sauna-onderhoud of telefonische boeking"
                  />
                </div>
                <Button type="submit" size="sm" disabled={busyAction === "block" || !blockSuiteId}>
                  {busyAction === "block" ? "Blokkeren..." : "Tijdslot blokkeren"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>

        <Card className="h-full">
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="text-xl">Externe agenda&apos;s &amp; sync-gezondheid</CardTitle>
            <CardDescription>
              Google Calendar of Microsoft 365 (tweerichting) of iCal-import (alleen-lezen).
              Verouderde koppelingen blokkeren online boekingen automatisch ter bescherming.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5 pt-5">
            <form onSubmit={handleConnectIcal} className="space-y-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="ical-suite">Suite voor koppeling</Label>
                <select
                  id="ical-suite"
                  value={icalSuiteId}
                  onChange={(e) => setIcalSuiteId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                >
                  {data?.suites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.locationName} — {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!icalSuiteId || busyAction === "oauth-google"}
                  onClick={() => void handleConnectOAuth("google")}
                >
                  {busyAction === "oauth-google" ? "Verbinden..." : "Koppel Google Calendar"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!icalSuiteId || busyAction === "oauth-microsoft"}
                  onClick={() => void handleConnectOAuth("microsoft")}
                >
                  {busyAction === "oauth-microsoft" ? "Verbinden..." : "Koppel Microsoft 365"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="subtle"
                  disabled={!icalSuiteId || busyAction === "outbound"}
                  onClick={() => icalSuiteId && void handleRotateOutboundIcal(icalSuiteId)}
                >
                  {busyAction === "outbound" ? "Genereren..." : "Uitgaande iCal-feed"}
                </Button>
              </div>

              {outboundUrl ? (
                <div className="space-y-2 rounded-xl border border-bronze/40 bg-bronze-soft/55 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-bronze-ink">
                      Uitgaande iCal-URL (eenmalig zichtbaar)
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleCopyOutboundUrl()}
                    >
                      {copiedOutbound ? "Gekopieerd ✓" : "Kopieer URL"}
                    </Button>
                  </div>
                  <code className="block break-all rounded-md bg-surface-elevated/90 p-2 text-[11px] text-charcoal">
                    {outboundUrl}
                  </code>
                  {outboundDisclaimer ? (
                    <p className="leading-snug text-charcoal-soft">{outboundDisclaimer}</p>
                  ) : null}
                </div>
              ) : null}

              <div className="flex gap-2">
                <Input
                  aria-label="Inkomende iCal-URL"
                  value={icalUrl}
                  onChange={(e) => setIcalUrl(e.target.value)}
                  placeholder="https://.../agenda.ics (alleen-lezen import)"
                />
                <Button type="submit" size="sm" disabled={!icalSuiteId || busyAction === "ical"}>
                  {busyAction === "ical" ? "Koppelen..." : "Koppel iCal"}
                </Button>
              </div>
            </form>

            <div className="space-y-2.5 border-t border-border/70 pt-4 text-xs">
              <p className="type-kicker text-[10.5px] text-ink-muted">
                Actieve koppelingen ({allConnections.length})
              </p>
              {allConnections.length === 0 ? (
                <p className="text-xs text-ink-muted">
                  Nog geen externe agenda gekoppeld. Verbind Google Calendar, Microsoft 365 of een
                  iCal-feed om beschikbaarheid automatisch gelijk te houden.
                </p>
              ) : (
                allConnections.map(({ suite, conn }) => {
                  const health = getCalendarHealthMeta(
                    conn.healthStatus,
                    conn.displaySyncedBadge,
                  );
                  const confirming = confirmDisconnectId === conn.id;

                  return (
                    <div
                      key={conn.id}
                      className="space-y-2 rounded-xl border border-border bg-surface/45 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-medium text-charcoal">
                            {suite.name} · {getCalendarProviderLabel(conn.provider)}
                            <span className="ml-1.5 text-[11px] font-normal text-ink-muted">
                              ({conn.accessMode === "READ_ONLY" ? "Alleen-lezen" : "Tweerichting"})
                            </span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-ink-muted">
                            {conn.externalCalendarName ? `${conn.externalCalendarName} · ` : ""}
                            Laatste sync:{" "}
                            {conn.lastSyncedAt
                              ? formatAmsterdamDateTime(new Date(conn.lastSyncedAt))
                              : "Nog nooit"}
                          </p>
                          {conn.lastErrorMessage ? (
                            <p className="mt-0.5 text-[11px] text-terracotta">
                              Fout: {conn.lastErrorMessage}
                            </p>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={health.tone}>{health.label}</Badge>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyAction === `sync-${conn.id}`}
                            onClick={() => void handleTriggerSync(conn.id)}
                          >
                            {busyAction === `sync-${conn.id}` ? "Sync..." : "Sync nu"}
                          </Button>
                          {!confirming ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDisconnectId(conn.id)}
                            >
                              Ontkoppel
                            </Button>
                          ) : null}
                        </div>
                      </div>

                      {confirming ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-terracotta/35 bg-terracotta-soft/70 px-3 py-2">
                          <span className="text-[11px] font-medium text-terracotta">
                            Weet je zeker dat je deze agendakoppeling wilt verwijderen?
                          </span>
                          <div className="flex gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setConfirmDisconnectId(null)}
                            >
                              Annuleren
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="charcoal"
                              disabled={busyAction === `disconnect-${conn.id}`}
                              onClick={() => void handleDisconnect(conn.id)}
                            >
                              Bevestig ontkoppelen
                            </Button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
