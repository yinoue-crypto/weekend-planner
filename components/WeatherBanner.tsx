"use client";

import { useEffect, useState } from "react";
import { fetchWeather } from "@/lib/weather";
import type { HomeBase, WeatherSnapshot } from "@/lib/types";

type Props = {
  home: HomeBase;
};

export default function WeatherBanner({ home }: Props) {
  const [snapshot, setSnapshot] = useState<WeatherSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    setSnapshot(null);
    setError(null);
    fetchWeather(home.lat, home.lng, ac.signal)
      .then(setSnapshot)
      .catch((err) => {
        if (ac.signal.aborted) return;
        setError(err instanceof Error ? err.message : "天気の取得に失敗");
      });
    return () => ac.abort();
  }, [home.lat, home.lng]);

  if (error) {
    return (
      <p className="text-sm text-muted">
        天気を取得できませんでした
      </p>
    );
  }

  if (!snapshot) {
    return (
      <p className="text-sm text-muted animate-[softPulse_1.6s_ease-in-out_infinite]">
        天気を取得中…
      </p>
    );
  }

  return (
    <div className="flex items-end justify-between gap-4">
      <div>
        <p className="text-xs font-semibold tracking-wider text-[var(--accent-deep)]">
          {home.label} · 今日
        </p>
        <p className="mt-1 font-display text-xl text-[var(--ink)]">
          {snapshot.description}
        </p>
      </div>
      <div className="text-right rounded-[var(--radius-md)] bg-[var(--pop-soft)] px-3 py-2">
        <p className="font-display text-2xl tabular-nums text-[var(--ink)]">
          {snapshot.temperatureC}
          <span className="ml-0.5 text-base text-muted">℃</span>
        </p>
        <p className="mt-0.5 text-xs font-medium text-muted tabular-nums">
          降水 {snapshot.precipitationProbability}%
        </p>
      </div>
    </div>
  );
}
