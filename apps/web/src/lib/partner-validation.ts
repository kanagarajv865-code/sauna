import { z } from "zod";
import { ApiError, isSafeMediaImageUrl, localDateStringToDbDate } from "@privesauna/shared";

/**
 * Matches 00:00..23:59 or 24:00 strictly with full start/end anchors.
 */
export const HHMM_REGEX = /^(?:([01]\d|2[0-3]):[0-5]\d|24:00)$/;
export const LOCAL_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const safeImageUrlSchema = z
  .string()
  .trim()
  .min(1, "Afbeeldings-URL mag niet leeg zijn.")
  .max(500)
  .refine(isSafeMediaImageUrl, "Ongeldige afbeeldings-URL. Gebruik een uploadpad of https-URL.");

export const safeNullableImageUrlSchema = z
  .union([
    z.null(),
    z
      .string()
      .trim()
      .max(500)
      .transform((val) => (val === "" ? null : val))
      .refine(
        (val) => val === null || isSafeMediaImageUrl(val),
        "Ongeldige afbeeldings-URL. Gebruik een uploadpad of https-URL.",
      ),
  ]);

export function assertValidLocalDate(localDate: string): Date {
  if (!LOCAL_DATE_REGEX.test(localDate)) {
    throw new ApiError(400, "VALIDATION_ERROR", `Ongeldige datum "${localDate}".`);
  }
  try {
    return localDateStringToDbDate(localDate);
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", `Ongeldige kalenderdatum "${localDate}".`);
  }
}

export function assertValidScheduleWindow(input: {
  openLocalTime: string;
  closeLocalTime: string;
  isClosed: boolean;
  label?: string;
}): void {
  const prefix = input.label ? `${input.label}: ` : "";
  if (!HHMM_REGEX.test(input.openLocalTime) || !HHMM_REGEX.test(input.closeLocalTime)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `${prefix}Openingstijd en sluitingstijd moeten het formaat HH:mm hebben (of 24:00 voor sluitingstijd).`,
    );
  }
  if (!input.isClosed) {
    if (input.openLocalTime === "24:00") {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        `${prefix}Openingstijd mag niet 24:00 zijn.`,
      );
    }
    if (input.openLocalTime === input.closeLocalTime) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        `${prefix}Openingstijd en sluitingstijd mogen niet gelijk zijn.`,
      );
    }
  }
}

export function assertValidAvailabilityOverride(input: {
  localDate: string;
  isClosed: boolean;
  openLocalTime?: string | null;
  closeLocalTime?: string | null;
}): Date {
  const dbDate = assertValidLocalDate(input.localDate);
  if (!input.isClosed) {
    if (!input.openLocalTime || !input.closeLocalTime) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Vul zowel een openings- als sluitingstijd in voor een aangepaste openingsdag.",
      );
    }
    assertValidScheduleWindow({
      openLocalTime: input.openLocalTime,
      closeLocalTime: input.closeLocalTime,
      isClosed: false,
      label: `Afwijking ${input.localDate}`,
    });
  }
  return dbDate;
}

export function resolveAndValidateSuiteInvariants(
  existing: {
    minGuests: number;
    maxGuests: number;
    includedGuests: number;
    minDurationMins: number;
    maxDurationMins: number;
  },
  patch: {
    minGuests?: number;
    maxGuests?: number;
    includedGuests?: number;
    minDurationMins?: number;
    maxDurationMins?: number;
    durationOptions?: Array<{
      durationMins: number;
      includedGuests: number;
    }>;
  },
): { resolvedIncludedGuests?: number } {
  const nextMinGuests = patch.minGuests ?? existing.minGuests;
  const nextMaxGuests = patch.maxGuests ?? existing.maxGuests;
  const nextMinDurationMins = patch.minDurationMins ?? existing.minDurationMins;
  const nextMaxDurationMins = patch.maxDurationMins ?? existing.maxDurationMins;

  if (nextMinGuests > nextMaxGuests) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Minimum aantal gasten mag niet groter zijn dan het maximum aantal gasten.",
    );
  }
  if (nextMinDurationMins > nextMaxDurationMins) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Minimumduur mag niet langer zijn dan de maximumduur.",
    );
  }

  let resolvedIncludedGuests = patch.includedGuests;
  if (patch.includedGuests !== undefined) {
    if (patch.includedGuests < nextMinGuests || patch.includedGuests > nextMaxGuests) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Inbegrepen aantal gasten moet tussen het minimum en maximum aantal gasten liggen.",
      );
    }
  } else {
    const clamped = Math.max(nextMinGuests, Math.min(existing.includedGuests, nextMaxGuests));
    if (clamped !== existing.includedGuests) {
      resolvedIncludedGuests = clamped;
    }
  }

  if (patch.durationOptions) {
    for (const opt of patch.durationOptions) {
      if (opt.includedGuests > nextMaxGuests) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          `Duuroptie (${opt.durationMins} min): inbegrepen gasten (${opt.includedGuests}) mag niet groter zijn dan max. gasten (${nextMaxGuests}).`,
        );
      }
    }
  }

  return { resolvedIncludedGuests };
}

const ALLOWED_PARTNER_LOCATION_TRANSITIONS: Record<string, ReadonlySet<string>> = {
  DRAFT: new Set(["DRAFT", "PENDING_APPROVAL"]),
  PENDING_APPROVAL: new Set(["PENDING_APPROVAL", "DRAFT"]),
  REJECTED: new Set(["DRAFT", "PENDING_APPROVAL"]),
  PAUSED: new Set(["PAUSED", "PENDING_APPROVAL", "DRAFT"]),
  ACTIVE: new Set(["PAUSED"]),
};

export function assertValidPartnerLocationStatusTransition(
  currentStatus: string,
  nextStatus: "DRAFT" | "PENDING_APPROVAL" | "PAUSED",
): void {
  const allowed = ALLOWED_PARTNER_LOCATION_TRANSITIONS[currentStatus];
  if (!allowed || !allowed.has(nextStatus)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `Statuswijziging van ${currentStatus} naar ${nextStatus} is niet toegestaan.`,
    );
  }
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Validates an internal relative return path for browser OAuth redirects,
 * blocking open redirects (e.g., `//evil.com`, `https://evil.com`, `\/evil.com`).
 */
export function sanitizePartnerReturnPath(raw: string | null | undefined): string | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    hasControlChars(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Builds an absolute redirect URL against the configured application origin
 * (`NEXT_PUBLIC_APP_URL`) so reverse proxies cannot leak internal hosts via `request.url`.
 */
export function buildPartnerAppRedirectUrl(
  returnPath: string | null | undefined,
  appUrl: string,
  fallbackPath = "/partner/kalender",
): URL {
  const safePath = sanitizePartnerReturnPath(returnPath) ?? fallbackPath;
  const appOrigin = new URL(appUrl).origin;
  return new URL(safePath, appOrigin);
}

