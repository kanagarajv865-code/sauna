import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { designTokens } from "@privesauna/ui";
import { buildContentSecurityPolicy } from "@privesauna/shared";
import { renderNotificationTemplate } from "@privesauna/notifications";

const FORBIDDEN_FONT_PATTERN =
  /\b(Inter|Roboto|Arial|Segoe UI|Helvetica Neue|system-ui|ui-sans-serif|ui-serif|ui-monospace)\b|-apple-system|BlinkMacSystemFont/i;

function readRepoFile(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

describe("expressive typography tokens & font policy", () => {
  it("configures self-hosted Fraunces Variable, Plus Jakarta Sans Variable, and IBM Plex Mono", () => {
    const tokensCss = readRepoFile("packages/ui/src/tokens.css");
    const layoutTsx = readRepoFile("apps/web/src/app/[locale]/layout.tsx");
    const tailwindConfig = readRepoFile("apps/web/tailwind.config.ts");

    expect(designTokens.typography.families.display).toBe("Fraunces Variable");
    expect(designTokens.typography.families.body).toBe("Plus Jakarta Sans Variable");
    expect(designTokens.typography.families.mono).toBe("IBM Plex Mono");

    expect(tokensCss).toContain('"Fraunces Variable"');
    expect(tokensCss).toContain('"Plus Jakarta Sans Variable"');
    expect(tokensCss).toContain('"IBM Plex Mono"');
    expect(tokensCss).toContain("--ps-font-serif-variation-display");

    expect(layoutTsx).toContain("@fontsource-variable/fraunces/full.css");
    expect(layoutTsx).toContain("@fontsource-variable/fraunces/full-italic.css");
    expect(layoutTsx).toContain("@fontsource-variable/plus-jakarta-sans");
    expect(layoutTsx).toContain("@fontsource/ibm-plex-mono/400.css");

    expect(tailwindConfig).toContain("var(--ps-font-serif)");
    expect(tailwindConfig).toContain("var(--ps-font-sans)");
    expect(tailwindConfig).toContain("var(--ps-font-mono)");
  });

  it("excludes Inter, Roboto, Arial, and system UI font stacks from tokens, CSS, and emails", () => {
    const tokensCss = readRepoFile("packages/ui/src/tokens.css");
    const globalsCss = readRepoFile("apps/web/src/app/globals.css");
    const email = renderNotificationTemplate("BOOKING_CONFIRMED_GUEST", "nl", {
      recipientName: "Sanne",
      bookingNumber: "PS-2611-8492",
      locationName: "Veluwe Ceder Studio",
      suiteName: "Suite Ceder",
      startUtc: new Date("2026-12-05T14:00:00Z"),
      totalCents: 14500,
    });

    expect(tokensCss).not.toMatch(FORBIDDEN_FONT_PATTERN);
    expect(globalsCss).not.toMatch(FORBIDDEN_FONT_PATTERN);
    expect(email.html).not.toMatch(FORBIDDEN_FONT_PATTERN);
    expect(email.html).toContain("Fraunces");
    expect(email.html).toContain("Plus Jakarta Sans");
    expect(email.html).toContain("tabular-nums");
  });

  it("keeps self-hosted font CSP intact without third-party font CDNs", () => {
    const csp = buildContentSecurityPolicy({ isProduction: true });
    expect(csp).toContain("font-src 'self' data:");
    expect(csp).not.toContain("fonts.gstatic.com");
    expect(csp).not.toContain("fonts.googleapis.com");
  });
});
