import type { Config } from "tailwindcss";
import { fontFamily } from "tailwindcss/defaultTheme";

import baseConfig from "@kan/tailwind-config/web";

export default {
  darkMode: "class",
  content: [...baseConfig.content],
  plugins: [require("@tailwindcss/typography")],
  presets: [baseConfig],
  theme: {
    extend: {
      colors: {
        "light-50": "#ffffff",
        "light-100": "#f4f4f4",
        "light-200": "#e9e9e9",
        "light-900": "#616161",
        "light-1000": "#101010",
        "dark-50": "#101010",
        "dark-100": "#181818",
        "dark-900": "#b0b0b0",
        "dark-1000": "#fafafa",
      },
      fontFamily: {
        sans: ["Helvetica Neue", "Helvetica", "Arial", ...fontFamily.sans],
        mono: ["var(--font-geist-mono)", ...fontFamily.mono],
      },
    },
  },
} satisfies Config;
