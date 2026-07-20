import { describe, expect, it } from "vitest";
import {
  normalizeFoodCategories,
  normalizeTravelTimeRange,
  resolveTargetDate,
  toDateISO,
} from "@/lib/types";

describe("normalizeTravelTimeRange", () => {
  it("未指定・両方欠損はフィルタなし相当の 0〜120 分", () => {
    expect(normalizeTravelTimeRange(undefined)).toEqual({ minMinutes: 0, maxMinutes: 120 });
    expect(normalizeTravelTimeRange({})).toEqual({ minMinutes: 0, maxMinutes: 120 });
  });

  it("境界外はクランプされる（負→0、120超→120）", () => {
    expect(normalizeTravelTimeRange({ minMinutes: -10, maxMinutes: 500 })).toEqual({
      minMinutes: 0,
      maxMinutes: 120,
    });
  });

  it("min > max は入れ替える", () => {
    expect(normalizeTravelTimeRange({ minMinutes: 90, maxMinutes: 30 })).toEqual({
      minMinutes: 30,
      maxMinutes: 90,
    });
  });

  it("5分刻みにスナップされる", () => {
    expect(normalizeTravelTimeRange({ minMinutes: 12, maxMinutes: 33 })).toEqual({
      minMinutes: 10,
      maxMinutes: 35,
    });
  });

  it("片方だけ指定なら残りは限界値で補完される", () => {
    expect(normalizeTravelTimeRange({ minMinutes: 30 })).toEqual({
      minMinutes: 30,
      maxMinutes: 120,
    });
    expect(normalizeTravelTimeRange({ maxMinutes: 45 })).toEqual({
      minMinutes: 0,
      maxMinutes: 45,
    });
  });
});

describe("normalizeFoodCategories", () => {
  it("未指定・空は空配列", () => {
    expect(normalizeFoodCategories(undefined)).toEqual([]);
    expect(normalizeFoodCategories([])).toEqual([]);
  });

  it("旧名古屋カテゴリを全国標準へマイグレーションする", () => {
    expect(normalizeFoodCategories(["miso-katsu"])).toEqual(["tonkatsu"]);
    expect(normalizeFoodCategories(["hitsumabushi"])).toEqual(["seafood"]);
    expect(normalizeFoodCategories(["nagoya-meshi"])).toEqual(["japanese"]);
  });

  it("不正カテゴリは落とし、マイグレーション後の重複は除去する", () => {
    expect(normalizeFoodCategories(["ramen", "unknown-genre", "ramen"])).toEqual(["ramen"]);
    // tonkatsu + miso-katsu(→tonkatsu) は1つにまとまる
    expect(normalizeFoodCategories(["tonkatsu", "miso-katsu", "sushi"])).toEqual([
      "tonkatsu",
      "sushi",
    ]);
  });
});

describe("resolveTargetDate", () => {
  it("YYYY-MM-DD 形式ならそのまま返す", () => {
    expect(resolveTargetDate({ targetDate: "2026-08-01" })).toBe("2026-08-01");
  });

  it("未指定・形式不正は今日を返す", () => {
    const today = toDateISO(new Date());
    expect(resolveTargetDate({})).toBe(today);
    expect(resolveTargetDate({ targetDate: "2026/08/01" })).toBe(today);
    expect(resolveTargetDate({ targetDate: "not-a-date" })).toBe(today);
  });
});
