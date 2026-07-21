"use client";

import type { HomeBase, Place, ScoredPlace, Transport } from "@/lib/types";
import { FOOD_CATEGORY_LABELS } from "@/lib/types";
import {
  distanceKm,
  estimateTravelMinutes,
  formatDistanceKm,
  formatTravelMinutes,
} from "@/lib/distance";
import {
  googleMapsDirectionsUrl,
  googleMapsSearchUrl,
} from "@/lib/googleMapsUrl";

type Props = {
  scored: ScoredPlace;
  rank: number;
  favorited: boolean;
  home?: HomeBase | null;
  transport?: Transport;
  onToggleFavorite: (place: Place) => void;
  onExclude: (place: Place) => void;
  onPick: (place: Place) => void;
  onAddToPlan?: (place: Place) => void;
};

const TAG_LABELS: Record<string, string> = {
  indoor: "屋内",
  outdoor: "屋外",
  "rainy-day": "雨OK",
  "stroller-ok": "ベビーカーOK",
  "kids-ok": "子どもOK",
  free: "無料",
  view: "景色",
  park: "公園",
  museum: "博物館",
  art: "アート",
  history: "歴史",
  nature: "自然",
  food: "グルメ",
  cafe: "カフェ",
  shopping: "ショッピング",
  mall: "モール",
  onsen: "温泉",
  playground: "遊具",
  zoo: "動物園",
  aquarium: "水族館",
  science: "科学",
  "hands-on": "体験",
};

function travelMode(transport?: Transport): "driving" | "transit" | "walking" {
  if (transport === "train") return "transit";
  if (transport === "walk") return "walking";
  return "driving";
}

const TRANSPORT_JA: Record<string, string> = {
  car: "車",
  train: "電車",
  walk: "徒歩",
};

export default function PlaceCard({
  scored,
  rank,
  favorited,
  home,
  transport,
  onToggleFavorite,
  onExclude,
  onPick,
  onAddToPlan,
}: Props) {
  const { place, reasons } = scored;
  const mapsUrl = googleMapsSearchUrl(place);
  const directionsUrl = googleMapsDirectionsUrl(
    place,
    travelMode(transport),
    home ? { lat: home.lat, lng: home.lng } : undefined,
  );

  const km = home ? distanceKm(home, place) : null;
  const travelMin =
    km != null && transport ? estimateTravelMinutes(km, transport) : null;

  return (
    <article className="surface-panel overflow-hidden transition-transform duration-200 active:scale-[0.99]">
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-start gap-3">
          <div
            className="shrink-0 flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--accent-soft)] font-display text-sm font-semibold tabular-nums text-[var(--accent-deep)]"
            aria-hidden
          >
            {String(rank).padStart(2, "0")}
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="font-display text-lg leading-snug text-[var(--ink)]">
              {place.name}
            </h3>
            <p className="mt-1 text-xs text-muted">
              {place.area}
              {typeof place.rating === "number"
                ? ` · ★${place.rating.toFixed(1)}`
                : ""}
              {typeof place.userRatingCount === "number" && place.userRatingCount > 0
                ? `(${place.userRatingCount})`
                : ""}
              {place.openNow === true ? " · 営業中" : ""}
              {place.openNow === false ? " · 時間外の可能性" : ""}
            </p>
            {km != null ? (
              <p className="mt-0.5 text-xs text-muted tabular-nums">
                {home?.label || "拠点"}から{formatDistanceKm(km)}
                {travelMin != null && transport
                  ? ` · ${TRANSPORT_JA[transport] ?? ""}で${formatTravelMinutes(travelMin)}`
                  : ""}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => onToggleFavorite(place)}
            className="shrink-0 min-h-11 px-1 text-sm font-medium text-[var(--accent)] active:opacity-70"
            aria-label={favorited ? "お気に入り解除" : "お気に入り追加"}
          >
            {favorited ? "保存済" : "保存"}
          </button>
        </div>

        {place.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={place.photoUrl}
            alt=""
            className="mt-3 h-36 w-full object-cover rounded-[var(--radius-md)]"
            loading="lazy"
          />
        ) : null}

        <p className="mt-3 text-sm leading-relaxed text-[var(--ink-muted)]">
          {place.description}
        </p>

        {reasons.length > 0 ? (
          <p className="mt-3 text-xs leading-relaxed text-muted">
            {reasons.slice(0, 2).join(" · ")}
          </p>
        ) : null}

        {(place.foodCategories?.length || place.tags.length) ? (
          <p className="mt-2 text-xs text-muted">
            {[
              ...(place.foodCategories ?? [])
                .map((c) => FOOD_CATEGORY_LABELS[c])
                .filter(Boolean)
                .slice(0, 3),
              ...place.tags
                .filter((t) => TAG_LABELS[t])
                .slice(0, 4)
                .map((t) => TAG_LABELS[t]),
            ].join(" · ")}
          </p>
        ) : null}

        <div className="mt-3 flex items-center gap-4">
          <button
            type="button"
            onClick={() => onExclude(place)}
            className="text-xs text-muted underline-offset-2 hover:underline min-h-11"
          >
            提案から外す
          </button>
          <button
            type="button"
            onClick={() => onPick(place)}
            className="text-xs text-muted underline-offset-2 hover:underline min-h-11"
          >
            行ったことある
          </button>
        </div>
      </div>

      <div className="grid grid-cols-3 border-t border-[var(--line)]">
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-12 flex items-center justify-center text-sm font-medium text-[var(--ink)] active:bg-[var(--accent-soft)]"
        >
          地図
        </a>
        <a
          href={directionsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-12 flex items-center justify-center text-sm font-medium text-[var(--ink)] border-x border-[var(--line)] active:bg-[var(--accent-soft)]"
        >
          ナビ
        </a>
        {onAddToPlan ? (
          <button
            type="button"
            onClick={() => onAddToPlan(place)}
            className="min-h-12 flex items-center justify-center text-sm font-semibold text-[var(--accent)] active:bg-[var(--accent-soft)]"
          >
            プランに入れる
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onPick(place)}
            className="min-h-12 flex items-center justify-center text-sm font-semibold text-[var(--accent)] active:bg-[var(--accent-soft)]"
          >
            行った
          </button>
        )}
      </div>
    </article>
  );
}
