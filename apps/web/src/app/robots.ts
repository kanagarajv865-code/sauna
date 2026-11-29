import type { MetadataRoute } from "next";
import { parseEnv } from "@privesauna/shared";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/zoeken",
          "/sauna/",
          "/regio/",
          "/cadeaubon",
          "/hoe-werkt-het",
          "/partner-worden",
          "/en",
          "/de",
          "/en/partner-worden",
          "/de/partner-worden",
        ],
        disallow: [
          "/api/",
          "/admin",
          "/partner",
          "/account",
          "/boeken/",
          "/boekingen/",
          "/inloggen",
          "/*/admin",
          "/*/partner",
          "/*/account",
          "/*/boeken/",
          "/*/boekingen/",
          "/*/inloggen",
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
