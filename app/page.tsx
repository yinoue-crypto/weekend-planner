"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import VisitedList from "@/components/VisitedList";
import WeatherBanner from "@/components/WeatherBanner";
import { getUniqueVisits } from "@/lib/visits";
import { getPlaceCatalogStats } from "@/lib/places";
import { loadCurrentPlan } from "@/lib/planStorage";
import {
  NAGOYA_DEFAULT,
  loadFavorites,
  loadHome,
  loadLastSession,
  loadSyncCode,
  loadSyncMeta,
  loadVisits,
  removeVisit,
  saveLastSession,
} from "@/lib/storage";
import type {
  DayPlan,
  HomeBase,
  SessionChoices,
  VisitRecord,
  WeatherSnapshot,
} from "@/lib/types";
import {
  MOOD_LABELS,
  formatTargetDateLabel,
  resolveTargetDate,
  toDateISO,
} from "@/lib/types";

type LastSession = {
  choices: SessionChoices;
  weather: WeatherSnapshot | null;
};

function summarizeChoices(choices: SessionChoices): string {
  const destination = choices.destination?.label;
  const moods = choices.moods
    .slice(0, 2)
    .map((m) => MOOD_LABELS[m])
    .join("・");
  const time = choices.timeWindow
    ? `${choices.timeWindow.startTime}〜${choices.timeWindow.endTime}`
    : choices.duration === "full"
      ? "1日"
      : "半日";
  const transport =
    choices.transport === "train"
      ? "電車"
      : choices.transport === "walk"
        ? "徒歩"
        : "車";
  return [destination, moods, time, transport].filter(Boolean).join(" / ");
}

