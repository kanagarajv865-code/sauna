import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/cn";

export const badgeVariants = cva(
  "inline-flex items-center rounded-full px-3 py-1 text-[0.72rem] font-semibold tracking-[0.06em]",
  {
    variants: {
      tone: {
        bronze: "bg-[var(--ps-bronze-soft)] text-[var(--ps-bronze-ink)]",
        sand: "bg-[var(--ps-surface)] text-[var(--ps-charcoal-soft)]",
        charcoal: "bg-[var(--ps-charcoal)] text-[var(--ps-canvas)]",
        sage: "bg-[var(--ps-sage-soft)] text-[var(--ps-sage)]",
        ochre: "bg-[var(--ps-ochre-soft)] text-[var(--ps-ochre)]",
        terracotta: "bg-[var(--ps-terracotta-soft)] text-[var(--ps-terracotta)]",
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
