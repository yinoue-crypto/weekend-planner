import { NextResponse } from "next/server";
import {
  enrichLimits,
  enrichPlaces,
  isPlacesEnrichConfigured,
} from "@/lib/placesEnrich";
import { isKvConfigured, kvGet, kvSetEx } from "@/lib/upstash";

export const runtime = "nodejs";
export const maxDuration = 30;

/** 同一クライアントの連打防止（秒） */
const IP_COOLDOWN_SECONDS = 45;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function clientIp(request: Request): string {
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim().slice(0, 64);
  return request.headers.get("x-real-ip")?.trim().slice(0, 64) || "unknown";
}

async function checkIpCooldown(ip: string): Promise<boolean> {
  if (!isKvConfigured() || ip === "unknown") return true;
  const key = `places-enrich:ip:${ip}`;
  const hit = await kvGet(key);
  if (hit) return false;
  await kvSetEx(key, "1", IP_COOLDOWN_SECONDS);
  return true;
}

export async function GET() {
  return NextResponse.json({
    placesEnrichConfigured: isPlacesEnrichConfigured(),
    limits: enrichLimits(),
  });
}

export async function POST(request: Request) {
  if (!isPlacesEnrichConfigured()) {
    return NextResponse.json({
      enrichments: [],
      usedPlaces: false,
      billedCalls: 0,
      warning: "GOOGLE_PLACES_API_KEY 未設定のため補強をスキップしました",
      limits: enrichLimits(),
    });
  }

  const ip = clientIp(request);
  const allowed = await checkIpCooldown(ip);
  if (!allowed) {
    return NextResponse.json(
      {
        enrichments: [],
        usedPlaces: true,
        billedCalls: 0,
        warning: "少し時間をおいてから再度お試しください（連打防止）",
        limits: enrichLimits(),
      },
      { status: 429 },
    );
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

  const limits = enrichLimits();
  const places: Array<{ id: string; name: string; lat: number; lng: number }> = [];
  for (const row of body.places.slice(0, limits.maxPerRequest)) {
    if (!isRecord(row)) continue;
    if (typeof row.id !== "string" || typeof row.name !== "string") continue;
    if (typeof row.lat !== "number" || typeof row.lng !== "number") continue;
    places.push({
      id: row.id.slice(0, 80),
      name: row.name.slice(0, 60),
      lat: row.lat,
      lng: row.lng,
    });
  }

  if (places.length === 0) {
    return NextResponse.json({ error: "有効な places がありません" }, { status: 400 });
  }

  const result = await enrichPlaces(places);
  return NextResponse.json({ ...result, limits });
}
