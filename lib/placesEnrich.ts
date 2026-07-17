/**
 * Google Places API (New) による上位候補の任意補強（サーバー専用）。
 * コスト抑制: 少件数・長期キャッシュ・日次上限・写真デフォルトOFF
 */
import {
  applyEnrichment,
  type PlaceEnrichment,
} from "./placeEnrichment";
import { isKvConfigured, kvGet, kvSetEx } from "./upstash";
import type { Place } from "./types";

export type { PlaceEnrichment };
export { applyEnrichment };

/** 1リクエストあたりの Text Search 上限（キャッシュヒットは含まない） */
const MAX_ENRICH_PER_REQUEST = 3;
/** 1日あたりの Text Search 新規呼び出し上限（グローバル） */
const DEFAULT_DAILY_BUDGET = 40;
const ENRICH_TTL_SECONDS = 60 * 60 * 24 * 30; // 30日
const DAILY_KEY_TTL = 60 * 60 * 36;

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

async function getDailyUsed(): Promise<number> {
  if (!isKvConfigured()) return 0;
  const raw = await kvGet(todayKey());
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

async function bumpDailyUsed(by: number): Promise<void> {
  if (!isKvConfigured() || by <= 0) return;
  const used = await getDailyUsed();
  await kvSetEx(todayKey(), String(used + by), DAILY_KEY_TTL);
}

type SearchTextResponse = {
  places?: Array<{
    id?: string;
    rating?: number;
    userRatingCount?: number;
    googleMapsUri?: string;
    currentOpeningHours?: { openNow?: boolean };
    photos?: Array<{ name?: string }>;
  }>;
};

async function searchOne(
  apiKey: string,
  place: Pick<Place, "id" | "name" | "lat" | "lng">,
): Promise<{ enrichment: PlaceEnrichment; billed: boolean }> {
  const cacheKey = `place-enrich:v2:${place.id}`;
  if (isKvConfigured()) {
    const cached = await kvGet(cacheKey);
    if (cached) {
      try {
        return {
          enrichment: JSON.parse(cached) as PlaceEnrichment,
          billed: false,
        };
      } catch {
        // continue
      }
    }
  }

  const fieldMask = photosEnabled()
    ? "places.id,places.rating,places.userRatingCount,places.currentOpeningHours.openNow,places.photos,places.googleMapsUri"
    : "places.id,places.rating,places.userRatingCount,places.currentOpeningHours.openNow,places.googleMapsUri";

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
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Places API ${res.status}: ${body.slice(0, 160)}`);
  }

  const data = (await res.json()) as SearchTextResponse;
  const hit = data.places?.[0];
  if (!hit) {
    const empty: PlaceEnrichment = { placeId: place.id };
    if (isKvConfigured()) {
      await kvSetEx(cacheKey, JSON.stringify(empty), ENRICH_TTL_SECONDS);
    }
    return { enrichment: empty, billed: true };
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
    openNow: hit.currentOpeningHours?.openNow,
    googleMapsUri: hit.googleMapsUri,
    photoUrl,
  };

  if (isKvConfigured()) {
    await kvSetEx(cacheKey, JSON.stringify(enrichment), ENRICH_TTL_SECONDS);
  }
  return { enrichment, billed: true };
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

export async function enrichPlaces(
  places: Array<Pick<Place, "id" | "name" | "lat" | "lng">>,
): Promise<EnrichPlacesResult> {
  const apiKey = getPlacesApiKey();
  const budget = dailyBudget();
  const dailyUsed = await getDailyUsed();

  if (!apiKey) {
    return {
      enrichments: [],
      usedPlaces: false,
      billedCalls: 0,
      dailyUsed,
      dailyBudget: budget,
    };
  }

  if (dailyUsed >= budget) {
    return {
      enrichments: [],
      usedPlaces: true,
      billedCalls: 0,
      dailyUsed,
      dailyBudget: budget,
      skippedByBudget: true,
      error: `本日の Places 上限（${budget}回）に達したため補強をスキップしました`,
    };
  }

  const remaining = budget - dailyUsed;
  const targets = places.slice(0, Math.min(MAX_ENRICH_PER_REQUEST, remaining));
  const enrichments: PlaceEnrichment[] = [];
  let billedCalls = 0;

  try {
    for (const p of targets) {
      if (dailyUsed + billedCalls >= budget) break;
      const row = await searchOne(apiKey, p);
      enrichments.push(row.enrichment);
      if (row.billed) billedCalls += 1;
      // 連続呼び出しの間隔を空けてスパイクを抑える
      await new Promise((r) => setTimeout(r, 120));
    }
    if (billedCalls > 0) {
      await bumpDailyUsed(billedCalls);
    }
    return {
      enrichments,
      usedPlaces: true,
      billedCalls,
      dailyUsed: dailyUsed + billedCalls,
      dailyBudget: budget,
      skippedByBudget: remaining < places.length && dailyUsed + billedCalls >= budget,
    };
  } catch (e) {
    if (billedCalls > 0) {
      await bumpDailyUsed(billedCalls);
    }
    return {
      enrichments,
      usedPlaces: true,
      billedCalls,
      dailyUsed: dailyUsed + billedCalls,
      dailyBudget: budget,
      error: e instanceof Error ? e.message : "Places 補強に失敗しました",
    };
  }
}

export function enrichLimits() {
  return {
    maxPerRequest: MAX_ENRICH_PER_REQUEST,
    dailyBudget: dailyBudget(),
    photosEnabled: photosEnabled(),
    cacheDays: 30,
  };
}
