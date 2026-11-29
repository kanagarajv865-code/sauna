"use client";

import { useState } from "react";
import { formatEuroCents } from "@privesauna/shared";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@privesauna/ui";

const PRESET_AMOUNTS = [5000, 10000, 15000, 20000];

export function GiftVoucherClient() {
  const [amountCents, setAmountCents] = useState(10000);
  const [purchaserName, setPurchaserName] = useState("");
  const [purchaserEmail, setPurchaserEmail] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [personalMessage, setPersonalMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issued, setIssued] = useState<{
    code: string;
    amountCents: number;
    recipientName: string;
    expiresAt: string;
  } | null>(null);

  const [lookupCode, setLookupCode] = useState("");
  const [lookupResult, setLookupResult] = useState<{
    code: string;
    status: string;
    remainingAmountCents: number;
    expiresAt: string;
  } | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [newsletterEmail, setNewsletterEmail] = useState("");
  const [newsletterDone, setNewsletterDone] = useState(false);
  const [newsletterError, setNewsletterError] = useState<string | null>(null);

  const [referralName, setReferralName] = useState("");
  const [referralEmail, setReferralEmail] = useState("");
  const [referralLoading, setReferralLoading] = useState(false);
  const [referralError, setReferralError] = useState<string | null>(null);
  const [referralCodeResult, setReferralCodeResult] = useState<{
    code: string;
    rewardCents: number;
    friendRewardCents: number;
    referralCount: number;
  } | null>(null);

  async function handlePurchase(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/vouchers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amountCents,
          purchaserName,
          purchaserEmail,
          recipientName,
          recipientEmail,
          personalMessage: personalMessage || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Cadeaubon aanmaken mislukt.");
      if (!json?.voucher) throw new Error("Onverwacht antwoord bij het aanmaken van de cadeaubon.");
      setIssued(json.voucher);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Onbekende fout");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    setLookupError(null);
    setLookupResult(null);
    try {
      const res = await fetch(`/api/v1/vouchers?code=${encodeURIComponent(lookupCode.trim())}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Cadeaubon niet gevonden.");
      if (!json?.voucher) throw new Error("Cadeaubon niet gevonden.");
      setLookupResult(json.voucher);
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : "Niet gevonden");
    }
  }

  async function handleNewsletter(e: React.FormEvent) {
    e.preventDefault();
    setNewsletterError(null);
    try {
      const res = await fetch("/api/v1/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: newsletterEmail, locale: "nl", source: "cadeaubon" }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "Aanmelden voor de nieuwsbrief is mislukt.");
      }
      setNewsletterDone(true);
      setNewsletterEmail("");
    } catch (err) {
      setNewsletterError(
        err instanceof Error ? err.message : "Aanmelden voor de nieuwsbrief is mislukt.",
      );
    }
  }

  async function handleCreateReferral(e: React.FormEvent) {
    e.preventDefault();
    setReferralLoading(true);
    setReferralError(null);
    try {
      const res = await fetch("/api/v1/referrals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerName: referralName,
          ownerEmail: referralEmail,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? "Vriendencode aanmaken mislukt.");
      if (!json?.code) throw new Error("Vriendencode kon niet worden opgehaald.");
      setReferralCodeResult({
        code: json.code,
        rewardCents: json.rewardCents,
        friendRewardCents: json.friendRewardCents,
        referralCount: json.referralCount,
      });
    } catch (err) {
      setReferralError(err instanceof Error ? err.message : "Onbekende fout");
    } finally {
      setReferralLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-12 sm:px-6">
      <div className="max-w-2xl space-y-3">
        <Badge tone="bronze">EigenSauna Cadeaubon</Badge>
        <h1 className="font-serif text-4xl text-charcoal">
          Geef totale ontspanning cadeau
        </h1>
        <p className="text-base text-ink-muted">
          De digitale EigenSauna cadeaubon is 2 jaar geldig bij alle aangesloten privé sauna locaties in Nederland. Direct verzilverd op live beschikbaarheid.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
        <Card>
          <CardHeader>
            <CardTitle>Stel jouw cadeaubon samen</CardTitle>
            <CardDescription>
              Sandbox/lokale demo: cadeaubon wordt direct zonder echte betaling aangemaakt.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {issued ? (
              <div className="space-y-4 rounded-xl border border-sage/40 bg-sage/10 p-6">
                <Badge tone="sage">Cadeaubon aangemaakt</Badge>
                <p className="font-serif text-2xl text-charcoal">{issued.code}</p>
                <p className="text-sm text-charcoal">
                  Waarde: <strong>{formatEuroCents(issued.amountCents)}</strong> · Voor{" "}
                  <strong>{issued.recipientName}</strong> · Geldig t/m {issued.expiresAt.slice(0, 10)}
                </p>
                <Button variant="outline" size="sm" onClick={() => setIssued(null)}>
                  Nog een cadeaubon maken
                </Button>
              </div>
            ) : (
              <form onSubmit={handlePurchase} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-ink-muted">Kies waarde</label>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {PRESET_AMOUNTS.map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setAmountCents(amt)}
                        className={`rounded-full border px-4 py-2 text-sm font-medium transition ${
                          amountCents === amt
                            ? "border-charcoal bg-charcoal text-canvas"
                            : "border-border bg-white text-charcoal hover:border-charcoal"
                        }`}
                      >
                        {formatEuroCents(amt)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-ink-muted">Jouw naam *</label>
                    <input
                      required
                      value={purchaserName}
                      onChange={(e) => setPurchaserName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted">Jouw e-mail *</label>
                    <input
                      required
                      type="email"
                      value={purchaserEmail}
                      onChange={(e) => setPurchaserEmail(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted">Naam ontvanger *</label>
                    <input
                      required
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted">E-mail ontvanger (optioneel)</label>
                    <input
                      type="email"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-ink-muted">Persoonlijk bericht</label>
                  <textarea
                    rows={2}
                    value={personalMessage}
                    onChange={(e) => setPersonalMessage(e.target.value)}
                    placeholder="Geniet van een heerlijk ontspannen middag!"
                    className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                  />
                </div>

                {error && <p className="text-sm text-terracotta">{error}</p>}

                <Button type="submit" disabled={submitting} className="w-full">
                  {submitting
                    ? "Aanmaken..."
                    : `Cadeaubon aanmaken (${formatEuroCents(amountCents)})`}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Saldo controleren</CardTitle>
              <CardDescription>Heb je al een EigenSauna cadeaubon ontvangen?</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <form onSubmit={handleLookup} className="flex gap-2">
                <input
                  required
                  placeholder="ES-CADEAU-XXXX-XXXX"
                  value={lookupCode}
                  onChange={(e) => setLookupCode(e.target.value)}
                  className="flex-1 rounded-lg border border-border bg-white px-3 py-2 text-sm uppercase"
                />
                <Button type="submit" variant="outline" size="sm">
                  Check
                </Button>
              </form>
              {lookupError && <p className="text-xs text-terracotta">{lookupError}</p>}
              {lookupResult && (
                <div className="rounded-lg border border-border bg-surface/60 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-charcoal">{lookupResult.code}</span>
                    <Badge tone={lookupResult.status === "ACTIVE" ? "sage" : "sand"}>
                      {lookupResult.status}
                    </Badge>
                  </div>
                  <p className="mt-1 text-charcoal">
                    Openstaand saldo: <strong>{formatEuroCents(lookupResult.remainingAmountCents)}</strong>
                  </p>
                  <p className="text-ink-muted">Geldig t/m {lookupResult.expiresAt.slice(0, 10)}</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Vrienden uitnodigen (€15 / €15)</CardTitle>
              <CardDescription>
                Deel jouw persoonlijke vriendencode: je vriend krijgt €15 korting op de eerste
                boeking en jij ontvangt €15 tegoed na afloop van het bezoek.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {referralCodeResult ? (
                <div className="space-y-2 rounded-lg border border-sage/40 bg-sage/10 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-semibold text-charcoal">
                      {referralCodeResult.code}
                    </span>
                    <Badge tone="sage">{referralCodeResult.referralCount} uitgenodigd</Badge>
                  </div>
                  <p className="text-ink-muted">
                    Deel deze code met vrienden voor{" "}
                    <strong>{formatEuroCents(referralCodeResult.friendRewardCents)}</strong> korting
                    op hun eerste reservering bij EigenSauna.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleCreateReferral} className="space-y-2">
                  <input
                    required
                    placeholder="Jouw naam"
                    value={referralName}
                    onChange={(e) => setReferralName(e.target.value)}
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                  />
                  <div className="flex gap-2">
                    <input
                      required
                      type="email"
                      placeholder="naam@voorbeeld.nl"
                      value={referralEmail}
                      onChange={(e) => setReferralEmail(e.target.value)}
                      className="flex-1 rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                    <Button type="submit" variant="outline" size="sm" disabled={referralLoading}>
                      {referralLoading ? "..." : "Maak code"}
                    </Button>
                  </div>
                  {referralError ? <p className="text-xs text-terracotta">{referralError}</p> : null}
                </form>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Nieuwe locaties & aanbiedingen</CardTitle>
              <CardDescription>
                Ontvang maximaal 1x per maand de nieuwste privé sauna suites in Nederland.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {newsletterDone ? (
                <p className="text-sm text-sage">Je bent aangemeld voor de EigenSauna nieuwsbrief!</p>
              ) : (
                <form onSubmit={handleNewsletter} className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      required
                      type="email"
                      placeholder="naam@voorbeeld.nl"
                      value={newsletterEmail}
                      onChange={(e) => setNewsletterEmail(e.target.value)}
                      className="flex-1 rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    />
                    <Button type="submit" size="sm">
                      Aanmelden
                    </Button>
                  </div>
                  {newsletterError ? (
                    <p className="text-xs text-terracotta">{newsletterError}</p>
                  ) : null}
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
