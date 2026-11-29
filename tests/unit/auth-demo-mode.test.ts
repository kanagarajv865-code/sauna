import { describe, expect, it } from "vitest";
import { parseEnv } from "@privesauna/shared";
import {
  buildTrustedOrigins,
  shouldUseSecureCookies,
} from "../../apps/web/src/lib/auth-config";

describe("Better Auth DEMO_MODE & environment configuration", () => {
  it("disables Secure cookies in development and in production DEMO_MODE over HTTP", () => {
    const devEnv = parseEnv({
      NODE_ENV: "development",
      DEMO_MODE: "true",
      BETTER_AUTH_URL: "http://localhost:3000",
    });
    expect(shouldUseSecureCookies(devEnv)).toBe(false);

    const prodDemoHttpEnv = parseEnv({
      NODE_ENV: "production",
      DEMO_MODE: "true",
      BETTER_AUTH_URL: "http://localhost:3000",
    });
    expect(shouldUseSecureCookies(prodDemoHttpEnv)).toBe(false);

    const prodDemoHttpsEnv = parseEnv({
      NODE_ENV: "production",
      DEMO_MODE: "true",
      BETTER_AUTH_URL: "https://demo.eigensauna.local",
    });
    expect(shouldUseSecureCookies(prodDemoHttpsEnv)).toBe(false);

    const prodHttpEnv = parseEnv({
      NODE_ENV: "production",
      DEMO_MODE: "false",
      BETTER_AUTH_URL: "http://localhost:3000",
    });
    expect(shouldUseSecureCookies(prodHttpEnv)).toBe(false);

    const prodHttpsEnv = parseEnv({
      NODE_ENV: "production",
      DEMO_MODE: "false",
      BETTER_AUTH_URL: "https://eigensauna.nl",
    });
    expect(shouldUseSecureCookies(prodHttpsEnv)).toBe(true);
  });

  it("trusts loopback aliases and same-host request origins in DEMO_MODE without trusting cross-origin Origin headers", () => {
    const demoEnv = parseEnv({
      NODE_ENV: "production",
      DEMO_MODE: "true",
      BETTER_AUTH_URL: "http://localhost:3000",
      NEXT_PUBLIC_APP_URL: "http://localhost:3000",
    });

    const staticOrigins = buildTrustedOrigins(demoEnv);
    expect(staticOrigins).toContain("http://localhost:3000");
    expect(staticOrigins).toContain("http://127.0.0.1:3000");
    expect(staticOrigins).toContain("http://[::1]:3000");

    const customPortRequest = new Request("http://127.0.0.1:3005/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        host: "127.0.0.1:3005",
        origin: "https://evil.example",
      },
    });
    const customPortOrigins = buildTrustedOrigins(demoEnv, customPortRequest);
    expect(customPortOrigins).toContain("http://127.0.0.1:3005");
    expect(customPortOrigins).toContain("http://localhost:3005");
    expect(customPortOrigins).not.toContain("https://evil.example");

    const proxiedRequest = new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "x-forwarded-host": "preview.eigensauna.dev",
        "x-forwarded-proto": "https",
        origin: "https://attacker.example",
      },
    });
    const proxiedOrigins = buildTrustedOrigins(demoEnv, proxiedRequest);
    expect(proxiedOrigins).toContain("https://preview.eigensauna.dev");
    expect(proxiedOrigins).not.toContain("https://attacker.example");
  });

  it("keeps trustedOrigins strictly locked to configured URLs in real production", () => {
    const prodEnv = parseEnv({
      NODE_ENV: "production",
      DEMO_MODE: "false",
      BETTER_AUTH_URL: "https://eigensauna.nl",
      NEXT_PUBLIC_APP_URL: "https://www.eigensauna.nl",
    });

    const req = new Request("https://eigensauna.nl/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        host: "spoofed.example.com",
        "x-forwarded-host": "spoofed-proxy.example.com",
        "x-forwarded-proto": "https",
      },
    });

    const origins = buildTrustedOrigins(prodEnv, req);
    expect(origins).toEqual([
      "https://eigensauna.nl",
      "https://www.eigensauna.nl",
    ]);
  });
});
