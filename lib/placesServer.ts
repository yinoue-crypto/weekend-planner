import type { Place } from "./types";
import { normalizeFoodCategories } from "./types";
import osmData from "@/data/seed-places-osm.json";

// サーバ専用: 大容量の OSM シードはここでのみ import する。
// クライアントには /api/places/nearby が近傍ぶんだけを返す。

const osmSeed = (osmData as Place[]).map((place) =>
  place.foodCategories?.length
    ? { ...place, foodCategories: normalizeFoodCategories(place.foodCategories) }
    : place,
);

export function getBundledOsmPlaces(): Place[] {
  return osmSeed;
}
