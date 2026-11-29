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
import { Link } from "@/i18n/navigation";
import { FACILITY_OPTIONS } from "@/lib/storefront-shared";
import { VenueVisual } from "@/components/storefront/venue-visual";
import {
  formatDutchDuration,
  formatDutchShortDate,
  getAddonCategoryLabel,
  getCancellationPolicyLabel,
  getLocationStatusMeta,
  getSuiteStatusMeta,
} from "@/lib/partner-format";
import {
  PartnerAccessCard,
  PartnerAlert,
  PartnerPageHeader,
  PartnerSkeletonGrid,
} from "./partner-ui";

const DAY_LABELS: Record<number, { short: string; full: string }> = {
  1: { short: "Ma", full: "Maandag" },
  2: { short: "Di", full: "Dinsdag" },
  3: { short: "Wo", full: "Woensdag" },
  4: { short: "Do", full: "Donderdag" },
  5: { short: "Vr", full: "Vrijdag" },
  6: { short: "Za", full: "Zaterdag" },
  7: { short: "Zo", full: "Zondag" },
};

const BUFFER_PRESETS = [0, 15, 30, 45, 60];

interface SuiteDurationOption {
  durationMins: number;
  priceCents: number;
  includedGuests: number;
  extraGuestPriceCents: number;
  isActive: boolean;
}

interface SuiteWeeklySchedule {
  dayOfWeek: number;
  openLocalTime: string;
  closeLocalTime: string;
  isClosed: boolean;
}

