"use client";

import { Suspense, useRef, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { usePathname, useRouter } from "@/i18n/navigation";
import { LOCALE_COOKIE_NAME, type AppLocale } from "@/i18n/routing";
import { buildLocaleSwitchHref } from "@/i18n/urls";
import { getNextRovingIndex } from "@/lib/a11y";
import { LOCALE_OPTIONS } from "@/lib/nav-utils";

export interface LocaleSwitcherProps {
  variant?: "compact" | "expanded";
  ariaLabel?: string;
}

function GlobeIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M2.8 10h14.4M10 2.5c2 2 3 4.6 3 7.5s-1 5.5-3 7.5M10 2.5c-2 2-3 4.6-3 7.5s1 5.5 3 7.5"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
    </svg>
  );
}

function LocaleSwitcherInner({
  variant = "compact",
  ariaLabel,
}: LocaleSwitcherProps) {
  const currentLocale = useLocale() as AppLocale;
  const t = useTranslations("localeSwitcher");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const groupAriaLabel = ariaLabel ?? t("label");
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleSelect(nextLocale: AppLocale) {
    if (nextLocale === currentLocale || isPending) {
      return;
    }
    if (typeof document !== "undefined") {
      const secureAttr = window.location.protocol === "https:" ? "; Secure" : "";
      document.cookie = `${LOCALE_COOKIE_NAME}=${nextLocale}; Path=/; Max-Age=31536000; SameSite=Lax${secureAttr}`;
    }
    const search =
      typeof window !== "undefined" && window.location.search
        ? window.location.search
        : searchParams.toString();
    const hash = typeof window !== "undefined" ? window.location.hash : "";
    const target = buildLocaleSwitchHref(pathname, search, hash);
    startTransition(() => {
      router.replace(target, { locale: nextLocale });
    });
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const nextIdx = getNextRovingIndex(event.key, index, LOCALE_OPTIONS.length, "horizontal");
    if (nextIdx === null) return;
    event.preventDefault();
    buttonRefs.current[nextIdx]?.focus();
  }

  if (variant === "expanded") {
    return (
      <div
        className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-surface p-1"
        role="group"
        aria-label={groupAriaLabel}
        aria-busy={isPending}
      >
        {LOCALE_OPTIONS.map((option, index) => {
          const active = option.code === currentLocale;
          return (
            <button
              key={option.code}
              ref={(el) => {
                buttonRefs.current[index] = el;
              }}
              type="button"
              lang={option.code}
              disabled={isPending}
              aria-pressed={active}
              onClick={() => handleSelect(option.code)}
              onKeyDown={(e) => handleKeyDown(e, index)}
              className={
                active
                  ? "flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-charcoal px-2.5 py-2 text-xs font-medium text-canvas shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
                  : "flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium text-charcoal-soft transition-all hover:bg-surface-elevated hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
              }
            >
              <span className="text-[10px] font-semibold tracking-wider opacity-80">
                {option.shortLabel}
              </span>
              <span>{option.nativeName}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className={`inline-flex items-center gap-0.5 rounded-full border border-border bg-surface/90 p-0.5 text-xs transition-opacity ${
        isPending ? "opacity-70" : ""
      }`}
      role="group"
      aria-label={groupAriaLabel}
      aria-busy={isPending}
    >
      <span className="pl-2 pr-1 text-ink-muted" aria-hidden="true">
        <GlobeIcon className="h-3.5 w-3.5" />
      </span>
      {LOCALE_OPTIONS.map((option, index) => {
        const active = option.code === currentLocale;
        return (
          <button
            key={option.code}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            lang={option.code}
            title={option.nativeName}
            disabled={isPending}
            aria-label={option.nativeName}
            aria-pressed={active}
            onClick={() => handleSelect(option.code)}
            onKeyDown={(e) => handleKeyDown(e, index)}
            className={
              active
                ? "rounded-full bg-charcoal px-2.5 py-1 font-medium tracking-wide text-canvas shadow-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
                : "rounded-full px-2.5 py-1 font-medium tracking-wide text-ink-muted transition-all hover:bg-surface-elevated/80 hover:text-charcoal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-1 focus-visible:ring-offset-surface"
            }
          >
            {option.shortLabel}
          </button>
        );
      })}
    </div>
  );
}

function LocaleSwitcherFallback({ variant = "compact" }: LocaleSwitcherProps) {
  if (variant === "expanded") {
    return (
      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-border bg-surface p-1 text-xs text-ink-muted">
        {LOCALE_OPTIONS.map((option) => (
          <span
            key={option.code}
            className="flex items-center justify-center rounded-lg px-3 py-2 font-medium"
          >
            {option.nativeName}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className="inline-flex items-center gap-0.5 rounded-full border border-border bg-surface/90 p-0.5 text-xs text-ink-muted">
      <span className="pl-2 pr-1" aria-hidden="true">
        <GlobeIcon className="h-3.5 w-3.5" />
      </span>
      {LOCALE_OPTIONS.map((option) => (
        <span key={option.code} className="rounded-full px-2.5 py-1 font-medium">
          {option.shortLabel}
        </span>
      ))}
    </div>
  );
}

export function LocaleSwitcher(props: LocaleSwitcherProps) {
  return (
    <Suspense fallback={<LocaleSwitcherFallback {...props} />}>
      <LocaleSwitcherInner {...props} />
    </Suspense>
  );
}
