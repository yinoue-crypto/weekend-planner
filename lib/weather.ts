import type { WeatherCondition, WeatherSnapshot } from "./types";
import { toDateISO } from "./types";

/**
 * WMO weather code groupings.
 * https://open-meteo.com/en/docs
 */
function codeToCondition(code: number): WeatherCondition {
  if (code === 0) return "clear";
  if (code >= 1 && code <= 3) return "cloudy";
  if (code >= 45 && code <= 48) return "cloudy";
  if (
    (code >= 51 && code <= 67) ||
    (code >= 80 && code <= 82) ||
    code === 95 ||
    code === 96 ||
    code === 99
  )
    return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  return "unknown";
}

function codeToDescription(code: number): string {
  if (code === 0) return "快晴";
  if (code === 1) return "晴れ";
  if (code === 2) return "晴れ時々曇り";
  if (code === 3) return "曇り";
  if (code >= 45 && code <= 48) return "霧";
  if (code >= 51 && code <= 55) return "霧雨";
  if (code >= 61 && code <= 65) return "雨";
  if (code === 66 || code === 67) return "凍雨";
  if (code >= 71 && code <= 77) return "雪";
  if (code >= 80 && code <= 82) return "にわか雨";
  if (code === 85 || code === 86) return "にわか雪";
  if (code === 95) return "雷雨";
  if (code === 96 || code === 99) return "雷雨(雹)";
  return "不明";
}

type DailyForecast = {
  time?: string[];
  weather_code?: number[];
  temperature_2m_max?: number[];
  temperature_2m_min?: number[];
  precipitation_probability_max?: number[];
};

async function fetchDaily(
  lat: number,
  lng: number,
  days: number,
  signal?: AbortSignal,
): Promise<DailyForecast> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lng));
  url.searchParams.set(
    "daily",
    "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
  );
  url.searchParams.set("timezone", "Asia/Tokyo");
  url.searchParams.set("forecast_days", String(days));

  const res = await fetch(url.toString(), { signal });
  if (!res.ok) {
    throw new Error(`Open-Meteo error: ${res.status}`);
  }
  const data = (await res.json()) as { daily?: DailyForecast };
  return data.daily ?? {};
}

function snapshotFromDaily(daily: DailyForecast, index: number): WeatherSnapshot {
  const code = daily.weather_code?.[index] ?? -1;
  const max = daily.temperature_2m_max?.[index];
  const min = daily.temperature_2m_min?.[index];
  return {
    condition: codeToCondition(code),
    temperatureC: Math.round(max ?? 0),
    temperatureMinC: typeof min === "number" ? Math.round(min) : undefined,
    precipitationProbability: daily.precipitation_probability_max?.[index] ?? 0,
    description: codeToDescription(code),
    fetchedAt: new Date().toISOString(),
    dateISO: daily.time?.[index],
  };
}

/** 今日の予報（後方互換） */
export async function fetchWeather(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<WeatherSnapshot> {
  const daily = await fetchDaily(lat, lng, 1, signal);
  return snapshotFromDaily(daily, 0);
}

/**
 * 対象日 (YYYY-MM-DD、7日先まで) の予報。
 * 「金曜の夜に土曜のプランを立てる」ための中核。
 */
export async function fetchWeatherForDate(
  lat: number,
  lng: number,
  dateISO: string,
  signal?: AbortSignal,
): Promise<WeatherSnapshot> {
  const daily = await fetchDaily(lat, lng, 7, signal);
  const index = daily.time?.indexOf(dateISO) ?? -1;
  return snapshotFromDaily(daily, index >= 0 ? index : 0);
}

/** 直近7日ぶんの日別予報（ホームの週末チラ見せ用） */
export async function fetchWeekForecast(
  lat: number,
  lng: number,
  signal?: AbortSignal,
): Promise<WeatherSnapshot[]> {
  const daily = await fetchDaily(lat, lng, 7, signal);
  const count = daily.time?.length ?? 0;
  return Array.from({ length: count }, (_, i) => snapshotFromDaily(daily, i));
}

export function weatherIcon(condition: WeatherCondition): string {
  switch (condition) {
    case "clear":
      return "☀️";
    case "cloudy":
      return "☁️";
    case "rain":
      return "☔";
    case "snow":
      return "❄️";
    default:
      return "🌤️";
  }
}

export function shouldPreferIndoor(snapshot: WeatherSnapshot | null): boolean {
  if (!snapshot) return false;
  if (snapshot.condition === "rain" || snapshot.condition === "snow") return true;
  if (snapshot.precipitationProbability >= 60) return true;
  return false;
}

/** 予報が古い（3時間超）または対象日と違う日付なら再取得すべき */
export function weatherIsStale(
  snapshot: WeatherSnapshot | null,
  targetDateISO: string,
): boolean {
  if (!snapshot) return true;
  if (snapshot.dateISO && snapshot.dateISO !== targetDateISO) return true;
  if (!snapshot.dateISO && targetDateISO !== toDateISO(new Date())) return true;
  const fetched = Date.parse(snapshot.fetchedAt);
  if (!Number.isFinite(fetched)) return true;
  return Date.now() - fetched > 3 * 60 * 60 * 1000;
}
