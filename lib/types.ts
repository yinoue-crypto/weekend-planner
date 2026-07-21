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

/** お出かけの開始〜終了（当日の時計時刻） */
export type DayTimeWindow = {
  /** "HH:MM" */
  startTime: string;
  /** "HH:MM" */
  endTime: string;
};

/** かけたい時間・開始終了の操作範囲 */
export const DAY_TIME_LIMITS = {
  earliestMinutes: 7 * 60,
  latestMinutes: 21 * 60,
  /** 最短お出かけ時間（分） */
  minDurationMinutes: 2 * 60,
  /** 最長お出かけ時間（分） */
  maxDurationMinutes: 12 * 60,
  stepMinutes: 30,
} as const;

export const DEFAULT_TIME_WINDOW: DayTimeWindow = {
  startTime: "10:00",
  endTime: "15:00",
};

/** 結果ページで提案できる候補の上限 */
export const MAX_SUGGESTION_RESULTS = 50;

export const DEFAULT_TRAVEL_TIME_RANGE: TravelTimeRange = {
  minMinutes: 0,
  maxMinutes: 60,
};

export function parseTimeToMinutes(value: string | undefined): number | null {
  if (!value || typeof value !== "string") return null;
  const m = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min)) return null;
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function formatMinutesToTime(totalMinutes: number): string {
  const { earliestMinutes, latestMinutes, stepMinutes } = DAY_TIME_LIMITS;
  const snapped =
    Math.round(totalMinutes / stepMinutes) * stepMinutes;
  const clamped = Math.min(
    Math.max(snapped, earliestMinutes),
    latestMinutes,
  );
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function timeWindowDurationMinutes(window: DayTimeWindow): number {
  const start = parseTimeToMinutes(window.startTime) ?? 10 * 60;
  const end = parseTimeToMinutes(window.endTime) ?? 15 * 60;
  return Math.max(0, end - start);
}

export function formatDurationHoursLabel(minutes: number): string {
  const hours = minutes / 60;
  if (Number.isInteger(hours)) return `${hours}時間`;
  const whole = Math.floor(hours);
  const frac = hours - whole;
  if (Math.abs(frac - 0.5) < 0.01) {
    return whole === 0 ? "30分" : `${whole}時間半`;
  }
  return `${hours.toFixed(1)}時間`;
}

/** スポットの half/full フィルタ用に時間帯から推定 */
export function durationFromTimeWindow(window: DayTimeWindow): Duration {
  return timeWindowDurationMinutes(window) >= 6 * 60 ? "full" : "half";
}

export function normalizeTimeWindow(
  window: Partial<DayTimeWindow> | undefined,
  fallbackDuration?: Duration,
): DayTimeWindow {
  const { earliestMinutes, latestMinutes, minDurationMinutes, stepMinutes } =
    DAY_TIME_LIMITS;

  const snap = (n: number) => Math.round(n / stepMinutes) * stepMinutes;

  let start =
    parseTimeToMinutes(window?.startTime) ??
    parseTimeToMinutes(DEFAULT_TIME_WINDOW.startTime)!;
  let end =
    parseTimeToMinutes(window?.endTime) ??
    parseTimeToMinutes(DEFAULT_TIME_WINDOW.endTime)!;

  // 旧セッションで timeWindow がなく duration だけのとき
  if (!window?.startTime && !window?.endTime && fallbackDuration) {
    start = 10 * 60;
    end = fallbackDuration === "full" ? 18 * 60 : 15 * 60;
  }

  start = snap(Math.min(Math.max(start, earliestMinutes), latestMinutes));
  end = snap(Math.min(Math.max(end, earliestMinutes), latestMinutes));

  if (end - start < minDurationMinutes) {
    end = Math.min(start + minDurationMinutes, latestMinutes);
    if (end - start < minDurationMinutes) {
      start = Math.max(end - minDurationMinutes, earliestMinutes);
    }
  }

  return {
    startTime: formatMinutesToTime(start),
    endTime: formatMinutesToTime(end),
  };
}

/** 開始時刻を変え、かけたい時間をできるだけ維持 */
export function withTimeWindowStart(
  window: DayTimeWindow,
  startTime: string,
): DayTimeWindow {
  const { earliestMinutes, latestMinutes, minDurationMinutes, maxDurationMinutes } =
    DAY_TIME_LIMITS;
  const duration = Math.min(
    Math.max(timeWindowDurationMinutes(window), minDurationMinutes),
    maxDurationMinutes,
  );
  let start = parseTimeToMinutes(startTime) ?? earliestMinutes;
  start = Math.min(Math.max(start, earliestMinutes), latestMinutes - minDurationMinutes);
  let end = start + duration;
  if (end > latestMinutes) {
    end = latestMinutes;
    start = Math.max(end - duration, earliestMinutes);
  }
  return normalizeTimeWindow({
    startTime: formatMinutesToTime(start),
    endTime: formatMinutesToTime(end),
  });
}

/** 終了時刻を変え、開始はできるだけ維持 */
export function withTimeWindowEnd(
  window: DayTimeWindow,
  endTime: string,
): DayTimeWindow {
  const { earliestMinutes, latestMinutes, minDurationMinutes } = DAY_TIME_LIMITS;
  let start = parseTimeToMinutes(window.startTime) ?? earliestMinutes;
  let end = parseTimeToMinutes(endTime) ?? latestMinutes;
  end = Math.min(Math.max(end, earliestMinutes + minDurationMinutes), latestMinutes);
  if (end - start < minDurationMinutes) {
    start = Math.max(end - minDurationMinutes, earliestMinutes);
  }
  return normalizeTimeWindow({
    startTime: formatMinutesToTime(start),
    endTime: formatMinutesToTime(end),
  });
}

/** かけたい時間（分）を変え、開始は維持して終了を動かす */
export function withTimeWindowDurationMinutes(
  window: DayTimeWindow,
  durationMinutes: number,
): DayTimeWindow {
  const {
    earliestMinutes,
    latestMinutes,
    minDurationMinutes,
    maxDurationMinutes,
    stepMinutes,
  } = DAY_TIME_LIMITS;
  const snap = (n: number) => Math.round(n / stepMinutes) * stepMinutes;
  let duration = snap(
    Math.min(Math.max(durationMinutes, minDurationMinutes), maxDurationMinutes),
  );
  let start = parseTimeToMinutes(window.startTime) ?? earliestMinutes;
  let end = start + duration;
  if (end > latestMinutes) {
    end = latestMinutes;
    start = Math.max(end - duration, earliestMinutes);
    duration = end - start;
  }
  return normalizeTimeWindow({
    startTime: formatMinutesToTime(start),
    endTime: formatMinutesToTime(end),
  });
}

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
  /** 最低気温（取得できた場合のみ） */
  temperatureMinC?: number;
  /** この予報の対象日 (YYYY-MM-DD) */
  dateISO?: string;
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
  /**
   * スポットの half/full フィルタ用（timeWindow から導出）。
   * UI では timeWindow を編集する。
   */
  duration: Duration;
  /** 何時から何時までお出かけするか */
  timeWindow: DayTimeWindow;
  budget: Budget;
  transport: Transport;
  /**
   * 移動時間（分）の範囲。
   * destination 未設定時は拠点から、設定時は行き先中心からの域内探索。
   */
  travelTimeRange: TravelTimeRange;
  preferIndoor: boolean;
  /** お出かけ対象日 (YYYY-MM-DD)。未指定は今日 */
  targetDate?: string;
  /** 行きたい地域。null なら拠点周辺 */
  destination: DestinationRegion | null;
};

