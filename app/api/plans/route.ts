import { NextResponse } from "next/server";
import { generatePlanId, parseDayPlan, parseSharedDayPlan } from "@/lib/sharedPlan";
import { isKvConfigured, kvGet, kvSetEx } from "@/lib/upstash";

/** 共有プランの保存期間（30日） */
const PLAN_TTL_SECONDS = 60 * 60 * 24 * 30;

function storageKey(id: string): string {
  return `shared-plan:${id}`;
}

function normalizeId(raw: string | null): string | null {
  if (!raw) return null;
  const id = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(id)) return null;
  return id;
}

export async function HEAD() {
  if (!isKvConfigured()) {
    return new NextResponse(null, { status: 503 });
  }
  return new NextResponse(null, { status: 200 });
}

/** GET /api/plans?id=XXXX — 閲覧専用でプラン取得 */
export async function GET(request: Request) {
  if (!isKvConfigured()) {
    return NextResponse.json(
      { error: "プラン共有が未設定です（Upstash Redis を接続してください）" },
      { status: 503 },
    );
  }

  const id = normalizeId(new URL(request.url).searchParams.get("id"));
  if (!id) {
    return NextResponse.json({ error: "プランIDが不正です" }, { status: 400 });
  }

  const raw = await kvGet(storageKey(id));
  if (!raw) {
    return NextResponse.json({ error: "プランが見つかりません" }, { status: 404 });
  }

  try {
    const plan = parseSharedDayPlan(JSON.parse(raw));
    if (!plan) {
      return NextResponse.json({ error: "保存データが壊れています" }, { status: 500 });
    }
    return NextResponse.json(plan);
  } catch {
    return NextResponse.json({ error: "保存データが壊れています" }, { status: 500 });
  }
}

/** POST /api/plans — プランを保存して共有IDを発行（閲覧専用） */
export async function POST(request: Request) {
  if (!isKvConfigured()) {
    return NextResponse.json(
      { error: "プラン共有が未設定です（Upstash Redis を接続してください）" },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSONが不正です" }, { status: 400 });
  }

  const planBody = isRecord(body) && "plan" in body ? body.plan : body;
  const plan = parseDayPlan(planBody);
  if (!plan) {
    return NextResponse.json({ error: "プランの形式が不正です" }, { status: 400 });
  }

  const id = generatePlanId();
  const shared = { ...plan, id };
  const json = JSON.stringify(shared);
  if (json.length > 256_000) {
    return NextResponse.json({ error: "データが大きすぎます" }, { status: 413 });
  }

  const ok = await kvSetEx(storageKey(id), json, PLAN_TTL_SECONDS);
  if (!ok) {
    return NextResponse.json({ error: "保存に失敗しました" }, { status: 502 });
  }

  return NextResponse.json({
    ok: true,
    id,
    path: `/p/${id}`,
    expiresInDays: 30,
  });
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
