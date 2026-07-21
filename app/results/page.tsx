"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import DayPlanView from "@/components/DayPlanView";
import PlaceCard from "@/components/PlaceCard";
import { resolveSearchCenter } from "@/lib/destination";
import { formatTravelMinutes } from "@/lib/distance";
import { formatFoodCategoryLabels, isFoodVenue, sessionWantsFood } from "@/lib/food";
import { isOnsenPlace } from "@/lib/onsen";
import { buildDayPlan, recalcStopTimes } from "@/lib/plan";
import {
  applyEnrichment,
  type PlaceEnrichment,
} from "@/lib/placeEnrichment";
import { mergePlaceCatalog } from "@/lib/places";
import {
  choicesSignature,
  loadCurrentPlan,
  planContentSignature,
  recallShareUrl,
  rememberShareUrl,
  saveCurrentPlan,
} from "@/lib/planStorage";
import { flattenPools, rankCandidatePools } from "@/lib/scoring";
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
  removeVisit,
  saveLastSession,
} from "@/lib/storage";
import { fetchWeatherForDate, weatherIsStale } from "@/lib/weather";
import type {
  CandidatePools,
  DayPlan,
  ExcludedPlace,
  HomeBase,
  Place,
  PlanStop,
  ScoredPlace,
  SessionChoices,
  VisitRecord,
  WeatherSnapshot,
} from "@/lib/types";
import {
  formatDurationHoursLabel,
  formatTargetDateLabel,
  normalizeSessionChoices,
  parseTimeToMinutes,
  resolveTargetDate,
  timeWindowDurationMinutes,
  TRAVEL_TIME_LIMITS,
} from "@/lib/types";

type LastSession = {
  choices: SessionChoices;
  weather: WeatherSnapshot | null;
};

const PAGE_SIZE = 5;

function poolKeyForStop(stop: PlanStop): keyof CandidatePools {
  if (stop.role === "lunch" || isFoodVenue(stop.place)) return "food";
  if (isOnsenPlace(stop.place)) return "onsen";
  return "activities";
}

/** 対象日 + HH:MM から訪問予定時刻を組み立てる（営業状態の判定基準） */
function visitDateFor(dateISO: string, timeLabel: string): Date {
  const [y, m, d] = dateISO.split("-").map(Number);
  const [hh, mm] = timeLabel.split(":").map(Number);
  return new Date(y!, (m ?? 1) - 1, d ?? 1, hh ?? 12, mm ?? 0);
}

