"use client";

import { formatDistanceFromHome } from "@/lib/distance";
import { googleMapsSearchUrl } from "@/lib/googleMapsUrl";
import { formatVisitedAt, groupVisitsByRegion } from "@/lib/visits";
import type { HomeBase, VisitRecord } from "@/lib/types";

type Props = {
  visits: VisitRecord[];
  home: HomeBase;
  onRemove?: (placeId: string) => void;
  compact?: boolean;
  grouped?: boolean;
};

function VisitRow({
  v,
  home,
  onRemove,
  compact,
}: {
  v: VisitRecord;
  home: HomeBase;
  onRemove?: (placeId: string) => void;
  compact?: boolean;
}) {
  const distanceLabel = formatDistanceFromHome(home, v);
  return (
    <li
      className={[
        "flex items-center gap-3 rounded-[var(--radius-md)] border border-[var(--line)] bg-[var(--surface)]",
        compact ? "px-3 py-2.5" : "px-4 py-3",
      ].join(" ")}
    >
      <div className="shrink-0 w-9 h-9 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center text-base">
        ✓
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-medium text-[var(--ink)] truncate">
          {v.placeName}
        </div>
        <div className="text-xs text-muted">
          {formatVisitedAt(v.visitedAt)}
          {distanceLabel ? <> · {distanceLabel}</> : null}
        </div>
      </div>
      <div className="flex shrink-0 gap-1">
        {v.lat !== 0 || v.lng !== 0 ? (
          <a
            href={googleMapsSearchUrl({
              name: v.placeName,
              area: v.placeArea,
              lat: v.lat,
              lng: v.lng,
            })}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs px-2 min-h-11 flex items-center text-[var(--accent)] font-medium"
          >
            地図
          </a>
        ) : null}
        {onRemove ? (
          <button
            type="button"
            onClick={() => onRemove(v.placeId)}
            className="text-xs px-2 min-h-11 text-muted active:opacity-70"
            aria-label={`${v.placeName}を行ったリストから削除`}
          >
            削除
          </button>
        ) : null}
      </div>
    </li>
  );
}

export default function VisitedList({ visits, home, onRemove, compact, grouped }: Props) {
  if (visits.length === 0) {
    return (
      <p className="text-sm text-muted py-2">
        まだ記録がありません。プランや候補で「行った」を押すとここに追加されます。
      </p>
    );
  }

  if (grouped) {
    const groups = groupVisitsByRegion(visits);
    return (
      <div className="space-y-4">
        {groups.map((g) => (
          <section key={g.region}>
            <h3 className="text-sm font-medium text-[var(--ink)] mb-2 flex items-center gap-2">
              <span>{g.region}</span>
              <span className="text-xs text-muted">{g.visits.length}件</span>
            </h3>
            <ul className="space-y-2">
              {g.visits.map((v) => (
                <VisitRow key={v.placeId} v={v} home={home} onRemove={onRemove} compact={compact} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  return (
    <ul className="space-y-2">
      {visits.map((v) => (
        <VisitRow key={v.placeId} v={v} home={home} onRemove={onRemove} compact={compact} />
      ))}
    </ul>
  );
}
