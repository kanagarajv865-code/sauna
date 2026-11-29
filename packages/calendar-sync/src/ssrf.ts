import dns from "node:dns/promises";
import net from "node:net";
import { ApiError } from "@privesauna/shared";

export const ICAL_MAX_BYTES = 5 * 1024 * 1024; // 5 MB
export const ICAL_DEFAULT_TIMEOUT_MS = 10_000; // 10 seconds
export const ICAL_MAX_REDIRECTS = 3;

export type DnsLookupFn = (hostname: string) => Promise<readonly string[]>;

async function defaultDnsLookup(hostname: string): Promise<readonly string[]> {
  if (net.isIP(hostname) !== 0) {
    return [hostname];
  }
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((entry) => entry.address);
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const num = Number(part);
    if (num < 0 || num > 255) return null;
    value = (value << 8) | num;
  }
  return value >>> 0;
}

function inIpv4Cidr(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const baseInt = ipv4ToInt(baseIp);
  if (baseInt === null) return false;
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

/**
 * Checks whether an IPv4 or IPv6 address is private, loopback, link-local,
 * cloud metadata, multicast, CGNAT, or otherwise non-publicly routable.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  const family = net.isIP(ip);
  if (family === 0) {
    // Unparseable IP is treated as unsafe (fail-closed)
    return true;
  }

  if (family === 4) {
    const ipInt = ipv4ToInt(ip);
    if (ipInt === null) return true;
    return (
      inIpv4Cidr(ipInt, "0.0.0.0", 8) || // Current network / unspecified
      inIpv4Cidr(ipInt, "10.0.0.0", 8) || // RFC 1918 private
      inIpv4Cidr(ipInt, "100.64.0.0", 10) || // RFC 6598 CGNAT
      inIpv4Cidr(ipInt, "127.0.0.0", 8) || // Loopback
      inIpv4Cidr(ipInt, "169.254.0.0", 16) || // Link-local / AWS/GCP/Azure metadata
      inIpv4Cidr(ipInt, "172.16.0.0", 12) || // RFC 1918 private
      inIpv4Cidr(ipInt, "192.0.0.0", 24) || // IETF protocol assignments
      inIpv4Cidr(ipInt, "192.0.2.0", 24) || // TEST-NET-1
      inIpv4Cidr(ipInt, "192.168.0.0", 16) || // RFC 1918 private
      inIpv4Cidr(ipInt, "198.18.0.0", 15) || // Benchmarking
      inIpv4Cidr(ipInt, "198.51.100.0", 24) || // TEST-NET-2
      inIpv4Cidr(ipInt, "203.0.113.0", 24) || // TEST-NET-3
      inIpv4Cidr(ipInt, "224.0.0.0", 4) || // Multicast
      inIpv4Cidr(ipInt, "240.0.0.0", 4) // Reserved / broadcast
    );
  }

  // IPv6 handling (including IPv4-mapped IPv6 like ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (ip === "::" || ip === "::1") {
    return true;
  }

  // Check dotted IPv4-mapped IPv6 (::ffff:a.b.c.d)
  const v4MappedDotted = ip.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (v4MappedDotted?.[1]) {
    return isPrivateOrReservedIp(v4MappedDotted[1]);
  }

  // Check hex IPv4-mapped IPv6 (::ffff:7f00:0001)
  const v4MappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (v4MappedHex?.[1] && v4MappedHex?.[2]) {
    const hi = parseInt(v4MappedHex[1], 16);
    const lo = parseInt(v4MappedHex[2], 16);
    const dotted = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isPrivateOrReservedIp(dotted);
  }

  // Expand first hextet to check RFC 4193 (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  const firstSegment = ip.split(":")[0] ?? "";
  if (firstSegment !== "") {
    const firstWord = parseInt(firstSegment, 16);
    if (!Number.isNaN(firstWord)) {
      if ((firstWord & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
      if ((firstWord & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
      if ((firstWord & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    }
  }

  return false;
}

export interface ValidatedExternalUrl {
  normalizedUrl: string;
  hostname: string;
  resolvedIps: readonly string[];
}

/**
 * Normalizes (`webcal://` -> `https://`) and validates an external iCal feed URL
 * against SSRF attacks: HTTPS-only, no embedded credentials, no private/metadata DNS targets.
 */
export async function validateExternalCalendarUrl(
  rawUrl: string,
  options?: { dnsLookup?: DnsLookupFn },
): Promise<ValidatedExternalUrl> {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new ApiError(400, "INVALID_ICAL_URL", "iCal-URL mag niet leeg zijn.");
  }

  const rewritten = trimmed.replace(/^webcal:\/\//i, "https://");

  let parsed: URL;
  try {
    parsed = new URL(rewritten);
  } catch {
    throw new ApiError(400, "INVALID_ICAL_URL", "Ongeldige iCal-URL.");
  }

  if (parsed.protocol !== "https:") {
    throw new ApiError(
      400,
      "SSRF_PROTOCOL_REJECTED",
      "Alleen beveiligde https:// (of webcal://) iCal-feeds zijn toegestaan.",
    );
  }

  if (parsed.username || parsed.password) {
    throw new ApiError(
      400,
      "SSRF_CREDENTIALS_REJECTED",
      "iCal-URL mag geen ingesloten gebruikersnaam of wachtwoord bevatten.",
    );
  }

  if (parsed.port && parsed.port !== "443") {
    throw new ApiError(
      400,
      "SSRF_PORT_REJECTED",
      "Alleen standaard HTTPS-poort 443 is toegestaan voor iCal-feeds.",
    );
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    !hostname ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".internal") ||
    hostname.endsWith(".local")
  ) {
    throw new ApiError(
      400,
      "SSRF_HOST_REJECTED",
      "Interne of lokale hostnamen zijn niet toegestaan.",
    );
  }

  const lookup = options?.dnsLookup ?? defaultDnsLookup;
  let resolvedIps: readonly string[];
  try {
    resolvedIps = await lookup(hostname);
  } catch {
    throw new ApiError(
      400,
      "ICAL_DNS_RESOLUTION_FAILED",
      `Kon domeinnaam '${hostname}' niet resolven.`,
    );
  }

  if (resolvedIps.length === 0) {
    throw new ApiError(
      400,
      "ICAL_DNS_RESOLUTION_FAILED",
      `Geen IP-adressen gevonden voor '${hostname}'.`,
    );
  }

  for (const ip of resolvedIps) {
    if (isPrivateOrReservedIp(ip)) {
      throw new ApiError(
        400,
        "SSRF_PRIVATE_IP_REJECTED",
        "De iCal-URL verwijst naar een privé- of niet-publiek IP-adres en is geblokkeerd.",
      );
    }
  }

  return {
    normalizedUrl: parsed.toString(),
    hostname,
    resolvedIps,
  };
}

