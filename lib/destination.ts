import type { DestinationRegion, HomeBase } from "./types";

/**
 * スポット探索・スコアリングの中心座標。
 * 行き先未選択なら拠点、選択時はその地域。
 */
export function resolveSearchCenter(
  home: HomeBase,
  destination: DestinationRegion | null | undefined,
): HomeBase {
  if (!destination) return home;
  return {
    label: destination.label,
    lat: destination.lat,
    lng: destination.lng,
  };
}

export function hasDestination(
  destination: DestinationRegion | null | undefined,
): destination is DestinationRegion {
  return Boolean(destination?.id && destination.label);
}
