import type {
  ExcludedPlace,
  FamilyProfile,
  FamilySyncPayload as FamilySyncPayloadV1,
  HomeBase,
  Place,
  VisitRecord,
} from "./types";
import {
  SYNC_EPOCH,
  applySyncedExcluded,
  applySyncedFamily,
  applySyncedFavorites,
  applySyncedHome,
  applySyncedVisits,
  loadExcluded,
  loadFamily,
  loadFamilyUpdatedAt,
  loadFavorites,
  loadFavoritesAddedAt,
  loadHome,
  loadHomeUpdatedAt,
  loadRemovedExclusions,
  loadRemovedFavorites,
  loadRemovedVisits,
  loadVisits,
  pruneSyncTombstones,
  type SyncTombstone,
  type VisitTombstone,
} from "./storage";
import { normalizeVisits } from "./visits";

export const SYNC_PAYLOAD_VERSION = 2 as const;

export type { FamilySyncPayloadV1, SyncTombstone, VisitTombstone };

/**
 * 家族コードで端末間共有するデータ v2。
 * v1 との違い:
 * - family/home に項目別の更新時刻（項目別LWW。時刻欠損＝v1相当は負け扱い）
 * - favorites/excluded/visits に削除 tombstone（union マージでの削除復活を防ぐ）
 * - visits の dedupe キーは placeId+visitedAt（同一スポットの複数回訪問を保持）
 */
export type FamilySyncPayloadV2 = {
  version: 2;
  updatedAt: string;
  family: FamilyProfile;
  familyUpdatedAt: string;
  home: HomeBase;
  homeUpdatedAt: string;
  favorites: Place[];
  /** placeId → 追加時刻。tombstone の removedAt より後なら復活 */
  favoritesAddedAt: Record<string, string>;
  removedFavorites: SyncTombstone[];
  visits: VisitRecord[];
  removedVisits: VisitTombstone[];
  excluded: ExcludedPlace[];
  removedExclusions: SyncTombstone[];
};

