"use client";

import { CONSENT_OPEN_EVENT } from "@/lib/consent";

export function CookiePreferencesTrigger({ label }: { label: string }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={() => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent(CONSENT_OPEN_EVENT));
        }
      }}
      className="inline-flex min-h-[44px] items-center rounded-sm text-xs text-ink-muted underline-offset-4 transition-colors hover:text-charcoal hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:min-h-0"
    >
      {label}
    </button>
  );
}
