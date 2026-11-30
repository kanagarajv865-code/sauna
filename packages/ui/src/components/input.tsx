import * as React from "react";
import { cn } from "../lib/cn";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type = "text", ...props }, ref) => {
  return (
    <input
      type={type}
      ref={ref}
      className={cn(
        "flex h-11 w-full min-w-0 rounded-lg border border-[var(--ps-border-strong)] bg-[var(--ps-surface-elevated)] px-3.5 py-2 text-base text-[var(--ps-charcoal)] placeholder:text-[var(--ps-ink-muted)] transition-colors duration-[var(--ps-duration-fast)] hover:border-[var(--ps-border-bronze)] focus-visible:border-[var(--ps-bronze)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--ps-bronze-rgb)/0.35)] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm",
        className,
      )}
      {...props}
    />
  );
});
Input.displayName = "Input";

export const Label = React.forwardRef<
  HTMLLabelElement,
  React.LabelHTMLAttributes<HTMLLabelElement>
>(({ className, ...props }, ref) => {
  return (
    <label
      ref={ref}
      className={cn(
        "text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-[var(--ps-ink-muted)]",
        className,
      )}
      {...props}
    />
  );
});
Label.displayName = "Label";
