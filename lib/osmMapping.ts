/**
 * OpenStreetMap 要素 → Place 変換（import スクリプト用）
 */
import type {
  AgeGroup,
  Budget,
  FoodCategory,
  Mood,
  Place,
  PlaceTag,
} from "./types";

/** 東海〜関西の取得範囲（南,西,北,東）— Overpass はバッチ分割必須 */
export const TOKAI_KANSAI_REGION_BBOX = {
  south: 34.35,
  west: 134.65,
  north: 35.55,
  east: 137.25,
} as const;

/** @deprecated 互換用エイリアス */
export const NAGOYA_REGION_BBOX = TOKAI_KANSAI_REGION_BBOX;

export type OsmElement = {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
};

const NAME_BLOCK =
  /^(.*)(コンビニ|ATM|ＡＴＭ|駐車場|トイレ|更衣室|券売機|自販機|コインランドリー|ガソリンスタンド|ENEOS|セブン|ローソン|ファミリーマート|ミニストップ|デイリーヤマザキ)(.*)$/i;

/**
 * 明らかな汎用チェーン・量販店（お出かけスポット提案として不適切な名称）。
 * 部分一致で除外するため、誤爆しにくい固有性の高い語のみ載せる。
 */
const CHAIN_NAME_BLOCK =
  /((?<![ァ-ヴー])イオン|アピタ|ピアゴ|ニトリ|ドン・キホーテ|ドンキホーテ|ラウンドワン|ROUND1|イトーヨーカドー|イトーヨーカ堂|ヨドバシカメラ|ビックカメラ|エディオン|ヤマダ電機|ヤマダデンキ|ケーズデンキ|ジョーシン|カインズ|コーナン|コメリ|ビバホーム|DCMカーマ|しまむら|西松屋|ユニクロ|ダイソー|セリア|キャンドゥ|業務スーパー|マックスバリュ|平和堂|ゆめタウン|ゲオ|TSUTAYA|ブックオフ|ハードオフ|オフハウス|トイザらス|タイトーステーション|ナムコ|GiGO|快活CLUB|カラオケ館|ビッグエコー|ジャンカラ|コート・ダジュール|まねきねこ)/i;

/** 記号・数字始まりの名称を弾く（文字＝かな・漢字・英字などで始まること） */
const NAME_MUST_START_WITH_LETTER = /^\p{L}/u;

/** 分割クエリ（Overpass タイムアウト・接続切れ対策） */
export function buildOverpassQueries(bbox = TOKAI_KANSAI_REGION_BBOX): string[] {
  const { south, west, north, east } = bbox;
  const box = `(${south},${west},${north},${east})`;
  return [
    `[out:json][timeout:90];(nwr["tourism"~"^(museum|attraction|zoo|aquarium|theme_park|gallery|viewpoint)$"]["name"]${box};);out center tags;`,
    `[out:json][timeout:90];(nwr["leisure"~"^(garden|playground|nature_reserve|water_park)$"]["name"]${box};);out center tags;`,
    `[out:json][timeout:90];(nwr["leisure"="park"]["name"]["wikipedia"]${box};);out center tags;`,
    `[out:json][timeout:90];(nwr["leisure"="park"]["name"]["website"]${box};);out center tags;`,
    `[out:json][timeout:90];(nwr["historic"~"^(castle|monument|archaeological_site|ruins|temple|shrine)$"]["name"]${box};);out center tags;`,
    `[out:json][timeout:90];(nwr["amenity"~"^(restaurant|cafe)$"]["cuisine"]["name"]${box};);out center tags;`,
  ];
}

/**
 * 拠点まわりのライブ検索用（半径メートル）。サーバーレス向けに短め timeout。
 */
