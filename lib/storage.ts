import type {
  ExcludedPlace,
  FamilyProfile,
  HomeBase,
  Place,
  VisitRecord,
} from "./types";
import { normalizeVisits } from "./visits";

const KEYS = {
  family: "weekend-planner/family",
  home: "weekend-planner/home",
  favorites: "weekend-planner/favorites",
  visits: "weekend-planner/visits",
  excluded: "weekend-planner/excluded",
  syncCode: "weekend-planner/sync-code",
  syncMeta: "weekend-planner/sync-meta",
  lastSession: "weekend-planner/last-session",
  // 同期v2用メタ（項目別更新時刻・追加時刻・削除tombstone）
  familyUpdatedAt: "weekend-planner/family-updated-at",
  homeUpdatedAt: "weekend-planner/home-updated-at",
  favoritesAddedAt: "weekend-planner/favorites-added-at",
  removedFavorites: "weekend-planner/removed-favorites",
  removedVisits: "weekend-planner/removed-visits",
  removedExclusions: "weekend-planner/removed-exclusions",
};

/** 時刻メタが無い既存データの扱い（v1相当＝LWWで負ける） */
export const SYNC_EPOCH = "1970-01-01T00:00:00.000Z";

/** saveSyncCode / clearSyncCode 時に window へ発火するイベント名 */
export const SYNC_CODE_CHANGED_EVENT = "weekend-planner-sync-code-changed";

/** 削除tombstone（お気に入り・除外スポット用: placeId 単位） */
export type SyncTombstone = {
  placeId: string;
  removedAt: string;
};

/** 削除tombstone（訪問記録用: placeId+visitedAt 単位） */
export type VisitTombstone = {
  placeId: string;
  visitedAt: string;
  removedAt: string;
};

/** tombstone の保持期間（90日） */
export const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

/** 90日を超えた（または時刻が壊れた）tombstoneを掃除する */
export function pruneSyncTombstones<T extends { removedAt: string }>(list: T[]): T[] {
  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
  return list.filter((t) => {
    const time = new Date(t.removedAt).getTime();
    return Number.isFinite(time) && time >= cutoff;
  });
}

export const NAGOYA_DEFAULT: HomeBase = {
  label: "名古屋駅",
  lat: 35.1709,
  lng: 136.8815,
};

