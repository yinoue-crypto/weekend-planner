import { NextResponse } from "next/server";
import { generateDayPlanWithGemini, isGeminiConfigured } from "@/lib/geminiPlan";
import type { HomeBase, Place, ScoredPlace, SessionChoices, WeatherSnapshot } from "@/lib/types";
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

function parseRanked(raw: unknown): ScoredPlace[] {
  if (!Array.isArray(raw)) return [];
  const out: ScoredPlace[] = [];
  for (const row of raw.slice(0, 30)) {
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
    typeof home.lng !== "number"
  ) {
    return NextResponse.json({ error: "拠点が不正です" }, { status: 400 });
  }

  const weather = (body.weather ?? null) as WeatherSnapshot | null;
  const ranked = parseRanked(body.ranked);
  if (ranked.length === 0) {
    return NextResponse.json({ error: "候補スポットがありません" }, { status: 400 });
  }

  const varietyHint =
    typeof body.varietyHint === "string" ? body.varietyHint.slice(0, 120) : undefined;

  const result = await generateDayPlanWithGemini({
    choices,
    weather,
    home,
    ranked,
    varietyHint,
  });

  return NextResponse.json({
    plan: result.plan,
    usedGemini: result.usedGemini,
    geminiConfigured: isGeminiConfigured(),
    ...(result.error ? { warning: result.error } : {}),
  });
}