export function buildAroundOverpassQueries(
  lat: number,
  lng: number,
  radiusM: number,
  includeFood: boolean,
): string[] {
  const r = Math.round(Math.min(Math.max(radiusM, 2000), 55_000));
  const around = `(around:${r},${lat},${lng})`;
  // timeout はライブ側クライアントの1試行タイムアウト(12s)に合わせる
  const queries = [
    `[out:json][timeout:12];(nwr["tourism"~"^(museum|attraction|zoo|aquarium|theme_park|gallery|viewpoint)$"]["name"]${around};);out center tags;`,
    `[out:json][timeout:12];(nwr["leisure"~"^(garden|playground|nature_reserve|water_park)$"]["name"]${around};nwr["leisure"="park"]["name"]["wikipedia"]${around};nwr["leisure"="park"]["name"]["website"]${around};);out center tags;`,
    `[out:json][timeout:12];(nwr["historic"~"^(castle|monument|archaeological_site|ruins|temple|shrine)$"]["name"]${around};);out center tags;`,
  ];
  if (includeFood) {
    queries.push(
      `[out:json][timeout:12];(nwr["amenity"~"^(restaurant|cafe)$"]["cuisine"]["name"]${around};);out center tags;`,
    );
  }
  return queries;
}

const HISTORIC_ALLOW = new Set([
  "castle",
  "monument",
  "archaeological_site",
  "ruins",
  "temple",
  "shrine",
]);

/** 取り込み対象か（Overpass 後の追加フィルタ） */
export function shouldIncludeOsmTags(tags: Record<string, string>): boolean {
  if (tags.leisure === "park") {
    return Boolean(tags.wikipedia || tags.wikidata || tags.website);
  }
  if (tags.leisure === "playground") {
    // 「◯◯広場/ひろば」だけの街区公園の遊具広場が候補の大半を占めるため、
    // 裏付け（wikipedia/website 等）がある場合のみ残す
    const nm = tags["name:ja"]?.trim() || tags.name?.trim() || "";
    if (/広場|ひろば/.test(nm)) {
      return Boolean(tags.wikipedia || tags.wikidata || tags.website);
    }
  }
  if (tags.historic) {
    return HISTORIC_ALLOW.has(tags.historic);
  }
  if (tags.amenity === "restaurant" || tags.amenity === "cafe") {
    return Boolean(tags.cuisine?.trim());
  }
  if (tags.amenity === "fast_food") return false;
  if (tags.tourism === "artwork") return false;
  return true;
}

function pickName(tags: Record<string, string>): string | null {
  const name =
    tags["name:ja"]?.trim() ||
    tags.name?.trim() ||
    tags["name:en"]?.trim() ||
    null;
  // 3文字未満・記号/数字始まりは無意味な名称として除外
  if (!name || name.length < 3) return null;
  if (!NAME_MUST_START_WITH_LETTER.test(name)) return null;
  if (NAME_BLOCK.test(name)) return null;
  if (CHAIN_NAME_BLOCK.test(name)) return null;
  return name.slice(0, 80);
}

function coords(el: OsmElement): { lat: number; lng: number } | null {
  if (el.lat != null && el.lon != null) {
    return { lat: el.lat, lng: el.lon };
  }
  if (el.center) {
    return { lat: el.center.lat, lng: el.center.lon };
  }
  return null;
}

function pickArea(tags: Record<string, string>): string {
  return (
    tags["addr:suburb"]?.trim() ||
    tags["addr:city"]?.trim() ||
    tags["addr:quarter"]?.trim() ||
    tags["addr:province"]?.trim() ||
    "周辺"
  ).slice(0, 24);
}

function osmId(el: OsmElement): string {
  return `osm-${el.type}-${el.id}`;
}

function inferFromTourism(
  tourism: string,
): { tags: PlaceTag[]; moods: Mood[]; ageMin?: AgeGroup } {
  switch (tourism) {
    case "museum":
      return {
        tags: ["indoor", "museum", "rainy-day", "kids-ok", "teens-ok"],
        moods: ["culture", "learn"],
        ageMin: "toddler",
      };
    case "gallery":
      // ギャラリーは子連れ向きとは限らないため kids-ok を自動付与しない
      return {
        tags: ["indoor", "art", "rainy-day", "teens-ok"],
        moods: ["culture", "learn"],
        ageMin: "elementary",
      };
    case "zoo":
      return {
        tags: ["outdoor", "zoo", "nature", "kids-ok", "stroller-ok"],
        moods: ["nature", "active"],
        ageMin: "baby",
      };
    case "aquarium":
      return {
        tags: ["indoor", "aquarium", "rainy-day", "kids-ok"],
        moods: ["nature", "learn"],
        ageMin: "toddler",
      };
    case "theme_park":
      return {
        tags: ["outdoor", "kids-ok", "teens-ok"],
        moods: ["thrill", "active"],
        ageMin: "toddler",
      };
    case "viewpoint":
    case "artwork":
      return {
        tags: ["outdoor", "view", "teens-ok"],
        moods: ["relax", "culture"],
        ageMin: "elementary",
      };
    default:
      return {
        tags: ["outdoor", "kids-ok", "teens-ok"],
        moods: ["culture", "relax"],
        ageMin: "toddler",
      };
  }
}

