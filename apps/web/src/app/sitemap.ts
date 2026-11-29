import type { MetadataRoute } from "next";
import { prisma } from "@privesauna/db";
import { parseEnv } from "@privesauna/shared";
import { routing } from "@/i18n/routing";
import { buildLocaleAlternates, buildLocalizedUrl } from "@/i18n/urls";
import { DUTCH_SEO_REGIONS } from "@/lib/seo";

export const dynamic = "force-dynamic";

function buildLocalizedEntries(
  baseUrl: string,
  pathname: string,
  lastModified: Date,
  priority: number,
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"],
): MetadataRoute.Sitemap {
  const languages = buildLocaleAlternates(baseUrl, pathname);

  return routing.locales.map((locale) => ({
    url: buildLocalizedUrl(baseUrl, locale, pathname),
    lastModified,
    changeFrequency,
    priority,
    alternates: { languages },
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = parseEnv().NEXT_PUBLIC_APP_URL.replace(/\/$/, "");
  const now = new Date();

  const entries: MetadataRoute.Sitemap = [
    ...buildLocalizedEntries(baseUrl, "/", now, 1.0, "daily"),
    ...buildLocalizedEntries(baseUrl, "/zoeken", now, 0.9, "hourly"),
    ...buildLocalizedEntries(baseUrl, "/cadeaubon", now, 0.8, "weekly"),
    ...buildLocalizedEntries(baseUrl, "/hoe-werkt-het", now, 0.75, "monthly"),
    ...buildLocalizedEntries(baseUrl, "/partner-worden", now, 0.75, "monthly"),
  ];

  for (const region of DUTCH_SEO_REGIONS) {
    entries.push(
      ...buildLocalizedEntries(baseUrl, `/regio/${region.slug}`, now, 0.85, "daily"),
    );
  }

  try {
    const locations = await prisma.location.findMany({
      where: {
        status: "ACTIVE",
        partnerOrg: { status: "ACTIVE" },
        suites: { some: { status: "ACTIVE" } },
      },
      select: { slug: true, updatedAt: true },
      take: 500,
    });
    for (const loc of locations) {
      entries.push(
        ...buildLocalizedEntries(baseUrl, `/sauna/${loc.slug}`, loc.updatedAt, 0.9, "daily"),
      );
    }
  } catch {
    // Graceful fallback during build-time generation without live DB
  }

  return entries;
}
