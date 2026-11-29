"use client";

import * as React from "react";
import { Link } from "@/i18n/navigation";

export interface RitualStepItem {
  id: string;
  number: string;
  title: string;
  body: string;
  panelKicker: string;
  panelTitle: string;
  panelSubtitle: string;
  highlights: readonly [string, string, string];
  metricLabel: string;
  metricValue: string;
}

/**
 * Motion #3: Interactive 3-step EigenSauna booking & transparency showcase.
 * Implements WAI-ARIA vertical Tabs (roving tabindex, programmatic focus on
 * arrow/Home/End navigation, direct tab children, and persistent hidden tabpanels),
 * sliding bronze rail, and prefers-reduced-motion fallback.
 */
export function BookingRitualShowcase({
  kicker,
  heading,
  subheading,
  steps,
  howItWorksCta,
}: {
  kicker: string;
  heading: string;
  subheading: string;
  steps: readonly [RitualStepItem, RitualStepItem, RitualStepItem];
  howItWorksCta: string;
}) {
  const [activeIndex, setActiveIndex] = React.useState(0);
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  function activateTab(nextIndex: number) {
    setActiveIndex(nextIndex);
    tabRefs.current[nextIndex]?.focus();
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === "ArrowDown" || event.key === "ArrowRight") {
      event.preventDefault();
      activateTab((index + 1) % steps.length);
    } else if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
      event.preventDefault();
      activateTab((index - 1 + steps.length) % steps.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      activateTab(0);
    } else if (event.key === "End") {
      event.preventDefault();
      activateTab(steps.length - 1);
    }
  }

  return (
    <div className="grid gap-10 lg:grid-cols-12 lg:items-start lg:gap-12">
      {/* Left column: editorial header + interactive 3-step selector */}
      <div className="space-y-8 lg:col-span-6">
        <div className="space-y-3">
          <p className="type-kicker text-bronze-ink">{kicker}</p>
          <h2 className="type-heading text-3xl font-normal text-charcoal sm:text-4xl">
            {heading}
          </h2>
          <p className="type-lead text-sm text-ink-muted sm:text-base">{subheading}</p>
        </div>

        <div className="relative border-l border-border pl-6">
          {/* Sliding bronze hairline indicator */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -left-[1.5px] top-0 h-1/3 w-[3px] rounded-full bg-bronze transition-transform duration-300 ease-out motion-reduce:transition-none"
            style={{ transform: `translateY(${activeIndex * 100}%)` }}
          />

          <div
            role="tablist"
            aria-label={heading}
            aria-orientation="vertical"
            className="divide-y divide-border/70"
          >
            {steps.map((step, index) => {
              const isActive = index === activeIndex;
              return (
                <button
                  key={step.id}
                  ref={(node) => {
                    tabRefs.current[index] = node;
                  }}
                  id={`ritual-tab-${step.id}`}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-controls={`ritual-panel-${step.id}`}
                  tabIndex={isActive ? 0 : -1}
                  onClick={() => setActiveIndex(index)}
                  onKeyDown={(event) => handleKeyDown(event, index)}
                  className="group block w-full py-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze focus-visible:ring-offset-4 focus-visible:ring-offset-canvas"
                >
                  <div className="flex items-baseline gap-4">
                    <span
                      className={`type-editorial-italic type-numeric text-2xl transition-colors ${
                        isActive
                          ? "text-bronze"
                          : "text-ink-muted/65 group-hover:text-charcoal-soft"
                      }`}
                    >
                      {step.number}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <h3
                        className={`font-serif text-xl transition-colors ${
                          isActive
                            ? "text-charcoal"
                            : "text-charcoal-soft/80 group-hover:text-charcoal"
                        }`}
                      >
                        {step.title}
                      </h3>
                      <p
                        className={`text-sm leading-relaxed transition-colors ${
                          isActive ? "text-ink-muted" : "text-ink-muted/80"
                        }`}
                      >
                        {step.body}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="pt-1">
          <Link
            href="/hoe-werkt-het"
            className="group inline-flex items-center gap-2 text-sm font-medium text-charcoal underline-offset-4 transition-colors hover:text-bronze"
          >
            <span>{howItWorksCta}</span>
            <span aria-hidden="true" className="ps-arrow-glide">
              →
            </span>
          </Link>
        </div>
      </div>

      {/* Right column: architectural smoked-cedar proof panels */}
      <div className="lg:col-span-6 lg:pt-6">
        {steps.map((step, index) => {
          const isActive = index === activeIndex;
          return (
            <div
              key={step.id}
              id={`ritual-panel-${step.id}`}
              role="tabpanel"
              aria-labelledby={`ritual-tab-${step.id}`}
              tabIndex={0}
              hidden={!isActive}
              className="es-panel-enter relative overflow-hidden rounded-3xl border border-[#3a3127] bg-[#1a1612] p-7 text-[#faf8f4] shadow-[0_32px_70px_-34px_rgba(20,17,14,0.65)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bronze sm:p-9"
            >
              {/* Subtle architectural top radiance */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full"
                style={{
                  background:
                    "radial-gradient(circle, rgba(199,165,124,0.22) 0%, rgba(199,165,124,0) 70%)",
                }}
              />

              <div className="relative space-y-7">
                <div className="flex items-center justify-between gap-4 border-b border-[#faf8f4]/12 pb-5">
                  <span className="type-kicker text-[11px] text-[#e5d5be]">
                    {step.panelKicker}
                  </span>
                  <span className="type-editorial-italic type-numeric text-2xl text-[#c7a57c]">
                    {step.number}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <h3 className="type-heading text-2xl font-normal text-[#faf8f4] sm:text-[1.75rem]">
                    {step.panelTitle}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#d9cebf]/85">
                    {step.panelSubtitle}
                  </p>
                </div>

                {/* Clean architectural highlight checklist */}
                <ul className="space-y-3">
                  {step.highlights.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-3 rounded-xl border border-[#faf8f4]/10 bg-[#faf8f4]/[0.04] px-4 py-3 text-sm text-[#efe7db]"
                    >
                      <span
                        className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#c7a57c]"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>

                {/* Bottom architectural standard readout */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#faf8f4]/12 pt-5">
                  <span className="type-kicker text-[10px] text-[#c7b9a6]">
                    {step.metricLabel}
                  </span>
                  <span className="font-mono text-xs font-medium tracking-wide text-[#e5d5be]">
                    {step.metricValue}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
