import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import {
  DEFAULT_THEME_COLOR,
  THEME_COLORS,
  THEME_COLOR_SWATCH,
  readStoredThemeColor,
  saveThemeColor,
  type ThemeColor,
} from "@/lib/theme-color";

export function ThemeColorPicker() {
  const { t } = useTranslation();
  const [color, setColor] = useState<ThemeColor>(DEFAULT_THEME_COLOR);

  useEffect(() => {
    setColor(readStoredThemeColor());
  }, []);

  const labels: Record<ThemeColor, string> = {
    blue: t.account.themeColorBlue,
    green: t.account.themeColorGreen,
    pink: t.account.themeColorPink,
    none: t.account.themeColorNone,
  };

  function choose(next: ThemeColor) {
    setColor(next);
    saveThemeColor(next);
  }

  return (
    <div className="flex flex-wrap gap-2">
      {THEME_COLORS.map((option) => {
        const active = color === option;
        return (
          <button
            key={option}
            type="button"
            onClick={() => choose(option)}
            aria-pressed={active}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition ${
              active ? "border-primary bg-primary/5" : "hover:bg-secondary"
            }`}
          >
            <span
              aria-hidden
              className="h-6 w-6 shrink-0 rounded-full border border-black/10 dark:border-white/20"
              style={{ background: THEME_COLOR_SWATCH[option] }}
            />
            {labels[option]}
            {active ? <Check className="h-4 w-4 text-primary" /> : null}
          </button>
        );
      })}
    </div>
  );
}
