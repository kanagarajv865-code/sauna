import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/**/*.{ts,tsx}",
    "../../packages/ui/src/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        canvas: "var(--ps-canvas)",
        "canvas-warm": "var(--ps-canvas-warm)",
        surface: "var(--ps-surface)",
        "surface-elevated": "var(--ps-surface-elevated)",
        "surface-muted": "var(--ps-surface-muted)",
        charcoal: "var(--ps-charcoal)",
        "charcoal-deep": "var(--ps-charcoal-deep)",
        "charcoal-soft": "var(--ps-charcoal-soft)",
        "ink-muted": "var(--ps-ink-muted)",
        "ink-subtle": "var(--ps-ink-subtle)",
        bronze: "rgb(var(--ps-bronze-rgb) / <alpha-value>)",
        "bronze-hover": "var(--ps-bronze-hover)",
        "bronze-soft": "rgb(var(--ps-bronze-soft-rgb) / <alpha-value>)",
        "bronze-ink": "var(--ps-bronze-ink)",
        cedar: "var(--ps-cedar)",
        sage: "rgb(var(--ps-sage-rgb) / <alpha-value>)",
        "sage-soft": "rgb(var(--ps-sage-soft-rgb) / <alpha-value>)",
        ochre: "rgb(var(--ps-ochre-rgb) / <alpha-value>)",
        "ochre-soft": "rgb(var(--ps-ochre-soft-rgb) / <alpha-value>)",
        terracotta: "rgb(var(--ps-terracotta-rgb) / <alpha-value>)",
        "terracotta-soft": "rgb(var(--ps-terracotta-soft-rgb) / <alpha-value>)",
        border: "var(--ps-border-subtle)",
        "border-strong": "var(--ps-border-strong)",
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
