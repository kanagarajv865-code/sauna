import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import nlMessages from "../../apps/web/messages/nl.json";
import enMessages from "../../apps/web/messages/en.json";
import deMessages from "../../apps/web/messages/de.json";
import { DUTCH_SEO_REGIONS } from "../../apps/web/src/lib/seo";

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

const FORBIDDEN_TEMPLATE_PALETTE =
  /\b(purple|violet|fuchsia|pink|magenta)-(50|100|200|300|400|500|600|700|800|900|950)\b|#c2185b/i;

describe("EigenSauna homepage design, motion, and brand standards", () => {
  it("enforces brand-first Dutch positioning and main CTA without competitor copy", () => {
    expect(nlMessages.brand.name).toBe("EigenSauna");
    expect(nlMessages.brand.mainCta).toBe("Vind jouw perfecte privé sauna");
    expect(nlMessages.home.eyebrow).toContain("EigenSauna");
    expect(nlMessages.home.pillar1Body).not.toMatch(/PostgreSQL/i);
    expect(JSON.stringify(nlMessages.home)).not.toMatch(/privesauna\.nl/i);
  });

  it("keeps quiet-luxury palette free of purple/magenta templates across homepage modules", () => {
    const files = [
      "apps/web/src/app/[locale]/(storefront)/page.tsx",
      "apps/web/src/components/storefront/hero-backdrop.tsx",
      "apps/web/src/components/storefront/hero-search-form.tsx",
      "apps/web/src/components/storefront/atmosphere-artwork.tsx",
      "apps/web/src/components/storefront/booking-ritual-showcase.tsx",
      "apps/web/src/components/storefront/venue-visual.tsx",
    ];

    for (const file of files) {
      const content = readRepoFile(file);
      expect(content, `${file} must avoid purple/magenta template palette`).not.toMatch(
        FORBIDDEN_TEMPLATE_PALETTE,
      );
    }
  });

  it("renders a full-bleed hero with one backdrop composition and no Card spam", () => {
    const homePage = readRepoFile("apps/web/src/app/[locale]/(storefront)/page.tsx");
    const firstSectionMatch = homePage.match(/<section[\s\S]*?<\/section>/);
    expect(firstSectionMatch).not.toBeNull();
    const heroSection = firstSectionMatch![0];

    expect(heroSection).toContain("w-full");
    expect(heroSection).toContain("<HeroBackdrop />");
    expect(heroSection).toContain("<HeroSearchForm");
    expect(heroSection).toContain('brand("mainCta")');
    expect(heroSection).not.toContain("<Card");
  });

  it("ships intentional motion signatures with prefers-reduced-motion fallbacks", () => {
    const globalsCss = readRepoFile("apps/web/src/app/globals.css");
    const revealTsx = readRepoFile("apps/web/src/components/storefront/reveal.tsx");
    const ritualTsx = readRepoFile(
      "apps/web/src/components/storefront/booking-ritual-showcase.tsx",
    );

    expect(globalsCss).toContain(".es-steam-primary");
    expect(globalsCss).toContain(".es-hero-enter");
    expect(globalsCss).toContain(".es-reveal");
    expect(globalsCss).toContain(".es-panel-enter");
    expect(globalsCss).toContain("@media (prefers-reduced-motion: reduce)");

    expect(revealTsx).toContain("prefers-reduced-motion: reduce");
    expect(ritualTsx).toContain("motion-reduce:transition-none");
    expect(ritualTsx).toContain("es-panel-enter");
  });

  it("enforces WAI-ARIA tab focus management, localized aria labels, and unique SVG IDs", () => {
    const ritualTsx = readRepoFile(
      "apps/web/src/components/storefront/booking-ritual-showcase.tsx",
    );
    const searchFormTsx = readRepoFile(
      "apps/web/src/components/storefront/hero-search-form.tsx",
    );
    const venueVisualTsx = readRepoFile(
      "apps/web/src/components/storefront/venue-visual.tsx",
    );

    expect(ritualTsx).toContain('aria-orientation="vertical"');
    expect(ritualTsx).toContain("tabRefs.current[nextIndex]?.focus()");
    expect(ritualTsx).toContain("aria-controls={`ritual-panel-${step.id}`}");
    expect(ritualTsx).toContain("aria-selected={isActive}");

    expect(searchFormTsx).not.toContain('aria-label="Wis plaats"');
    expect(searchFormTsx).toContain("aria-label={clearPlaceLabel}");
    expect(nlMessages.home.clearPlaceAriaLabel).toBe("Wis plaats");
    expect(enMessages.home.clearPlaceAriaLabel).toBe("Clear location");
    expect(deMessages.home.clearPlaceAriaLabel).toBe("Ort löschen");

    expect(venueVisualTsx).toContain("React.useId()");
  });

  it("links homepage region cards exclusively to valid SEO region slugs", () => {
    const homePage = readRepoFile("apps/web/src/app/[locale]/(storefront)/page.tsx");
    const validSlugs = new Set(DUTCH_SEO_REGIONS.map((region) => region.slug));

    const regionBlockMatch = homePage.match(
      /const FEATURED_REGIONS = \[([\s\S]*?)\] as const;/,
    );
    expect(regionBlockMatch).not.toBeNull();

    const slugs = [...regionBlockMatch![1]!.matchAll(/slug:\s*"([^"]+)"/g)].map(
      (match) => match[1]!,
    );
    expect(slugs.length).toBeGreaterThanOrEqual(4);
    for (const slug of slugs) {
      expect(validSlugs.has(slug), `Unknown SEO region slug on homepage: ${slug}`).toBe(
        true,
      );
    }
  });
});
