import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/**/*.{ts,tsx}",
    "../../packages/ui/src/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "rgb(var(--ps-canvas-rgb) / <alpha-value>)",
        "canvas-warm": "rgb(var(--ps-canvas-warm-rgb) / <alpha-value>)",
        surface: "rgb(var(--ps-surface-rgb) / <alpha-value>)",
        "surface-elevated": "rgb(var(--ps-surface-elevated-rgb) / <alpha-value>)",
        "surface-muted": "rgb(var(--ps-surface-muted-rgb) / <alpha-value>)",
        charcoal: "rgb(var(--ps-charcoal-rgb) / <alpha-value>)",
        "charcoal-deep": "rgb(var(--ps-charcoal-deep-rgb) / <alpha-value>)",
        "charcoal-soft": "rgb(var(--ps-charcoal-soft-rgb) / <alpha-value>)",
        "ink-muted": "rgb(var(--ps-ink-muted-rgb) / <alpha-value>)",
        "ink-subtle": "rgb(var(--ps-ink-subtle-rgb) / <alpha-value>)",
        bronze: "rgb(var(--ps-bronze-rgb) / <alpha-value>)",
        "bronze-hover": "rgb(var(--ps-bronze-hover-rgb) / <alpha-value>)",
        "bronze-soft": "rgb(var(--ps-bronze-soft-rgb) / <alpha-value>)",
        "bronze-ink": "rgb(var(--ps-bronze-ink-rgb) / <alpha-value>)",
        cedar: "rgb(var(--ps-cedar-rgb) / <alpha-value>)",
        sage: "rgb(var(--ps-sage-rgb) / <alpha-value>)",
        "sage-soft": "rgb(var(--ps-sage-soft-rgb) / <alpha-value>)",
        "sage-border": "var(--ps-sage-border)",
        ochre: "rgb(var(--ps-ochre-rgb) / <alpha-value>)",
        "ochre-soft": "rgb(var(--ps-ochre-soft-rgb) / <alpha-value>)",
        "ochre-border": "var(--ps-ochre-border)",
        terracotta: "rgb(var(--ps-terracotta-rgb) / <alpha-value>)",
        "terracotta-soft": "rgb(var(--ps-terracotta-soft-rgb) / <alpha-value>)",
        border: "rgb(var(--ps-border-subtle-rgb) / <alpha-value>)",
        "border-strong": "rgb(var(--ps-border-strong-rgb) / <alpha-value>)",
        "terracotta-border": "var(--ps-terracotta-border)",
        "border-bronze": "var(--ps-border-bronze)",
      },
      boxShadow: {
        xs: "var(--ps-shadow-xs)",
        soft: "var(--ps-shadow-soft)",
        elevated: "var(--ps-shadow-elevated)",
        float: "var(--ps-shadow-float)",
      },
      transitionTimingFunction: {
        sanctuary: "var(--ps-ease-sanctuary)",
        tactile: "var(--ps-ease-tactile)",
      },
      fontFamily: {
        serif: ["var(--ps-font-serif)"],
        sans: ["var(--ps-font-sans)"],
        mono: ["var(--ps-font-mono)"],
      },
    },
  },
  plugins: [],
};

export default config;
