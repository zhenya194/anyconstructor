import type { Platform } from "@/lib/flow";

const PLATFORMS = [
  { id: "telegram", label: "Telegram" },
  { id: "discord", label: "Discord" },
] as const;

/**
 * Two-button platform selector, used when a template fits both bot platforms.
 * `null` means nothing is picked yet, so the caller can require an explicit choice.
 */
export function PlatformPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Platform | null;
  onChange: (platform: Platform) => void;
}) {
  return (
    <div>
      <p className="text-sm font-semibold">{label}</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {PLATFORMS.map((option) => (
          <button
            type="button"
            key={option.id}
            onClick={() => onChange(option.id)}
            aria-pressed={value === option.id}
            className={`rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
              value === option.id
                ? "border-primary bg-primary/5 text-primary"
                : "bg-background hover:bg-secondary"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Platform badges for a template or project card. */
export function PlatformBadges({ platforms }: { platforms: Platform[] }) {
  return (
    <>
      {platforms.map((platform) => (
        <span
          key={platform}
          className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-medium ${
            platform === "discord"
              ? "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400"
              : "bg-sky-500/10 text-sky-600 dark:text-sky-400"
          }`}
        >
          {platform === "discord" ? "Discord" : "Telegram"}
        </span>
      ))}
    </>
  );
}
