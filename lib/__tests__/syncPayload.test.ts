import { describe, expect, it } from "vitest";
import {
  SYNC_PAYLOAD_VERSION,
  mergeExcluded,
  mergeSyncPayload,
  mergeVisits,
  parseSyncPayload,
  syncPayloadFingerprint,
  type FamilySyncPayloadV2,
} from "@/lib/syncPayload";
import { SYNC_EPOCH } from "@/lib/storage";
import type { ExcludedPlace, VisitRecord } from "@/lib/types";
import { makePlace } from "./testUtils";

const BASE = Date.now();

/** 現在からの相対分オフセットのISO時刻（tombstoneの90日TTLに掛からない範囲で使う） */
function iso(offsetMinutes: number): string {
  return new Date(BASE + offsetMinutes * 60_000).toISOString();
}

function makePayload(over: Partial<FamilySyncPayloadV2> = {}): FamilySyncPayloadV2 {
  return {
    version: 2,
    updatedAt: iso(0),
    family: { members: [{ ageGroup: "adult" }] },
    familyUpdatedAt: iso(-1000),
    home: { label: "自宅", lat: 35.17, lng: 136.88 },
    homeUpdatedAt: iso(-1000),
    favorites: [],
    favoritesAddedAt: {},
    removedFavorites: [],
    visits: [],
    removedVisits: [],
    excluded: [],
    removedExclusions: [],
    ...over,
  };
}

function visit(placeId: string, visitedAt: string): VisitRecord {
  return { placeId, placeName: placeId, placeArea: "テスト区", lat: 35, lng: 136, visitedAt };
}

function excludedPlace(placeId: string, excludedAt: string): ExcludedPlace {
  return { placeId, placeName: placeId, placeArea: "テスト区", excludedAt };
}

describe("parseSyncPayload", () => {
  it("v1ペイロード（tombstone無し）をクラッシュせずv2へ昇格する", () => {
    const v1 = {
      version: 1,
      updatedAt: iso(0),
      family: { members: [{ ageGroup: "toddler" }] },
      home: { label: "実家", lat: 35, lng: 136 },
      favorites: [makePlace({ id: "fav1" })],
      visits: [{ placeId: "p1", visitedAt: iso(-10) }],
      excluded: [excludedPlace("x1", iso(-5))],
    };
    const parsed = parseSyncPayload(v1);
    expect(parsed).not.toBeNull();
    expect(parsed!.version).toBe(SYNC_PAYLOAD_VERSION);
    // 時刻メタ欠損は epoch（LWWで必ず負ける側）
    expect(parsed!.familyUpdatedAt).toBe(SYNC_EPOCH);
    expect(parsed!.homeUpdatedAt).toBe(SYNC_EPOCH);
    expect(parsed!.removedFavorites).toEqual([]);
    expect(parsed!.removedVisits).toEqual([]);
    expect(parsed!.removedExclusions).toEqual([]);
    // 欠損フィールド付き visit も正規化されて保持される
    expect(parsed!.visits).toHaveLength(1);
    expect(parsed!.visits[0]!.placeName).toBe("不明な場所");
  });

  it("不正データは null（version不一致・必須欠落・非オブジェクト）", () => {
    expect(parseSyncPayload(null)).toBeNull();
    expect(parseSyncPayload("json文字列")).toBeNull();
    expect(parseSyncPayload({ ...makePayload(), version: 3 })).toBeNull();
    const noFamily: Record<string, unknown> = { ...makePayload() };
    delete noFamily.family;
    expect(parseSyncPayload(noFamily)).toBeNull();
    expect(parseSyncPayload({ ...makePayload(), favorites: "not-array" })).toBeNull();
  });

  it("壊れた tombstone / favoritesAddedAt はサニタイズして落とす", () => {
    const parsed = parseSyncPayload({
      ...makePayload(),
      favoritesAddedAt: { good: iso(0), bad: 123 },
      removedFavorites: [{ placeId: "a", removedAt: iso(0) }, { placeId: 1 }, null],
      removedVisits: [{ placeId: "a", visitedAt: iso(0), removedAt: iso(0) }, { placeId: "b" }],
    });
    expect(parsed!.favoritesAddedAt).toEqual({ good: iso(0) });
    expect(parsed!.removedFavorites).toHaveLength(1);
    expect(parsed!.removedVisits).toHaveLength(1);
  });
});

