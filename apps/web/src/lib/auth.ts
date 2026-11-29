import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { z } from "zod";
import { prisma } from "@privesauna/db";
import { parseEnv } from "@privesauna/shared";
import { buildTrustedOrigins, shouldUseSecureCookies } from "./auth-config";

const env = parseEnv();
const localeSchema = z.enum(["nl", "en", "de"]);

export const auth = betterAuth({
  appName: "EigenSauna",
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: (request) => buildTrustedOrigins(env, request),
  secret: env.BETTER_AUTH_SECRET,
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 10,
  },
  user: {
    additionalFields: {
      platformRole: {
        type: "string",
        required: false,
        defaultValue: "CUSTOMER",
        input: false,
      },
      locale: {
        type: ["nl", "en", "de"] as const,
        required: false,
        defaultValue: "nl",
        validator: {
          input: localeSchema,
        },
      },
      mfaEnabled: {
        type: "boolean",
        required: false,
        defaultValue: false,
        input: false,
      },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7,
    updateAge: 60 * 60 * 24,
  },
  advanced: {
    useSecureCookies: shouldUseSecureCookies(env),
  },
  plugins: [nextCookies()],
});

export type AuthInstance = typeof auth;