function timeOf(iso: string | null | undefined): number {
  if (!iso) return 0;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * 同時刻（主に両方メタ欠損＝epoch）で内容が異なる場合の決定的な勝者判定。
 * 内容の正規形JSONの辞書順で選ぶことで、全端末が同じ側に収束し
 * 「各端末が自分側を保持して45秒ごとに push し合う」無限ピンポンを防ぐ。
 */
function contentWinsLocal(localValue: unknown, remoteValue: unknown): boolean {
  return (
    JSON.stringify(sortKeysDeep(localValue)) <= JSON.stringify(sortKeysDeep(remoteValue))
  );
}

function visitKey(placeId: string, visitedAt: string): string {
  return `${placeId}\u0000${visitedAt}`;
}

export function buildSyncPayload(): FamilySyncPayloadV2 {
  return {
    version: SYNC_PAYLOAD_VERSION,
    updatedAt: new Date().toISOString(),
    family: loadFamily(),
    familyUpdatedAt: loadFamilyUpdatedAt(),
    home: loadHome(),
    homeUpdatedAt: loadHomeUpdatedAt(),
    favorites: loadFavorites(),
    favoritesAddedAt: loadFavoritesAddedAt(),
    removedFavorites: loadRemovedFavorites(),
    visits: loadVisits(),
    removedVisits: loadRemovedVisits(),
    excluded: loadExcluded(),
    removedExclusions: loadRemovedExclusions(),
  };
}

/** placeId 単位の tombstone を統合（同一 placeId は removedAt が新しい方、90日超は掃除） */
function mergeIdTombstones(a: SyncTombstone[], b: SyncTombstone[]): SyncTombstone[] {
  const map = new Map<string, SyncTombstone>();
  for (const t of [...a, ...b]) {
    const existing = map.get(t.placeId);
    if (!existing || timeOf(t.removedAt) > timeOf(existing.removedAt)) {
      map.set(t.placeId, t);
    }
  }
  return pruneSyncTombstones([...map.values()]).sort((x, y) =>
    x.placeId.localeCompare(y.placeId),
  );
}

function mergeVisitTombstones(a: VisitTombstone[], b: VisitTombstone[]): VisitTombstone[] {
  const map = new Map<string, VisitTombstone>();
  for (const t of [...a, ...b]) {
    const key = visitKey(t.placeId, t.visitedAt);
    const existing = map.get(key);
    if (!existing || timeOf(t.removedAt) > timeOf(existing.removedAt)) {
      map.set(key, t);
    }
  }
  return pruneSyncTombstones([...map.values()]).sort((x, y) =>
    visitKey(x.placeId, x.visitedAt).localeCompare(visitKey(y.placeId, y.visitedAt)),
  );
}

/**
 * お気に入りマージ。
 * 規則: tombstone の removedAt より「後」に追加（addedAt）されたら復活、そうでなければ削除が勝つ。
 * 追加時刻の欠損（v1・既存データ）は epoch 扱い＝tombstone があれば削除される（削除意思を尊重）。
 */
export function mergeFavorites(
  local: Pick<FamilySyncPayloadV2, "favorites" | "favoritesAddedAt">,
  remote: Pick<FamilySyncPayloadV2, "favorites" | "favoritesAddedAt">,
  tombstones: SyncTombstone[],
): { favorites: Place[]; favoritesAddedAt: Record<string, string> } {
  const removedAtById = new Map(tombstones.map((t) => [t.placeId, timeOf(t.removedAt)]));
  const favorites: Place[] = [];
  const favoritesAddedAt: Record<string, string> = {};
  const seen = new Set<string>();

  const sides: Array<Pick<FamilySyncPayloadV2, "favorites" | "favoritesAddedAt">> = [
    local,
    remote,
  ];
  for (const side of sides) {
    for (const place of side.favorites) {
      if (seen.has(place.id)) continue;
      seen.add(place.id);

      const localIso = local.favorites.some((p) => p.id === place.id)
        ? local.favoritesAddedAt[place.id]
        : undefined;
      const remoteIso = remote.favorites.some((p) => p.id === place.id)
        ? remote.favoritesAddedAt[place.id]
        : undefined;
      const localTime = localIso ? timeOf(localIso) : -1;
      const remoteTime = remoteIso ? timeOf(remoteIso) : -1;
      const addedTime = Math.max(localTime, remoteTime, 0);

      const removedTime = removedAtById.get(place.id);
      if (removedTime !== undefined && removedTime >= addedTime) continue; // 削除が勝つ

      // Place 本体は追加時刻が新しい側を採用（片側のみなら在る側、同時刻は内容で決定的に）
      const localPlace = local.favorites.find((p) => p.id === place.id);
      const remotePlace = remote.favorites.find((p) => p.id === place.id);
      let winner: Place | undefined;
      let bestIso: string | undefined;
      if (!localPlace || !remotePlace) {
        winner = localPlace ?? remotePlace;
        bestIso = localPlace ? localIso : remoteIso;
      } else if (remoteTime > localTime) {
        winner = remotePlace;
        bestIso = remoteIso;
      } else if (localTime > remoteTime) {
        winner = localPlace;
        bestIso = localIso;
      } else {
        winner = contentWinsLocal(localPlace, remotePlace) ? localPlace : remotePlace;
        bestIso = localIso ?? remoteIso;
      }
      if (!winner) continue;
      favorites.push(winner);
      if (bestIso) favoritesAddedAt[place.id] = bestIso;
    }
  }
  return { favorites, favoritesAddedAt };
}

/** 訪問記録マージ（dedupe キー: placeId+visitedAt。tombstone に一致する記録は削除） */
export function mergeVisits(
  a: VisitRecord[],
  b: VisitRecord[],
  tombstones: VisitTombstone[],
): VisitRecord[] {
  const removed = new Set(tombstones.map((t) => visitKey(t.placeId, t.visitedAt)));
  const map = new Map<string, VisitRecord>();
  for (const v of [...a, ...b]) {
    const key = visitKey(v.placeId, v.visitedAt);
    if (removed.has(key)) continue;
    if (!map.has(key)) map.set(key, v);
  }
  return [...map.values()]
    .sort((x, y) => timeOf(y.visitedAt) - timeOf(x.visitedAt))
    .slice(0, 100);
}

/** 除外スポットマージ（excludedAt を追加時刻として使用。removedAt 以下なら削除が勝つ） */
export function mergeExcluded(
  a: ExcludedPlace[],
  b: ExcludedPlace[],
  tombstones: SyncTombstone[],
): ExcludedPlace[] {
  const map = new Map<string, ExcludedPlace>();
  for (const e of [...a, ...b]) {
    const existing = map.get(e.placeId);
    if (
      !existing ||
      timeOf(e.excludedAt) > timeOf(existing.excludedAt) ||
      (timeOf(e.excludedAt) === timeOf(existing.excludedAt) &&
        !contentWinsLocal(existing, e))
    ) {
      map.set(e.placeId, e);
    }
  }
  const removedAtById = new Map(tombstones.map((t) => [t.placeId, timeOf(t.removedAt)]));
  return [...map.values()]
    .filter((e) => {
      const removedTime = removedAtById.get(e.placeId);
      return removedTime === undefined || timeOf(e.excludedAt) > removedTime;
    })
    .sort((x, y) => timeOf(y.excludedAt) - timeOf(x.excludedAt));
}

export function mergeSyncPayload(
  local: FamilySyncPayloadV2,
  remote: FamilySyncPayloadV2,
): FamilySyncPayloadV2 {
  const removedFavorites = mergeIdTombstones(local.removedFavorites, remote.removedFavorites);
  const removedVisits = mergeVisitTombstones(local.removedVisits, remote.removedVisits);
  const removedExclusions = mergeIdTombstones(
    local.removedExclusions,
    remote.removedExclusions,
  );

  // family/home は項目別LWW（時刻欠損＝epoch は必ず負ける。
  // 同時刻＝主に両方メタ無しのときは内容で決定的に選び、全端末を同じ側へ収束させる）
  const localFamilyTime = timeOf(local.familyUpdatedAt);
  const remoteFamilyTime = timeOf(remote.familyUpdatedAt);
  const familyFromRemote =
    remoteFamilyTime > localFamilyTime ||
    (remoteFamilyTime === localFamilyTime && !contentWinsLocal(local.family, remote.family));

  const localHomeTime = timeOf(local.homeUpdatedAt);
  const remoteHomeTime = timeOf(remote.homeUpdatedAt);
  const homeFromRemote =
    remoteHomeTime > localHomeTime ||
    (remoteHomeTime === localHomeTime && !contentWinsLocal(local.home, remote.home));

  const fav = mergeFavorites(local, remote, removedFavorites);

  return {
    version: SYNC_PAYLOAD_VERSION,
    updatedAt: new Date(
      Math.max(timeOf(local.updatedAt), timeOf(remote.updatedAt)),
    ).toISOString(),
    family: familyFromRemote ? remote.family : local.family,
    familyUpdatedAt: familyFromRemote ? remote.familyUpdatedAt : local.familyUpdatedAt,
    home: homeFromRemote ? remote.home : local.home,
    homeUpdatedAt: homeFromRemote ? remote.homeUpdatedAt : local.homeUpdatedAt,
    favorites: fav.favorites,
    favoritesAddedAt: fav.favoritesAddedAt,
    removedFavorites,
    visits: mergeVisits(local.visits, remote.visits, removedVisits),
    removedVisits,
    excluded: mergeExcluded(local.excluded, remote.excluded, removedExclusions),
    removedExclusions,
  };
}

/**
 * マージ結果をローカルへ反映。
 * 各項目とも現値と JSON 同値なら書込・notifyDataChanged をスキップする（storage 側で比較）。
 */
export function applySyncPayload(payload: FamilySyncPayloadV2): void {
  applySyncedFamily(payload.family, payload.familyUpdatedAt);
  applySyncedHome(payload.home, payload.homeUpdatedAt);
  applySyncedFavorites(payload.favorites, payload.favoritesAddedAt, payload.removedFavorites);
  applySyncedVisits(normalizeVisits(payload.visits as unknown[]), payload.removedVisits);
  applySyncedExcluded(payload.excluded, payload.removedExclusions);
}

function sanitizeAddedAt(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && v) out[k] = v;
  }
  return out;
}

