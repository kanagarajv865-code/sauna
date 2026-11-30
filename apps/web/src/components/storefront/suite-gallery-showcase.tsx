"use client";

import * as React from "react";
import { useTranslations } from "next-intl";
import { VenueVisual } from "@/components/storefront/venue-visual";
import { useFocusTrap } from "@/lib/a11y";
import {
  resolveGalleryLightboxKey,
  type GallerySlide,
} from "@/lib/suite-detail-helpers";

const DESKTOP_MOSAIC_TILES = 5;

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
  const t = useTranslations("gallery");
  const [lightboxIndex, setLightboxIndex] = React.useState<number | null>(null);
  const [activeMobileIndex, setActiveMobileIndex] = React.useState<number>(0);
  const mobileTabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const mobileTrackRef = React.useRef<HTMLDivElement | null>(null);
  const galleryId = React.useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const dialogRef = React.useRef<HTMLDivElement | null>(null);
  const closeButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const openerRef = React.useRef<HTMLElement | null>(null);

  const visibleGrid = slides.slice(0, DESKTOP_MOSAIC_TILES);
  const heroSlide = visibleGrid[0];
  const secondarySlides = visibleGrid.slice(1, DESKTOP_MOSAIC_TILES);
  const hiddenSlideCount = Math.max(0, slides.length - visibleGrid.length);
  const uploadedPhotoCount = slides.filter((s) => s.imageUrl !== null).length;
  const isPlaceholderOnly = uploadedPhotoCount === 0;

  const openLightbox = React.useCallback((index: number) => {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setLightboxIndex(index);
  }, []);

  const closeLightbox = React.useCallback(() => {
    setLightboxIndex(null);
  }, []);

  const isLightboxOpen = lightboxIndex !== null;

  React.useEffect(() => {
    if (!isLightboxOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isLightboxOpen]);

  // Tab/Shift+Tab focus trap, Escape dismissal, and opener focus restoration
  useFocusTrap({
    active: isLightboxOpen,
    containerRef: dialogRef,
    initialFocusRef: closeButtonRef,
    restoreFocusRef: openerRef,
    onEscape: closeLightbox,
  });

  React.useEffect(() => {
    if (lightboxIndex === null) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const action = resolveGalleryLightboxKey(event.key, lightboxIndex, slides.length);
      if (action.type === "close") {
        event.preventDefault();
        closeLightbox();
      } else if (action.type === "goto") {
        event.preventDefault();
        setLightboxIndex(action.index);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightboxIndex, slides.length, closeLightbox]);

  const handleMobileScroll = React.useCallback(() => {
    const el = mobileTrackRef.current;
    if (!el || el.clientWidth === 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    const clamped = Math.max(0, Math.min(slides.length - 1, idx));
    setActiveMobileIndex(clamped);
  }, [slides.length]);

  const scrollMobileTo = React.useCallback((index: number) => {
    const el = mobileTrackRef.current;
    setActiveMobileIndex(index);
    if (!el) return;
    el.scrollTo({ left: index * el.clientWidth, behavior: "smooth" });
  }, []);

  if (!heroSlide) return null;

  const activeLightboxSlide =
    lightboxIndex !== null ? (slides[lightboxIndex] ?? null) : null;
  const suiteLabel = suiteCount === 1 ? t("suiteSingular") : t("suitePlural");
  const allSlidesLabel = isPlaceholderOnly
    ? t("allImpressions", { count: slides.length })
    : t("allPhotos", { count: slides.length });
  const mobilePanelId = `${galleryId}-mobile-panel`;

  function handleMobileTabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (slides.length <= 1) return;
    let nextIdx: number | null = null;
    if (event.key === "ArrowRight") {
      nextIdx = (idx + 1) % slides.length;
    } else if (event.key === "ArrowLeft") {
      nextIdx = (idx - 1 + slides.length) % slides.length;
    } else if (event.key === "Home") {
      nextIdx = 0;
    } else if (event.key === "End") {
      nextIdx = slides.length - 1;
    }
    if (nextIdx !== null) {
      event.preventDefault();
      scrollMobileTo(nextIdx);
      mobileTabRefs.current[nextIdx]?.focus();
    }
  }

  const handleBackdropClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) {
      closeLightbox();
    }
  };

  return (
    <section
      aria-label={t("sectionAria", { location: locationName })}
      className="space-y-3"
    >
      {/* Desktop architectural 5-tile bento gallery (always 5 balanced tiles, zero blank gaps, 0 CLS) */}
      <div
        data-testid={isPlaceholderOnly ? "venue-gallery-placeholder" : "venue-gallery"}
        className="relative hidden overflow-hidden rounded-[1.5rem] border border-border bg-surface/50 shadow-[var(--ps-shadow-soft)] md:grid md:h-[440px] md:grid-cols-4 md:grid-rows-2 md:gap-2 lg:h-[490px]"
      >
        <button
          type="button"
          onClick={() => openLightbox(0)}
          aria-label={t("openPhotoAria", {
            index: 1,
            total: slides.length,
            alt: heroSlide.alt,
          })}
          className="group relative col-span-2 row-span-2 overflow-hidden text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-bronze"
        >
          <VenueVisual
            slug={heroSlide.slugSeed}
            label={heroSlide.alt}
            imageUrl={heroSlide.imageUrl}
            variant={heroSlide.variant}
            priority
            sizes="(min-width: 1024px) 580px, 50vw"
            width={960}
            height={600}
            className="h-full w-full transition-transform duration-700 ease-out group-hover:scale-[1.03] motion-reduce:transition-none"
          />
          {isPlaceholderOnly ? (
            <span className="pointer-events-none absolute left-4 top-4 rounded-full border border-border-strong/60 bg-surface-elevated/90 px-3 py-1 text-[11px] font-medium text-charcoal shadow-xs backdrop-blur-sm">
              {t("placeholderNote")}
            </span>
          ) : null}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-charcoal/70 via-charcoal/25 to-transparent px-6 pb-5 pt-16 text-canvas">
            <p className="text-[11px] uppercase tracking-[0.18em] text-canvas/80">
              {city} · {suiteCount} {suiteLabel}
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
              onClick={() => openLightbox(slideIndex)}
              aria-label={t("openPhotoAria", {
                index: slideIndex + 1,
                total: slides.length,
                alt: slide.alt,
              })}
              className="group relative overflow-hidden text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-bronze"
            >
              <VenueVisual
                slug={slide.slugSeed}
                label={slide.alt}
                imageUrl={slide.imageUrl}
                variant={slide.variant}
                sizes="(min-width: 1024px) 285px, 25vw"
                width={480}
                height={320}
                className="h-full w-full transition-transform duration-700 ease-out group-hover:scale-[1.05] motion-reduce:transition-none"
              />
              {isLastTile && hiddenSlideCount > 0 ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center bg-charcoal-deep/45 font-serif text-2xl text-canvas transition-colors group-hover:bg-charcoal-deep/55"
                >
                  {t("morePhotos", { count: hiddenSlideCount })}
                </span>
              ) : null}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-charcoal/60 via-charcoal/15 to-transparent px-3.5 pb-3 pt-10 opacity-90 transition-opacity group-hover:opacity-100">
                <p className="text-[10px] uppercase tracking-[0.16em] text-canvas/85">
                  {slide.eyebrow}
                </p>
              </div>
              {isLastTile ? (
                <span className="pointer-events-none absolute bottom-3 right-3 rounded-full border border-canvas/35 bg-charcoal-deep/75 px-3 py-1 text-[11px] font-medium text-canvas backdrop-blur-sm">
                  {allSlidesLabel}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Mobile swipeable snap carousel + complete WAI-ARIA tablist thumbnail strip (0 CLS) */}
      <div className="space-y-2.5 md:hidden">
        <div
          id={mobilePanelId}
          role="tabpanel"
          aria-labelledby={`${galleryId}-tab-${activeMobileIndex}`}
          className="relative overflow-hidden rounded-2xl border border-border bg-surface/50 shadow-[var(--ps-shadow-soft)]"
        >
          <div
            ref={mobileTrackRef}
            onScroll={handleMobileScroll}
            className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto scroll-smooth"
            aria-label={t("sectionAria", { location: locationName })}
          >
            {slides.map((slide, idx) => (
              <button
                key={slide.id}
                type="button"
                onClick={() => openLightbox(idx)}
                className="relative w-full shrink-0 snap-center text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-bronze"
                aria-label={t("openPhotoAria", {
                  index: idx + 1,
                  total: slides.length,
                  alt: slide.alt,
                })}
              >
                <VenueVisual
                  slug={slide.slugSeed}
                  label={slide.alt}
                  imageUrl={slide.imageUrl}
                  variant={slide.variant}
                  priority={idx === 0}
                  sizes="100vw"
                  width={800}
                  height={500}
                  className="aspect-[4/3] w-full sm:aspect-[16/10]"
                />
                {isPlaceholderOnly ? (
                  <span className="pointer-events-none absolute left-3 top-3 rounded-full border border-border-strong/60 bg-surface-elevated/90 px-2.5 py-1 text-[11px] font-medium text-charcoal shadow-xs backdrop-blur-sm">
                    {t("placeholderNote")}
                  </span>
                ) : null}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-charcoal/70 via-charcoal/25 to-transparent px-4 pb-4 pt-12 text-canvas">
                  <p className="text-[10px] uppercase tracking-[0.16em] text-canvas/80">
                    {slide.eyebrow}
                  </p>
                  <p className="mt-0.5 line-clamp-2 font-serif text-lg leading-snug text-canvas">
                    {slide.caption}
                  </p>
                </div>
              </button>
            ))}
          </div>

          {slides.length > 1 ? (
            <span className="type-numeric pointer-events-none absolute right-3 top-3 rounded-full bg-charcoal-deep/75 px-2.5 py-1 text-[11px] font-medium text-canvas backdrop-blur-sm">
              {activeMobileIndex + 1} / {slides.length}
            </span>
          ) : null}
        </div>

        <div
          role="tablist"
          aria-label={t("sectionAria", { location: locationName })}
          className="no-scrollbar flex gap-2 overflow-x-auto pb-1"
        >
          {slides.map((slide, idx) => {
            const active = idx === activeMobileIndex;
            return (
              <button
                key={slide.id}
                ref={(el) => {
                  mobileTabRefs.current[idx] = el;
                }}
                id={`${galleryId}-tab-${idx}`}
                type="button"
                role="tab"
                aria-selected={active}
                aria-controls={mobilePanelId}
                tabIndex={active ? 0 : -1}
                onClick={() => scrollMobileTo(idx)}
                onKeyDown={(e) => handleMobileTabKeyDown(e, idx)}
                aria-label={t("showSlideAria", { index: idx + 1, alt: slide.alt })}
                className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-bronze ${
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
                  sizes="80px"
                  width={160}
                  height={112}
                  className="h-full w-full"
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Quiet-luxury keyboard-accessible lightbox with focus trap & backdrop dismissal */}
      {activeLightboxSlide && lightboxIndex !== null ? (
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          aria-label={t("dialogAria", { location: locationName })}
          className="safe-top safe-bottom fixed inset-0 z-50 flex flex-col justify-between bg-charcoal-deep/95 p-4 text-canvas outline-none backdrop-blur-md focus:outline-none sm:p-8"
          onClick={handleBackdropClick}
        >
          <div
            className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3"
            onClick={handleBackdropClick}
          >
            <div className="min-w-0">
              <p
                aria-live="polite"
                className="type-numeric text-[11px] uppercase tracking-[0.18em] text-canvas/75"
              >
                {activeLightboxSlide.eyebrow} ·{" "}
                {t("counter", { index: lightboxIndex + 1, total: slides.length })}
              </p>
              <p className="truncate font-serif text-lg text-canvas">{locationName}</p>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={closeLightbox}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-canvas/35 bg-charcoal/50 px-4 text-xs font-medium text-canvas transition-colors hover:bg-canvas/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e5d5be] focus-visible:ring-offset-2 focus-visible:ring-offset-charcoal sm:min-h-[36px]"
            >
              {t("close")} ({t("closeHint")})
            </button>
          </div>

          <div
            className="mx-auto my-4 flex min-h-0 w-full max-w-5xl flex-1 items-center justify-center gap-2 sm:gap-3"
            onClick={handleBackdropClick}
          >
            {slides.length > 1 ? (
              <button
                type="button"
                aria-label={t("previous")}
                onClick={() =>
                  setLightboxIndex((prev) =>
                    prev === null ? null : (prev - 1 + slides.length) % slides.length,
                  )
                }
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-canvas/30 bg-charcoal/70 text-xl leading-none text-canvas transition-colors hover:bg-canvas/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
              >
                <span aria-hidden="true">‹</span>
              </button>
            ) : null}

            <div className="relative w-full max-w-4xl overflow-hidden rounded-2xl border border-canvas/20 shadow-float">
              <VenueVisual
                slug={activeLightboxSlide.slugSeed}
                label={activeLightboxSlide.alt}
                imageUrl={activeLightboxSlide.imageUrl}
                variant={activeLightboxSlide.variant}
                priority
                sizes="(min-width: 1024px) 896px, 90vw"
                width={1200}
                height={750}
                className="aspect-[16/10] max-h-[70vh] w-full"
              />
            </div>

            {slides.length > 1 ? (
              <button
                type="button"
                aria-label={t("next")}
                onClick={() =>
                  setLightboxIndex((prev) =>
                    prev === null ? null : (prev + 1) % slides.length,
                  )
                }
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-canvas/30 bg-charcoal/70 text-xl leading-none text-canvas transition-colors hover:bg-canvas/15 focus:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
              >
                <span aria-hidden="true">›</span>
              </button>
            ) : null}
          </div>

          <div
            className="mx-auto flex w-full max-w-4xl flex-col items-center gap-3 text-center"
            onClick={handleBackdropClick}
          >
            <p className="text-sm text-canvas/85">{activeLightboxSlide.caption}</p>
            <div className="flex flex-wrap justify-center gap-1">
              {slides.map((slide, idx) => (
                <button
                  key={slide.id}
                  type="button"
                  aria-label={t("goToSlideAria", { index: idx + 1, alt: slide.alt })}
                  aria-current={idx === lightboxIndex ? "true" : undefined}
                  onClick={() => setLightboxIndex(idx)}
                  className="flex h-8 items-center justify-center px-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-bronze"
                >
                  <span
                    className={`block h-1.5 rounded-full transition-all ${
                      idx === lightboxIndex
                        ? "w-7 bg-bronze"
                        : "w-2 bg-canvas/35 hover:bg-canvas/65"
                    }`}
                  />
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
