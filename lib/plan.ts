import { distanceKm, estimateTravelMinutes } from "./distance";
import { isFoodVenue, sessionWantsFood } from "./food";
import type {
  DayPlan,
  HomeBase,
  Place,
  PlanStop,
  PlanStopRole,
  ScoredPlace,
  SessionChoices,
  WeatherSnapshot,
} from "./types";
import { MOOD_LABELS } from "./types";

type SlotDef = {
  role: PlanStopRole;
  startLabel: string;
  endLabel: string;
  preferFood: boolean;
};

const HALF_SLOTS: SlotDef[] = [
  { role: "morning", startLabel: "10:00", endLabel: "12:00", preferFood: false },
  { role: "lunch", startLabel: "12:15", endLabel: "13:15", preferFood: true },
  { role: "afternoon", startLabel: "13:30", endLabel: "15:30", preferFood: false },
];

const FULL_SLOTS: SlotDef[] = [
  { role: "morning", startLabel: "10:00", endLabel: "12:00", preferFood: false },
  { role: "lunch", startLabel: "12:15", endLabel: "13:30", preferFood: true },
  { role: "afternoon", startLabel: "14:00", endLabel: "16:30", preferFood: false },
  { role: "evening", startLabel: "16:45", endLabel: "18:00", preferFood: false },
];

function tipFor(place: Place, role: PlanStopRole, reasons: string[]): string {
  if (role === "lunch") {
    return place.description || "食事休憩にぴったり";
  }
  if (reasons[0]) return reasons[0];
  if (place.tags.includes("rainy-day") || place.tags.includes("indoor")) {
    return "天候が不安でも安心な屋内寄り";
  }
  return place.description.slice(0, 48) || "家族で楽しめるスポット";
}

function pickCandidate(
  pool: ScoredPlace[],
  usedIds: Set<string>,
  preferFood: boolean,
  near: { lat: number; lng: number } | null,
): ScoredPlace | null {
  const filtered = pool.filter((s) => {
    if (usedIds.has(s.place.id)) return false;
    const food = isFoodVenue(s.place);
    return preferFood ? food : !food;
  });

  if (filtered.length === 0) {
    const fallback = pool.find((s) => !usedIds.has(s.place.id));
    return fallback ?? null;
  }

  if (!near) return filtered[0];

  let best = filtered[0];
  let bestKm = distanceKm(near, best.place);
  for (let i = 1; i < Math.min(filtered.length, 12); i += 1) {
    const km = distanceKm(near, filtered[i].place);
    // 近い候補を優先しつつ、スコア上位は残す
    if (km + 0.8 < bestKm) {
      best = filtered[i];
      bestKm = km;
    }
  }
  return best;
}

function buildTitle(choices: SessionChoices, duration: SessionChoices["duration"]): string {
  const mood = choices.moods[0] ? MOOD_LABELS[choices.moods[0]] : "お出かけ";
  const span = duration === "full" ? "1日プラン" : "半日プラン";
  const dest = choices.destination?.label;
  return dest ? `${dest}で${mood}の${span}` : `${mood}の${span}`;
}

function buildSummary(
  stops: PlanStop[],
  duration: SessionChoices["duration"],
  destinationLabel?: string | null,
): string {
  const names = stops.map((s) => s.place.name);
  if (names.length === 0) return "条件に合うコースを組めませんでした。";
  const area = destinationLabel ? `${destinationLabel}の` : "";
  if (duration === "full") {
    return `${area}${names.join(" → ")} の終日コースです。`;
  }
  return `${area}${names.join(" → ")} の半日コースです。`;
}

/**
 * ランキング済み候補から、半日/終日のタイムライン付きプランを組み立てる。
 * LLM は使わず、距離・食事枠・スコアで決定する（APIキー不要）。
 */
export function buildDayPlan(
  ranked: ScoredPlace[],
  choices: SessionChoices,
  weather: WeatherSnapshot | null,
  home: HomeBase,
): DayPlan {
  const slots = choices.duration === "full" ? FULL_SLOTS : HALF_SLOTS;
  const usedIds = new Set<string>();
  const stops: PlanStop[] = [];
  let cursor: { lat: number; lng: number } = home;

  // グルメ気分のときはランチ枠を厚めに、そうでなければアクティビティ優先
  const forceLunch = sessionWantsFood(choices) || choices.duration === "full";

  for (const slot of slots) {
    const preferFood = slot.preferFood && (forceLunch || sessionWantsFood(choices));
    // 半日でグルメ以外のとき、ランチ枠はスキップしてアクティビティを厚く
    if (
      choices.duration === "half" &&
      slot.role === "lunch" &&
      !sessionWantsFood(choices)
    ) {
      continue;
    }

    const picked = pickCandidate(ranked, usedIds, preferFood, cursor);
    if (!picked) continue;

    const travel = estimateTravelMinutes(
      distanceKm(cursor, picked.place),
      choices.transport,
    );
    usedIds.add(picked.place.id);
    stops.push({
      order: stops.length + 1,
      role: slot.role,
      startLabel: slot.startLabel,
      endLabel: slot.endLabel,
      place: picked.place,
      travelFromPreviousMinutes: travel,
      tip: tipFor(picked.place, slot.role, picked.reasons),
    });
    cursor = picked.place;
  }

  // 終日で停留が少なすぎる場合、午後枠を追加候補で埋める
  if (choices.duration === "full" && stops.length < 3) {
    const extra = pickCandidate(ranked, usedIds, false, cursor);
    if (extra) {
      const travel = estimateTravelMinutes(
        distanceKm(cursor, extra.place),
        choices.transport,
      );
      stops.push({
        order: stops.length + 1,
        role: "afternoon",
        startLabel: "15:00",
        endLabel: "17:00",
        place: extra.place,
        travelFromPreviousMinutes: travel,
        tip: tipFor(extra.place, "afternoon", extra.reasons),
      });
    }
  }

  return {
    title: buildTitle(choices, choices.duration),
    summary: buildSummary(stops, choices.duration, choices.destination?.label),
    duration: choices.duration,
    home,
    choices,
    weather,
    stops,
    createdAt: new Date().toISOString(),
  };
}

export function planNeedsReshuffle(plan: DayPlan): boolean {
  return plan.stops.length === 0;
}
