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
        surface: "var(--ps-surface)",
        "surface-elevated": "var(--ps-surface-elevated)",
        "surface-muted": "var(--ps-surface-muted)",
        charcoal: "var(--ps-charcoal)",
        "charcoal-soft": "var(--ps-charcoal-soft)",
        "ink-muted": "var(--ps-ink-muted)",
        bronze: "var(--ps-bronze)",
        "bronze-hover": "var(--ps-bronze-hover)",
        "bronze-soft": "var(--ps-bronze-soft)",
        "bronze-ink": "var(--ps-bronze-ink)",
        border: "var(--ps-border-subtle)",
        "border-strong": "var(--ps-border-strong)",
        sage: "var(--ps-sage)",
        "sage-soft": "var(--ps-sage-soft)",
        ochre: "var(--ps-ochre)",
        "ochre-soft": "var(--ps-ochre-soft)",
        terracotta: "var(--ps-terracotta)",
        "terracotta-soft": "var(--ps-terracotta-soft)",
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
