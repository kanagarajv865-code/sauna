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
import { formatEuroCents } from "@privesauna/shared";
import { FACILITY_OPTIONS } from "@/lib/storefront-shared";

const DAY_LABELS: Record<number, string> = {
  1: "Maandag",
  2: "Dinsdag",
  3: "Woensdag",
  4: "Donderdag",
  5: "Vrijdag",
  6: "Zaterdag",
  7: "Zondag",
};

interface SuiteItem {
  id: string;
  name: string;
  description: string | null;
  status: "DRAFT" | "ACTIVE" | "MAINTENANCE" | "ARCHIVED";
  minGuests: number;
  maxGuests: number;
  includedGuests: number;
  basePriceCents: number;
  extraGuestPriceCents: number;
  cleaningBufferMins: number;
  prepBufferMins: number;
  minLeadTimeMins: number;
  durationOptions: Array<{
    durationMins: number;
    priceCents: number;
    includedGuests: number;
    extraGuestPriceCents: number;
    isActive: boolean;
  }>;
  weeklySchedules: Array<{
    dayOfWeek: number;
    openLocalTime: string;
    closeLocalTime: string;
    isClosed: boolean;
  }>;
  availabilityOverrides: Array<{
    id: string;
    localDate: string;
    isClosed: boolean;
    openLocalTime: string | null;
    closeLocalTime: string | null;
    reason: string | null;
  }>;
}

interface AddonItem {
  id: string;
  suiteId: string | null;
  name: string;
  description: string | null;
  priceCents: number;
  pricingUnit: "PER_BOOKING" | "PER_GUEST";
  category: "ROMANTIC" | "MASSAGE" | "FOOD_DRINK" | "LINENS" | "OTHER";
  isActive: boolean;
}

interface LocationItem {
  id: string;
  slug: string;
  name: string;
  status: string;
  addressLine1: string;
  postcode: string;
  city: string;
  province: string | null;
  summary: string | null;
  description: string | null;
  directions: string | null;
  coverImageUrl: string | null;
  facilities: string[];
  cancellationPolicyType: "FLEXIBLE" | "MODERATE" | "STRICT";
  depositBps: number;
  suites: SuiteItem[];
  addonExtras: AddonItem[];
}

