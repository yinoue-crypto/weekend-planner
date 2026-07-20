/**
 * 拠点まわりのライブ Overpass 取得（全国対応）
 */
import {
  buildAroundOverpassQueries,
  dedupePlaces,
  mapOsmElementToPlace,
  type OsmElement,
} from "./osmMapping";
import { distanceKm } from "./distance";
import type { Place } from "./types";

const OVERPASS_ENDPOINTS = [
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass-api.de/api/interpreter",
];

/** 非food枠の上限（距離昇順で確保） */
const MAX_LIVE_NONFOOD = 70;
/** food枠の上限（末尾切り落としで全滅しないよう独立に確保） */
const MAX_LIVE_FOOD = 20;

/**
 * リトライ・タイムアウトの総予算。呼び出し元ルートの maxDuration(60s) 内に
 * マッピング・キャッシュ書込の余裕を残して収める。
 */
const TOTAL_TIMEOUT_MS = 55_000;
/** 1試行あたりのタイムアウト */
const ATTEMPT_TIMEOUT_MS = 12_000;
/** 残り時間がこれを切ったら新規試行しない */
const MIN_REMAINING_MS = 3_000;

async function fetchOverpass(
  query: string,
  deadlineAt: number,
): Promise<OsmElement[]> {
  const headers = {
    "Content-Type": "application/x-www-form-urlencoded",
    "User-Agent":
      "WeekendPlanner/1.1 (live-nearby; +https://github.com/yinoue-crypto/weekend-planner)",
  };
  const body = new URLSearchParams({ data: query }).toString();
  let lastError: unknown;

  // 各エンドポイント1試行ずつ。総予算(deadlineAt)を超える試行はしない。
  for (const url of OVERPASS_ENDPOINTS) {
    const remaining = deadlineAt - Date.now();
    if (remaining < MIN_REMAINING_MS) break;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers,
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(Math.min(ATTEMPT_TIMEOUT_MS, remaining)),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as { elements?: OsmElement[] };
      return json.elements ?? [];
    } catch (err) {
      lastError = err;
      if (deadlineAt - Date.now() > MIN_REMAINING_MS + 300) {
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Overpass の取得に失敗しました");
}

/**
 * 距離昇順に並べたうえで food / 非food を独立の枠で確保して結合する。
 * （旧実装の「結合後に末尾切り落とし」では飲食が全滅していた）
 */
function selectByDistance(
  places: Place[],
  origin: { lat: number; lng: number },
): Place[] {
  const decorated = places
    .map((p) => ({ p, d: distanceKm(origin, p) }))
    .sort((a, b) => a.d - b.d);

  const food: typeof decorated = [];
  const other: typeof decorated = [];
  for (const row of decorated) {
    if (row.p.foodCategories?.length) {
      if (food.length < MAX_LIVE_FOOD) food.push(row);
    } else if (other.length < MAX_LIVE_NONFOOD) {
      other.push(row);
    }
  }

  return [...other, ...food].sort((a, b) => a.d - b.d).map((row) => row.p);
}

export type LiveOsmResult = {
  places: Place[];
  radiusKm: number;
  rawCount: number;
};

/**
 * 拠点から半径内の OSM スポットを取得して Place に変換する。
 * 一部バッチが失敗しても取得済み分で続行する（全滅時のみ throw）。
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

  const deadlineAt = Date.now() + TOTAL_TIMEOUT_MS;
  const elements: OsmElement[] = [];
  let okBatches = 0;
  let lastError: unknown;

  for (let i = 0; i < queries.length; i += 1) {
    if (deadlineAt - Date.now() < MIN_REMAINING_MS) break;
    try {
      const batch = await fetchOverpass(queries[i]!, deadlineAt);
      elements.push(...batch);
      okBatches += 1;
    } catch (err) {
      // 部分結果許容: このバッチは諦めて次へ
      lastError = err;
    }
    if (i < queries.length - 1 && deadlineAt - Date.now() > 1_000) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  if (okBatches === 0) {
    // 全滅はエラー（空成功として6hキャッシュされるのを防ぐ）
    throw lastError instanceof Error
      ? lastError
      : new Error("Overpass の取得に失敗しました");
  }

  const mapped: Place[] = [];
  for (const el of elements) {
    const place = mapOsmElementToPlace(el);
    if (place) mapped.push(place);
  }

  const deduped = dedupePlaces(mapped);
  const selected = selectByDistance(deduped, { lat: input.lat, lng: input.lng });

  return {
    places: selected,
    radiusKm,
    rawCount: elements.length,
  };
}
