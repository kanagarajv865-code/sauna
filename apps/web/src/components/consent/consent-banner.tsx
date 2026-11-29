"use client";

import { useEffect, useState } from "react";
import { Button } from "@privesauna/ui";
import {
  buildConsentStateFromPreferences,
  buildGtagConsentPayload,
  CONSENT_OPEN_EVENT,
  CONSENT_STORAGE_KEY,
  createDefaultConsentState,
  parseStoredConsent,
  type ConsentModeV2State,
} from "@/lib/consent";

declare global {
  interface Window {
    dataLayer?: Array<unknown>;
    gtag?: (...args: unknown[]) => void;
  }
}

function syncConsentToDataLayer(state: ConsentModeV2State, mode: "default" | "update") {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer ?? [];
  const payload = buildGtagConsentPayload(state);
  if (typeof window.gtag === "function") {
    window.gtag("consent", mode, payload);
  } else {
    window.dataLayer.push(["consent", mode, payload]);
  }
}

export function ConsentBanner({
  analyticsProvider,
}: {
  analyticsProvider: "stub" | "ga4" | "gtm";
}) {
  const [visible, setVisible] = useState(false);
  const [showCustomize, setShowCustomize] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [marketingEnabled, setMarketingEnabled] = useState(false);

  useEffect(() => {
    const stored = parseStoredConsent(
      typeof window !== "undefined" ? window.localStorage.getItem(CONSENT_STORAGE_KEY) : null,
    );
    if (stored) {
      setAnalyticsEnabled(stored.analytics_storage === "granted");
      setMarketingEnabled(stored.ad_storage === "granted");
      syncConsentToDataLayer(stored, "update");
      setVisible(false);
    } else {
      const defaults = createDefaultConsentState();
      syncConsentToDataLayer(defaults, "default");
      setVisible(true);
    }

    const onOpen = () => {
      setShowCustomize(true);
      setVisible(true);
    };
    window.addEventListener(CONSENT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, onOpen);
  }, []);

  function savePreferences(analytics: boolean, marketing: boolean) {
    const state = buildConsentStateFromPreferences({ analytics, marketing });
    if (typeof window !== "undefined") {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(state));
      const secureAttr = window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `${CONSENT_STORAGE_KEY}=${encodeURIComponent(
        JSON.stringify({ a: analytics ? 1 : 0, m: marketing ? 1 : 0, v: 2 }),
      )}; Path=/; Max-Age=15552000; SameSite=Lax${secureAttr}`;
    }
    setAnalyticsEnabled(analytics);
    setMarketingEnabled(marketing);
    syncConsentToDataLayer(state, "update");
    setVisible(false);
    setShowCustomize(false);
  }

  if (!visible) return null;

  return (
    <aside
      role="dialog"
      aria-label="Cookievoorkeuren en Consent Mode v2"
      className="ps-search-dock fixed inset-x-3 bottom-3 z-50 mx-auto max-h-[calc(100dvh-1.5rem)] max-w-3xl overflow-y-auto rounded-2xl border border-border-strong/75 p-4 shadow-float backdrop-blur-md sm:inset-x-4 sm:bottom-4 sm:p-5"
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-serif text-base text-charcoal sm:text-lg">
            Jouw privacy bij EigenSauna
          </p>
          <span className="rounded-full border border-border bg-canvas px-2.5 py-0.5 text-[11px] uppercase tracking-wider text-ink-muted">
            Consent Mode v2 · {analyticsProvider === "stub" ? "Lokale stub" : analyticsProvider.toUpperCase()}
          </span>
        </div>

        <p className="text-xs leading-relaxed text-ink-muted">
          We gebruiken noodzakelijke cookies voor je sessie en live reserveringen. Analytische en
          marketingcookies (Consent Mode v2) staan standaard uit totdat jij expliciet toestemming geeft.
        </p>

        {showCustomize ? (
          <div className="grid gap-2.5 rounded-xl border border-border bg-canvas p-3.5 text-xs">
            <label className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <strong className="block text-charcoal">Noodzakelijk (altijd actief)</strong>
                <span className="text-ink-muted">
                  Nodig voor inloggen, boeking-holds en CSRF-beveiliging.
                </span>
              </span>
              <input type="checkbox" checked disabled className="mt-1 shrink-0 accent-bronze" />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-3">
              <span className="min-w-0">
                <strong className="block text-charcoal">Statistieken (analytics_storage)</strong>
                <span className="text-ink-muted">
                  Helpt ons zoekfilters en beschikbaarheid te verbeteren zonder persoonsgegevens te verkopen.
                </span>
              </span>
              <input
                type="checkbox"
                checked={analyticsEnabled}
                onChange={(e) => setAnalyticsEnabled(e.target.checked)}
                className="mt-1 shrink-0 accent-bronze"
              />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-3">
              <span className="min-w-0">
                <strong className="block text-charcoal">
                  Marketing (ad_storage, ad_user_data, ad_personalization)
                </strong>
                <span className="text-ink-muted">
                  Alleen gebruikt om de effectiviteit van campagnes en cadeaubonacties te meten.
                </span>
              </span>
              <input
                type="checkbox"
                checked={marketingEnabled}
                onChange={(e) => setMarketingEnabled(e.target.checked)}
                className="mt-1 shrink-0 accent-bronze"
              />
            </label>
          </div>
        ) : null}

        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full sm:w-auto"
            onClick={() => savePreferences(false, false)}
          >
            Alleen noodzakelijk
          </Button>
          {showCustomize ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full sm:w-auto"
              onClick={() => savePreferences(analyticsEnabled, marketingEnabled)}
            >
              Voorkeuren opslaan
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-full sm:w-auto"
              onClick={() => setShowCustomize(true)}
            >
              Aanpassen
            </Button>
          )}
          <Button
            type="button"
            variant="charcoal"
            size="sm"
            className="w-full sm:w-auto"
            onClick={() => savePreferences(true, true)}
          >
            Alles accepteren
          </Button>
        </div>
      </div>
    </aside>
  );
}

export function CookiePreferencesTrigger({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent(CONSENT_OPEN_EVENT));
        }
      }}
      className="text-xs text-ink-muted transition-colors hover:text-charcoal"
    >
      {label}
    </button>
  );
}
