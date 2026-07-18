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
import {
  MOOD_LABELS,
  formatDurationHoursLabel,
  formatMinutesToTime,
  normalizeTimeWindow,
  parseTimeToMinutes,
  timeWindowDurationMinutes,
} from "./types";

type SlotDef = {
  role: PlanStopRole;
  startLabel: string;
  endLabel: string;
  preferFood: boolean;
};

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

function roleForSlotStart(startMinutes: number, preferFood: boolean): PlanStopRole {
  if (preferFood) return "lunch";
  if (startMinutes < 12 * 60) return "morning";
  if (startMinutes < 16 * 60) return "afternoon";
  return "evening";
}

/**
 * 開始〜終了の時間窓から滞在スロットを分割する。
 * ランチ帯（11:30-14:00）と重なり、かつ食事が必要なときは lunch 枠を1つ入れる。
 */
export function buildSlotsForTimeWindow(
  choices: SessionChoices,
): SlotDef[] {
  const window = normalizeTimeWindow(choices.timeWindow, choices.duration);
  const start = parseTimeToMinutes(window.startTime) ?? 10 * 60;
  const end = parseTimeToMinutes(window.endTime) ?? 15 * 60;
  const span = Math.max(end - start, 60);

  let stopCount = 2;
  if (span >= 10 * 60) stopCount = 4;
  else if (span >= 6 * 60) stopCount = 4;
  else if (span >= 4 * 60) stopCount = 3;
  else if (span >= 3 * 60) stopCount = 2;
  else stopCount = 2;

  const wantsFood = sessionWantsFood(choices);
  const coversLunchBand = start < 14 * 60 && end > 11 * 60 + 30;
  const includeLunch = wantsFood || (coversLunchBand && span >= 4 * 60);

  if (includeLunch && stopCount < 3 && span >= 3 * 60) {
    stopCount = 3;
  }
  if (!includeLunch && stopCount > 3 && span < 7 * 60) {
    stopCount = 3;
  }

  const gap = 10;
  const usable = span - gap * (stopCount - 1);
  const slotLen = Math.max(45, Math.floor(usable / stopCount));

  const slots: SlotDef[] = [];
  let cursor = start;
  let lunchAssigned = false;

  for (let i = 0; i < stopCount; i += 1) {
    const isLast = i === stopCount - 1;
    let slotEnd = isLast ? end : Math.min(cursor + slotLen, end);
    if (slotEnd <= cursor) break;

    const mid = (cursor + slotEnd) / 2;
    const inLunchBand = mid >= 11 * 60 + 30 && mid <= 14 * 60;
    const preferFood =
      includeLunch && !lunchAssigned && (inLunchBand || (wantsFood && i === 1));

    if (preferFood) lunchAssigned = true;

    // 残り枠で lunch をまだ入れていなければ、最後から2番目を lunch にする
    const forceLunchHere =
      includeLunch &&
      !lunchAssigned &&
      i === stopCount - 2;

    const food = preferFood || forceLunchHere;
    if (food) lunchAssigned = true;

    slots.push({
      role: roleForSlotStart(cursor, food),
      startLabel: formatMinutesToTime(cursor),
      endLabel: formatMinutesToTime(slotEnd),
      preferFood: food,
    });

    cursor = slotEnd + gap;
    if (cursor >= end) break;
  }

  if (includeLunch && !slots.some((s) => s.preferFood) && slots.length > 0) {
    const idx = Math.min(1, slots.length - 1);
    slots[idx] = {
      ...slots[idx],
      role: "lunch",
      preferFood: true,
    };
  }

  return slots;
}

function buildTitle(choices: SessionChoices): string {
  const mood = choices.moods[0] ? MOOD_LABELS[choices.moods[0]] : "お出かけ";
  const window = normalizeTimeWindow(choices.timeWindow, choices.duration);
  const hours = formatDurationHoursLabel(timeWindowDurationMinutes(window));
  const dest = choices.destination?.label;
  return dest ? `${dest}で${mood}（${hours}）` : `${mood}の${hours}プラン`;
}

function buildSummary(stops: PlanStop[], choices: SessionChoices): string {
  const names = stops.map((s) => s.place.name);
  if (names.length === 0) return "条件に合うコースを組めませんでした。";
  const window = normalizeTimeWindow(choices.timeWindow, choices.duration);
  const area = choices.destination?.label ? `${choices.destination.label}の` : "";
  return `${area}${names.join(" → ")}（${window.startTime}〜${window.endTime}）です。`;
}

/**
 * ランキング済み候補から、指定時間帯のタイムライン付きプランを組み立てる。
 * LLM は使わず、距離・食事枠・スコアで決定する（APIキー不要）。
 */
export function buildDayPlan(
  ranked: ScoredPlace[],
  choices: SessionChoices,
  weather: WeatherSnapshot | null,
  home: HomeBase,
): DayPlan {
  const slots = buildSlotsForTimeWindow(choices);
  const usedIds = new Set<string>();
  const stops: PlanStop[] = [];
  let cursor: { lat: number; lng: number } = home;

  const forceLunch = sessionWantsFood(choices) || slots.some((s) => s.preferFood);

  for (const slot of slots) {
    const preferFood = slot.preferFood && forceLunch;
    // グルメ以外で lunch 枠になっていても、食事候補が無ければアクティビティで埋める
    const picked =
      pickCandidate(ranked, usedIds, preferFood, cursor) ??
      (preferFood ? pickCandidate(ranked, usedIds, false, cursor) : null);
    if (!picked) continue;

    const travel = estimateTravelMinutes(
      distanceKm(cursor, picked.place),
      choices.transport,
    );
    usedIds.add(picked.place.id);
    const role: PlanStopRole =
      preferFood && isFoodVenue(picked.place)
        ? "lunch"
        : slot.role === "lunch" && !isFoodVenue(picked.place)
          ? roleForSlotStart(
              parseTimeToMinutes(slot.startLabel) ?? 12 * 60,
              false,
            )
          : slot.role;

    stops.push({
      order: stops.length + 1,
      role,
      startLabel: slot.startLabel,
      endLabel: slot.endLabel,
      place: picked.place,
      travelFromPreviousMinutes: travel,
      tip: tipFor(picked.place, role, picked.reasons),
    });
    cursor = picked.place;
  }

  // 長時間なのに停留が少なすぎる場合、候補で埋める
  const window = normalizeTimeWindow(choices.timeWindow, choices.duration);
  const span = timeWindowDurationMinutes(window);
  if (span >= 6 * 60 && stops.length < 3) {
    const extra = pickCandidate(ranked, usedIds, false, cursor);
    if (extra) {
      const travel = estimateTravelMinutes(
        distanceKm(cursor, extra.place),
        choices.transport,
      );
      const startMin = (parseTimeToMinutes(window.endTime) ?? 18 * 60) - 120;
      stops.push({
        order: stops.length + 1,
        role: "afternoon",
        startLabel: formatMinutesToTime(Math.max(startMin, parseTimeToMinutes(window.startTime)!)),
        endLabel: window.endTime,
        place: extra.place,
        travelFromPreviousMinutes: travel,
        tip: tipFor(extra.place, "afternoon", extra.reasons),
      });
    }
  }

  return {
    title: buildTitle(choices),
    summary: buildSummary(stops, choices),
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