export const DEFAULT_FAMILY: FamilyProfile = {
  members: [{ ageGroup: "adult" }, { ageGroup: "adult" }],
};

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readJSON<T>(key: string, fallback: T): T {
  if (!isBrowser()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function readTimeMeta(key: string): string {
  const raw = readJSON<unknown>(key, null);
  return typeof raw === "string" && raw ? raw : SYNC_EPOCH;
}

function sanitizeIdTombstonesRaw(raw: unknown): SyncTombstone[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (t): t is SyncTombstone =>
      !!t &&
      typeof t === "object" &&
      typeof (t as SyncTombstone).placeId === "string" &&
      typeof (t as SyncTombstone).removedAt === "string",
  );
}

function sanitizeVisitTombstonesRaw(raw: unknown): VisitTombstone[] {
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

export function loadFamilyUpdatedAt(): string {
  return readTimeMeta(KEYS.familyUpdatedAt);
}

export function loadHomeUpdatedAt(): string {
  return readTimeMeta(KEYS.homeUpdatedAt);
}

export function loadFavoritesAddedAt(): Record<string, string> {
  const raw = readJSON<unknown>(KEYS.favoritesAddedAt, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && v) out[k] = v;
  }
  return out;
}

export function loadRemovedFavorites(): SyncTombstone[] {
  return pruneSyncTombstones(sanitizeIdTombstonesRaw(readJSON<unknown>(KEYS.removedFavorites, [])));
}

export function loadRemovedVisits(): VisitTombstone[] {
  return pruneSyncTombstones(sanitizeVisitTombstonesRaw(readJSON<unknown>(KEYS.removedVisits, [])));
}

export function loadRemovedExclusions(): SyncTombstone[] {
  return pruneSyncTombstones(
    sanitizeIdTombstonesRaw(readJSON<unknown>(KEYS.removedExclusions, [])),
  );
}

export function loadFamily(): FamilyProfile {
  return readJSON<FamilyProfile>(KEYS.family, DEFAULT_FAMILY);
}

export function saveFamily(profile: FamilyProfile): void {
  writeJSON(KEYS.family, profile);
  writeJSON(KEYS.familyUpdatedAt, new Date().toISOString());
  notifyDataChangedIfBrowser();
}

export function loadHome(): HomeBase {
  return readJSON<HomeBase>(KEYS.home, NAGOYA_DEFAULT);
}

export function saveHome(home: HomeBase): void {
  writeJSON(KEYS.home, home);
  writeJSON(KEYS.homeUpdatedAt, new Date().toISOString());
  notifyDataChangedIfBrowser();
}

export function loadFavorites(): Place[] {
  return readJSON<Place[]>(KEYS.favorites, []);
}

export function saveFavorites(places: Place[]): void {
  writeJSON(KEYS.favorites, places);
  notifyDataChangedIfBrowser();
}

function recordRemovedFavorite(placeId: string): void {
  const rest = loadRemovedFavorites().filter((t) => t.placeId !== placeId);
  writeJSON(
    KEYS.removedFavorites,
    pruneSyncTombstones([{ placeId, removedAt: new Date().toISOString() }, ...rest]),
  );
}

export function addFavorite(place: Place): Place[] {
  const current = loadFavorites();
  if (current.find((p) => p.id === place.id)) return current;
  const next = [...current, place];
  const addedAt = loadFavoritesAddedAt();
  addedAt[place.id] = new Date().toISOString();
  writeJSON(KEYS.favoritesAddedAt, addedAt);
  saveFavorites(next);
  return next;
}

export function removeFavorite(id: string): Place[] {
  const current = loadFavorites();
  const next = current.filter((p) => p.id !== id);
  if (next.length !== current.length) {
    recordRemovedFavorite(id);
    const addedAt = loadFavoritesAddedAt();
    if (id in addedAt) {
      delete addedAt[id];
      writeJSON(KEYS.favoritesAddedAt, addedAt);
    }
  }
  saveFavorites(next);
  return next;
}

export function loadVisits(): VisitRecord[] {
  const raw = readJSON<unknown[]>(KEYS.visits, []);
  return normalizeVisits(raw);
}

export function recordVisit(place: Pick<Place, "id" | "name" | "area" | "lat" | "lng">): VisitRecord[] {
  const visits = loadVisits();
  const next: VisitRecord[] = [
    {
      placeId: place.id,
      placeName: place.name,
      placeArea: place.area,
      lat: place.lat,
      lng: place.lng,
      visitedAt: new Date().toISOString(),
    },
    ...visits,
  ].slice(0, 100);
  writeJSON(KEYS.visits, next);
  notifyDataChangedIfBrowser();
  return next;
}

function recordRemovedVisits(visits: VisitRecord[]): void {
  if (visits.length === 0) return;
  const removedAt = new Date().toISOString();
  const keyOf = (placeId: string, visitedAt: string) => `${placeId}\u0000${visitedAt}`;
  const keys = new Set(visits.map((v) => keyOf(v.placeId, v.visitedAt)));
  const rest = loadRemovedVisits().filter((t) => !keys.has(keyOf(t.placeId, t.visitedAt)));
  writeJSON(
    KEYS.removedVisits,
    pruneSyncTombstones([
      ...visits.map((v) => ({ placeId: v.placeId, visitedAt: v.visitedAt, removedAt })),
      ...rest,
    ]),
  );
}

export function removeVisit(placeId: string): VisitRecord[] {
  const current = loadVisits();
  recordRemovedVisits(current.filter((v) => v.placeId === placeId));
  const next = current.filter((v) => v.placeId !== placeId);
  writeJSON(KEYS.visits, next);
  notifyDataChangedIfBrowser();
  return next;
}

export function clearVisits(): void {
  recordRemovedVisits(loadVisits());
  writeJSON(KEYS.visits, []);
  notifyDataChanged();
}

export function saveVisits(visits: VisitRecord[]): void {
  writeJSON(KEYS.visits, visits);
  notifyDataChanged();
}

export function loadSyncCode(): string | null {
  const code = readJSON<string | null>(KEYS.syncCode, null);
  if (!code || typeof code !== "string") return null;
  return code.trim().toUpperCase() || null;
}

function dispatchSyncCodeChanged(): void {
  if (!isBrowser()) return;
  window.dispatchEvent(new CustomEvent(SYNC_CODE_CHANGED_EVENT));
}

export function saveSyncCode(code: string): void {
  writeJSON(KEYS.syncCode, code.trim().toUpperCase());
  dispatchSyncCodeChanged();
}

export function clearSyncCode(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(KEYS.syncCode);
    window.localStorage.removeItem(KEYS.syncMeta);
  } catch {
    // ignore
  }
  dispatchSyncCodeChanged();
}

