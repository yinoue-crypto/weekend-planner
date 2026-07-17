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
    <div className="flex flex-col min-h-screen pb-16 px-5 pt-4 safe-top">
      <header>
        <Link href="/" className="text-xs text-stone-500 dark:text-stone-400">
          ← 週末ナビへ
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-stone-900 dark:text-stone-100">
          共有プラン
        </h1>
        <p className="text-sm text-stone-600 dark:text-stone-300">
          閲覧専用です。編集はできません。
        </p>
      </header>

      <main className="mt-5">
        {loading ? (
          <div className="text-center text-stone-500 py-10">読み込み中…</div>
        ) : null}
        {error ? (
          <div className="rounded-2xl bg-white dark:bg-stone-800 px-5 py-8 text-center text-stone-600 dark:text-stone-300">
            {error}
            <Link
              href="/decide"
              className="block mt-4 font-bold text-orange-600 dark:text-orange-400"
            >
              自分のプランを作る →
            </Link>
          </div>
        ) : null}
        {plan ? <DayPlanView plan={plan} readOnly /> : null}
      </main>
    </div>
  );
}
