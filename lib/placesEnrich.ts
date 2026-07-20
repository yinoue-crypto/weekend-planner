/**
 * Google Places API (New) による上位候補の任意補強（サーバー専用）。
 * コスト抑制: 少件数・長期キャッシュ・日次上限・写真デフォルトOFF
 */
import {
  applyEnrichment,
  openStateFor,
  type PlaceEnrichment,
  type RegularPeriod,
} from "./placeEnrichment";
import { distanceKm } from "./distance";
import { isKvConfigured, kvGet, kvIncrEx, kvSetEx } from "./upstash";
import type { Place } from "./types";

export type { PlaceEnrichment, RegularPeriod };
export { applyEnrichment, openStateFor };

/** 1リクエストあたりの Text Search 上限（キャッシュヒットは含まない） */
const MAX_ENRICH_PER_REQUEST = 3;
/** 1リクエストで受け付ける対象件数（キャッシュヒットは課金なしで全件返す） */
const MAX_TARGETS_PER_REQUEST = 6;
/** 1日あたりの Text Search 新規呼び出し上限（グローバル） */
const DEFAULT_DAILY_BUDGET = 40;
const ENRICH_TTL_SECONDS = 60 * 60 * 24 * 30; // 30日
const DAILY_KEY_TTL = 60 * 60 * 36;
/**
 * キャッシュ世代。v2 は currentOpeningHours.openNow（瞬間値）を保存していたため、
 * v3 に切り替えて旧エントリを自然失効させる（regularPeriods を保存する世代）。
 */
const CACHE_PREFIX = "place-enrich:v3:";
/** searchText の返却座標が要求座標からこの距離を超えたら誤マッチとして破棄 */
const MAX_MATCH_DISTANCE_KM = 2;
/** キャッシュ肥大防止（通常は週7×分割でも十分収まる） */
const MAX_PERIODS = 28;

export function isPlacesEnrichConfigured(): boolean {
  return Boolean(getPlacesApiKey());
}

function getPlacesApiKey(): string | null {
  const key =
    process.env.GOOGLE_PLACES_API_KEY?.trim() ||
    process.env.GOOGLE_MAPS_API_KEY?.trim() ||
    "";
  return key || null;
}

function photosEnabled(): boolean {
  return process.env.PLACES_ENRICH_PHOTOS === "1";
}

function dailyBudget(): number {
  const n = Number(process.env.PLACES_DAILY_BUDGET || DEFAULT_DAILY_BUDGET);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_DAILY_BUDGET;
  return Math.min(Math.floor(n), 200);
}

function todayKey(): string {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `places-enrich:daily:${y}-${m}-${day}`;
}

/** KV 未設定・KV障害時のフォールバック（インスタンス単位のベストエフォート） */
let memoryDayKey = "";
let memoryDayCount = 0;

function memoryIncr(key: string): number {
  if (memoryDayKey !== key) {
    memoryDayKey = key;
    memoryDayCount = 0;
  }
  memoryDayCount += 1;
  return memoryDayCount;
}

/**
 * 予算1枠を原子的に消費する（Redis INCR ベース）。
 * ok=false なら Google 呼び出しをしてはならない（カウンタの超過分は実呼び出しが
 * 発生しないため無害）。
 */
async function tryConsumeBudget(
  budget: number,
): Promise<{ ok: boolean; used: number }> {
  const key = todayKey();
  if (isKvConfigured()) {
    const n = await kvIncrEx(key, DAILY_KEY_TTL);
    if (n >= 1) {
      return { ok: n <= budget, used: n };
    }
    // KV 障害時はメモリ方式へフォールバック
  }
  const m = memoryIncr(key);
  return { ok: m <= budget, used: m };
}

/** 表示用の現在使用数（課金なし・非厳密） */
async function peekDailyUsed(): Promise<number> {
  if (isKvConfigured()) {
    try {
      const raw = await kvGet(todayKey());
      const n = Number(raw);
      if (Number.isFinite(n) && n > 0) return n;
    } catch {
      // フォールスルーしてメモリ値を返す
    }
  }
  return memoryDayKey === todayKey() ? memoryDayCount : 0;
}

