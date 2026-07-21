"use client";

import { useMemo, useState } from "react";
import Chip from "./Chip";
import TimeWindowControls from "./TimeWindowControls";
import TravelTimeRangeSlider from "./TravelTimeRangeSlider";
import { formatTravelMinutes } from "@/lib/distance";
import { shouldPreferIndoor } from "@/lib/weather";
import type {
  Budget,
  DayTimeWindow,
  Transport,
  TravelTimeRange,
  WeatherSnapshot,
} from "@/lib/types";
import { TRAVEL_TIME_LIMITS, formatTargetDateLabel, toDateISO } from "@/lib/types";

type Props = {
  targetDate: string;
  timeWindow: DayTimeWindow;
  budget: Budget;
  transport: Transport;
  travelTimeRange: TravelTimeRange;
  preferIndoor: boolean;
  /** 行き先名。あると移動時間を「行き先周辺の探索範囲」として表示 */
  destinationLabel?: string | null;
  weather: WeatherSnapshot | null;
  weatherLoading: boolean;
  weatherError: string | null;
  onRetryWeather: () => void;
  onChange: (next: {
    targetDate?: string;
    timeWindow?: DayTimeWindow;
    budget?: Budget;
    transport?: Transport;
    travelTimeRange?: TravelTimeRange;
    preferIndoor?: boolean;
  }) => void;
};

const BUDGET_OPTS: { value: Budget; label: string }[] = [
  { value: "free", label: "無料中心" },
  { value: "low", label: "〜3,000円/人" },
  { value: "medium", label: "〜6,000円/人" },
  { value: "high", label: "気にしない" },
];

const TRANSPORT_OPTS: { value: Transport; label: string }[] = [
  { value: "car", label: "車" },
  { value: "train", label: "電車" },
  { value: "walk", label: "徒歩・自転車" },
];

const TRAVEL_PRESETS: { label: string; maxMinutes: number }[] = [
  { label: "〜30分", maxMinutes: 30 },
  { label: "〜60分", maxMinutes: 60 },
  { label: "〜90分", maxMinutes: 90 },
  { label: "制限なし", maxMinutes: TRAVEL_TIME_LIMITS.max },
];

/** 今日・明日・次の土日（重複除去、最大4つ） */
function buildDateOptions(): string[] {
  const out: string[] = [];
  const today = new Date();
  const push = (d: Date) => {
    const iso = toDateISO(d);
    if (!out.includes(iso)) out.push(iso);
  };
  push(today);
  push(new Date(today.getTime() + 24 * 60 * 60 * 1000));
  for (const targetDay of [6, 0]) {
    const d = new Date(today);
    const diff = (targetDay - d.getDay() + 7) % 7;
    d.setDate(d.getDate() + diff);
    push(d);
  }
  return out.slice(0, 4);
}

