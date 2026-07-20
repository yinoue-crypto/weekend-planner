/**
 * Upstash Redis REST（Vercel Marketplace 経由）
 *
 * 新規: UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
 * 旧 Vercel KV 移行: KV_REST_API_URL / KV_REST_API_TOKEN
 */

function restCredentials(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL?.trim() ||
    process.env.KV_REST_API_URL?.trim() ||
    "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
    process.env.KV_REST_API_TOKEN?.trim() ||
    "";
  if (!url || !token) return null;
  return { url, token };
}

export function isKvConfigured(): boolean {
  return restCredentials() !== null;
}

export async function kvGet(key: string): Promise<string | null> {
  const creds = restCredentials();
  if (!creds) return null;

  const res = await fetch(`${creds.url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${creds.token}` },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { result?: string | null };
  return data.result ?? null;
}

export async function kvSet(key: string, value: string): Promise<boolean> {
  const creds = restCredentials();
  if (!creds) return false;

  const res = await fetch(creds.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(["SET", key, value]),
    cache: "no-store",
  });
  return res.ok;
}

/**
 * 原子的インクリメント + 初回のみ TTL 付与（INCR + EXPIRE NX のパイプライン）。
 * 戻り値: INCR 後のカウント値。KV 未設定・通信/コマンド失敗時は -1
 * （呼び出し側でメモリ方式等へフォールバックすること）。
 */
export async function kvIncrEx(key: string, ttlSeconds: number): Promise<number> {
  const creds = restCredentials();
  if (!creds) return -1;

  const ttl = Math.max(1, Math.floor(ttlSeconds));
  try {
    const res = await fetch(`${creds.url}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, String(ttl), "NX"],
      ]),
      cache: "no-store",
    });
    if (!res.ok) return -1;

    const rows = (await res.json()) as Array<{ result?: unknown; error?: string }>;
    const count = Number(rows?.[0]?.result);
    if (!Number.isFinite(count) || count < 1) return -1;

    // EXPIRE の NX オプション非対応環境向けフォールバック（初回だけ素の EXPIRE）
    if (rows?.[1]?.error && count === 1) {
      try {
        await fetch(creds.url, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${creds.token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(["EXPIRE", key, String(ttl)]),
          cache: "no-store",
        });
      } catch {
        // TTL 付与失敗は致命的ではない（日付入りキー等で自然に使われなくなる）
      }
    }
    return count;
  } catch {
    return -1;
  }
}

/** SET with expiry (seconds). Returns false if KV is unavailable. */
export async function kvSetEx(
  key: string,
  value: string,
  ttlSeconds: number,
): Promise<boolean> {
  const creds = restCredentials();
  if (!creds) return false;

  const ttl = Math.max(60, Math.floor(ttlSeconds));
  const res = await fetch(creds.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(["SET", key, value, "EX", ttl]),
    cache: "no-store",
  });
  return res.ok;
}
