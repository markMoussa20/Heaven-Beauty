/**
 * Christmas theme switches. Everything seasonal lives in src/theme/christmas/
 * so it can be removed in one go in January.
 *
 * The theme is ON by default on the christmas branch, so a deploy of this branch
 * needs no hosting settings. NEXT_PUBLIC_CHRISTMAS_THEME=false turns it off
 * (inlined at build time); with it off the site renders exactly as before.
 * NEXT_PUBLIC_CHRISTMAS_GLOW=gradient|plain   look of the two "glow" sections on Home
 *                                             (default gradient; ?glow=plain overrides it for review).
 */
export const CHRISTMAS_THEME_ENABLED =
  process.env.NEXT_PUBLIC_CHRISTMAS_THEME !== "false";

export type ChristmasGlowVariant = "gradient" | "plain";

const DEFAULT_GLOW: ChristmasGlowVariant =
  process.env.NEXT_PUBLIC_CHRISTMAS_GLOW === "plain" ? "plain" : "gradient";

/** The glow variant to render, or null when the theme is off. */
export function resolveChristmasGlow(
  queryValue?: string | string[] | null,
): ChristmasGlowVariant | null {
  if (!CHRISTMAS_THEME_ENABLED) return null;
  const value = Array.isArray(queryValue) ? queryValue[0] : queryValue;
  if (value === "plain" || value === "gradient") return value;
  return DEFAULT_GLOW;
}

/** Class put on <html> while the theme is on; christmas.css scopes every override under it. */
export const CHRISTMAS_THEME_CLASS = "theme-christmas";

export const XMAS = {
  accent: "#B0516F",
  mid: "#D98CA3",
  light: "#F6C9D6",
  gold: "#E9C27D",
  pageBg: "#FBE9EE",
  glowText: "#A3445F",
  bulbs: ["#F7D27E", "#FFFFFF", "#EE8FAD", "#C25578"],
} as const;

/** Deterministic pseudo-random generator, so server and client render the same artwork. */
export function seededRandom(seed: number) {
  let s = seed;
  return () => (s = (s * 9301 + 49297) % 233280) / 233280;
}

const BRAND_COLOR_TOKENS: Record<string, string> = {
  "#6c93c4": "var(--hb-accent)",
  "#e6ecf4": "var(--hb-bg)",
  "#a8c7ea": "var(--hb-btn)",
  "#8eb2dc": "var(--hb-btn-hover)",
  "#aac2e4": "var(--hb-btn2)",
  "#98b5dd": "var(--hb-btn2-hover)",
  "#b7cdea": "var(--hb-light)",
  "#86a3d3": "var(--hb-bar)",
  "#bfbdbb": "var(--hb-border)",
};

/**
 * Colours stored in the database (e.g. the promo bar set up in admin) are plain
 * hex values. While the theme is on, brand blues are swapped for their theme token.
 */
export function themeStoredColor<T extends string | null | undefined>(color: T): T | string {
  if (!CHRISTMAS_THEME_ENABLED || !color) return color;
  return BRAND_COLOR_TOKENS[color.trim().toLowerCase()] ?? color;
}