export interface SafeFetchResult {
  status: number;
  body: string;
  etag: string | null;
  lastModified: string | null;
  finalUrl: string;
}

/**
 * Fetches an external iCal URL safely:
 * - Validates initial URL and every redirect target against SSRF DNS/IP rules
 * - Disables automatic redirects (`redirect: 'manual'`, max 3 hops)
 * - Enforces timeout (`10s` default) and strict response byte cap (`5 MB`)
 */
export async function safeFetchExternalUrl(
  rawUrl: string,
  options?: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
    dnsLookup?: DnsLookupFn;
    fetchImpl?: typeof fetch;
  },
): Promise<SafeFetchResult> {
  const fetchFn = options?.fetchImpl ?? fetch;
  const timeoutMs = options?.timeoutMs ?? ICAL_DEFAULT_TIMEOUT_MS;
  const maxBytes = options?.maxBytes ?? ICAL_MAX_BYTES;
  const maxRedirects = options?.maxRedirects ?? ICAL_MAX_REDIRECTS;

  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await validateExternalCalendarUrl(currentUrl, {
      ...(options?.dnsLookup ? { dnsLookup: options.dnsLookup } : {}),
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      response = await fetchFn(validated.normalizedUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept: "text/calendar, text/plain;q=0.9, */*;q=0.1",
          "User-Agent": "EigenSaunaCalendarSync/1.0 (+https://eigensauna.nl)",
          ...(options?.headers ?? {}),
        },
      });
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        throw new ApiError(504, "ICAL_FETCH_TIMEOUT", "iCal-feed reageerde niet binnen de tijdslimiet.");
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 304) {
      return {
        status: 304,
        body: "",
        etag: response.headers.get("etag"),
        lastModified: response.headers.get("last-modified"),
        finalUrl: validated.normalizedUrl,
      };
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new ApiError(502, "ICAL_INVALID_REDIRECT", "Ongeldige redirect zonder Location-header.");
      }
      if (hop === maxRedirects) {
        throw new ApiError(502, "ICAL_TOO_MANY_REDIRECTS", "Te veel redirects bij ophalen van iCal-feed.");
      }
      currentUrl = new URL(location, validated.normalizedUrl).toString();
      continue;
    }

    const declaredLength = response.headers.get("content-length");
    if (declaredLength && Number(declaredLength) > maxBytes) {
      throw new ApiError(
        413,
        "ICAL_PAYLOAD_TOO_LARGE",
        `iCal-feed overschrijdt de maximale grootte van ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      );
    }

    let bodyText: string;
    if (response.body) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new ApiError(
              413,
              "ICAL_PAYLOAD_TOO_LARGE",
              `iCal-feed overschrijdt de maximale grootte van ${Math.round(maxBytes / (1024 * 1024))} MB.`,
            );
          }
          chunks.push(value);
        }
      }

      const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
      bodyText = merged.toString("utf8");
    } else {
      bodyText = await response.text();
      if (Buffer.byteLength(bodyText, "utf8") > maxBytes) {
        throw new ApiError(
          413,
          "ICAL_PAYLOAD_TOO_LARGE",
          `iCal-feed overschrijdt de maximale grootte van ${Math.round(maxBytes / (1024 * 1024))} MB.`,
        );
      }
    }

    return {
      status: response.status,
      body: bodyText,
      etag: response.headers.get("etag"),
      lastModified: response.headers.get("last-modified"),
      finalUrl: validated.normalizedUrl,
    };
  }

  throw new ApiError(502, "ICAL_TOO_MANY_REDIRECTS", "Te veel redirects bij ophalen van iCal-feed.");
}
