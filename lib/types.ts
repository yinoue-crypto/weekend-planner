export type Mood =
  | "relax"
  | "active"
  | "nature"
  | "culture"
  | "food"
  | "shopping"
  | "learn"
  | "thrill"
  | "onsen";

export const MOOD_LABELS: Record<Mood, string> = {
  relax: "のんびり",
  active: "アクティブ",
  nature: "自然",
  culture: "文化・歴史",
  food: "グルメ",
  shopping: "ショッピング",
  learn: "学び・体験",
  thrill: "ワクワク",
  onsen: "温泉",
};

/** グルメ検索時の料理ジャンル（全国標準・飲食店のみに付与） */
export type FoodCategory =
  | "japanese"
  | "sushi"
  | "ramen"
  | "udon-soba"
  | "tonkatsu"
  | "yakiniku"
  | "izakaya"
  | "seafood"
  | "chinese"
  | "korean"
  | "italian"
  | "french"
  | "asian"
  | "indian"
  | "curry"
  | "hamburger"
  | "pizza"
  | "okonomiyaki"
  | "cafe"
  | "sweets"
  | "bakery"
  | "family"
  | "buffet";

export const FOOD_CATEGORY_LABELS: Record<FoodCategory, string> = {
  japanese: "和食・定食",
  sushi: "寿司",
  ramen: "ラーメン",
  "udon-soba": "うどん・そば",
  tonkatsu: "とんかつ・揚げ物",
  yakiniku: "焼肉",
  izakaya: "居酒屋",
  seafood: "海鮮・魚介",
  chinese: "中華",
  korean: "韓国料理",
  italian: "イタリアン",
  french: "フレンチ",
  asian: "アジア料理",
  indian: "インド料理",
  curry: "カレー",
  hamburger: "ハンバーガー",
  pizza: "ピザ",
  okonomiyaki: "お好み焼き・たこ焼き",
  cafe: "カフェ",
  sweets: "スイーツ",
  bakery: "パン・ベーカリー",
  family: "ファミレス",
  buffet: "食べ放題・ビュッフェ",
};

/** UI 表示順（全国どこでも使いやすい並び） */
export const FOOD_CATEGORY_ORDER: FoodCategory[] = [
  "japanese",
  "sushi",
  "ramen",
  "udon-soba",
  "tonkatsu",
  "yakiniku",
  "izakaya",
  "seafood",
  "chinese",
  "korean",
  "italian",
  "french",
  "asian",
  "indian",
  "curry",
  "hamburger",
  "pizza",
  "okonomiyaki",
  "cafe",
  "sweets",
  "bakery",
  "family",
  "buffet",
];

/** ウィザードの見出し用グループ */
export const FOOD_CATEGORY_GROUPS: {
  title: string;
  categories: FoodCategory[];
}[] = [
  {
    title: "和食・麺",
    categories: ["japanese", "sushi", "ramen", "udon-soba", "tonkatsu", "seafood"],
  },
  {
    title: "焼肉・居酒屋",
    categories: ["yakiniku", "izakaya", "okonomiyaki"],
  },
  {
    title: "世界各国・アジア",
    categories: ["chinese", "korean", "italian", "french", "asian", "indian", "curry"],
  },
  {
    title: "気軽・カフェ",
    categories: ["hamburger", "pizza", "cafe", "sweets", "bakery", "family", "buffet"],
  },
];

/** 旧名古屋寄せカテゴリ → 全国標準への移行 */
const LEGACY_FOOD_CATEGORY_MAP: Record<string, FoodCategory> = {
  "miso-katsu": "tonkatsu",
  hitsumabushi: "seafood",
  "nagoya-meshi": "japanese",
};

export function normalizeFoodCategories(
  categories: FoodCategory[] | string[] | undefined,
): FoodCategory[] {
  if (!categories?.length) return [];
  const valid = new Set<FoodCategory>(FOOD_CATEGORY_ORDER);
  const out: FoodCategory[] = [];
  for (const raw of categories) {
    const mapped = (LEGACY_FOOD_CATEGORY_MAP[raw] ?? raw) as FoodCategory;
    if (!valid.has(mapped)) continue;
    if (!out.includes(mapped)) out.push(mapped);
  }
  return out;
}

export type Duration = "half" | "full";
export type Budget = "free" | "low" | "medium" | "high";
export type Transport = "car" | "train" | "walk";

/** 拠点からの移動時間（分）の探索範囲 */
export type TravelTimeRange = {
  minMinutes: number;
  maxMinutes: number;
};

export const TRAVEL_TIME_LIMITS = {
  min: 0,
  max: 120,
  step: 5,
} as const;

