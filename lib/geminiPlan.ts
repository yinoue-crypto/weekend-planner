import { distanceKm, estimateTravelMinutes } from "./distance";
import { buildDayPlan, recalcStopTimes } from "./plan";
import { isFoodVenue } from "./food";
import type {
  CandidatePools,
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
  normalizeTimeWindow,
} from "./types";

/** 最小コスト向け。必要なら GEMINI_MODEL で上書き */
const DEFAULT_MODEL = "gemini-2.5-flash-lite";
/** 候補は短く渡してトークン節約 */
const MAX_ACTIVITY_CANDIDATES = 14;
const MAX_FOOD_CANDIDATES = 8;
const MAX_ONSEN_CANDIDATES = 4;
const GEMINI_TIMEOUT_MS = 10_000;
const TIME_LABEL_RE = /^([01]?\d|2[0-3]):[0-5]\d$/;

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

function candidatePayload(scored: ScoredPlace[], pool: string) {
  return scored.map((s) => ({
    id: s.place.id,
    p: pool,
    n: s.place.name,
    a: s.place.area,
    lat: Math.round(s.place.lat * 1000) / 1000,
    lng: Math.round(s.place.lng * 1000) / 1000,
    tags: s.place.tags.slice(0, 5),
    food: (s.place.foodCategories ?? []).slice(0, 3),
    d: s.place.description.slice(0, 40),
    why: s.reasons.slice(0, 2),
  }));
}

/** avoid指定の候補を後ろへ回す（候補が少ない地域でも選択肢は残す） */
function deprioritizeAvoided(
  scored: ScoredPlace[],
  avoidIds: Set<string>,
): ScoredPlace[] {
  if (avoidIds.size === 0) return scored;
  return [
    ...scored.filter((s) => !avoidIds.has(s.place.id)),
    ...scored.filter((s) => avoidIds.has(s.place.id)),
  ];
}