export default function ResultsPage() {
  const router = useRouter();
  const [session, setSession] = useState<LastSession | null>(null);
  const [home, setHome] = useState<HomeBase | null>(null);
  const [favorites, setFavorites] = useState<Place[]>([]);
  const [visits, setVisits] = useState<VisitRecord[]>([]);
  const [excluded, setExcluded] = useState<ExcludedPlace[]>([]);
  const [weatherReady, setWeatherReady] = useState(false);
  const [apiPlaces, setApiPlaces] = useState<Place[] | null>(null);
  const [catalogMeta, setCatalogMeta] = useState<{
    liveCount: number;
    radiusKm: number | null;
    warning?: string;
  }>({ liveCount: 0, radiusKm: null });
  const [pools, setPools] = useState<CandidatePools | null>(null);
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [planLoading, setPlanLoading] = useState(true);
  const [planMeta, setPlanMeta] = useState<{
    usedGemini: boolean;
    warning?: string;
  } | null>(null);
  const [reshuffleKey, setReshuffleKey] = useState(0);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [enrichmentMap, setEnrichmentMap] = useState<Map<string, PlaceEnrichment>>(
    () => new Map(),
  );
  const [swapTargetIndex, setSwapTargetIndex] = useState<number | null>(null);
  const [addToPlanPlace, setAddToPlanPlace] = useState<Place | null>(null);
  const [pickedToast, setPickedToast] = useState<{
    name: string;
    placeId: string;
  } | null>(null);
  const [excludedToast, setExcludedToast] = useState<string | null>(null);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [shareCopied, setShareCopied] = useState(false);

  // 再生成暴発防止: プラン生成に使う付帯データは ref 経由で読む（依存に入れない）
  const favoritesRef = useRef<Place[]>([]);
  const visitsRef = useRef<VisitRecord[]>([]);
  const excludedRef = useRef<ExcludedPlace[]>([]);
  favoritesRef.current = favorites;
  visitsRef.current = visits;
  excludedRef.current = excluded;
  const restoredRef = useRef(false);
  const prevPlanIdsRef = useRef<string[]>([]);
  const enrichKeyRef = useRef("");
  const pickedTimerRef = useRef<number | null>(null);
  const excludedTimerRef = useRef<number | null>(null);

  // 1) 読み込みと保存済みプランの復元
  useEffect(() => {
    const last = loadLastSession<LastSession>();
    if (!last) {
      router.replace("/decide");
      return;
    }
    const choices = normalizeSessionChoices(last.choices);
    const h = loadHome();
    setSession({ ...last, choices });
    setHome(h);
    setFavorites(loadFavorites());
    setVisits(loadVisits());
    setExcluded(loadExcluded());

    const stored = loadCurrentPlan();
    if (stored && stored.signature === choicesSignature(choices, h)) {
      restoredRef.current = true;
      setPlan(stored.plan);
      setPlanMeta({ usedGemini: stored.plan.generatedBy === "gemini" });
      setPlanLoading(false);
    }
  }, [router]);

  // スポット探索・天気・距離表示の中心。行き先未選択なら拠点
  const searchCenter = useMemo(() => {
    if (!home || !session) return null;
    return resolveSearchCenter(home, session.choices.destination);
  }, [home, session]);

  // 2) 天気の鮮度確認（古い/対象日違いなら再取得してから生成に進む）
  useEffect(() => {
    if (!session || !searchCenter || weatherReady) return;
    const targetDate = resolveTargetDate(session.choices);
    if (!weatherIsStale(session.weather, targetDate)) {
      setWeatherReady(true);
      return;
    }
    const ac = new AbortController();
    fetchWeatherForDate(searchCenter.lat, searchCenter.lng, targetDate, ac.signal)
      .then((w) => {
        if (ac.signal.aborted) return;
        setSession((s) => {
          if (!s) return s;
          const next = { ...s, weather: w };
          saveLastSession(next);
          return next;
        });
        setWeatherReady(true);
      })
      .catch(() => {
        if (!ac.signal.aborted) setWeatherReady(true);
      });
    return () => ac.abort();
  }, [session, searchCenter, weatherReady]);

  // 3) 周辺スポット取得（バンドルOSM近傍 + ライブOSM + Places補強）
  useEffect(() => {
    if (!session || !searchCenter) return;
    const controller = new AbortController();
    setApiPlaces(null);

    const qs = new URLSearchParams({
      lat: String(searchCenter.lat),
      lng: String(searchCenter.lng),
      maxMinutes: String(session.choices.travelTimeRange.maxMinutes),
      transport: session.choices.transport,
      // ランチ枠のため飲食店は常に取得する
      includeFood: "1",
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
        setApiPlaces(places);
        setCatalogMeta({
          liveCount: places.length,
          radiusKm: typeof body?.radiusKm === "number" ? body.radiusKm : null,
          warning: body?.error
            ? "ライブ取得に失敗（登録スポットのみで作成）"
            : !res.ok
              ? "周辺取得に失敗（登録スポットのみで作成）"
              : undefined,
        });
      } catch (e) {
        if (controller.signal.aborted) return;
        setApiPlaces([]);
        setCatalogMeta({
          liveCount: 0,
          radiusKm: null,
          warning:
            e instanceof Error && e.name !== "AbortError"
              ? "周辺スポットの取得に失敗（登録スポットのみで作成）"
              : undefined,
        });
      }
    })();

    return () => controller.abort();
    // 意図的に choices の一部のみ依存（他の条件変更で再取得しない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    session?.choices.travelTimeRange.maxMinutes,
    session?.choices.transport,
    session?.choices.destination?.id,
    searchCenter,
  ]);

  // 4) 候補プールの構築（プラン生成とは分離。付帯データは ref の最新値を使う）
  // 距離・移動時間のフィルタは探索中心（行き先 or 拠点）から測る
  useEffect(() => {
    if (!session || !searchCenter || apiPlaces === null || !weatherReady) return;
    const favoriteIds = new Set(favoritesRef.current.map((p) => p.id));
    const excludedIds = new Set(excludedRef.current.map((e) => e.placeId));
    const avoidIds =
      reshuffleKey > 0 ? new Set(prevPlanIdsRef.current) : undefined;
    const catalog = mergePlaceCatalog({
      favorites: favoritesRef.current,
      apiPlaces,
    });
    setPools(
      rankCandidatePools(
        catalog,
        session.choices,
        session.weather,
        searchCenter,
        visitsRef.current,
        favoriteIds,
        excludedIds,
        { jitter: true, avoidIds },
      ),
    );
  }, [session, searchCenter, apiPlaces, weatherReady, reshuffleKey]);

  // 5) プラン生成（スナップショット方式: この effect 以外でプランを作らない）
  useEffect(() => {
    if (!session || !home || !pools) return;
    if (restoredRef.current && reshuffleKey === 0) return;

    const total =
      pools.activities.length + pools.food.length + pools.onsen.length;
    if (total === 0) {
      setPlan(null);
      setPlanMeta(null);
      setPlanLoading(false);
      return;
    }

    const avoidIds =
      reshuffleKey > 0 ? new Set(prevPlanIdsRef.current) : undefined;
    const instant = buildDayPlan(pools, session.choices, session.weather, home, {
      avoidIds,
    });
    instant.generatedBy = "rules";
    setPlan(instant);
    setPlanMeta({ usedGemini: false });
    setPlanLoading(true);
    // プランが変わるので発行済み共有リンクの表示は破棄（旧プランのURLを送らせない）
    setShareUrl(null);
    setShareCopied(false);
    setShareError(null);
    saveCurrentPlan(instant, choicesSignature(session.choices, home));

    const controller = new AbortController();
    const varietyHint =
      reshuffleKey > 0
        ? `前回(${prevPlanIdsRef.current.length}件)と違う組み合わせ・違う切り口を優先(再生成#${reshuffleKey})`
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
            pools: {
              activities: pools.activities.slice(0, 16),
              food: pools.food.slice(0, 10),
              onsen: pools.onsen.slice(0, 5),
            },
            varietyHint,
            avoidIds: reshuffleKey > 0 ? prevPlanIdsRef.current : undefined,
          }),
        });
        const body = (await res.json().catch(() => null)) as {
          plan?: DayPlan;
          usedGemini?: boolean;
          warning?: string;
          error?: string;
        } | null;
        if (controller.signal.aborted) return;
        if (res.ok && body?.plan && body.plan.stops.length > 0) {
          setPlan(body.plan);
          setPlanMeta({
            usedGemini: Boolean(body.usedGemini),
            warning: body.warning,
          });
          // ルール版表示中に共有していた場合、旧プランのURLを破棄
          setShareUrl(null);
          setShareCopied(false);
          saveCurrentPlan(body.plan, choicesSignature(session.choices, home));
        } else if (body?.error || body?.warning) {
          setPlanMeta({ usedGemini: false, warning: body.error || body.warning });
        }
      } catch {
        // ルール版が既に表示されているので黙ってフォールバック
      } finally {
        if (!controller.signal.aborted) setPlanLoading(false);
      }
    })();

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pools, reshuffleKey]);

  // 6) Places補強（プラン停留所 + 差し替え候補上位。表示オーバーレイのみ、プランは再構成しない）
  useEffect(() => {
    if (!plan || plan.stops.length === 0) return;
    const alt = pools ? flattenPools(pools).slice(0, 2) : [];
    const targets = [
      ...plan.stops.map((s) => s.place),
      ...alt.map((s) => s.place),
    ].filter((p, i, arr) => arr.findIndex((x) => x.id === p.id) === i);
    const key = targets
      .map((p) => p.id)
      .sort()
      .join("|");
    if (!key || key === enrichKeyRef.current) return;
    enrichKeyRef.current = key;

    const controller = new AbortController();
    (async () => {
      try {
        const res = await fetch("/api/places/enrich", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            places: targets.slice(0, 6).map((p) => ({
              id: p.id,
              name: p.name,
              lat: p.lat,
              lng: p.lng,
            })),
          }),
        });
        const body = (await res.json().catch(() => null)) as {
          enrichments?: PlaceEnrichment[];
        } | null;
        if (controller.signal.aborted || !body?.enrichments?.length) return;
        setEnrichmentMap((prev) => {
          const next = new Map(prev);
          for (const e of body.enrichments!) next.set(e.placeId, e);
          return next;
        });
      } catch {
        // optional
      }
    })();

    return () => controller.abort();
  }, [plan, pools]);

  const favoriteIds = useMemo(
    () => new Set(favorites.map((p) => p.id)),
    [favorites],
  );
  const excludedIds = useMemo(
    () => new Set(excluded.map((e) => e.placeId)),
    [excluded],
  );

  // 表示用: プランに補強情報を重ねる（生成には波及させない）。
  // 営業状態は「訪問予定時刻」（対象日 × 各停留所の開始時刻）で判定する
  const displayPlan: DayPlan | null = useMemo(() => {
    if (!plan) return null;
    if (enrichmentMap.size === 0) return plan;
    const dateISO = resolveTargetDate(plan.choices);
    return {
      ...plan,
      stops: plan.stops.map((stop) => ({
        ...stop,
        place: applyEnrichment(
          stop.place,
          enrichmentMap.get(stop.place.id),
          visitDateFor(dateISO, stop.startLabel),
        ),
      })),
    };
  }, [plan, enrichmentMap]);

  const planPlaceIds = useMemo(
    () => new Set(plan?.stops.map((s) => s.place.id) ?? []),
    [plan],
  );

  const alternatives: ScoredPlace[] = useMemo(() => {
    if (!pools || !session) return [];
    // 候補一覧は対象日の日中代表時刻(12:00)で営業状態を判定
    const noonAt = visitDateFor(resolveTargetDate(session.choices), "12:00");
    return flattenPools(pools)
      .filter((s) => !planPlaceIds.has(s.place.id) && !excludedIds.has(s.place.id))
      .map((s) => ({
        ...s,
        place: applyEnrichment(s.place, enrichmentMap.get(s.place.id), noonAt),
      }));
  }, [pools, session, planPlaceIds, excludedIds, enrichmentMap]);

  const visibleAlternatives = useMemo(
    () => alternatives.slice(0, visibleCount),
    [alternatives, visibleCount],
  );
  const hasMore = visibleCount < alternatives.length;

  // 差し替え候補（対象停留所と同じ役割のプールから上位3件）
  const swapCandidates: ScoredPlace[] = useMemo(() => {
    if (swapTargetIndex == null || !plan || !pools) return [];
    const stop = plan.stops[swapTargetIndex];
    if (!stop) return [];
    const at = visitDateFor(resolveTargetDate(plan.choices), stop.startLabel);
    const pool = pools[poolKeyForStop(stop)];
    return pool
      .filter(
        (s) => !planPlaceIds.has(s.place.id) && !excludedIds.has(s.place.id),
      )
      .slice(0, 3)
      .map((s) => ({
        ...s,
        place: applyEnrichment(s.place, enrichmentMap.get(s.place.id), at),
      }));
  }, [swapTargetIndex, plan, pools, planPlaceIds, excludedIds, enrichmentMap]);

  function persistPlan(next: DayPlan) {
    if (!session || !home) return;
    setPlan(next);
    saveCurrentPlan(next, choicesSignature(session.choices, home));
  }

  function replaceStop(index: number, place: Place) {
    if (!plan || !session || !home) return;
    const nextStops = plan.stops.map((stop, i) =>
      i === index
        ? {
            ...stop,
            place,
            tip: place.description.slice(0, 48) || stop.tip,
          }
        : stop,
    );
    const windowStart =
      parseTimeToMinutes(plan.choices.timeWindow?.startTime) ?? undefined;
    const recalced = recalcStopTimes(
      nextStops,
      home,
      session.choices.transport,
      windowStart,
    );
    persistPlan({
      ...plan,
      stops: recalced,
      summary: `${recalced.map((s) => s.place.name).join(" → ")} のコースです。`,
    });
    setSwapTargetIndex(null);
    setAddToPlanPlace(null);
    setShareUrl(null);
    setShareCopied(false);
  }

  function handleToggleFavorite(place: Place) {
    if (favoriteIds.has(place.id)) {
      setFavorites(removeFavorite(place.id));
    } else {
      setFavorites(addFavorite({ ...place, source: place.source ?? "favorite" }));
    }
  }

  function handlePick(place: Place) {
    setVisits(recordVisit(place));
    setPickedToast({ name: place.name, placeId: place.id });
    if (pickedTimerRef.current) window.clearTimeout(pickedTimerRef.current);
    pickedTimerRef.current = window.setTimeout(() => setPickedToast(null), 5000);
  }

  function handleUndoPick() {
    if (!pickedToast) return;
    setVisits(removeVisit(pickedToast.placeId));
    setPickedToast(null);
  }

  function handleExclude(place: Place) {
    setExcluded(addExcluded(place));
    setExcludedToast(`「${place.name}」を提案から外しました`);
    if (excludedTimerRef.current) window.clearTimeout(excludedTimerRef.current);
    excludedTimerRef.current = window.setTimeout(() => setExcludedToast(null), 3000);

    // プラン内のスポットを除外したら、その枠だけ自動で差し替える
    if (plan && pools) {
      const index = plan.stops.findIndex((s) => s.place.id === place.id);
      if (index >= 0) {
        const stop = plan.stops[index]!;
        const replacement = pools[poolKeyForStop(stop)].find(
          (s) =>
            s.place.id !== place.id &&
            !planPlaceIds.has(s.place.id),
        );
        if (replacement) {
          replaceStop(index, replacement.place);
        }
      }
    }
  }

  function handleReshuffle() {
    if (planLoading) return;
    prevPlanIdsRef.current = plan?.stops.map((s) => s.place.id) ?? [];
    restoredRef.current = false;
    setSwapTargetIndex(null);
    setShareUrl(null);
    setShareCopied(false);
    setShareError(null);
    setVisibleCount(PAGE_SIZE);
    setReshuffleKey((k) => k + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function updateChoices(patch: Partial<SessionChoices>) {
    if (!session) return;
    const nextChoices = normalizeSessionChoices({ ...session.choices, ...patch });
    const next = { ...session, choices: nextChoices };
    saveLastSession(next);
    restoredRef.current = false;
    setPools(null);
    setPlanLoading(true);
    setSession(next);
  }

  function handleWidenTravel() {
    if (!session) return;
    updateChoices({
      travelTimeRange: {
        minMinutes: TRAVEL_TIME_LIMITS.min,
        maxMinutes: Math.min(
          TRAVEL_TIME_LIMITS.max,
          session.choices.travelTimeRange.maxMinutes + 30,
        ),
      },
    });
  }

  async function handleShare() {
    if (!plan) return;
    const sig = planContentSignature(plan);
    const cached = recallShareUrl(sig);
    if (cached) {
      setShareUrl(cached);
      setShareError(null);
      return;
    }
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
      rememberShareUrl(sig, url);
      setShareUrl(url);
    } catch (e) {
      setShareError(e instanceof Error ? e.message : "共有に失敗しました");
    } finally {
      setShareBusy(false);
    }
  }

  function handleShareSend() {
    if (!plan || !shareUrl) return;
    if (navigator.share) {
      navigator
        .share({ title: plan.title, text: plan.summary, url: shareUrl })
        .catch(() => undefined);
    } else {
      handleShareCopy();
    }
  }

  function handleShareCopy() {
    if (!shareUrl) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(shareUrl)
        .then(() => {
          setShareCopied(true);
          window.setTimeout(() => setShareCopied(false), 2000);
        })
        .catch(() => undefined);
    }
  }

  if (!session || !home) {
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
        : minMinutes > 0
          ? `${formatTravelMinutes(minMinutes)}〜${formatTravelMinutes(maxMinutes)}`
          : `〜${formatTravelMinutes(maxMinutes)}`;

  const foodFilterLabel = sessionWantsFood(session.choices)
    ? formatFoodCategoryLabels(session.choices.foodCategories)
    : null;

  const spanMinutes = session.choices.timeWindow
    ? timeWindowDurationMinutes(session.choices.timeWindow)
    : session.choices.duration === "full"
      ? 8 * 60
      : 5 * 60;
  const durationLabel =
    spanMinutes >= 7 * 60 ? "終日" : formatDurationHoursLabel(spanMinutes);
  const destinationLabel = session.choices.destination?.label ?? null;
  const targetDate = resolveTargetDate(session.choices);
  const loadingCatalog = apiPlaces === null || !weatherReady || pools === null;
  const poolsEmpty =
    pools !== null &&
    pools.activities.length + pools.food.length + pools.onsen.length === 0;

  return (
    <div className="flex flex-col min-h-screen pb-28">
      <header className="px-6 pt-4 safe-top animate-rise">
        <div className="flex items-center justify-between">
          <Link href="/" className="text-sm text-muted min-h-11 inline-flex items-center">
            ホーム
          </Link>
          <Link
            href="/decide"
            className="text-sm text-muted min-h-11 inline-flex items-center"
          >
            条件を変える
          </Link>
        </div>
        <h1 className="mt-2 font-display text-[1.75rem] font-semibold text-[var(--ink)]">
          {formatTargetDateLabel(targetDate)}
          {destinationLabel ? `・${destinationLabel}` : ""}のプラン
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {loadingCatalog
            ? "周辺スポットを集めています…"
            : planLoading
              ? "プランを仕上げています…"
              : `${session.choices.timeWindow ? `${session.choices.timeWindow.startTime}〜${session.choices.timeWindow.endTime} · ` : ""}${durationLabel}コース`}
          {session.weather ? ` · ${session.weather.description}` : ""}
          {travelFilterLabel ? ` · 移動${travelFilterLabel}` : ""}
          {foodFilterLabel ? ` · ${foodFilterLabel}` : ""}
        </p>
        {catalogMeta.warning ? (
          <p className="text-xs text-[var(--warm)] mt-1">{catalogMeta.warning}</p>
        ) : null}
        {planMeta?.warning && !planMeta.usedGemini && !planLoading ? (
          <p className="text-xs text-muted mt-1">
            {planMeta.warning.includes("GEMINI") || planMeta.warning.includes("未設定")
              ? "標準ロジックでプランを作成しました"
              : "予備プランを表示中"}
          </p>
        ) : null}
      </header>

      <main className="px-6 mt-5 space-y-6">
        {displayPlan && displayPlan.stops.length > 0 ? (
          <DayPlanView
            plan={displayPlan}
            favoritedIds={favoriteIds}
            onToggleFavorite={handleToggleFavorite}
            onPick={handlePick}
            swapTargetIndex={swapTargetIndex}
            swapCandidates={swapCandidates}
            onRequestSwap={(i) => setSwapTargetIndex(i)}
            onCancelSwap={() => setSwapTargetIndex(null)}
            onSwap={replaceStop}
            shareBusy={shareBusy}
            shareUrl={shareUrl}
            shareError={shareError}
            shareCopied={shareCopied}
            onShare={handleShare}
            onShareSend={handleShareSend}
            onShareCopy={handleShareCopy}
          />
        ) : loadingCatalog || (planLoading && !poolsEmpty) ? (
          <div className="surface-panel px-5 py-10 text-center text-sm text-muted">
            <p className="animate-[softPulse_1.6s_ease-in-out_infinite]">
              周辺のスポットからコースを組み立てています…
            </p>
          </div>
        ) : (
          <div className="surface-panel px-5 py-10 text-center">
            <p className="text-[var(--ink)]">条件に合うプランを組めませんでした。</p>
            <p className="mt-2 text-xs text-muted leading-relaxed">
              行った場所・除外したスポットは提案に含めていません。
            </p>
            <div className="mt-5 space-y-2.5">
              {session.choices.travelTimeRange.maxMinutes < TRAVEL_TIME_LIMITS.max ? (
                <button
                  type="button"
                  onClick={handleWidenTravel}
                  className="btn-primary w-full"
                >
                  移動時間を+30分ひろげて再検索
                </button>
              ) : null}
              {session.choices.preferIndoor ? (
                <button
                  type="button"
                  onClick={() => updateChoices({ preferIndoor: false })}
                  className="btn-ghost w-full"
                >
                  屋内限定を解除して再検索
                </button>
              ) : null}
              <Link
                href="/decide"
                className="btn-text inline-flex min-h-11 items-center"
              >
                条件をやり直す
              </Link>
            </div>
          </div>
        )}

        {visibleAlternatives.length > 0 ? (
          <div className="pt-2">
            <h2 className="text-xs tracking-wider text-muted mb-4">
              ほかの候補 · {alternatives.length}件
            </h2>
            <div className="space-y-3">
              {visibleAlternatives.map((scored, i) => (
                <PlaceCard
                  key={scored.place.id}
                  scored={scored}
                  rank={i + 1}
                  favorited={favoriteIds.has(scored.place.id)}
                  home={searchCenter}
                  transport={session.choices.transport}
                  onToggleFavorite={handleToggleFavorite}
                  onExclude={handleExclude}
                  onPick={handlePick}
                  onAddToPlan={
                    plan && plan.stops.length > 0
                      ? (place) => setAddToPlanPlace(place)
                      : undefined
                  }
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
                Math.min(count + PAGE_SIZE, alternatives.length),
              )
            }
            className="btn-ghost w-full"
          >
            もっと表示（あと{alternatives.length - visibleCount}件）
          </button>
        ) : null}

        {displayPlan && displayPlan.stops.length > 0 ? (
          <div className="grid grid-cols-2 gap-3 pt-2">
            <button
              type="button"
              onClick={handleReshuffle}
              disabled={planLoading}
              className="btn-ghost disabled:opacity-50"
            >
              {planLoading ? "作成中…" : "別のプランにする"}
            </button>
            <Link href="/decide" className="btn-ghost">
              条件変更
            </Link>
          </div>
        ) : null}
      </main>

      {/* 「プランに入れる」: どの枠と入れ替えるか選ぶシート */}
      {addToPlanPlace && plan ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/30"
          onClick={() => setAddToPlanPlace(null)}
        >
          <div
            className="w-full max-w-md surface-panel rounded-b-none px-5 pt-5 pb-8 safe-bottom animate-rise"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-sm font-medium text-[var(--ink)]">
              「{addToPlanPlace.name}」をどの枠に入れますか？
            </p>
            <ul className="mt-4 space-y-2">
              {plan.stops.map((stop, index) => (
                <li key={`${stop.place.id}-${stop.role}`}>
                  <button
                    type="button"
                    onClick={() => replaceStop(index, addToPlanPlace)}
                    className="w-full min-h-12 flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--line)] px-4 py-2.5 text-left active:bg-[var(--accent-soft)]"
                  >
                    <span className="text-xs text-[var(--accent)] font-semibold shrink-0">
                      {stop.startLabel}
                    </span>
                    <span className="flex-1 min-w-0 text-sm text-[var(--ink)] truncate">
                      {stop.place.name}
                    </span>
                    <span className="text-xs text-muted shrink-0">と入れ替え</span>
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setAddToPlanPlace(null)}
              className="btn-ghost w-full mt-4"
            >
              やめる
            </button>
          </div>
        </div>
      ) : null}

      {pickedToast ? (
        <div className="fixed inset-x-0 bottom-6 mx-auto max-w-md px-6 z-50 animate-rise">
          <div className="surface-panel px-4 py-3 flex items-center justify-between gap-3 text-sm font-medium text-[var(--ink)]">
            <span className="min-w-0 truncate">
              「{pickedToast.name}」を行った場所に追加
            </span>
            <button
              type="button"
              onClick={handleUndoPick}
              className="btn-text shrink-0 min-h-11 inline-flex items-center"
            >
              取り消す
            </button>
          </div>
        </div>
      ) : null}

      {excludedToast ? (
        <div className="fixed inset-x-0 bottom-6 mx-auto max-w-md px-6 z-50 animate-rise">
          <div className="surface-panel px-4 py-3 text-center text-sm font-medium text-[var(--ink)]">
            {excludedToast}
          </div>
        </div>
      ) : null}
    </div>
  );
}