export type SyncMeta = {
  lastSyncedAt: string | null;
  lastError: string | null;
};

export function loadSyncMeta(): SyncMeta {
  return readJSON<SyncMeta>(KEYS.syncMeta, { lastSyncedAt: null, lastError: null });
}

export function saveSyncMeta(meta: SyncMeta): void {
  writeJSON(KEYS.syncMeta, meta);
}

let dataChangeListeners: Array<() => void> = [];

/** 同期・UI更新用（localStorage 変更の通知） */
export function onDataChanged(listener: () => void): () => void {
  dataChangeListeners.push(listener);
  return () => {
    dataChangeListeners = dataChangeListeners.filter((l) => l !== listener);
  };
}

export function notifyDataChanged(): void {
  if (!isBrowser()) return;
  dataChangeListeners.forEach((l) => {
    try {
      l();
    } catch {
      // ignore
    }
  });
  window.dispatchEvent(new CustomEvent("weekend-planner-data-changed"));
}

function notifyDataChangedIfBrowser(): void {
  notifyDataChanged();
}

export function loadExcluded(): ExcludedPlace[] {
  return readJSON<ExcludedPlace[]>(KEYS.excluded, []);
}

export function addExcluded(
  place: Pick<Place, "id" | "name" | "area">,
): ExcludedPlace[] {
  const current = loadExcluded();
  if (current.some((e) => e.placeId === place.id)) return current;
  const next: ExcludedPlace[] = [
    {
      placeId: place.id,
      placeName: place.name,
      placeArea: place.area,
      excludedAt: new Date().toISOString(),
    },
    ...current,
  ];
  writeJSON(KEYS.excluded, next);
  notifyDataChangedIfBrowser();
  return next;
}

function recordRemovedExclusions(placeIds: string[]): void {
  if (placeIds.length === 0) return;
  const removedAt = new Date().toISOString();
  const ids = new Set(placeIds);
  const rest = loadRemovedExclusions().filter((t) => !ids.has(t.placeId));
  writeJSON(
    KEYS.removedExclusions,
    pruneSyncTombstones([...placeIds.map((placeId) => ({ placeId, removedAt })), ...rest]),
  );
}

export function removeExcluded(placeId: string): ExcludedPlace[] {
  const current = loadExcluded();
  if (current.some((e) => e.placeId === placeId)) {
    recordRemovedExclusions([placeId]);
  }
  const next = current.filter((e) => e.placeId !== placeId);
  writeJSON(KEYS.excluded, next);
  notifyDataChangedIfBrowser();
  return next;
}

export function clearExcluded(): void {
  recordRemovedExclusions(loadExcluded().map((e) => e.placeId));
  writeJSON(KEYS.excluded, []);
  notifyDataChangedIfBrowser();
}

