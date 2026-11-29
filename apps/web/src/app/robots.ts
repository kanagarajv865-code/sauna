import type { MetadataRoute } from "next";
import { parseEnv } from "@privesauna/shared";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/nl", "/en", "/de", "/nl/sauna/", "/nl/regio/", "/nl/cadeaubon"],
        disallow: [
          "/api/",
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
