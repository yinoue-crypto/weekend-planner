"use client";

import Chip from "./Chip";
import TravelTimeRangeSlider from "./TravelTimeRangeSlider";
import type { Budget, Duration, Transport, TravelTimeRange } from "@/lib/types";

type Props = {
  duration: Duration;
  budget: Budget;
  transport: Transport;
  travelTimeRange: TravelTimeRange;
  /** 行き先名。あると移動時間スライダーを域内探索向けの文言に */
  destinationLabel?: string | null;
  onChange: (next: {
    duration?: Duration;
    budget?: Budget;
    transport?: Transport;
    travelTimeRange?: TravelTimeRange;
  }) => void;
};

const DURATION_OPTS: { value: Duration; label: string }[] = [
  { value: "half", label: "半日（〜4時間）" },
  { value: "full", label: "1日たっぷり" },
];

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

export default function ConstraintsStep({
  duration,
  budget,
  transport,
  travelTimeRange,
  destinationLabel = null,
  onChange,
}: Props) {
  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xs tracking-wider text-muted mb-3">時間</h2>
        <div className="grid grid-cols-2 gap-2.5">
          {DURATION_OPTS.map((opt) => (
            <Chip
              key={opt.value}
              selected={duration === opt.value}
              onClick={() => onChange({ duration: opt.value })}
            >
              {opt.label}
            </Chip>
          ))}
        </div>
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

      <TravelTimeRangeSlider
        transport={transport}
        value={travelTimeRange}
        destinationLabel={destinationLabel}
        onChange={(travelTimeRange) => onChange({ travelTimeRange })}
      />
    </div>
  );
}