function inferFromLeisure(
  leisure: string,
): { tags: PlaceTag[]; moods: Mood[]; ageMin?: AgeGroup } {
  switch (leisure) {
    case "playground":
      return {
        tags: ["outdoor", "playground", "kids-ok", "stroller-ok", "free"],
        moods: ["active", "relax"],
        ageMin: "baby",
      };
    case "nature_reserve":
      return {
        tags: ["outdoor", "nature", "park"],
        moods: ["nature", "relax"],
        ageMin: "toddler",
      };
    case "water_park":
      return {
        tags: ["outdoor", "kids-ok", "teens-ok"],
        moods: ["active", "thrill"],
        ageMin: "elementary",
      };
    case "garden":
      return {
        tags: ["outdoor", "park", "nature", "view"],
        moods: ["relax", "nature"],
        ageMin: "toddler",
      };
    default:
      return {
        tags: ["outdoor", "park", "nature", "kids-ok", "free"],
        moods: ["nature", "relax"],
        ageMin: "baby",
      };
  }
}

function historicMeta(): { tags: PlaceTag[]; moods: Mood[]; ageMin?: AgeGroup } {
  return {
    tags: ["outdoor", "history", "teens-ok"],
    moods: ["culture", "relax"],
    ageMin: "elementary",
  };
}

function mapCuisine(cuisine: string): FoodCategory[] {
  const c = cuisine.toLowerCase();
  const out: FoodCategory[] = [];
  const add = (cat: FoodCategory) => {
    if (!out.includes(cat)) out.push(cat);
  };

  if (/ramen|ラーメン/.test(c)) add("ramen");
  if (/sushi|寿司|刺身/.test(c)) add("sushi");
  if (/udon|うどん|そば|soba|きしめん/.test(c)) add("udon-soba");
  if (/noodle|麺/.test(c) && !out.includes("ramen") && !out.includes("udon-soba")) {
    add("udon-soba");
  }
  if (/tonkatsu|かつ|カツ|味噌カツ|katsu|karaage|唐揚/.test(c)) add("tonkatsu");
  if (/yakiniku|焼肉|bbq|barbecue/.test(c)) add("yakiniku");
  if (/izakaya|居酒屋|yakitori|焼鳥/.test(c)) add("izakaya");
  if (/seafood|魚|海鮮|unagi|鰻|ひつまぶし|あなご/.test(c)) add("seafood");
  if (/chinese|中華|dumpling|餃子/.test(c)) add("chinese");
  if (/korean|韓国|bibimbap|キムチ/.test(c)) add("korean");
  if (/italian|イタリア|pasta|パスタ/.test(c)) add("italian");
  if (/pizza|ピザ/.test(c)) add("pizza");
  if (/french|フランス|bistro/.test(c)) add("french");
  if (/thai|ベトナム|vietnam|asian|アジア|台湾|taiwan/.test(c)) add("asian");
  if (/indian|インド/.test(c)) add("indian");
  if (/curry|カレー/.test(c)) add("curry");
  if (/burger|ハンバーガ/.test(c)) add("hamburger");
  if (/okonomiyaki|お好み焼き|takoyaki|たこ焼き|もんじゃ/.test(c)) add("okonomiyaki");
  if (/cafe|coffee|カフェ|コーヒー|tea/.test(c)) add("cafe");
  if (/dessert|cake|sweet|スイーツ|甘味|ice_cream|パフェ/.test(c)) add("sweets");
  if (/bakery|パン|bread|サンドイッチ|sandwich/.test(c)) add("bakery");
  if (/buffet|食べ放題|ビュッフェ|shabu|しゃぶ|sukiyaki/.test(c)) add("buffet");
  if (/family|ファミレス|食堂|定食|teishoku/.test(c)) add("family");
  if (/japanese|和食|名古屋|local/.test(c)) add("japanese");

  if (out.length === 0) add("japanese");
  return out;
}

