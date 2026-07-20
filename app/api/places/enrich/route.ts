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

function ipCooldownKey(ip: string): string {
  return `places-enrich:ip:${ip}`;
}

/** クールダウン中かの確認のみ（消費しない） */
async function isIpCoolingDown(ip: string): Promise<boolean> {
  if (!isKvConfigured() || ip === "unknown") return false;
  try {
    const hit = await kvGet(ipCooldownKey(ip));
    return Boolean(hit);
  } catch {
    return false;
  }
}

/** クールダウンの消費（実際に Google API を呼ぶ直前にのみ行う） */
async function consumeIpCooldown(ip: string): Promise<void> {
  if (!isKvConfigured() || ip === "unknown") return;
  try {
    await kvSetEx(ipCooldownKey(ip), "1", IP_COOLDOWN_SECONDS);
  } catch {
    // クールダウン記録失敗は補強自体を止めない
  }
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

  // 先にボディを検証する（不正ボディでクールダウンを消費しない）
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
  // 受付上限は対象件数(6)。新規課金の上限(3)は enrichPlaces 内で別管理
  for (const row of body.places.slice(0, limits.maxTargetsPerRequest)) {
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

  // クールダウン中なら拒否（このチェックでは消費しない。
  // 消費は enrichPlaces 内で予算チェック通過後、最初の Google 呼び出し直前に行う）
  const ip = clientIp(request);
  if (await isIpCoolingDown(ip)) {
    return NextResponse.json(
      {
        enrichments: [],
        usedPlaces: true,
        billedCalls: 0,
        warning: "少し時間をおいてから再度お試しください（連打防止）",
        limits,
      },
      { status: 429 },
    );
  }

  const result = await enrichPlaces(places, {
    beforeFirstBilledCall: () => consumeIpCooldown(ip),
  });
  return NextResponse.json({ ...result, limits });
}
