import dns from "node:dns/promises";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";
import type { LookupAddress, LookupOptions } from "node:dns";
import type { Transform } from "node:stream";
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

function isPrivateOrReservedIpv4Int(ipInt: number): boolean {
  return (
    inIpv4Cidr(ipInt, "0.0.0.0", 8) || // Current network / unspecified
    inIpv4Cidr(ipInt, "10.0.0.0", 8) || // RFC 1918 private
    inIpv4Cidr(ipInt, "100.64.0.0", 10) || // RFC 6598 CGNAT
    inIpv4Cidr(ipInt, "127.0.0.0", 8) || // Loopback
    inIpv4Cidr(ipInt, "169.254.0.0", 16) || // Link-local / AWS/GCP/Azure metadata
    inIpv4Cidr(ipInt, "172.16.0.0", 12) || // RFC 1918 private
    inIpv4Cidr(ipInt, "192.0.0.0", 24) || // IETF protocol assignments
    inIpv4Cidr(ipInt, "192.0.2.0", 24) || // TEST-NET-1
    inIpv4Cidr(ipInt, "192.88.99.0", 24) || // Deprecated 6to4 relay anycast (RFC 7526)
    inIpv4Cidr(ipInt, "192.168.0.0", 16) || // RFC 1918 private
    inIpv4Cidr(ipInt, "198.18.0.0", 15) || // Benchmarking
    inIpv4Cidr(ipInt, "198.51.100.0", 24) || // TEST-NET-2
    inIpv4Cidr(ipInt, "203.0.113.0", 24) || // TEST-NET-3
    inIpv4Cidr(ipInt, "224.0.0.0", 4) || // Multicast
    inIpv4Cidr(ipInt, "240.0.0.0", 4) // Reserved / broadcast (255.255.255.255)
  );
}

/**
 * Parses any valid IPv6 literal (including expanded, compressed `::`, leading zeros,
 * and embedded dotted IPv4 suffix) into 8 canonical 16-bit big-endian words.
 */
