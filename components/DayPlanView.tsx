import { distanceKm, formatTravelMinutes } from "@/lib/distance";
import {
  googleMapsDirectionsUrl,
  googleMapsSearchUrl,
  googleMapsMultiStopUrl,
} from "@/lib/googleMapsUrl";
import type { DayPlan, Place, ScoredPlace, Transport } from "@/lib/types";
import { PLAN_STOP_ROLE_LABELS, formatTargetDateLabel } from "@/lib/types";

type Props = {
  plan: DayPlan;
  onToggleFavorite?: (place: Place) => void;
  favoritedIds?: Set<string>;
  onPick?: (place: Place) => void;
  /** 差し替えUI */
  swapTargetIndex?: number | null;
  swapCandidates?: ScoredPlace[];
  onRequestSwap?: (index: number) => void;
  onCancelSwap?: () => void;
  onSwap?: (index: number, place: Place) => void;
  /** 共有(2段階): リンク作成 → 送る/コピー */
  shareBusy?: boolean;
  shareUrl?: string | null;
  shareError?: string | null;
  shareCopied?: boolean;
  onShare?: () => void;
  onShareSend?: () => void;
  onShareCopy?: () => void;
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
  swapTargetIndex,
  swapCandidates,
  onRequestSwap,
  onCancelSwap,
  onSwap,
  shareBusy,
  shareUrl,
  shareError,
  shareCopied,
  onShare,
  onShareSend,
  onShareCopy,
  readOnly = false,
}: Props) {
  const mode = travelMode(plan.choices.transport);
  // transit は waypoints 非対応のため、全コースリンクは車・徒歩のみ
  const multiUrl =
    plan.stops.length >= 1 && mode !== "transit"
      ? googleMapsMultiStopUrl(
          plan.stops.map((s) => ({ lat: s.place.lat, lng: s.place.lng })),
          mode,
          { lat: plan.home.lat, lng: plan.home.lng },
        )
      : null;

  const dateLabel = plan.choices.targetDate
    ? formatTargetDateLabel(plan.choices.targetDate)
    : null;

  return (
    <section className="animate-rise surface-panel overflow-hidden">
      <div className="px-5 pt-6 pb-5 border-b border-[var(--line)]">
        <p className="text-xs tracking-wider text-muted">
          {dateLabel ? `${dateLabel} · ` : ""}
          {plan.duration === "full" ? "終日プラン" : "半日プラン"}
          {plan.weather ? ` · ${plan.weather.description}` : ""}
          {plan.generatedBy === "gemini" ? " · AI" : ""}
        </p>
        <h2 className="mt-2 font-display text-2xl leading-snug font-semibold text-[var(--ink)]">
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
          const swapping = swapTargetIndex === index;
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
                {typeof stop.place.rating === "number"
                  ? ` · ★${stop.place.rating.toFixed(1)}`
                  : ""}
                {stop.place.openNow === false ? (
                  <span className="text-[var(--warm)]"> · 営業時間に注意</span>
                ) : null}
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
                  href={googleMapsDirectionsUrl(
                    stop.place,
                    mode,
                    index === 0
                      ? { lat: plan.home.lat, lng: plan.home.lng }
                      : {
                          lat: plan.stops[index - 1]!.place.lat,
                          lng: plan.stops[index - 1]!.place.lng,
                        },
                  )}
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
                    {favorited ? "保存済" : "保存"}
                  </button>
                ) : null}
                {!readOnly && onRequestSwap ? (
                  <button
                    type="button"
                    onClick={() => (swapping ? onCancelSwap?.() : onRequestSwap(index))}
                    className={`text-sm px-3 ${swapping ? "btn-primary min-h-11" : "btn-ghost"}`}
                  >
                    {swapping ? "差し替えをやめる" : "差し替え"}
                  </button>
                ) : null}
                {!readOnly && onPick ? (
                  <button
                    type="button"
                    onClick={() => onPick(stop.place)}
                    className="btn-ghost text-sm px-3 text-[var(--accent)]"
                  >
                    行った
                  </button>
                ) : null}
              </div>

              {swapping ? (
                <div className="mt-4 rounded-[var(--radius-md)] border border-[var(--accent-soft)] bg-[var(--accent-soft)] px-3 py-3 animate-fade">
                  <p className="text-xs text-muted mb-2">
                    かわりの{PLAN_STOP_ROLE_LABELS[stop.role]}候補
                  </p>
                  {swapCandidates && swapCandidates.length > 0 ? (
                    <ul className="space-y-2">
                      {swapCandidates.map((cand) => (
                        <li
                          key={cand.place.id}
                          className="flex items-center justify-between gap-3 rounded-[var(--radius-sm)] bg-[var(--surface)] px-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-[var(--ink)] truncate">
                              {cand.place.name}
                            </p>
                            <p className="text-xs text-muted truncate">
                              {cand.place.area}
                              {typeof cand.place.rating === "number"
                                ? ` · ★${cand.place.rating.toFixed(1)}`
                                : ""}
                              {cand.reasons[0] ? ` · ${cand.reasons[0]}` : ""}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSwap?.(index, cand.place)}
                            className="btn-primary shrink-0 text-sm min-h-11 px-3"
                          >
                            これにする
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted">
                      ほかの候補が見つかりませんでした。条件をゆるめてみてください。
                    </p>
                  )}
                </div>
              ) : null}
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
            マップでコースを開く（自宅発）
          </a>
        ) : null}
        {mode === "transit" && plan.stops.length > 0 ? (
          <p className="text-xs text-muted text-center">
            電車移動は各スポットの「ルート」から区間ごとに開けます
          </p>
        ) : null}

        {!readOnly && onShare ? (
          <>
            {!shareUrl ? (
              <button
                type="button"
                onClick={onShare}
                disabled={shareBusy}
                className="btn-ghost w-full disabled:opacity-50"
              >
                {shareBusy ? "リンク作成中…" : "家族に共有する（閲覧専用リンク）"}
              </button>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={onShareSend} className="btn-primary">
                    LINE等で送る
                  </button>
                  <button type="button" onClick={onShareCopy} className="btn-ghost">
                    {shareCopied ? "コピーしました" : "URLをコピー"}
                  </button>
                </div>
                <p className="text-xs text-muted break-all px-1">
                  {shareUrl}（閲覧専用・約30日）
                </p>
              </div>
            )}
            {shareError ? (
              <p className="text-sm text-[var(--warm)]">{shareError}</p>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
