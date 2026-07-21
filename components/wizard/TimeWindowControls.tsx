"use client";

import type { DayTimeWindow } from "@/lib/types";
import {
  DAY_TIME_LIMITS,
  formatDurationHoursLabel,
  formatMinutesToTime,
  parseTimeToMinutes,
  timeWindowDurationMinutes,
  withTimeWindowDurationMinutes,
  withTimeWindowEnd,
  withTimeWindowStart,
} from "@/lib/types";

type Props = {
  value: DayTimeWindow;
  onChange: (next: DayTimeWindow) => void;
};

function buildTimeOptions(fromMinutes: number, toMinutes: number): string[] {
  const { stepMinutes } = DAY_TIME_LIMITS;
  const out: string[] = [];
  for (let m = fromMinutes; m <= toMinutes; m += stepMinutes) {
    out.push(formatMinutesToTime(m));
  }
  return out;
}

export default function TimeWindowControls({ value, onChange }: Props) {
  const {
    earliestMinutes,
    latestMinutes,
    minDurationMinutes,
    maxDurationMinutes,
    stepMinutes,
  } = DAY_TIME_LIMITS;

  const durationMinutes = timeWindowDurationMinutes(value);
  const startMinutes = parseTimeToMinutes(value.startTime) ?? earliestMinutes;
  const endMinutes = parseTimeToMinutes(value.endTime) ?? latestMinutes;

  const startOptions = buildTimeOptions(
    earliestMinutes,
    latestMinutes - minDurationMinutes,
  );
  const endOptions = buildTimeOptions(
    startMinutes + minDurationMinutes,
    latestMinutes,
  );

  const span = maxDurationMinutes - minDurationMinutes || 1;
  const durationPct =
    ((durationMinutes - minDurationMinutes) / span) * 100;

  return (
    <div className="space-y-5">
      <div className="border border-[var(--line)] rounded-[var(--radius-lg)] bg-[color-mix(in_srgb,var(--paper)_75%,transparent)] px-4 py-4">
        <div className="flex items-baseline justify-between gap-2 mb-4">
          <p className="text-xs tracking-wider text-muted">かけたい時間</p>
          <p className="text-sm font-semibold text-[var(--accent)] tabular-nums">
            {formatDurationHoursLabel(durationMinutes)}
          </p>
        </div>

        <div className="relative h-10 mx-1">
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-1 rounded-full bg-[var(--line)]" />
          <div
            className="absolute top-1/2 -translate-y-1/2 h-1 rounded-full bg-[var(--accent)]"
            style={{ left: 0, width: `${Math.max(durationPct, 0)}%` }}
          />
          <input
            type="range"
            min={minDurationMinutes}
            max={maxDurationMinutes}
            step={stepMinutes}
            value={durationMinutes}
            onChange={(e) =>
              onChange(
                withTimeWindowDurationMinutes(value, Number(e.target.value)),
              )
            }
            className="travel-time-range absolute inset-x-0 w-full h-10 appearance-none bg-transparent pointer-events-none [&::-webkit-slider-thumb]:pointer-events-auto [&::-moz-range-thumb]:pointer-events-auto z-20"
            aria-label="かけたい時間"
          />
        </div>

        <div className="flex justify-between text-xs text-muted mt-1 tabular-nums">
          <span>{formatDurationHoursLabel(minDurationMinutes)}</span>
          <span>{formatDurationHoursLabel(maxDurationMinutes)}</span>
        </div>
      </div>

      <div>
        <h2 className="text-xs tracking-wider text-muted mb-3">
          何時から何時まで
        </h2>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
          <label className="block">
            <span className="sr-only">開始時刻</span>
            <select
              value={value.startTime}
              onChange={(e) =>
                onChange(withTimeWindowStart(value, e.target.value))
              }
              className="w-full min-h-11 rounded-[var(--radius-md)] border border-[var(--line)] bg-[color-mix(in_srgb,var(--paper)_80%,transparent)] px-3 text-sm font-medium text-[var(--ink)]"
            >
              {startOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <span className="text-sm text-muted tabular-nums" aria-hidden>
            〜
          </span>
          <label className="block">
            <span className="sr-only">終了時刻</span>
            <select
              value={
                endOptions.includes(value.endTime)
                  ? value.endTime
                  : formatMinutesToTime(endMinutes)
              }
              onChange={(e) =>
                onChange(withTimeWindowEnd(value, e.target.value))
              }
              className="w-full min-h-11 rounded-[var(--radius-md)] border border-[var(--line)] bg-[color-mix(in_srgb,var(--paper)_80%,transparent)] px-3 text-sm font-medium text-[var(--ink)]"
            >
              {endOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-2 text-xs text-muted leading-relaxed">
          この時間帯で回れるコースを探します。かけたい時間を動かすと終了時刻が連動します。
        </p>
      </div>
    </div>
  );
}
