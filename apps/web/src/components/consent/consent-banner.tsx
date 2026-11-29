"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@privesauna/ui";
import { useFocusTrap } from "@/lib/a11y";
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
  const [hasSavedConsent, setHasSavedConsent] = useState(false);
  const [analyticsEnabled, setAnalyticsEnabled] = useState(false);
  const [marketingEnabled, setMarketingEnabled] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const customizeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const restoreBannerFocusRef = useRef(false);

  useEffect(() => {
    const stored = parseStoredConsent(
      typeof window !== "undefined" ? window.localStorage.getItem(CONSENT_STORAGE_KEY) : null,
    );
    if (stored) {
      setHasSavedConsent(true);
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
      restoreBannerFocusRef.current = false;
      setShowCustomize(true);
      setVisible(true);
    };
    window.addEventListener(CONSENT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, onOpen);
  }, []);

  const handleDismissModal = useCallback(() => {
    if (hasSavedConsent) {
      setVisible(false);
      setShowCustomize(false);
    } else {
      restoreBannerFocusRef.current = true;
      setShowCustomize(false);
    }
  }, [hasSavedConsent]);

  useEffect(() => {
    if (!showCustomize && visible && restoreBannerFocusRef.current) {
      restoreBannerFocusRef.current = false;
      window.requestAnimationFrame(() => {
        customizeTriggerRef.current?.focus();
      });
    }
  }, [showCustomize, visible]);

  const isModal = visible && showCustomize;

  useFocusTrap({
    active: isModal,
    containerRef: dialogRef,
    onEscape: handleDismissModal,
  });

  function savePreferences(analytics: boolean, marketing: boolean) {
    const state = buildConsentStateFromPreferences({ analytics, marketing });
    if (typeof window !== "undefined") {
      window.localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(state));
      const secureAttr = window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `${CONSENT_STORAGE_KEY}=${encodeURIComponent(
        JSON.stringify({ a: analytics ? 1 : 0, m: marketing ? 1 : 0, v: 2 }),
      )}; Path=/; Max-Age=15552000; SameSite=Lax${secureAttr}`;
    }
    setHasSavedConsent(true);
    setAnalyticsEnabled(analytics);
    setMarketingEnabled(marketing);
    syncConsentToDataLayer(state, "update");
    setVisible(false);
    setShowCustomize(false);
  }

  if (!visible) return null;

  return (
    <>
      {isModal ? (
        <div
          aria-hidden="true"
          onClick={handleDismissModal}
          className="fixed inset-0 z-40 bg-charcoal/45 backdrop-blur-[2px]"
        />
      ) : null}

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal={isModal ? "true" : "false"}
        aria-labelledby="consent-dialog-title"
        aria-describedby="consent-dialog-description"
        tabIndex={-1}
        className="ps-search-dock fixed inset-x-3 bottom-3 z-50 mx-auto max-h-[calc(100dvh-1.5rem)] max-w-3xl overflow-y-auto rounded-2xl border border-border-strong p-4 shadow-float backdrop-blur-md focus:outline-none sm:inset-x-4 sm:bottom-4 sm:p-5"
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="consent-dialog-title" className="font-serif text-base text-charcoal sm:text-lg">
              Jouw privacy bij EigenSauna
            </h2>
            <div className="flex items-center gap-2">
              <span className="rounded-full border border-border bg-canvas px-2.5 py-0.5 text-[11px] uppercase tracking-wider text-ink-muted">
                Consent Mode v2 · {analyticsProvider === "stub" ? "Lokale stub" : analyticsProvider.toUpperCase()}
              </span>
              {isModal ? (
                <button
                  type="button"
                  onClick={handleDismissModal}
                  aria-label="Cookievoorkeuren sluiten"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border-strong bg-canvas text-charcoal transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
                >
                  <svg viewBox="0 0 20 20" fill="none" className="h-4 w-4" aria-hidden="true">
                    <path
                      d="M5 5l10 10M15 5L5 15"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              ) : null}
            </div>
          </div>

          <p id="consent-dialog-description" className="text-xs leading-relaxed text-ink-muted">
            We gebruiken noodzakelijke cookies voor je sessie en live reserveringen. Analytische en
            marketingcookies (Consent Mode v2) staan standaard uit totdat jij expliciet toestemming geeft.
          </p>

          {showCustomize ? (
            <fieldset className="grid gap-2.5 rounded-xl border border-border bg-canvas p-3.5 text-xs">
              <legend className="sr-only">Cookiecategorieën aanpassen</legend>
              <label
                htmlFor="consent-necessary"
                className="flex items-start justify-between gap-3"
              >
                <span className="min-w-0">
                  <strong className="block text-charcoal">Noodzakelijk (altijd actief)</strong>
                  <span className="text-ink-muted">
                    Nodig voor inloggen, boeking-holds en CSRF-beveiliging.
                  </span>
                </span>
                <input
                  id="consent-necessary"
                  type="checkbox"
                  checked
                  disabled
                  className="mt-1 h-4 w-4 shrink-0 accent-bronze"
                />
              </label>

              <label
                htmlFor="consent-analytics"
                className="flex cursor-pointer items-start justify-between gap-3 rounded-lg p-1 -m-1 focus-within:ring-2 focus-within:ring-bronze"
              >
                <span className="min-w-0">
                  <strong className="block text-charcoal">Statistieken (analytics_storage)</strong>
                  <span className="text-ink-muted">
                    Helpt ons zoekfilters en beschikbaarheid te verbeteren zonder persoonsgegevens te verkopen.
                  </span>
                </span>
                <input
                  id="consent-analytics"
                  type="checkbox"
                  checked={analyticsEnabled}
                  onChange={(e) => setAnalyticsEnabled(e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-bronze focus-visible:outline-none"
                />
              </label>

              <label
                htmlFor="consent-marketing"
                className="flex cursor-pointer items-start justify-between gap-3 rounded-lg p-1 -m-1 focus-within:ring-2 focus-within:ring-bronze"
              >
                <span className="min-w-0">
                  <strong className="block text-charcoal">
                    Marketing (ad_storage, ad_user_data, ad_personalization)
                  </strong>
                  <span className="text-ink-muted">
                    Alleen gebruikt om de effectiviteit van campagnes en cadeaubonacties te meten.
                  </span>
                </span>
                <input
                  id="consent-marketing"
                  type="checkbox"
                  checked={marketingEnabled}
                  onChange={(e) => setMarketingEnabled(e.target.checked)}
                  className="mt-1 h-4 w-4 shrink-0 accent-bronze focus-visible:outline-none"
                />
              </label>
            </fieldset>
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
                ref={customizeTriggerRef}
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
      </div>
    </>
  );
}

export function CookiePreferencesTrigger({ label }: { label: string }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent(CONSENT_OPEN_EVENT));
        }
      }}
      className="rounded-sm text-xs text-ink-muted underline-offset-4 transition-colors hover:text-charcoal hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
    >
      {label}
    </button>
  );
}
