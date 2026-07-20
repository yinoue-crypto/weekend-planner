"use client";

import { useEffect, useState } from "react";
import { fetchWeekForecast, weatherIcon } from "@/lib/weather";
import type { HomeBase, WeatherSnapshot } from "@/lib/types";

type Props = {
  home: HomeBase;
};

function dayLabel(dateISO: string | undefined, index: number): string {
  if (index === 0) return "今日";
  if (!dateISO) return "";
  const [y, m, d] = dateISO.split("-").map(Number);
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
  const youbi = ["日", "月", "火", "水", "木", "金", "土"][date.getDay()];
  if (index === 1) return `明日(${youbi})`;
  return `${m}/${d}(${youbi})`;
}

/** 今日 + 直近の土日（今日が週末なら今日・明日を含む）を最大3枠 */
function pickDisplayDays(week: WeatherSnapshot[]): { snap: WeatherSnapshot; label: string }[] {
  const out: { snap: WeatherSnapshot; label: string }[] = [];
  week.forEach((snap, i) => {
    if (out.length >= 3) return;
    if (!snap.dateISO) return;
    const [y, m, d] = snap.dateISO.split("-").map(Number);
    const dow = new Date(y!, (m ?? 1) - 1, d ?? 1).getDay();
    const isWeekend = dow === 0 || dow === 6;
    if (i === 0 || isWeekend) {
      out.push({ snap, label: dayLabel(snap.dateISO, i) });
    }
  });
  return out;
}

export default function WeatherBanner({ home }: Props) {
  const [week, setWeek] = useState<WeatherSnapshot[] | null>(null);
  const [error, setError] = useState<boolean>(false);

  useEffect(() => {
    const ac = new AbortController();
    setWeek(null);
    setError(false);
    fetchWeekForecast(home.lat, home.lng, ac.signal)
      .then((w) => setWeek(w))
      .catch(() => {
        if (!ac.signal.aborted) setError(true);
      });
    return () => ac.abort();
  }, [home.lat, home.lng]);

  if (error) {
    return <p className="text-sm text-muted">天気を取得できませんでした</p>;
  }

  if (!week) {
    return (
      <p className="text-sm text-muted animate-[softPulse_1.6s_ease-in-out_infinite]">
        天気を取得中…
      </p>
    );
  }

  const days = pickDisplayDays(week);
  if (days.length === 0) {
    return null;
  }

  return (
    <div className="border-t border-[var(--line)] pt-6">
      <p className="text-xs tracking-wider text-muted mb-3">{home.label}の空もよう</p>
      <div className="grid grid-cols-3 gap-2">
        {days.map(({ snap, label }) => (
          <div
            key={snap.dateISO ?? label}
            className="rounded-[var(--radius-md)] border border-[var(--line)] px-3 py-3 text-center"
          >
            <p className="text-xs text-muted">{label}</p>
            <p className="mt-1 text-lg" aria-hidden>
              {weatherIcon(snap.condition)}
            </p>
            <p className="mt-0.5 text-xs text-[var(--ink)] leading-tight">
              {snap.description}
            </p>
            <p className="mt-1 text-xs text-muted tabular-nums">
              {snap.temperatureC}℃
              {typeof snap.temperatureMinC === "number"
                ? `/${snap.temperatureMinC}℃`
                : ""}
            </p>
            <p className="text-[10px] text-muted tabular-nums">
              降水{snap.precipitationProbability}%
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
