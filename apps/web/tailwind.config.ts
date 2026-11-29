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
        bronze: "var(--ps-bronze)",
        "bronze-hover": "var(--ps-bronze-hover)",
        "bronze-soft": "var(--ps-bronze-soft)",
        "bronze-ink": "var(--ps-bronze-ink)",
        cedar: "var(--ps-cedar)",
        sage: "var(--ps-sage)",
        "sage-soft": "var(--ps-sage-soft)",
        ochre: "var(--ps-ochre)",
        "ochre-soft": "var(--ps-ochre-soft)",
        terracotta: "var(--ps-terracotta)",
        "terracotta-soft": "var(--ps-terracotta-soft)",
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
