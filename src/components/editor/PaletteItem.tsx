import type { ReactNode } from "react";
import { DND } from "./constants";

export function PaletteItem({
  payload,
  icon,
  label,
  onClick,
  primary,
  tone,
}: {
  payload: string;
  icon: ReactNode;
  label: string;
  onClick: () => void;
  primary?: boolean;
  tone?: "orange" | "yellow" | "green" | undefined;
}) {
  const border =
    tone === "orange"
      ? "border-orange-500/40 hover:border-orange-500"
      : tone === "yellow"
        ? "border-yellow-500/40 hover:border-yellow-500"
        : tone === "green"
          ? "border-green-800/40 hover:border-green-700"
          : "hover:border-primary";
  const chip = primary
    ? "bg-primary text-primary-foreground"
    : tone === "orange"
      ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
      : tone === "yellow"
        ? "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400"
        : tone === "green"
          ? "bg-green-800/15 text-green-800 dark:text-green-500"
          : "bg-accent text-accent-foreground";
  return (
    <button
      type="button"
      draggable
      onClick={onClick}
      onDragStart={(e) => e.dataTransfer.setData(DND, payload)}
      className={`flex w-full cursor-grab items-center gap-3 rounded-xl border bg-card p-3 text-left text-sm active:cursor-grabbing ${border}`}
    >
      <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${chip}`}>{icon}</span>
      {label}
    </button>
  );
}
