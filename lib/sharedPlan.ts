import type {
  DayPlan,
  Duration,
  HomeBase,
  Place,
  PlanStop,
  PlanStopRole,
  SessionChoices,
  SharedDayPlan,
  WeatherSnapshot,
} from "./types";
import { normalizeSessionChoices, PLAN_STOP_ROLE_LABELS } from "./types";

const PLAN_ROLES = new Set<string>(Object.keys(PLAN_STOP_ROLE_LABELS));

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
    typeof v.description === "string" &&
    (v.source === "seed" || v.source === "favorite" || v.source === "osm")
  );
}

function isHome(v: unknown): v is HomeBase {
  if (!isRecord(v)) return false;
  return (
    typeof v.label === "string" &&
    typeof v.lat === "number" &&
    typeof v.lng === "number"
  );
}

function isPlanStop(v: unknown): v is PlanStop {
  if (!isRecord(v)) return false;
  return (
    typeof v.order === "number" &&
    typeof v.role === "string" &&
    PLAN_ROLES.has(v.role) &&
    typeof v.startLabel === "string" &&
    typeof v.endLabel === "string" &&
    isPlace(v.place) &&
    typeof v.travelFromPreviousMinutes === "number" &&
    typeof v.tip === "string"
  );
}

function isWeather(v: unknown): v is WeatherSnapshot | null {
  if (v === null) return true;
  if (!isRecord(v)) return false;
  return (
    typeof v.condition === "string" &&
    typeof v.temperatureC === "number" &&
    typeof v.precipitationProbability === "number" &&
    typeof v.description === "string" &&
    typeof v.fetchedAt === "string"
  );
}

/** 共有用にクライアントから送られた DayPlan を検証・正規化 */
export function parseDayPlan(raw: unknown): DayPlan | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.title !== "string" || raw.title.length > 80) return null;
  if (typeof raw.summary !== "string" || raw.summary.length > 400) return null;
  if (raw.duration !== "half" && raw.duration !== "full") return null;
  if (!isHome(raw.home)) return null;
  if (!isWeather(raw.weather)) return null;
  if (typeof raw.createdAt !== "string") return null;
  if (!Array.isArray(raw.stops) || raw.stops.length === 0 || raw.stops.length > 8) {
    return null;
  }
  if (!raw.stops.every(isPlanStop)) return null;

  let choices: SessionChoices;
  try {
    if (!isRecord(raw.choices)) return null;
    choices = normalizeSessionChoices(
      raw.choices as SessionChoices & {
        travelTimeRange?: SessionChoices["travelTimeRange"];
        foodCategories?: SessionChoices["foodCategories"];
        destination?: SessionChoices["destination"];
        timeWindow?: SessionChoices["timeWindow"];
        duration?: SessionChoices["duration"];
      },
    );
  } catch {
    return null;
  }
  if (
    !choices.family ||
    !Array.isArray(choices.family.members) ||
    choices.family.members.length === 0 ||
    !Array.isArray(choices.moods) ||
    choices.moods.length === 0
  ) {
    return null;
  }

  return {
    title: raw.title.trim(),
    summary: raw.summary.trim(),
    duration: raw.duration as Duration,
    home: raw.home,
    choices,
    weather: raw.weather,
    stops: (raw.stops as PlanStop[]).map((s, i) => ({
      ...s,
      order: i + 1,
      role: s.role as PlanStopRole,
    })),
    createdAt: raw.createdAt,
    ...(raw.generatedBy === "gemini" ||
    raw.generatedBy === "rules" ||
    raw.generatedBy === "claude"
      ? { generatedBy: raw.generatedBy }
      : {}),
    ...(typeof raw.model === "string" ? { model: raw.model.slice(0, 80) } : {}),
  };
}

export function parseSharedDayPlan(raw: unknown): SharedDayPlan | null {
  if (!isRecord(raw) || typeof raw.id !== "string") return null;
  const plan = parseDayPlan(raw);
  if (!plan) return null;
  return { ...plan, id: raw.id };
}

export function generatePlanId(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let id = "";
  for (let i = 0; i < bytes.length; i += 1) {
    id += alphabet[bytes[i]! % alphabet.length];
  }
  return id;
}
