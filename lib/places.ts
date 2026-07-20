import type { Place } from "./types";
import { normalizeFoodCategories } from "./types";
import seedNagoya from "@/data/seed-places-nagoya.json";
import seedKansaiTokai from "@/data/seed-places-kansai-tokai.json";
import catalogStats from "@/data/catalog-stats.json";

// 注意: このモジュールはクライアントバンドルに含まれる。
// 大容量の seed-places-osm.json は絶対に import しない（サーバ側 placesServer.ts のみ）。
// 件数表示はビルド時生成の data/catalog-stats.json を使う。

const curatedNagoya = (seedNagoya as Place[]).map(normalizePlaceFood);
const curatedKansaiTokai = (seedKansaiTokai as Place[]).map(normalizePlaceFood);
const curatedSeed = mergePlacesById([...curatedNagoya, ...curatedKansaiTokai]);

function normalizePlaceFood(place: Place): Place {
  if (!place.foodCategories?.length) return place;
  return {
    ...place,
    foodCategories: normalizeFoodCategories(place.foodCategories),
  };
}

export function mergePlacesById(places: Place[]): Place[] {
  const ids = new Set<string>();
  const result: Place[] = [];
  for (const p of places) {
    if (ids.has(p.id)) continue;
    ids.add(p.id);
    result.push(p);
  }
  return result;
}

/** 手入れシード（東海・関西の厳選スポット） */
export function getCuratedSeedPlaces(): Place[] {
  return curatedSeed;
}

export function getPlaceCatalogStats(): {
  total: number;
  curated: number;
  osm: number;
} {
  const stats = catalogStats as { total?: number; curated?: number; osm?: number };
  return {
    total: stats.total ?? curatedSeed.length,
    curated: stats.curated ?? curatedSeed.length,
    osm: stats.osm ?? 0,
  };
}

/**
 * 表示用カタログのマージ（id 重複は先勝ち）。
 * apiPlaces は /api/places/nearby の返却分
 * （バンドルOSMシードの近傍ぶん + ライブOSM + Places補強）。
 */
export function mergePlaceCatalog(input: {
  favorites?: Place[];
  apiPlaces?: Place[];
}): Place[] {
  const favorites = input.favorites ?? [];
  const apiPlaces = input.apiPlaces ?? [];
  return mergePlacesById([...favorites, ...curatedSeed, ...apiPlaces]);
}
