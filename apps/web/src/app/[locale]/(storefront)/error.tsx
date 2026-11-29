"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { ApiErrorState } from "@/components/storefront/states";
import { classifyApiError } from "@/lib/storefront-states";

export default function StorefrontErrorBoundary({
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
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 sm:py-20">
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
  );
}
