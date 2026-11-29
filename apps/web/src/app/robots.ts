import type { MetadataRoute } from "next";
import { parseEnv } from "@privesauna/shared";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/sauna/",
          "/regio/",
          "/cadeaubon",
          "/hoe-werkt-het",
          "/partner-worden",
          "/en",
          "/de",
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
