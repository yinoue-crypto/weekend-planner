import type { Place } from "./types";

/**
 * Google Places API (New) の regularOpeningHours.periods の1点。
 * day: 0(日)〜6(土)、時刻は場所のローカルタイム。
 */
export type RegularPeriodPoint = {
  day: number;
  hour: number;
  minute: number;
};

/**
 * 曜日別の開閉時刻。close が無い場合は24時間営業
 * （Google 仕様: open={day:0,hour:0,minute:0} のみの period）。
 * 日跨ぎ営業は close.day が open.day と異なる形で表現される。
 */
export type RegularPeriod = {
  open: RegularPeriodPoint;
  close?: RegularPeriodPoint;
};

export type PlaceEnrichment = {
  placeId: string;
  rating?: number;
  userRatingCount?: number;
  /**
   * @deprecated 取得時点の瞬間値。キャッシュすると古い「営業中」を表示してしまうため
   * v3 以降は保存しない。旧キャッシュ互換のため型にのみ残す（表示には使わない）。
   */
  openNow?: boolean;
  /** 曜日別の開閉時刻（regularOpeningHours.periods）。表示時に openStateFor で判定する */
  regularPeriods?: RegularPeriod[];
  googleMapsUri?: string;
  photoUrl?: string;
};

const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY;

function isValidPoint(p: RegularPeriodPoint | undefined): p is RegularPeriodPoint {
  return (
    !!p &&
    Number.isInteger(p.day) &&
    p.day >= 0 &&
    p.day <= 6 &&
    Number.isInteger(p.hour) &&
    p.hour >= 0 &&
    p.hour <= 23 &&
    Number.isInteger(p.minute) &&
    p.minute >= 0 &&
    p.minute <= 59
  );
}

function toWeekMinutes(p: RegularPeriodPoint): number {
  return p.day * MINUTES_PER_DAY + p.hour * 60 + p.minute;
}

/**
 * regularPeriods から指定時刻の営業状態を算出する。
 * - periods 未取得 → "unknown"
 * - close の無い period がある → 24時間営業として "open"
 * - 日跨ぎ営業（close が open より週内で前 = 翌日以降に閉店）に対応
 *
 * 注意: date はブラウザ側（利用者ローカル=概ねJST）で評価する前提。
 * periods は場所のローカルタイムなので、サーバー(UTC)で呼ぶ場合はずれる。
 */
export function openStateFor(
  e: PlaceEnrichment | undefined,
  date: Date,
): "open" | "closed" | "unknown" {
  const periods = e?.regularPeriods;
  if (!Array.isArray(periods) || periods.length === 0) return "unknown";

  let sawValid = false;
  const now = date.getDay() * MINUTES_PER_DAY + date.getHours() * 60 + date.getMinutes();

  for (const period of periods) {
    if (!period || !isValidPoint(period.open)) continue;

    // close 無し = 24時間営業
    if (period.close == null) {
      return "open";
    }
    if (!isValidPoint(period.close)) continue;
    sawValid = true;

    const openMin = toWeekMinutes(period.open);
    let closeMin = toWeekMinutes(period.close);
    // 日跨ぎ（週跨ぎ含む）: 閉店が週内で開店以前なら翌週側に伸ばす
    if (closeMin <= openMin) closeMin += MINUTES_PER_WEEK;

    // 週ラップも考慮して [open, close) 判定
    if (
      (now >= openMin && now < closeMin) ||
      (now + MINUTES_PER_WEEK >= openMin && now + MINUTES_PER_WEEK < closeMin)
    ) {
      return "open";
    }
  }

  return sawValid ? "closed" : "unknown";
}

/**
 * 補強情報をスポットへ重ねる。
 * 営業状態は openNow キャッシュではなく periods から都度算出する。
 * @param at 営業判定の基準時刻。翌日プランでは「訪問予定時刻」を渡すこと
 *           （省略時は現在時刻 = 当日すぐ出発する場合のみ正しい）。
 */
export function applyEnrichment(
  place: Place,
  enrichment: PlaceEnrichment | undefined,
  at?: Date,
): Place {
  if (!enrichment || enrichment.placeId !== place.id) return place;
  const state = openStateFor(enrichment, at ?? new Date());
  return {
    ...place,
    rating: enrichment.rating ?? place.rating,
    userRatingCount: enrichment.userRatingCount ?? place.userRatingCount,
    openNow: state === "unknown" ? place.openNow : state === "open",
    googleMapsUri: enrichment.googleMapsUri ?? place.googleMapsUri,
    photoUrl: enrichment.photoUrl ?? place.photoUrl,
  };
}
