import { describe, expect, it } from "vitest";
import { flattenPools, poolOf, rankCandidatePools } from "@/lib/scoring";
import { HOME, makeChoices, makePlace, makeVisit, makeWeather } from "./testUtils";

const NO_OPTS = { jitter: false } as const;

function rank(
  places: Parameters<typeof rankCandidatePools>[0],
  choices = makeChoices(),
  weather: Parameters<typeof rankCandidatePools>[2] = null,
  visits: Parameters<typeof rankCandidatePools>[4] = [],
  favoriteIds = new Set<string>(),
  excludedIds = new Set<string>(),
  options: Parameters<typeof rankCandidatePools>[7] = NO_OPTS,
) {
  return rankCandidatePools(places, choices, weather, HOME, visits, favoriteIds, excludedIds, options);
}

describe("poolOf", () => {
  it("温泉タグは onsen、通常スポットは activities、飲食店は food に振り分ける", () => {
    const choices = makeChoices({ moods: ["nature"] });
    expect(poolOf(makePlace({ id: "spa", tags: ["onsen"] }), choices)).toBe("onsen");
    expect(poolOf(makePlace({ id: "park" }), choices)).toBe("activities");
    expect(
      poolOf(makePlace({ id: "ramen", moods: ["food"], foodCategories: ["ramen"] }), choices),
    ).toBe("food");
  });

  it("飲食店かつ温泉タグ持ちは food が優先される（現状実装の固定）", () => {
    const place = makePlace({
      id: "spa-restaurant",
      tags: ["onsen"],
      moods: ["food"],
      foodCategories: ["japanese"],
    });
    expect(poolOf(place, makeChoices({ moods: ["nature"] }))).toBe("food");
  });

  it("グルメ気分ではジャンル一致の飲食店のみ food、非一致は null（提案対象外）", () => {
    const gourmet = makeChoices({ moods: ["food"], foodCategories: ["ramen"] });
    const ramen = makePlace({ id: "ramen", moods: ["food"], foodCategories: ["ramen"] });
    const sushi = makePlace({ id: "sushi", moods: ["food"], foodCategories: ["sushi"] });
    // moods が food 単独で foodCategories 無しの店はジャンル照合できず null
    const foodMoodOnly = makePlace({ id: "food-mood-only", moods: ["food"] });
    expect(poolOf(ramen, gourmet)).toBe("food");
    expect(poolOf(sushi, gourmet)).toBeNull();
    expect(poolOf(foodMoodOnly, gourmet)).toBeNull();
  });
});

