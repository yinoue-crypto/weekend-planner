import { distanceKm, estimateTravelMinutes } from "./distance";
import { buildDayPlan } from "./plan";
import type {
  DayPlan,
  HomeBase,
  Place,
  PlanStop,
  PlanStopRole,
  ScoredPlace,
  SessionChoices,
  WeatherSnapshot,
} from "./types";
import {
  AGE_LABELS,
  FOOD_CATEGORY_LABELS,
  MOOD_LABELS,
  PLAN_STOP_ROLE_LABELS,
  formatDurationHoursLabel,
  normalizeTimeWindow,
  timeWindowDurationMinutes,
} from "./types";

/** 最小コスト向け。必要なら GEMINI_MODEL で上書き */
const DEFAULT_MODEL = "gemini-2.5-flash-lite";
/** 候補は短く渡してトークン節約 */
const MAX_CANDIDATES = 16;
const VALID_ROLES = new Set<PlanStopRole>(
  Object.keys(PLAN_STOP_ROLE_LABELS) as PlanStopRole[],
);

export function isGeminiConfigured(): boolean {
  return Boolean(getGeminiApiKey());
}

function getGeminiApiKey(): string | null {
  const key =
    process.env.GEMINI_API_KEY?.trim() ||
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    "";
  return key || null;
}

type AiStopDraft = {
  placeId: string;
  role: string;
  startLabel: string;
  endLabel: string;
  tip: string;
};

type AiPlanDraft = {
  title: string;
  summary: string;
  stops: AiStopDraft[];
};

function transportLabel(t: SessionChoices["transport"]): string {
  if (t === "train") return "電車";
  if (t === "walk") return "徒歩・自転車";
  return "車";
}

function budgetLabel(b: SessionChoices["budget"]): string {
  if (b === "free") return "無料中心";
  if (b === "low") return "〜3,000円/人";
  if (b === "medium") return "〜6,000円/人";
  return "気にしない";
}

function familyLabel(choices: SessionChoices): string {
  const counts = new Map<string, number>();
  for (const m of choices.family.members) {
    const label = AGE_LABELS[m.ageGroup];
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].map(([k, n]) => `${k}${n}人`).join("・");
}

function candidatePayload(scored: ScoredPlace[]) {
  return scored.map((s, i) => ({
    r: i + 1,
    id: s.place.id,
    n: s.place.name,
    a: s.place.area,
    lat: Math.round(s.place.lat * 1000) / 1000,
    lng: Math.round(s.place.lng * 1000) / 1000,
    tags: s.place.tags.slice(0, 6),
    food: (s.place.foodCategories ?? []).slice(0, 3),
    d: s.place.description.slice(0, 40),
    why: s.reasons.slice(0, 2),
  }));
}

function buildPrompt(input: {
  choices: SessionChoices;
  weather: WeatherSnapshot | null;
  home: HomeBase;
  candidates: ScoredPlace[];
  varietyHint?: string;
}): string {
  const { choices, weather, home, candidates, varietyHint } = input;
  const moods = choices.moods.map((m) => MOOD_LABELS[m]).join("、");
  const foods =
    choices.foodCategories.length > 0
      ? choices.foodCategories.map((c) => FOOD_CATEGORY_LABELS[c]).join("、")
      : "なし";
  const window = normalizeTimeWindow(choices.timeWindow, choices.duration);
  const hoursLabel = formatDurationHoursLabel(timeWindowDurationMinutes(window));
  const durationJa = `${hoursLabel}(${window.startTime}-${window.endTime})`;
  const stopHint =
    timeWindowDurationMinutes(window) >= 6 * 60
      ? "3-4 stops"
      : timeWindowDurationMinutes(window) >= 4 * 60
        ? "2-3 stops"
        : "2 stops";

  const destination = choices.destination;
  const areaLine = destination
    ? `行き先${destination.label}(${destination.lat},${destination.lng})・拠点${home.label}・候補は行き先周辺`
    : `拠点${home.label}(${home.lat},${home.lng})周辺`;

  return `家族向けお出かけプランナー。候補idのみ使用し${durationJa}コースをJSONで返す。

条件: ${areaLine} / ${familyLabel(choices)} / 気分:${moods} / グルメ:${foods} / 予算:${budgetLabel(choices.budget)} / 移動:${transportLabel(choices.transport)} / 屋内希望:${choices.preferIndoor ? "Y" : "N"} / 天気:${weather ? `${weather.description} 降水${weather.precipitationProbability}% ${weather.temperatureC}C` : "不明"}${varietyHint ? ` / ${varietyHint}` : ""}

ルール: placeIdは候補idのみ・重複禁止・${stopHint}・時刻は${window.startTime}〜${window.endTime}内・グルメorランチ帯ならlunch1つ・roleはmorning|lunch|afternoon|evening・時刻HH:MM・tip40字以内・近い順優先・架空スポット禁止${destination ? `・titleとsummaryに「${destination.label}」を自然に含める・行き先内で無理なく回れる順` : ""}

候補:${JSON.stringify(candidatePayload(candidates))}

出力JSONのみ: {"title":"","summary":"","stops":[{"placeId":"","role":"morning","startLabel":"${window.startTime}","endLabel":"","tip":""}]}`;
}

