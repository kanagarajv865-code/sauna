"use client";

import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import type { AuthInstance } from "./auth";

export const authClient = createAuthClient({
  plugins: [inferAdditionalFields<AuthInstance>()],
});
