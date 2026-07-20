import { distanceKm, estimateTravelMinutes, formatTravelMinutes } from "./distance";
import { isFoodVenue, placeMatchesFoodCategories, sessionWantsFood } from "./food";
import { isOnsenPlace, sessionWantsOnsen } from "./onsen";
import { getUniqueVisits } from "./visits";
import { FOOD_CATEGORY_LABELS } from "./types";
import type {
  AgeGroup,
  CandidatePools,
  FamilyProfile,
  HomeBase,
  Place,
  ScoredPlace,
  SessionChoices,
  VisitRecord,
  WeatherSnapshot,
} from "./types";
import { MAX_SUGGESTION_RESULTS, TRAVEL_TIME_LIMITS } from "./types";

const AGE_ORDER: AgeGroup[] = ["baby", "toddler", "elementary", "teen", "adult"];

type RelaxedCriterion = "travelTime" | "budget" | "duration" | "transport" | "weather";

/**
 * 段階的な条件緩和。前の段で枠が埋まらないときだけ次の段に進む。
 * 最後の2段は天候・屋内希望も緩和し、雨の日に候補ゼロで空振りしないようにする。
 */
const RELAX_TIERS: ReadonlySet<RelaxedCriterion>[] = [
  new Set(),
  new Set(["travelTime"]),
  new Set(["budget"]),
  new Set(["duration"]),
  new Set(["travelTime", "budget"]),
  new Set(["travelTime", "duration"]),
  new Set(["budget", "duration"]),
  new Set(["travelTime", "budget", "duration"]),
  new Set(["travelTime", "budget", "duration", "transport"]),
  new Set(["weather", "travelTime", "budget"]),
  new Set(["weather", "travelTime", "budget", "duration", "transport"]),
];

function ageIndex(age: AgeGroup): number {
  return AGE_ORDER.indexOf(age);
}

function youngestAge(family: FamilyProfile): AgeGroup {
  if (family.members.length === 0) return "adult";
  return family.members.reduce<AgeGroup>((min, m) => {
    return ageIndex(m.ageGroup) < ageIndex(min) ? m.ageGroup : min;
  }, "adult");
}

function hasBaby(family: FamilyProfile): boolean {
  return family.members.some((m) => m.ageGroup === "baby" || m.ageGroup === "toddler");
}

const BUDGET_RANK: Record<Place["budget"], number> = {
  free: 0,
  low: 1,
  medium: 2,
  high: 3,
};

export type PoolKind = "activities" | "food" | "onsen";

/**
 * スポットの所属プールを決める。
 * - 飲食店 → food（グルメ気分ならジャンル一致のみ。非グルメでもランチ枠用に全飲食店を保持）
 * - 温泉 → onsen
 * - それ以外 → activities
 */
export function poolOf(place: Place, choices: SessionChoices): PoolKind | null {
  if (isFoodVenue(place)) {
    if (sessionWantsFood(choices)) {
      return placeMatchesFoodCategories(place, choices.foodCategories) ? "food" : null;
    }
    return "food";
  }
  if (isOnsenPlace(place)) return "onsen";
  return "activities";
}

function passesHardFilter(
  place: Place,
  kind: PoolKind,
  choices: SessionChoices,
  weather: WeatherSnapshot | null,
  home: HomeBase,
  relax: ReadonlySet<RelaxedCriterion>,
): boolean {
  if (!relax.has("duration")) {
    if (kind === "activities" && !place.duration.includes(choices.duration)) return false;
  } else if (place.duration.length === 0) {
    return false;
  }

  const maxBudgetRank = relax.has("budget")
    ? BUDGET_RANK[choices.budget] + 1
    : BUDGET_RANK[choices.budget];
  if (BUDGET_RANK[place.budget] > maxBudgetRank) return false;

  if (!relax.has("transport")) {
    if (!place.transport.includes(choices.transport)) return false;
  }

  const travelMinutes = estimateTravelMinutes(
    distanceKm(home, place),
    choices.transport,
  );
  const { minMinutes, maxMinutes } = choices.travelTimeRange;
  if (!relax.has("travelTime")) {
    if (travelMinutes < minMinutes || travelMinutes > maxMinutes) return false;
  } else {
    // 緩和するのは上限のみ。「30分以上先へ行きたい」という下限指定は常に守る
    if (travelMinutes < minMinutes || travelMinutes > TRAVEL_TIME_LIMITS.max) {
      return false;
    }
  }

  const youngest = youngestAge(choices.family);
  if (place.ageMin && ageIndex(youngest) < ageIndex(place.ageMin)) return false;

  // 飲食店は屋内前提として天候・屋内希望のハードフィルタを掛けない
  if (kind !== "food" && !relax.has("weather")) {
    if (
      weather &&
      (weather.condition === "rain" || weather.condition === "snow") &&
      !place.tags.includes("indoor") &&
      !place.tags.includes("rainy-day")
    ) {
      return false;
    }
    if (
      choices.preferIndoor &&
      !place.tags.includes("indoor") &&
      !place.tags.includes("rainy-day")
    ) {
      return false;
    }
  }

  return true;
}

