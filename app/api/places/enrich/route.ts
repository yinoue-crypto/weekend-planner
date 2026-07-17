import { NextResponse } from "next/server";
import {
  enrichPlaces,
  isPlacesEnrichConfigured,
} from "@/lib/placesEnrich";

export const runtime = "nodejs";
export const maxDuration = 60;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export async function GET() {
  return NextResponse.json({
    placesEnrichConfigured: isPlacesEnrichConfigured(),
  });
}

export async function POST(request: Request) {
  if (!isPlacesEnrichConfigured()) {
    return NextResponse.json({
      enrichments: [],
      usedPlaces: false,
      warning: "GOOGLE_PLACES_API_KEY 未設定のため補強をスキップしました",
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSONが不正です" }, { status: 400 });
  }

  if (!isRecord(body) || !Array.isArray(body.places)) {
    return NextResponse.json({ error: "places が必要です" }, { status: 400 });
  }

  const places: Array<{ id: string; name: string; lat: number; lng: number }> = [];
  for (const row of body.places.slice(0, 10)) {
    if (!isRecord(row)) continue;
    if (typeof row.id !== "string" || typeof row.name !== "string") continue;
    if (typeof row.lat !== "number" || typeof row.lng !== "number") continue;
    places.push({
      id: row.id,
      name: row.name.slice(0, 80),
      lat: row.lat,
      lng: row.lng,
    });
  }

  if (places.length === 0) {
    return NextResponse.json({ error: "有効な places がありません" }, { status: 400 });
  }

  const result = await enrichPlaces(places);
  return NextResponse.json(result);
}