interface SuiteItem {
  id: string;
  name: string;
  description: string | null;
  coverImageUrl?: string | null;
  status: "DRAFT" | "ACTIVE" | "MAINTENANCE" | "ARCHIVED";
  minGuests: number;
  maxGuests: number;
  includedGuests: number;
  basePriceCents: number;
  extraGuestPriceCents: number;
  cleaningBufferMins: number;
  prepBufferMins: number;
  minLeadTimeMins: number;
  durationOptions: SuiteDurationOption[];
  weeklySchedules: SuiteWeeklySchedule[];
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

interface SuiteDraft {
  name: string;
  description: string;
  basePriceEur: string;
  extraGuestPriceEur: string;
  minGuests: string;
  maxGuests: string;
  includedGuests: string;
  cleaningBufferMins: string;
  prepBufferMins: string;
  minLeadTimeMins: string;
  durationOptions: Array<{
    durationMins: number;
    priceEur: string;
    includedGuests: number;
    extraGuestPriceCents: number;
    isActive: boolean;
  }>;
  weeklySchedules: SuiteWeeklySchedule[];
}

function buildSuiteDraft(suite: SuiteItem): SuiteDraft {
  const fullWeek: SuiteWeeklySchedule[] = [1, 2, 3, 4, 5, 6, 7].map((day) => {
    const existing = suite.weeklySchedules.find((s) => s.dayOfWeek === day);
    return {
      dayOfWeek: day,
      openLocalTime: existing?.openLocalTime ?? "09:00",
      closeLocalTime: existing?.closeLocalTime ?? "23:00",
      isClosed: existing?.isClosed ?? false,
    };
  });

  return {
    name: suite.name,
    description: suite.description ?? "",
    basePriceEur: (suite.basePriceCents / 100).toFixed(2).replace(/\.00$/, ""),
    extraGuestPriceEur: (suite.extraGuestPriceCents / 100).toFixed(2).replace(/\.00$/, ""),
    minGuests: String(suite.minGuests),
    maxGuests: String(suite.maxGuests),
    includedGuests: String(suite.includedGuests),
    cleaningBufferMins: String(suite.cleaningBufferMins),
    prepBufferMins: String(suite.prepBufferMins),
    minLeadTimeMins: String(suite.minLeadTimeMins),
    durationOptions: suite.durationOptions.map((opt) => ({
      durationMins: opt.durationMins,
      priceEur: (opt.priceCents / 100).toFixed(2).replace(/\.00$/, ""),
      includedGuests: opt.includedGuests,
      extraGuestPriceCents: opt.extraGuestPriceCents,
      isActive: opt.isActive,
    })),
    weeklySchedules: fullWeek,
  };
}

export function PartnerLocationsClient() {
  const [partnerOrgId, setPartnerOrgId] = React.useState<string>("");
  const [locations, setLocations] = React.useState<LocationItem[]>([]);
  const [selectedLocId, setSelectedLocId] = React.useState<string>("");
  const [loading, setLoading] = React.useState(true);
  const [accessDenied, setAccessDenied] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [uploadingTarget, setUploadingTarget] = React.useState<string | null>(null);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const isMountedRef = React.useRef(true);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Location editorial profile editor
  const [editingProfile, setEditingProfile] = React.useState(false);
  const [profileSummary, setProfileSummary] = React.useState("");
  const [profileDescription, setProfileDescription] = React.useState("");
  const [profileDirections, setProfileDirections] = React.useState("");

  // Suite inline editor
  const [editingSuiteId, setEditingSuiteId] = React.useState<string | null>(null);
  const [suiteDraft, setSuiteDraft] = React.useState<SuiteDraft | null>(null);

  // New suite form
  const [showNewSuiteForm, setShowNewSuiteForm] = React.useState(false);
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
  const [overrideOpenTime, setOverrideOpenTime] = React.useState<string>("10:00");
  const [overrideCloseTime, setOverrideCloseTime] = React.useState<string>("18:00");
  const [overrideReason, setOverrideReason] = React.useState<string>("");

  const loadLocations = React.useCallback(async () => {
    setError(null);
    setAccessDenied(null);
    try {
      const res = await fetch("/api/v1/partner/locations", { cache: "no-store" });
      const json = (await res.json()) as {
        partnerOrgId?: string;
        locations?: LocationItem[];
        error?: { message?: string };
      };
      if (!isMountedRef.current) return;
      if (res.status === 401 || res.status === 403) {
        setAccessDenied(json.error?.message ?? "Log in met een partneraccount om je locaties te beheren.");
        return;
      }
      if (!res.ok) throw new Error(json.error?.message ?? "Locaties laden mislukt.");
      setPartnerOrgId(json.partnerOrgId ?? "");
      const list = json.locations ?? [];
      setLocations(list);
      setSelectedLocId((prev) =>
        prev && list.some((l) => l.id === prev) ? prev : (list[0]?.id ?? ""),
      );
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(err instanceof Error ? err.message : "Fout bij laden.");
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  React.useEffect(() => {
    void loadLocations();
  }, [loadLocations]);

  const activeLocation = locations.find((l) => l.id === selectedLocId) ?? locations[0] ?? null;
  const effectiveOverrideSuiteId =
    activeLocation && activeLocation.suites.some((s) => s.id === overrideSuiteId)
      ? overrideSuiteId
      : (activeLocation?.suites[0]?.id ?? "");

  React.useEffect(() => {
    if (!activeLocation) return;
    setProfileSummary(activeLocation.summary ?? "");
    setProfileDescription(activeLocation.description ?? "");
    setProfileDirections(activeLocation.directions ?? "");
    setOverrideSuiteId((prev) =>
      activeLocation.suites.some((s) => s.id === prev) ? prev : (activeLocation.suites[0]?.id ?? ""),
    );
    setEditingSuiteId(null);
    setSuiteDraft(null);
    setEditingProfile(false);
  }, [activeLocation?.id]);

  async function patchLocation(
    locationId: string,
    payload: Record<string, unknown>,
    notice: string,
  ) {
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/partner/locations/${locationId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Opslaan mislukt.");
        return false;
      }
      setMessage(notice);
      await loadLocations();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Opslaan mislukt.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveLocationProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLocation) return;
    const ok = await patchLocation(
      activeLocation.id,
      {
        summary: profileSummary.trim() || null,
        description: profileDescription.trim() || null,
        directions: profileDirections.trim() || null,
      },
      "Locatieprofiel en routebeschrijving opgeslagen.",
    );
    if (ok) setEditingProfile(false);
  }

  async function uploadPartnerPhoto(file: File): Promise<string | null> {
    const fd = new FormData();
    if (partnerOrgId) {
      fd.append("orgId", partnerOrgId);
    }
    fd.append("file", file);
    const res = await fetch("/api/v1/partner/uploads", { method: "POST", body: fd });
    const json = (await res.json()) as { url?: string; error?: { message?: string } };
    if (!res.ok || !json.url) {
      setError(json.error?.message ?? "Foto uploaden mislukt.");
      return null;
    }
    return json.url;
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!activeLocation || !e.target.files?.[0]) return;
    setError(null);
    setMessage(null);
    setUploadingTarget(`location:${activeLocation.id}`);
    try {
      const uploadedUrl = await uploadPartnerPhoto(e.target.files[0]);
      if (!uploadedUrl) return;
      await patchLocation(
        activeLocation.id,
        { coverImageUrl: uploadedUrl },
        "Omslagfoto geüpload en direct bijgewerkt op je locatiepagina.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto uploaden mislukt.");
    } finally {
      setUploadingTarget(null);
      e.target.value = "";
    }
  }

  async function handleSuitePhotoUpload(
    suiteId: string,
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    if (!e.target.files?.[0]) return;
    setError(null);
    setMessage(null);
    setUploadingTarget(`suite:${suiteId}`);
    try {
      const uploadedUrl = await uploadPartnerPhoto(e.target.files[0]);
      if (!uploadedUrl) return;
      await handleUpdateSuite(
        suiteId,
        { coverImageUrl: uploadedUrl },
        "Suitefoto geüpload en opgeslagen.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Suitefoto uploaden mislukt.");
    } finally {
      setUploadingTarget(null);
      e.target.value = "";
    }
  }

  async function handleCreateSuite(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLocation) return;
    setError(null);
    setMessage(null);
    const priceCents = Math.round(Number(newSuitePriceEur) * 100);
    if (!Number.isFinite(priceCents) || priceCents < 1000 || priceCents > 500_000) {
      setError("Voer een geldige basisprijs in (tussen €10 en €5.000).");
      return;
    }
    const maxGuests = Number(newSuiteMaxGuests);
    const cleaningBufferMins = Number(newSuiteBuffer);
    if (!Number.isInteger(maxGuests) || maxGuests < 1 || maxGuests > 24) {
      setError("Maximum aantal gasten moet een heel getal tussen 1 en 24 zijn.");
      return;
    }
    if (!Number.isInteger(cleaningBufferMins) || cleaningBufferMins < 0 || cleaningBufferMins > 180) {
      setError("Schoonmaakbuffer moet tussen 0 en 180 minuten liggen.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/partner/locations/${activeLocation.id}/suites`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: newSuiteName,
          basePriceCents: priceCents,
          maxGuests,
          cleaningBufferMins,
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Suite aanmaken mislukt.");
        return;
      }
      setNewSuiteName("");
      setShowNewSuiteForm(false);
      setMessage("Nieuwe suite toegevoegd met standaard openingstijden en duurprijzen.");
      await loadLocations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Suite aanmaken mislukt.");
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateSuite(
    suiteId: string,
    payload: Record<string, unknown>,
    notice: string,
  ) {
    setError(null);
    setMessage(null);
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/partner/suites/${suiteId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Suite bijwerken mislukt.");
        return false;
      }
      if (suiteId === editingSuiteId && typeof payload.cleaningBufferMins === "number") {
        const syncedBuffer = String(payload.cleaningBufferMins);
        setSuiteDraft((prev) => (prev ? { ...prev, cleaningBufferMins: syncedBuffer } : prev));
      }
      setMessage(notice);
      await loadLocations();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Suite bijwerken mislukt.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSuiteDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSuiteId || !suiteDraft) return;
    setError(null);

    const trimmedName = suiteDraft.name.trim();
    if (trimmedName.length < 2) {
      setError("Voer een geldige suitenaam in (minimaal 2 tekens).");
      return;
    }

    const basePriceEur = Number(suiteDraft.basePriceEur);
    const extraGuestPriceEur = Number(suiteDraft.extraGuestPriceEur);
    const basePriceCents = Math.round(basePriceEur * 100);
    const extraGuestPriceCents = Math.round(extraGuestPriceEur * 100);
    if (!Number.isFinite(basePriceEur) || !Number.isFinite(basePriceCents) || basePriceCents < 1000 || basePriceCents > 500_000) {
      setError("Basisprijs moet een geldig bedrag tussen €10 en €5.000 zijn.");
      return;
    }
    if (
      !Number.isFinite(extraGuestPriceEur) ||
      !Number.isFinite(extraGuestPriceCents) ||
      extraGuestPriceCents < 0 ||
      extraGuestPriceCents > 100_000
    ) {
      setError("Toeslag per extra gast moet een geldig bedrag tussen €0 en €1.000 zijn.");
      return;
    }

    const minGuests = Number(suiteDraft.minGuests);
    const maxGuests = Number(suiteDraft.maxGuests);
    const includedGuests = Number(suiteDraft.includedGuests);
    if (
      !Number.isInteger(minGuests) ||
      !Number.isInteger(maxGuests) ||
      !Number.isInteger(includedGuests) ||
      minGuests < 1 ||
      maxGuests > 24 ||
      includedGuests < 1
    ) {
      setError("Gastaantallen moeten gehele getallen tussen 1 en 24 zijn.");
      return;
    }
    if (minGuests > maxGuests) {
      setError("Minimum aantal gasten mag niet hoger zijn dan het maximum.");
      return;
    }
    if (includedGuests < minGuests || includedGuests > maxGuests) {
      setError("Inbegrepen aantal gasten moet tussen het minimum en maximum aantal gasten liggen.");
      return;
    }

    const cleaningBufferMins = Number(suiteDraft.cleaningBufferMins);
    const prepBufferMins = Number(suiteDraft.prepBufferMins);
    const minLeadTimeMins = Number(suiteDraft.minLeadTimeMins);
    if (!Number.isInteger(cleaningBufferMins) || cleaningBufferMins < 0 || cleaningBufferMins > 180) {
      setError("Schoonmaakbuffer moet een heel getal tussen 0 en 180 minuten zijn.");
      return;
    }
    if (!Number.isInteger(prepBufferMins) || prepBufferMins < 0 || prepBufferMins > 120) {
      setError("Voorbereidingstijd moet een heel getal tussen 0 en 120 minuten zijn.");
      return;
    }
    if (!Number.isInteger(minLeadTimeMins) || minLeadTimeMins < 0 || minLeadTimeMins > 10080) {
      setError("Minimale aanlooptijd moet een heel getal tussen 0 en 10.080 minuten zijn.");
      return;
    }

    const validatedDurationOptions: Array<{
      durationMins: number;
      priceCents: number;
      includedGuests: number;
      extraGuestPriceCents: number;
      isActive: boolean;
    }> = [];

    for (const opt of suiteDraft.durationOptions) {
      const optEur = Number(opt.priceEur);
      const optPriceCents = Math.round(optEur * 100);
      if (!Number.isFinite(optEur) || !Number.isFinite(optPriceCents) || optPriceCents < 1000 || optPriceCents > 500_000) {
        setError(
          `Prijs voor ${formatDutchDuration(opt.durationMins)} moet een geldig bedrag tussen €10 en €5.000 zijn.`,
        );
        return;
      }
      validatedDurationOptions.push({
        durationMins: opt.durationMins,
        priceCents: optPriceCents,
        includedGuests: opt.includedGuests,
        extraGuestPriceCents: opt.extraGuestPriceCents,
        isActive: opt.isActive,
      });
    }

    const ok = await handleUpdateSuite(
      editingSuiteId,
      {
        name: trimmedName,
        description: suiteDraft.description.trim() || null,
        basePriceCents,
        extraGuestPriceCents,
        minGuests,
        maxGuests,
        includedGuests,
        cleaningBufferMins,
        prepBufferMins,
        minLeadTimeMins,
        durationOptions: validatedDurationOptions,
        weeklySchedules: suiteDraft.weeklySchedules,
      },
      `Instellingen, tarieven en openingstijden van ${trimmedName} opgeslagen.`,
    );
    if (ok) {
      setEditingSuiteId(null);
      setSuiteDraft(null);
    }
  }

  async function handleCreateAddon(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLocation) return;
    setError(null);
    setMessage(null);
    const addonPriceCents = Math.round(Number(addonPriceEur) * 100);
    if (!Number.isFinite(addonPriceCents) || addonPriceCents < 0 || addonPriceCents > 200_000) {
      setError("Voer een geldige prijs voor de extra in (tussen €0 en €2.000).");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/partner/locations/${activeLocation.id}/addons`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: addonName,
          priceCents: addonPriceCents,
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
      setMessage("Nieuwe extra toegevoegd aan het boekingsproces.");
      await loadLocations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extra aanmaken mislukt.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleAddon(addon: AddonItem) {
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/partner/addons/${addon.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isActive: !addon.isActive }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Extra bijwerken mislukt.");
        return;
      }
      setMessage(
        !addon.isActive
          ? `"${addon.name}" is weer zichtbaar voor gasten.`
          : `"${addon.name}" tijdelijk verborgen in de checkout.`,
      );
      await loadLocations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extra bijwerken mislukt.");
    }
  }

  async function handleDeleteAddon(addon: AddonItem) {
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/partner/addons/${addon.id}`, { method: "DELETE" });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setError(json.error?.message ?? "Extra verwijderen mislukt.");
        return;
      }
      setMessage(`"${addon.name}" verwijderd.`);
      await loadLocations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Extra verwijderen mislukt.");
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <PartnerPageHeader
          kicker="Locaties & suites"
          title="Locaties, Suites & Extra's"
          subtitle="Beheer locatieprofielen, suites, openingstijden, schoonmaakbuffers en arrangementen."
        />
        <PartnerSkeletonGrid cards={3} />
      </div>
    );
  }

  if (accessDenied) {
    return <PartnerAccessCard message={accessDenied} />;
  }

  const locationStatus = activeLocation ? getLocationStatusMeta(activeLocation.status) : null;

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <PartnerPageHeader
        kicker="Locatie- & suitebeheer"
        title="Locaties, Suites & Extra's"
        subtitle="Stel presentatie, annuleringsbeleid, schoonmaakbuffers, wekelijkse openingstijden en bijboekbare extra's op suite-niveau in."
        actions={
          <Button asChild size="sm" variant="outline">
            <Link href="/partner/kalender">Naar Multi-Suite Kalender</Link>
          </Button>
        }
      />

      {locations.length > 1 ? (
        <nav
          aria-label="Locaties"
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface/60 p-2"
        >
          {locations.map((loc) => {
            const active = loc.id === activeLocation?.id;
            const meta = getLocationStatusMeta(loc.status);
            return (
              <button
                key={loc.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedLocId(loc.id)}
                className={`flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-left text-sm transition-all ${
                  active
                    ? "bg-charcoal text-canvas shadow-sm"
                    : "text-charcoal-soft hover:bg-surface-elevated hover:text-charcoal"
                }`}
              >
                <span className="font-medium">{loc.name}</span>
                <span className={`text-xs ${active ? "text-canvas/70" : "text-ink-muted"}`}>
                  {loc.city}
                </span>
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    meta.tone === "sage"
                      ? "bg-sage"
                      : meta.tone === "ochre"
                        ? "bg-ochre"
                        : "bg-bronze"
                  }`}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </nav>
      ) : null}

      {message ? (
        <PartnerAlert tone="sage" message={message} onDismiss={() => setMessage(null)} />
      ) : null}
      {error ? (
        <PartnerAlert tone="terracotta" message={error} onDismiss={() => setError(null)} />
      ) : null}

      {!activeLocation ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
            <p className="font-serif text-xl text-charcoal">Nog geen locaties gevonden</p>
            <p className="max-w-md text-sm text-ink-muted">
              Registreer je eerste privésauna via de zelfservice aanmelding om suites en
              openingstijden in te richten.
            </p>
            <Button asChild className="mt-2">
              <Link href="/partner/onboarding">Eerste locatie aanmelden</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="grid md:grid-cols-[280px_1fr]">
              <div className="relative border-b border-border bg-surface md:border-b-0 md:border-r">
                <VenueVisual
                  slug={activeLocation.slug}
                  label={activeLocation.name}
                  imageUrl={activeLocation.coverImageUrl}
                  className="h-52 w-full md:h-full md:min-h-[240px]"
                />
                <div className="absolute bottom-3 left-3 right-3 flex items-center gap-2">
                  <label
                    htmlFor="location-cover-photo"
                    className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-canvas/30 bg-charcoal/80 px-3 py-2 text-xs font-medium text-canvas backdrop-blur-sm transition-colors hover:bg-charcoal"
                  >
                    <span>
                      {uploadingTarget === `location:${activeLocation.id}`
                        ? "Foto uploaden..."
                        : "Omslagfoto wijzigen"}
                    </span>
                    <input
                      id="location-cover-photo"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingTarget !== null}
                      onChange={handlePhotoUpload}
                      className="sr-only"
                    />
                  </label>
                  {activeLocation.coverImageUrl ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void patchLocation(
                          activeLocation.id,
                          { coverImageUrl: null },
                          "Omslagfoto verwijderd.",
                        )
                      }
                      aria-label={`Omslagfoto van ${activeLocation.name} verwijderen`}
                      className="rounded-lg border border-canvas/30 bg-charcoal/80 px-2.5 py-2 text-xs font-medium text-canvas backdrop-blur-sm transition-colors hover:bg-terracotta disabled:opacity-50"
                    >
                      Verwijder
                    </button>
                  ) : null}
                </div>
              </div>

              <div>
                <CardHeader className="flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle className="text-2xl">{activeLocation.name}</CardTitle>
                      {locationStatus ? (
                        <Badge tone={locationStatus.tone}>{locationStatus.label}</Badge>
                      ) : null}
                    </div>
                    <CardDescription>
                      {activeLocation.addressLine1}, {activeLocation.postcode}{" "}
                      {activeLocation.city}
                      {activeLocation.province ? ` · ${activeLocation.province}` : ""}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {activeLocation.status === "ACTIVE" ? (
                      <Button asChild size="sm" variant="subtle">
                        <Link href={`/sauna/${activeLocation.slug}`}>Publieke pagina →</Link>
                      </Button>
                    ) : null}
                    {activeLocation.status === "DRAFT" ||
                    activeLocation.status === "PAUSED" ||
                    activeLocation.status === "REJECTED" ? (
                      <Button
                        size="sm"
                        disabled={saving}
                        onClick={() =>
                          void patchLocation(
                            activeLocation.id,
                            { status: "PENDING_APPROVAL" },
                            "Locatie ingediend voor goedkeuring door EigenSauna.",
                          )
                        }
                      >
                        {activeLocation.status === "DRAFT"
                          ? "Indienen voor goedkeuring"
                          : "Opnieuw indienen voor goedkeuring"}
                      </Button>
                    ) : null}
                    {activeLocation.status === "ACTIVE" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={saving}
                        onClick={() =>
                          void patchLocation(
                            activeLocation.id,
                            { status: "PAUSED" },
                            "Locatie gepauzeerd. Nieuwe online boekingen zijn tijdelijk stopgezet.",
                          )
                        }
                      >
                        Locatie pauzeren
                      </Button>
                    ) : null}
                  </div>
                </CardHeader>

                <CardContent className="space-y-5 pt-5">
                  {activeLocation.status === "PENDING_APPROVAL" ? (
                    <PartnerAlert
                      tone="ochre"
                      message="Deze locatie wacht op goedkeuring door het EigenSauna-team. Je kunt suites en foto's alvast verder finetunen."
                    />
                  ) : activeLocation.status === "PAUSED" ? (
                    <PartnerAlert
                      tone="bronze"
                      message="Deze locatie is gepauzeerd en niet zichtbaar in de zoekresultaten. Neem contact op met EigenSauna-support om opnieuw live te gaan."
                    />
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="loc-policy">Annuleringsbeleid</Label>
                      <select
                        id="loc-policy"
                        value={activeLocation.cancellationPolicyType}
                        onChange={(e) =>
                          void patchLocation(
                            activeLocation.id,
                            { cancellationPolicyType: e.target.value },
                            "Annuleringsbeleid bijgewerkt.",
                          )
                        }
                        className="h-10 w-full rounded-lg border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                      >
                        <option value="FLEXIBLE">
                          {getCancellationPolicyLabel("FLEXIBLE")}
                        </option>
                        <option value="MODERATE">
                          {getCancellationPolicyLabel("MODERATE")}
                        </option>
                        <option value="STRICT">{getCancellationPolicyLabel("STRICT")}</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="loc-deposit">Aanbetaling bij boeking</Label>
                      <select
                        id="loc-deposit"
                        value={String(activeLocation.depositBps)}
                        onChange={(e) =>
                          void patchLocation(
                            activeLocation.id,
                            { depositBps: Number(e.target.value) },
                            "Aanbetalingspercentage bijgewerkt.",
                          )
                        }
                        className="h-10 w-full rounded-lg border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                      >
                        <option value="0">100% direct betalen (geen aanbetaling)</option>
                        <option value="2500">25% aanbetaling</option>
                        <option value="5000">50% aanbetaling</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <p className="text-sm font-medium text-charcoal">
                      Faciliteiten (zichtbaar in zoekfilters)
                    </p>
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
                                ? "border-charcoal bg-charcoal text-canvas"
                                : "border-border-strong bg-canvas text-charcoal-soft hover:border-bronze"
                            }`}
                          >
                            {active ? "✓ " : ""}
                            {fac.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-border/70 pt-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
                          Locatiebeschrijving &amp; route
                        </p>
                        {!editingProfile ? (
                          <p className="mt-1 text-sm text-charcoal-soft">
                            {activeLocation.summary ||
                              "Nog geen korte introductie ingevuld voor de zoekkaart."}
                          </p>
                        ) : null}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditingProfile((prev) => !prev)}
                      >
                        {editingProfile ? "Sluiten" : "Teksten bewerken"}
                      </Button>
                    </div>

                    {editingProfile ? (
                      <form onSubmit={handleSaveLocationProfile} className="mt-4 space-y-3">
                        <div className="space-y-1">
                          <Label htmlFor="loc-summary">Korte introductie (zoekkaart)</Label>
                          <Input
                            id="loc-summary"
                            maxLength={400}
                            value={profileSummary}
                            onChange={(e) => setProfileSummary(e.target.value)}
                            placeholder="Bijv. Rustige stadsspa met Finse cederhout-sauna en bubbelbad."
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="loc-desc">Uitgebreide beschrijving</Label>
                          <textarea
                            id="loc-desc"
                            rows={3}
                            maxLength={4000}
                            value={profileDescription}
                            onChange={(e) => setProfileDescription(e.target.value)}
                            className="w-full rounded-lg border border-border-strong bg-surface-elevated px-3.5 py-2.5 text-sm text-charcoal placeholder:text-ink-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                            placeholder="Vertel gasten over sfeer, privacy, materiaalgebruik en beleving..."
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="loc-dir">Route &amp; parkeren</Label>
                          <Input
                            id="loc-dir"
                            maxLength={2000}
                            value={profileDirections}
                            onChange={(e) => setProfileDirections(e.target.value)}
                            placeholder="Bijv. Gratis parkeren voor de deur, eigen ingang aan de tuinzijde."
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setEditingProfile(false)}
                          >
                            Annuleren
                          </Button>
                          <Button type="submit" size="sm" disabled={saving}>
                            {saving ? "Opslaan..." : "Profiel opslaan"}
                          </Button>
                        </div>
                      </form>
                    ) : null}
                  </div>
                </CardContent>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader className="flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-xl">
                  Suites, tarieven &amp; openingstijden ({activeLocation.suites.length})
                </CardTitle>
                <CardDescription>
                  Beheer per suite de beschikbaarheid, duurprijzen, schoonmaakbuffer en wekelijkse
                  openingstijden.
                </CardDescription>
              </div>
              <Button
                type="button"
                size="sm"
                variant={showNewSuiteForm ? "outline" : "charcoal"}
                onClick={() => setShowNewSuiteForm((prev) => !prev)}
              >
                {showNewSuiteForm ? "Sluiten" : "+ Nieuwe suite"}
              </Button>
            </CardHeader>

            <CardContent className="space-y-6 pt-6">
              {showNewSuiteForm ? (
                <form
                  onSubmit={handleCreateSuite}
                  className="grid gap-3 rounded-xl border border-bronze/40 bg-bronze-soft/30 p-4 sm:grid-cols-5 sm:items-end"
                >
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="ns-name">Naam nieuwe suite *</Label>
                    <Input
                      id="ns-name"
                      required
                      value={newSuiteName}
                      onChange={(e) => setNewSuiteName(e.target.value)}
                      placeholder="Bijv. Panorama Suite"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ns-price">Basisprijs 2u (€)</Label>
                    <Input
                      id="ns-price"
                      type="number"
                      min={10}
                      step="0.01"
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
                      max={24}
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
                      <Button type="submit" size="sm" disabled={saving}>
                        Aanmaken
                      </Button>
                    </div>
                  </div>
                </form>
              ) : null}

              {activeLocation.suites.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border-strong bg-surface/40 p-8 text-center">
                  <p className="font-serif text-lg text-charcoal">
                    Nog geen suites voor {activeLocation.name}
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    Voeg minstens één suite toe voordat je deze locatie indient voor goedkeuring.
                  </p>
                </div>
              ) : (
                activeLocation.suites.map((suite) => {
                  const statusMeta = getSuiteStatusMeta(suite.status);
                  const isEditing = editingSuiteId === suite.id && suiteDraft !== null;
                  const bufferOptions = Array.from(
                    new Set([...BUFFER_PRESETS, suite.cleaningBufferMins]),
                  ).sort((a, b) => a - b);

                  return (
                    <div
                      key={suite.id}
                      className="space-y-4 rounded-2xl border border-border bg-surface/40 p-5"
                    >
                      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                        <div className="flex items-start gap-3">
                          {suite.coverImageUrl ? (
                            <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg border border-border bg-surface">
                              <img
                                src={suite.coverImageUrl}
                                alt={`Foto ${suite.name}`}
                                className="h-full w-full object-cover"
                              />
                            </div>
                          ) : null}
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-serif text-xl font-medium text-charcoal">
                                {suite.name}
                              </h3>
                              <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                            </div>
                            <p className="type-numeric text-xs text-ink-muted">
                              Vanaf{" "}
                              <span className="font-semibold text-charcoal">
                                {formatEuroCents(suite.basePriceCents)}
                              </span>{" "}
                              · {suite.minGuests}–{suite.maxGuests} gasten (incl.{" "}
                              {suite.includedGuests}, extra{" "}
                              {formatEuroCents(suite.extraGuestPriceCents)}) ·{" "}
                              {suite.cleaningBufferMins} min schoonmaakbuffer
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Status van ${suite.name}`}
                            value={suite.status}
                            onChange={(e) =>
                              void handleUpdateSuite(
                                suite.id,
                                { status: e.target.value },
                                `Status van ${suite.name} gewijzigd naar ${getSuiteStatusMeta(e.target.value).label}.`,
                              )
                            }
                            className="h-9 rounded-lg border border-border-strong bg-surface-elevated px-2.5 text-xs font-medium text-charcoal"
                          >
                            <option value="ACTIVE">Actief</option>
                            <option value="MAINTENANCE">Onderhoud</option>
                            <option value="DRAFT">Concept</option>
                            <option value="ARCHIVED">Gearchiveerd</option>
                          </select>

                          <select
                            aria-label={`Schoonmaakbuffer van ${suite.name}`}
                            value={String(suite.cleaningBufferMins)}
                            onChange={(e) =>
                              void handleUpdateSuite(
                                suite.id,
                                { cleaningBufferMins: Number(e.target.value) },
                                `Schoonmaakbuffer van ${suite.name} opgeslagen (${e.target.value} min).`,
                              )
                            }
                            className="h-9 rounded-lg border border-border-strong bg-surface-elevated px-2.5 text-xs font-medium text-charcoal"
                          >
                            {bufferOptions.map((mins) => (
                              <option key={mins} value={String(mins)}>
                                Buffer: {mins} min
                              </option>
                            ))}
                          </select>

                          <Button
                            type="button"
                            size="sm"
                            variant={isEditing ? "charcoal" : "outline"}
                            onClick={() => {
                              if (isEditing) {
                                setEditingSuiteId(null);
                                setSuiteDraft(null);
                              } else {
                                setEditingSuiteId(suite.id);
                                setSuiteDraft(buildSuiteDraft(suite));
                              }
                            }}
                          >
                            {isEditing ? "Sluiten" : "Bewerken"}
                          </Button>
                        </div>
                      </div>

                      {!isEditing ? (
                        <>
                          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 lg:grid-cols-7">
                            {[1, 2, 3, 4, 5, 6, 7].map((day) => {
                              const row = suite.weeklySchedules.find((s) => s.dayOfWeek === day);
                              const closed = row?.isClosed ?? false;
                              return (
                                <div
                                  key={day}
                                  className={`rounded-lg border px-2.5 py-2 ${
                                    closed
                                      ? "border-border/70 bg-surface/80 text-ink-muted"
                                      : "border-border bg-surface-elevated"
                                  }`}
                                >
                                  <p className="font-semibold text-charcoal">
                                    {DAY_LABELS[day]?.full}
                                  </p>
                                  <p className="type-numeric mt-0.5 text-[11px] text-ink-muted">
                                    {closed
                                      ? "Gesloten"
                                      : `${row?.openLocalTime ?? "09:00"}–${row?.closeLocalTime ?? "23:00"}`}
                                  </p>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap gap-2 text-xs">
                            {suite.durationOptions.map((opt) => (
                              <Badge
                                key={opt.durationMins}
                                tone={opt.isActive ? "sand" : "terracotta"}
                                className="type-numeric"
                              >
                                {formatDutchDuration(opt.durationMins)}:{" "}
                                {formatEuroCents(opt.priceCents)}
                                {!opt.isActive ? " (uit)" : ""}
                              </Badge>
                            ))}
                          </div>
                        </>
                      ) : (
                        <form
                          onSubmit={handleSaveSuiteDraft}
                          className="space-y-5 rounded-xl border border-bronze/35 bg-surface-elevated p-4"
                        >
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div className="space-y-1 sm:col-span-2">
                              <Label htmlFor={`suite-${suite.id}-name`}>Suitenaam</Label>
                              <Input
                                id={`suite-${suite.id}-name`}
                                required
                                value={suiteDraft.name}
                                onChange={(e) =>
                                  setSuiteDraft({ ...suiteDraft, name: e.target.value })
                                }
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`suite-${suite.id}-base-price`}>Basisprijs (€)</Label>
                              <Input
                                id={`suite-${suite.id}-base-price`}
                                type="number"
                                min={10}
                                step="0.01"
                                value={suiteDraft.basePriceEur}
                                onChange={(e) =>
                                  setSuiteDraft({ ...suiteDraft, basePriceEur: e.target.value })
                                }
                              />
                            </div>
                            <div className="space-y-1 sm:col-span-3">
                              <Label htmlFor={`suite-${suite.id}-description`}>
                                Suite-omschrijving
                              </Label>
                              <Input
                                id={`suite-${suite.id}-description`}
                                value={suiteDraft.description}
                                onChange={(e) =>
                                  setSuiteDraft({ ...suiteDraft, description: e.target.value })
                                }
                                placeholder="Korte sfeerbeschrijving voor deze specifieke suite..."
                              />
                            </div>
                          </div>

                          <div className="grid gap-3 sm:grid-cols-5">
                            <div className="space-y-1">
                              <Label htmlFor={`suite-${suite.id}-extra-guest-price`}>
                                Extra gast (€)
                              </Label>
                              <Input
                                id={`suite-${suite.id}-extra-guest-price`}
                                type="number"
                                min={0}
                                step="0.01"
                                value={suiteDraft.extraGuestPriceEur}
                                onChange={(e) =>
                                  setSuiteDraft({
                                    ...suiteDraft,
                                    extraGuestPriceEur: e.target.value,
                                  })
                                }
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`suite-${suite.id}-included-guests`}>
                                Inbegrepen gasten
                              </Label>
                              <Input
                                id={`suite-${suite.id}-included-guests`}
                                type="number"
                                min={1}
                                max={24}
                                value={suiteDraft.includedGuests}
                                onChange={(e) =>
                                  setSuiteDraft({ ...suiteDraft, includedGuests: e.target.value })
                                }
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`suite-${suite.id}-max-guests`}>Max gasten</Label>
                              <Input
                                id={`suite-${suite.id}-max-guests`}
                                type="number"
                                min={1}
                                max={24}
                                value={suiteDraft.maxGuests}
                                onChange={(e) =>
                                  setSuiteDraft({ ...suiteDraft, maxGuests: e.target.value })
                                }
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`suite-${suite.id}-prep-buffer`}>
                                Voorbereiding (min)
                              </Label>
                              <Input
                                id={`suite-${suite.id}-prep-buffer`}
                                type="number"
                                min={0}
                                max={120}
                                value={suiteDraft.prepBufferMins}
                                onChange={(e) =>
                                  setSuiteDraft({ ...suiteDraft, prepBufferMins: e.target.value })
                                }
                              />
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor={`suite-${suite.id}-min-lead-time`}>
                                Min. aanlooptijd (min)
                              </Label>
                              <Input
                                id={`suite-${suite.id}-min-lead-time`}
                                type="number"
                                min={0}
                                max={10080}
                                value={suiteDraft.minLeadTimeMins}
                                onChange={(e) =>
                                  setSuiteDraft({ ...suiteDraft, minLeadTimeMins: e.target.value })
                                }
                              />
                            </div>
                          </div>

                          <div className="space-y-2 border-t border-border/70 pt-4">
                            <Label htmlFor={`suite-${suite.id}-photo`}>
                              Suitefoto (JPG/PNG/WebP max 5 MB)
                            </Label>
                            <div className="flex flex-wrap items-center gap-3">
                              <input
                                id={`suite-${suite.id}-photo`}
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                disabled={uploadingTarget !== null}
                                onChange={(e) => void handleSuitePhotoUpload(suite.id, e)}
                                className="text-xs text-charcoal-soft"
                              />
                              {uploadingTarget === `suite:${suite.id}` ? (
                                <span className="text-xs text-ink-muted">Uploaden...</span>
                              ) : null}
                              {suite.coverImageUrl ? (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  disabled={saving}
                                  onClick={() =>
                                    void handleUpdateSuite(
                                      suite.id,
                                      { coverImageUrl: null },
                                      "Suitefoto verwijderd.",
                                    )
                                  }
                                >
                                  Foto verwijderen
                                </Button>
                              ) : null}
                            </div>
                          </div>

                          {suiteDraft.durationOptions.length > 0 ? (
                            <div className="space-y-2 border-t border-border/70 pt-4">
                              <p className="text-sm font-medium text-charcoal">
                                Duurprijzen (incl. BTW)
                              </p>
                              <div className="grid gap-2.5 sm:grid-cols-3">
                                {suiteDraft.durationOptions.map((opt, idx) => (
                                  <div
                                    key={opt.durationMins}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface/40 p-2.5"
                                  >
                                    <label className="flex items-center gap-2 text-xs font-medium text-charcoal">
                                      <input
                                        type="checkbox"
                                        checked={opt.isActive}
                                        onChange={(e) => {
                                          const next = [...suiteDraft.durationOptions];
                                          next[idx] = { ...opt, isActive: e.target.checked };
                                          setSuiteDraft({ ...suiteDraft, durationOptions: next });
                                        }}
                                      />
                                      {formatDutchDuration(opt.durationMins)}
                                    </label>
                                    <div className="flex items-center gap-1">
                                      <span className="text-xs text-ink-muted">€</span>
                                      <Input
                                        aria-label={`Prijs voor ${formatDutchDuration(opt.durationMins)} in euro`}
                                        type="number"
                                        min={10}
                                        step="0.01"
                                        value={opt.priceEur}
                                        onChange={(e) => {
                                          const next = [...suiteDraft.durationOptions];
                                          next[idx] = { ...opt, priceEur: e.target.value };
                                          setSuiteDraft({ ...suiteDraft, durationOptions: next });
                                        }}
                                        className="h-8 w-20 px-2 text-xs"
                                      />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : null}

                          <div className="space-y-2 border-t border-border/70 pt-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="text-sm font-medium text-charcoal">
                                Wekelijkse openingstijden
                              </p>
                              <button
                                type="button"
                                onClick={() => {
                                  const monday = suiteDraft.weeklySchedules[0];
                                  if (!monday) return;
                                  setSuiteDraft({
                                    ...suiteDraft,
                                    weeklySchedules: suiteDraft.weeklySchedules.map((row) => ({
                                      ...row,
                                      openLocalTime: monday.openLocalTime,
                                      closeLocalTime: monday.closeLocalTime,
                                      isClosed: monday.isClosed,
                                    })),
                                  });
                                }}
                                className="text-xs font-medium text-bronze-ink hover:underline"
                              >
                                Kopieer maandag naar alle dagen
                              </button>
                            </div>
                            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                              {suiteDraft.weeklySchedules.map((row, idx) => (
                                <div
                                  key={row.dayOfWeek}
                                  className="space-y-2 rounded-lg border border-border bg-surface/40 p-2.5 text-xs"
                                >
                                  <div className="flex items-center justify-between">
                                    <span className="font-semibold text-charcoal">
                                      {DAY_LABELS[row.dayOfWeek]?.full}
                                    </span>
                                    <label className="flex items-center gap-1 text-[11px] text-ink-muted">
                                      <input
                                        type="checkbox"
                                        aria-label={`${DAY_LABELS[row.dayOfWeek]?.full} gesloten`}
                                        checked={row.isClosed}
                                        onChange={(e) => {
                                          const next = [...suiteDraft.weeklySchedules];
                                          next[idx] = { ...row, isClosed: e.target.checked };
                                          setSuiteDraft({ ...suiteDraft, weeklySchedules: next });
                                        }}
                                      />
                                      Gesloten
                                    </label>
                                  </div>
                                  {!row.isClosed ? (
                                    <div className="flex items-center gap-1.5">
                                      <input
                                        type="time"
                                        aria-label={`Openingstijd ${DAY_LABELS[row.dayOfWeek]?.full}`}
                                        value={row.openLocalTime}
                                        onChange={(e) => {
                                          const next = [...suiteDraft.weeklySchedules];
                                          next[idx] = { ...row, openLocalTime: e.target.value };
                                          setSuiteDraft({ ...suiteDraft, weeklySchedules: next });
                                        }}
                                        className="h-8 flex-1 rounded-md border border-border-strong bg-surface-elevated px-1.5 text-xs"
                                      />
                                      <span className="text-ink-muted">–</span>
                                      <input
                                        type="time"
                                        aria-label={`Sluitingstijd ${DAY_LABELS[row.dayOfWeek]?.full}`}
                                        value={
                                          row.closeLocalTime === "24:00"
                                            ? "23:59"
                                            : row.closeLocalTime
                                        }
                                        onChange={(e) => {
                                          const next = [...suiteDraft.weeklySchedules];
                                          next[idx] = { ...row, closeLocalTime: e.target.value };
                                          setSuiteDraft({ ...suiteDraft, weeklySchedules: next });
                                        }}
                                        className="h-8 flex-1 rounded-md border border-border-strong bg-surface-elevated px-1.5 text-xs"
                                      />
                                    </div>
                                  ) : (
                                    <p className="py-1.5 text-[11px] text-ink-muted">
                                      Niet boekbaar op deze dag
                                    </p>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="flex justify-end gap-2 border-t border-border/70 pt-3">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingSuiteId(null);
                                setSuiteDraft(null);
                              }}
                            >
                              Annuleren
                            </Button>
                            <Button type="submit" size="sm" disabled={saving}>
                              {saving ? "Opslaan..." : "Suite-instellingen opslaan"}
                            </Button>
                          </div>
                        </form>
                      )}

                      {suite.availabilityOverrides.length > 0 ? (
                        <div className="space-y-1.5 border-t border-border/60 pt-3 text-xs">
                          <p className="font-medium text-charcoal">
                            Afwijkende dagen &amp; feestdagen:
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {suite.availabilityOverrides.map((ov) => {
                              const dStr = ov.localDate.slice(0, 10);
                              return (
                                <span
                                  key={ov.id}
                                  className="inline-flex items-center gap-1.5 rounded-full border border-ochre/40 bg-ochre-soft px-3 py-1 text-charcoal"
                                >
                                  <span className="font-medium">{formatDutchShortDate(dStr)}</span>
                                  <span>·</span>
                                  <span>
                                    {ov.isClosed
                                      ? "Gesloten"
                                      : `${ov.openLocalTime ?? "09:00"}–${ov.closeLocalTime ?? "23:00"}`}
                                  </span>
                                  {ov.reason ? (
                                    <span className="text-ink-muted">({ov.reason})</span>
                                  ) : null}
                                  <button
                                    type="button"
                                    aria-label={`Verwijder afwijkende dag ${dStr} voor ${suite.name}`}
                                    className="ml-1 font-semibold text-terracotta hover:underline"
                                    onClick={() =>
                                      void handleUpdateSuite(
                                        suite.id,
                                        { deleteOverrideDate: dStr },
                                        "Afwijkende dag verwijderd.",
                                      )
                                    }
                                  >
                                    <span aria-hidden="true">×</span>
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}

              {activeLocation.suites.length > 0 ? (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!effectiveOverrideSuiteId || !overrideDate) return;
                    const ok = await handleUpdateSuite(
                      effectiveOverrideSuiteId,
                      {
                        upsertOverride: {
                          localDate: overrideDate,
                          isClosed: overrideClosed,
                          ...(overrideClosed
                            ? {}
                            : {
                                openLocalTime: overrideOpenTime,
                                closeLocalTime: overrideCloseTime,
                              }),
                          reason:
                            overrideReason ||
                            (overrideClosed ? "Sluitingsdag" : "Aangepaste openingstijden"),
                        },
                      },
                      "Afwijkende datum opgeslagen.",
                    );
                    if (ok) {
                      setOverrideDate("");
                      setOverrideReason("");
                    }
                  }}
                  className="space-y-3 rounded-xl border border-border bg-surface/40 p-4"
                >
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
                    Feestdag of afwijkende openingstijden instellen
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 sm:items-end">
                    <div className="space-y-1">
                      <Label htmlFor="override-suite">Suite</Label>
                      <select
                        id="override-suite"
                        value={effectiveOverrideSuiteId}
                        onChange={(e) => setOverrideSuiteId(e.target.value)}
                        className="h-10 w-full rounded-lg border border-border-strong bg-surface-elevated px-2.5 text-sm"
                      >
                        {activeLocation.suites.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="override-date">Datum</Label>
                      <Input
                        id="override-date"
                        type="date"
                        required
                        value={overrideDate}
                        onChange={(e) => setOverrideDate(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="override-reason">Reden / label</Label>
                      <Input
                        id="override-reason"
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder="Bijv. Eerste Kerstdag"
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <label className="flex items-center gap-1.5 text-xs font-medium text-charcoal">
                        <input
                          type="checkbox"
                          checked={overrideClosed}
                          onChange={(e) => setOverrideClosed(e.target.checked)}
                        />
                        Hele dag gesloten
                      </label>
                      <Button type="submit" size="sm" variant="outline" disabled={saving}>
                        Opslaan
                      </Button>
                    </div>
                  </div>
                  {!overrideClosed ? (
                    <div className="grid max-w-md gap-3 pt-1 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="override-open-time">Open vanaf</Label>
                        <Input
                          id="override-open-time"
                          type="time"
                          required
                          value={overrideOpenTime}
                          onChange={(e) => setOverrideOpenTime(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="override-close-time">Sluit om</Label>
                        <Input
                          id="override-close-time"
                          type="time"
                          required
                          value={overrideCloseTime}
                          onChange={(e) => setOverrideCloseTime(e.target.value)}
                        />
                      </div>
                    </div>
                  ) : null}
                </form>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b border-border/70 pb-4">
              <CardTitle className="text-xl">
                Optionele extra&apos;s &amp; arrangementen ({activeLocation.addonExtras.length})
              </CardTitle>
              <CardDescription>
                Worden stijlvol getoond tijdens het kiezen van een tijdslot en automatisch
                meegerekend in de all-in prijs en 21% BTW.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 pt-5">
              {activeLocation.addonExtras.length === 0 ? (
                <p className="text-sm text-ink-muted">
                  Nog geen extra&apos;s toegevoegd. Voeg bijvoorbeeld een badjassenpakket,
                  theeplank of romantisch arrangement toe.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {activeLocation.addonExtras.map((addon) => (
                    <div
                      key={addon.id}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
                        addon.isActive
                          ? "border-border bg-surface/45"
                          : "border-border/60 bg-surface/20 opacity-70"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-medium text-charcoal">{addon.name}</p>
                          <Badge tone={addon.isActive ? "sand" : "ochre"}>
                            {getAddonCategoryLabel(addon.category)}
                          </Badge>
                        </div>
                        <p className="type-numeric mt-0.5 text-xs text-ink-muted">
                          {formatEuroCents(addon.priceCents)} ·{" "}
                          {addon.pricingUnit === "PER_GUEST" ? "per gast" : "per boeking"}
                          {!addon.isActive ? " · Verborgen" : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleToggleAddon(addon)}
                        >
                          {addon.isActive ? "Verberg" : "Toon"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-terracotta hover:bg-terracotta-soft"
                          onClick={() => void handleDeleteAddon(addon)}
                        >
                          Verwijder
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={handleCreateAddon}
                className="grid gap-3 border-t border-border/70 pt-5 sm:grid-cols-5 sm:items-end"
              >
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="ad-name">Naam extra</Label>
                  <Input
                    id="ad-name"
                    required
                    value={addonName}
                    onChange={(e) => setAddonName(e.target.value)}
                    placeholder="Bijv. Rozenblaadjes & kruidenthee"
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
                  <Label htmlFor="ad-unit">Eenheid</Label>
                  <select
                    id="ad-unit"
                    value={addonUnit}
                    onChange={(e) => setAddonUnit(e.target.value as "PER_BOOKING" | "PER_GUEST")}
                    className="h-10 w-full rounded-lg border border-border-strong bg-surface-elevated px-2.5 text-sm"
                  >
                    <option value="PER_BOOKING">Per boeking</option>
                    <option value="PER_GUEST">Per gast</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ad-cat">Categorie</Label>
                  <div className="flex gap-2">
                    <select
                      id="ad-cat"
                      value={addonCategory}
                      onChange={(e) => setAddonCategory(e.target.value as AddonItem["category"])}
                      className="h-10 flex-1 rounded-lg border border-border-strong bg-surface-elevated px-2 text-xs"
                    >
                      <option value="ROMANTIC">Romantisch</option>
                      <option value="LINENS">Linnen &amp; badjassen</option>
                      <option value="FOOD_DRINK">Eten &amp; drinken</option>
                      <option value="MASSAGE">Massage</option>
                      <option value="OTHER">Overig</option>
                    </select>
                    <Button type="submit" size="sm" disabled={saving}>
                      +
                    </Button>
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
