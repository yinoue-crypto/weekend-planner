"use client";

import Link from "next/link";
import type { ReactNode } from "react";

type Props = {
  step: number;
  total: number;
  title: string;
  subtitle?: string;
  children: ReactNode;
  onBack?: () => void;
  onNext: () => void;
  nextDisabled?: boolean;
  nextLabel?: string;
};

export default function StepShell({
  step,
  total,
  title,
  subtitle,
  children,
  onBack,
  onNext,
  nextDisabled,
  nextLabel = "次へ",
}: Props) {
  const progress = (step / total) * 100;
  return (
    <div className="flex flex-col min-h-screen">
      <div className="px-6 pt-4 safe-top">
        <div className="flex items-center justify-between gap-3 text-sm">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="shrink-0 min-h-11 flex items-center font-semibold text-[var(--accent-deep)] active:opacity-70"
            >
              戻る
            </button>
          ) : (
            <Link
              href="/"
              className="shrink-0 min-h-11 flex items-center font-semibold text-[var(--accent-deep)] active:opacity-70"
            >
              ホーム
            </Link>
          )}
          <span className="rounded-full bg-[var(--warm-soft)] px-3 py-1 text-xs font-bold tabular-nums tracking-wide text-[var(--warm)]">
            {step} / {total}
          </span>
        </div>
        <div className="progress-track mt-3">
          <div className="progress-fill" style={{ width: `${progress}%` }} />
        </div>
      </div>

      <div className="flex-1 px-6 pt-8 pb-36 animate-rise">
        <h1 className="font-display text-[1.85rem] leading-snug font-semibold text-[var(--ink)]">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-2 text-sm leading-relaxed text-muted">{subtitle}</p>
        ) : null}
        <div className="mt-8">{children}</div>
      </div>

      <div className="fixed inset-x-0 bottom-0 mx-auto max-w-md bg-gradient-to-t from-[var(--linen)] via-[color-mix(in_srgb,var(--linen)_92%,transparent)] to-transparent px-6 pt-10 pb-6 safe-bottom">
        <button
          type="button"
          onClick={onNext}
          disabled={nextDisabled}
          className="btn-primary w-full text-base disabled:opacity-40"
        >
          {nextLabel}
        </button>
      </div>
    </div>
  );
}