function sanitizeIdTombstones(raw: unknown): SyncTombstone[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (t): t is SyncTombstone =>
      !!t &&
      typeof t === "object" &&
      typeof (t as SyncTombstone).placeId === "string" &&
      typeof (t as SyncTombstone).removedAt === "string",
  );
}

function sanitizeVisitTombstones(raw: unknown): VisitTombstone[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (t): t is VisitTombstone =>
      !!t &&
      typeof t === "object" &&
      typeof (t as VisitTombstone).placeId === "string" &&
      typeof (t as VisitTombstone).visitedAt === "string" &&
      typeof (t as VisitTombstone).removedAt === "string",
  );
}

/**
 * 受信データを検証して v2 に正規化する。
 * v1 ペイロードは「tombstone 空・時刻メタ欠損（epoch）」として安全に昇格する（クラッシュ禁止）。
 */
export function parseSyncPayload(raw: unknown): FamilySyncPayloadV2 | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Omit<Partial<FamilySyncPayloadV2>, "version"> & { version?: unknown };
  if (p.version !== 1 && p.version !== 2) return null;
  if (!p.updatedAt || typeof p.updatedAt !== "string") return null;
  if (!p.family || typeof p.family !== "object") return null;
  if (!p.home || typeof p.home !== "object") return null;
  if (!Array.isArray(p.favorites) || !Array.isArray(p.visits)) return null;

  return {
    version: SYNC_PAYLOAD_VERSION,
    updatedAt: p.updatedAt,
    family: p.family as FamilyProfile,
    familyUpdatedAt:
      typeof p.familyUpdatedAt === "string" && p.familyUpdatedAt
        ? p.familyUpdatedAt
        : SYNC_EPOCH,
    home: p.home as HomeBase,
    homeUpdatedAt:
      typeof p.homeUpdatedAt === "string" && p.homeUpdatedAt ? p.homeUpdatedAt : SYNC_EPOCH,
    favorites: p.favorites as Place[],
    favoritesAddedAt: sanitizeAddedAt(p.favoritesAddedAt),
    removedFavorites: sanitizeIdTombstones(p.removedFavorites),
    visits: normalizeVisits(p.visits as unknown[]),
    removedVisits: sanitizeVisitTombstones(p.removedVisits),
    excluded: Array.isArray(p.excluded) ? p.excluded : [],
    removedExclusions: sanitizeIdTombstones(p.removedExclusions),
  };
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === "object") {
    const src = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(src).sort()) {
      out[key] = sortKeysDeep(src[key]);
    }
    return out;
  }
  return value;
}