export function saveExcluded(excluded: ExcludedPlace[]): void {
  writeJSON(KEYS.excluded, excluded);
  notifyDataChangedIfBrowser();
}

// ---- 同期適用用ヘルパー ----
// saveFamily 等と違い「今の時刻」を刻印せず、マージ結果の時刻メタをそのまま保存する。
// データが現値と同一なら書込も notifyDataChanged もしない（無変更サイクルの再レンダー防止）。

export function applySyncedFamily(profile: FamilyProfile, updatedAt: string): boolean {
  const changed = JSON.stringify(loadFamily()) !== JSON.stringify(profile);
  if (changed) writeJSON(KEYS.family, profile);
  if (loadFamilyUpdatedAt() !== updatedAt) writeJSON(KEYS.familyUpdatedAt, updatedAt);
  if (changed) notifyDataChangedIfBrowser();
  return changed;
}

export function applySyncedHome(home: HomeBase, updatedAt: string): boolean {
  const changed = JSON.stringify(loadHome()) !== JSON.stringify(home);
  if (changed) writeJSON(KEYS.home, home);
  if (loadHomeUpdatedAt() !== updatedAt) writeJSON(KEYS.homeUpdatedAt, updatedAt);
  if (changed) notifyDataChangedIfBrowser();
  return changed;
}

export function applySyncedFavorites(
  places: Place[],
  addedAt: Record<string, string>,
  removed: SyncTombstone[],
): boolean {
  const changed = JSON.stringify(loadFavorites()) !== JSON.stringify(places);
  if (changed) writeJSON(KEYS.favorites, places);
  if (JSON.stringify(loadFavoritesAddedAt()) !== JSON.stringify(addedAt)) {
    writeJSON(KEYS.favoritesAddedAt, addedAt);
  }
  if (JSON.stringify(loadRemovedFavorites()) !== JSON.stringify(removed)) {
    writeJSON(KEYS.removedFavorites, removed);
  }
  if (changed) notifyDataChangedIfBrowser();
  return changed;
}

export function applySyncedVisits(visits: VisitRecord[], removed: VisitTombstone[]): boolean {
  const changed = JSON.stringify(loadVisits()) !== JSON.stringify(visits);
  if (changed) writeJSON(KEYS.visits, visits);
  if (JSON.stringify(loadRemovedVisits()) !== JSON.stringify(removed)) {
    writeJSON(KEYS.removedVisits, removed);
  }
  if (changed) notifyDataChangedIfBrowser();
  return changed;
}

export function applySyncedExcluded(
  excluded: ExcludedPlace[],
  removed: SyncTombstone[],
): boolean {
  const changed = JSON.stringify(loadExcluded()) !== JSON.stringify(excluded);
  if (changed) writeJSON(KEYS.excluded, excluded);
  if (JSON.stringify(loadRemovedExclusions()) !== JSON.stringify(removed)) {
    writeJSON(KEYS.removedExclusions, removed);
  }
  if (changed) notifyDataChangedIfBrowser();
  return changed;
}

export function saveLastSession<T>(session: T): void {
  writeJSON(KEYS.lastSession, session);
}

export function loadLastSession<T>(): T | null {
  return readJSON<T | null>(KEYS.lastSession, null);
}

export function exportAll(): string {
  const syncCode = loadSyncCode();
  return JSON.stringify(
    {
      family: loadFamily(),
      home: loadHome(),
      favorites: loadFavorites(),
      visits: loadVisits(),
      excluded: loadExcluded(),
      // 同期v2メタ（往復インポートで同期状態が壊れないように含める）
      familyUpdatedAt: loadFamilyUpdatedAt(),
      homeUpdatedAt: loadHomeUpdatedAt(),
      favoritesAddedAt: loadFavoritesAddedAt(),
      removedFavorites: loadRemovedFavorites(),
      removedVisits: loadRemovedVisits(),
      removedExclusions: loadRemovedExclusions(),
      ...(syncCode ? { syncCode } : {}),
    },
    null,
    2,
  );
}

