import { describe, expect, it } from "vitest";
import { buildDayPlan, recalcStopTimes } from "@/lib/plan";
import type { CandidatePools, PlanStop, ScoredPlace } from "@/lib/types";
import { HOME, makeChoices, makePlace, scoredOf } from "./testUtils";

const HHMM = /^\d{2}:\d{2}$/;

function pools(
  activities: ScoredPlace[],
  food: ScoredPlace[] = [],
  onsen: ScoredPlace[] = [],
): CandidatePools {
  return { activities, food, onsen };
}

// 全て拠点と同座標（移動0分）で時刻が決定的になるテストデータ
const A1 = scoredOf(makePlace({ id: "a1" }), 10);
const A2 = scoredOf(makePlace({ id: "a2" }), 8);
const F1 = scoredOf(makePlace({ id: "f1", moods: ["food"], foodCategories: ["ramen"] }), 6);
const S1 = scoredOf(makePlace({ id: "s1", tags: ["onsen"], moods: ["relax"] }), 7);

describe("buildDayPlan", () => {
  it("終日プランのランチ枠は必ず food プールから選ばれる", () => {
    const plan = buildDayPlan(pools([A1, A2], [F1]), makeChoices({ duration: "full" }), null, HOME);
    expect(plan.stops.map((s) => s.role)).toEqual(["morning", "lunch", "afternoon"]);
    const lunch = plan.stops.find((s) => s.role === "lunch")!;
    expect(lunch.place.id).toBe("f1");
  });

  it("終日で food プールが空ならランチ枠はスキップされ、非飲食スポットが lunch に入らない", () => {
    const plan = buildDayPlan(pools([A1, A2], []), makeChoices({ duration: "full" }), null, HOME);
    expect(plan.stops.map((s) => s.role)).toEqual(["morning", "afternoon"]);
    expect(plan.stops.some((s) => s.role === "lunch")).toBe(false);
    expect(plan.summary).toContain("ランチは道中");
    // 10:00-12:30 の後、ランチ休憩60分ぶん空けて午後へ（13:30開始）
    expect(plan.stops[1]!.startLabel).toBe("13:30");
  });

  it("4時間以上でランチ帯に掛かる窓は、非グルメでも food プールからランチを挟む", () => {
    const plan = buildDayPlan(
      pools([A1, A2], [F1]),
      makeChoices({ duration: "half", moods: ["nature"] }),
      null,
      HOME,
    );
    expect(plan.stops.map((s) => s.role)).toEqual(["morning", "lunch", "afternoon"]);
    const lunch = plan.stops.find((s) => s.role === "lunch")!;
    expect(lunch.place.id).toBe("f1");
  });

  it("短い窓（3時間・非グルメ）はランチ枠なし", () => {
    const plan = buildDayPlan(
      pools([A1, A2], [F1]),
      makeChoices({
        duration: "half",
        moods: ["nature"],
        timeWindow: { startTime: "13:00", endTime: "16:00" },
      }),
      null,
      HOME,
    );
    expect(plan.stops.some((s) => s.role === "lunch")).toBe(false);
    expect(plan.stops.every((s) => s.place.id !== "f1")).toBe(true);
  });

  it("半日×グルメはランチ枠必須で food プールから選ぶ", () => {
    const plan = buildDayPlan(
      pools([A1, A2], [F1]),
      makeChoices({ duration: "half", moods: ["food"], foodCategories: ["ramen"] }),
      null,
      HOME,
    );
    expect(plan.stops.map((s) => s.role)).toEqual(["morning", "lunch", "afternoon"]);
    expect(plan.stops[1]!.place.id).toBe("f1");
  });

  it("温泉気分の終日プランは最後の枠が onsen プールから選ばれる", () => {
    const plan = buildDayPlan(
      pools([A1, A2], [F1], [S1]),
      makeChoices({ duration: "full", moods: ["onsen"] }),
      null,
      HOME,
    );
    expect(plan.stops.map((s) => s.role)).toEqual(["morning", "lunch", "afternoon", "evening"]);
    expect(plan.stops.at(-1)!.place.id).toBe("s1");
  });

  it("温泉気分の半日プランは締め枠が onsen プールから選ばれる", () => {
    const plan = buildDayPlan(
      pools([A1, A2], [], [S1]),
      makeChoices({ duration: "half", moods: ["onsen"] }),
      null,
      HOME,
    );
    expect(plan.stops.length).toBeGreaterThanOrEqual(2);
    const last = plan.stops.at(-1)!;
    expect(last.place.id).toBe("s1");
    expect(last.role).toBe("evening");
  });

  it("時刻は窓の開始時刻起点で前の終了+移動時間を積み上げる（HH:MM形式）", () => {
    const plan = buildDayPlan(pools([A1, A2], [F1]), makeChoices({ duration: "full" }), null, HOME);
    for (const stop of plan.stops) {
      expect(stop.startLabel).toMatch(HHMM);
      expect(stop.endLabel).toMatch(HHMM);
    }
    // 移動0分・10-18時窓: morning 10:00-12:30 / lunch 12:30-13:40 / afternoon 13:40-16:10
    expect(plan.stops.map((s) => [s.startLabel, s.endLabel])).toEqual([
      ["10:00", "12:30"],
      ["12:30", "13:40"],
      ["13:40", "16:10"],
    ]);
    expect(plan.stops.map((s) => s.travelFromPreviousMinutes)).toEqual([0, 0, 0]);
  });
});

describe("recalcStopTimes", () => {
  function stopOf(place: ScoredPlace["place"], role: PlanStop["role"]): PlanStop {
    return {
      order: 99,
      role,
      startLabel: "99:99",
      endLabel: "99:99",
      place,
      travelFromPreviousMinutes: 99,
      tip: "",
    };
  }

  it("並び替え後の時刻・順序・移動時間を再計算する", () => {
    // 役割を逆順に並べても、先頭10:00起点で役割別の標準滞在時間から再計算される
    const reordered = [stopOf(A2.place, "afternoon"), stopOf(A1.place, "morning")];
    const recalced = recalcStopTimes(reordered, HOME, "car");
    expect(recalced.map((s) => s.order)).toEqual([1, 2]);
    // afternoon(140分): 10:00-12:20 → morning(120分): 12:20-14:20（移動0分）
    expect(recalced.map((s) => [s.startLabel, s.endLabel])).toEqual([
      ["10:00", "12:20"],
      ["12:20", "14:20"],
    ]);
    expect(recalced.map((s) => s.travelFromPreviousMinutes)).toEqual([0, 0]);
  });

  it("座標が離れた停留所は移動時間が加算され開始時刻が5分丸めでずれる", () => {
    // 約10km北（車35km/h → 約17分）
    const far = makePlace({ id: "far", lat: HOME.lat + 0.09, lng: HOME.lng });
    const recalced = recalcStopTimes(
      [stopOf(A1.place, "morning"), stopOf(far, "afternoon")],
      HOME,
      "car",
    );
    expect(recalced[0]!.startLabel).toBe("10:00");
    expect(recalced[0]!.endLabel).toBe("12:00");
    expect(recalced[1]!.travelFromPreviousMinutes).toBe(17);
    // 12:00 + 17分 → 5分丸めで 12:15 開始
    expect(recalced[1]!.startLabel).toBe("12:15");
    expect(recalced[1]!.endLabel).toBe("14:35");
  });
});
