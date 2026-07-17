/**
 * 拠点まわりのライブ Overpass 取得（全国対応）
 */
import {
  buildAroundOverpassQueries,
  dedupePlaces,
  mapOsmElementToPlace,
  type OsmElement,
} from "./osmMapping";
import type { Place } from "./types";

const OVERPASS_ENDPOINTS = [
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];

const MAX_LIVE_PLACES = 90;
const MAX_LIVE_FOOD = 28;

async function fetchOverpass(query: string): Promise<OsmElement[]> {
  const headers = {
    "Content-Type": "application/x-www-form-urlencoded",
    "User-Agent":
      "WeekendPlanner/1.1 (live-nearby; +https://github.com/yinoue-crypto/weekend-planner)",
  };
  const body = new URLSearchParams({ data: query }).toString();
  let lastError: unknown;

  for (const url of OVERPASS_ENDPOINTS) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetch(url, {
          method: "POST",
          headers,
          body,
          cache: "no-store",
          signal: AbortSignal.timeout(28_000),
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = (await res.json()) as { elements?: OsmElement[] };
        return json.elements ?? [];
      } catch (err) {
        lastError = err;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Overpass の取得に失敗しました");
}

function capFoodPlaces(places: Place[], maxFood: number): Place[] {
  const food: Place[] = [];
  const other: Place[] = [];
  for (const p of places) {
    if (p.foodCategories?.length) food.push(p);
    else other.push(p);
  }
  return [...other, ...food.slice(0, maxFood)];
}

export type LiveOsmResult = {
  places: Place[];
  radiusKm: number;
  rawCount: number;
};

/**
 * 拠点から半径内の OSM スポットを取得して Place に変換する。
 */
export async function fetchLiveOsmNearby(input: {
  lat: number;
  lng: number;
  radiusKm: number;
  includeFood: boolean;
}): Promise<LiveOsmResult> {
  const radiusKm = Math.min(Math.max(input.radiusKm, 3), 55);
  const radiusM = Math.round(radiusKm * 1000);
  const queries = buildAroundOverpassQueries(
    input.lat,
    input.lng,
    radiusM,
    input.includeFood,
  );

  const elements: OsmElement[] = [];
  for (let i = 0; i < queries.length; i += 1) {
    const batch = await fetchOverpass(queries[i]!);
    elements.push(...batch);
    if (i < queries.length - 1) {
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  const mapped: Place[] = [];
  for (const el of elements) {
    const place = mapOsmElementToPlace(el);
    if (place) mapped.push(place);
  }

  const deduped = dedupePlaces(mapped);
  const capped = capFoodPlaces(deduped, MAX_LIVE_FOOD).slice(0, MAX_LIVE_PLACES);

  return {
    places: capped,
    radiusKm,
    rawCount: elements.length,
  };
}
