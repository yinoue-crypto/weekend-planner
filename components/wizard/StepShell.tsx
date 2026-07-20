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
  /** 無効時にCTA上へ表示する理由（例: 食べたいジャンルを選んでください） */
  nextDisabledReason?: string;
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
  nextDisabledReason,
  nextLabel = "次へ",
}: Props) {
  const progress = (step / total) * 100;
  return (
    <div className="flex flex-col min-h-screen">
      <div className="px-6 pt-4 safe-top">
        <div className="flex items-center justify-between gap-3 text-sm text-muted">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="shrink-0 min-h-11 flex items-center active:opacity-70"
            >
              戻る
            </button>
          ) : (
            <Link
              href="/"
              className="shrink-0 min-h-11 flex items-center active:opacity-70"
            >
              ホーム
            </Link>
          )}
          <span className="tabular-nums tracking-wide text-xs">
            {step} / {total}
          </span>
        </div>
        <div className="mt-3 h-[2px] overflow-hidden bg-[var(--line)]">
          <div
            className="h-full bg-[var(--accent)] transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <div className="flex-1 px-6 pt-8 pb-36 animate-rise">
        <h1 className="font-display text-[1.75rem] leading-snug font-semibold text-[var(--ink)]">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-2 text-sm leading-relaxed text-muted">{subtitle}</p>
        ) : null}
        <div className="mt-8">{children}</div>
      </div>

      <div className="fixed inset-x-0 bottom-0 mx-auto max-w-md bg-gradient-to-t from-[var(--linen)] via-[var(--linen)]/95 to-transparent px-6 pt-8 pb-6 safe-bottom">
        {nextDisabled && nextDisabledReason ? (
          <p className="mb-2 text-center text-xs text-[var(--warm)]">
            {nextDisabledReason}
          </p>
        ) : null}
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
