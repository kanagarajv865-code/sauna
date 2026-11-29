"use client";

import * as React from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  Input,
  Label,
} from "@privesauna/ui";
import { isAdminRole, type AuthPrincipal } from "@privesauna/shared";
import { authClient } from "@/lib/auth-client";
import { Link, useRouter } from "@/i18n/navigation";
import { sanitizeNextPath } from "@/lib/nav-utils";

interface AuthPanelProps {
  initialPrincipal: AuthPrincipal | null;
  nextPath?: string | null;
}

export { sanitizeNextPath };

export function AuthPanel({ initialPrincipal, nextPath }: AuthPanelProps) {
  const t = useTranslations("auth");
  const nav = useTranslations("nav");
  const rawLocale = useLocale();
  const locale: "nl" | "en" | "de" =
    rawLocale === "en" || rawLocale === "de" ? rawLocale : "nl";
  const router = useRouter();
  const safeNextPath = sanitizeNextPath(nextPath);

  const [mode, setMode] = React.useState<"login" | "register">("login");
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = name.trim();

    if (mode === "register" && normalizedName.length === 0) {
      setError(t("errorGeneric"));
      return;
    }

    setPending(true);

    try {
      if (mode === "login") {
        const res = await authClient.signIn.email({
          email: normalizedEmail,
          password,
        });
        if (res.error) {
          setError(res.error.message ?? t("errorGeneric"));
          return;
        }
      } else {
        const res = await authClient.signUp.email({
          name: normalizedName,
          email: normalizedEmail,
          password,
          locale,
        });
        if (res.error) {
          setError(res.error.message ?? t("errorGeneric"));
          return;
        }
      }
      setPassword("");
      if (safeNextPath) {
        router.push(safeNextPath);
      }
      router.refresh();
    } catch {
      setError(t("errorGeneric"));
    } finally {
      setPending(false);
    }
  }

  async function handleSignOut() {
    setError(null);
    setPending(true);
    try {
      const res = await authClient.signOut();
      if (res?.error) {
        setError(res.error.message ?? t("errorGeneric"));
        return;
      }
      setPassword("");
      router.refresh();
    } catch {
      setError(t("errorGeneric"));
    } finally {
      setPending(false);
    }
  }

  if (initialPrincipal) {
    const hasAdminAccess = isAdminRole(initialPrincipal.platformRole);
    const hasPartnerAccess = initialPrincipal.partnerMemberships.length > 0;

    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="font-serif text-xl font-medium leading-snug tracking-[-0.016em] text-charcoal">
              {t("signedInAs")}
            </h1>
            <Badge tone="bronze">{initialPrincipal.platformRole}</Badge>
          </div>
          <CardDescription className="break-all">
            {initialPrincipal.name} · {initialPrincipal.email}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="rounded-xl border border-border bg-surface p-4 text-sm">
            <p className="text-xs font-medium uppercase tracking-wider text-ink-muted">
              {t("partnerOrgsLabel")}
            </p>
            {initialPrincipal.partnerMemberships.length === 0 ? (
              <p className="mt-1 text-charcoal-soft">{t("noPartnerOrgs")}</p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {initialPrincipal.partnerMemberships.map((m) => (
                  <li key={m.partnerOrgId} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-charcoal">{m.partnerOrgTradeName}</span>
                    <Badge tone="sand">{m.role}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-3.5 py-2.5 text-sm text-terracotta"
            >
              {error}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-2.5">
            <Button asChild variant="outline" size="sm">
              <Link href="/">{nav("storefront")}</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/account">{nav("account")}</Link>
            </Button>
            {hasPartnerAccess ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/partner">{nav("partnerPortal")}</Link>
              </Button>
            ) : null}
            {hasAdminAccess ? (
              <Button asChild variant="outline" size="sm">
                <Link href="/admin">{nav("adminConsole")}</Link>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="charcoal"
              size="sm"
              disabled={pending}
              onClick={handleSignOut}
            >
              {nav("signOut")}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <h1 className="font-serif text-xl font-medium leading-snug tracking-[-0.016em] text-charcoal">
          {mode === "login" ? t("title") : t("registerTitle")}
        </h1>
        <CardDescription>
          {mode === "login" ? t("subtitle") : t("registerSubtitle")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "register" ? (
            <div className="space-y-1.5">
              <Label htmlFor="auth-name">{t("nameLabel")}</Label>
              <Input
                id="auth-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="auth-email">{t("emailLabel")}</Label>
            <Input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="auth-password">{t("passwordLabel")}</Label>
            <Input
              id="auth-password"
              type="password"
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
            />
          </div>

          {error ? (
            <div
              role="alert"
              className="rounded-lg border border-terracotta/40 bg-terracotta-soft px-3.5 py-2.5 text-sm text-terracotta"
            >
              {error}
            </div>
          ) : null}

          <Button type="submit" className="w-full" disabled={pending}>
            {mode === "login" ? t("signInButton") : t("registerButton")}
          </Button>

          <div className="pt-1 text-center">
            <button
              type="button"
              className="rounded-sm text-xs font-medium text-bronze-ink underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2"
              onClick={() => {
                setError(null);
                setMode(mode === "login" ? "register" : "login");
              }}
            >
              {mode === "login" ? t("switchToRegister") : t("switchToLogin")}
            </button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
