import { describe, expect, it } from "vitest";
import {
  buildLocaleAlternates,
  buildLocaleSwitchHref,
  buildLocalizedPath,
  buildLocalizedUrl,
  isAppLocale,
  parseLocaleCookieHeader,
  resolveAppLocale,
  stripLocalePrefix,
} from "../../apps/web/src/i18n/urls";
import robots from "../../apps/web/src/app/robots";

describe("next-intl locale routing and canonical URL helpers", () => {
  it("validates and resolves supported locales (nl, en, de)", () => {
    expect(isAppLocale("nl")).toBe(true);
    expect(isAppLocale("en")).toBe(true);
    expect(isAppLocale("de")).toBe(true);
    expect(isAppLocale("fr")).toBe(false);
    expect(isAppLocale(undefined)).toBe(false);

    expect(resolveAppLocale("en")).toBe("en");
    expect(resolveAppLocale("de")).toBe("de");
    expect(resolveAppLocale("fr")).toBe("nl");
    expect(resolveAppLocale(null)).toBe("nl");
  });

  it("strips any leading locale prefix cleanly without corrupting non-locale segments", () => {
    expect(stripLocalePrefix("/")).toBe("/");
    expect(stripLocalePrefix("/nl")).toBe("/");
    expect(stripLocalePrefix("/nl/")).toBe("/");
    expect(stripLocalePrefix("/nl/hoe-werkt-het")).toBe("/hoe-werkt-het");
    expect(stripLocalePrefix("/en/sauna/veluwe-wellness")).toBe("/sauna/veluwe-wellness");
    expect(stripLocalePrefix("/de/regio/amsterdam")).toBe("/regio/amsterdam");
    expect(stripLocalePrefix("/en-us/page")).toBe("/en-us/page");
    expect(stripLocalePrefix("/netherlands")).toBe("/netherlands");
    expect(stripLocalePrefix("hoe-werkt-het")).toBe("/hoe-werkt-het");
  });

  it("builds as-needed localized paths (unprefixed default nl, prefixed en/de)", () => {
    expect(buildLocalizedPath("nl", "/")).toBe("/");
    expect(buildLocalizedPath("nl", "")).toBe("/");
    expect(buildLocalizedPath("nl", "/hoe-werkt-het")).toBe("/hoe-werkt-het");
    expect(buildLocalizedPath("nl", "/nl/hoe-werkt-het")).toBe("/hoe-werkt-het");

    expect(buildLocalizedPath("en", "/")).toBe("/en");
    expect(buildLocalizedPath("en", "/hoe-werkt-het")).toBe("/en/hoe-werkt-het");
    expect(buildLocalizedPath("en", "/de/hoe-werkt-het")).toBe("/en/hoe-werkt-het");

    expect(buildLocalizedPath("de", "/")).toBe("/de");
    expect(buildLocalizedPath("de", "/sauna/amsterdam-oasis")).toBe("/de/sauna/amsterdam-oasis");
  });

  it("builds canonical absolute URLs without /nl redirect paths", () => {
    expect(buildLocalizedUrl("https://eigensauna.nl/", "nl", "/")).toBe("https://eigensauna.nl/");
    expect(buildLocalizedUrl("https://eigensauna.nl", "nl", "/cadeaubon")).toBe(
      "https://eigensauna.nl/cadeaubon",
    );
    expect(buildLocalizedUrl("https://eigensauna.nl", "en", "/")).toBe("https://eigensauna.nl/en");
    expect(buildLocalizedUrl("https://eigensauna.nl", "en", "/cadeaubon")).toBe(
      "https://eigensauna.nl/en/cadeaubon",
    );
    expect(buildLocalizedUrl("https://eigensauna.nl", "de", "/regio/veluwe")).toBe(
      "https://eigensauna.nl/de/regio/veluwe",
    );
  });

  it("builds hreflang alternates including x-default aligned with as-needed routing", () => {
    expect(buildLocaleAlternates("https://eigensauna.nl", "/hoe-werkt-het")).toEqual({
      nl: "https://eigensauna.nl/hoe-werkt-het",
      en: "https://eigensauna.nl/en/hoe-werkt-het",
      de: "https://eigensauna.nl/de/hoe-werkt-het",
      "x-default": "https://eigensauna.nl/hoe-werkt-het",
    });

    expect(buildLocaleAlternates("https://eigensauna.nl", "/")).toEqual({
      nl: "https://eigensauna.nl/",
      en: "https://eigensauna.nl/en",
      de: "https://eigensauna.nl/de",
      "x-default": "https://eigensauna.nl/",
    });
  });

  it("preserves query string and hash when switching locales", () => {
    expect(buildLocaleSwitchHref("/zoeken", "?q=utrecht&guests=2", "#results")).toBe(
      "/zoeken?q=utrecht&guests=2#results",
    );
    expect(buildLocaleSwitchHref("/en/zoeken", "q=utrecht", "top")).toBe(
      "/zoeken?q=utrecht#top",
    );
    expect(buildLocaleSwitchHref("/de/boekingen/bk_1", "?stubPayment=paid", "")).toBe(
      "/boekingen/bk_1?stubPayment=paid",
    );
    expect(buildLocaleSwitchHref("/nl", "", "")).toBe("/");
  });

  it("parses NEXT_LOCALE from Cookie headers safely", () => {
    expect(parseLocaleCookieHeader(null)).toBeNull();
    expect(parseLocaleCookieHeader("")).toBeNull();
    expect(parseLocaleCookieHeader("foo=bar; NEXT_LOCALE=de; theme=dark")).toBe("de");
    expect(parseLocaleCookieHeader("NEXT_LOCALE=en")).toBe("en");
    expect(parseLocaleCookieHeader("NEXT_LOCALE=fr")).toBeNull();
    expect(parseLocaleCookieHeader("NEXT_LOCALE=%E0%A4%A")).toBeNull();
    expect(resolveAppLocale(parseLocaleCookieHeader("NEXT_LOCALE=%E0%A4%A"))).toBe("nl");
  });

  it("disallows both unprefixed default-locale and locale-prefixed private paths in robots.txt", () => {
    const config = robots();
    const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
    const disallow = rules[0]?.disallow;
    expect(Array.isArray(disallow)).toBe(true);
    expect(disallow).toContain("/admin");
    expect(disallow).toContain("/partner");
    expect(disallow).toContain("/account");
    expect(disallow).toContain("/boeken/");
    expect(disallow).toContain("/boekingen/");
    expect(disallow).toContain("/inloggen");
    expect(disallow).toContain("/*/admin");
    expect(disallow).toContain("/*/partner");
    expect(disallow).toContain("/*/account");
    expect(disallow).toContain("/*/boeken/");
    expect(disallow).toContain("/*/boekingen/");
    expect(disallow).toContain("/*/inloggen");
  });
});
