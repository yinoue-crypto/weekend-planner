"use client";

import type { ReactNode } from "react";

type Props = {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
  icon?: string;
  fullWidth?: boolean;
};

export default function Chip({ selected, onClick, children, icon, fullWidth }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "rounded-[var(--radius-md)] border px-4 py-3.5 text-left text-sm font-medium transition-all duration-200 active:scale-[0.98] min-h-11",
        fullWidth ? "w-full" : "",
        selected
          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)] chip-selected"
          : "border-[var(--line)] bg-[color-mix(in_srgb,var(--paper)_70%,transparent)] text-[var(--ink)] hover:border-[var(--accent)]/40",
      ].join(" ")}
    >
      <span className="flex items-center gap-2.5">
        {icon ? (
          <span className="text-base opacity-70" aria-hidden>
            {icon}
          </span>
        ) : null}
        <span className="flex-1 leading-snug">{children}</span>
        <span
          className={[
            "h-2 w-2 shrink-0 rounded-full transition-colors",
            selected ? "bg-[var(--accent)]" : "bg-transparent border border-[var(--line)]",
          ].join(" ")}
          aria-hidden
        />
      </span>
    </button>
  );
}