type SearchTextResponse = {
  places?: Array<{
    id?: string;
    rating?: number;
    userRatingCount?: number;
    googleMapsUri?: string;
    location?: { latitude?: number; longitude?: number };
    regularOpeningHours?: {
      periods?: Array<{
        open?: { day?: number; hour?: number; minute?: number };
        close?: { day?: number; hour?: number; minute?: number };
      }>;
    };
    photos?: Array<{ name?: string }>;
  }>;
};

function sanitizePeriods(
  raw:
    | Array<{
        open?: { day?: number; hour?: number; minute?: number };
        close?: { day?: number; hour?: number; minute?: number };
      }>
    | undefined,
): RegularPeriod[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const out: RegularPeriod[] = [];
  for (const p of raw.slice(0, MAX_PERIODS)) {
    const o = p?.open;
    if (
      !o ||
      typeof o.day !== "number" ||
      o.day < 0 ||
      o.day > 6 ||
      typeof o.hour !== "number" ||
      typeof o.minute !== "number"
    ) {
      continue;
    }
    const period: RegularPeriod = {
      open: { day: o.day, hour: o.hour, minute: o.minute },
    };
    const c = p?.close;
    if (
      c &&
      typeof c.day === "number" &&
      c.day >= 0 &&
      c.day <= 6 &&
      typeof c.hour === "number" &&
      typeof c.minute === "number"
    ) {
      period.close = { day: c.day, hour: c.hour, minute: c.minute };
    }
    out.push(period);
  }
  return out.length > 0 ? out : undefined;
}

async function readCache(placeId: string): Promise<PlaceEnrichment | null> {
  if (!isKvConfigured()) return null;
  try {
    const cached = await kvGet(`${CACHE_PREFIX}${placeId}`);
    if (!cached) return null;
    return JSON.parse(cached) as PlaceEnrichment;
  } catch {
    return null;
  }
}

async function writeCache(enrichment: PlaceEnrichment): Promise<void> {
  if (!isKvConfigured()) return;
  try {
    await kvSetEx(
      `${CACHE_PREFIX}${enrichment.placeId}`,
      JSON.stringify(enrichment),
      ENRICH_TTL_SECONDS,
    );
  } catch {
    // キャッシュ書込失敗は致命的ではない
  }
}

/** Google searchText を1件呼ぶ（呼び出し前に予算・クールダウンの消費が済んでいること） */
async function fetchOne(
  apiKey: string,
  place: Pick<Place, "id" | "name" | "lat" | "lng">,
): Promise<PlaceEnrichment> {
  const baseFields =
    "places.id,places.rating,places.userRatingCount,places.regularOpeningHours.periods,places.location,places.googleMapsUri";
  const fieldMask = photosEnabled() ? `${baseFields},places.photos` : baseFields;

  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": fieldMask,
    },
    body: JSON.stringify({
      textQuery: place.name.slice(0, 60),
      languageCode: "ja",
      maxResultCount: 1,
      locationBias: {
        circle: {
          center: { latitude: place.lat, longitude: place.lng },
          radius: 500,
        },
      },
    }),
    cache: "no-store",
    // ルートの maxDuration(30s) 内に最大3件が収まるように
    signal: AbortSignal.timeout(8_000),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Places API ${res.status}: ${body.slice(0, 160)}`);
  }

  const data = (await res.json()) as SearchTextResponse;
  const hit = data.places?.[0];
  if (!hit) {
    const empty: PlaceEnrichment = { placeId: place.id };
    await writeCache(empty);
    return empty;
  }

  // 誤マッチ検知: 返却座標が要求座標から離れすぎていたら rating 等を付けず破棄
  const hitLat = hit.location?.latitude;
  const hitLng = hit.location?.longitude;
  if (typeof hitLat === "number" && typeof hitLng === "number") {
    const km = distanceKm(
      { lat: place.lat, lng: place.lng },
      { lat: hitLat, lng: hitLng },
    );
    if (km > MAX_MATCH_DISTANCE_KM) {
      const empty: PlaceEnrichment = { placeId: place.id };
      await writeCache(empty);
      return empty;
    }
  }

  let photoUrl: string | undefined;
  if (photosEnabled()) {
    const photoName = hit.photos?.[0]?.name;
    if (photoName) {
      // キーをURLに載せない: メディアは別途プロキシしない限り省略推奨
      // コスト増を避けるためデフォルトOFF。ON時のみ付与。
      photoUrl = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=400&key=${apiKey}`;
    }
  }

  const enrichment: PlaceEnrichment = {
    placeId: place.id,
    rating: typeof hit.rating === "number" ? hit.rating : undefined,
    userRatingCount:
      typeof hit.userRatingCount === "number" ? hit.userRatingCount : undefined,
    regularPeriods: sanitizePeriods(hit.regularOpeningHours?.periods),
    googleMapsUri: hit.googleMapsUri,
    photoUrl,
  };

  await writeCache(enrichment);
  return enrichment;
}

