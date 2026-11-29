import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  enumerateLocalDatesInUtcInterval,
  EUROPE_AMSTERDAM_TZ,
  isDeclaredImageMimeCompatible,
  isSafeImageUrl,
  normalizeImageMime,
} from "@privesauna/shared";
import {
  isValidPartnerUploadFileName,
  isValidPartnerUploadOrgId,
  resolvePartnerUploadFilePath,
  sanitizePartnerUploadOrgId,
} from "../../apps/web/src/lib/partner-uploads";
import {
  assertValidAvailabilityOverride,
  assertValidPartnerLocationStatusTransition,
  assertValidScheduleWindow,
  buildPartnerAppRedirectUrl,
  HHMM_REGEX,
  resolveAndValidateSuiteInvariants,
  sanitizePartnerReturnPath,
} from "../../apps/web/src/lib/partner-validation";
import {
  buildCalendarDays,
  formatCalendarEventTimeForDay,
  getCalendarEventsForSuiteDay,
  parseAmsterdamDateTimeLocal,
} from "../../apps/web/src/lib/partner-calendar-helpers";

describe("Partner uploads — MIME normalization, URL safety & path containment", () => {
  it("normalizes legacy image MIME aliases and enforces magic-byte compatibility", () => {
    expect(normalizeImageMime("image/jpg")).toBe("image/jpeg");
    expect(normalizeImageMime("image/pjpeg")).toBe("image/jpeg");
    expect(normalizeImageMime("IMAGE/JPEG; charset=binary")).toBe("image/jpeg");
    expect(normalizeImageMime("image/x-png")).toBe("image/png");
    expect(normalizeImageMime("image/webp")).toBe("image/webp");
    expect(normalizeImageMime("image/svg+xml")).toBeNull();

    expect(isDeclaredImageMimeCompatible("image/jpg", "image/jpeg")).toBe(true);
    expect(isDeclaredImageMimeCompatible("IMAGE/PJPEG", "image/jpeg")).toBe(true);
    expect(isDeclaredImageMimeCompatible("", "image/png")).toBe(true);
    expect(isDeclaredImageMimeCompatible("application/octet-stream", "image/webp")).toBe(true);

    // Mismatched or non-image declarations must still be rejected
    expect(isDeclaredImageMimeCompatible("image/jpeg", "image/png")).toBe(false);
    expect(isDeclaredImageMimeCompatible("text/html", "image/jpeg")).toBe(false);
    expect(isDeclaredImageMimeCompatible("image/svg+xml", "image/png")).toBe(false);
  });

  it("blocks unsafe cover/gallery image URLs while allowing upload and https URLs", () => {
    expect(isSafeImageUrl("/api/v1/uploads/partner/org_1/1700000000000-abcdef012345.jpg")).toBe(true);
    expect(isSafeImageUrl("/uploads/partner/org_1/photo.webp")).toBe(true);
    expect(isSafeImageUrl("https://cdn.eigensauna.nl/suites/sauna.jpg")).toBe(true);
    expect(isSafeImageUrl("http://localhost:3000/api/v1/uploads/partner/a/b.png")).toBe(true);

    expect(isSafeImageUrl("")).toBe(false);
    expect(isSafeImageUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeImageUrl("data:image/svg+xml,<svg onload=alert(1)>")).toBe(false);
    expect(isSafeImageUrl("//evil.example/tracker.png")).toBe(false);
    expect(isSafeImageUrl("/valid\nheader-injection")).toBe(false);
  });

  it("validates upload segments and blocks path traversal", () => {
    const root = "/tmp/eigensauna-uploads-test";
    const validFile = "1732900000000-a1b2c3d4e5f6.jpg";

    expect(isValidPartnerUploadOrgId("org_123-abc")).toBe(true);
    expect(isValidPartnerUploadOrgId("../etc")).toBe(false);
    expect(isValidPartnerUploadOrgId("")).toBe(false);

    expect(isValidPartnerUploadFileName(validFile)).toBe(true);
    expect(isValidPartnerUploadFileName("../../etc/passwd")).toBe(false);
    expect(isValidPartnerUploadFileName("1732900000000-a1b2c3d4e5f6.svg")).toBe(false);

    const resolved = resolvePartnerUploadFilePath(root, "org_123", validFile);
    expect(resolved).toBe(path.resolve(root, "org_123", validFile));

    expect(resolvePartnerUploadFilePath(root, "..", validFile)).toBeNull();
    expect(resolvePartnerUploadFilePath(root, "org_123", "../secret.jpg")).toBeNull();

    expect(sanitizePartnerUploadOrgId("org_123")).toBe("org_123");
    expect(() => sanitizePartnerUploadOrgId("///")).toThrow();
  });
});

