import { NextResponse } from "next/server";
import { fetchLiveOsmNearby } from "@/lib/liveOsm";
import { geoCacheKey, radiusKmFromTravel } from "@/lib/placeRadius";
import { getCuratedSeedPlaces, mergePlacesById } from "@/lib/places";
import { getBundledOsmPlaces } from "@/lib/placesServer";
import { filterNearSeed } from "@/lib/osmMapping";
import { distanceKm } from "@/lib/distance";
import { isKvConfigured, kvGet, kvSetEx } from "@/lib/upstash";
import type { Place, Transport } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

const CACHE_TTL_SECONDS = 60 * 60 * 6; // 6h

function parseTransport(raw: string | null): Transport {
  if (raw === "train" || raw === "walk" || raw === "car") return raw;
  return "car";
}

function isFiniteCoord(n: number): boolean {
  return Number.isFinite(n) && n >= -90 && n <= 90;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));
  const maxMinutes = Number(url.searchParams.get("maxMinutes") || "60");
  const transport = parseTransport(url.searchParams.get("transport"));
  const includeFood = url.searchParams.get("includeFood") === "1";

  if (!isFiniteCoord(lat) || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return NextResponse.json({ error: "座標が不正です" }, { status: 400 });
  }

  const radiusKm = radiusKmFromTravel(
    Number.isFinite(maxMinutes) ? maxMinutes : 60,
    transport,
  );
  // バンドルOSMシード（旧クライアント同梱ぶん）は常に近傍を返す
  // （クライアントバンドルから排除したため、ここで配る）
  const bundledNearby = getBundledOsmPlaces().filter(
    (p) => distanceKm({ lat, lng }, p) <= radiusKm * 1.05,
  );
  const cacheKey = `v2:${geoCacheKey(lat, lng, radiusKm, includeFood)}`;

  if (isKvConfigured()) {
    const cached = await kvGet(cacheKey);
    if (cached) {
      try {
        const parsed = JSON.parse(cached) as {
          places: Place[];
          radiusKm: number;
          rawCount: number;
        };
        return NextResponse.json({
          ...parsed,
          cached: true,
          source: "live-osm",
        });
      } catch {
        // ignore bad cache
      }
    }
  }

  try {
    const live = await fetchLiveOsmNearby({
      lat,
      lng,
      radiusKm,
      includeFood,
    });

    // 厳選シードと近い OSM は落とす（シード優先）
    const curatedNearby = getCuratedSeedPlaces().filter(
      (p) => distanceKm({ lat, lng }, p) <= radiusKm * 1.05,
    );
    const filteredOsm = filterNearSeed(live.places, curatedNearby);

    const payload = {
      // バンドルシード近傍 + ライブ取得（id重複はバンドル優先）
      places: mergePlacesById([...bundledNearby, ...filteredOsm]),
      radiusKm: live.radiusKm,
      rawCount: live.rawCount,
      curatedNearbyCount: curatedNearby.length,
    };

    if (isKvConfigured()) {
      await kvSetEx(cacheKey, JSON.stringify(payload), CACHE_TTL_SECONDS);
    }

    return NextResponse.json({
      ...payload,
      cached: false,
      source: "live-osm",
    });
  } catch (e) {
    // ライブ取得に失敗してもバンドルシード近傍ぶんは返す（プランは組める）
    return NextResponse.json(
      {
        error:
          e instanceof Error ? e.message : "周辺スポットの取得に失敗しました",
        places: bundledNearby,
        radiusKm,
        rawCount: 0,
        fallback: true,
      },
      { status: 200 },
    );
  }
}
