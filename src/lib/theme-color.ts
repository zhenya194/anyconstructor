export const THEME_COLORS = ["blue", "green", "pink", "none"] as const;

export type ThemeColor = (typeof THEME_COLORS)[number];

export const DEFAULT_THEME_COLOR: ThemeColor = "blue";

/** localStorage key shared with the inline boot script in `__root.tsx`. */
export const THEME_COLOR_STORAGE_KEY = "theme-color";

/** Swatch previews used by the settings picker. */
export const THEME_COLOR_SWATCH: Record<ThemeColor, string> = {
  blue: "oklch(0.58 0.16 240)",
  green: "oklch(0.6 0.12 155)",
  pink: "oklch(0.62 0.14 350)",
  none: "linear-gradient(135deg, oklch(1 0 0) 50%, oklch(0.16 0 0) 50%)",
};

export function isThemeColor(value: unknown): value is ThemeColor {
  return typeof value === "string" && (THEME_COLORS as readonly string[]).includes(value);
}

export function readStoredThemeColor(): ThemeColor {
  if (typeof localStorage === "undefined") return DEFAULT_THEME_COLOR;
  try {
    const stored = localStorage.getItem(THEME_COLOR_STORAGE_KEY);
    return isThemeColor(stored) ? stored : DEFAULT_THEME_COLOR;
  } catch {
    return DEFAULT_THEME_COLOR;
  }
}

/** Applies the palette through the `data-theme-color` attribute on `<html>`. */
export function applyThemeColor(color: ThemeColor): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute("data-theme-color", color);
}

export function saveThemeColor(color: ThemeColor): void {
  applyThemeColor(color);
  try {
    localStorage.setItem(THEME_COLOR_STORAGE_KEY, color);
  } catch {
    // Storage may be unavailable (e.g. Safari private mode); the color still applies.
  }
}
