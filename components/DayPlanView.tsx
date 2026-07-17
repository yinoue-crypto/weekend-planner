import { distanceKm, formatTravelMinutes } from "@/lib/distance";
import {
  googleMapsDirectionsUrl,
  googleMapsSearchUrl,
  googleMapsMultiStopUrl,
} from "@/lib/googleMapsUrl";
import type { DayPlan, Place, Transport } from "@/lib/types";
import { PLAN_STOP_ROLE_LABELS } from "@/lib/types";

type Props = {
  plan: DayPlan;
  onToggleFavorite?: (place: Place) => void;
  favoritedIds?: Set<string>;
  onPick?: (place: Place) => void;
  shareBusy?: boolean;
  shareUrl?: string | null;
  shareError?: string | null;
  onShare?: () => void;
  /** true のとき共有ボタンなどを隠す（閲覧専用ページ） */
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

  return (
    <section className="rounded-3xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-lg overflow-hidden">
      <div className="px-5 pt-5 pb-4">
        <div className="text-xs font-bold opacity-90">
          {plan.duration === "full" ? "終日プラン" : "半日プラン"}
          {plan.weather ? ` ・ ${plan.weather.description}` : ""}
          {plan.generatedBy === "gemini" ? " ・ Gemini" : ""}
        </div>
        <h2 className="mt-1 text-xl font-bold leading-snug">{plan.title}</h2>
        <p className="mt-2 text-sm opacity-95">{plan.summary}</p>
        <p className="mt-1 text-xs opacity-80">拠点: {plan.home.label}</p>
      </div>

      <ol className="bg-white/95 dark:bg-stone-900/95 text-stone-900 dark:text-stone-100 px-4 py-4 space-y-3">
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
              className="rounded-2xl border border-stone-200 dark:border-stone-700 px-4 py-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-orange-600 dark:text-orange-400">
                  {PLAN_STOP_ROLE_LABELS[stop.role]}
                </span>
                <span className="text-xs text-stone-500 dark:text-stone-400">
                  {stop.startLabel}–{stop.endLabel}
                </span>
              </div>
              <div className="mt-1 font-bold text-base">{stop.place.name}</div>
              <div className="text-xs text-stone-500 dark:text-stone-400">
                {stop.place.area}
                {" ・ "}
                移動{formatTravelMinutes(stop.travelFromPreviousMinutes)}
                {km >= 0.1 ? `（約${km < 10 ? km.toFixed(1) : Math.round(km)}km）` : ""}
              </div>
              <p className="mt-2 text-sm text-stone-600 dark:text-stone-300">{stop.tip}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <a
                  href={googleMapsSearchUrl(stop.place)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center rounded-xl bg-stone-100 dark:bg-stone-800 px-3 text-sm font-bold active:scale-[0.97]"
                >
                  地図
                </a>
                <a
                  href={googleMapsDirectionsUrl(stop.place, mode)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center rounded-xl bg-stone-100 dark:bg-stone-800 px-3 text-sm font-bold active:scale-[0.97]"
                >
                  ルート
                </a>
                {!readOnly && onToggleFavorite ? (
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(stop.place)}
                    className="inline-flex min-h-11 items-center rounded-xl bg-stone-100 dark:bg-stone-800 px-3 text-sm font-bold active:scale-[0.97]"
                  >
                    {favorited ? "★ お気に入り" : "☆ お気に入り"}
                  </button>
                ) : null}
                {!readOnly && onPick ? (
                  <button
                    type="button"
                    onClick={() => onPick(stop.place)}
                    className="inline-flex min-h-11 items-center rounded-xl bg-green-500 text-white px-3 text-sm font-bold active:scale-[0.97]"
                  >
                    行った！
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="px-4 pb-5 pt-2 space-y-2 bg-white/95 dark:bg-stone-900/95">
        {multiUrl ? (
          <a
            href={multiUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-center justify-center rounded-2xl bg-orange-500 text-white font-bold active:scale-[0.98]"
          >
            Googleマップでコースを開く
          </a>
        ) : null}

        {!readOnly && onShare ? (
          <>
            <button
              type="button"
              onClick={onShare}
              disabled={shareBusy}
              className="w-full min-h-11 rounded-2xl border-2 border-orange-400 text-orange-700 dark:text-orange-300 font-bold active:scale-[0.98] disabled:opacity-60"
            >
              {shareBusy ? "共有リンク作成中…" : shareUrl ? "共有リンクを再発行" : "閲覧専用リンクを作る"}
            </button>
            {shareUrl ? (
              <div className="rounded-2xl bg-stone-100 dark:bg-stone-800 px-3 py-3 text-sm break-all">
                <div className="font-bold text-stone-700 dark:text-stone-200 mb-1">
                  共有URL（閲覧専用・約30日）
                </div>
                <a
                  href={shareUrl}
                  className="text-orange-600 dark:text-orange-400 underline"
                >
                  {shareUrl}
                </a>
              </div>
            ) : null}
            {shareError ? (
              <p className="text-sm text-red-600 dark:text-red-400">{shareError}</p>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