/** 結果ページで提案できる候補の上限 */
export const MAX_SUGGESTION_RESULTS = 50;

export const DEFAULT_TRAVEL_TIME_RANGE: TravelTimeRange = {
  minMinutes: 0,
  maxMinutes: 60,
};

/** 保存済みセッションなど欠損値を補正（未指定時はフィルタなし相当の 0〜120分） */
export function normalizeTravelTimeRange(
  range: Partial<TravelTimeRange> | undefined,
): TravelTimeRange {
  const { min, max, step } = TRAVEL_TIME_LIMITS;
  if (
    !range ||
    (typeof range.minMinutes !== "number" && typeof range.maxMinutes !== "number")
  ) {
    return { minMinutes: min, maxMinutes: max };
  }
  const snap = (n: number) => Math.round(n / step) * step;
  let minMinutes = snap(
    typeof range.minMinutes === "number" ? range.minMinutes : min,
  );
  let maxMinutes = snap(
    typeof range.maxMinutes === "number" ? range.maxMinutes : max,
  );
  minMinutes = Math.min(Math.max(minMinutes, min), max);
  maxMinutes = Math.min(Math.max(maxMinutes, min), max);
  if (minMinutes > maxMinutes) {
    [minMinutes, maxMinutes] = [maxMinutes, minMinutes];
  }
  return { minMinutes, maxMinutes };
}

export type AgeGroup = "baby" | "toddler" | "elementary" | "teen" | "adult";

export const AGE_LABELS: Record<AgeGroup, string> = {
  baby: "0〜1歳",
  toddler: "2〜5歳",
  elementary: "小学生",
  teen: "中高生",
  adult: "大人",
};

export type FamilyMember = {
  ageGroup: AgeGroup;
};

export type FamilyProfile = {
  members: FamilyMember[];
};

export type WeatherCondition = "clear" | "cloudy" | "rain" | "snow" | "unknown";

export type WeatherSnapshot = {
  condition: WeatherCondition;
  temperatureC: number;
  precipitationProbability: number;
  description: string;
  fetchedAt: string;
};

export type PlaceTag =
  | "indoor"
  | "outdoor"
  | "nature"
  | "museum"
  | "art"
  | "history"
  | "park"
  | "playground"
  | "zoo"
  | "aquarium"
  | "science"
  | "food"
  | "cafe"
  | "shopping"
  | "mall"
  | "onsen"
  | "stroller-ok"
  | "kids-ok"
  | "teens-ok"
  | "adults-only"
  | "rainy-day"
  | "view"
  | "free"
  | "hands-on";

export type Place = {
  id: string;
  name: string;
  area: string;
  lat: number;
  lng: number;
  tags: PlaceTag[];
  moods: Mood[];
  /** 飲食店のみ。グルメ検索のジャンル絞り込みに使用 */
  foodCategories?: FoodCategory[];
  ageMin?: AgeGroup;
  ageMax?: AgeGroup;
  duration: Duration[];
  budget: Budget;
  transport: Transport[];
  description: string;
  source: "seed" | "favorite" | "osm";
  /** Google Places 任意補強 */
  rating?: number;
  userRatingCount?: number;
  openNow?: boolean;
  googleMapsUri?: string;
  photoUrl?: string;
};

export function isRestaurantPlace(place: Place): boolean {
  return Array.isArray(place.foodCategories) && place.foodCategories.length > 0;
}

export type SessionChoices = {
  family: FamilyProfile;
  moods: Mood[];
  /** グルメ選択時に必須。選んだジャンルの飲食店のみ提案 */
  foodCategories: FoodCategory[];
  duration: Duration;
  budget: Budget;
  transport: Transport;
  /**
   * 移動時間（分）の範囲。
   * destination 未設定時は拠点から、設定時は行き先中心からの域内探索。
   */
  travelTimeRange: TravelTimeRange;
  preferIndoor: boolean;
  /** 行きたい地域。null なら拠点周辺 */
  destination: DestinationRegion | null;
};

export function normalizeSessionChoices(
  choices: SessionChoices & {
    travelTimeRange?: TravelTimeRange;
    foodCategories?: FoodCategory[];
    destination?: DestinationRegion | null;
  },
): SessionChoices {
  return {
    ...choices,
    foodCategories: normalizeFoodCategories(choices.foodCategories),
    travelTimeRange: normalizeTravelTimeRange(choices.travelTimeRange),
    destination: normalizeDestination(choices.destination),
  };
}

export type ScoredPlace = {
  place: Place;
  score: number;
  reasons: string[];
};

/** プラン内の1停留所の役割 */
export type PlanStopRole = "morning" | "lunch" | "afternoon" | "evening";