function formatSyncedAgo(iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms) || ms < 0) return null;
  const min = Math.floor(ms / 60000);
  if (min < 1) return "たった今";
  if (min < 60) return `${min}分前`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}時間前`;
  return `${Math.floor(h / 24)}日前`;
}

export default function HomePage() {
  const router = useRouter();
  const [home, setHome] = useState<HomeBase>(NAGOYA_DEFAULT);
  const [visited, setVisited] = useState<VisitRecord[]>([]);
  const [favoriteCount, setFavoriteCount] = useState(0);
  const [visitedOpen, setVisitedOpen] = useState(false);
  const [dateLabel, setDateLabel] = useState<string | null>(null);
  const [isWeekendNow, setIsWeekendNow] = useState(false);
  const [currentPlan, setCurrentPlan] = useState<DayPlan | null>(null);
  const [lastSession, setLastSession] = useState<LastSession | null>(null);
  const [syncStatus, setSyncStatus] = useState<{
    active: boolean;
    label: string;
    error: boolean;
  } | null>(null);
  const catalog = getPlaceCatalogStats();

  function refresh() {
    setHome(loadHome());
    setVisited(getUniqueVisits(loadVisits()));
    setFavoriteCount(loadFavorites().length);
    setLastSession(loadLastSession<LastSession>());

    const stored = loadCurrentPlan();
    if (stored) {
      const planDate = resolveTargetDate(stored.plan.choices);
      // 対象日を過ぎたプランは「つづき」として出さない
      setCurrentPlan(planDate >= toDateISO(new Date()) ? stored.plan : null);
    } else {
      setCurrentPlan(null);
    }

    const code = loadSyncCode();
    if (code) {
      const meta = loadSyncMeta();
      if (meta.lastError) {
        setSyncStatus({
          active: true,
          label: "同期エラー · 設定を確認",
          error: true,
        });
      } else {
        const ago = formatSyncedAgo(meta.lastSyncedAt);
        setSyncStatus({
          active: true,
          label: ago ? `家族と同期中 · ${ago}` : "家族と同期中",
          error: false,
        });
      }
    } else {
      setSyncStatus(null);
    }
  }

  useEffect(() => {
    // 曜日依存の文言はマウント後に決める（SSRとのズレ防止）
    const d = new Date();
    const day = d.getDay();
    setIsWeekendNow(day === 0 || day === 6);
    if (day === 6) setDateLabel("今日は土曜日");
    else if (day === 0) setDateLabel("今日は日曜日");
    else {
      const daysUntilSat = (6 - day + 7) % 7 || 7;
      setDateLabel(`次の土曜まであと${daysUntilSat}日`);
    }
    refresh();

    function onFocus() {
      refresh();
    }
    window.addEventListener("focus", onFocus);
    window.addEventListener("weekend-planner-data-changed", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("weekend-planner-data-changed", onFocus);
    };
  }, []);

  function handleRerunLast() {
    const last = loadLastSession<LastSession>();
    if (!last) return;
    const today = toDateISO(new Date());
    const target = resolveTargetDate(last.choices);
    if (target < today) {
      const next = {
        ...last,
        choices: { ...last.choices, targetDate: today },
        weather: null,
      };
      saveLastSession(next);
    }
    router.push("/results");
  }

  function handleRemoveVisit(placeId: string) {
    setVisited(getUniqueVisits(removeVisit(placeId)));
  }

  const planStopsPreview =
    currentPlan?.stops
      .slice(0, 3)
      .map((s) => s.place.name)
      .join(" → ") ?? "";

  return (
    <div className="flex flex-col min-h-screen">
      {/* First viewport: one composition */}
      <section className="relative flex min-h-[100svh] flex-col px-6 pt-8 pb-8 safe-top safe-bottom">
        <div
          className="pointer-events-none absolute inset-x-0 top-[18%] h-[42%] opacity-90"
          aria-hidden
        >
          <div className="mx-auto h-full max-w-sm bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.45)_0%,transparent_70%)]" />
          <div className="absolute inset-x-8 bottom-0 h-px bg-[linear-gradient(90deg,transparent,rgba(19,32,28,0.18),transparent)]" />
        </div>

        <p className="animate-rise text-xs tracking-[0.18em] uppercase text-muted min-h-4">
          {dateLabel ?? ""}
        </p>

        <div className="relative z-[1] mt-auto mb-auto py-10">
          <h1 className="animate-rise font-display text-[2.75rem] leading-[1.15] font-semibold text-[var(--ink)] sm:text-5xl">
            週末ナビ
          </h1>
          <p className="animate-rise-delay mt-4 max-w-[16rem] text-[1.05rem] leading-relaxed text-[var(--ink)]">
            {isWeekendNow ? "今日、どこへ行く。" : "次の週末を、決める。"}
          </p>
          <p className="animate-rise-delay-2 mt-3 max-w-[18rem] text-sm leading-relaxed text-muted">
            家族の気分と天気から、半日〜終日のコースを自動で組み立てます。
          </p>

          <div className="animate-rise-delay-2 mt-10 flex flex-col gap-3">
            {currentPlan ? (
              <Link
                href="/results"
                className="block rounded-[var(--radius-md)] border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-3.5 active:opacity-80"
              >
                <p className="text-xs text-[var(--accent)] font-semibold tracking-wide">
                  {currentPlan.choices.targetDate
                    ? `${formatTargetDateLabel(resolveTargetDate(currentPlan.choices))}のプラン · つづきから`
                    : "作成済みのプラン · つづきから"}
                </p>
                <p className="mt-1 text-sm font-medium text-[var(--ink)] truncate">
                  {currentPlan.title}
                </p>
                {planStopsPreview ? (
                  <p className="mt-0.5 text-xs text-muted truncate">
                    {planStopsPreview}
                  </p>
                ) : null}
              </Link>
            ) : null}

            <Link href="/decide" className="btn-primary w-full text-base">
              {isWeekendNow ? "今日のプランをつくる" : "週末のプランをつくる"}
            </Link>

            {!currentPlan && lastSession ? (
              <button
                type="button"
                onClick={handleRerunLast}
                className="btn-ghost w-full"
              >
                <span className="flex flex-col items-center leading-tight py-0.5">
                  <span>前回と同じ条件でつくる</span>
                  <span className="mt-0.5 text-xs text-muted font-normal">
                    {summarizeChoices(lastSession.choices)}
                  </span>
                </span>
              </button>
            ) : null}

            <div className="flex items-center justify-between gap-4 px-1 pt-1">
              <Link href="/favorites" className="btn-text min-h-11 inline-flex items-center">
                お気に入り
                {favoriteCount > 0 ? (
                  <span className="ml-2 tabular-nums text-muted font-normal">
                    {favoriteCount}
                  </span>
                ) : null}
              </Link>
              <Link href="/settings" className="btn-text min-h-11 inline-flex items-center text-[var(--ink-muted)]">
                設定
              </Link>
            </div>
            {syncStatus ? (
              <p
                className={`px-1 text-xs ${syncStatus.error ? "text-[var(--warm)]" : "text-muted"}`}
              >
                {syncStatus.error ? "⚠ " : "✓ "}
                {syncStatus.label}
              </p>
            ) : null}
          </div>
        </div>
      </section>

      {/* Below fold */}
      <section className="px-6 pb-12 space-y-8">
        <div className="animate-fade">
          <WeatherBanner home={home} />
        </div>

        <div className="flex items-end justify-between gap-4 border-t border-[var(--line)] pt-8">
          <div>
            <p className="text-xs tracking-wider text-muted">カバー範囲</p>
            <p className="mt-1 font-display text-lg text-[var(--ink)]">
              全国（ライブ取得）
            </p>
          </div>
          <p className="text-sm tabular-nums text-muted">
            厳選 {catalog.total.toLocaleString("ja-JP")} spots
          </p>
        </div>

        <div>
          <button
            type="button"
            onClick={() => setVisitedOpen((o) => !o)}
            className="flex w-full min-h-11 items-center justify-between border-b border-[var(--line)] py-4 text-left"
            aria-expanded={visitedOpen}
            aria-controls="visited-list-panel"
          >
            <span className="font-medium text-[var(--ink)]">行った場所</span>
            <span className="text-sm tabular-nums text-muted">{visited.length}</span>
          </button>
          {visitedOpen ? (
            <div id="visited-list-panel" className="pt-4 animate-fade">
              <VisitedList
                visits={visited}
                home={home}
                onRemove={handleRemoveVisit}
                compact
                grouped
              />
            </div>
          ) : null}
        </div>

        <p className="pt-4 text-center text-[11px] tracking-wide text-muted">
          Weather · Open-Meteo　Map · Google　Spots · OpenStreetMap
        </p>
      </section>
    </div>
  );
}