describe("rankCandidatePools", () => {
  it("非グルメ気分でも全飲食店が food プールに入る（ランチ枠用）", () => {
    const ramen = makePlace({ id: "ramen", moods: ["food"], foodCategories: ["ramen"] });
    const sushi = makePlace({ id: "sushi", moods: ["food"], foodCategories: ["sushi"] });
    const park = makePlace({ id: "park" });
    const pools = rank([ramen, sushi, park], makeChoices({ moods: ["nature"] }));
    expect(pools.food.map((s) => s.place.id).sort()).toEqual(["ramen", "sushi"]);
    expect(pools.activities.map((s) => s.place.id)).toEqual(["park"]);
    expect(pools.onsen).toEqual([]);
  });

  it("グルメ気分では選択ジャンル一致の飲食店だけが残る", () => {
    const ramen = makePlace({ id: "ramen", moods: ["food"], foodCategories: ["ramen"] });
    const sushi = makePlace({ id: "sushi", moods: ["food"], foodCategories: ["sushi"] });
    const pools = rank([ramen, sushi], makeChoices({ moods: ["food"], foodCategories: ["ramen"] }));
    expect(pools.food.map((s) => s.place.id)).toEqual(["ramen"]);
    expect(flattenPools(pools).map((s) => s.place.id)).not.toContain("sushi");
  });

  it("訪問済・除外スポットは全プールから除外される", () => {
    const park = makePlace({ id: "park" });
    const other = makePlace({ id: "other" });
    const spa = makePlace({ id: "spa", tags: ["onsen"] });
    const ramen = makePlace({ id: "ramen", moods: ["food"], foodCategories: ["ramen"] });
    const pools = rank(
      [park, other, spa, ramen],
      makeChoices(),
      null,
      [makeVisit("park"), makeVisit("ramen")],
      new Set(),
      new Set(["spa"]),
    );
    expect(pools.activities.map((s) => s.place.id)).toEqual(["other"]);
    expect(pools.food).toEqual([]);
    expect(pools.onsen).toEqual([]);
  });

  it("雨天時、屋内タグ無し activities は緩和段でのみ減点付きで復活する", () => {
    const indoor = makePlace({ id: "indoor", tags: ["indoor"] });
    const outdoor = makePlace({ id: "outdoor", tags: ["outdoor"] });
    const rain = makeWeather({ condition: "rain", precipitationProbability: 90 });
    const pools = rank([outdoor, indoor], makeChoices(), rain);

    // 屋内が通常段で先、屋外は weather 緩和段で後ろに減点付きで入る
    expect(pools.activities.map((s) => s.place.id)).toEqual(["indoor", "outdoor"]);
    const indoorScored = pools.activities[0]!;
    const outdoorScored = pools.activities[1]!;
    expect(outdoorScored.score).toBeLessThan(indoorScored.score);
    expect(outdoorScored.reasons).toContain("雨天時は注意（屋外）");
    expect(indoorScored.reasons).toContain("雨の日OK");
  });

  it("雨天でも飲食店は屋内前提として通常段で food プールに残る", () => {
    const ramen = makePlace({ id: "ramen", moods: ["food"], foodCategories: ["ramen"] });
    const rain = makeWeather({ condition: "rain", precipitationProbability: 90 });
    const pools = rank([ramen], makeChoices(), rain);
    expect(pools.food.map((s) => s.place.id)).toEqual(["ramen"]);
    expect(pools.food[0]!.reasons).not.toContain("雨天時は注意（屋外）");
  });

  it("jitter: false なら同一入力で決定的（2回実行で完全一致）", () => {
    const places = [
      makePlace({ id: "a" }),
      makePlace({ id: "b", moods: ["culture"] }),
      makePlace({ id: "c", tags: ["indoor"] }),
      makePlace({ id: "ramen", moods: ["food"], foodCategories: ["ramen"] }),
      makePlace({ id: "spa", tags: ["onsen"] }),
    ];
    const run1 = rank(places, makeChoices(), makeWeather());
    const run2 = rank(places, makeChoices(), makeWeather());
    expect(run1).toEqual(run2);
  });

  it("avoidIds 指定でそのIDのスコアが8下がる", () => {
    const a = makePlace({ id: "a" });
    const b = makePlace({ id: "b" });
    const base = rank([a, b]);
    const avoided = rank([a, b], makeChoices(), null, [], new Set(), new Set(), {
      jitter: false,
      avoidIds: new Set(["a"]),
    });
    const baseA = base.activities.find((s) => s.place.id === "a")!.score;
    const avoidA = avoided.activities.find((s) => s.place.id === "a")!.score;
    expect(avoidA).toBe(baseA - 8);
  });

  it("温泉気分なら温泉スポットに加点され onsen プールに入る", () => {
    const spa = makePlace({ id: "spa", tags: ["onsen"], moods: ["relax"] });
    const pools = rank([spa], makeChoices({ moods: ["onsen"] }));
    expect(pools.onsen.map((s) => s.place.id)).toEqual(["spa"]);
    expect(pools.onsen[0]!.reasons).toContain("温泉・スーパー銭湯");
  });

  it("気分一致スポットが上位、お気に入りは加点される", () => {
    const nature = makePlace({ id: "nature", moods: ["nature"] });
    const culture = makePlace({ id: "culture", moods: ["culture"] });
    const pools = rank([culture, nature], makeChoices({ moods: ["nature"] }));
    expect(pools.activities[0]!.place.id).toBe("nature");

    const favPools = rank(
      [culture, nature],
      makeChoices({ moods: ["nature"] }),
      null,
      [],
      new Set(["culture"]),
    );
    const favCulture = favPools.activities.find((s) => s.place.id === "culture")!;
    const baseCulture = pools.activities.find((s) => s.place.id === "culture")!;
    expect(favCulture.score).toBe(baseCulture.score + 4);
    expect(favCulture.reasons).toContain("お気に入り");
  });
});
