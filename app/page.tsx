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
      {/* First viewport: one composition */}
      <section className="relative flex min-h-[100svh] flex-col px-6 pt-8 pb-8 safe-top safe-bottom">
        <div
          className="pointer-events-none absolute inset-x-0 top-[18%] h-[42%] opacity-90"
          aria-hidden
        >
          <div className="mx-auto h-full max-w-sm bg-[radial-gradient(ellipse_at_center,rgba(255,255,255,0.45)_0%,transparent_70%)]" />
          <div className="absolute inset-x-8 bottom-0 h-px bg-[linear-gradient(90deg,transparent,rgba(19,32,28,0.18),transparent)]" />
        </div>

        <p className="animate-rise text-xs tracking-[0.18em] uppercase text-muted">
          {label}
        </p>

        <div className="relative z-[1] mt-auto mb-auto py-10">
          <h1 className="animate-rise font-display text-[2.75rem] leading-[1.15] font-semibold text-[var(--ink)] sm:text-5xl">
            週末ナビ
          </h1>
          <p className="animate-rise-delay mt-4 max-w-[16rem] text-[1.05rem] leading-relaxed text-[var(--ink)]">
            {weekend ? "今日、どこへ行く。" : "次の週末を、決める。"}
          </p>
          <p className="animate-rise-delay-2 mt-3 max-w-[18rem] text-sm leading-relaxed text-muted">
            行きたい地域と気分から、半日〜終日のコースをAIが組み立てます。
          </p>

          <div className="animate-rise-delay-2 mt-10 flex flex-col gap-3">
            <Link href="/decide" className="btn-primary w-full text-base">
              {weekend ? "今日のプランをつくる" : "週末のプランをつくる"}
            </Link>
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
            <p className="mt-1 font-display text-lg text-[var(--ink)]">東海・関西</p>
          </div>
          <p className="text-sm tabular-nums text-muted">
            {catalog.total.toLocaleString("ja-JP")} spots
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
              <VisitedList visits={visited} home={home} compact grouped />
            </div>
          ) : null}
        </div>

        <p className="pt-4 text-center text-[11px] tracking-wide text-muted">
          Weather · Open-Meteo　Map · Google
        </p>
      </section>
    </div>
  );
}