export function PartnerLocationsClient() {
  const [partnerOrgId, setPartnerOrgId] = React.useState<string>("");
  const [locations, setLocations] = React.useState<LocationItem[]>([]);
  const [selectedLocId, setSelectedLocId] = React.useState<string>("");
  const [loading, setLoading] = React.useState(true);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // New suite form
  const [newSuiteName, setNewSuiteName] = React.useState("");
  const [newSuitePriceEur, setNewSuitePriceEur] = React.useState("129");
  const [newSuiteMaxGuests, setNewSuiteMaxGuests] = React.useState("4");
  const [newSuiteBuffer, setNewSuiteBuffer] = React.useState("30");

  // New addon form
  const [addonName, setAddonName] = React.useState("");
  const [addonPriceEur, setAddonPriceEur] = React.useState("19");
  const [addonUnit, setAddonUnit] = React.useState<"PER_BOOKING" | "PER_GUEST">("PER_BOOKING");
  const [addonCategory, setAddonCategory] = React.useState<AddonItem["category"]>("ROMANTIC");

  // Override date form per suite
  const [overrideSuiteId, setOverrideSuiteId] = React.useState<string>("");
  const [overrideDate, setOverrideDate] = React.useState<string>("");
  const [overrideClosed, setOverrideClosed] = React.useState<boolean>(true);
  const [overrideReason, setOverrideReason] = React.useState<string>("");

  const loadLocations = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/partner/locations", { cache: "no-store" });
      const json = (await res.json()) as {
        partnerOrgId?: string;
        locations?: LocationItem[];
        error?: { message?: string };
      };
      if (!res.ok) throw new Error(json.error?.message ?? "Locaties laden mislukt.");
      setPartnerOrgId(json.partnerOrgId ?? "");
      const list = json.locations ?? [];
      setLocations(list);
      if (list.length > 0 && !list.some((l) => l.id === selectedLocId)) {
        setSelectedLocId(list[0]!.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fout bij laden.");
    } finally {
      setLoading(false);
    }
  }, [selectedLocId]);

  React.useEffect(() => {
    void loadLocations();
  }, [loadLocations]);

  const activeLocation = locations.find((l) => l.id === selectedLocId) ?? locations[0] ?? null;

  async function patchLocation(locationId: string, payload: Record<string, unknown>, notice: string) {
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/v1/partner/locations/${locationId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Opslaan mislukt.");
      return;
    }
    setMessage(notice);
    await loadLocations();
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!activeLocation || !e.target.files?.[0]) return;
    setError(null);
    setMessage(null);
    const fd = new FormData();
    fd.append("orgId", partnerOrgId);
    fd.append("file", e.target.files[0]);
    const res = await fetch("/api/v1/partner/uploads", { method: "POST", body: fd });
    const json = (await res.json()) as { url?: string; error?: { message?: string } };
    if (!res.ok || !json.url) {
      setError(json.error?.message ?? "Foto uploaden mislukt.");
      return;
    }
    await patchLocation(
      activeLocation.id,
      { coverImageUrl: json.url },
      "Omslagfoto geüpload en opgeslagen.",
    );
  }

  async function handleCreateSuite(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLocation) return;
    setError(null);
    setMessage(null);
    const priceCents = Math.round(Number(newSuitePriceEur) * 100);
    const res = await fetch(`/api/v1/partner/locations/${activeLocation.id}/suites`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: newSuiteName,
        basePriceCents: priceCents,
        maxGuests: Number(newSuiteMaxGuests),
        cleaningBufferMins: Number(newSuiteBuffer),
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Suite aanmaken mislukt.");
      return;
    }
    setNewSuiteName("");
    setMessage("Nieuwe suite toegevoegd met standaard openingstijden en duurprijzen.");
    await loadLocations();
  }

  async function handleUpdateSuite(suiteId: string, payload: Record<string, unknown>, notice: string) {
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/v1/partner/suites/${suiteId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Suite bijwerken mislukt.");
      return;
    }
    setMessage(notice);
    await loadLocations();
  }

  async function handleCreateAddon(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLocation) return;
    setError(null);
    setMessage(null);
    const res = await fetch(`/api/v1/partner/locations/${activeLocation.id}/addons`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: addonName,
        priceCents: Math.round(Number(addonPriceEur) * 100),
        pricingUnit: addonUnit,
        category: addonCategory,
      }),
    });
    const json = (await res.json()) as { error?: { message?: string } };
    if (!res.ok) {
      setError(json.error?.message ?? "Extra aanmaken mislukt.");
      return;
    }
    setAddonName("");
    setMessage("Nieuwe extra toegevoegd.");
    await loadLocations();
  }

  async function handleDeleteAddon(addonId: string) {
    const res = await fetch(`/api/v1/partner/addons/${addonId}`, { method: "DELETE" });
    if (res.ok) {
      setMessage("Extra verwijderd.");
      await loadLocations();
    }
  }

  if (loading) {
    return <p className="text-sm text-ink-muted">Locaties en suites laden...</p>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-serif text-3xl text-charcoal">Locaties, Suites &amp; Extra&apos;s</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Beheer locatieprofielen, foto&apos;s, faciliteiten, schoonmaakbuffers, openingstijden, feestdagen en add-on extra&apos;s.
          </p>
        </div>
        {locations.length > 1 ? (
          <select
            value={activeLocation?.id ?? ""}
            onChange={(e) => setSelectedLocId(e.target.value)}
            className="h-10 rounded-md border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal"
          >
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} ({l.city}) — {l.status}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {message ? (
        <div className="rounded-lg border border-sage/40 bg-sage-soft px-4 py-3 text-sm text-sage">
          {message}
        </div>
      ) : null}
      {error ? (
        <div className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-4 py-3 text-sm text-terracotta">
          {error}
        </div>
      ) : null}

      {!activeLocation ? (
        <Card>
          <CardContent className="p-6 text-sm text-ink-muted">
            Nog geen locaties gevonden. Gebruik &ldquo;Partner aanmelden&rdquo; om een eerste locatie aan te maken.
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-2xl">{activeLocation.name}</CardTitle>
                  <Badge tone={activeLocation.status === "ACTIVE" ? "sage" : "bronze"}>
                    {activeLocation.status}
                  </Badge>
                </div>
                <CardDescription>
                  {activeLocation.addressLine1}, {activeLocation.postcode} {activeLocation.city} · /{activeLocation.slug}
                </CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeLocation.status === "DRAFT" ? (
                  <Button
                    size="sm"
                    onClick={() =>
                      patchLocation(
                        activeLocation.id,
                        { status: "PENDING_APPROVAL" },
                        "Locatie ingediend voor goedkeuring door EigenSauna.",
                      )
                    }
                  >
                    Indienen voor goedkeuring
                  </Button>
                ) : null}
                {activeLocation.status === "ACTIVE" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      patchLocation(activeLocation.id, { status: "PAUSED" }, "Locatie gepauzeerd.")
                    }
                  >
                    Locatie pauzeren
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Annuleringsbeleid</Label>
                  <select
                    value={activeLocation.cancellationPolicyType}
                    onChange={(e) =>
                      patchLocation(
                        activeLocation.id,
                        { cancellationPolicyType: e.target.value },
                        "Annuleringsbeleid bijgewerkt.",
                      )
                    }
                    className="h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal"
                  >
                    <option value="FLEXIBLE">Flexibel (48u gratis)</option>
                    <option value="MODERATE">Gemiddeld (72u gratis)</option>
                    <option value="STRICT">Strikt (7 dagen gratis)</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label>Aanbetalingspercentage</Label>
                  <select
                    value={String(activeLocation.depositBps)}
                    onChange={(e) =>
                      patchLocation(
                        activeLocation.id,
                        { depositBps: Number(e.target.value) },
                        "Aanbetaling bijgewerkt.",
                      )
                    }
                    className="h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal"
                  >
                    <option value="0">100% direct betalen (geen aanbetaling)</option>
                    <option value="2500">25% aanbetaling</option>
                    <option value="5000">50% aanbetaling</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Omslagfoto (lokale upload, JPG/PNG/WebP max 5 MB)</Label>
                <div className="flex flex-wrap items-center gap-4">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoUpload}
                    className="text-xs text-charcoal-soft"
                  />
                  {activeLocation.coverImageUrl ? (
                    <span className="text-xs text-ink-muted">
                      Huidig: {activeLocation.coverImageUrl}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Faciliteiten (zichtbaar in zoekfilters)</Label>
                <div className="flex flex-wrap gap-2">
                  {FACILITY_OPTIONS.map((fac) => {
                    const active = activeLocation.facilities.includes(fac.slug);
                    return (
                      <button
                        key={fac.slug}
                        type="button"
                        onClick={() => {
                          const next = active
                            ? activeLocation.facilities.filter((f) => f !== fac.slug)
                            : [...activeLocation.facilities, fac.slug];
                          void patchLocation(
                            activeLocation.id,
                            { facilities: next },
                            "Faciliteiten bijgewerkt.",
                          );
                        }}
                        className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                          active
                            ? "border-charcoal bg-charcoal text-surface-elevated"
                            : "border-border-strong bg-canvas text-charcoal-soft hover:border-bronze"
                        }`}
                      >
                        {fac.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Suites, buffers &amp; openingstijden</CardTitle>
              <CardDescription>
                Elke suite heeft eigen capaciteit, duurprijzen, schoonmaakbuffer en dagelijkse openingstijden.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {activeLocation.suites.map((suite) => (
                <div
                  key={suite.id}
                  className="space-y-4 rounded-xl border border-border bg-surface/50 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-medium text-charcoal">{suite.name}</h3>
                      <p className="text-xs text-ink-muted">
                        Basis {formatEuroCents(suite.basePriceCents)} · max {suite.maxGuests} gasten ·{" "}
                        {suite.cleaningBufferMins} min schoonmaakbuffer
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={suite.status}
                        onChange={(e) =>
                          handleUpdateSuite(
                            suite.id,
                            { status: e.target.value },
                            `Status van ${suite.name} gewijzigd.`,
                          )
                        }
                        className="h-8 rounded-md border border-border-strong bg-surface-elevated px-2.5 text-xs"
                      >
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="MAINTENANCE">MAINTENANCE</option>
                        <option value="DRAFT">DRAFT</option>
                        <option value="ARCHIVED">ARCHIVED</option>
                      </select>
                      <select
                        value={String(suite.cleaningBufferMins)}
                        onChange={(e) =>
                          handleUpdateSuite(
                            suite.id,
                            { cleaningBufferMins: Number(e.target.value) },
                            `Schoonmaakbuffer van ${suite.name} opgeslagen.`,
                          )
                        }
                        className="h-8 rounded-md border border-border-strong bg-surface-elevated px-2.5 text-xs"
                      >
                        <option value="15">Buffer: 15 min</option>
                        <option value="30">Buffer: 30 min</option>
                        <option value="45">Buffer: 45 min</option>
                        <option value="60">Buffer: 60 min</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-2 text-xs sm:grid-cols-3 lg:grid-cols-7">
                    {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                      const row = suite.weeklySchedules.find((s) => s.dayOfWeek === day);
                      return (
                        <div
                          key={day}
                          className="rounded-md border border-border bg-surface-elevated p-2"
                        >
                          <p className="font-medium text-charcoal">{DAY_LABELS[day]}</p>
                          <p className="mt-0.5 text-ink-muted">
                            {row?.isClosed
                              ? "Gesloten"
                              : `${row?.openLocalTime ?? "09:00"}–${row?.closeLocalTime ?? "23:00"}`}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap gap-2 text-xs">
                    {suite.durationOptions.map((opt) => (
                      <Badge key={opt.durationMins} tone="sand">
                        {opt.durationMins / 60} uur: {formatEuroCents(opt.priceCents)} (incl.{" "}
                        {opt.includedGuests} pers.)
                      </Badge>
                    ))}
                  </div>

                  {suite.availabilityOverrides.length > 0 ? (
                    <div className="space-y-1 text-xs">
                      <p className="font-medium text-charcoal">Afwijkende dagen / feestdagen:</p>
                      <div className="flex flex-wrap gap-2">
                        {suite.availabilityOverrides.map((ov) => {
                          const dStr = ov.localDate.slice(0, 10);
                          return (
                            <span
                              key={ov.id}
                              className="inline-flex items-center gap-1.5 rounded-full border border-ochre/40 bg-ochre-soft px-2.5 py-0.5 text-charcoal"
                            >
                              {dStr}: {ov.isClosed ? "Gesloten" : `${ov.openLocalTime}–${ov.closeLocalTime}`}
                              {ov.reason ? ` (${ov.reason})` : ""}
                              <button
                                type="button"
                                className="ml-1 text-terracotta hover:underline"
                                onClick={() =>
                                  handleUpdateSuite(
                                    suite.id,
                                    { deleteOverrideDate: dStr },
                                    "Afwijkende dag verwijderd.",
                                  )
                                }
                              >
                                ×
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              ))}

              <form
                onSubmit={handleCreateSuite}
                className="grid gap-3 rounded-xl border border-dashed border-border-strong p-4 sm:grid-cols-5 sm:items-end"
              >
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="ns-name">Nieuwe suite toevoegen</Label>
                  <Input
                    id="ns-name"
                    required
                    value={newSuiteName}
                    onChange={(e) => setNewSuiteName(e.target.value)}
                    placeholder="Bijv. Panorama Suite"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ns-price">Basisprijs (€)</Label>
                  <Input
                    id="ns-price"
                    type="number"
                    min={15}
                    value={newSuitePriceEur}
                    onChange={(e) => setNewSuitePriceEur(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ns-guests">Max gasten</Label>
                  <Input
                    id="ns-guests"
                    type="number"
                    min={1}
                    max={20}
                    value={newSuiteMaxGuests}
                    onChange={(e) => setNewSuiteMaxGuests(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ns-buf">Buffer (min)</Label>
                  <div className="flex gap-2">
                    <Input
                      id="ns-buf"
                      type="number"
                      min={0}
                      max={180}
                      value={newSuiteBuffer}
                      onChange={(e) => setNewSuiteBuffer(e.target.value)}
                    />
                    <Button type="submit" size="sm">
                      Toevoegen
                    </Button>
                  </div>
                </div>
              </form>

              {activeLocation.suites.length > 0 ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const sid = overrideSuiteId || activeLocation.suites[0]!.id;
                    if (!overrideDate) return;
                    void handleUpdateSuite(
                      sid,
                      {
                        upsertOverride: {
                          localDate: overrideDate,
                          isClosed: overrideClosed,
                          reason: overrideReason || "Sluitingsdag",
                        },
                      },
                      "Afwijkende datum opgeslagen.",
                    );
                    setOverrideDate("");
                    setOverrideReason("");
                  }}
                  className="grid gap-3 rounded-xl border border-border bg-surface/40 p-4 sm:grid-cols-4 sm:items-end"
                >
                  <div className="space-y-1">
                    <Label>Feestdag / sluiting voor suite</Label>
                    <select
                      value={overrideSuiteId || activeLocation.suites[0]!.id}
                      onChange={(e) => setOverrideSuiteId(e.target.value)}
                      className="h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-2.5 text-sm"
                    >
                      {activeLocation.suites.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label>Datum</Label>
                    <Input
                      type="date"
                      required
                      value={overrideDate}
                      onChange={(e) => setOverrideDate(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>Reden</Label>
                    <Input
                      value={overrideReason}
                      onChange={(e) => setOverrideReason(e.target.value)}
                      placeholder="Bijv. Eerste Kerstdag"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={overrideClosed}
                        onChange={(e) => setOverrideClosed(e.target.checked)}
                      />
                      Gesloten
                    </label>
                    <Button type="submit" size="sm" variant="outline">
                      Opslaan
                    </Button>
                  </div>
                </form>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Optionele extra&apos;s (add-ons)</CardTitle>
              <CardDescription>
                Worden direct getoond tijdens het kiezen van een tijdslot en automatisch meegerekend in de totaalprijs en BTW.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {activeLocation.addonExtras.length === 0 ? (
                <p className="text-sm text-ink-muted">Nog geen extra&apos;s toegevoegd.</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {activeLocation.addonExtras.map((addon) => (
                    <div
                      key={addon.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface/50 px-3.5 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium text-charcoal">{addon.name}</p>
                        <p className="text-xs text-ink-muted">
                          {formatEuroCents(addon.priceCents)} ·{" "}
                          {addon.pricingUnit === "PER_GUEST" ? "per gast" : "per boeking"} ·{" "}
                          {addon.category}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDeleteAddon(addon.id)}
                      >
                        Verwijder
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={handleCreateAddon}
                className="grid gap-3 border-t border-border pt-4 sm:grid-cols-5 sm:items-end"
              >
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="ad-name">Naam extra</Label>
                  <Input
                    id="ad-name"
                    required
                    value={addonName}
                    onChange={(e) => setAddonName(e.target.value)}
                    placeholder="Bijv. Rozenblaadjes & kaarsen"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ad-price">Prijs (€)</Label>
                  <Input
                    id="ad-price"
                    type="number"
                    min={0}
                    step="0.5"
                    value={addonPriceEur}
                    onChange={(e) => setAddonPriceEur(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Eenheid</Label>
                  <select
                    value={addonUnit}
                    onChange={(e) => setAddonUnit(e.target.value as "PER_BOOKING" | "PER_GUEST")}
                    className="h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-2.5 text-sm"
                  >
                    <option value="PER_BOOKING">Per boeking</option>
                    <option value="PER_GUEST">Per gast</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <select
                    value={addonCategory}
                    onChange={(e) => setAddonCategory(e.target.value as AddonItem["category"])}
                    className="h-10 flex-1 rounded-md border border-border-strong bg-surface-elevated px-2 text-xs"
                  >
                    <option value="ROMANTIC">Romantisch</option>
                    <option value="LINENS">Linnen</option>
                    <option value="FOOD_DRINK">Eten &amp; drinken</option>
                    <option value="MASSAGE">Massage</option>
                    <option value="OTHER">Overig</option>
                  </select>
                  <Button type="submit" size="sm">
                    +
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
