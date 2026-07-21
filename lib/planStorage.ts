import type { DayPlan, HomeBase, SessionChoices } from "./types";

const KEYS = {
  currentPlan: "weekend-planner/current-plan",
  shareUrls: "weekend-planner/share-urls",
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

/**
 * 条件のシグネチャ。これが同じなら「同じお題で作ったプラン」とみなし、
 * /results 再訪時に保存済みプランを即表示する。
 */
export function choicesSignature(choices: SessionChoices, home: HomeBase): string {
  const c = choices;
  return JSON.stringify({
    m: [...c.moods].sort(),
    f: [...c.foodCategories].sort(),
    d: c.duration,
    tw: c.timeWindow ?? null,
    dest: c.destination?.id ?? null,
    b: c.budget,
    t: c.transport,
    r: c.travelTimeRange,
    i: c.preferIndoor,
    td: c.targetDate ?? null,
    fam: c.family.members.map((x) => x.ageGroup).sort(),
    h: { lat: home.lat, lng: home.lng },
  });
}

type StoredPlan = {
  signature: string;
  plan: DayPlan;
  savedAt: string;
};

export function saveCurrentPlan(plan: DayPlan, signature: string): void {
  writeJSON(KEYS.currentPlan, {
    signature,
    plan,
    savedAt: new Date().toISOString(),
  } satisfies StoredPlan);
}

export function loadCurrentPlan(): StoredPlan | null {
  const stored = readJSON<StoredPlan | null>(KEYS.currentPlan, null);
  if (!stored || !stored.plan || !Array.isArray(stored.plan.stops)) return null;
  return stored;
}

export function clearCurrentPlan(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(KEYS.currentPlan);
  } catch {
    // ignore
  }
}

/** プラン内容のシグネチャ（同一内容なら共有URLを再利用する） */
export function planContentSignature(plan: DayPlan): string {
  return JSON.stringify({
    stops: plan.stops.map((s) => [s.place.id, s.role, s.startLabel]),
    title: plan.title,
    date: plan.choices.targetDate ?? null,
  });
}

type ShareUrlMemo = Record<string, { url: string; createdAt: string }>;

export function rememberShareUrl(planSig: string, url: string): void {
  const memo = readJSON<ShareUrlMemo>(KEYS.shareUrls, {});
  const entries = Object.entries(memo)
    .filter(([, v]) => Date.now() - Date.parse(v.createdAt) < 25 * 24 * 60 * 60 * 1000)
    .slice(-9);
  const next: ShareUrlMemo = Object.fromEntries(entries);
  next[planSig] = { url, createdAt: new Date().toISOString() };
  writeJSON(KEYS.shareUrls, next);
}

export function recallShareUrl(planSig: string): string | null {
  const memo = readJSON<ShareUrlMemo>(KEYS.shareUrls, {});
  const hit = memo[planSig];
  if (!hit) return null;
  // 共有プランのTTLは約30日。余裕を見て25日で失効扱い
  if (Date.now() - Date.parse(hit.createdAt) > 25 * 24 * 60 * 60 * 1000) return null;
  return hit.url;
}
