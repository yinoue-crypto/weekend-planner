import { describe, expect, it } from "vitest";
import { shouldPreferIndoor, weatherIsStale } from "@/lib/weather";
import { toDateISO } from "@/lib/types";
import { makeWeather } from "./testUtils";

const HOUR_MS = 60 * 60 * 1000;

describe("shouldPreferIndoor", () => {
  it("スナップショット無しは false", () => {
    expect(shouldPreferIndoor(null)).toBe(false);
  });

  it("雨・雪は true", () => {
    expect(shouldPreferIndoor(makeWeather({ condition: "rain" }))).toBe(true);
    expect(shouldPreferIndoor(makeWeather({ condition: "snow" }))).toBe(true);
  });

  it("降水確率60%以上は天候によらず true、60%未満は false", () => {
    expect(
      shouldPreferIndoor(makeWeather({ condition: "cloudy", precipitationProbability: 60 })),
    ).toBe(true);
    expect(
      shouldPreferIndoor(makeWeather({ condition: "cloudy", precipitationProbability: 59 })),
    ).toBe(false);
    expect(
      shouldPreferIndoor(makeWeather({ condition: "clear", precipitationProbability: 0 })),
    ).toBe(false);
  });
});

describe("weatherIsStale", () => {
  const today = toDateISO(new Date());

  it("スナップショット無し・fetchedAt 不正は stale", () => {
    expect(weatherIsStale(null, today)).toBe(true);
    expect(weatherIsStale(makeWeather({ fetchedAt: "invalid", dateISO: today }), today)).toBe(true);
  });

  it("3時間以内かつ対象日一致なら fresh", () => {
    const snap = makeWeather({
      fetchedAt: new Date(Date.now() - 1 * HOUR_MS).toISOString(),
      dateISO: today,
    });
    expect(weatherIsStale(snap, today)).toBe(false);
  });

  it("3時間超なら対象日が一致していても stale", () => {
    const snap = makeWeather({
      fetchedAt: new Date(Date.now() - 3 * HOUR_MS - 60_000).toISOString(),
      dateISO: today,
    });
    expect(weatherIsStale(snap, today)).toBe(true);
  });

  it("対象日と違う日付の予報は取得直後でも stale", () => {
    const snap = makeWeather({ fetchedAt: new Date().toISOString(), dateISO: "2026-07-25" });
    expect(weatherIsStale(snap, "2026-07-26")).toBe(true);
  });

  it("dateISO 無し（旧データ）は対象日が今日のときだけ有効", () => {
    const snap = makeWeather({ fetchedAt: new Date().toISOString(), dateISO: undefined });
    expect(weatherIsStale(snap, today)).toBe(false);
    const tomorrow = toDateISO(new Date(Date.now() + 24 * HOUR_MS));
    expect(weatherIsStale(snap, tomorrow)).toBe(true);
  });
});
