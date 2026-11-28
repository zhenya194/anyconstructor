import type { Platform } from "@/lib/flow";
import { SlidingTabs } from "@/components/SlidingTabs";

const PLATFORMS = [
  { id: "telegram", label: "Telegram" },
  { id: "discord", label: "Discord" },
] as const;

/**
 * Two-option platform selector, used when a template fits both bot platforms.
 * `null` means nothing is picked yet, so the caller can require an explicit choice.
 * Renders as the same sliding pill as the dashboard's platform switch.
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
      <SlidingTabs
        className="mt-2"
        items={PLATFORMS}
        value={value}
        onChange={onChange}
        ariaLabel={label}
      />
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
