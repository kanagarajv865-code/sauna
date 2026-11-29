import * as React from "react";

function StoneBar({ className }: { className: string }) {
  return (
    <div
      aria-hidden="true"
      className={`rounded-md bg-surface-muted motion-safe:animate-pulse ${className}`}
    />
  );
}

function SearchResultsCards() {
  return (
    <div className="grid gap-5 md:grid-cols-2">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div
          key={idx}
          className="overflow-hidden rounded-2xl border border-border bg-surface-elevated"
        >
          <div className="h-44 w-full bg-surface motion-safe:animate-pulse" />
          <div className="space-y-3 p-6">
            <div className="flex items-center justify-between gap-4">
              <StoneBar className="h-3 w-36" />
              <StoneBar className="h-5 w-16 rounded-full" />
            </div>
            <StoneBar className="h-6 w-3/4" />
            <StoneBar className="h-3.5 w-full" />
            <div className="flex gap-2 pt-1">
              <StoneBar className="h-5 w-20 rounded-full" />
              <StoneBar className="h-5 w-16 rounded-full" />
              <StoneBar className="h-5 w-24 rounded-full" />
            </div>
            <div className="flex items-center justify-between border-t border-border pt-4">
              <div className="space-y-1.5">
                <StoneBar className="h-2.5 w-20" />
                <StoneBar className="h-6 w-16" />
              </div>
              <StoneBar className="h-9 w-32 rounded-lg" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function SearchResultsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <SearchResultsCards />
    </div>
  );
}

export function SearchPageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <span className="sr-only">{label}</span>
      <div className="flex flex-col gap-4 border-b border-border pb-6 md:flex-row md:items-end md:justify-between">
        <div className="space-y-2.5">
          <StoneBar className="h-5 w-32 rounded-full" />
          <StoneBar className="h-9 w-64" />
          <StoneBar className="h-4 w-48" />
        </div>
        <div className="flex gap-2">
          <StoneBar className="h-9 w-28 rounded-lg" />
          <StoneBar className="h-9 w-36 rounded-lg" />
        </div>
      </div>

      <div className="mt-6 grid gap-8 lg:grid-cols-[280px_1fr]">
        <div className="hidden rounded-2xl border border-border bg-surface-elevated p-6 lg:block">
          <div className="space-y-5">
            <StoneBar className="h-5 w-24" />
            <StoneBar className="h-10 w-full rounded-lg" />
            <StoneBar className="h-10 w-full rounded-lg" />
            <div className="grid grid-cols-2 gap-3">
              <StoneBar className="h-10 w-full rounded-lg" />
              <StoneBar className="h-10 w-full rounded-lg" />
            </div>
            <StoneBar className="h-11 w-full rounded-lg" />
          </div>
        </div>
        <SearchResultsCards />
      </div>
    </div>
  );
}

export function VenueDetailSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <span className="sr-only">{label}</span>
      <StoneBar className="mb-6 h-3.5 w-64" />
      <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
        <div className="space-y-8">
          <div className="h-72 w-full rounded-xl border border-border bg-surface motion-safe:animate-pulse sm:h-96" />
          <div className="space-y-3">
            <div className="flex gap-2">
              <StoneBar className="h-6 w-24 rounded-full" />
              <StoneBar className="h-6 w-32 rounded-full" />
            </div>
            <StoneBar className="h-10 w-3/4" />
            <StoneBar className="h-4 w-2/3" />
          </div>
          <div className="space-y-2.5">
            <StoneBar className="h-6 w-48" />
            <StoneBar className="h-4 w-full" />
            <StoneBar className="h-4 w-5/6" />
          </div>
        </div>
        <div className="rounded-2xl border border-border-strong/70 bg-surface-elevated p-6">
          <div className="space-y-5">
            <StoneBar className="h-7 w-52" />
            <div className="grid grid-cols-2 gap-3">
              <StoneBar className="h-24 w-full rounded-lg" />
              <StoneBar className="h-24 w-full rounded-lg" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <StoneBar className="h-11 w-full rounded-lg" />
              <StoneBar className="h-11 w-full rounded-lg" />
              <StoneBar className="h-11 w-full rounded-lg" />
            </div>
            <div className="grid grid-cols-4 gap-2">
              {Array.from({ length: 8 }).map((_, idx) => (
                <StoneBar key={idx} className="h-12 w-full rounded-md" />
              ))}
            </div>
            <StoneBar className="h-12 w-full rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function CheckoutSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <span className="sr-only">{label}</span>
      <div className="mb-6 flex items-center justify-between rounded-xl border border-border bg-surface/80 px-5 py-4">
        <div className="space-y-2">
          <StoneBar className="h-4 w-56" />
          <StoneBar className="h-3 w-72" />
        </div>
        <StoneBar className="h-8 w-20 rounded-md" />
      </div>

      <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="space-y-4 rounded-2xl border border-border bg-surface-elevated p-6">
          <StoneBar className="h-7 w-40" />
          <StoneBar className="h-4 w-72" />
          <div className="space-y-4 pt-2">
            <StoneBar className="h-11 w-full rounded-lg" />
            <StoneBar className="h-11 w-full rounded-lg" />
            <StoneBar className="h-11 w-full rounded-lg" />
            <StoneBar className="h-24 w-full rounded-lg" />
            <StoneBar className="h-12 w-full rounded-lg" />
          </div>
        </div>

        <div className="space-y-4 rounded-2xl border border-border bg-surface/65 p-6">
          <StoneBar className="h-5 w-24 rounded-full" />
          <StoneBar className="h-6 w-48" />
          <div className="space-y-2.5 border-y border-border py-4">
            <StoneBar className="h-3.5 w-full" />
            <StoneBar className="h-3.5 w-4/5" />
            <StoneBar className="h-3.5 w-3/4" />
          </div>
          <StoneBar className="h-8 w-32" />
        </div>
      </div>
    </div>
  );
}

