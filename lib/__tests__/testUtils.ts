import type {
  HomeBase,
  Place,
  ScoredPlace,
  SessionChoices,
  VisitRecord,
  WeatherSnapshot,
} from "@/lib/types";

/** テスト用拠点（名古屋駅近辺） */
export const HOME: HomeBase = { label: "自宅", lat: 35.17, lng: 136.88 };

/** 最小構成の Place。デフォルトは拠点と同座標（移動0分）の半日/終日OKスポット */
export function makePlace(over: Partial<Place> & { id: string }): Place {
  return {
    name: over.id,
    area: "テスト区",
    lat: HOME.lat,
    lng: HOME.lng,
    tags: [],
    moods: ["nature"],
    duration: ["half", "full"],
    budget: "low",
    transport: ["car", "train", "walk"],
    description: "テスト用スポット",
    source: "seed",
    ...over,
  };
}

export function makeChoices(over: Partial<SessionChoices> = {}): SessionChoices {
  const duration = over.duration ?? "half";
  return {
    family: { members: [{ ageGroup: "adult" }] },
    moods: ["nature"],
    foodCategories: [],
    duration,
    // duration に対応する時間窓（half=10-15時 / full=10-18時）
    timeWindow:
      over.timeWindow ??
      (duration === "full"
        ? { startTime: "10:00", endTime: "18:00" }
        : { startTime: "10:00", endTime: "15:00" }),
    budget: "medium",
    transport: "car",
    travelTimeRange: { minMinutes: 0, maxMinutes: 120 },
    preferIndoor: false,
    destination: null,
    ...over,
  };
}

export function makeWeather(over: Partial<WeatherSnapshot> = {}): WeatherSnapshot {
  return {
    condition: "clear",
    temperatureC: 25,
    precipitationProbability: 10,
    description: "晴れ",
    fetchedAt: new Date().toISOString(),
    ...over,
  };
}

export function makeVisit(
  placeId: string,
  visitedAt: string = new Date().toISOString(),
): VisitRecord {
  return {
    placeId,
    placeName: placeId,
    placeArea: "テスト区",
    lat: HOME.lat,
    lng: HOME.lng,
    visitedAt,
  };
}

export function scoredOf(place: Place, score = 0): ScoredPlace {
  return { place, score, reasons: [] };
}
