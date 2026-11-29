import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/cn";

export const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[0.72rem] font-semibold tracking-[0.06em]",
  {
    variants: {
      tone: {
        bronze: "border-[var(--ps-bronze-border)] bg-[var(--ps-bronze-soft)] text-[var(--ps-bronze-ink)]",
        sand: "border-[var(--ps-border-subtle)] bg-[var(--ps-surface)] text-[var(--ps-charcoal-soft)]",
        charcoal: "border-transparent bg-[var(--ps-charcoal)] text-[var(--ps-canvas)]",
        sage: "border-[var(--ps-sage-border)] bg-[var(--ps-sage-soft)] text-[var(--ps-sage)]",
        ochre: "border-[var(--ps-ochre-border)] bg-[var(--ps-ochre-soft)] text-[var(--ps-ochre)]",
        terracotta: "border-[var(--ps-terracotta-border)] bg-[var(--ps-terracotta-soft)] text-[var(--ps-terracotta)]",
      },
    },
    defaultVariants: {
      tone: "sand",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, tone, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone, className }))} {...props} />;
}