export const PLAN_STOP_ROLE_LABELS: Record<PlanStopRole, string> = {
  morning: "午前",
  lunch: "ランチ",
  afternoon: "午後",
  evening: "夕方・帰り前",
};

export type PlanStop = {
  order: number;
  role: PlanStopRole;
  /** 表示用開始時刻（例: 10:00） */
  startLabel: string;
  /** 表示用終了時刻（例: 12:00） */
  endLabel: string;
  place: Place;
  /** 直前の地点（または拠点）からの移動分 */
  travelFromPreviousMinutes: number;
  tip: string;
};

/** 半日〜終日の自動生成プラン（共有可能なスナップショット） */
export type DayPlan = {
  title: string;
  summary: string;
  duration: Duration;
  home: HomeBase;
  choices: SessionChoices;
  weather: WeatherSnapshot | null;
  stops: PlanStop[];
  createdAt: string;
  /** 生成手段（未指定時は rules） */
  generatedBy?: "rules" | "gemini" | "claude";
  /** AI 利用時のモデル名など（表示用・任意） */
  model?: string;
};

/** KV に保存する共有プラン（閲覧専用） */
export type SharedDayPlan = DayPlan & {
  id: string;
};

export type VisitRecord = {
  placeId: string;
  placeName: string;
  placeArea: string;
  lat: number;
  lng: number;
  visitedAt: string;
};

/** 「行った！」一覧の地域グループ（名古屋は区、その他は市など） */
export type VisitRegionGroup = {
  region: string;
  visits: VisitRecord[];
};

export type HomeBase = {
  label: string;
  lat: number;
  lng: number;
};

/** 行きたい地域（探索の中心。未選択時は拠点周辺） */
export type DestinationRegion = {
  id: string;
  label: string;
  lat: number;
  lng: number;
};

/** 東海・関西の行き先プリセット */
export const DESTINATION_PRESETS: DestinationRegion[] = [
  { id: "nagoya", label: "名古屋市内", lat: 35.1709, lng: 136.8815 },
  { id: "sakae", label: "栄・名城", lat: 35.1707, lng: 136.9085 },
  { id: "inuyama", label: "犬山", lat: 35.3884, lng: 136.9394 },
  { id: "seto", label: "瀬戸・長久手", lat: 35.1841, lng: 137.0508 },
  { id: "toyota", label: "豊田", lat: 35.0822, lng: 137.1568 },
  { id: "gifu", label: "岐阜・長良川", lat: 35.4232, lng: 136.7606 },
  { id: "takayama", label: "飛騨高山", lat: 36.1461, lng: 137.2522 },
  { id: "ise", label: "伊勢・志摩", lat: 34.4851, lng: 136.7092 },
  { id: "hamamatsu", label: "浜松", lat: 34.7108, lng: 137.7261 },
  { id: "kyoto", label: "京都", lat: 35.0116, lng: 135.7681 },
  { id: "osaka", label: "大阪", lat: 34.6937, lng: 135.5023 },
  { id: "kobe", label: "神戸", lat: 34.6901, lng: 135.1956 },
  { id: "nara", label: "奈良", lat: 34.6851, lng: 135.8048 },
  { id: "himeji", label: "姫路", lat: 34.8394, lng: 134.6939 },
  { id: "otsu", label: "大津・琵琶湖", lat: 35.0117, lng: 135.8686 },
];

/** 行き先を選んだときの域内探索の既定（分） */
export const DEFAULT_DESTINATION_TRAVEL_RANGE: TravelTimeRange = {
  minMinutes: 0,
  maxMinutes: 45,
};

export function normalizeDestination(
  value: DestinationRegion | null | undefined,
): DestinationRegion | null {
  if (!value || typeof value !== "object") return null;
  if (
    typeof value.id !== "string" ||
    typeof value.label !== "string" ||
    typeof value.lat !== "number" ||
    typeof value.lng !== "number" ||
    !Number.isFinite(value.lat) ||
    !Number.isFinite(value.lng)
  ) {
    return null;
  }
  const preset = DESTINATION_PRESETS.find((p) => p.id === value.id);
  if (preset) return preset;
  return {
    id: value.id.slice(0, 40),
    label: value.label.slice(0, 40),
    lat: value.lat,
    lng: value.lng,
  };
}

/** 提案から除外したスポット（戻す用に名前を保持） */
export type ExcludedPlace = {
  placeId: string;
  placeName: string;
  placeArea: string;
  excludedAt: string;
};

/** 家族コードで端末間共有するデータ（v1） */
export type FamilySyncPayload = {
  version: 1;
  updatedAt: string;
  family: FamilyProfile;
  home: HomeBase;
  favorites: Place[];
  visits: VisitRecord[];
  excluded: ExcludedPlace[];
};
