"use client";

import * as React from "react";
import { Badge, Button } from "@privesauna/ui";
import { VenueVisual } from "./venue-visual";
import type { GalleryImageItem } from "@/lib/suite-detail";

export function SuiteGallery({
  slug,
  locationName,
  images,
  selectedSuiteId,
}: {
  slug: string;
  locationName: string;
  images: readonly GalleryImageItem[];
  selectedSuiteId?: string | undefined;
}) {
  const [failedUrls, setFailedUrls] = React.useState<Record<string, true>>({});
  const validImages = React.useMemo(
    () => images.filter((img) => !failedUrls[img.url]),
    [images, failedUrls],
  );

  const [activeIndex, setActiveIndex] = React.useState<number>(0);
  const [lightboxOpen, setLightboxOpen] = React.useState<boolean>(false);
  const prevSuiteIdRef = React.useRef<string | undefined>(selectedSuiteId);
  const validImagesRef = React.useRef(validImages);
  validImagesRef.current = validImages;

  // Jump to the newly selected suite's photo only when the user switches suites.
  React.useEffect(() => {
    if (prevSuiteIdRef.current === selectedSuiteId) return;
    prevSuiteIdRef.current = selectedSuiteId;
    if (!selectedSuiteId) return;
    const matchIndex = validImagesRef.current.findIndex(
      (img) => img.suiteId === selectedSuiteId,
    );
    if (matchIndex >= 0) {
      setActiveIndex(matchIndex);
    }
  }, [selectedSuiteId]);

  React.useEffect(() => {
    if (validImages.length === 0 && lightboxOpen) {
      setLightboxOpen(false);
    }
  }, [validImages.length, lightboxOpen]);

  // Clamp activeIndex if images shrink after an image fails to load.
  const clampedIndex =
    validImages.length === 0 ? 0 : Math.min(activeIndex, validImages.length - 1);
  const currentImage = validImages[clampedIndex] ?? null;
  const totalCount = validImages.length;

  const goPrev = React.useCallback(() => {
    if (totalCount <= 1) return;
    setActiveIndex((prev) => (prev - 1 + totalCount) % totalCount);
  }, [totalCount]);

  const goNext = React.useCallback(() => {
    if (totalCount <= 1) return;
    setActiveIndex((prev) => (prev + 1) % totalCount);
  }, [totalCount]);

  React.useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLightboxOpen(false);
      } else if (event.key === "ArrowLeft") {
        goPrev();
      } else if (event.key === "ArrowRight") {
        goNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxOpen, goPrev, goNext]);

  const markBroken = React.useCallback((url: string) => {
    setFailedUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  }, []);

  if (!currentImage) {
    return (
      <div className="overflow-hidden rounded-xl border border-border">
        <VenueVisual
          slug={slug}
          label={locationName}
          className="h-72 w-full sm:h-96"
          priority
        />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="group relative overflow-hidden rounded-xl border border-border bg-surface">
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
          aria-label={`Open foto op volledig scherm: ${currentImage.alt}`}
        >
          <img
            src={currentImage.url}
            alt={currentImage.alt}
            className="h-72 w-full object-cover transition-transform duration-500 group-hover:scale-[1.01] sm:h-96"
            loading="eager"
            fetchPriority="high"
            onError={() => markBroken(currentImage.url)}
          />
        </button>

        {currentImage.badge ? (
          <div className="pointer-events-none absolute left-3 top-3">
            <Badge tone="sand" className="bg-surface-elevated/95 shadow-sm backdrop-blur">
              {currentImage.badge}
            </Badge>
          </div>
        ) : null}

        {totalCount > 1 ? (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Vorige foto"
              className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-border-strong/70 bg-surface-elevated/90 px-3 py-2 text-sm font-medium text-charcoal shadow-sm backdrop-blur transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Volgende foto"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-border-strong/70 bg-surface-elevated/90 px-3 py-2 text-sm font-medium text-charcoal shadow-sm backdrop-blur transition-colors hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
            >
              ›
            </button>
          </>
        ) : null}

        <div className="absolute bottom-3 right-3 flex items-center gap-2">
          {totalCount > 1 ? (
            <span className="rounded-full bg-charcoal/80 px-3 py-1 text-xs font-medium text-surface-elevated backdrop-blur">
              {clampedIndex + 1} / {totalCount}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="rounded-full border border-border-strong/60 bg-surface-elevated/95 px-3 py-1 text-xs font-medium text-charcoal shadow-sm backdrop-blur transition-colors hover:bg-surface-elevated"
          >
            {totalCount > 1 ? `Alle ${totalCount} foto's` : "Vergroot foto"}
          </button>
        </div>
      </div>

      {totalCount > 1 ? (
        <div
          className="flex gap-2 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Fotogalerij miniaturen"
        >
          {validImages.map((img, idx) => {
            const active = idx === clampedIndex;
            return (
              <button
                key={img.url}
                type="button"
                role="tab"
                aria-selected={active}
                aria-label={`Toon foto ${idx + 1}: ${img.alt}`}
                onClick={() => setActiveIndex(idx)}
                className={`relative h-16 w-24 shrink-0 overflow-hidden rounded-lg border-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze ${
                  active
                    ? "border-bronze ring-1 ring-bronze"
                    : "border-transparent opacity-75 hover:opacity-100"
                }`}
              >
                <img
                  src={img.url}
                  alt={img.alt}
                  className="h-full w-full object-cover"
                  loading="lazy"
                  onError={() => markBroken(img.url)}
                />
              </button>
            );
          })}
        </div>
      ) : null}

      {lightboxOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Fotogalerij van ${locationName}`}
          className="fixed inset-0 z-50 flex flex-col bg-charcoal/95 p-4 text-surface-elevated sm:p-8"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxOpen(false);
          }}
        >
          <div className="mx-auto flex w-full max-w-5xl items-center justify-between pb-4">
            <div className="text-sm">
              <span className="font-medium">{currentImage.alt}</span>
              {totalCount > 1 ? (
                <span className="ml-2 text-xs text-surface/70">
                  ({clampedIndex + 1} / {totalCount})
                </span>
              ) : null}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setLightboxOpen(false)}
              className="border-surface/30 bg-transparent text-surface-elevated hover:bg-surface/10"
            >
              Sluiten
            </Button>
          </div>

          <div className="relative mx-auto flex flex-1 w-full max-w-5xl items-center justify-center">
            {totalCount > 1 ? (
              <button
                type="button"
                onClick={goPrev}
                aria-label="Vorige foto"
                className="absolute left-0 z-10 rounded-full bg-surface-elevated/15 px-3.5 py-2 text-lg text-surface-elevated transition-colors hover:bg-surface-elevated/30"
              >
                ‹
              </button>
            ) : null}

            <img
              src={currentImage.url}
              alt={currentImage.alt}
              className="max-h-[75vh] max-w-full rounded-lg object-contain"
              onError={() => markBroken(currentImage.url)}
            />

            {totalCount > 1 ? (
              <button
                type="button"
                onClick={goNext}
                aria-label="Volgende foto"
                className="absolute right-0 z-10 rounded-full bg-surface-elevated/15 px-3.5 py-2 text-lg text-surface-elevated transition-colors hover:bg-surface-elevated/30"
              >
                ›
              </button>
            ) : null}
          </div>

          {totalCount > 1 ? (
            <div className="mx-auto mt-4 flex max-w-5xl gap-2 overflow-x-auto pb-1">
              {validImages.map((img, idx) => {
                const active = idx === clampedIndex;
                return (
                  <button
                    key={img.url}
                    type="button"
                    onClick={() => setActiveIndex(idx)}
                    aria-label={`Foto ${idx + 1}`}
                    className={`h-14 w-20 shrink-0 overflow-hidden rounded border-2 transition-all ${
                      active ? "border-bronze opacity-100" : "border-transparent opacity-60 hover:opacity-100"
                    }`}
                  >
                    <img
                      src={img.url}
                      alt={img.alt}
                      className="h-full w-full object-cover"
                      onError={() => markBroken(img.url)}
                    />
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
