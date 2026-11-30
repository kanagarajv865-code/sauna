import { defineRouting } from "next-intl/routing";

export const LOCALE_COOKIE_NAME = "NEXT_LOCALE";

export const routing = defineRouting({
  locales: ["nl", "en", "de"] as const,
  defaultLocale: "nl",
  localePrefix: "as-needed",
  // Keep Dutch as the first-visit default regardless of OS Accept-Language;
  // explicit NEXT_LOCALE cookie selections are honored in middleware.ts.
  localeDetection: false,
  localeCookie: {
    name: LOCALE_COOKIE_NAME,
    maxAge: 60 * 60 * 24 * 365,
    sameSite: "lax",
  },
});

export type AppLocale = (typeof routing.locales)[number];
