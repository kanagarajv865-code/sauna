import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "../lib/cn";

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium tracking-[0.01em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ps-bronze)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ps-canvas)] disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        primary:
          "bg-[var(--ps-bronze)] text-[var(--ps-canvas)] hover:bg-[var(--ps-bronze-hover)] shadow-sm",
        charcoal:
          "bg-[var(--ps-charcoal)] text-[var(--ps-canvas)] hover:bg-[var(--ps-charcoal-soft)] shadow-sm",
        outline:
          "border border-[var(--ps-border-strong)] bg-[var(--ps-surface-elevated)] text-[var(--ps-charcoal)] hover:bg-[var(--ps-surface)]",
        subtle:
          "bg-[var(--ps-surface)] text-[var(--ps-charcoal)] hover:bg-[var(--ps-surface-muted)]",
        ghost:
          "text-[var(--ps-charcoal)] hover:bg-[var(--ps-surface)]",
      },
      size: {
        sm: "h-9 px-3.5 text-xs",
        md: "h-11 px-5 text-sm",
        lg: "h-12 px-6 text-base",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
