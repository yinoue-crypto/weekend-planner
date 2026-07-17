"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import DayPlanView from "@/components/DayPlanView";
import type { SharedDayPlan } from "@/lib/types";

export default function SharedPlanPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const [plan, setPlan] = useState<SharedDayPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) {
      setError("プランIDがありません");
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/plans?id=${encodeURIComponent(id)}`);
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error || "プランを取得できませんでした");
        }
        const data = (await res.json()) as SharedDayPlan;
        if (!cancelled) setPlan(data);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "読み込みに失敗しました");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className="flex flex-col min-h-screen pb-16 px-6 pt-4 safe-top">
      <header className="animate-rise">
        <Link href="/" className="text-sm text-muted min-h-11 inline-flex items-center">
          週末ナビへ
        </Link>
        <h1 className="mt-3 font-display text-[1.75rem] font-semibold text-[var(--ink)]">
          共有プラン
        </h1>
        <p className="mt-2 text-sm text-muted">閲覧専用です。編集はできません。</p>
      </header>

      <main className="mt-6">
        {loading ? (
          <div className="text-center text-muted py-10 text-sm">読み込み中…</div>
        ) : null}
        {error ? (
          <div className="surface-panel px-5 py-8 text-center">
            <p className="text-[var(--ink)]">{error}</p>
            <Link href="/decide" className="btn-text inline-flex min-h-11 items-center mt-4">
              自分のプランを作る
            </Link>
          </div>
        ) : null}
        {plan ? <DayPlanView plan={plan} readOnly /> : null}
      </main>
    </div>
  );
}