function buildPrompt(input: {
  choices: SessionChoices;
  weather: WeatherSnapshot | null;
  home: HomeBase;
  pools: CandidatePools;
  varietyHint?: string;
  avoidIds?: Set<string>;
}): string {
  const { choices, weather, home, pools, varietyHint } = input;
  const avoidIds = input.avoidIds ?? new Set<string>();
  const moods = choices.moods.map((m) => MOOD_LABELS[m]).join("、");
  const foods =
    choices.foodCategories.length > 0
      ? choices.foodCategories.map((c) => FOOD_CATEGORY_LABELS[c]).join("、")
      : "なし";
  const window = normalizeTimeWindow(choices.timeWindow, choices.duration);
  const durationJa = `${window.startTime}-${window.endTime}`;
  const destinationJa = choices.destination
    ? ` / 行き先:${choices.destination.label}周辺`
    : "";

  const candidates = [
    ...candidatePayload(
      deprioritizeAvoided(pools.activities, avoidIds).slice(0, MAX_ACTIVITY_CANDIDATES),
      "act",
    ),
    ...candidatePayload(
      deprioritizeAvoided(pools.food, avoidIds).slice(0, MAX_FOOD_CANDIDATES),
      "food",
    ),
    ...candidatePayload(
      deprioritizeAvoided(pools.onsen, avoidIds).slice(0, MAX_ONSEN_CANDIDATES),
      "onsen",
    ),
  ];
  const avoidInPrompt = [...avoidIds].filter((id) =>
    candidates.some((c) => c.id === id),
  );
  const avoidRule =
    avoidInPrompt.length > 0
      ? `・前回使用id(${avoidInPrompt.join(",")})は他候補で組める限り使用禁止`
      : "";

  return `家族向けお出かけプランナー。候補idのみ使用し${durationJa}のコースをJSONで返す。

条件: 拠点${home.label}(${home.lat},${home.lng})${destinationJa} / ${familyLabel(choices)} / 気分:${moods} / グルメ:${foods} / 予算:${budgetLabel(choices.budget)} / 移動:${transportLabel(choices.transport)} / 屋内希望:${choices.preferIndoor ? "Y" : "N"} / 天気:${weather ? `${weather.description} 降水${weather.precipitationProbability}% ${weather.temperatureC}C` : "不明"}${varietyHint ? ` / ${varietyHint}` : ""}

ルール: placeIdは候補idのみ・重複禁止・時間窓に収まる2-4 stops・時刻は${window.startTime}開始で${window.endTime}まで・11:30-14:00帯に掛かるならlunch枠は必ずp=foodの候補から1つ(foodが空ならlunch無し)・p=actをlunchに入れるの禁止・温泉希望ありなら最後の枠にp=onsen・roleはmorning|lunch|afternoon|evening・時刻はHH:MM形式・tip40字以内・移動が近い順を優先・架空スポット禁止${avoidRule}

候補:${JSON.stringify(candidates)}

出力JSONのみ: {"title":"","summary":"","stops":[{"placeId":"","role":"morning","startLabel":"10:00","endLabel":"12:00","tip":""}]}`;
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
  let timesValid = true;

  for (const draftStop of draft.stops) {
    if (used.has(draftStop.placeId)) continue;
    const place = placeById.get(draftStop.placeId);
    if (!place) continue;

    let role = (
      VALID_ROLES.has(draftStop.role as PlanStopRole)
        ? draftStop.role
        : stops.length === 0
          ? "morning"
          : "afternoon"
    ) as PlanStopRole;

    // ランチ枠に非飲食が入っていたら役割を付け替える（枠の型を守る）
    if (role === "lunch" && !isFoodVenue(place)) {
      role = stops.length === 0 ? "morning" : "afternoon";
    }

    if (!TIME_LABEL_RE.test(draftStop.startLabel) || !TIME_LABEL_RE.test(draftStop.endLabel)) {
      timesValid = false;
    }

    const travel = estimateTravelMinutes(
      distanceKm(cursor, place),
      choices.transport,
    );
    used.add(place.id);
    stops.push({
      order: stops.length + 1,
      role,
      startLabel: draftStop.startLabel,
      endLabel: draftStop.endLabel,
      place,
      travelFromPreviousMinutes: travel,
      tip: draftStop.tip || place.description.slice(0, 40),
    });
    cursor = place;
  }

  if (stops.length === 0) return null;

  // 時刻表記が壊れていたらルール版の時刻に引き直す
  const finalStops = timesValid ? stops : recalcStopTimes(stops, home, choices.transport);

  return {
    title: draft.title || "今日のお出かけプラン",
    summary: draft.summary || finalStops.map((s) => s.place.name).join(" → "),
    duration: choices.duration,
    home,
    choices,
    weather,
    stops: finalStops,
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
    signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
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
  pools: CandidatePools;
  varietyHint?: string;
  /** 前回プランの停留所ID（別プラン生成時に構成を変えるため） */
  avoidIds?: string[];
};

/**
 * Gemini でプランを洗練。失敗・未設定・10秒超過時はルールベースにフォールバック。
 * スポット自体はプール候補からのみ選ぶ（幻覚防止）。
 */
export async function generateDayPlanWithGemini(
  input: GeneratePlanInput,
): Promise<{ plan: DayPlan; usedGemini: boolean; error?: string }> {
  const avoidIds = new Set(input.avoidIds ?? []);
  const fallback = buildDayPlan(input.pools, input.choices, input.weather, input.home, {
    avoidIds,
  });
  fallback.generatedBy = "rules";

  const totalCandidates =
    input.pools.activities.length + input.pools.food.length + input.pools.onsen.length;
  if (totalCandidates === 0 || !isGeminiConfigured()) {
    return { plan: fallback, usedGemini: false };
  }

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const placeById = new Map(
    [...input.pools.activities, ...input.pools.food, ...input.pools.onsen].map(
      (s) => [s.place.id, s.place] as const,
    ),
  );

  try {
    const prompt = buildPrompt({
      choices: input.choices,
      weather: input.weather,
      home: input.home,
      pools: input.pools,
      varietyHint: input.varietyHint,
      avoidIds,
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