function scorePlace(
  place: Place,
  choices: SessionChoices,
  weather: WeatherSnapshot | null,
  home: HomeBase,
  favoriteIds: Set<string>,
): ScoredPlace {
  let score = 0;
  const reasons: string[] = [];

  const moodMatches = place.moods.filter((m) => choices.moods.includes(m));
  if (moodMatches.length > 0) {
    score += moodMatches.length * 3;
    reasons.push(`気分にぴったり (${moodMatches.length}つ一致)`);
  }

  if (sessionWantsFood(choices) && place.foodCategories) {
    const foodMatches = place.foodCategories.filter((c) =>
      choices.foodCategories.includes(c),
    );
    if (foodMatches.length > 0) {
      score += foodMatches.length * 4;
      const labels = foodMatches.map((c) => FOOD_CATEGORY_LABELS[c]).slice(0, 2);
      reasons.push(`食べたいジャンル: ${labels.join("・")}`);
    }
  }

  if (sessionWantsOnsen(choices) && isOnsenPlace(place)) {
    score += 5;
    reasons.push("温泉・スーパー銭湯");
  }

  if (weather) {
    if (
      (weather.condition === "rain" || weather.condition === "snow") &&
      (place.tags.includes("indoor") || place.tags.includes("rainy-day"))
    ) {
      score += 5;
      reasons.push("雨の日OK");
    }
    if (weather.condition === "clear" && place.tags.includes("outdoor")) {
      score += 3;
      reasons.push("晴れ日に気持ちいい屋外");
    }
  }

  if (hasBaby(choices.family)) {
    if (place.tags.includes("stroller-ok")) {
      score += 4;
      reasons.push("ベビーカーOK");
    }
    if (place.tags.includes("kids-ok")) {
      score += 2;
    }
  }

  const km = distanceKm(home, place);
  const travelMinutes = estimateTravelMinutes(km, choices.transport);
  if (travelMinutes <= 20) {
    score += 2;
    reasons.push(`${home.label}から${formatTravelMinutes(travelMinutes)}`);
  } else if (travelMinutes <= 45) {
    score += 1;
  } else if (travelMinutes > 90) {
    score -= 2;
  }

  if (place.budget === "free" && choices.budget !== "high") {
    score += 1;
    reasons.push("入場無料");
  }

  if (favoriteIds.has(place.id)) {
    score += 4;
    reasons.push("お気に入り");
  }

  if (place.source === "osm") {
    score -= 2;
  }

  if (typeof place.rating === "number") {
    if (place.rating >= 4.3) {
      score += 2;
      reasons.push(`評価★${place.rating.toFixed(1)}`);
    } else if (place.rating >= 4.0) {
      score += 1;
    } else if (place.rating < 3.3) {
      score -= 2;
    }
  }

  return { place, score, reasons };
}

