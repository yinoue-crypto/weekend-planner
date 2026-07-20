import { distanceKm, estimateTravelMinutes } from "./distance";
import { sessionWantsFood } from "./food";
import { sessionWantsOnsen } from "./onsen";
import type {
  CandidatePools,
  DayPlan,
  HomeBase,
  Place,
  PlanStop,
  PlanStopRole,
  ScoredPlace,
  SessionChoices,
  Transport,
  WeatherSnapshot,
} from "./types";
import { MOOD_LABELS } from "./types";

type PoolKey = keyof CandidatePools;

type SlotDef = {
  role: PlanStopRole;
  pool: PoolKey;
  /** 滞在時間（分） */
  stayMinutes: number;
  /** この枠が無くてもプランとして成立する */
  optional: boolean;
};

const DAY_START_MINUTES = 10 * 60; // 10:00 に1件目へ到着

/** 役割ごとの標準滞在時間（差し替え時の時刻再計算にも使う） */
export const STAY_MINUTES: Record<PlanStopRole, number> = {
  morning: 120,
  lunch: 70,
  afternoon: 140,
  evening: 80,
};

function slotsFor(choices: SessionChoices): SlotDef[] {
  const wantsFood = sessionWantsFood(choices);
  const wantsOnsen = sessionWantsOnsen(choices);
  const full = choices.duration === "full";

  if (full) {
    return [
      { role: "morning", pool: "activities", stayMinutes: STAY_MINUTES.morning, optional: false },
      { role: "lunch", pool: "food", stayMinutes: STAY_MINUTES.lunch, optional: true },
      { role: "afternoon", pool: "activities", stayMinutes: STAY_MINUTES.afternoon, optional: false },
      {
        role: "evening",
        pool: wantsOnsen ? "onsen" : "activities",
        stayMinutes: STAY_MINUTES.evening,
        optional: true,
      },
    ];
  }

  const slots: SlotDef[] = [
    { role: "morning", pool: "activities", stayMinutes: STAY_MINUTES.morning, optional: false },
  ];
  if (wantsFood) {
    slots.push({ role: "lunch", pool: "food", stayMinutes: STAY_MINUTES.lunch, optional: false });
  }
  slots.push({
    role: "afternoon",
    pool: wantsOnsen ? "onsen" : "activities",
    stayMinutes: wantsOnsen ? STAY_MINUTES.evening : STAY_MINUTES.afternoon,
    optional: false,
  });
  return slots;
}

function minutesToLabel(total: number): string {
  const capped = Math.max(0, Math.min(total, 27 * 60));
  const h = Math.floor(capped / 60) % 24;
  const m = capped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function roundTo5(n: number): number {
  return Math.round(n / 5) * 5;
}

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
  near: { lat: number; lng: number } | null,
): ScoredPlace | null {
  const filtered = pool.filter((s) => !usedIds.has(s.place.id));
  if (filtered.length === 0) return null;
  if (!near) return filtered[0]!;

  let best = filtered[0]!;
  let bestKm = distanceKm(near, best.place);
  for (let i = 1; i < Math.min(filtered.length, 12); i += 1) {
    const km = distanceKm(near, filtered[i]!.place);
    // 近い候補を優先しつつ、スコア上位は残す
    if (km + 0.8 < bestKm) {
      best = filtered[i]!;
      bestKm = km;
    }
  }
  return best;
}

function buildTitle(choices: SessionChoices): string {
  const mood = choices.moods[0] ? MOOD_LABELS[choices.moods[0]] : "お出かけ";
  const span = choices.duration === "full" ? "1日プラン" : "半日プラン";
  return `${mood}の${span}`;
}

function buildSummary(
  stops: PlanStop[],
  choices: SessionChoices,
  lunchSkipped: boolean,
): string {
  const names = stops.map((s) => s.place.name);
  if (names.length === 0) return "条件に合うコースを組めませんでした。";
  const span = choices.duration === "full" ? "終日コース" : "半日コース";
  const lunchNote = lunchSkipped ? "（ランチは道中でお好みのお店へ）" : "";
  return `${names.join(" → ")} の${span}です。${lunchNote}`;
}

