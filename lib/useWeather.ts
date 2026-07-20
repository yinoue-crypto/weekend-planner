"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { fetchWeatherForDate } from "./weather";
import type { HomeBase, WeatherSnapshot } from "./types";

type UseWeatherResult = {
  weather: WeatherSnapshot | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
};

/**
 * 拠点 × 対象日の天気を取得するフック。
 * ウィザードの1歩目から先読みしておき、最終ステップで待たせない。
 */
export function useWeather(home: HomeBase, targetDateISO: string): UseWeatherResult {
  const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    abortRef.current?.abort();
    abortRef.current = ac;
    setLoading(true);
    setError(null);

    fetchWeatherForDate(home.lat, home.lng, targetDateISO, ac.signal)
      .then((w) => {
        if (ac.signal.aborted) return;
        setWeather(w);
        setLoading(false);
      })
      .catch((e) => {
        if (ac.signal.aborted) return;
        setWeather(null);
        setLoading(false);
        setError(
          e instanceof Error && e.name !== "AbortError"
            ? "天気を取得できませんでした"
            : "天気を取得できませんでした",
        );
      });

    return () => ac.abort();
  }, [home.lat, home.lng, targetDateISO, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { weather, loading, error, retry };
}
