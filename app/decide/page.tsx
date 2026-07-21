"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import StepShell from "@/components/wizard/StepShell";
import FamilyStep from "@/components/wizard/FamilyStep";
import DestinationStep from "@/components/wizard/DestinationStep";
import MoodStep from "@/components/wizard/MoodStep";
import ConstraintsStep from "@/components/wizard/ConstraintsStep";
import { resolveSearchCenter } from "@/lib/destination";
import { useWeather } from "@/lib/useWeather";
import { shouldPreferIndoor } from "@/lib/weather";
import {
  DEFAULT_FAMILY,
  NAGOYA_DEFAULT,
  loadFamily,
  loadHome,
  loadLastSession,
  saveFamily,
  saveLastSession,
} from "@/lib/storage";
import type {
  Budget,
  DayTimeWindow,
  DestinationRegion,
  FamilyProfile,
  FoodCategory,
  HomeBase,
  Mood,
  SessionChoices,
  Transport,
  TravelTimeRange,
  WeatherSnapshot,
} from "@/lib/types";
import {
  DEFAULT_DESTINATION_TRAVEL_RANGE,
  DEFAULT_TIME_WINDOW,
  DEFAULT_TRAVEL_TIME_RANGE,
  durationFromTimeWindow,
  normalizeDestination,
  normalizeFoodCategories,
  normalizeTimeWindow,
  normalizeTravelTimeRange,
  resolveTargetDate,
  toDateISO,
} from "@/lib/types";

const TOTAL_STEPS = 4;
const DRAFT_KEY = "weekend-planner/decide-draft";

type Draft = {
  step: number;
  destination: DestinationRegion | null;
  moods: Mood[];
  foodCategories: FoodCategory[];
  timeWindow: DayTimeWindow;
  budget: Budget;
  transport: Transport;
  travelTimeRange: TravelTimeRange;
  preferIndoor: boolean;
  manualIndoor: boolean;
  targetDate: string;
  savedAt: string;
};

function loadDraft(): Draft | null {
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const draft = JSON.parse(raw) as Draft;
    // 2時間より古い下書きは捨てる（別の日の条件を引きずらない）
    if (Date.now() - Date.parse(draft.savedAt) > 2 * 60 * 60 * 1000) return null;
    return draft;
  } catch {
    return null;
  }
}