export type EnrichPlacesResult = {
  enrichments: PlaceEnrichment[];
  usedPlaces: boolean;
  billedCalls: number;
  dailyUsed: number;
  dailyBudget: number;
  skippedByBudget?: boolean;
  error?: string;
};

export type EnrichPlacesOptions = {
  /**
   * 最初の課金呼び出し（Google API）の直前に一度だけ呼ばれる。
   * IPクールダウン等の「実呼び出し時のみ消費したい」処理に使う。
   */
  beforeFirstBilledCall?: () => Promise<void>;
};

export async function enrichPlaces(
  places: Array<Pick<Place, "id" | "name" | "lat" | "lng">>,
  options?: EnrichPlacesOptions,
): Promise<EnrichPlacesResult> {
  const apiKey = getPlacesApiKey();
  const budget = dailyBudget();

  if (!apiKey) {
    return {
      enrichments: [],
      usedPlaces: false,
      billedCalls: 0,
      dailyUsed: await peekDailyUsed(),
      dailyBudget: budget,
    };
  }

  // 対象は最大6件受け付け、キャッシュヒットは課金ゼロで全件返す。
  // 新規の Text Search だけを MAX_ENRICH_PER_REQUEST(3) に制限する
  // （旧実装は cap にキャッシュヒットも算入していて4件目以降が永久に補強されなかった）。
  const targets = places.slice(0, MAX_TARGETS_PER_REQUEST);
  const enrichments: PlaceEnrichment[] = [];
  let billedCalls = 0;
  let dailyUsed = 0;
  let skippedByBudget = false;
  let error: string | undefined;
  let consumedCooldown = false;
  let stopBilling = false;

  for (const p of targets) {
    // キャッシュヒットは課金・予算消費なし
    const cached = await readCache(p.id);
    if (cached) {
      enrichments.push(cached);
      continue;
    }

    // 新規呼び出しの上限・エラー後は、以降のキャッシュヒットだけ拾い続ける
    if (stopBilling || billedCalls >= MAX_ENRICH_PER_REQUEST) continue;

    // 予算1枠を原子的に消費（並行実行でも突破されない）
    const slot = await tryConsumeBudget(budget);
    dailyUsed = Math.max(dailyUsed, slot.used);
    if (!slot.ok) {
      skippedByBudget = true;
      stopBilling = true;
      continue;
    }

    try {
      if (!consumedCooldown && options?.beforeFirstBilledCall) {
        consumedCooldown = true;
        await options.beforeFirstBilledCall();
      }
      const row = await fetchOne(apiKey, p);
      billedCalls += 1;
      enrichments.push(row);
    } catch (e) {
      // 予算枠は消費済みのまま（保守的にカウント）
      error = e instanceof Error ? e.message : "Places 補強に失敗しました";
      stopBilling = true;
      continue;
    }

    // 連続呼び出しの間隔を空けてスパイクを抑える
    await new Promise((r) => setTimeout(r, 120));
  }

  if (dailyUsed === 0) {
    dailyUsed = await peekDailyUsed();
  }

  const result: EnrichPlacesResult = {
    enrichments,
    usedPlaces: true,
    billedCalls,
    dailyUsed,
    dailyBudget: budget,
  };
  if (skippedByBudget) {
    result.skippedByBudget = true;
    result.error = `本日の Places 上限（${budget}回）に達したため補強をスキップしました`;
  }
  if (error) result.error = error;
  return result;
}

export function enrichLimits() {
  return {
    maxPerRequest: MAX_ENRICH_PER_REQUEST,
    maxTargetsPerRequest: MAX_TARGETS_PER_REQUEST,
    dailyBudget: dailyBudget(),
    photosEnabled: photosEnabled(),
    cacheDays: 30,
  };
}
