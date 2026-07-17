import type { Transport } from "./types";

const SPEED_KMH: Record<Transport, number> = {
  car: 35,
  train: 25,
  walk: 4,
};

/** 移動時間（分）から探索半径（km）。バッファ込み・上限あり */
export function radiusKmFromTravel(
  maxMinutes: number,
  transport: Transport,
): number {
  const minutes = Number.isFinite(maxMinutes) ? Math.max(0, maxMinutes) : 60;
  const speed = SPEED_KMH[transport];
  const km = (minutes / 60) * speed * 1.2;
  return Math.min(Math.max(km, 4), 55);
}

export function radiusMetersFromTravel(
  maxMinutes: number,
  transport: Transport,
): number {
  return Math.round(radiusKmFromTravel(maxMinutes, transport) * 1000);
}

/** キャッシュ用に座標を粗く丸める（約1km） */
export function geoCacheKey(
  lat: number,
  lng: number,
  radiusKm: number,
  includeFood: boolean,
): string {
  const la = lat.toFixed(2);
  const ln = lng.toFixed(2);
  const r = Math.round(radiusKm);
  return `live-osm:${la}:${ln}:r${r}:f${includeFood ? 1 : 0}`;
}
