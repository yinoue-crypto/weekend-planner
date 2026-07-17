"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import DayPlanView from "@/components/DayPlanView";
import PlaceCard from "@/components/PlaceCard";
import { formatTravelMinutes } from "@/lib/distance";
import { formatFoodCategoryLabels, sessionWantsFood } from "@/lib/food";
import { buildDayPlan } from "@/lib/plan";
import { getAllPlaces } from "@/lib/places";
import { rankPlaces } from "@/lib/scoring";
import {
  addExcluded,
  addFavorite,
  loadExcluded,
  loadFavorites,
  loadHome,
  loadLastSession,
  loadVisits,
  recordVisit,
  removeFavorite,
} from "@/lib/storage";
import type {
  DayPlan,
  ExcludedPlace,
  HomeBase,
  Place,
  ScoredPlace,
  SessionChoices,
  VisitRecord,
  WeatherSnapshot,
} from "@/lib/types";
import { normalizeSessionChoices, MAX_SUGGESTION_RESULTS, TRAVEL_TIME_LIMITS } from "@/lib/types";

type LastSession = {
  choices: SessionChoices;
  weather: WeatherSnapshot | null;
};

const PAGE_SIZE = 5;

export default function ResultsPage() {
  const router = useRouter();
  const [session, setSession] = useState<LastSession | null>(null);
  const [home, setHome] = useState<HomeBase | null>(null);
  const [favorites, setFavorites] = useState<Place[]>([]);
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [excluded, setExcluded] = useState<ExcludedPlace[]>([]);
  const [reshuffleKey, setReshuffleKey] = useState(0);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [excludedToast, setExcludedToast] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);

  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planMeta, setPlanMeta] = useState<{
    usedGemini: boolean;
    warning?: string;
  } | null>(null);

  useEffect(() => {
    const last = loadLastSession<LastSession>();
    if (!last) {
      router.replace("/decide");
      return;
    }
    setSession({
      ...last,
      choices: normalizeSessionChoices(last.choices),
    });
    setHome(loadHome());
    setFavorites(loadFavorites());
    setVisits(loadVisits());
    setExcluded(loadExcluded());
  }, [router]);

  const favoriteIds = useMemo(
    () => new Set(favorites.map((p) => p.id)),
    [favorites],
  );

  const excludedIds = useMemo(
    () => new Set(excluded.map((e) => e.placeId)),
    [excluded],
  );

  const allRanked: ScoredPlace[] = useMemo(() => {
    if (!session || !home) return [];
    const places = getAllPlaces(favorites);
    return rankPlaces(
      places,
      session.choices,
      session.weather,
      home,
      visits,
      favoriteIds,
      excludedIds,
      { jitter: true },
    );
    // reshuffleKey forces re-shuffle when "別の候補" is tapped
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, home, visits, favoriteIds, excludedIds, reshuffleKey, favorites]);

  // 即時にルールベースを出し、並行して Gemini で洗練
  useEffect(() => {
    if (!session || !home) return;
    if (allRanked.length === 0) {
      setPlan(null);
      setPlanMeta(null);
      setPlanLoading(false);
      return;
    }

    const instant = buildDayPlan(
      allRanked,
      session.choices,
      session.weather,
      home,
    );
    instant.generatedBy = "rules";
    setPlan(instant);
    setPlanMeta({ usedGemini: false });
    setPlanLoading(true);

    const controller = new AbortController();
    const varietyHint =
      reshuffleKey > 0
        ? `前回と違う組み合わせを優先してください（再生成 #${reshuffleKey}）`
        : undefined;

    (async () => {
      try {
        const res = await fetch("/api/generate-plan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            choices: session.choices,
            weather: session.weather,
            home,
            ranked: allRanked.slice(0, 16),
            varietyHint,
          }),
        });
        const body = (await res.json().catch(() => null)) as {
          plan?: DayPlan;
          usedGemini?: boolean;
          warning?: string;
          error?: string;
        } | null;
        if (!res.ok || !body?.plan) {
          setPlanMeta({
            usedGemini: false,
            warning: body?.error || body?.warning || "AIプランを取得できませんでした",
          });
          return;
        }
        if (!controller.signal.aborted) {
          setPlan(body.plan);
          setPlanMeta({
            usedGemini: Boolean(body.usedGemini),
            warning: body.warning,
          });
        }
      } catch (e) {
        if (controller.signal.aborted) return;
        setPlanMeta({
          usedGemini: false,
          warning:
            e instanceof Error ? e.message : "AIプランの生成に失敗しました",
        });
      } finally {
        if (!controller.signal.aborted) setPlanLoading(false);
      }
    })();

    return () => controller.abort();
  }, [allRanked, session, home, reshuffleKey]);

  const planPlaceIds = useMemo(
    () => new Set(plan?.stops.map((s) => s.place.id) ?? []),
    [plan],
  );

  const altRanked = useMemo(
    () => allRanked.filter((s) => !planPlaceIds.has(s.place.id)),
    [allRanked, planPlaceIds],
  );

  const ranked = useMemo(
    () => altRanked.slice(0, visibleCount),
    [altRanked, visibleCount],
  );

  const hasMore = visibleCount < altRanked.length;

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    setShareUrl(null);
    setShareError(null);
  }, [reshuffleKey]);

  function handleToggleFavorite(place: Place) {
    if (favoriteIds.has(place.id)) {
      setFavorites(removeFavorite(place.id));
    } else {
      setFavorites(addFavorite({ ...place, source: place.source ?? "favorite" }));
    }
  }

  function handlePick(place: Place) {
    setVisits(recordVisit(place));
    setPickedId(place.id);
    setTimeout(() => {
      setPickedId(null);
    }, 2500);
  }

  function handleExclude(place: Place) {
    setExcluded(addExcluded(place));
    setExcludedToast(`「${place.name}」を除外しました`);
    setTimeout(() => setExcludedToast(null), 2500);
  }

  async function handleShare() {
    if (!plan) return;
    setShareBusy(true);
    setShareError(null);
    try {
      const res = await fetch("/api/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
        path?: string;
        id?: string;
      } | null;
      if (!res.ok) {
        throw new Error(body?.error || "共有リンクを作成できませんでした");
      }
      const path = body?.path || (body?.id ? `/p/${body.id}` : null);
      if (!path) throw new Error("共有リンクの発行に失敗しました");
      const url = `${window.location.origin}${path}`;
      setShareUrl(url);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url).catch(() => undefined);
      }
      if (navigator.share) {
        await navigator.share({ title: plan.title, text: plan.summary, url }).catch(() => undefined);
      }
    } catch (e) {
      setShareError(e instanceof Error ? e.message : "共有に失敗しました");
    } finally {
      setShareBusy(false);
    }
  }

  if (!session || !home) {
    return (
      <div className="px-5 pt-10 text-center text-stone-500">読み込み中…</div>
    );
  }

  const { minMinutes, maxMinutes } = session.choices.travelTimeRange;
  const travelFilterLabel =
    minMinutes <= TRAVEL_TIME_LIMITS.min && maxMinutes >= TRAVEL_TIME_LIMITS.max
      ? null
      : minMinutes === maxMinutes
        ? formatTravelMinutes(minMinutes)
        : `${formatTravelMinutes(minMinutes)}〜${formatTravelMinutes(maxMinutes)}`;

  const foodFilterLabel = sessionWantsFood(session.choices)
    ? formatFoodCategoryLabels(session.choices.foodCategories)
    : null;

  const durationLabel = session.choices.duration === "full" ? "終日" : "半日";

  return (
    <div className="flex flex-col min-h-screen pb-24">
      <header className="px-5 pt-4 safe-top">
        <Link
          href="/"
          className="text-xs text-stone-500 dark:text-stone-400"
        >
          ← ホームへ
        </Link>
        <h1 className="mt-2 text-2xl font-bold text-stone-900 dark:text-stone-100">
          今日のプラン
        </h1>
        <p className="text-sm text-stone-600 dark:text-stone-300">
          {planLoading
            ? "AIがプランを洗練中…"
            : planMeta?.usedGemini
              ? `${durationLabel}コースを Gemini が提案`
              : `${durationLabel}コースを自動生成しました`}
          {allRanked.length > 0 ? `（候補${allRanked.length}件から）` : ""}
        </p>
        {planMeta?.warning && !planMeta.usedGemini ? (
          <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
            {planMeta.warning.includes("GEMINI") ||
            planMeta.warning.includes("未設定")
              ? "Gemini API未設定のためルールベースで表示中"
              : `予備プランを表示中（${planMeta.warning}）`}
          </p>
        ) : null}
        {travelFilterLabel ? (
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            移動時間: {travelFilterLabel}（概算）
          </p>
        ) : null}
        {foodFilterLabel ? (
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            グルメ: {foodFilterLabel}
          </p>
        ) : null}
        {excluded.length > 0 ? (
          <Link
            href="/excluded"
            className="inline-block mt-2 text-sm font-medium text-orange-600 dark:text-orange-400"
          >
            除外リスト（{excluded.length}件）→
          </Link>
        ) : null}
      </header>

      <main className="px-5 mt-5 space-y-4">
        {plan && plan.stops.length > 0 ? (
          <DayPlanView
            plan={plan}
            favoritedIds={favoriteIds}
            onToggleFavorite={handleToggleFavorite}
            onPick={handlePick}
            shareBusy={shareBusy}
            shareUrl={shareUrl}
            shareError={shareError}
            onShare={handleShare}
          />
        ) : (
          <div className="rounded-2xl bg-white dark:bg-stone-800 px-5 py-10 text-center text-stone-600 dark:text-stone-300">
            条件に合うプランを組めませんでした。
            <br />
            <span className="text-xs text-stone-500 dark:text-stone-400">
              「行った！」・除外リストの場所は提案に含めていません。拠点や移動時間を広げてみてください。
            </span>
            <br />
            <Link
              href="/decide"
              className="inline-block mt-3 text-orange-600 dark:text-orange-400 font-bold"
            >
              条件をやり直す →
            </Link>
          </div>
        )}

        {ranked.length > 0 ? (
          <div className="pt-2">
            <h2 className="text-sm font-bold text-stone-500 dark:text-stone-400 mb-3">
              差し替え候補
              {altRanked.length >= MAX_SUGGESTION_RESULTS
                ? `（最大${MAX_SUGGESTION_RESULTS}件）`
                : `（${altRanked.length}件）`}
            </h2>
            <div className="space-y-4">
              {ranked.map((scored, i) => (
                <PlaceCard
                  key={scored.place.id}
                  scored={scored}
                  rank={i + 1}
                  favorited={favoriteIds.has(scored.place.id)}
                  onToggleFavorite={handleToggleFavorite}
                  onExclude={handleExclude}
                  onPick={handlePick}
                />
              ))}
            </div>
          </div>
        ) : null}

        {hasMore ? (
          <button
            type="button"
            onClick={() =>
              setVisibleCount((count) =>
                Math.min(count + PAGE_SIZE, altRanked.length),
              )
            }
            className="w-full rounded-2xl bg-orange-500 py-3 font-bold text-white active:scale-[0.98]"
          >
            もっと表示（あと{altRanked.length - visibleCount}件）
          </button>
        ) : null}

        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            onClick={() => setReshuffleKey((k) => k + 1)}
            className="rounded-2xl bg-white dark:bg-stone-800 border-2 border-stone-200 dark:border-stone-700 py-3 font-bold text-stone-700 dark:text-stone-200 active:scale-[0.98]"
          >
            🔀 別のプラン
          </button>
          <Link
            href="/decide"
            className="rounded-2xl bg-white dark:bg-stone-800 border-2 border-stone-200 dark:border-stone-700 py-3 font-bold text-stone-700 dark:text-stone-200 text-center active:scale-[0.98]"
          >
            ↻ 条件変更
          </Link>
        </div>
      </main>

      {pickedId ? (
        <div className="fixed inset-x-0 bottom-6 mx-auto max-w-md px-5 z-50">
          <div className="rounded-2xl bg-green-500 text-white px-4 py-3 shadow-xl text-center font-bold">
            ✓ 行った！に追加しました
          </div>
        </div>
      ) : null}

      {excludedToast ? (
        <div className="fixed inset-x-0 bottom-6 mx-auto max-w-md px-5 z-50">
          <div className="rounded-2xl bg-stone-800 dark:bg-stone-700 text-white px-4 py-3 shadow-xl text-center text-sm font-bold">
            {excludedToast}
            <Link href="/excluded" className="block mt-1 text-orange-300 font-medium">
              除外リストを見る
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