function inferRestaurant(
  tags: Record<string, string>,
): { tags: PlaceTag[]; moods: Mood[]; foodCategories: FoodCategory[] } {
  const amenity = tags.amenity ?? "";
  const isCafe = amenity === "cafe" || /cafe|coffee/.test(tags.cuisine ?? "");
  const placeTags: PlaceTag[] = isCafe
    ? ["indoor", "cafe", "food", "rainy-day", "kids-ok"]
    : ["indoor", "food", "rainy-day", "kids-ok"];
  const moods: Mood[] = ["food"];
  const foodCategories = mapCuisine(tags.cuisine ?? (isCafe ? "cafe" : "japanese"));
  return { tags: placeTags, moods, foodCategories };
}

function inferBudget(tags: Record<string, string>): Budget {
  const fee = tags.fee ?? tags.charge ?? "";
  if (/no|free|無料/i.test(fee)) return "free";
  return "low";
}

export function mapOsmElementToPlace(el: OsmElement): Place | null {
  const tags = el.tags;
  if (!tags) return null;
  if (!shouldIncludeOsmTags(tags)) return null;

  const name = pickName(tags);
  if (!name) return null;

  const pos = coords(el);
  if (!pos) return null;

  let meta: {
    tags: PlaceTag[];
    moods: Mood[];
    ageMin?: AgeGroup;
    foodCategories?: FoodCategory[];
  };

  if (tags.tourism) {
    meta = inferFromTourism(tags.tourism);
  } else if (tags.leisure) {
    meta = inferFromLeisure(tags.leisure);
  } else if (tags.historic) {
    meta = historicMeta();
  } else if (
    tags.amenity === "restaurant" ||
    tags.amenity === "cafe" ||
    tags.amenity === "fast_food"
  ) {
    const r = inferRestaurant(tags);
    meta = r;
  } else {
    return null;
  }

  const description =
    tags.description?.trim()?.slice(0, 120) ||
    `OpenStreetMapより（${tags.tourism || tags.leisure || tags.historic || tags.amenity || "スポット"}）`;

  const place: Place = {
    id: osmId(el),
    name,
    area: pickArea(tags),
    lat: pos.lat,
    lng: pos.lng,
    tags: meta.tags,
    moods: meta.moods,
    duration: ["half", "full"],
    budget: inferBudget(tags),
    transport: ["car", "train", "walk"],
    description,
    source: "osm",
  };

  if (meta.ageMin) place.ageMin = meta.ageMin;
  if (meta.foodCategories?.length) place.foodCategories = meta.foodCategories;

  return place;
}

/** 近傍・同名で重複を除く */
export function dedupePlaces(places: Place[], minDistanceM = 80): Place[] {
  const out: Place[] = [];
  for (const p of places) {
    const dup = out.some((q) => {
      if (normalizeName(p.name) !== normalizeName(q.name)) return false;
      return haversineM(p.lat, p.lng, q.lat, q.lng) < minDistanceM;
    });
    if (!dup) out.push(p);
  }
  return out;
}

function normalizeName(name: string): string {
  return name.replace(/\s/g, "").toLowerCase();
}

function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** 手入れシードと近い重複を除外（シード優先） */
export function filterNearSeed(
  osmPlaces: Place[],
  seedPlaces: Place[],
  maxDistanceM = 250,
): Place[] {
  return osmPlaces.filter((p) => {
    const pNorm = normalizeName(p.name);
    return !seedPlaces.some((s) => {
      if (normalizeName(s.name) !== pNorm) return false;
      return haversineM(p.lat, p.lng, s.lat, s.lng) < maxDistanceM;
    });
  });
}