describe("mergeSyncPayload: お気に入りの tombstone", () => {
  const fav = makePlace({ id: "fav1" });

  it("削除（removedAt）が追加（addedAt）より後なら削除が勝つ", () => {
    const local = makePayload({ favorites: [fav], favoritesAddedAt: { fav1: iso(-60) } });
    const remote = makePayload({ removedFavorites: [{ placeId: "fav1", removedAt: iso(-30) }] });
    const merged = mergeSyncPayload(local, remote);
    expect(merged.favorites).toEqual([]);
    expect(merged.removedFavorites).toHaveLength(1);
  });

  it("removedAt より後に再追加されたら復活する", () => {
    const local = makePayload({ favorites: [fav], favoritesAddedAt: { fav1: iso(-10) } });
    const remote = makePayload({ removedFavorites: [{ placeId: "fav1", removedAt: iso(-30) }] });
    const merged = mergeSyncPayload(local, remote);
    expect(merged.favorites.map((p) => p.id)).toEqual(["fav1"]);
    expect(merged.favoritesAddedAt.fav1).toBe(iso(-10));
    // tombstone 自体は保持される（他端末への削除伝播用）
    expect(merged.removedFavorites).toHaveLength(1);
  });

  it("追加時刻メタ欠損（v1相当）は tombstone があれば削除される", () => {
    const local = makePayload({ favorites: [fav], favoritesAddedAt: {} });
    const remote = makePayload({ removedFavorites: [{ placeId: "fav1", removedAt: iso(-30) }] });
    expect(mergeSyncPayload(local, remote).favorites).toEqual([]);
  });
});

describe("mergeVisits", () => {
  it("placeId+visitedAt で dedupe し、同一スポットの複数回訪問を保持する", () => {
    const t1 = iso(-100);
    const t2 = iso(-50);
    const merged = mergeVisits([visit("p1", t1), visit("p1", t2)], [visit("p1", t1)], []);
    expect(merged).toHaveLength(2);
    // 新しい順にソートされる
    expect(merged.map((v) => v.visitedAt)).toEqual([t2, t1]);
  });

  it("tombstone に一致する訪問だけが削除される", () => {
    const t1 = iso(-100);
    const t2 = iso(-50);
    const merged = mergeVisits(
      [visit("p1", t1), visit("p1", t2)],
      [],
      [{ placeId: "p1", visitedAt: t1, removedAt: iso(-10) }],
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]!.visitedAt).toBe(t2);
  });
});

describe("mergeExcluded", () => {
  it("removedAt 以下の除外は削除が勝ち、再除外（後の excludedAt）は残る", () => {
    const tombs = [{ placeId: "x1", removedAt: iso(-10) }];
    expect(mergeExcluded([excludedPlace("x1", iso(-30))], [], tombs)).toEqual([]);
    const revived = mergeExcluded([excludedPlace("x1", iso(-5))], [], tombs);
    expect(revived.map((e) => e.placeId)).toEqual(["x1"]);
  });
});

describe("mergeSyncPayload: family/home の項目別LWW", () => {
  it("family と home は独立に更新時刻の新しい側が勝つ", () => {
    const local = makePayload({
      family: { members: [{ ageGroup: "adult" }, { ageGroup: "toddler" }] },
      familyUpdatedAt: iso(-10),
      home: { label: "ローカル家", lat: 35, lng: 136 },
      homeUpdatedAt: iso(-100),
    });
    const remote = makePayload({
      family: { members: [{ ageGroup: "adult" }] },
      familyUpdatedAt: iso(-50),
      home: { label: "リモート家", lat: 36, lng: 137 },
      homeUpdatedAt: iso(-20),
    });
    const merged = mergeSyncPayload(local, remote);
    expect(merged.family).toEqual(local.family);
    expect(merged.familyUpdatedAt).toBe(iso(-10));
    expect(merged.home).toEqual(remote.home);
    expect(merged.homeUpdatedAt).toBe(iso(-20));
  });

  it("v1由来（epoch）の family は実時刻メタ持ちに必ず負ける", () => {
    const v1side = makePayload({
      family: { members: [{ ageGroup: "baby" }] },
      familyUpdatedAt: SYNC_EPOCH,
    });
    const v2side = makePayload({
      family: { members: [{ ageGroup: "teen" }] },
      familyUpdatedAt: iso(-500),
    });
    expect(mergeSyncPayload(v1side, v2side).family).toEqual(v2side.family);
    expect(mergeSyncPayload(v2side, v1side).family).toEqual(v2side.family);
  });

  it("同時刻で内容が異なる場合はマージ方向によらず同じ側へ収束する（ピンポン防止）", () => {
    const t = iso(-40);
    const a = makePayload({ family: { members: [{ ageGroup: "adult" }] }, familyUpdatedAt: t });
    const b = makePayload({ family: { members: [{ ageGroup: "elementary" }] }, familyUpdatedAt: t });
    expect(mergeSyncPayload(a, b).family).toEqual(mergeSyncPayload(b, a).family);
  });
});

describe("syncPayloadFingerprint", () => {
  it("配列順・updatedAt の違いは無視され、内容の違いは検出される", () => {
    const p1 = makePlace({ id: "p1" });
    const p2 = makePlace({ id: "p2" });
    const a = makePayload({ favorites: [p1, p2], updatedAt: iso(0) });
    const b = makePayload({ favorites: [p2, p1], updatedAt: iso(30) });
    expect(syncPayloadFingerprint(a)).toBe(syncPayloadFingerprint(b));

    const c = makePayload({ favorites: [p1], updatedAt: iso(0) });
    expect(syncPayloadFingerprint(a)).not.toBe(syncPayloadFingerprint(c));
  });
});