export default function ConstraintsStep({
  targetDate,
  timeWindow,
  budget,
  transport,
  travelTimeRange,
  preferIndoor,
  destinationLabel = null,
  weather,
  weatherLoading,
  weatherError,
  onRetryWeather,
  onChange,
}: Props) {
  const dateOptions = useMemo(() => buildDateOptions(), []);
  const [showDetailRange, setShowDetailRange] = useState(
    travelTimeRange.minMinutes > TRAVEL_TIME_LIMITS.min,
  );

  const presetActive = (maxMinutes: number) =>
    travelTimeRange.minMinutes === TRAVEL_TIME_LIMITS.min &&
    travelTimeRange.maxMinutes === maxMinutes;

  const rangeLabel =
    travelTimeRange.minMinutes <= TRAVEL_TIME_LIMITS.min &&
    travelTimeRange.maxMinutes >= TRAVEL_TIME_LIMITS.max
      ? "制限なし"
      : `${travelTimeRange.minMinutes > 0 ? `${formatTravelMinutes(travelTimeRange.minMinutes)}〜` : "〜"}${formatTravelMinutes(travelTimeRange.maxMinutes)}`;

  const weatherPlaceLabel = destinationLabel ?? "拠点周辺";

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xs tracking-wider text-muted mb-3">いつ行く？</h2>
        <div className="grid grid-cols-2 gap-2.5">
          {dateOptions.map((iso) => (
            <Chip
              key={iso}
              selected={targetDate === iso}
              onClick={() => onChange({ targetDate: iso })}
            >
              {formatTargetDateLabel(iso)}
            </Chip>
          ))}
        </div>
        <div className="mt-3 min-h-11 flex items-center">
          {weatherLoading ? (
            <p className="text-xs text-muted animate-[softPulse_1.6s_ease-in-out_infinite]">
              {weatherPlaceLabel}・{formatTargetDateLabel(targetDate)}の天気を確認中…
            </p>
          ) : weather ? (
            <p className="text-sm text-[var(--ink)]">
              <span className="text-xs text-muted mr-2">{weatherPlaceLabel}</span>
              <span className="font-medium">{weather.description}</span>
              <span className="text-muted text-xs ml-2 tabular-nums">
                {typeof weather.temperatureMinC === "number"
                  ? `${weather.temperatureC}℃/${weather.temperatureMinC}℃`
                  : `${weather.temperatureC}℃`}
                {" · 降水"}
                {weather.precipitationProbability}%
              </span>
            </p>
          ) : (
            <p className="text-xs text-[var(--warm)]">
              {weatherError ?? "天気を取得できませんでした"}
              <button
                type="button"
                onClick={onRetryWeather}
                className="btn-text ml-2 min-h-11 inline-flex items-center"
              >
                再試行
              </button>
              <span className="text-muted ml-1">（天気なしでも作れます）</span>
            </p>
          )}
        </div>
      </div>

      <div>
        <h2 className="text-xs tracking-wider text-muted mb-3">何時から何時まで？</h2>
        <TimeWindowControls
          value={timeWindow}
          onChange={(timeWindow) => onChange({ timeWindow })}
        />
      </div>

      <div>
        <h2 className="text-xs tracking-wider text-muted mb-3">予算</h2>
        <div className="grid grid-cols-2 gap-2.5">
          {BUDGET_OPTS.map((opt) => (
            <Chip
              key={opt.value}
              selected={budget === opt.value}
              onClick={() => onChange({ budget: opt.value })}
            >
              {opt.label}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <h2 className="text-xs tracking-wider text-muted mb-3">移動手段</h2>
        <div className="grid grid-cols-3 gap-2.5">
          {TRANSPORT_OPTS.map((opt) => (
            <Chip
              key={opt.value}
              selected={transport === opt.value}
              onClick={() => onChange({ transport: opt.value })}
            >
              {opt.label}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <div className="flex items-baseline justify-between mb-3">
          <h2 className="text-xs tracking-wider text-muted">
            {destinationLabel
              ? `${destinationLabel}周辺をどこまで探す？`
              : "移動時間の上限"}
          </h2>
          <span className="text-xs text-[var(--accent)] font-semibold tabular-nums">
            {rangeLabel}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          {TRAVEL_PRESETS.map((preset) => (
            <Chip
              key={preset.label}
              selected={presetActive(preset.maxMinutes) && !showDetailRange}
              onClick={() => {
                setShowDetailRange(false);
                onChange({
                  travelTimeRange: {
                    minMinutes: TRAVEL_TIME_LIMITS.min,
                    maxMinutes: preset.maxMinutes,
                  },
                });
              }}
            >
              {preset.label}
            </Chip>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowDetailRange((v) => !v)}
          className="btn-text mt-2 min-h-11 inline-flex items-center"
        >
          {showDetailRange ? "詳細設定を閉じる" : "詳細設定（最短も指定）"}
        </button>
        {showDetailRange ? (
          <div className="mt-2">
            <TravelTimeRangeSlider
              transport={transport}
              value={travelTimeRange}
              onChange={(travelTimeRange) => onChange({ travelTimeRange })}
            />
          </div>
        ) : null}
      </div>

      <div>
        <h2 className="text-xs tracking-wider text-muted mb-3">場所の希望</h2>
        <div className="grid grid-cols-2 gap-2.5">
          <Chip
            selected={!preferIndoor}
            onClick={() => onChange({ preferIndoor: false })}
          >
            屋内外こだわらない
          </Chip>
          <Chip
            selected={preferIndoor}
            onClick={() => onChange({ preferIndoor: true })}
          >
            室内中心がいい
          </Chip>
        </div>
        {weather && shouldPreferIndoor(weather) ? (
          <p className="mt-3 text-xs text-muted leading-relaxed">
            {formatTargetDateLabel(targetDate)}は雨・雪の気配があるため、室内寄りを提案しています。変更もできます。
          </p>
        ) : null}
      </div>
    </div>
  );
}
