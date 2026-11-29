import { describe, expect, it } from "vitest";
import {
  formatDepositLabel,
  formatDurationLabel,
  formatShortDutchDate,
  pickPreviewSlots,
  projectNetherlandsPercent,
} from "../../apps/web/src/lib/storefront-shared";

describe("Search & browse editorial UI helpers", () => {
  it("picks evenly spaced unique preview slot times across the day", () => {
    const allSlots = [
      "09:00",
      "09:30",
      "10:00",
      "11:00",
      "13:00",
      "15:00",
      "17:30",
      "20:00",
      "09:00",
    ];
    const picked = pickPreviewSlots(allSlots, 4);
    expect(picked).toHaveLength(4);
    expect(picked[0]).toBe("09:00");
    expect(picked[picked.length - 1]).toBe("20:00");
    expect(new Set(picked).size).toBe(4);
  });

  it("handles limit <= 1 and small or empty slot lists safely without NaN indexing", () => {
    expect(pickPreviewSlots(["14:00", "11:00", "09:00"], 1)).toEqual(["09:00"]);
    expect(pickPreviewSlots(["14:00", "11:00"], 0)).toEqual([]);
    expect(pickPreviewSlots(["14:00", "11:00"], -2)).toEqual([]);
    expect(pickPreviewSlots(["14:00", "11:00", "14:00"], 4)).toEqual(["11:00", "14:00"]);
    expect(pickPreviewSlots([], 4)).toEqual([]);
  });

  it("formats duration labels cleanly including near-hour rounding edge cases", () => {
    expect(formatDurationLabel(0)).toBe("0 min");
    expect(formatDurationLabel(45)).toBe("45 min");
    expect(formatDurationLabel(60)).toBe("1 uur");
    expect(formatDurationLabel(61)).toBe("1 uur");
    expect(formatDurationLabel(62)).toBe("1 uur");
    expect(formatDurationLabel(90)).toBe("1,5 uur");
    expect(formatDurationLabel(117)).toBe("2 uur");
    expect(formatDurationLabel(118)).toBe("2 uur");
    expect(formatDurationLabel(119)).toBe("2 uur");
    expect(formatDurationLabel(120)).toBe("2 uur");
    expect(formatDurationLabel(150)).toBe("2,5 uur");
    expect(formatDurationLabel(180)).toBe("3 uur");
  });

  it("formats partial deposit labels accurately and omits 0% and 100% upfront payment", () => {
    expect(formatDepositLabel(0)).toBeNull();
    expect(formatDepositLabel(-500)).toBeNull();
    expect(formatDepositLabel(10000)).toBeNull();
    expect(formatDepositLabel(12000)).toBeNull();
    expect(formatDepositLabel(2500)).toBe("25% aanbetaling");
    expect(formatDepositLabel(1250)).toBe("12,5% aanbetaling");
    expect(formatDepositLabel(1225)).toBe("12,25% aanbetaling");
  });

  it("formats short Dutch dates cleanly", () => {
    const formatted = formatShortDutchDate("2026-12-04");
    expect(formatted).toContain("4");
    expect(formatted.toLowerCase()).toContain("dec");
  });

  it("projects Dutch coordinates cleanly inside map percentage bounds", () => {
    const utrecht = projectNetherlandsPercent(52.0907, 5.1214);
    const amsterdam = projectNetherlandsPercent(52.3676, 4.9041);
    const eindhoven = projectNetherlandsPercent(51.4416, 5.4697);

    expect(utrecht.leftPct).toBeGreaterThan(20);
    expect(utrecht.leftPct).toBeLessThan(80);
    expect(amsterdam.topPct).toBeLessThan(utrecht.topPct);
    expect(eindhoven.topPct).toBeGreaterThan(utrecht.topPct);
  });
});
