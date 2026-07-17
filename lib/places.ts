import type { Place } from "./types";
import seedNagoya from "@/data/seed-places-nagoya.json";
import seedKansaiTokai from "@/data/seed-places-kansai-tokai.json";
import osmData from "@/data/seed-places-osm.json";

const curatedNagoya = seedNagoya as Place[];
const curatedKansaiTokai = seedKansaiTokai as Place[];
const curatedSeed = mergePlacesById([...curatedNagoya, ...curatedKansaiTokai]);
const osmSeed = osmData as Place[];

function mergePlacesById(places: Place[]): Place[] {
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

/** 手入れ + OSM 取り込み（id 重複時は手入れ優先） */
export function getSeedPlaces(): Place[] {
  return mergePlacesById([...curatedSeed, ...osmSeed]);
}

const allSeedPlaces = mergePlacesById([...curatedSeed, ...osmSeed]);

export function getPlaceCatalogStats(): {
  total: number;
  curated: number;
  osm: number;
  curatedNagoya: number;
  curatedKansaiTokai: number;
} {
  return {
    total: allSeedPlaces.length,
    curated: curatedSeed.length,
    osm: osmSeed.length,
    curatedNagoya: curatedNagoya.length,
    curatedKansaiTokai: curatedKansaiTokai.length,
  };
}

export function findPlaceById(id: string, extras: Place[] = []): Place | undefined {
  return [...extras, ...allSeedPlaces].find((p) => p.id === id);
}

export function getAllPlaces(extras: Place[] = []): Place[] {
  const ids = new Set<string>();
  const result: Place[] = [];
  for (const p of [...extras, ...allSeedPlaces]) {
    if (ids.has(p.id)) continue;
    ids.add(p.id);
    result.push(p);
  }
  return result;
}