function parseIpv6Words(ip: string): Uint16Array | null {
  if (ip.includes("%")) {
    return null;
  }

  let normalized = ip;
  const lastColon = normalized.lastIndexOf(":");
  if (lastColon !== -1 && normalized.includes(".")) {
    const ipv4Suffix = normalized.slice(lastColon + 1);
    const v4Int = ipv4ToInt(ipv4Suffix);
    if (v4Int === null) return null;
    const hi = ((v4Int >>> 16) & 0xffff).toString(16);
    const lo = (v4Int & 0xffff).toString(16);
    normalized = `${normalized.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = normalized.split("::");
  if (doubleColonParts.length > 2) {
    return null;
  }

  const parseSegmentList = (part: string): number[] | null => {
    if (part === "") return [];
    const tokens = part.split(":");
    const nums: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      nums.push(parseInt(token, 16));
    }
    return nums;
  };

  if (doubleColonParts.length === 1) {
    const full = parseSegmentList(doubleColonParts[0]!);
    if (!full || full.length !== 8) return null;
    return Uint16Array.from(full);
  }

  const head = parseSegmentList(doubleColonParts[0]!);
  const tail = parseSegmentList(doubleColonParts[1]!);
  if (!head || !tail) return null;

  const missing = 8 - (head.length + tail.length);
  if (missing < 1) return null;

  const words = new Uint16Array(8);
  for (let i = 0; i < head.length; i++) {
    words[i] = head[i]!;
  }
  for (let i = 0; i < tail.length; i++) {
    words[head.length + missing + i] = tail[i]!;
  }
  return words;
}

/**
 * Checks whether an IPv4 or IPv6 address is private, loopback, link-local,
 * cloud metadata, NAT64/6to4/Teredo transition, multicast, CGNAT, or otherwise
 * non-publicly routable. Fail-closed on any unparseable address.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  const family = net.isIP(ip);
  if (family === 0) {
    return true;
  }

  if (family === 4) {
    const ipInt = ipv4ToInt(ip);
    if (ipInt === null) return true;
    return isPrivateOrReservedIpv4Int(ipInt);
  }

  const words = parseIpv6Words(ip);
  if (!words) {
    return true;
  }

  const w0 = words[0]!;
  const w1 = words[1]!;
  const w2 = words[2]!;
  const w3 = words[3]!;
  const w4 = words[4]!;
  const w5 = words[5]!;
  const w6 = words[6]!;
  const w7 = words[7]!;

  // IPv4-mapped IPv6 (::ffff:0:0/96) in any canonical or expanded representation
  if (w0 === 0 && w1 === 0 && w2 === 0 && w3 === 0 && w4 === 0 && w5 === 0xffff) {
    const v4Int = ((w6 << 16) | w7) >>> 0;
    return isPrivateOrReservedIpv4Int(v4Int);
  }

  // Fail-closed: only allow Global Unicast (2000::/3).
  // Automatically blocks ::/128, ::1/128, ::/96 (IPv4-compatible), ::ffff:0:0:0/96
  // (IPv4-translated), 64:ff9b::/96 & 64:ff9b:1::/48 (NAT64), 100::/64 (discard),
  // fc00::/7 (ULA), fe80::/10 (link-local), fec0::/10 (site-local), ff00::/8 (multicast).
  if ((w0 & 0xe000) !== 0x2000) {
    return true;
  }

  // Block IANA non-publicly-routable prefixes within 2000::/3:
  if (w0 === 0x2001 && (w1 & 0xfe00) === 0x0000) {
    return true; // 2001::/23 (Teredo 2001::/32, Benchmarking 2001:2::/48, ORCHID, IETF assignments)
  }
  if (w0 === 0x2001 && w1 === 0x0db8) {
    return true; // 2001:db8::/32 (Documentation)
  }
  if (w0 === 0x2002) {
    return true; // 2002::/16 (6to4 tunneling, embeds IPv4)
  }

  return false;
}

const INTERNAL_HOSTNAME_SUFFIXES = [
  ".localhost",
  ".internal",
  ".local",
  ".localdomain",
  ".arpa",
  ".lan",
  ".intranet",
  ".corp",
] as const;

export interface ValidatedExternalUrl {
  normalizedUrl: string;
  hostname: string;
  resolvedIps: readonly string[];
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Normalizes (`webcal://` -> `https://` when allowed) and validates an external iCal feed URL
 * against SSRF attacks: HTTPS-only, no embedded credentials, port 443 only, no internal
 * hostnames, and every resolved DNS record verified as publicly routable.
 */
export async function validateExternalCalendarUrl(
  rawUrl: string,
  options?: { dnsLookup?: DnsLookupFn; allowWebcal?: boolean },
): Promise<ValidatedExternalUrl> {
  const trimmed = rawUrl.trim();
  if (!trimmed || hasControlChars(trimmed)) {
    throw new ApiError(400, "INVALID_ICAL_URL", "iCal-URL mag niet leeg of ongeldig zijn.");
  }

  const allowWebcal = options?.allowWebcal ?? true;
  const rewritten = allowWebcal ? trimmed.replace(/^webcal:\/\//i, "https://") : trimmed;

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

  const rawHostname = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const hostname = rawHostname.replace(/\.+$/, "");
  const isIpLiteral = net.isIP(hostname) !== 0;

  if (
    !hostname ||
    hostname === "localhost" ||
    INTERNAL_HOSTNAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix)) ||
    (!isIpLiteral && !hostname.includes("."))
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

export type NodeLookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

export type NodeLookupFn = (
  hostname: string,
  options: LookupOptions,
  callback: NodeLookupCallback,
) => void;

/**
 * Builds a custom `dns.lookup` callback pinned strictly to pre-validated IPs.
 * Prevents DNS rebinding (TOCTOU) by ensuring the HTTP transport never performs
 * a second OS DNS lookup after `validateExternalCalendarUrl`.
 */
export function createPinnedDnsLookup(resolvedIps: readonly string[]): NodeLookupFn {
  const entries: LookupAddress[] = [];
  for (const ip of resolvedIps) {
    const family = net.isIP(ip);
    if ((family === 4 || family === 6) && !isPrivateOrReservedIp(ip)) {
      entries.push({ address: ip, family });
    }
  }

  return (_hostname, options, callback) => {
    const requestedFamily = typeof options === "number" ? options : options?.family;
    const filtered =
      requestedFamily === 4 || requestedFamily === 6
        ? entries.filter((e) => e.family === requestedFamily)
        : entries;

    if (filtered.length === 0) {
      const err = new Error("No validated public IP matches requested address family") as NodeJS.ErrnoException;
      err.code = "ENOTFOUND";
      callback(err, "");
      return;
    }

    if (typeof options === "object" && options?.all) {
      callback(null, filtered);
      return;
    }

    const chosen = filtered[0]!;
    callback(null, chosen.address, chosen.family);
  };
}

export interface SafeFetchResult {
  status: number;
  body: string;
  etag: string | null;
  lastModified: string | null;
  finalUrl: string;
}

const STRIPPED_CROSS_ORIGIN_HEADERS = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
  "if-none-match",
  "if-modified-since",
]);

function filterRequestHeaders(
  headers: Record<string, string> | undefined,
  isCrossOriginRedirect: boolean,
): Record<string, string> {
  if (!headers) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (isCrossOriginRedirect && STRIPPED_CROSS_ORIGIN_HEADERS.has(k.toLowerCase())) {
      continue;
    }
    result[k] = v;
  }
  return result;
}