export default function DecidePage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(1);
  const [family, setFamily] = useState<FamilyProfile>(DEFAULT_FAMILY);
  const [home, setHome] = useState<HomeBase>(NAGOYA_DEFAULT);
  const [destination, setDestination] = useState<DestinationRegion | null>(null);
  const [moods, setMoods] = useState<Mood[]>([]);
  const [foodCategories, setFoodCategories] = useState<FoodCategory[]>([]);
  const [timeWindow, setTimeWindow] = useState<DayTimeWindow>(DEFAULT_TIME_WINDOW);
  const [budget, setBudget] = useState<Budget>("low");
  const [transport, setTransport] = useState<Transport>("car");
  const [travelTimeRange, setTravelTimeRange] = useState<TravelTimeRange>(
    DEFAULT_TRAVEL_TIME_RANGE,
  );
  const [preferIndoor, setPreferIndoor] = useState(false);
  const [targetDate, setTargetDate] = useState<string>(() => toDateISO(new Date()));
  const [isSubmitting, setIsSubmitting] = useState(false);
  // ユーザーが屋内/屋外を手で選んだら、天気による自動提案で上書きしない
  const manualIndoorRef = useRef(false);
  const autoAppliedForRef = useRef<string | null>(null);

  // 行き先を選んでいるなら、その地域の天気を先読みする
  const searchCenter = useMemo(
    () => resolveSearchCenter(home, destination),
    [home, destination],
  );
  const { weather, loading: weatherLoading, error: weatherError, retry } = useWeather(
    searchCenter,
    targetDate,
  );

  // 復元: 下書き > 前回セッション > 既定値
  useEffect(() => {
    setFamily(loadFamily());
    setHome(loadHome());

    const draft = loadDraft();
    if (draft) {
      setStep(Math.min(Math.max(draft.step, 1), TOTAL_STEPS));
      setDestination(normalizeDestination(draft.destination));
      setMoods(draft.moods);
      setFoodCategories(normalizeFoodCategories(draft.foodCategories));
      setTimeWindow(normalizeTimeWindow(draft.timeWindow));
      setBudget(draft.budget);
      setTransport(draft.transport);
      setTravelTimeRange(normalizeTravelTimeRange(draft.travelTimeRange));
      setPreferIndoor(draft.preferIndoor);
      manualIndoorRef.current = draft.manualIndoor;
      const today = toDateISO(new Date());
      setTargetDate(draft.targetDate >= today ? draft.targetDate : today);
      setReady(true);
      return;
    }

    const last = loadLastSession<{ choices?: SessionChoices }>();
    if (last?.choices) {
      const c = last.choices;
      setDestination(normalizeDestination(c.destination));
      if (c.moods?.length) setMoods(c.moods);
      if (c.foodCategories?.length) {
        setFoodCategories(normalizeFoodCategories(c.foodCategories));
      }
      setTimeWindow(normalizeTimeWindow(c.timeWindow, c.duration));
      if (c.budget) setBudget(c.budget);
      if (c.transport) setTransport(c.transport);
      if (c.travelTimeRange) {
        setTravelTimeRange(normalizeTravelTimeRange(c.travelTimeRange));
      }
      const today = toDateISO(new Date());
      const lastDate = resolveTargetDate(c);
      if (lastDate > today) setTargetDate(lastDate);
    }
    setReady(true);
  }, []);

  // 下書き保存（毎変更）
  useEffect(() => {
    if (!ready) return;
    try {
      const draft: Draft = {
        step,
        destination,
        moods,
        foodCategories,
        timeWindow,
        budget,
        transport,
        travelTimeRange,
        preferIndoor,
        manualIndoor: manualIndoorRef.current,
        targetDate,
        savedAt: new Date().toISOString(),
      };
      window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // ignore
    }
  }, [
    ready,
    step,
    destination,
    moods,
    foodCategories,
    timeWindow,
    budget,
    transport,
    travelTimeRange,
    preferIndoor,
    targetDate,
  ]);

  // ブラウザ履歴と連動（iPhoneのエッジスワイプでステップだけ戻る）
  useEffect(() => {
    if (!ready) return;
    window.history.replaceState({ wizardStep: step }, "");
    function onPopState(e: PopStateEvent) {
      const s = (e.state as { wizardStep?: number } | null)?.wizardStep;
      if (typeof s === "number" && s >= 1 && s <= TOTAL_STEPS) {
        setStep(s);
      }
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  function pushStep(next: number) {
    window.history.pushState({ wizardStep: next }, "");
    setStep(next);
  }

  // 天気到着時の屋内自動提案（対象日ごとに1回・手動選択があれば何もしない）
  useEffect(() => {
    if (!weather || weatherLoading || manualIndoorRef.current) return;
    // 取得済み天気が別の日のもの（日付切替直後）なら、新しい予報を待つ
    if (weather.dateISO && weather.dateISO !== targetDate) return;
    if (autoAppliedForRef.current === targetDate) return;
    autoAppliedForRef.current = targetDate;
    setPreferIndoor(shouldPreferIndoor(weather));
  }, [weather, weatherLoading, targetDate]);

  function handleDestinationChange(next: DestinationRegion | null) {
    const changed = (next?.id ?? null) !== (destination?.id ?? null);
    setDestination(next);
    if (changed) {
      // 行き先選択時は域内探索の既定(45分)、拠点周辺なら通常の既定(60分)に戻す
      setTravelTimeRange(
        next ? DEFAULT_DESTINATION_TRAVEL_RANGE : DEFAULT_TRAVEL_TIME_RANGE,
      );
    }
  }

  const familyValid = family.members.length > 0;
  const moodsValid = moods.length > 0;
  const foodCategoriesValid =
    !moods.includes("food") || foodCategories.length > 0;

  const nextDisabled = useMemo(() => {
    if (isSubmitting) return true;
    if (step === 1) return !familyValid;
    if (step === 3) return !moodsValid || !foodCategoriesValid;
    return false;
  }, [step, familyValid, moodsValid, foodCategoriesValid, isSubmitting]);

  const nextDisabledReason = useMemo(() => {
    if (step === 1 && !familyValid) return "誰と行くか1人以上えらんでください";
    if (step === 3 && !moodsValid) return "気分を1つ以上えらんでください";
    if (step === 3 && !foodCategoriesValid)
      return "食べたいジャンルをえらんでください";
    return undefined;
  }, [step, familyValid, moodsValid, foodCategoriesValid]);

  function goNext() {
    if (step < TOTAL_STEPS) {
      if (step === 1) saveFamily(family);
      pushStep(step + 1);
      return;
    }
    if (isSubmitting) return;
    setIsSubmitting(true);
    const normalizedWindow = normalizeTimeWindow(timeWindow);
    const session: SessionChoices = {
      family,
      moods,
      foodCategories: normalizeFoodCategories(foodCategories),
      duration: durationFromTimeWindow(normalizedWindow),
      timeWindow: normalizedWindow,
      budget,
      transport,
      travelTimeRange: normalizeTravelTimeRange(travelTimeRange),
      preferIndoor,
      targetDate,
      destination: normalizeDestination(destination),
    };
    const weatherToSave: WeatherSnapshot | null =
      weather && (!weather.dateISO || weather.dateISO === targetDate) ? weather : null;
    saveLastSession({ choices: session, weather: weatherToSave });
    try {
      window.sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      // ignore
    }
    router.push("/results");
  }

  function goBack() {
    if (step > 1) {
      window.history.back();
    }
  }

  if (!ready) {
    return (
      <div className="px-6 pt-10 text-center text-muted text-sm">読み込み中…</div>
    );
  }

  return (
    <>
      {step === 1 && (
        <StepShell
          step={1}
          total={TOTAL_STEPS}
          title="今日は誰と？"
          subtitle="人数を増減してください（前回の構成を読み込んでいます）"
          onNext={goNext}
          nextDisabled={nextDisabled}
          nextDisabledReason={nextDisabledReason}
        >
          <FamilyStep family={family} onChange={setFamily} />
        </StepShell>
      )}

      {step === 2 && (
        <StepShell
          step={2}
          total={TOTAL_STEPS}
          title="どこへ行く？"
          subtitle="行きたい地域を選ぶと、その周辺でコースを組み立てます"
          onBack={goBack}
          onNext={goNext}
        >
          <DestinationStep selected={destination} onChange={handleDestinationChange} />
        </StepShell>
      )}

      {step === 3 && (
        <StepShell
          step={3}
          total={TOTAL_STEPS}
          title="どんな気分？"
          subtitle={
            moods.includes("food")
              ? "気分と、グルメなら食べたいジャンルを選んでください"
              : "複数選べます（最低1つ）"
          }
          onBack={goBack}
          onNext={goNext}
          nextDisabled={nextDisabled}
          nextDisabledReason={nextDisabledReason}
        >
          <MoodStep
            selected={moods}
            foodCategories={foodCategories}
            onChange={setMoods}
            onFoodCategoriesChange={setFoodCategories}
          />
        </StepShell>
      )}

      {step === 4 && (
        <StepShell
          step={4}
          total={TOTAL_STEPS}
          title="いつ・どのくらい？"
          subtitle="日付・時間・予算をサクッと"
          onBack={goBack}
          onNext={goNext}
          nextDisabled={nextDisabled}
          nextLabel={isSubmitting ? "プランを作成中…" : "プランを自動生成"}
        >
          <ConstraintsStep
            targetDate={targetDate}
            timeWindow={timeWindow}
            budget={budget}
            transport={transport}
            travelTimeRange={travelTimeRange}
            preferIndoor={preferIndoor}
            destinationLabel={destination?.label ?? null}
            weather={weather}
            weatherLoading={weatherLoading}
            weatherError={weatherError}
            onRetryWeather={retry}
            onChange={(next) => {
              if (next.targetDate) setTargetDate(next.targetDate);
              if (next.timeWindow) setTimeWindow(next.timeWindow);
              if (next.budget) setBudget(next.budget);
              if (next.transport) setTransport(next.transport);
              if (next.travelTimeRange) setTravelTimeRange(next.travelTimeRange);
              if (typeof next.preferIndoor === "boolean") {
                manualIndoorRef.current = true;
                setPreferIndoor(next.preferIndoor);
              }
            }}
          />
        </StepShell>
      )}
    </>
  );
}