describe("Partner suites & locations — validation & invariants", () => {
  it("anchors HHMM_REGEX strictly so trailing/leading garbage is rejected", () => {
    expect(HHMM_REGEX.test("00:00")).toBe(true);
    expect(HHMM_REGEX.test("09:30")).toBe(true);
    expect(HHMM_REGEX.test("23:59")).toBe(true);
    expect(HHMM_REGEX.test("24:00")).toBe(true);

    // Regression: old ungrouped `/^([01]\d|2[0-3]):[0-5]\d|24:00$/` wrongly matched these!
    expect(HHMM_REGEX.test("09:00garbage")).toBe(false);
    expect(HHMM_REGEX.test("garbage24:00")).toBe(false);
    expect(HHMM_REGEX.test("24:01")).toBe(false);
    expect(HHMM_REGEX.test("9:00")).toBe(false);
  });

  it("validates weekly schedule windows and rejects identical open/close times", () => {
    expect(() =>
      assertValidScheduleWindow({ openLocalTime: "09:00", closeLocalTime: "23:00", isClosed: false }),
    ).not.toThrow();
    expect(() =>
      assertValidScheduleWindow({ openLocalTime: "21:00", closeLocalTime: "10:00", isClosed: false }),
    ).not.toThrow();
    expect(() =>
      assertValidScheduleWindow({ openLocalTime: "09:00", closeLocalTime: "09:00", isClosed: true }),
    ).not.toThrow();

    expect(() =>
      assertValidScheduleWindow({ openLocalTime: "09:00", closeLocalTime: "09:00", isClosed: false }),
    ).toThrow();
    expect(() =>
      assertValidScheduleWindow({ openLocalTime: "24:00", closeLocalTime: "23:00", isClosed: false }),
    ).toThrow();
  });

  it("requires open/close times for non-closed availability overrides and valid calendar dates", () => {
    expect(() =>
      assertValidAvailabilityOverride({
        localDate: "2026-12-25",
        isClosed: true,
        openLocalTime: null,
        closeLocalTime: null,
      }),
    ).not.toThrow();

    expect(() =>
      assertValidAvailabilityOverride({
        localDate: "2026-12-26",
        isClosed: false,
        openLocalTime: "10:00",
        closeLocalTime: "20:00",
      }),
    ).not.toThrow();

    // Non-closed override without times must fail instead of storing null-null
    expect(() =>
      assertValidAvailabilityOverride({
        localDate: "2026-12-26",
        isClosed: false,
        openLocalTime: null,
        closeLocalTime: null,
      }),
    ).toThrow();

    // Invalid calendar dates like Feb 31 must fail
    expect(() =>
      assertValidAvailabilityOverride({
        localDate: "2026-02-31",
        isClosed: true,
      }),
    ).toThrow();
  });

  it("enforces cross-field guest & duration invariants on suite PATCH", () => {
    const existing = {
      minGuests: 1,
      maxGuests: 6,
      includedGuests: 4,
      minDurationMins: 120,
      maxDurationMins: 240,
    };

    expect(() => resolveAndValidateSuiteInvariants(existing, { minGuests: 8 })).toThrow();
    expect(() => resolveAndValidateSuiteInvariants(existing, { maxDurationMins: 90 })).toThrow();
    expect(() => resolveAndValidateSuiteInvariants(existing, { includedGuests: 7 })).toThrow();
    expect(() =>
      resolveAndValidateSuiteInvariants(existing, {
        maxGuests: 3,
        durationOptions: [{ durationMins: 120, includedGuests: 4 }],
      }),
    ).toThrow();

    // Shrinking maxGuests without explicitly passing includedGuests clamps includedGuests safely
    const res = resolveAndValidateSuiteInvariants(existing, { maxGuests: 2 });
    expect(res.resolvedIncludedGuests).toBe(2);
  });

  it("validates allowed partner location status transitions", () => {
    expect(() => assertValidPartnerLocationStatusTransition("DRAFT", "PENDING_APPROVAL")).not.toThrow();
    expect(() => assertValidPartnerLocationStatusTransition("PAUSED", "PENDING_APPROVAL")).not.toThrow();
    expect(() => assertValidPartnerLocationStatusTransition("REJECTED", "PENDING_APPROVAL")).not.toThrow();
    expect(() => assertValidPartnerLocationStatusTransition("ACTIVE", "PAUSED")).not.toThrow();

    expect(() => assertValidPartnerLocationStatusTransition("ACTIVE", "DRAFT")).toThrow();
    expect(() => assertValidPartnerLocationStatusTransition("DRAFT", "PAUSED")).toThrow();
  });

  it("blocks open-redirect return paths for OAuth redirects and pins to NEXT_PUBLIC_APP_URL", () => {
    expect(sanitizePartnerReturnPath("/nl/partner/kalender")).toBe("/nl/partner/kalender");
    expect(sanitizePartnerReturnPath("/partner/kalender")).toBe("/partner/kalender");

    expect(sanitizePartnerReturnPath("//evil.com/phish")).toBeNull();
    expect(sanitizePartnerReturnPath("https://evil.com/phish")).toBeNull();
    expect(sanitizePartnerReturnPath("/\\evil.com")).toBeNull();
    expect(sanitizePartnerReturnPath("/partner/kalender\r\nSet-Cookie: a=b")).toBeNull();

    expect(
      buildPartnerAppRedirectUrl("/nl/partner/kalender", "https://eigensauna.nl").toString(),
    ).toBe("https://eigensauna.nl/nl/partner/kalender");
    expect(
      buildPartnerAppRedirectUrl("//evil.com/phish", "https://eigensauna.nl").toString(),
    ).toBe("https://eigensauna.nl/partner/kalender");
    expect(
      buildPartnerAppRedirectUrl(null, "https://eigensauna.nl/subpath").toString(),
    ).toBe("https://eigensauna.nl/partner/kalender");
  });
});

