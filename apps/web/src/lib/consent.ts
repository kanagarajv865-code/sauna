export type ConsentGrant = "granted" | "denied";

export interface ConsentModeV2State {
  analytics_storage: ConsentGrant;
  ad_storage: ConsentGrant;
  ad_user_data: ConsentGrant;
  ad_personalization: ConsentGrant;
  functionality_storage: "granted";
  security_storage: "granted";
  updatedAt: string;
  version: 2;
}

export interface ConsentPreferencesInput {
  analytics: boolean;
  marketing: boolean;
}

export const CONSENT_STORAGE_KEY = "eigensauna_consent_v2";
export const CONSENT_OPEN_EVENT = "eigensauna:open-consent";

export function createDefaultConsentState(now: Date = new Date()): ConsentModeV2State {
  return {
    analytics_storage: "denied",
    ad_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    functionality_storage: "granted",
    security_storage: "granted",
    updatedAt: now.toISOString(),
    version: 2,
  };
}

export function buildConsentStateFromPreferences(
  prefs: ConsentPreferencesInput,
  now: Date = new Date(),
): ConsentModeV2State {
  const analyticsGrant: ConsentGrant = prefs.analytics ? "granted" : "denied";
  const marketingGrant: ConsentGrant = prefs.marketing ? "granted" : "denied";
  return {
    analytics_storage: analyticsGrant,
    ad_storage: marketingGrant,
    ad_user_data: marketingGrant,
    ad_personalization: marketingGrant,
    functionality_storage: "granted",
    security_storage: "granted",
    updatedAt: now.toISOString(),
    version: 2,
  };
}

export function buildGtagConsentPayload(state: ConsentModeV2State) {
  return {
    analytics_storage: state.analytics_storage,
    ad_storage: state.ad_storage,
    ad_user_data: state.ad_user_data,
    ad_personalization: state.ad_personalization,
    functionality_storage: state.functionality_storage,
    security_storage: state.security_storage,
  };
}

export function parseStoredConsent(raw: string | null | undefined): ConsentModeV2State | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ConsentModeV2State>;
    if (parsed.version !== 2) return null;
    const valid = (v: unknown): v is ConsentGrant => v === "granted" || v === "denied";
    if (
      !valid(parsed.analytics_storage) ||
      !valid(parsed.ad_storage) ||
      !valid(parsed.ad_user_data) ||
      !valid(parsed.ad_personalization)
    ) {
      return null;
    }
    return {
      analytics_storage: parsed.analytics_storage,
      ad_storage: parsed.ad_storage,
      ad_user_data: parsed.ad_user_data,
      ad_personalization: parsed.ad_personalization,
      functionality_storage: "granted",
      security_storage: "granted",
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
      version: 2,
    };
  } catch {
    return null;
  }
}

export interface AnalyticsStubConfig {
  provider: "stub" | "ga4" | "gtm";
  gaMeasurementId: string | null;
  gtmId: string | null;
  externalScriptsEnabled: boolean;
}

export function resolveAnalyticsStubConfig(env: {
  ANALYTICS_PROVIDER?: string;
  NEXT_PUBLIC_GA_MEASUREMENT_ID?: string;
  NEXT_PUBLIC_GTM_ID?: string;
}): AnalyticsStubConfig {
  const gaMeasurementId = env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || null;
  const gtmId = env.NEXT_PUBLIC_GTM_ID?.trim() || null;
  const provider =
    env.ANALYTICS_PROVIDER === "ga4" || env.ANALYTICS_PROVIDER === "gtm"
      ? env.ANALYTICS_PROVIDER
      : "stub";
  const externalScriptsEnabled =
    (provider === "ga4" && Boolean(gaMeasurementId)) ||
    (provider === "gtm" && Boolean(gtmId));

  return {
    provider,
    gaMeasurementId,
    gtmId,
    externalScriptsEnabled,
  };
}

export interface AnalyticsEventRecord {
  event: string;
  params: Record<string, unknown>;
  dispatched: boolean;
  reason: "granted" | "consent_denied";
  timestamp: string;
}

/**
 * Safe Consent Mode v2 event dispatcher.
 * Never loads third-party trackers when stubbed and blocks analytics events
 * whenever `analytics_storage !== "granted"`.
 */
export function recordAnalyticsEvent(
  event: string,
  params: Record<string, unknown>,
  consent: ConsentModeV2State,
  dataLayer?: Array<Record<string, unknown>>,
): AnalyticsEventRecord {
  const timestamp = new Date().toISOString();
  if (consent.analytics_storage !== "granted") {
    return {
      event,
      params,
      dispatched: false,
      reason: "consent_denied",
      timestamp,
    };
  }

  if (dataLayer) {
    dataLayer.push({ event, ...params, _consentMode: "v2" });
  }

  return {
    event,
    params,
    dispatched: true,
    reason: "granted",
    timestamp,
  };
}
