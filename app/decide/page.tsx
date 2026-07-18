"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import StepShell from "@/components/wizard/StepShell";
import FamilyStep from "@/components/wizard/FamilyStep";
import DestinationStep from "@/components/wizard/DestinationStep";
import MoodStep from "@/components/wizard/MoodStep";
import ConstraintsStep from "@/components/wizard/ConstraintsStep";
import WeatherStep from "@/components/wizard/WeatherStep";
import { resolveSearchCenter } from "@/lib/destination";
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
} from "@/lib/types";

const TOTAL_STEPS = 5;

export default function DecidePage() {
  const router = useRouter();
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
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);

  useEffect(() => {
    setFamily(loadFamily());
    setHome(loadHome());
    const last = loadLastSession<{ choices?: SessionChoices }>();
    if (last?.choices?.travelTimeRange) {
      setTravelTimeRange(normalizeTravelTimeRange(last.choices.travelTimeRange));
    }
    if (last?.choices?.transport) {
      setTransport(last.choices.transport);
    }
    if (last?.choices?.foodCategories?.length) {
      setFoodCategories(normalizeFoodCategories(last.choices.foodCategories));
    }
    if (last?.choices && "destination" in last.choices) {
      setDestination(normalizeDestination(last.choices.destination));
    }
    if (last?.choices) {
      setTimeWindow(
        normalizeTimeWindow(last.choices.timeWindow, last.choices.duration),
      );
    }
  }, []);

  const familyValid = family.members.length > 0;
  const moodsValid = moods.length > 0;
  const foodCategoriesValid =
    !moods.includes("food") || foodCategories.length > 0;

  const nextDisabled = useMemo(() => {
    if (step === 1) return !familyValid;
    if (step === 3) return !moodsValid || !foodCategoriesValid;
    return false;
  }, [step, familyValid, moodsValid, foodCategoriesValid]);

  const searchCenter = resolveSearchCenter(home, destination);

  function handleDestinationChange(next: DestinationRegion | null) {
    setDestination(next);
    // 行き先を選んだら域内探索向けの既定へ。拠点近くに戻したら通常の範囲へ。
    if (next) {
      setTravelTimeRange(DEFAULT_DESTINATION_TRAVEL_RANGE);
    } else {
      setTravelTimeRange(DEFAULT_TRAVEL_TIME_RANGE);
    }
  }

  function goNext() {
    if (step < TOTAL_STEPS) {
      if (step === 1) saveFamily(family);
      setStep(step + 1);
      return;
    }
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
      destination,
    };
    saveLastSession({ choices: session, weather });
    router.push("/results");
  }

  function goBack() {
    if (step > 1) setStep(step - 1);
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
        >
          <FamilyStep family={family} onChange={setFamily} />
        </StepShell>
      )}

      {step === 2 && (
        <StepShell
          step={2}
          total={TOTAL_STEPS}
          title="どこへ行く？"
          subtitle="行きたい地域を選ぶと、その周辺でAIがプランを組み立てます"
          onBack={goBack}
          onNext={goNext}
        >
          <DestinationStep
            selected={destination}
            onChange={handleDestinationChange}
          />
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
          title="時間と予算"
          subtitle={
            destination
              ? `${destination.label}周辺での制約をサクッと`
              : "今日の制約をサクッと"
          }
          onBack={goBack}
          onNext={goNext}
        >
          <ConstraintsStep
            timeWindow={timeWindow}
            budget={budget}
            transport={transport}
            travelTimeRange={travelTimeRange}
            destinationLabel={destination?.label ?? null}
            onChange={(next) => {
              if (next.timeWindow) setTimeWindow(next.timeWindow);
              if (next.budget) setBudget(next.budget);
              if (next.transport) setTransport(next.transport);
              if (next.travelTimeRange) setTravelTimeRange(next.travelTimeRange);
            }}
          />
        </StepShell>
      )}

      {step === 5 && (
        <StepShell
          step={5}
          total={TOTAL_STEPS}
          title="今日の天気は？"
          subtitle={
            destination
              ? `${destination.label}の天気を自動で取得しています`
              : "自動で取得しています"
          }
          onBack={goBack}
          onNext={goNext}
          nextLabel="プランを自動生成"
        >
          <WeatherStep
            home={searchCenter}
            preferIndoor={preferIndoor}
            onChange={({ preferIndoor: p, weather: w }) => {
              setPreferIndoor(p);
              setWeather(w);
            }}
          />
        </StepShell>
      )}
    </>
  );
}
