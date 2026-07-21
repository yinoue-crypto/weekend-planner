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
import {
  MOOD_LABELS,
  formatDurationHoursLabel,
  normalizeTimeWindow,
  parseTimeToMinutes,
  timeWindowDurationMinutes,
} from "./types";

type PoolKey = keyof CandidatePools;

type SlotDef = {
  role: PlanStopRole;
  pool: PoolKey;
  /** 滞在時間（分） */
  stayMinutes: number;
};

/** 役割ごとの標準滞在時間（差し替え時の時刻再計算にも使う） */
export const STAY_MINUTES: Record<PlanStopRole, number> = {
  morning: 120,
  lunch: 70,
  afternoon: 140,
  evening: 80,
};

const LUNCH_STAY = 70;
const ONSEN_STAY = 80;
const MIN_ACTIVITY_STAY = 60;
const MAX_ACTIVITY_STAY = 150;
/** スロット間の移動見込み（滞在配分の概算用） */
const EST_TRAVEL_PER_LEG = 15;
/** これ以上時間が残っていなければスロットを打ち切る */
const MIN_TAIL_STAY = 40;

function roleForClock(clockMinutes: number): PlanStopRole {
  if (clockMinutes < 12 * 60) return "morning";
  if (clockMinutes < 16 * 60) return "afternoon";
  return "evening";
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

/**
 * 開始〜終了の時間窓からスロット構成を決める。
 * - ランチ帯(11:30-14:00)に掛かり、かつ4時間以上ある（またはグルメ気分）なら lunch を挟む
 * - 温泉気分なら最後の枠を onsen にする
 * - 合計は最大4スロット。滞在時間は窓の長さから均等配分（60〜150分にクランプ）
 */
export function buildSlotsForWindow(choices: SessionChoices): {
  slots: SlotDef[];
  startMinutes: number;
  endMinutes: number;
  includeLunch: boolean;
} {
  const window = normalizeTimeWindow(choices.timeWindow, choices.duration);
  const start = parseTimeToMinutes(window.startTime) ?? 10 * 60;
  const end = parseTimeToMinutes(window.endTime) ?? 15 * 60;
  const span = Math.max(end - start, 120);

  const wantsFood = sessionWantsFood(choices);
  const wantsOnsen = sessionWantsOnsen(choices);
  const coversLunchBand = start < 14 * 60 && end > 11 * 60 + 30;
  const includeLunch = coversLunchBand && (wantsFood || span >= 4 * 60);
  const includeOnsen = wantsOnsen;

  let activityCount = span >= 9 * 60 ? 3 : span >= 4.5 * 60 ? 2 : 1;
  const fixedCount = (includeLunch ? 1 : 0) + (includeOnsen ? 1 : 0);
  activityCount = Math.max(1, Math.min(activityCount, 4 - fixedCount));

  const fixedStay =
    (includeLunch ? LUNCH_STAY : 0) + (includeOnsen ? ONSEN_STAY : 0);
  const legs = activityCount + fixedCount; // 拠点→1件目含む
  const activityStay = Math.min(
    MAX_ACTIVITY_STAY,
    Math.max(
      MIN_ACTIVITY_STAY,
      roundTo5((span - fixedStay - EST_TRAVEL_PER_LEG * legs) / activityCount),
    ),
  );

  // アクティビティ枠を並べ、温泉は締めに。ランチは組み立て時に
  // 実際の時刻が11:30を過ぎた時点で挟む（buildDayPlan 側で判定）
  const slots: SlotDef[] = [];
  for (let i = 0; i < activityCount; i += 1) {
    slots.push({ role: "morning", pool: "activities", stayMinutes: activityStay });
  }
  if (includeOnsen) {
    slots.push({ role: "evening", pool: "onsen", stayMinutes: ONSEN_STAY });
  }

  return { slots, startMinutes: start, endMinutes: end, includeLunch };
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

function buildTitle(choices: SessionChoices, spanMinutes: number): string {
  const mood = choices.moods[0] ? MOOD_LABELS[choices.moods[0]] : "お出かけ";
  const span =
    spanMinutes >= 7 * 60
      ? "1日プラン"
      : `${formatDurationHoursLabel(spanMinutes)}プラン`;
  return `${mood}の${span}`;
}

function buildSummary(
  stops: PlanStop[],
  spanMinutes: number,
  lunchSkipped: boolean,
): string {
  const names = stops.map((s) => s.place.name);
  if (names.length === 0) return "条件に合うコースを組めませんでした。";
  const span =
    spanMinutes >= 7 * 60
      ? "終日コース"
      : `${formatDurationHoursLabel(spanMinutes)}コース`;
  const lunchNote = lunchSkipped ? "（ランチは道中でお好みのお店へ）" : "";
  return `${names.join(" → ")} の${span}です。${lunchNote}`;
}

export type BuildPlanOptions = {
  /** 「別のプラン」用: 前回プランの停留所ID（使用済み扱いにして構成を変える） */
  avoidIds?: Set<string>;
};

/**
 * プール別ランキングから、時間窓に沿ったタイムライン付きプランを組み立てる。
 * ランチ枠は必ず food プールから選び、食候補が無い場合は枠を飛ばして
 * ランチ休憩ぶんの時間を空ける（博物館が「ランチ」に入る事故を起こさない）。
 * 時刻は窓の開始時刻に1件目へ到着し、「前の終了 + 実移動時間」を積み上げる。
 */
export function buildDayPlan(
  pools: CandidatePools,
  choices: SessionChoices,
  weather: WeatherSnapshot | null,
  home: HomeBase,
  options: BuildPlanOptions = {},
): DayPlan {
  const { slots, startMinutes, endMinutes, includeLunch } =
    buildSlotsForWindow(choices);
  const span = Math.max(endMinutes - startMinutes, 120);
  const window = normalizeTimeWindow(choices.timeWindow, choices.duration);
  let lunchPending = includeLunch;

  const usedIds = new Set<string>(options.avoidIds ?? []);
  const pickedIds = new Set<string>();
  const stops: PlanStop[] = [];
  let cursor: { lat: number; lng: number } = home;
  let clock = startMinutes;
  let lunchSkipped = false;

  const queue = [...slots];

  const takeSlot = (): SlotDef | null => {
    // 11:30を過ぎたらランチを最優先で挟む
    if (lunchPending && clock >= 11 * 60 + 30) {
      lunchPending = false;
      return { role: "lunch", pool: "food", stayMinutes: LUNCH_STAY };
    }
    const next = queue.shift();
    if (next) return next;
    if (lunchPending) {
      lunchPending = false;
      return { role: "lunch", pool: "food", stayMinutes: LUNCH_STAY };
    }
    return null;
  };

  for (;;) {
    const slot = takeSlot();
    if (!slot) break;
    // 残り時間が足りなければこの枠は飛ばす（ランチは短くても入れる）
    if (slot.role !== "lunch" && clock + MIN_TAIL_STAY > endMinutes) continue;

    let picked = pickCandidate(pools[slot.pool], usedIds, cursor);
    // avoidIds で全滅する場合は避け指定を無視して再選定（プランが空になるよりよい）
    if (!picked) {
      picked = pickCandidate(pools[slot.pool], pickedIds, cursor);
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
      stops.length === 0 ? startMinutes : roundTo5(clock + travel);
    const stay = Math.min(
      slot.stayMinutes,
      Math.max(endMinutes - startMin, MIN_TAIL_STAY),
    );
    const endMin = startMin + stay;
    const role =
      slot.role === "lunch"
        ? "lunch"
        : slot.pool === "onsen"
          ? "evening"
          : roleForClock(startMin);

    usedIds.add(picked.place.id);
    pickedIds.add(picked.place.id);
    stops.push({
      order: stops.length + 1,
      role,
      startLabel: minutesToLabel(startMin),
      endLabel: minutesToLabel(endMin),
      place: picked.place,
      travelFromPreviousMinutes: travel,
      tip: tipFor(picked.place, role, picked.reasons),
    });
    cursor = picked.place;
    clock = endMin;
  }

  return {
    title: buildTitle(choices, timeWindowDurationMinutes(window)),
    summary: buildSummary(stops, span, lunchSkipped),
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
  startMinutes?: number,
): PlanStop[] {
  let cursor: { lat: number; lng: number } = home;
  const dayStart = startMinutes ?? 10 * 60;
  let clock = dayStart;
  return stops.map((stop, index) => {
    const travel = estimateTravelMinutes(distanceKm(cursor, stop.place), transport);
    const startMin = index === 0 ? dayStart : roundTo5(clock + travel);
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
