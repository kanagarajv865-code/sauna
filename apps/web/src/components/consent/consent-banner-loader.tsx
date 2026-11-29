"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import {
  buildGtagConsentPayload,
  CONSENT_OPEN_EVENT,
  CONSENT_STORAGE_KEY,
  createDefaultConsentState,
  parseStoredConsent,
  type ConsentModeV2State,
} from "@/lib/consent";

const LazyConsentBanner = dynamic(
  () => import("./consent-banner").then((mod) => mod.ConsentBanner),
  { ssr: false },
);

function syncConsentToDataLayer(state: ConsentModeV2State, mode: "default" | "update") {
  if (typeof window === "undefined") return;
  const win = window as Window & {
    dataLayer?: Array<unknown>;
    gtag?: (...args: unknown[]) => void;
  };
  win.dataLayer = win.dataLayer ?? [];
  const payload = buildGtagConsentPayload(state);
  if (typeof win.gtag === "function") {
    win.gtag("consent", mode, payload);
  } else {
    win.dataLayer.push(["consent", mode, payload]);
  }
}

/**
 * Defers loading the ConsentBanner UI chunk until either no preference is stored
 * or the user explicitly opens cookie settings, while syncing Consent Mode v2
 * defaults to `window.dataLayer` immediately on mount.
 */
export function ConsentBannerLoader({
  analyticsProvider,
}: {
  analyticsProvider: "stub" | "ga4" | "gtm";
}) {
  const [shouldLoad, setShouldLoad] = useState(false);
  const [initialOpen, setInitialOpen] = useState(false);

  useEffect(() => {
    const stored = parseStoredConsent(
      typeof window !== "undefined" ? window.localStorage.getItem(CONSENT_STORAGE_KEY) : null,
    );
    if (stored) {
      syncConsentToDataLayer(stored, "update");
    } else {
      syncConsentToDataLayer(createDefaultConsentState(), "default");
      setShouldLoad(true);
    }

    const onOpen = () => {
      setInitialOpen(true);
      setShouldLoad(true);
    };
    window.addEventListener(CONSENT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(CONSENT_OPEN_EVENT, onOpen);
  }, []);

  if (!shouldLoad) {
    return null;
  }

  return (
    <LazyConsentBanner
      analyticsProvider={analyticsProvider}
      initialOpen={initialOpen}
      syncOnMount={false}
    />
  );
}