/**
 * 差分比較用フィンガープリント。
 * updatedAt（push のたびに変わる）を除き、配列順・オブジェクトキー順に依存しない正規形で比較する。
 * 一致 = 実質同一データ（apply / push をスキップしてよい）。
 */
export function syncPayloadFingerprint(payload: FamilySyncPayloadV2): string {
  const byPlaceId = (x: { placeId: string }, y: { placeId: string }) =>
    x.placeId.localeCompare(y.placeId);
  const byVisitKey = (
    x: { placeId: string; visitedAt: string },
    y: { placeId: string; visitedAt: string },
  ) => visitKey(x.placeId, x.visitedAt).localeCompare(visitKey(y.placeId, y.visitedAt));

  return JSON.stringify(
    sortKeysDeep({
      family: payload.family,
      familyUpdatedAt: payload.familyUpdatedAt,
      home: payload.home,
      homeUpdatedAt: payload.homeUpdatedAt,
      favorites: [...payload.favorites].sort((x, y) => x.id.localeCompare(y.id)),
      favoritesAddedAt: payload.favoritesAddedAt,
      removedFavorites: [...payload.removedFavorites].sort(byPlaceId),
      visits: [...payload.visits].sort(byVisitKey),
      removedVisits: [...payload.removedVisits].sort(byVisitKey),
      excluded: [...payload.excluded].sort(byPlaceId),
      removedExclusions: [...payload.removedExclusions].sort(byPlaceId),
    }),
  );
}
