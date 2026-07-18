"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import DayPlanView from "@/components/DayPlanView";
import PlaceCard from "@/components/PlaceCard";
import { resolveSearchCenter } from "@/lib/destination";
import { formatTravelMinutes } from "@/lib/distance";
import { formatFoodCategoryLabels, sessionWantsFood } from "@/lib/food";
import { buildDayPlan } from "@/lib/plan";
import {
  applyEnrichment,
  type PlaceEnrichment,
} from "@/lib/placeEnrichment";
import { mergePlaceCatalog } from "@/lib/places";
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
import {
  normalizeSessionChoices,
  formatDurationHoursLabel,
  normalizeTimeWindow,
  timeWindowDurationMinutes,
  MAX_SUGGESTION_RESULTS,
  TRAVEL_TIME_LIMITS,
} from "@/lib/types";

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
  const [liveOsm, setLiveOsm] = useState<Place[]>([]);
  const [enrichmentMap, setEnrichmentMap] = useState<Map<string, PlaceEnrichment>>(
    () => new Map(),
  );
  const [catalogMeta, setCatalogMeta] = useState<{
    liveCount: number;
    radiusKm: number | null;
    loading: boolean;
    warning?: string;
    placesEnrich?: boolean;
  }>({ liveCount: 0, radiusKm: null, loading: true });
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
  const enrichKeyRef = useRef<string>("");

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

  const searchCenter = useMemo(() => {
    if (!home || !session) return null;
    return resolveSearchCenter(home, session.choices.destination);
  }, [home, session]);

  useEffect(() => {
    if (!session || !searchCenter) return;
    const controller = new AbortController();
    setCatalogMeta((m) => ({ ...m, loading: true, warning: undefined }));

    const includeFood = sessionWantsFood(session.choices) ? "1" : "0";
    const qs = new URLSearchParams({
      lat: String(searchCenter.lat),
      lng: String(searchCenter.lng),
      maxMinutes: String(session.choices.travelTimeRange.maxMinutes),
      transport: session.choices.transport,
      includeFood,
    });

    (async () => {
      try {
        const res = await fetch(`/api/places/nearby?${qs}`, {
          signal: controller.signal,
        });
        const body = (await res.json().catch(() => null)) as {
          places?: Place[];
          radiusKm?: number;
          error?: string;
        } | null;
        if (controller.signal.aborted) return;
        const places = Array.isArray(body?.places) ? body.places : [];
        setLiveOsm(places);
        setCatalogMeta({
          liveCount: places.length,
          radiusKm: typeof body?.radiusKm === "number" ? body.radiusKm : null,
          loading: false,
          warning: !res.ok
            ? body?.error || "周辺取得に失敗（登録スポットのみ）"
            : undefined,
        });
      } catch (e) {
        if (controller.signal.aborted) return;
        setLiveOsm([]);
        setCatalogMeta({
          liveCount: 0,
          radiusKm: null,
          loading: false,
          warning:
            e instanceof Error ? e.message : "周辺スポットの取得に失敗しました",
        });
      }
    })();

    return () => controller.abort();
  }, [session, searchCenter]);

  const favoriteIds = useMemo(
    () => new Set(favorites.map((p) => p.id)),
    [favorites],
  );
  const excludedIds = useMemo(
    () => new Set(excluded.map((e) => e.placeId)),
    [excluded],
  );

  const allRanked: ScoredPlace[] = useMemo(() => {
    if (!session || !searchCenter) return [];
    const places = mergePlaceCatalog({ favorites, liveOsm });
    return rankPlaces(
      places,
      session.choices,
      session.weather,
      searchCenter,
      visits,
      favoriteIds,
      excludedIds,
      { jitter: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    session,
    searchCenter,
    visits,
    favoriteIds,
    excludedIds,
    reshuffleKey,
    favorites,
    liveOsm,
  ]);

  const enrichedRanked: ScoredPlace[] = useMemo(() => {
    if (enrichmentMap.size === 0) return allRanked;
    return allRanked.map((s) => ({
      ...s,
      place: applyEnrichment(s.place, enrichmentMap.get(s.place.id)),
    }));
  }, [allRanked, enrichmentMap]);

  useEffect(() => {
    if (allRanked.length === 0 || catalogMeta.loading) return;
    const key = allRanked
      .slice(0, 3)
      .map((s) => s.place.id)
      .join("|");
    if (!key || key === enrichKeyRef.current) return;
    enrichKeyRef.current = key;

    const controller = new AbortController();
    const top = allRanked.slice(0, 3).map((s) => ({
      id: s.place.id,
      name: s.place.name,
      lat: s.place.lat,
      lng: s.place.lng,
    }));

    (async () => {
      try {
        const res = await fetch("/api/places/enrich", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({ places: top }),
        });
        const body = (await res.json().catch(() => null)) as {
          enrichments?: PlaceEnrichment[];
          usedPlaces?: boolean;
        } | null;
        if (controller.signal.aborted || !body?.enrichments?.length) return;
        setEnrichmentMap(
          new Map(body.enrichments.map((e) => [e.placeId, e] as const)),
        );
        setCatalogMeta((m) => ({
          ...m,
          placesEnrich: Boolean(body.usedPlaces),
        }));
      } catch {
        // optional
      }
    })();

    return () => controller.abort();
  }, [allRanked, catalogMeta.loading]);

  useEffect(() => {
    if (!session || !home) return;
    const ranked = enrichedRanked;
    if (ranked.length === 0) {
      if (!catalogMeta.loading) {
        setPlan(null);
        setPlanMeta(null);
        setPlanLoading(false);
      }
      return;
    }

    const instant = buildDayPlan(
      ranked,
      session.choices,
      session.weather,
      home,
    );
    instant.generatedBy = "rules";
    instant.stops = instant.stops.map((stop) => ({
      ...stop,
      place: applyEnrichment(stop.place, enrichmentMap.get(stop.place.id)),
    }));
    setPlan(instant);
    setPlanMeta({ usedGemini: false });
    setPlanLoading(true);

    const controller = new AbortController();
    const varietyHint =
      reshuffleKey > 0
        ? `前回と違う組み合わせを優先（再生成 #${reshuffleKey}）`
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
            ranked: ranked.slice(0, 16),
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
          const next = body.plan;
          next.stops = next.stops.map((stop) => ({
            ...stop,
            place: applyEnrichment(stop.place, enrichmentMap.get(stop.place.id)),
          }));
          setPlan(next);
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
  }, [
    enrichedRanked,
    session,
    home,
    reshuffleKey,
    catalogMeta.loading,
    enrichmentMap,
  ]);

  const planPlaceIds = useMemo(
    () => new Set(plan?.stops.map((s) => s.place.id) ?? []),
    [plan],
  );
  const altRanked = useMemo(
    () => enrichedRanked.filter((s) => !planPlaceIds.has(s.place.id)),
    [enrichedRanked, planPlaceIds],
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
    enrichKeyRef.current = "";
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
    setTimeout(() => setPickedId(null), 2500);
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
        await navigator
          .share({ title: plan.title, text: plan.summary, url })
          .catch(() => undefined);
      }
    } catch (e) {
      setShareError(e instanceof Error ? e.message : "共有に失敗しました");
    } finally {
      setShareBusy(false);
    }
  }

  if (!session || !home || !searchCenter) {
    return (
      <div className="px-6 pt-10 text-center text-muted text-sm">読み込み中…</div>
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

  const timeWindow = normalizeTimeWindow(
    session.choices.timeWindow,
    session.choices.duration,
  );
  const hoursLabel = formatDurationHoursLabel(
    timeWindowDurationMinutes(timeWindow),
  );
  const scheduleLabel = `${timeWindow.startTime}〜${timeWindow.endTime}`;

  return (
    <div className="flex flex-col min-h-screen pb-28">
      <header className="px-6 pt-4 safe-top animate-rise">
        <Link href="/" className="text-sm font-semibold text-[var(--accent-deep)] min-h-11 inline-flex items-center">
          ホーム
        </Link>
        <p className="mt-3 text-xs font-semibold tracking-wide text-[var(--warm)]">
          できたよ
        </p>
        <h1 className="mt-1 font-display text-[1.85rem] font-semibold text-[var(--ink)]">
          今日のプラン
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {catalogMeta.loading
            ? `${searchCenter.label}周辺のスポットを取得中…`
            : planLoading
              ? `${searchCenter.label}でプランを整えています…`
              : planMeta?.usedGemini
                ? `${searchCenter.label} · ${scheduleLabel} · Gemini`
                : `${searchCenter.label} · ${scheduleLabel}（${hoursLabel}）`}
          {enrichedRanked.length > 0 ? ` · 候補${enrichedRanked.length}` : ""}
        </p>
        {catalogMeta.radiusKm != null && !catalogMeta.loading ? (
          <p className="text-xs text-muted mt-1">
            {searchCenter.label}から約{Math.round(catalogMeta.radiusKm)}km · ライブ
            {catalogMeta.liveCount}件
            {catalogMeta.placesEnrich ? " · Places補強" : ""}
          </p>
        ) : null}
        {catalogMeta.warning ? (
          <p className="text-xs text-[var(--warm)] mt-1">{catalogMeta.warning}</p>
        ) : null}
        {planMeta?.warning && !planMeta.usedGemini ? (
          <p className="text-xs text-[var(--warm)] mt-1">
            {planMeta.warning.includes("GEMINI") ||
            planMeta.warning.includes("未設定")
              ? "Gemini未設定のため標準プランを表示中"
              : "予備プランを表示中"}
          </p>
        ) : null}
        {travelFilterLabel ? (
          <p className="text-xs text-muted mt-1">移動 {travelFilterLabel}</p>
        ) : null}
        {foodFilterLabel ? (
          <p className="text-xs text-muted mt-1">グルメ {foodFilterLabel}</p>
        ) : null}
        {excluded.length > 0 ? (
          <Link href="/excluded" className="btn-text inline-flex min-h-11 items-center mt-1">
            除外リスト {excluded.length}
          </Link>
        ) : null}
      </header>

      <main className="px-6 mt-6 space-y-6">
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
        ) : catalogMeta.loading ? (
          <div className="surface-panel px-5 py-10 text-center text-sm text-muted">
            周辺のスポットを集めています…
          </div>
        ) : (
          <div className="surface-panel px-5 py-10 text-center">
            <p className="text-[var(--ink)]">条件に合うプランを組めませんでした。</p>
            <p className="mt-2 text-xs text-muted leading-relaxed">
              行った場所・除外リストは提案に含めていません。行き先や移動時間を変えてみてください。
            </p>
            <Link href="/decide" className="btn-text inline-flex min-h-11 items-center mt-4">
              条件をやり直す
            </Link>
          </div>
        )}

        {ranked.length > 0 ? (
          <div className="pt-2">
            <h2 className="text-xs tracking-wider text-muted mb-4">
              差し替え候補
              {altRanked.length >= MAX_SUGGESTION_RESULTS
                ? ` · 最大${MAX_SUGGESTION_RESULTS}`
                : ` · ${altRanked.length}`}
            </h2>
            <div className="space-y-3">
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
            className="btn-primary w-full"
          >
            もっと表示（あと{altRanked.length - visibleCount}件）
          </button>
        ) : null}

        <div className="grid grid-cols-2 gap-3 pt-2">
          <button
            type="button"
            onClick={() => setReshuffleKey((k) => k + 1)}
            className="btn-ghost"
          >
            別のプラン
          </button>
          <Link href="/decide" className="btn-ghost">
            条件変更
          </Link>
        </div>
      </main>

      {pickedId ? (
        <div className="fixed inset-x-0 bottom-6 mx-auto max-w-md px-6 z-50 animate-rise">
          <div className="surface-panel px-4 py-3 text-center text-sm font-medium text-[var(--ink)]">
            行った場所に追加しました
          </div>
        </div>
      ) : null}

      {excludedToast ? (
        <div className="fixed inset-x-0 bottom-6 mx-auto max-w-md px-6 z-50 animate-rise">
          <div className="surface-panel px-4 py-3 text-center text-sm font-medium text-[var(--ink)]">
            {excludedToast}
            <Link href="/excluded" className="block mt-1 btn-text">
              除外リストを見る
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