function applyRelaxAdjustments(
  scored: ScoredPlace,
  kind: PoolKind,
  choices: SessionChoices,
  weather: WeatherSnapshot | null,
  home: HomeBase,
  relax: ReadonlySet<RelaxedCriterion>,
): void {
  if (relax.size === 0) return;

  const travelMinutes = estimateTravelMinutes(
    distanceKm(home, scored.place),
    choices.transport,
  );
  const { maxMinutes } = choices.travelTimeRange;

  if (relax.has("travelTime") && travelMinutes > maxMinutes) {
    scored.score -= 3;
    scored.reasons.push(`移動は${formatTravelMinutes(travelMinutes)}（希望より長め）`);
  }

  if (
    relax.has("budget") &&
    BUDGET_RANK[scored.place.budget] > BUDGET_RANK[choices.budget]
  ) {
    scored.score -= 4;
    scored.reasons.push("予算はやや上");
  }

  if (
    relax.has("duration") &&
    kind === "activities" &&
    !scored.place.duration.includes(choices.duration)
  ) {
    scored.score -= 5;
    scored.reasons.push("1日かけて楽しむ向け");
  }

  if (
    relax.has("transport") &&
    !scored.place.transport.includes(choices.transport)
  ) {
    scored.score -= 4;
    const alt = scored.place.transport.includes("train")
      ? "電車"
      : scored.place.transport.includes("walk")
        ? "徒歩"
        : "車";
    scored.reasons.push(`${alt}向け`);
  }

  if (relax.has("weather") && kind !== "food") {
    const indoorish =
      scored.place.tags.includes("indoor") || scored.place.tags.includes("rainy-day");
    if (!indoorish) {
      const rainy =
        weather && (weather.condition === "rain" || weather.condition === "snow");
      scored.score -= 6;
      scored.reasons.push(rainy ? "雨天時は注意（屋外）" : "屋外中心");
    }
  }
}

const POOL_LIMITS: Record<PoolKind, number> = {
  activities: MAX_SUGGESTION_RESULTS,
  food: 20,
  onsen: 10,
};

export type RankOptions = {
  jitter?: boolean;
  /** 「別のプラン」用: このIDのスコアを下げて構成が変わりやすくする */
  avoidIds?: Set<string>;
};

/**
 * 候補全体を activities / food / onsen の3プールに分けてランキングする。
 * 各プール内で条件緩和を段階適用し、同一段では全通過候補をスコア順で採用する
 * （シード配列順に依存しない）。ジッターは要素ごとに1回だけ抽選する。
 */
export function rankCandidatePools(
  places: Place[],
  choices: SessionChoices,
  weather: WeatherSnapshot | null,
  home: HomeBase,
  visits: VisitRecord[],
  favoriteIds: Set<string>,
  excludedIds: Set<string> = new Set(),
  options: RankOptions = {},
): CandidatePools {
  const { jitter = true, avoidIds } = options;
  const visitedIds = new Set(getUniqueVisits(visits).map((v) => v.placeId));

  const byPool: Record<PoolKind, Place[]> = { activities: [], food: [], onsen: [] };
  for (const place of places) {
    if (visitedIds.has(place.id) || excludedIds.has(place.id)) continue;
    const kind = poolOf(place, choices);
    if (!kind) continue;
    byPool[kind].push(place);
  }

  const pools = {} as CandidatePools;
  for (const kind of ["activities", "food", "onsen"] as PoolKind[]) {
    const limit = POOL_LIMITS[kind];
    const seen = new Set<string>();
    const picked: { tier: number; scored: ScoredPlace; jitter: number }[] = [];

    for (let tier = 0; tier < RELAX_TIERS.length; tier += 1) {
      if (picked.length >= limit) break;
      const relax = RELAX_TIERS[tier]!;

      const tierCandidates: { scored: ScoredPlace; jitter: number }[] = [];
      for (const place of byPool[kind]) {
        if (seen.has(place.id)) continue;
        if (!passesHardFilter(place, kind, choices, weather, home, relax)) continue;
        const scored = scorePlace(place, choices, weather, home, favoriteIds);
        applyRelaxAdjustments(scored, kind, choices, weather, home, relax);
        if (avoidIds?.has(place.id)) {
          scored.score -= 8;
        }
        tierCandidates.push({
          scored,
          jitter: jitter ? Math.random() * 2.5 : 0,
        });
      }

      tierCandidates.sort(
        (a, b) => b.scored.score + b.jitter - (a.scored.score + a.jitter),
      );
      for (const c of tierCandidates) {
        if (picked.length >= limit) break;
        picked.push({ tier, scored: c.scored, jitter: c.jitter });
        seen.add(c.scored.place.id);
      }
    }

    pools[kind] = picked.map((p) => p.scored);
  }

  return pools;
}

/** プールを表示用にひとまとめ（差し替え候補一覧など） */
export function flattenPools(pools: CandidatePools): ScoredPlace[] {
  const seen = new Set<string>();
  const out: ScoredPlace[] = [];
  for (const s of [...pools.activities, ...pools.food, ...pools.onsen]) {
    if (seen.has(s.place.id)) continue;
    seen.add(s.place.id);
    out.push(s);
  }
  return out;
}
