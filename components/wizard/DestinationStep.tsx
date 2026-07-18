"use client";

import Chip from "./Chip";
import type { DestinationRegion } from "@/lib/types";
import { DESTINATION_PRESETS } from "@/lib/types";

type Props = {
  selected: DestinationRegion | null;
  onChange: (destination: DestinationRegion | null) => void;
};

export default function DestinationStep({ selected, onChange }: Props) {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xs tracking-wider text-muted mb-3">まずはここから</h2>
        <Chip
          selected={selected === null}
          onClick={() => onChange(null)}
          fullWidth
        >
          拠点の近く
        </Chip>
        <p className="mt-2 text-xs text-muted leading-relaxed">
          設定の自宅・拠点の周辺でプランを組み立てます
        </p>
      </div>

      <div>
        <h2 className="text-xs tracking-wider text-muted mb-3">行きたい地域</h2>
        <div className="grid grid-cols-2 gap-2.5">
          {DESTINATION_PRESETS.map((region) => (
            <Chip
              key={region.id}
              selected={selected?.id === region.id}
              onClick={() => onChange(region)}
            >
              {region.label}
            </Chip>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted leading-relaxed">
          選んだ地域の周辺スポットから、希望の時間帯でAIがプランを組み立てます
        </p>
      </div>
    </div>
  );
}
