import type { Config } from "tailwindcss";

// All colours point at CSS variables in src/styles/tokens.css. Change tokens only there.
// Function colours so opacity modifiers (bg-ink/30, border-brand/40, …) work with CSS variables.
const v = (name: string) => ({ opacityValue }: { opacityValue?: string }) =>
  opacityValue === undefined || opacityValue === "1" ? `var(--${name})`
    : `color-mix(in srgb, var(--${name}) calc(${opacityValue} * 100%), transparent)`;

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    fontFamily: {
      sans: ['"Rubik"', "sans-serif"],
      mono: ['"IBM Plex Mono"', "monospace"],
    },
    // The type scale of design-system/MASTER.md: 12, 13, 14, 16, 20, 28. Nothing else.
    fontSize: {
      xs: ["12px", "16px"],
      sm: ["13px", "18px"],
      base: ["14px", "20px"],
      md: ["16px", "23px"],
      lg: ["20px", "25px"],
      xl: ["28px", "35px"],
    },
    fontWeight: { normal: "400", medium: "500", semibold: "600" },
    colors: {
      transparent: "transparent",
      current: "currentColor",
      white: "#FFFFFF",
      paper: v("paper"), surface: v("surface"), line: v("line"), "line-strong": v("line-strong"),
      ink: v("ink"), muted: v("muted"), brand: v("brand"), "brand-ink": v("brand-ink"), "brand-tint": v("brand-tint"),
      w1: v("w1"), "w1-tint": v("w1-tint"), w2: v("w2"), "w2-text": v("w2-text"), "w2-tint": v("w2-tint"),
      success: v("success"), "success-ink": v("success-ink"), ok: v("ok"), "ok-bg": v("ok-bg"), risk: v("risk"), "risk-bg": v("risk-bg"),
      blocked: v("blocked"), "blocked-bg": v("blocked-bg"), shelf: v("shelf"), "shelf-slot": v("shelf-slot"), sun: v("sun"),
    },
    borderRadius: { none: "0", sm: "4px", md: "6px", DEFAULT: "8px", lg: "12px", xl: "16px", "2xl": "20px", full: "9999px" },
    extend: {
      boxShadow: { pop: "0 12px 32px rgba(16,24,40,.14)", card: "var(--shadow-card)" },
      transitionTimingFunction: { out: "cubic-bezier(.2,.8,.2,1)" },
    },
  },
  plugins: [],
} satisfies Config;
