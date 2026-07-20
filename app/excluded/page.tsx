"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  addExcluded,
  clearExcluded,
  loadExcluded,
  removeExcluded,
} from "@/lib/storage";
import type { ExcludedPlace } from "@/lib/types";

function formatExcludedAt(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("ja-JP", {
      month: "short",
      day: "numeric",
    });
  } catch {
    return "";
  }
}

export default function ExcludedPage() {
  const [excluded, setExcluded] = useState<ExcludedPlace[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [undoItems, setUndoItems] = useState<ExcludedPlace[] | null>(null);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    function refresh() {
      setExcluded(loadExcluded());
    }
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("weekend-planner-data-changed", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("weekend-planner-data-changed", refresh);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  function showToast(msg: string, undo: ExcludedPlace[] | null = null) {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setMessage(msg);
    setUndoItems(undo);
    toastTimer.current = window.setTimeout(
      () => {
        setMessage(null);
        setUndoItems(null);
      },
      undo ? 5000 : 2500,
    );
  }

  function handleRestore(item: ExcludedPlace) {
    setExcluded(removeExcluded(item.placeId));
    showToast(`「${item.placeName}」を提案に戻しました`, [item]);
  }

  function handleClearAll() {
    if (excluded.length === 0) return;
    if (!confirm("除外リストをすべて空にしますか？")) return;
    const prev = excluded;
    clearExcluded();
    setExcluded([]);
    showToast("除外リストを空にしました", prev);
  }

  function handleUndo() {
    if (!undoItems || undoItems.length === 0) return;
    let next = loadExcluded();
    for (const item of [...undoItems].reverse()) {
      next = addExcluded({
        id: item.placeId,
        name: item.placeName,
        area: item.placeArea,
      });
    }
    setExcluded(next);
    showToast(
      undoItems.length === 1
        ? `「${undoItems[0].placeName}」を除外リストに戻しました`
        : `${undoItems.length}件を除外リストに戻しました`,
    );
  }

  return (
    <div className="flex flex-col min-h-screen px-5 pt-6 pb-10 safe-top safe-bottom">
      <header className="mb-6">
        <Link
          href="/"
          className="inline-flex items-center min-h-11 text-xs text-stone-500 dark:text-stone-400"
        >
          ← ホームへ
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-stone-900 dark:text-stone-100">
          除外リスト
        </h1>
        <p className="text-sm text-stone-600 dark:text-stone-300">
          提案から外したスポット。戻すとまた候補に出ます
        </p>
      </header>

      {excluded.length === 0 ? (
        <p className="text-center text-sm text-stone-500 dark:text-stone-400 py-12">
          除外したスポットはまだありません
          <br />
          <span className="text-xs mt-2 inline-block">
            提案結果の「提案から除外」を押すとここに入ります
          </span>
        </p>
      ) : (
        <>
          <section className="space-y-3">
            {excluded.map((e) => (
              <div
                key={e.placeId}
                className="rounded-2xl bg-white dark:bg-stone-800 px-4 py-3 flex items-center gap-3 shadow-sm"
              >
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-stone-900 dark:text-stone-100 truncate">
                    {e.placeName}
                  </div>
                  <div className="text-xs text-stone-500 dark:text-stone-400">
                    {e.placeArea}
                    {formatExcludedAt(e.excludedAt)
                      ? ` · ${formatExcludedAt(e.excludedAt)}`
                      : ""}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRestore(e)}
                  className="shrink-0 text-sm px-3 py-2 min-h-11 rounded-lg bg-orange-500 text-white font-bold active:scale-[0.98]"
                >
                  戻す
                </button>
              </div>
            ))}
          </section>

          <button
            type="button"
            onClick={handleClearAll}
            className="mt-8 w-full rounded-xl border-2 border-red-200 dark:border-red-900 py-3 text-sm font-medium text-red-700 dark:text-red-300 min-h-11"
          >
            すべて戻す（リストを空にする）
          </button>
        </>
      )}

      {message ? (
        <div className="fixed inset-x-0 bottom-6 mx-auto max-w-md px-5 z-50">
          <div className="rounded-2xl bg-green-600 text-white px-4 py-2 shadow-xl flex items-center gap-3">
            <span className="flex-1 text-sm font-bold py-1.5">{message}</span>
            {undoItems ? (
              <button
                type="button"
                onClick={handleUndo}
                className="shrink-0 min-h-11 px-3 rounded-lg bg-white/20 text-sm font-bold underline"
              >
                元に戻す
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
