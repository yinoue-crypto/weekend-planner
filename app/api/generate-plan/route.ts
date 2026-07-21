import { NextResponse } from "next/server";
import { generateDayPlanWithGemini, isGeminiConfigured } from "@/lib/geminiPlan";
import type {
  CandidatePools,
  HomeBase,
  Place,
  ScoredPlace,
  SessionChoices,
  WeatherSnapshot,
} from "@/lib/types";
import { normalizeSessionChoices } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isPlace(v: unknown): v is Place {
  if (!isRecord(v)) return false;
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    typeof v.area === "string" &&
    typeof v.lat === "number" &&
    typeof v.lng === "number" &&
    Array.isArray(v.tags) &&
    Array.isArray(v.moods) &&
    Array.isArray(v.duration) &&
    typeof v.budget === "string" &&
    Array.isArray(v.transport) &&
    typeof v.description === "string"
  );
}

function parseScoredList(raw: unknown, max: number): ScoredPlace[] {
  if (!Array.isArray(raw)) return [];
  const out: ScoredPlace[] = [];
  for (const row of raw.slice(0, max)) {
    if (!isRecord(row) || !isPlace(row.place)) continue;
    const score = typeof row.score === "number" ? row.score : 0;
    const reasons = Array.isArray(row.reasons)
      ? row.reasons.filter((r): r is string => typeof r === "string").slice(0, 5)
      : [];
    out.push({
      place: {
        ...row.place,
        source:
          row.place.source === "osm" || row.place.source === "favorite"
            ? row.place.source
            : "seed",
      },
      score,
      reasons,
    });
  }
  return out;
}

function parsePools(raw: unknown): CandidatePools {
  const obj = isRecord(raw) ? raw : {};
  return {
    activities: parseScoredList(obj.activities, 30),
    food: parseScoredList(obj.food, 16),
    onsen: parseScoredList(obj.onsen, 8),
  };
}

function parseWeather(raw: unknown): WeatherSnapshot | null {
  if (!isRecord(raw)) return null;
  if (
    typeof raw.condition !== "string" ||
    typeof raw.temperatureC !== "number" ||
    !Number.isFinite(raw.temperatureC) ||
    typeof raw.precipitationProbability !== "number" ||
    !Number.isFinite(raw.precipitationProbability) ||
    typeof raw.description !== "string"
  ) {
    return null;
  }
  return raw as unknown as WeatherSnapshot;
}

export async function GET() {
  return NextResponse.json({
    geminiConfigured: isGeminiConfigured(),
  });
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSONが不正です" }, { status: 400 });
  }
  if (!isRecord(body)) {
    return NextResponse.json({ error: "リクエストが不正です" }, { status: 400 });
  }

  let choices: SessionChoices;
  try {
    choices = normalizeSessionChoices(
      body.choices as SessionChoices & {
        travelTimeRange?: SessionChoices["travelTimeRange"];
        foodCategories?: SessionChoices["foodCategories"];
        destination?: SessionChoices["destination"];
        timeWindow?: SessionChoices["timeWindow"];
        duration?: SessionChoices["duration"];
      },
    );
  } catch {
    return NextResponse.json({ error: "条件が不正です" }, { status: 400 });
  }

  if (!isRecord(body.home)) {
    return NextResponse.json({ error: "拠点が不正です" }, { status: 400 });
  }
  const home = body.home as HomeBase;
  if (
    typeof home.label !== "string" ||
    typeof home.lat !== "number" ||
    typeof home.lng !== "number" ||
    home.lat < -90 ||
    home.lat > 90 ||
    home.lng < -180 ||
    home.lng > 180
  ) {
    return NextResponse.json({ error: "拠点が不正です" }, { status: 400 });
  }

  const weather = parseWeather(body.weather);
  const pools = parsePools(body.pools);
  const total = pools.activities.length + pools.food.length + pools.onsen.length;
  if (total === 0) {
    return NextResponse.json({ error: "候補スポットがありません" }, { status: 400 });
  }

  const varietyHint =
    typeof body.varietyHint === "string" ? body.varietyHint.slice(0, 240) : undefined;
  const avoidIds = Array.isArray(body.avoidIds)
    ? body.avoidIds.filter((v): v is string => typeof v === "string").slice(0, 12)
    : undefined;

  const result = await generateDayPlanWithGemini({
    choices,
    weather,
    home,
    pools,
    varietyHint,
    avoidIds,
  });

  return NextResponse.json({
    plan: result.plan,
    usedGemini: result.usedGemini,
    geminiConfigured: isGeminiConfigured(),
    ...(result.error ? { warning: result.error } : {}),
  });
}