function parseAiJson(text: string): AiPlanDraft | null {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1]!.trim() : trimmed;
  try {
    const data = JSON.parse(raw) as unknown;
    if (!data || typeof data !== "object") return null;
    const obj = data as Record<string, unknown>;
    if (typeof obj.title !== "string" || typeof obj.summary !== "string") return null;
    if (!Array.isArray(obj.stops) || obj.stops.length === 0) return null;
    const stops: AiStopDraft[] = [];
    for (const s of obj.stops) {
      if (!s || typeof s !== "object") continue;
      const row = s as Record<string, unknown>;
      if (typeof row.placeId !== "string") continue;
      if (typeof row.role !== "string") continue;
      if (typeof row.startLabel !== "string" || typeof row.endLabel !== "string") continue;
      if (typeof row.tip !== "string") continue;
      stops.push({
        placeId: row.placeId,
        role: row.role,
        startLabel: row.startLabel,
        endLabel: row.endLabel,
        tip: row.tip.slice(0, 80),
      });
    }
    if (stops.length === 0) return null;
    return {
      title: obj.title.trim().slice(0, 40),
      summary: obj.summary.trim().slice(0, 200),
      stops,
    };
  } catch {
    return null;
  }
}

function materializePlan(
  draft: AiPlanDraft,
  placeById: Map<string, Place>,
  choices: SessionChoices,
  weather: WeatherSnapshot | null,
  home: HomeBase,
  model: string,
): DayPlan | null {
  const used = new Set<string>();
  const stops: PlanStop[] = [];
  let cursor: { lat: number; lng: number } = home;

  for (const draftStop of draft.stops) {
    if (used.has(draftStop.placeId)) continue;
    const place = placeById.get(draftStop.placeId);
    if (!place) continue;
    const role = (
      VALID_ROLES.has(draftStop.role as PlanStopRole)
        ? draftStop.role
        : stops.length === 0
          ? "morning"
          : "afternoon"
    ) as PlanStopRole;

    const travel = estimateTravelMinutes(
      distanceKm(cursor, place),
      choices.transport,
    );
    used.add(place.id);
    stops.push({
      order: stops.length + 1,
      role,
      startLabel: draftStop.startLabel || "10:00",
      endLabel: draftStop.endLabel || "12:00",
      place,
      travelFromPreviousMinutes: travel,
      tip: draftStop.tip || place.description.slice(0, 40),
    });
    cursor = place;
  }

  if (stops.length === 0) return null;

  return {
    title: draft.title || "今日のお出かけプラン",
    summary: draft.summary || stops.map((s) => s.place.name).join(" → "),
    duration: choices.duration,
    home,
    choices,
    weather,
    stops,
    createdAt: new Date().toISOString(),
    generatedBy: "gemini",
    model,
  };
}

async function callGemini(prompt: string, model: string): Promise<string> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) throw new Error("GEMINI_API_KEY が未設定です");

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.6,
        maxOutputTokens: 800,
        responseMimeType: "application/json",
      },
    }),
    cache: "no-store",
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Gemini API error ${res.status}: ${body.slice(0, 240)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const text = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text)
    .filter(Boolean)
    .join("\n");
  if (!text) throw new Error("Gemini の応答が空です");
  return text;
}

export type GeneratePlanInput = {
  choices: SessionChoices;
  weather: WeatherSnapshot | null;
  home: HomeBase;
  ranked: ScoredPlace[];
  varietyHint?: string;
};

/**
 * Gemini でプランを洗練。失敗・未設定時はルールベースにフォールバック。
 * スポット自体は ranked 候補からのみ選ぶ（幻覚防止）。
 */
export async function generateDayPlanWithGemini(
  input: GeneratePlanInput,
): Promise<{ plan: DayPlan; usedGemini: boolean; error?: string }> {
  const ranked = input.ranked.slice(0, MAX_CANDIDATES);
  const fallback = buildDayPlan(
    ranked,
    input.choices,
    input.weather,
    input.home,
  );
  fallback.generatedBy = "rules";

  if (ranked.length === 0) {
    return { plan: fallback, usedGemini: false };
  }

  if (!isGeminiConfigured()) {
    return { plan: fallback, usedGemini: false };
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const placeById = new Map(ranked.map((s) => [s.place.id, s.place]));

  try {
    const prompt = buildPrompt({
      choices: input.choices,
      weather: input.weather,
      home: input.home,
      candidates: ranked,
      varietyHint: input.varietyHint,
    });
    const text = await callGemini(prompt, model);
    const draft = parseAiJson(text);
    if (!draft) {
      return {
        plan: fallback,
        usedGemini: false,
        error: "Gemini の JSON を解釈できませんでした",
      };
    }
    const plan = materializePlan(
      draft,
      placeById,
      input.choices,
      input.weather,
      input.home,
      model,
    );
    if (!plan) {
      return {
        plan: fallback,
        usedGemini: false,
        error: "Gemini が候補外のスポットを返しました",
      };
    }
    return { plan, usedGemini: true };
  } catch (e) {
    return {
      plan: fallback,
      usedGemini: false,
      error: e instanceof Error ? e.message : "Gemini 呼び出しに失敗しました",
    };
  }
}
