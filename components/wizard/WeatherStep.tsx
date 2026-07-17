"use client";

import { useEffect, useState } from "react";
import Chip from "./Chip";
import { fetchWeather, shouldPreferIndoor } from "@/lib/weather";
import type { HomeBase, WeatherSnapshot } from "@/lib/types";

type Props = {
  home: HomeBase;
  preferIndoor: boolean;
  onChange: (next: { preferIndoor: boolean; weather: WeatherSnapshot | null }) => void;
};

export default function WeatherStep({ home, preferIndoor, onChange }: Props) {
  const [snapshot, setSnapshot] = useState<WeatherSnapshot | null>(null);
  const [autoApplied, setAutoApplied] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    fetchWeather(home.lat, home.lng, ac.signal)
      .then((w) => {
        setSnapshot(w);
        if (!autoApplied) {
          const suggested = shouldPreferIndoor(w);
          onChange({ preferIndoor: suggested, weather: w });
          setAutoApplied(true);
        } else {
          onChange({ preferIndoor, weather: w });
        }
      })
      .catch(() => {
        onChange({ preferIndoor, weather: null });
      });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home.lat, home.lng]);

  return (
    <div className="space-y-8">
      {snapshot ? (
        <div className="border-y border-[var(--line)] py-8 text-center animate-rise">
          <p className="text-xs tracking-wider text-muted">{home.label}</p>
          <p className="mt-3 font-display text-3xl text-[var(--ink)]">
            {snapshot.description}
          </p>
          <p className="mt-2 text-sm text-muted tabular-nums">
            {snapshot.temperatureC}℃ · 降水 {snapshot.precipitationProbability}%
          </p>
        </div>
      ) : (
        <div className="py-10 text-center text-sm text-muted animate-[softPulse_1.6s_ease-in-out_infinite]">
          天気を取得中…
        </div>
      )}

      <div>
        <h2 className="text-xs tracking-wider text-muted mb-3">場所の希望</h2>
        <div className="grid grid-cols-2 gap-2.5">
          <Chip
            selected={!preferIndoor}
            onClick={() => onChange({ preferIndoor: false, weather: snapshot })}
          >
            屋内外こだわらない
          </Chip>
          <Chip
            selected={preferIndoor}
            onClick={() => onChange({ preferIndoor: true, weather: snapshot })}
          >
            室内中心がいい
          </Chip>
        </div>
        {snapshot && shouldPreferIndoor(snapshot) ? (
          <p className="mt-3 text-xs text-muted leading-relaxed">
            雨・雪の気配があるため、室内寄りを提案しています。変更もできます。
          </p>
        ) : null}
      </div>
    </div>
  );
}
