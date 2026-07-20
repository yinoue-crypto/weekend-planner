import type { Metadata } from "next";
import Link from "next/link";
import DayPlanView from "@/components/DayPlanView";
import { parseSharedDayPlan } from "@/lib/sharedPlan";
import { isKvConfigured, kvGet } from "@/lib/upstash";
import type { SharedDayPlan } from "@/lib/types";
import { formatTargetDateLabel, resolveTargetDate } from "@/lib/types";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

function normalizeId(raw: string): string | null {
  const id = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(id)) return null;
  return id;
}

async function loadPlan(rawId: string): Promise<SharedDayPlan | null> {
  const id = normalizeId(rawId);
  if (!id || !isKvConfigured()) return null;
  try {
    const raw = await kvGet(`shared-plan:${id}`);
    if (!raw) return null;
    return parseSharedDayPlan(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const plan = await loadPlan(id);
  if (!plan) {
    return { title: "共有プラン｜週末ナビ" };
  }
  const stops = plan.stops.map((s) => s.place.name).slice(0, 3).join(" → ");
  const dateLabel = plan.choices.targetDate
    ? `${formatTargetDateLabel(resolveTargetDate(plan.choices))} · `
    : "";
  const description = `${dateLabel}${stops}${plan.stops.length > 3 ? " ほか" : ""}（${
    plan.duration === "full" ? "終日" : "半日"
  }コース）`;
  return {
    title: `${plan.title}｜週末ナビ`,
    description,
    openGraph: {
      title: plan.title,
      description,
      siteName: "週末ナビ",
      type: "article",
    },
  };
}

export default async function SharedPlanPage({ params }: Params) {
  const { id } = await params;
  const plan = await loadPlan(id);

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
        {plan ? (
          <>
            <DayPlanView plan={plan} readOnly />
            <div className="mt-6 text-center">
              <Link href="/decide" className="btn-ghost inline-flex">
                自分でもプランを作ってみる
              </Link>
            </div>
          </>
        ) : (
          <div className="surface-panel px-5 py-8 text-center">
            <p className="text-[var(--ink)]">
              プランが見つかりませんでした（期限切れの可能性があります）。
            </p>
            <Link href="/decide" className="btn-text inline-flex min-h-11 items-center mt-4">
              自分のプランを作る
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