export type BuildPlanOptions = {
  /** 「別のプラン」用: 前回プランの停留所ID（スコア減点はrank側、ここでは使用済み扱い） */
  avoidIds?: Set<string>;
};

/**
 * プール別ランキングから、半日/終日のタイムライン付きプランを組み立てる。
 * ランチ枠は必ず food プールから選び、食候補が無い場合は枠を飛ばして
 * ランチ休憩ぶんの時間を空ける（博物館が「ランチ」に入る事故を起こさない）。
 * 時刻は 10:00 到着起点で「前の終了 + 実移動時間」を積み上げる。
 */
export function buildDayPlan(
  pools: CandidatePools,
  choices: SessionChoices,
  weather: WeatherSnapshot | null,
  home: HomeBase,
  options: BuildPlanOptions = {},
): DayPlan {
  const slots = slotsFor(choices);
  const usedIds = new Set<string>(options.avoidIds ?? []);
  const pickedIds = new Set<string>();
  const stops: PlanStop[] = [];
  let cursor: { lat: number; lng: number } = home;
  let clock = DAY_START_MINUTES;
  let lunchSkipped = false;

  for (const slot of slots) {
    let picked = pickCandidate(pools[slot.pool], usedIds, cursor);
    // avoidIds で全滅する場合は避け指定を無視して再選定（プランが空になるよりよい）
    if (!picked) {
      picked = pickCandidate(
        pools[slot.pool],
        pickedIds,
        cursor,
      );
    }

    if (!picked) {
      if (slot.role === "lunch") {
        lunchSkipped = true;
        // ランチ休憩ぶんの時間を空けて午後へ
        clock += 60;
      }
      continue;
    }

    const travel = estimateTravelMinutes(
      distanceKm(cursor, picked.place),
      choices.transport,
    );
    const startMin =
      stops.length === 0 ? DAY_START_MINUTES : roundTo5(clock + travel);
    const endMin = startMin + slot.stayMinutes;

    usedIds.add(picked.place.id);
    pickedIds.add(picked.place.id);
    stops.push({
      order: stops.length + 1,
      role: slot.role,
      startLabel: minutesToLabel(startMin),
      endLabel: minutesToLabel(endMin),
      place: picked.place,
      travelFromPreviousMinutes: travel,
      tip: tipFor(picked.place, slot.role, picked.reasons),
    });
    cursor = picked.place;
    clock = endMin;
  }

  return {
    title: buildTitle(choices),
    summary: buildSummary(stops, choices, lunchSkipped),
    duration: choices.duration,
    home,
    choices,
    weather,
    stops,
    createdAt: new Date().toISOString(),
  };
}

/**
 * 停留所の並びから時刻・移動時間を再計算する（差し替え・並べ替え後に使用）。
 * 各停留所の滞在時間は役割の標準値を使う。
 */
export function recalcStopTimes(
  stops: PlanStop[],
  home: HomeBase,
  transport: Transport,
): PlanStop[] {
  let cursor: { lat: number; lng: number } = home;
  let clock = DAY_START_MINUTES;
  return stops.map((stop, index) => {
    const travel = estimateTravelMinutes(distanceKm(cursor, stop.place), transport);
    const startMin = index === 0 ? DAY_START_MINUTES : roundTo5(clock + travel);
    const endMin = startMin + (STAY_MINUTES[stop.role] ?? 120);
    cursor = stop.place;
    clock = endMin;
    return {
      ...stop,
      order: index + 1,
      travelFromPreviousMinutes: travel,
      startLabel: minutesToLabel(startMin),
      endLabel: minutesToLabel(endMin),
    };
  });
}

export function planNeedsReshuffle(plan: DayPlan): boolean {
  return plan.stops.length === 0;
}