describe("Partner calendar — Amsterdam timezone, DST, multi-day spans & input safety", () => {
  it("expands multi-day UTC intervals to every local Amsterdam date without spilling over midnight", () => {
    // 2026-06-10 12:00 CEST (10:00Z) -> 2026-06-13 12:00 CEST (10:00Z)
    const dates = enumerateLocalDatesInUtcInterval(
      new Date("2026-06-10T10:00:00Z"),
      new Date("2026-06-13T10:00:00Z"),
      EUROPE_AMSTERDAM_TZ,
    );
    expect(dates).toEqual(["2026-06-10", "2026-06-11", "2026-06-12", "2026-06-13"]);

    // Exact full Amsterdam day: 2026-06-11 00:00 CEST (2026-06-10T22:00Z) -> 2026-06-12 00:00 CEST (2026-06-11T22:00Z)
    const exactDay = enumerateLocalDatesInUtcInterval(
      new Date("2026-06-10T22:00:00Z"),
      new Date("2026-06-11T22:00:00Z"),
      EUROPE_AMSTERDAM_TZ,
    );
    expect(exactDay).toEqual(["2026-06-11"]);

    // DST spring-forward weekend (2026-03-29)
    expect(addLocalDays("2026-03-28", 2, EUROPE_AMSTERDAM_TZ)).toBe("2026-03-30");
  });

  it("builds calendar days safely when date input is cleared or invalid", () => {
    expect(buildCalendarDays("", 7, "2026-06-10")).toEqual([
      "2026-06-10",
      "2026-06-11",
      "2026-06-12",
      "2026-06-13",
      "2026-06-14",
      "2026-06-15",
      "2026-06-16",
    ]);
    expect(buildCalendarDays("not-a-date", 3, "2026-03-28")).toEqual([
      "2026-03-28",
      "2026-03-29",
      "2026-03-30",
    ]);
  });

  it("buckets early-morning NL events and multi-day blocks onto the exact Amsterdam days", () => {
    const events = [
      {
        id: "ev-midnight",
        kind: "BOOKING",
        suiteId: "s1",
        title: "Late night booking",
        status: "CONFIRMED",
        // 2026-06-11 00:30 CEST -> 02:30 CEST (UTC date is 2026-06-10!)
        guestStartUtc: "2026-06-10T22:30:00.000Z",
        guestEndUtc: "2026-06-11T00:30:00.000Z",
      },
      {
        id: "ev-multiday",
        kind: "MANUAL_BLOCK",
        suiteId: "s1",
        title: "Renovatie",
        status: "ACTIVE",
        // 2026-06-10 14:00 CEST -> 2026-06-12 12:00 CEST
        guestStartUtc: "2026-06-10T12:00:00.000Z",
        guestEndUtc: "2026-06-12T10:00:00.000Z",
      },
    ];

    // On 2026-06-10: only multi-day block appears (NOT the 00:30 CEST June 11 booking!)
    expect(getCalendarEventsForSuiteDay(events, "s1", "2026-06-10").map((e) => e.id)).toEqual([
      "ev-multiday",
    ]);
    // On 2026-06-11: BOTH the 00:30 CEST booking AND the middle day of the multi-day block appear
    expect(getCalendarEventsForSuiteDay(events, "s1", "2026-06-11").map((e) => e.id)).toEqual([
      "ev-midnight",
      "ev-multiday",
    ]);
    // On 2026-06-12: final day of multi-day block appears
    expect(getCalendarEventsForSuiteDay(events, "s1", "2026-06-12").map((e) => e.id)).toEqual([
      "ev-multiday",
    ]);

    expect(
      formatCalendarEventTimeForDay(
        "2026-06-10T22:30:00.000Z",
        "2026-06-11T00:30:00.000Z",
        "2026-06-11",
      ),
    ).toBe("00:30–02:30");
    expect(
      formatCalendarEventTimeForDay(
        "2026-06-10T12:00:00.000Z",
        "2026-06-12T10:00:00.000Z",
        "2026-06-11",
      ),
    ).toBe("Hele dag");
    expect(
      formatCalendarEventTimeForDay(
        "2026-06-10T12:00:00.000Z",
        "2026-06-12T10:00:00.000Z",
        "2026-06-12",
      ),
    ).toBe("00:00–12:00");
  });

  it("formats midnight-ending and exact full-day blocks as 24:00 / Hele dag", () => {
    // Full Amsterdam day: 2026-06-11 00:00 CEST (2026-06-10T22:00Z) -> 2026-06-12 00:00 CEST (2026-06-11T22:00Z)
    expect(
      formatCalendarEventTimeForDay(
        "2026-06-10T22:00:00.000Z",
        "2026-06-11T22:00:00.000Z",
        "2026-06-11",
      ),
    ).toBe("Hele dag");

    // Late-night block ending at exact midnight: 2026-06-11 22:00 CEST -> 2026-06-12 00:00 CEST
    expect(
      formatCalendarEventTimeForDay(
        "2026-06-11T20:00:00.000Z",
        "2026-06-11T22:00:00.000Z",
        "2026-06-11",
      ),
    ).toBe("22:00–24:00");

    // Multi-day block ending at exact midnight: 2026-06-10 14:00 CEST -> 2026-06-12 00:00 CEST
    expect(
      formatCalendarEventTimeForDay(
        "2026-06-10T12:00:00.000Z",
        "2026-06-11T22:00:00.000Z",
        "2026-06-10",
      ),
    ).toBe("14:00–24:00");
    expect(
      formatCalendarEventTimeForDay(
        "2026-06-10T12:00:00.000Z",
        "2026-06-11T22:00:00.000Z",
        "2026-06-11",
      ),
    ).toBe("Hele dag");
  });

  it("parses datetime-local strings strictly in Europe/Amsterdam without throwing", () => {
    // Summer CEST (UTC+2)
    expect(parseAmsterdamDateTimeLocal("2026-06-15T14:00")?.toISOString()).toBe(
      "2026-06-15T12:00:00.000Z",
    );
    // Winter CET (UTC+1)
    expect(parseAmsterdamDateTimeLocal("2026-01-15T14:00")?.toISOString()).toBe(
      "2026-01-15T13:00:00.000Z",
    );
    expect(parseAmsterdamDateTimeLocal("")).toBeNull();
    expect(parseAmsterdamDateTimeLocal("not-valid")).toBeNull();
  });
});