function payloadTooLargeError(maxBytes: number): ApiError {
  return new ApiError(
    413,
    "ICAL_PAYLOAD_TOO_LARGE",
    `iCal-feed overschrijdt de maximale grootte van ${Math.max(1, Math.round(maxBytes / (1024 * 1024)))} MB.`,
  );
}

function timeoutError(): ApiError {
  return new ApiError(504, "ICAL_FETCH_TIMEOUT", "iCal-feed reageerde niet binnen de tijdslimiet.");
}

interface RawTransportResponse {
  status: number;
  headers: { get(name: string): string | null };
  bodyText: string;
}

function pinnedHttpsGet(input: {
  url: string;
  hostname: string;
  resolvedIps: readonly string[];
  headers: Record<string, string>;
  remainingMs: number;
  maxBytes: number;
}): Promise<RawTransportResponse> {
  return new Promise((resolve, reject) => {
    if (input.remainingMs <= 0) {
      reject(timeoutError());
      return;
    }

    let settled = false;
    const finishResolve = (value: RawTransportResponse) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const finishReject = (err: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    };

    const parsed = new URL(input.url);
    const isIpLiteral = net.isIP(input.hostname) !== 0;

    const req = https.request(
      {
        protocol: parsed.protocol,
        hostname: input.hostname,
        port: parsed.port ? Number(parsed.port) : 443,
        path: `${parsed.pathname}${parsed.search}`,
        method: "GET",
        agent: false,
        rejectUnauthorized: true,
        ...(isIpLiteral ? {} : { servername: input.hostname }),
        lookup: createPinnedDnsLookup(input.resolvedIps),
        headers: {
          ...input.headers,
          "Accept-Encoding": "identity",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        const getHeader = (name: string): string | null => {
          const val = res.headers[name.toLowerCase()];
          if (Array.isArray(val)) return val.join(", ");
          return typeof val === "string" ? val : null;
        };

        if (status === 304 || (status >= 300 && status < 400)) {
          res.resume();
          finishResolve({
            status,
            headers: { get: getHeader },
            bodyText: "",
          });
          return;
        }

        const declaredLength = getHeader("content-length");
        if (declaredLength && Number(declaredLength) > input.maxBytes) {
          res.destroy();
          req.destroy();
          finishReject(payloadTooLargeError(input.maxBytes));
          return;
        }

        const encoding = (getHeader("content-encoding") ?? "").trim().toLowerCase();
        let decoder: Transform | null = null;
        if (encoding === "gzip" || encoding === "x-gzip") {
          decoder = zlib.createGunzip();
        } else if (encoding === "deflate") {
          decoder = zlib.createInflate();
        } else if (encoding === "br") {
          decoder = zlib.createBrotliDecompress();
        } else if (encoding !== "" && encoding !== "identity") {
          res.destroy();
          req.destroy();
          finishReject(
            new ApiError(502, "ICAL_UNSUPPORTED_ENCODING", "Niet-ondersteunde compressie voor iCal-feed."),
          );
          return;
        }

        let wireBytes = 0;
        let decodedBytes = 0;
        const chunks: Buffer[] = [];

        const abortOversized = () => {
          res.destroy();
          decoder?.destroy();
          req.destroy();
          finishReject(payloadTooLargeError(input.maxBytes));
        };

        res.on("data", (chunk: Buffer) => {
          wireBytes += chunk.byteLength;
          if (wireBytes > input.maxBytes) {
            abortOversized();
          }
        });

        const targetStream = decoder ? res.pipe(decoder) : res;
        targetStream.on("data", (chunk: Buffer) => {
          decodedBytes += chunk.byteLength;
          if (decodedBytes > input.maxBytes) {
            abortOversized();
            return;
          }
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });

        targetStream.on("end", () => {
          finishResolve({
            status,
            headers: { get: getHeader },
            bodyText: Buffer.concat(chunks).toString("utf8"),
          });
        });

        targetStream.on("error", (err) => {
          req.destroy();
          finishReject(err);
        });
        res.on("error", (err) => {
          decoder?.destroy();
          req.destroy();
          finishReject(err);
        });
      },
    );

    // Defense-in-depth: verify the actual connected peer IP is publicly routable
    req.on("socket", (socket) => {
      const verifyPeerAddress = () => {
        const remote = socket.remoteAddress;
        if (!remote || isPrivateOrReservedIp(remote)) {
          const err = new ApiError(
            400,
            "SSRF_PRIVATE_IP_REJECTED",
            "De iCal-URL verwijst naar een privé- of niet-publiek IP-adres en is geblokkeerd.",
          );
          socket.destroy(err);
          req.destroy(err);
          finishReject(err);
        }
      };
      if (socket.remoteAddress) {
        verifyPeerAddress();
      } else {
        socket.once("connect", verifyPeerAddress);
      }
    });

    const timer = setTimeout(() => {
      req.destroy(timeoutError());
      finishReject(timeoutError());
    }, input.remainingMs);

    req.on("error", (err) => {
      finishReject(err);
    });

    req.end();
  });
}

async function fetchWithDeadline(input: {
  fetchFn: typeof fetch;
  url: string;
  headers: Record<string, string>;
  remainingMs: number;
  maxBytes: number;
}): Promise<RawTransportResponse> {
  if (input.remainingMs <= 0) {
    throw timeoutError();
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.remainingMs);

  let response: Response;
  try {
    response = await input.fetchFn(input.url, {
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
      headers: input.headers,
    });

    if (response.status === 304 || (response.status >= 300 && response.status < 400)) {
      await response.body?.cancel().catch(() => undefined);
      return {
        status: response.status,
        headers: response.headers,
        bodyText: "",
      };
    }

    const declaredLength = response.headers.get("content-length");
    if (declaredLength && Number(declaredLength) > input.maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      throw payloadTooLargeError(input.maxBytes);
    }

    let bodyText: string;
    if (response.body) {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      let abortListener: (() => void) | null = null;
      const abortPromise = new Promise<never>((_resolve, reject) => {
        if (controller.signal.aborted) {
          reject(timeoutError());
          return;
        }
        abortListener = () => {
          reject(timeoutError());
          void reader.cancel().catch(() => undefined);
        };
        controller.signal.addEventListener("abort", abortListener, { once: true });
      });
      // Prevent unhandled rejection if abort fires after the stream finishes
      abortPromise.catch(() => undefined);

      try {
        while (true) {
          if (controller.signal.aborted) {
            throw timeoutError();
          }
          const { done, value } = await Promise.race([reader.read(), abortPromise]);
          if (controller.signal.aborted) {
            throw timeoutError();
          }
          if (done) break;
          if (value) {
            totalBytes += value.byteLength;
            if (totalBytes > input.maxBytes) {
              await reader.cancel().catch(() => undefined);
              throw payloadTooLargeError(input.maxBytes);
            }
            chunks.push(value);
          }
        }
      } finally {
        if (abortListener) {
          controller.signal.removeEventListener("abort", abortListener);
        }
      }

      bodyText = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
    } else {
      bodyText = await response.text();
      if (Buffer.byteLength(bodyText, "utf8") > input.maxBytes) {
        throw payloadTooLargeError(input.maxBytes);
      }
    }

    return {
      status: response.status,
      headers: response.headers,
      bodyText,
    };
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }
    if (error instanceof Error && error.name === "AbortError") {
      throw timeoutError();
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches an external iCal URL safely:
 * - Validates initial URL and every redirect target against SSRF DNS/IP rules
 * - Pins the HTTPS socket to the pre-validated IP(s) (blocks DNS rebinding / TOCTOU)
 * - Disables automatic redirects (`redirect: 'manual'`, max 3 hops, strips sensitive headers cross-origin)
 * - Enforces a single total timeout across redirects + body streaming (`10s` default)
 * - Enforces strict response byte cap (`5 MB`) on both wire and decoded bytes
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
  const timeoutMs = options?.timeoutMs ?? ICAL_DEFAULT_TIMEOUT_MS;
  const maxBytes = options?.maxBytes ?? ICAL_MAX_BYTES;
  const maxRedirects = options?.maxRedirects ?? ICAL_MAX_REDIRECTS;
  const deadlineMs = Date.now() + timeoutMs;

  let currentUrl = rawUrl;
  let initialOrigin: string | null = null;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validated = await validateExternalCalendarUrl(currentUrl, {
      ...(options?.dnsLookup ? { dnsLookup: options.dnsLookup } : {}),
      allowWebcal: hop === 0,
    });

    const currentOrigin = new URL(validated.normalizedUrl).origin;
    if (initialOrigin === null) {
      initialOrigin = currentOrigin;
    }
    const isCrossOriginRedirect = hop > 0 && currentOrigin !== initialOrigin;
    const remainingMs = deadlineMs - Date.now();

    const requestHeaders: Record<string, string> = {
      Accept: "text/calendar, text/plain;q=0.9, */*;q=0.1",
      "User-Agent": "EigenSaunaCalendarSync/1.0 (+https://eigensauna.nl)",
      ...filterRequestHeaders(options?.headers, isCrossOriginRedirect),
    };

    const response = options?.fetchImpl
      ? await fetchWithDeadline({
          fetchFn: options.fetchImpl,
          url: validated.normalizedUrl,
          headers: requestHeaders,
          remainingMs,
          maxBytes,
        })
      : await pinnedHttpsGet({
          url: validated.normalizedUrl,
          hostname: validated.hostname,
          resolvedIps: validated.resolvedIps,
          headers: requestHeaders,
          remainingMs,
          maxBytes,
        });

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
      try {
        currentUrl = new URL(location, validated.normalizedUrl).toString();
      } catch {
        throw new ApiError(502, "ICAL_INVALID_REDIRECT", "Ongeldige redirect-URL in Location-header.");
      }
      continue;
    }

    return {
      status: response.status,
      body: response.bodyText,
      etag: response.headers.get("etag"),
      lastModified: response.headers.get("last-modified"),
      finalUrl: validated.normalizedUrl,
    };
  }

  throw new ApiError(502, "ICAL_TOO_MANY_REDIRECTS", "Te veel redirects bij ophalen van iCal-feed.");
}
