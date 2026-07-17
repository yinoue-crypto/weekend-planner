/**
 * Google Places API (New) による上位候補の任意補強（サーバー専用）。
 * GOOGLE_PLACES_API_KEY または GOOGLE_MAPS_API_KEY があるときのみ動作。
 */
import {
  applyEnrichment,
  type PlaceEnrichment,
} from "./placeEnrichment";
import { isKvConfigured, kvGet, kvSetEx } from "./upstash";
import type { Place } from "./types";

export type { PlaceEnrichment };
export { applyEnrichment };

const ENRICH_TTL_SECONDS = 60 * 60 * 24 * 14;
const MAX_ENRICH = 8;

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
): Promise<PlaceEnrichment | null> {
  const cacheKey = `place-enrich:v1:${place.id}`;
  if (isKvConfigured()) {
    const cached = await kvGet(cacheKey);
    if (cached) {
      try {
        return JSON.parse(cached) as PlaceEnrichment;
      } catch {
        // continue
      }
    }
  }

  const res = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask":
        "places.id,places.rating,places.userRatingCount,places.currentOpeningHours.openNow,places.photos,places.googleMapsUri",
    },
    body: JSON.stringify({
      textQuery: place.name,
      languageCode: "ja",
      maxResultCount: 1,
      locationBias: {
        circle: {
          center: { latitude: place.lat, longitude: place.lng },
          radius: 800,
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
    return empty;
  }

  let photoUrl: string | undefined;
  const photoName = hit.photos?.[0]?.name;
  if (photoName) {
    photoUrl = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=640&key=${apiKey}`;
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
  return enrichment;
}

export async function enrichPlaces(
  places: Array<Pick<Place, "id" | "name" | "lat" | "lng">>,
): Promise<{ enrichments: PlaceEnrichment[]; usedPlaces: boolean; error?: string }> {
  const apiKey = getPlacesApiKey();
  if (!apiKey) {
    return { enrichments: [], usedPlaces: false };
  }

  const targets = places.slice(0, MAX_ENRICH);
  const enrichments: PlaceEnrichment[] = [];

  try {
    for (const p of targets) {
      const row = await searchOne(apiKey, p);
      if (row) enrichments.push(row);
    }
    return { enrichments, usedPlaces: true };
  } catch (e) {
    return {
      enrichments,
      usedPlaces: true,
      error: e instanceof Error ? e.message : "Places 補強に失敗しました",
    };
  }
}
