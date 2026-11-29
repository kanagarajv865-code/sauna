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
import { formatAmsterdamDateTime } from "@privesauna/shared";

interface CalendarPayload {
  fromDate: string;
  numDays: number;
  suites: Array<{
    id: string;
    name: string;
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
  const [fromDate, setFromDate] = React.useState<string>(
    () => new Date().toISOString().slice(0, 10),
  );
  const [data, setData] = React.useState<CalendarPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Manual block form
  const [blockSuiteId, setBlockSuiteId] = React.useState("");
  const [blockStart, setBlockStart] = React.useState("");
  const [blockEnd, setBlockEnd] = React.useState("");
  const [blockReason, setBlockReason] = React.useState("Onderhoud / privégebruik");

  // iCal connect form
  const [icalSuiteId, setIcalSuiteId] = React.useState("");
  const [icalUrl, setIcalUrl] = React.useState("");
  const [outboundUrl, setOutboundUrl] = React.useState<string | null>(null);

  const loadCalendar = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/partner/calendar?from=${encodeURIComponent(fromDate)}&days=7`,
        { cache: "no-store" },
      );
      const json = (await res.json()) as CalendarPayload & { error?: { message?: string } };
      if (!res.ok) throw new Error(json.error?.message ?? "Kalender laden mislukt.");
      setData(json);
      if (json.suites.length > 0) {
        setBlockSuiteId((prev) => prev || json.suites[0]!.id);
        setIcalSuiteId((prev) => prev || json.suites[0]!.id);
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

  async function handleCreateBlock(e: React.FormEvent) {
    e.preventDefault();
    if (!blockSuiteId || !blockStart || !blockEnd) return;
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/v1/partner/suites/${blockSuiteId}/blocks`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        startUtc: new Date(blockStart).toISOString(),
        endUtc: new Date(blockEnd).toISOString(),
        reason: blockReason,
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Blokkade aanmaken mislukt.");
      return;
    }
    setNotice("Handmatige blokkade toegevoegd aan suite-agenda.");
    await loadCalendar();
  }

  async function handleReleaseBlock(suiteId: string, allocationId: string) {
    setError(null);
    setNotice(null);
    const res = await fetch(
      `/api/v1/partner/suites/${suiteId}/blocks?allocationId=${encodeURIComponent(allocationId)}`,
      { method: "DELETE" },
    );
    if (!res.ok) {
      setError("Blokkade vrijgeven mislukt.");
      return;
    }
    setNotice("Handmatige blokkade vrijgegeven.");
    await loadCalendar();
  }

  async function handleConnectIcal(e: React.FormEvent) {
    e.preventDefault();
    if (!icalSuiteId || !icalUrl) return;
    setError(null);
    setNotice(null);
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
    setNotice("iCal-feed gekoppeld (alleen-lezen import).");
    await loadCalendar();
  }

  async function handleRotateOutboundIcal(suiteId: string) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/v1/partner/suites/${suiteId}/calendars`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "rotate_outbound_ical_token" }),
    });
    const json = (await res.json()) as {
      feedUrl?: string;
      outboundIcalFeed?: { feedPath?: string };
      error?: { message?: string };
    };
    const resolvedFeedPath = json.outboundIcalFeed?.feedPath ?? json.feedUrl;
    if (!res.ok || !resolvedFeedPath) {
      setError(json.error?.message ?? "Uitgaande iCal-URL genereren mislukt.");
      return;
    }
    const fullUrl = resolvedFeedPath.startsWith("http")
      ? resolvedFeedPath
      : `${window.location.origin}${resolvedFeedPath}`;
    setOutboundUrl(fullUrl);
    setNotice("Nieuwe geheime uitgaande iCal-feed aangemaakt.");
    await loadCalendar();
  }

  async function handleTriggerSync(connectionId: string) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/v1/partner/calendars/${connectionId}/sync`, { method: "POST" });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Handmatige synchronisatie mislukt.");
      return;
    }
    setNotice("Agendasynchronisatie uitgevoerd.");
    await loadCalendar();
  }

  async function handleDisconnect(connectionId: string) {
    const res = await fetch(`/api/v1/partner/calendars/${connectionId}`, { method: "DELETE" });
    if (res.ok) {
      setNotice("Agendakoppeling ontkoppeld.");
      await loadCalendar();
    }
  }

  const days = React.useMemo(() => {
    const base = new Date(`${fromDate}T12:00:00Z`);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base.getTime() + i * 86_400_000);
      return d.toISOString().slice(0, 10);
    });
  }, [fromDate]);

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl text-charcoal">Multi-Suite Kalender &amp; Agendasync</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Bekijk boekingen, schoonmaakbuffers, handmatige blokkades en externe kalenders in één overzicht.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="cal-from" className="text-xs">Startdatum</Label>
          <Input
            id="cal-from"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-44"
          />
        </div>
      </div>

      {notice ? (
        <div className="rounded-lg border border-sage/40 bg-sage-soft px-4 py-3 text-sm text-sage">
          {notice}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-4 py-3 text-sm text-terracotta">
          {error}
        </div>
      ) : null}

      {data && data.conflicts.length > 0 ? (
        <Card className="border-terracotta/50 bg-terracotta-soft/50">
          <CardHeader>
            <CardTitle className="text-lg text-terracotta">
              Open kalenderconflicten ({data.conflicts.length})
            </CardTitle>
            <CardDescription>
              Bevestigde EigenSauna-boekingen worden nooit automatisch geannuleerd. Los onderstaande overlappingen op met de gast of externe agenda.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            {data.conflicts.map((c) => (
              <div
                key={c.id}
                className="rounded-md border border-terracotta/30 bg-surface-elevated p-3"
              >
                <span className="font-semibold text-terracotta">{c.severity}</span> · {c.suiteName} ·{" "}
                {c.bookingNumber ?? "Geen boeking"} ({c.customerName ?? "-"}) — {c.summary} (
                {formatAmsterdamDateTime(new Date(c.createdAt))})
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-xl">7-daags suite-overzicht</CardTitle>
          <CardDescription>
            Groen = bevestigde boeking · Brons = handmatige blokkade · Grijs = externe agenda / hold
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {loading || !data ? (
            <p className="text-sm text-ink-muted">Kalender laden...</p>
          ) : (
            <table className="w-full min-w-[760px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-border text-left text-ink-muted">
                  <th className="w-48 py-2 pr-3 font-medium">Suite</th>
                  {days.map((d) => (
                    <th key={d} className="px-2 py-2 font-medium">
                      {d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.suites.map((suite) => (
                  <tr key={suite.id} className="align-top">
                    <td className="py-3 pr-3">
                      <p className="font-medium text-charcoal">{suite.name}</p>
                      <p className="text-[11px] text-ink-muted">
                        {suite.locationName} · buffer {suite.cleaningBufferMins}m
                      </p>
                    </td>
                    {days.map((day) => {
                      const dayEvents = data.events.filter(
                        (ev) => ev.suiteId === suite.id && ev.guestStartUtc.slice(0, 10) === day,
                      );
                      return (
                        <td key={day} className="space-y-1.5 px-1.5 py-2">
                          {dayEvents.length === 0 ? (
                            <span className="text-[11px] text-ink-muted/60">—</span>
                          ) : (
                            dayEvents.map((ev) => (
                              <div
                                key={ev.id}
                                className={`rounded-md border p-1.5 text-[11px] ${
                                  ev.kind === "BOOKING"
                                    ? "border-sage/40 bg-sage-soft text-charcoal"
                                    : ev.kind === "MANUAL_BLOCK"
                                      ? "border-bronze/40 bg-bronze-soft text-charcoal"
                                      : "border-border-strong bg-surface text-charcoal-soft"
                                }`}
                              >
                                <p className="font-medium leading-tight">{ev.title}</p>
                                <p className="mt-0.5 text-[10px] text-ink-muted">
                                  {new Date(ev.guestStartUtc).toLocaleTimeString("nl-NL", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                  –
                                  {new Date(ev.guestEndUtc).toLocaleTimeString("nl-NL", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </p>
                                {ev.kind === "MANUAL_BLOCK" ? (
                                  <button
                                    type="button"
                                    onClick={() => handleReleaseBlock(suite.id, ev.id)}
                                    className="mt-1 text-[10px] text-terracotta underline"
                                  >
                                    Vrijgeven
                                  </button>
                                ) : null}
                              </div>
                            ))
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Handmatige blokkade toevoegen</CardTitle>
            <CardDescription>
              Blokkeer een suite direct voor onderhoud, schoonmaak of telefonische reserveringen.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateBlock} className="space-y-3">
              <div className="space-y-1">
                <Label>Suite</Label>
                <select
                  value={blockSuiteId}
                  onChange={(e) => setBlockSuiteId(e.target.value)}
                  className="h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-3 text-sm"
                >
                  {data?.suites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.locationName} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Starttijd</Label>
                  <Input
                    type="datetime-local"
                    required
                    value={blockStart}
                    onChange={(e) => setBlockStart(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Eindtijd</Label>
                  <Input
                    type="datetime-local"
                    required
                    value={blockEnd}
                    onChange={(e) => setBlockEnd(e.target.value)}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Reden</Label>
                <Input
                  required
                  value={blockReason}
                  onChange={(e) => setBlockReason(e.target.value)}
                />
              </div>
              <Button type="submit" size="sm">
                Tijdslot blokkeren
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Externe agenda&apos;s koppelen &amp; sync-gezondheid</CardTitle>
            <CardDescription>
              Google Calendar / Microsoft 365 (tweerichting) of iCal-import (alleen-lezen). Verouderde koppelingen blokkeren online boekingen automatisch.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleConnectIcal} className="space-y-3">
              <div className="space-y-1">
                <Label>Suite</Label>
                <select
                  value={icalSuiteId}
                  onChange={(e) => setIcalSuiteId(e.target.value)}
                  className="h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-3 text-sm"
                >
                  {data?.suites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.locationName} — {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm" variant="outline">
                  <a href={`/api/v1/partner/calendars/oauth/google/start?suiteId=${encodeURIComponent(icalSuiteId)}`}>
                    Koppel Google Calendar
                  </a>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <a href={`/api/v1/partner/calendars/oauth/microsoft/start?suiteId=${encodeURIComponent(icalSuiteId)}`}>
                    Koppel Microsoft 365
                  </a>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => icalSuiteId && handleRotateOutboundIcal(icalSuiteId)}
                >
                  Genereer uitgaande iCal-feed
                </Button>
              </div>
              {outboundUrl ? (
                <div className="rounded-md border border-bronze/40 bg-bronze-soft/50 p-2.5 text-xs">
                  <p className="font-medium text-charcoal">Uitgaande iCal-URL (eenmalig zichtbaar):</p>
                  <code className="mt-1 block break-all text-[11px]">{outboundUrl}</code>
                </div>
              ) : null}
              <div className="flex gap-2">
                <Input
                  value={icalUrl}
                  onChange={(e) => setIcalUrl(e.target.value)}
                  placeholder="https://.../agenda.ics (alleen-lezen import)"
                />
                <Button type="submit" size="sm">
                  Koppel iCal
                </Button>
              </div>
            </form>

            <div className="space-y-2 border-t border-border pt-3 text-xs">
              {data?.suites.flatMap((s) =>
                s.connections.map((c) => (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface/50 p-2.5"
                  >
                    <div>
                      <p className="font-medium text-charcoal">
                        {s.name} · {c.provider} ({c.accessMode === "READ_ONLY" ? "Alleen-lezen" : "Tweerichting"})
                      </p>
                      <p className="text-[11px] text-ink-muted">
                        Laatste sync: {c.lastSyncedAt ? formatAmsterdamDateTime(new Date(c.lastSyncedAt)) : "Nooit"}
                        {c.lastErrorMessage ? ` · Fout: ${c.lastErrorMessage}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={c.displaySyncedBadge ? "sage" : "terracotta"}>
                        {c.displaySyncedBadge ? "Gesynchroniseerd" : c.healthStatus}
                      </Badge>
                      <Button size="sm" variant="outline" onClick={() => handleTriggerSync(c.id)}>
                        Sync nu
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => handleDisconnect(c.id)}>
                        Ontkoppel
                      </Button>
                    </div>
                  </div>
                )),
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
