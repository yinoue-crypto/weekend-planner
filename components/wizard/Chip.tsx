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
        "rounded-[var(--radius-md)] border-[1.5px] px-4 py-3.5 text-left text-sm font-semibold transition-all duration-200 active:scale-[0.97] min-h-11",
        fullWidth ? "w-full" : "",
        selected
          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)] shadow-[0_6px_16px_rgba(20,184,166,0.16)] chip-selected"
          : "border-[var(--line)] bg-[color-mix(in_srgb,var(--paper)_78%,transparent)] text-[var(--ink)] hover:border-[var(--accent)]/45",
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
            "h-2.5 w-2.5 shrink-0 rounded-full transition-all duration-200",
            selected
              ? "bg-[var(--warm)] scale-110"
              : "bg-transparent border border-[var(--line)]",
          ].join(" ")}
          aria-hidden
        />
      </span>
    </button>
  );
}
