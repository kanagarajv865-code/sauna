import crypto from "node:crypto";

export interface RegionLandingSpec {
  slug: string;
  name: string;
  kind: "city" | "province" | "region";
  province: string;
  lat: number;
  lng: number;
  radiusKm: number;
  headline: string;
  metaDescription: string;
  intro: string;
}

export const DUTCH_SEO_REGIONS: readonly RegionLandingSpec[] = [
  {
    slug: "amsterdam",
    name: "Amsterdam",
    kind: "city",
    province: "Noord-Holland",
    lat: 52.3676,
    lng: 4.9041,
    radiusKm: 35,
    headline: "Privé sauna in Amsterdam & omgeving",
    metaDescription:
      "Vergelijk en boek een luxe privé sauna in Amsterdam en omstreken met live beschikbaarheid en transparante all-in prijzen via EigenSauna.",
    intro:
      "Even ontsnappen aan de drukte van de stad? Bekijk direct boekbare privé wellness suites rond Amsterdam met Finse sauna, jacuzzi en volledige privacy.",
  },
  {
    slug: "rotterdam",
    name: "Rotterdam",
    kind: "city",
    province: "Zuid-Holland",
    lat: 51.9244,
    lng: 4.4777,
    radiusKm: 35,
    headline: "Privé sauna in Rotterdam & Zuid-Holland",
    metaDescription:
      "Ontdek privé sauna suites in Rotterdam en omgeving. Live tijdslots, geen verborgen kosten en direct online gereserveerd via EigenSauna.",
    intro:
      "Van romantische wellness suites met hottub tot moderne privé spa's in de regio Rotterdam. Zie direct welke tijdslots vandaag of dit weekend vrij zijn.",
  },
  {
    slug: "utrecht",
    name: "Utrecht",
    kind: "city",
    province: "Utrecht",
    lat: 52.0907,
    lng: 5.1214,
    radiusKm: 35,
    headline: "Privé sauna in Utrecht & Midden-Nederland",
    metaDescription:
      "Boek jouw privé sauna in Utrecht met directe bevestiging en transparante tarieven op EigenSauna.",
    intro:
      "Centraal gelegen en makkelijk bereikbaar: ontdek rustige privé sauna locaties rond Utrecht met stoomcabine, infrarood en ruime schoonmaakbuffers tussen sessies.",
  },
  {
    slug: "eindhoven",
    name: "Eindhoven",
    kind: "city",
    province: "Noord-Brabant",
    lat: 51.4416,
    lng: 5.4697,
    radiusKm: 35,
    headline: "Privé sauna in Eindhoven & Noord-Brabant",
    metaDescription:
      "Reserveer eenvoudig een privé sauna in Eindhoven en Brabant via EigenSauna met realtime beschikbaarheid.",
    intro:
      "Brabantse gastvrijheid gecombineerd met complete privacy. Bekijk actuele beschikbaarheid voor privé sauna's en wellness suites rond Eindhoven.",
  },
  {
    slug: "veluwe",
    name: "Veluwe",
    kind: "region",
    province: "Gelderland",
    lat: 52.2112,
    lng: 5.8333,
    radiusKm: 45,
    headline: "Privé sauna op de Veluwe",
    metaDescription:
      "Ontspan midden in het groen: boek een privé sauna op de Veluwe met buitensauna, dompelbad of jacuzzi via EigenSauna.",
    intro:
      "Combineer een wandeling door de bossen met een besloten wellness-sessie op de Veluwe. Alle locaties bieden realtime beschikbaarheid en directe online betaling.",
  },
  {
    slug: "zuid-holland",
    name: "Zuid-Holland",
    kind: "province",
    province: "Zuid-Holland",
    lat: 52.0116,
    lng: 4.3571,
    radiusKm: 45,
    headline: "Privé sauna in Zuid-Holland",
    metaDescription:
      "Alle privé sauna suites in Zuid-Holland op één plek. Vergelijk faciliteiten, geverifieerde reviews en live tijdslots op EigenSauna.",
    intro:
      "Van kust tot polder: vergelijk privé wellness locaties in heel Zuid-Holland op faciliteiten, prijs en actuele beschikbaarheid.",
  },
  {
    slug: "gelderland",
    name: "Gelderland",
    kind: "province",
    province: "Gelderland",
    lat: 52.0452,
    lng: 5.8718,
    radiusKm: 50,
    headline: "Privé sauna in Gelderland",
    metaDescription:
      "Vind en boek een privé sauna in Gelderland via EigenSauna. Direct inzicht in vrije tijdslots en geverifieerde gastenreviews.",
    intro:
      "Geniet van volledige rust in Gelderse privé wellness suites met Finse sauna, infrarood, zwembad of bubbelbad.",
  },
  {
    slug: "noord-brabant",
    name: "Noord-Brabant",
    kind: "province",
    province: "Noord-Brabant",
    lat: 51.5719,
    lng: 5.0672,
    radiusKm: 50,
    headline: "Privé sauna in Noord-Brabant",
    metaDescription:
      "Reserveer jouw privé sauna in Noord-Brabant met directe bevestiging en heldere annuleringsvoorwaarden op EigenSauna.",
    intro:
      "Ontdek de mooiste privé sauna's van Noord-Brabant met heldere all-in prijzen inclusief btw en zonder verrassingen achteraf.",
  },
];

