"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { ApiErrorState } from "@/components/storefront/states";
import { classifyApiError } from "@/lib/storefront-states";

export default function LocaleErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("states.apiError");
  const [retrying, setRetrying] = React.useState(false);

  const kind = classifyApiError({
    error,
    isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
  });

  function handleRetry() {
    setRetrying(true);
    reset();
    window.setTimeout(() => setRetrying(false), 600);
  }

  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-canvas px-4 py-16 sm:px-6">
      <div className="w-full max-w-3xl">
        <ApiErrorState
          kind={kind}
          variant="panel"
          kickerOverride={kind === "offline" ? undefined : t("routeErrorKicker")}
          titleOverride={kind === "offline" ? undefined : t("routeErrorTitle")}
          bodyOverride={kind === "offline" ? undefined : t("routeErrorBody")}
          retrying={retrying}
          onRetry={handleRetry}
          secondaryHref="/"
          secondaryLabel={t("homeCta")}
        />
      </div>
    </div>
  );
}
