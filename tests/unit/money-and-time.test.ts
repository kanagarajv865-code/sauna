import { describe, expect, it } from "vitest";
import {
  calculateBpsCents,
  EUROPE_AMSTERDAM_TZ,
  formatAmsterdamDate,
  formatEuroCents,
  roundHalfUp,
} from "@privesauna/shared";

describe("Money and timezone primitives", () => {
  it("computes integer euro cents with half-up rounding", () => {
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(2.49)).toBe(2);
    expect(calculateBpsCents(11500, 1500)).toBe(1725);
    expect(formatEuroCents(11500, "nl-NL")).toContain("115,00");
  });

  it("formats UTC dates in explicit Europe/Amsterdam timezone", () => {
    expect(EUROPE_AMSTERDAM_TZ).toBe("Europe/Amsterdam");
    // 2026-07-01T22:30:00Z is 2026-07-02 00:30 CEST in Amsterdam
    const formatted = formatAmsterdamDate(new Date("2026-07-01T22:30:00.000Z"), "nl-NL");
    expect(formatted).toContain("02");
  });
});
