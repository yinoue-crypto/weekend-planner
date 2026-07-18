import { distanceKm, formatTravelMinutes } from "@/lib/distance";
import {
  googleMapsDirectionsUrl,
  googleMapsSearchUrl,
  googleMapsMultiStopUrl,
} from "@/lib/googleMapsUrl";
import type { DayPlan, Place, Transport } from "@/lib/types";
import {
  PLAN_STOP_ROLE_LABELS,
  formatDurationHoursLabel,
  normalizeTimeWindow,
  timeWindowDurationMinutes,
} from "@/lib/types";

type Props = {
  plan: DayPlan;
  onToggleFavorite?: (place: Place) => void;
  favoritedIds?: Set<string>;
  onPick?: (place: Place) => void;
  shareBusy?: boolean;
  shareUrl?: string | null;
  shareError?: string | null;
  onShare?: () => void;
  readOnly?: boolean;
};

function travelMode(transport: Transport): "driving" | "transit" | "walking" {
  if (transport === "train") return "transit";
  if (transport === "walk") return "walking";
  return "driving";
}

export default function DayPlanView({
  plan,
  onToggleFavorite,
  favoritedIds,
  onPick,
  shareBusy,
  shareUrl,
  shareError,
  onShare,
  readOnly = false,
}: Props) {
  const mode = travelMode(plan.choices.transport);
  const multiUrl =
    plan.stops.length >= 2
      ? googleMapsMultiStopUrl(
          plan.stops.map((s) => ({ lat: s.place.lat, lng: s.place.lng })),
          mode,
        )
      : null;
  const timeWindow = normalizeTimeWindow(
    plan.choices.timeWindow,
    plan.duration,
  );
  const hoursLabel = formatDurationHoursLabel(
    timeWindowDurationMinutes(timeWindow),
  );

  return (
    <section className="animate-rise surface-panel overflow-hidden">
      <div className="px-5 pt-6 pb-5 border-b border-[var(--line)]">
        <p className="inline-flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wide">
          <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-[var(--accent-deep)]">
            {timeWindow.startTime}〜{timeWindow.endTime}
          </span>
          <span className="rounded-full bg-[var(--warm-soft)] px-2.5 py-1 text-[var(--warm)]">
            {hoursLabel}
          </span>
          {plan.weather ? (
            <span className="text-muted font-medium">{plan.weather.description}</span>
          ) : null}
          {plan.generatedBy === "gemini" ? (
            <span className="rounded-full bg-[var(--pop-soft)] px-2.5 py-1 text-[var(--ink)]">
              Gemini
            </span>
          ) : null}
        </p>
        <h2 className="mt-3 font-display text-2xl leading-snug font-semibold text-[var(--ink)]">
          {plan.title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">{plan.summary}</p>
        <p className="mt-3 text-xs text-muted">拠点 {plan.home.label}</p>
      </div>

      <ol className="px-5 py-2">
        {plan.stops.map((stop, index) => {
          const from =
            index === 0
              ? plan.home
              : {
                  lat: plan.stops[index - 1]!.place.lat,
                  lng: plan.stops[index - 1]!.place.lng,
                };
          const km = distanceKm(from, stop.place);
          const favorited = favoritedIds?.has(stop.place.id) ?? false;
          return (
            <li
              key={`${stop.place.id}-${stop.role}`}
              className="border-b border-[var(--line)] py-5 last:border-b-0"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-xs tracking-wider text-[var(--accent)] font-semibold">
                  {PLAN_STOP_ROLE_LABELS[stop.role]}
                </span>
                <span className="text-xs tabular-nums text-muted">
                  {stop.startLabel}–{stop.endLabel}
                </span>
              </div>
              <div className="mt-1.5 font-display text-lg text-[var(--ink)]">
                {stop.place.name}
              </div>
              <div className="mt-1 text-xs text-muted">
                {stop.place.area}
                {" · "}
                移動{formatTravelMinutes(stop.travelFromPreviousMinutes)}
                {km >= 0.1
                  ? `（約${km < 10 ? km.toFixed(1) : Math.round(km)}km）`
                  : ""}
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
                {stop.tip}
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <a
                  href={googleMapsSearchUrl(stop.place)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-ghost text-sm px-3"
                >
                  地図
                </a>
                <a
                  href={googleMapsDirectionsUrl(stop.place, mode)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-ghost text-sm px-3"
                >
                  ルート
                </a>
                {!readOnly && onToggleFavorite ? (
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(stop.place)}
                    className="btn-ghost text-sm px-3"
                  >
                    {favorited ? "お気に入り済" : "お気に入り"}
                  </button>
                ) : null}
                {!readOnly && onPick ? (
                  <button
                    type="button"
                    onClick={() => onPick(stop.place)}
                    className="btn-primary text-sm min-h-11 px-4"
                  >
                    行った
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="px-5 pb-6 pt-2 space-y-2.5 border-t border-[var(--line)]">
        {multiUrl ? (
          <a
            href={multiUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-primary w-full"
          >
            マップでコースを開く
          </a>
        ) : null}

        {!readOnly && onShare ? (
          <>
            <button
              type="button"
              onClick={onShare}
              disabled={shareBusy}
              className="btn-ghost w-full disabled:opacity-50"
            >
              {shareBusy
                ? "リンク作成中…"
                : shareUrl
                  ? "共有リンクを再発行"
                  : "閲覧専用リンクを作る"}
            </button>
            {shareUrl ? (
              <div className="px-1 py-2 text-sm break-all">
                <p className="text-xs text-muted mb-1">共有URL（閲覧専用・約30日）</p>
                <a href={shareUrl} className="text-[var(--accent)] underline-offset-2 underline">
                  {shareUrl}
                </a>
              </div>
            ) : null}
            {shareError ? (
              <p className="text-sm text-[var(--warm)]">{shareError}</p>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