export function importAll(json: string): boolean {
  try {
    const data = JSON.parse(json);
    // インポート = 「明示的な再追加」。バックアップ取得後に発生した削除 tombstone
    // （ローカル・リモート双方）に復元アイテムが打ち消されないよう、
    // 追加時刻は常に「今」で刻印し、復元対象に一致する tombstone は落とす。
    const now = new Date().toISOString();
    if (data.family) saveFamily(data.family);
    if (data.home) saveHome(data.home);
    if (data.favorites) saveFavorites(data.favorites);
    if (data.visits) saveVisits(normalizeVisits(data.visits));
    if (Array.isArray(data.excluded)) {
      // excludedAt が追加時刻を兼ねるため「今」に引き上げて tombstone に勝たせる
      saveExcluded(
        (data.excluded as ExcludedPlace[]).map((e) => ({ ...e, excludedAt: now })),
      );
    }
    if (typeof data.familyUpdatedAt === "string" && data.familyUpdatedAt) {
      writeJSON(KEYS.familyUpdatedAt, data.familyUpdatedAt);
    }
    if (typeof data.homeUpdatedAt === "string" && data.homeUpdatedAt) {
      writeJSON(KEYS.homeUpdatedAt, data.homeUpdatedAt);
    }
    if (Array.isArray(data.favorites)) {
      const addedAt: Record<string, string> = {};
      for (const p of data.favorites as Array<{ id?: unknown }>) {
        if (p && typeof p.id === "string") addedAt[p.id] = now;
      }
      writeJSON(KEYS.favoritesAddedAt, addedAt);
    }
    // tombstone はバックアップ側を採用しつつ、いま復元したアイテムに一致するものは除去
    const importedFavIds = new Set(
      Array.isArray(data.favorites)
        ? (data.favorites as Array<{ id?: unknown }>)
            .map((p) => (p && typeof p.id === "string" ? p.id : null))
            .filter((v): v is string => v !== null)
        : [],
    );
    const importedVisitKeys = new Set(
      Array.isArray(data.visits)
        ? normalizeVisits(data.visits).map((v) => `${v.placeId} ${v.visitedAt}`)
        : [],
    );
    const importedExcludedIds = new Set(
      Array.isArray(data.excluded)
        ? (data.excluded as Array<{ placeId?: unknown }>)
            .map((e) => (e && typeof e.placeId === "string" ? e.placeId : null))
            .filter((v): v is string => v !== null)
        : [],
    );
    const baseRemovedFavorites = Array.isArray(data.removedFavorites)
      ? sanitizeIdTombstonesRaw(data.removedFavorites)
      : loadRemovedFavorites();
    writeJSON(
      KEYS.removedFavorites,
      pruneSyncTombstones(
        baseRemovedFavorites.filter((t) => !importedFavIds.has(t.placeId)),
      ),
    );
    const baseRemovedVisits = Array.isArray(data.removedVisits)
      ? sanitizeVisitTombstonesRaw(data.removedVisits)
      : loadRemovedVisits();
    writeJSON(
      KEYS.removedVisits,
      pruneSyncTombstones(
        baseRemovedVisits.filter(
          (t) => !importedVisitKeys.has(`${t.placeId} ${t.visitedAt}`),
        ),
      ),
    );
    const baseRemovedExclusions = Array.isArray(data.removedExclusions)
      ? sanitizeIdTombstonesRaw(data.removedExclusions)
      : loadRemovedExclusions();
    writeJSON(
      KEYS.removedExclusions,
      pruneSyncTombstones(
        baseRemovedExclusions.filter((t) => !importedExcludedIds.has(t.placeId)),
      ),
    );
    if (typeof data.syncCode === "string" && data.syncCode.trim()) {
      saveSyncCode(data.syncCode);
    }
    notifyDataChangedIfBrowser();
    return true;
  } catch {
    return false;
  }
}
