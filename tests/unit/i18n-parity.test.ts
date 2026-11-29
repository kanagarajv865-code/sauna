import { describe, expect, it } from "vitest";
import nlMessages from "../../apps/web/messages/nl.json";
import enMessages from "../../apps/web/messages/en.json";
import deMessages from "../../apps/web/messages/de.json";

function collectKeys(obj: Record<string, unknown>, prefix = ""): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

describe("next-intl translation catalogs (nl, en, de)", () => {
  it("keeps identical translation key structure across nl, en, and de", () => {
    const nlKeys = collectKeys(nlMessages);
    const enKeys = collectKeys(enMessages);
    const deKeys = collectKeys(deMessages);

    expect(enKeys).toEqual(nlKeys);
    expect(deKeys).toEqual(nlKeys);
  });

  it("includes approved Dutch brand tagline and CTA in default nl locale", () => {
    expect(nlMessages.brand.tagline).toBe(
      "De beste privé sauna voor de beste prijs, eenvoudig online geboekt.",
    );
    expect(nlMessages.brand.mainCta).toBe("Vind jouw perfecte privé sauna");
    expect(nlMessages.home.eyebrow).toContain("EigenSauna");
    expect(nlMessages.home.availableTodayCta).toBeTruthy();
    expect(enMessages.home.availableTodayCta).toBeTruthy();
    expect(deMessages.home.availableTodayCta).toBeTruthy();
  });

  it("defines all notFound keys required by [locale]/not-found.tsx across nl, en, and de", () => {
    const requiredKeys = ["eyebrow", "title", "body", "ctaSearch", "ctaHome", "ctaGift"] as const;
    for (const messages of [nlMessages, enMessages, deMessages]) {
      for (const key of requiredKeys) {
        expect(messages.notFound[key]).toBeTruthy();
      }
    }
  });
});
