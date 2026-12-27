import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type SlidingTabItem<T extends string> = {
  id: T;
  label: string;
  /** Optional icon shown before the label (journal views). */
  icon?: ReactNode;
  /** Optional counter badge shown after the label (dashboard filters). */
  count?: number;
  /** Optional pill background when this option is active (defaults to the primary color). */
  pillClassName?: string;
};

/**
 * Segmented control with the blue pill that slides to the active option,
 * shared by the dashboard filters, the chat tabs and the marketplace platform
 * pickers so every Telegram/Discord switch behaves the same way.
 * A `null` value means nothing is picked yet (the pill stays hidden).
 */
export function SlidingTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  stretch = false,
  size = "md",
  className,
}: {
  items: readonly SlidingTabItem<T>[];
  value: T | null;
  onChange: (value: T) => void;
  ariaLabel?: string;
  /** Buttons share the row width equally (chat tabs). */
  stretch?: boolean;
  size?: "sm" | "md";
  className?: string;
}) {
  const refs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({});
  const [pill, setPill] = useState({ left: 0, width: 0 });
  // Labels and counts can change (locale switch, new bots), so the pill re-measures.
  const signature = items.map((item) => `${item.label}:${item.count ?? ""}`).join("|");

  const measure = useCallback(() => {
    if (value === null) {
      setPill((prev) => (prev.width === 0 && prev.left === 0 ? prev : { left: 0, width: 0 }));
      return;
    }
    const el = refs.current[value];
    if (!el) return;
    const left = el.offsetLeft;
    const width = el.offsetWidth;
    setPill((prev) => (prev.left === left && prev.width === width ? prev : { left, width }));
  }, [value]);

  useLayoutEffect(() => {
    measure();
    // Panels stay mounted while hidden (`display: none`), so the first measurement can
    // be 0×0. Observing the buttons re-measures once the tab strip becomes visible,
    // keeping the active pill under its label instead of leaving it invisible.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    for (const el of Object.values(refs.current) as (HTMLButtonElement | null | undefined)[]) {
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [measure, signature]);

  const activePillClassName = items.find((item) => item.id === value)?.pillClassName;
  const activeForeground = activePillClassName ? "text-white" : "text-primary-foreground";

  return (
    <div
      className={cn("relative flex rounded-xl border p-1", className)}
      role="group"
      aria-label={ariaLabel}
    >
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute bottom-1 top-1 z-0 rounded-lg shadow-xs transition-all duration-300 ease-out",
          activePillClassName ?? "bg-primary",
          value === null && "opacity-0",
        )}
        style={{ left: pill.left, width: pill.width }}
      />
      {items.map((item) => {
        const active = value === item.id;
        return (
          <button
            type="button"
            key={item.id}
            ref={(el) => {
              refs.current[item.id] = el;
            }}
            onClick={() => onChange(item.id)}
            aria-pressed={active}
            className={cn(
              "relative z-10 flex items-center gap-1.5 rounded-lg font-semibold whitespace-nowrap text-sm transition-colors",
              size === "sm" ? "px-2 py-1.5" : "px-3 py-1.5",
              stretch && "min-w-0 flex-1 justify-center",
              active ? activeForeground : "text-muted-foreground hover:text-foreground",
            )}
          >
            {item.icon && <span className="flex shrink-0 items-center">{item.icon}</span>}
            <span className={cn(stretch && "truncate")}>{item.label}</span>
            {item.count !== undefined && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-xs",
                  active
                    ? activePillClassName
                      ? "bg-white/20 text-white"
                      : "bg-primary-foreground/20 text-primary-foreground"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
