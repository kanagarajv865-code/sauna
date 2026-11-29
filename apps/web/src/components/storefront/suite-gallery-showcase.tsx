"use client";

import * as React from "react";
import { VenueVisual } from "@/components/storefront/venue-visual";
import type { GallerySlide } from "@/lib/suite-detail-helpers";

export function SuiteGalleryShowcase({
  slides,
  locationName,
  city,
  suiteCount,
}: {
  slides: GallerySlide[];
  locationName: string;
  city: string;
  suiteCount: number;
}) {
  const [lightboxIndex, setLightboxIndex] = React.useState<number | null>(null);
  const [activeMobileIndex, setActiveMobileIndex] = React.useState<number>(0);

  const visibleGrid = slides.slice(0, 5);
  const heroSlide = visibleGrid[0];
  const secondarySlides = visibleGrid.slice(1, 5);

  React.useEffect(() => {
    if (lightboxIndex === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLightboxIndex(null);
      } else if (event.key === "ArrowRight") {
        setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % slides.length));
      } else if (event.key === "ArrowLeft") {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev - 1 + slides.length) % slides.length,
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxIndex, slides.length]);

  if (!heroSlide) return null;

  const currentMobileSlide = slides[activeMobileIndex] ?? heroSlide;
  const activeLightboxSlide = lightboxIndex !== null ? slides[lightboxIndex] ?? null : null;

  return (
    <section aria-label={`Impressies van ${locationName}`} className="space-y-3">
      {/* Desktop architectural 5-tile bento gallery */}
      <div className="relative hidden overflow-hidden rounded-[1.5rem] border border-border bg-surface/50 shadow-[var(--ps-shadow-soft)] md:grid md:h-[440px] md:grid-cols-4 md:grid-rows-2 md:gap-2 lg:h-[490px]">
        <button
          type="button"
          onClick={() => setLightboxIndex(0)}
          className="group relative col-span-2 row-span-2 overflow-hidden text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
        >
          <VenueVisual
            slug={heroSlide.slugSeed}
            label={heroSlide.alt}
            imageUrl={heroSlide.imageUrl}
            variant={heroSlide.variant}
            priority
            className="h-full w-full transition-transform duration-700 ease-out group-hover:scale-[1.03]"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-charcoal/65 via-charcoal/20 to-transparent px-6 pb-5 pt-16 text-canvas">
            <p className="text-[11px] uppercase tracking-[0.18em] text-canvas/80">
              {city} · {suiteCount} {suiteCount === 1 ? "privé suite" : "privé suites"}
            </p>
            <p className="mt-1 font-serif text-xl tracking-tight text-canvas">
              {heroSlide.caption}
            </p>
          </div>
        </button>

        {secondarySlides.map((slide, idx) => {
          const slideIndex = idx + 1;
          const isLastTile = idx === secondarySlides.length - 1;
          return (
            <button
              key={slide.id}
              type="button"
              onClick={() => setLightboxIndex(slideIndex)}
              className="group relative overflow-hidden text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
            >
              <VenueVisual
                slug={slide.slugSeed}
                label={slide.alt}
                imageUrl={slide.imageUrl}
                variant={slide.variant}
                className="h-full w-full transition-transform duration-700 ease-out group-hover:scale-[1.05]"
              />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-charcoal/55 via-charcoal/10 to-transparent px-3.5 pb-3 pt-10 opacity-90 transition-opacity group-hover:opacity-100">
                <p className="text-[10px] uppercase tracking-[0.16em] text-canvas/85">
                  {slide.eyebrow}
                </p>
              </div>
              {isLastTile ? (
                <span className="pointer-events-none absolute bottom-3 right-3 rounded-full border border-canvas/40 bg-charcoal/75 px-3 py-1 text-[11px] font-medium text-canvas backdrop-blur-sm">
                  Alle {slides.length} impressies
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Mobile editorial hero + interactive thumbnail strip */}
      <div className="space-y-2.5 md:hidden">
        <button
          type="button"
          onClick={() => setLightboxIndex(activeMobileIndex)}
          className="group relative block w-full overflow-hidden rounded-2xl border border-border text-left shadow-[var(--ps-shadow-soft)]"
        >
          <VenueVisual
            slug={currentMobileSlide.slugSeed}
            label={currentMobileSlide.alt}
            imageUrl={currentMobileSlide.imageUrl}
            variant={currentMobileSlide.variant}
            priority
            className="h-72 w-full sm:h-80"
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-charcoal/65 via-charcoal/20 to-transparent px-4 pb-4 pt-12 text-canvas">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-[0.16em] text-canvas/80">
                  {currentMobileSlide.eyebrow}
                </p>
                <p className="mt-0.5 font-serif text-lg leading-snug text-canvas">
                  {currentMobileSlide.caption}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-charcoal/75 px-2.5 py-1 text-[11px] text-canvas backdrop-blur-sm">
                {activeMobileIndex + 1} / {slides.length}
              </span>
            </div>
          </div>
        </button>

        <div className="flex gap-2 overflow-x-auto pb-1">
          {slides.map((slide, idx) => {
            const active = idx === activeMobileIndex;
            return (
              <button
                key={slide.id}
                type="button"
                onClick={() => setActiveMobileIndex(idx)}
                aria-label={`Toon impressie ${idx + 1}: ${slide.eyebrow}`}
                className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border transition-all ${
                  active
                    ? "border-bronze ring-2 ring-bronze/35"
                    : "border-border opacity-75 hover:opacity-100"
                }`}
              >
                <VenueVisual
                  slug={slide.slugSeed}
                  label={slide.alt}
                  imageUrl={slide.imageUrl}
                  variant={slide.variant}
                  className="h-full w-full"
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Quiet-luxury keyboard-accessible lightbox */}
      {activeLightboxSlide && lightboxIndex !== null ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Galerij van ${locationName}`}
          className="fixed inset-0 z-50 flex flex-col justify-between bg-charcoal/95 p-4 text-canvas backdrop-blur-md sm:p-8"
          onClick={() => setLightboxIndex(null)}
        >
          <div
            className="mx-auto flex w-full max-w-5xl items-center justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <p className="text-[11px] uppercase tracking-[0.18em] text-canvas/60">
                {activeLightboxSlide.eyebrow} · {lightboxIndex + 1} / {slides.length}
              </p>
              <p className="font-serif text-lg text-canvas">{locationName}</p>
            </div>
            <button
              type="button"
              onClick={() => setLightboxIndex(null)}
              className="rounded-full border border-canvas/25 px-4 py-1.5 text-xs font-medium text-canvas transition-colors hover:bg-canvas/10"
            >
              Sluiten (Esc)
            </button>
          </div>

          <div
            className="mx-auto my-4 flex w-full max-w-5xl flex-1 items-center justify-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Vorige impressie"
              onClick={() =>
                setLightboxIndex((prev) =>
                  prev === null ? null : (prev - 1 + slides.length) % slides.length,
                )
              }
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-canvas/25 bg-charcoal/70 text-canvas transition hover:bg-canvas/15"
            >
              ‹
            </button>

            <div className="relative w-full max-w-4xl overflow-hidden rounded-2xl border border-canvas/15">
              <VenueVisual
                slug={activeLightboxSlide.slugSeed}
                label={activeLightboxSlide.alt}
                imageUrl={activeLightboxSlide.imageUrl}
                variant={activeLightboxSlide.variant}
                priority
                className="aspect-[16/10] max-h-[70vh] w-full"
              />
            </div>

            <button
              type="button"
              aria-label="Volgende impressie"
              onClick={() =>
                setLightboxIndex((prev) => (prev === null ? null : (prev + 1) % slides.length))
              }
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-canvas/25 bg-charcoal/70 text-canvas transition hover:bg-canvas/15"
            >
              ›
            </button>
          </div>

          <div
            className="mx-auto flex w-full max-w-4xl flex-col items-center gap-3 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-sm text-canvas/85">{activeLightboxSlide.caption}</p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {slides.map((slide, idx) => (
                <button
                  key={slide.id}
                  type="button"
                  aria-label={`Ga naar impressie ${idx + 1}`}
                  onClick={() => setLightboxIndex(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === lightboxIndex ? "w-7 bg-bronze" : "w-2 bg-canvas/35 hover:bg-canvas/60"
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
