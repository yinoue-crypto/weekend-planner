"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import StepShell from "@/components/wizard/StepShell";
import FamilyStep from "@/components/wizard/FamilyStep";
import MoodStep from "@/components/wizard/MoodStep";
import ConstraintsStep from "@/components/wizard/ConstraintsStep";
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
  Duration,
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
  DEFAULT_TRAVEL_TIME_RANGE,
  normalizeFoodCategories,
  normalizeTravelTimeRange,
  resolveTargetDate,
  toDateISO,
} from "@/lib/types";

const TOTAL_STEPS = 3;
const DRAFT_KEY = "weekend-planner/decide-draft";

type Draft = {
  step: number;
  moods: Mood[];
  foodCategories: FoodCategory[];
  duration: Duration;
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
  const [moods, setMoods] = useState<Mood[]>([]);
  const [foodCategories, setFoodCategories] = useState<FoodCategory[]>([]);
  const [duration, setDuration] = useState<Duration>("half");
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

  const { weather, loading: weatherLoading, error: weatherError, retry } = useWeather(
    home,
    targetDate,
  );

  // 復元: 下書き > 前回セッション > 既定値
  useEffect(() => {
    setFamily(loadFamily());
    setHome(loadHome());

    const draft = loadDraft();
    if (draft) {
      setStep(Math.min(Math.max(draft.step, 1), TOTAL_STEPS));
      setMoods(draft.moods);
      setFoodCategories(normalizeFoodCategories(draft.foodCategories));
      setDuration(draft.duration);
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
      if (c.moods?.length) setMoods(c.moods);
      if (c.foodCategories?.length) {
        setFoodCategories(normalizeFoodCategories(c.foodCategories));
      }
      if (c.duration) setDuration(c.duration);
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
        moods,
        foodCategories,
        duration,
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
    moods,
    foodCategories,
    duration,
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

  const familyValid = family.members.length > 0;
  const moodsValid = moods.length > 0;
  const foodCategoriesValid =
    !moods.includes("food") || foodCategories.length > 0;

  const nextDisabled = useMemo(() => {
    if (isSubmitting) return true;
    if (step === 1) return !familyValid;
    if (step === 2) return !moodsValid || !foodCategoriesValid;
    return false;
  }, [step, familyValid, moodsValid, foodCategoriesValid, isSubmitting]);

  const nextDisabledReason = useMemo(() => {
    if (step === 1 && !familyValid) return "誰と行くか1人以上えらんでください";
    if (step === 2 && !moodsValid) return "気分を1つ以上えらんでください";
    if (step === 2 && !foodCategoriesValid)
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
    const session: SessionChoices = {
      family,
      moods,
      foodCategories: normalizeFoodCategories(foodCategories),
      duration,
      budget,
      transport,
      travelTimeRange: normalizeTravelTimeRange(travelTimeRange),
      preferIndoor,
      targetDate,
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

      {step === 3 && (
        <StepShell
          step={3}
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
            duration={duration}
            budget={budget}
            transport={transport}
            travelTimeRange={travelTimeRange}
            preferIndoor={preferIndoor}
            weather={weather}
            weatherLoading={weatherLoading}
            weatherError={weatherError}
            onRetryWeather={retry}
            onChange={(next) => {
              if (next.targetDate) setTargetDate(next.targetDate);
              if (next.duration) setDuration(next.duration);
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
