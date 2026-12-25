import type { Config } from "tailwindcss";
import defaultTheme from "tailwindcss/defaultTheme";
import tailwindAnimate from "tailwindcss-animate";

export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      fontFamily: {
        // --font-ui is set in index.css and switched by Settings > Appearance.
        sans: ["var(--font-ui)"],
        mono: ['"Atkinson Hyperlegible Mono Variable"', '"BIZ UDPGothic"', ...defaultTheme.fontFamily.mono],
        // Source code in the PR diff: the face of the Azure DevOps web diff.
        code: ["Consolas", '"Cascadia Mono"', '"BIZ UDGothic"', ...defaultTheme.fontFamily.mono],
      },
      // Compact text sizes with explicit line-heights so chips and dense rows
      // keep clean visual hierarchy (12.5px / 11.25px / 10.3px at 15px root).
      fontSize: {
        xs: ["0.8333rem", { lineHeight: "1.125rem" }],
        // Code lines of the PR diff: 12px on 16px rows, as on Azure DevOps, at every window width. A ratio, not a
        // length: the zero-size indent inside a row would otherwise make that row taller.
        code: ["12px", { lineHeight: "calc(16 / 12)" }],
        "2xs": ["0.75rem", { lineHeight: "1rem" }],
        "3xs": ["0.6875rem", { lineHeight: "0.9375rem" }],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        field: "hsl(var(--field))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        link: "hsl(var(--link))",
        diff: {
          number: "hsl(var(--diff-number))",
          "add-line": "hsl(var(--diff-add-line))",
          "add-word": "hsl(var(--diff-add-word))",
          "del-line": "hsl(var(--diff-del-line))",
          "del-word": "hsl(var(--diff-del-word))",
        },
        success: "hsl(var(--success))",
        warning: "hsl(var(--warning))",
        info: "hsl(var(--info))",
        folder: "hsl(var(--folder) / <alpha-value>)",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
    },
  },
  plugins: [tailwindAnimate],
} satisfies Config;