export function BookingStatusSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-4xl space-y-6 px-4 py-10 sm:px-6">
      <span className="sr-only">{label}</span>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <StoneBar className="h-6 w-28 rounded-full" />
          <StoneBar className="h-9 w-64" />
          <StoneBar className="h-4 w-56" />
        </div>
        <div className="flex gap-2">
          <StoneBar className="h-9 w-32 rounded-lg" />
          <StoneBar className="h-9 w-28 rounded-lg" />
        </div>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {Array.from({ length: 2 }).map((_, idx) => (
          <div
            key={idx}
            className="space-y-3 rounded-2xl border border-border bg-surface-elevated p-6"
          >
            <StoneBar className="h-6 w-40" />
            <div className="space-y-2.5 pt-2">
              <StoneBar className="h-4 w-full" />
              <StoneBar className="h-4 w-5/6" />
              <StoneBar className="h-4 w-4/6" />
              <StoneBar className="h-4 w-3/4" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function AccountBookingsCards() {
  return (
    <div className="space-y-4">
      {Array.from({ length: 2 }).map((_, idx) => (
        <div
          key={idx}
          className="space-y-4 rounded-2xl border border-border bg-surface-elevated p-6"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <StoneBar className="h-5 w-24 rounded-full" />
                <StoneBar className="h-4 w-28" />
              </div>
              <StoneBar className="h-6 w-52" />
              <StoneBar className="h-3.5 w-72" />
            </div>
            <div className="space-y-1.5 sm:text-right">
              <StoneBar className="h-6 w-20 sm:ml-auto" />
              <StoneBar className="h-3.5 w-28 sm:ml-auto" />
            </div>
          </div>
          <div className="flex gap-2 border-t border-border pt-3">
            <StoneBar className="h-9 w-32 rounded-lg" />
            <StoneBar className="h-9 w-28 rounded-lg" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function AccountBookingsSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <AccountBookingsCards />
    </div>
  );
}

export function AccountPageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="mx-auto max-w-5xl space-y-6 px-4 py-10 sm:px-6">
      <span className="sr-only">{label}</span>
      <div className="flex flex-col gap-3 border-b border-border pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-2">
          <StoneBar className="h-5 w-28 rounded-full" />
          <StoneBar className="h-9 w-56" />
          <StoneBar className="h-4 w-44" />
        </div>
        <div className="flex gap-2">
          <StoneBar className="h-9 w-32 rounded-lg" />
          <StoneBar className="h-9 w-28 rounded-lg" />
        </div>
      </div>
      <AccountBookingsCards />
    </div>
  );
}

export function SlotGridSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
      <span className="sr-only">{label}</span>
      {Array.from({ length: 10 }).map((_, idx) => (
        <div
          key={idx}
          className="h-12 rounded-md border border-border bg-surface motion-safe:animate-pulse"
        />
      ))}
    </div>
  );
}
