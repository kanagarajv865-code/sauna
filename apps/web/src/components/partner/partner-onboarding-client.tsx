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
import { useRouter } from "@/i18n/navigation";

export function PartnerOnboardingClient() {
  const router = useRouter();
  const [legalName, setLegalName] = React.useState("");
  const [tradeName, setTradeName] = React.useState("");
  const [kvkNumber, setKvkNumber] = React.useState("");
  const [vatNumber, setVatNumber] = React.useState("");
  const [accountHolderName, setAccountHolderName] = React.useState("");
  const [iban, setIban] = React.useState("");
  const [payoutSchedule, setPayoutSchedule] = React.useState<"WEEKLY" | "BIWEEKLY" | "MONTHLY">(
    "BIWEEKLY",
  );
  const [locName, setLocName] = React.useState("");
  const [addressLine1, setAddressLine1] = React.useState("");
  const [postcode, setPostcode] = React.useState("");
  const [city, setCity] = React.useState("");
  const [province, setProvince] = React.useState("");
  const [summary, setSummary] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/partner/onboarding", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          legalName,
          tradeName,
          kvkNumber,
          vatNumber,
          accountHolderName,
          iban: iban.replace(/\s+/g, "").toUpperCase(),
          payoutSchedule,
          firstLocation: {
            name: locName,
            addressLine1,
            postcode,
            city,
            province: province || undefined,
            summary: summary || undefined,
          },
        }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        throw new Error(json.error?.message ?? "Aanmelding mislukt.");
      }
      router.push("/partner/locaties");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Aanmelding mislukt.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Badge tone="bronze">Zelfservice partner-aanmelding</Badge>
        <h1 className="mt-2 font-serif text-3xl text-charcoal">
          Sluit jouw privésauna aan bij EigenSauna
        </h1>
        <p className="mt-1 text-sm text-ink-muted">
          Registreer je organisatie en maak direct je eerste locatieconcept aan. Na het toevoegen van suites, foto&apos;s en agenda-koppeling dien je de locatie in voor goedkeuring.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">1. Bedrijfs- en uitbetalingsgegevens</CardTitle>
            <CardDescription>
              IBAN wordt versleuteld opgeslagen (AES-256-GCM) en alleen gebruikt voor partneruitbetalingen.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ob-trade">Handelsnaam *</Label>
              <Input
                id="ob-trade"
                required
                value={tradeName}
                onChange={(e) => setTradeName(e.target.value)}
                placeholder="Bijv. Sauna Hofstede"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-legal">Statutaire naam *</Label>
              <Input
                id="ob-legal"
                required
                value={legalName}
                onChange={(e) => setLegalName(e.target.value)}
                placeholder="Bijv. Sauna Hofstede B.V."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-kvk">KvK-nummer (8 cijfers)</Label>
              <Input
                id="ob-kvk"
                value={kvkNumber}
                onChange={(e) => setKvkNumber(e.target.value)}
                placeholder="12345678"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-vat">BTW-nummer</Label>
              <Input
                id="ob-vat"
                value={vatNumber}
                onChange={(e) => setVatNumber(e.target.value)}
                placeholder="NL001234567B01"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-holder">Rekeninghouder</Label>
              <Input
                id="ob-holder"
                value={accountHolderName}
                onChange={(e) => setAccountHolderName(e.target.value)}
                placeholder="Naam op bankrekening"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-iban">IBAN (optioneel)</Label>
              <Input
                id="ob-iban"
                value={iban}
                onChange={(e) => setIban(e.target.value)}
                placeholder="NL91ABNA0417164300"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ob-sched">Uitbetalingsfrequentie</Label>
              <select
                id="ob-sched"
                value={payoutSchedule}
                onChange={(e) =>
                  setPayoutSchedule(e.target.value as "WEEKLY" | "BIWEEKLY" | "MONTHLY")
                }
                className="h-10 w-full rounded-md border border-border-strong bg-surface-elevated px-3 text-sm text-charcoal"
              >
                <option value="WEEKLY">Wekelijks</option>
                <option value="BIWEEKLY">Tweewekelijks (standaard)</option>
                <option value="MONTHLY">Maandelijks</option>
              </select>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-xl">2. Eerste locatie (concept)</CardTitle>
            <CardDescription>
              Je locatie blijft verborgen (DRAFT) totdat je suites toevoegt en goedkeuring aanvraagt.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ob-loc-name">Locatienaam *</Label>
              <Input
                id="ob-loc-name"
                required
                value={locName}
                onChange={(e) => setLocName(e.target.value)}
                placeholder="Bijv. Privésauna De Veluwe"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ob-addr">Straat + huisnummer *</Label>
              <Input
                id="ob-addr"
                required
                value={addressLine1}
                onChange={(e) => setAddressLine1(e.target.value)}
                placeholder="Boslaan 12"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-pc">Postcode *</Label>
              <Input
                id="ob-pc"
                required
                value={postcode}
                onChange={(e) => setPostcode(e.target.value)}
                placeholder="3851 AB"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-city">Plaats *</Label>
              <Input
                id="ob-city"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Ermelo"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ob-prov">Provincie</Label>
              <Input
                id="ob-prov"
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                placeholder="Gelderland"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="ob-sum">Korte introductie</Label>
              <Input
                id="ob-sum"
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Rustige privésauna aan de bosrand met Finse sauna en buitenjacuzzi."
              />
            </div>
          </CardContent>
        </Card>

        {error ? (
          <div className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-4 py-3 text-sm text-terracotta">
            {error}
          </div>
        ) : null}

        <Button type="submit" size="lg" disabled={submitting}>
          {submitting ? "Partneraccount aanmaken..." : "Organisatie & conceptlocatie aanmaken"}
        </Button>
      </form>
    </div>
  );
}