/** targetDate を YYYY-MM-DD で返す（未指定・不正は日本時間の今日） */
export function resolveTargetDate(choices: Pick<SessionChoices, "targetDate">): string {
  const raw = choices.targetDate;
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return todayISOJapan();
}

export function toDateISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * 日本時間での今日 (YYYY-MM-DD)。
 * Vercel(UTC)のサーバーコンポーネントでも JST 0〜9時に日付がズレない。
 */
export function todayISOJapan(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(
    new Date(),
  );
}

export function formatTargetDateLabel(dateISO: string): string {
  const [y, m, d] = dateISO.split("-").map(Number);
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
  const youbi = ["日", "月", "火", "水", "木", "金", "土"][date.getDay()];
  const today = todayISOJapan();
  // 「明日」= 今日(JST)の翌暦日。UTC深夜でもズレないよう文字列日付から算出
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  if (dateISO === today) return `今日(${youbi})`;
  if (dateISO === tomorrow) return `明日(${youbi})`;
  return `${m}/${d}(${youbi})`;
}

export function normalizeSessionChoices(
  choices: SessionChoices & {
    travelTimeRange?: TravelTimeRange;
    foodCategories?: FoodCategory[];
    destination?: DestinationRegion | null;
    timeWindow?: DayTimeWindow;
    duration?: Duration;
  },
): SessionChoices {
  const timeWindow = normalizeTimeWindow(choices.timeWindow, choices.duration);
  return {
    ...choices,
    foodCategories: normalizeFoodCategories(choices.foodCategories),
    travelTimeRange: normalizeTravelTimeRange(choices.travelTimeRange),
    destination: normalizeDestination(choices.destination),
    timeWindow,
    duration: durationFromTimeWindow(timeWindow),
  };
}

export type ScoredPlace = {
  place: Place;
  score: number;
  reasons: string[];
};

/**
 * 役割別の候補プール。
 * activities = 観光・遊び（飲食・温泉以外）/ food = 飲食店 / onsen = 温泉。
 * ランチ枠は food、温泉気分の締め枠は onsen から選ぶことで
 * 「午前は公園・昼はレストラン・午後は水族館」型の王道プランを構成できる。
 */
export type CandidatePools = {
  activities: ScoredPlace[];
  food: ScoredPlace[];
  onsen: ScoredPlace[];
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