export function findSeoRegion(slug: string): RegionLandingSpec | null {
  const normalized = slug.trim().toLowerCase();
  return DUTCH_SEO_REGIONS.find((r) => r.slug === normalized) ?? null;
}

export function buildOrganizationJsonLd(baseUrl: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "EigenSauna",
    url: baseUrl,
    description:
      "De beste privé sauna voor de beste prijs, eenvoudig online geboekt in Nederland.",
  };
}

export function buildLocalBusinessJsonLd(input: {
  baseUrl: string;
  locale: string;
  slug: string;
  name: string;
  description: string;
  city: string;
  postcode: string;
  addressLine1: string;
  latitude: number | null;
  longitude: number | null;
  ratingAvg: number | null;
  reviewCount: number;
  minPriceCents: number | null;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "HealthAndBeautyBusiness",
    name: input.name,
    url: `${input.baseUrl}/${input.locale}/sauna/${input.slug}`,
    description: input.description,
    priceRange:
      input.minPriceCents !== null && input.minPriceCents > 0
        ? `€${Math.round(input.minPriceCents / 100)}+`
        : "€€",
    address: {
      "@type": "PostalAddress",
      streetAddress: input.addressLine1,
      postalCode: input.postcode,
      addressLocality: input.city,
      addressCountry: "NL",
    },
    ...(input.latitude !== null && input.longitude !== null
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: input.latitude,
            longitude: input.longitude,
          },
        }
      : {}),
    ...(input.ratingAvg !== null && input.reviewCount > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Math.round(input.ratingAvg * 10) / 10,
            reviewCount: input.reviewCount,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
  };
}

export function buildBreadcrumbJsonLd(items: Array<{ name: string; url: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

export function buildFaqJsonLd(faqs: Array<{ question: string; answer: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((faq) => ({
      "@type": "Question",
      name: faq.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: faq.answer,
      },
    })),
  };
}

export function computePromoDiscountCents(input: {
  subtotalCents: number;
  discountType: "PERCENT_BPS" | "FIXED_CENTS";
  value: number;
  minSubtotalCents: number;
}): { eligible: boolean; discountCents: number; finalCents: number; reason?: string } {
  const subtotal = Math.max(0, Math.round(input.subtotalCents));
  if (subtotal < input.minSubtotalCents) {
    return {
      eligible: false,
      discountCents: 0,
      finalCents: subtotal,
      reason: `Minimale besteding van €${(input.minSubtotalCents / 100).toFixed(2)} vereist.`,
    };
  }
  const rawDiscount =
    input.discountType === "PERCENT_BPS"
      ? Math.round((subtotal * input.value) / 10_000)
      : input.value;
  const discountCents = Math.min(subtotal, Math.max(0, rawDiscount));
  return {
    eligible: true,
    discountCents,
    finalCents: subtotal - discountCents,
  };
}

export function generateVoucherCode(): string {
  const bytes = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `ES-CADEAU-${bytes.slice(0, 4)}-${bytes.slice(4, 8)}`;
}

export function generateReferralCode(seedName?: string): string {
  const cleanPrefix = (seedName ?? "")
    .normalize("NFKD")
    .replace(/[^a-zA-Z]/g, "")
    .slice(0, 4)
    .toUpperCase();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return cleanPrefix.length >= 2 ? `ES-REF-${cleanPrefix}-${suffix}` : `ES-REF-${suffix}`;
}
