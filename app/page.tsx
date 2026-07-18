"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import VisitedList from "@/components/VisitedList";
import WeatherBanner from "@/components/WeatherBanner";
import { getUniqueVisits } from "@/lib/visits";
import { getPlaceCatalogStats } from "@/lib/places";
import { NAGOYA_DEFAULT, loadFavorites, loadHome, loadVisits } from "@/lib/storage";
import type { HomeBase, VisitRecord } from "@/lib/types";

function isWeekend(d: Date = new Date()): boolean {
  const day = d.getDay();
  return day === 0 || day === 6;
}

function weekendLabel(d: Date = new Date()): string {
  const day = d.getDay();
  if (day === 6) return "今日は土曜日";
  if (day === 0) return "今日は日曜日";
  const daysUntilSat = (6 - day + 7) % 7 || 7;
  return `次の土曜まであと${daysUntilSat}日`;
}

export default function HomePage() {
  const [home, setHome] = useState<HomeBase>(NAGOYA_DEFAULT);
  const [visited, setVisited] = useState<VisitRecord[]>([]);
  const [favoriteCount, setFavoriteCount] = useState(0);
  const [visitedOpen, setVisitedOpen] = useState(false);
  const weekend = isWeekend();
  const label = weekendLabel();
  const catalog = getPlaceCatalogStats();

  useEffect(() => {
    setHome(loadHome());
    setVisited(getUniqueVisits(loadVisits()));
    setFavoriteCount(loadFavorites().length);
  }, []);

  function refreshCounts() {
    setHome(loadHome());
    setVisited(getUniqueVisits(loadVisits()));
    setFavoriteCount(loadFavorites().length);
  }

  useEffect(() => {
    function onFocus() {
      refreshCounts();
    }
    function onDataChanged() {
      refreshCounts();
    }
    window.addEventListener("focus", onFocus);
    window.addEventListener("weekend-planner-data-changed", onDataChanged);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("weekend-planner-data-changed", onDataChanged);
    };
  }, []);

  return (
    <div className="flex flex-col min-h-screen">
      <section className="relative flex min-h-[100svh] flex-col overflow-hidden px-6 pt-8 pb-8 safe-top safe-bottom">
        {/* Soft floating atmosphere — not cards, just color planes */}
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          <div className="blob blob-coral animate-float left-[-12%] top-[12%] h-44 w-44 opacity-80" />
          <div className="blob blob-mint animate-float-slow right-[-10%] top-[28%] h-52 w-52 opacity-90" />
          <div className="blob blob-peach animate-float left-[28%] bottom-[18%] h-36 w-36 opacity-70" />
        </div>

        <p className="animate-rise relative z-[1] text-xs font-semibold tracking-[0.2em] text-[var(--accent-deep)]">
          {label}
        </p>

        <div className="relative z-[1] mt-auto mb-auto py-10">
          <p className="animate-rise text-sm font-semibold text-[var(--warm)] tracking-wide">
            わくわく週末
          </p>
          <h1 className="animate-rise-delay mt-2 font-display text-[3rem] leading-[1.1] font-semibold text-[var(--ink)] sm:text-5xl">
            週末ナビ
          </h1>
          <p className="animate-rise-delay mt-4 max-w-[17rem] text-[1.1rem] leading-relaxed text-[var(--ink)]">
            {weekend ? "今日、どこへ行こう？" : "次の週末、どこへ行こう？"}
          </p>
          <p className="animate-rise-delay-2 mt-3 max-w-[19rem] text-sm leading-relaxed text-muted">
            行きたい地域と時間帯を選ぶだけ。家族の気分に合うコースをAIがすぐ組み立てます。
          </p>

          <div className="animate-rise-delay-2 mt-10 flex flex-col gap-3">
            <Link href="/decide" className="btn-primary w-full text-base">
              {weekend ? "今日のプランをつくる" : "週末のプランをつくる"}
            </Link>
            <div className="flex items-center justify-between gap-4 px-1 pt-1">
              <Link href="/favorites" className="btn-text min-h-11 inline-flex items-center">
                お気に入り
                {favoriteCount > 0 ? (
                  <span className="ml-2 inline-flex min-w-6 items-center justify-center rounded-full bg-[var(--warm-soft)] px-2 py-0.5 text-xs font-semibold tabular-nums text-[var(--warm)]">
                    {favoriteCount}
                  </span>
                ) : null}
              </Link>
              <Link href="/settings" className="btn-text min-h-11 inline-flex items-center text-[var(--ink-muted)]">
                設定
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="px-6 pb-12 space-y-8">
        <div className="animate-fade surface-panel px-5 py-5">
          <WeatherBanner home={home} />
        </div>

        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold tracking-wider text-[var(--accent-deep)]">
              カバー範囲
            </p>
            <p className="mt-1 font-display text-xl text-[var(--ink)]">東海・関西</p>
          </div>
          <p className="rounded-[var(--radius-md)] bg-[var(--accent-soft)] px-3 py-2 text-sm font-semibold tabular-nums text-[var(--accent-deep)]">
            {catalog.total.toLocaleString("ja-JP")} spots
          </p>
        </div>

        <div className="surface-panel overflow-hidden">
          <button
            type="button"
            onClick={() => setVisitedOpen((o) => !o)}
            className="flex w-full min-h-11 items-center justify-between px-5 py-4 text-left"
            aria-expanded={visitedOpen}
            aria-controls="visited-list-panel"
          >
            <span className="font-semibold text-[var(--ink)]">行った場所</span>
            <span className="rounded-full bg-[var(--pop-soft)] px-2.5 py-1 text-xs font-semibold tabular-nums text-[var(--ink)]">
              {visited.length}
            </span>
          </button>
          {visitedOpen ? (
            <div id="visited-list-panel" className="border-t border-[var(--line)] px-5 pb-5 pt-4 animate-fade">
              <VisitedList visits={visited} home={home} compact grouped />
            </div>
          ) : null}
        </div>

        <p className="pt-2 text-center text-[11px] tracking-wide text-muted">
          Weather · Open-Meteo　Map · Google
        </p>
      </section>
    </div>
  );
}
