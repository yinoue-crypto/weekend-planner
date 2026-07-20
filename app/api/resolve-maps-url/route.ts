import { NextResponse } from "next/server";
import { geocodeJapaneseAddress, extractAddressQueryFromMapsUrl } from "@/lib/geocode";
import { parseGoogleMapsUrl } from "@/lib/googleMapsUrl";

/** 入力として受け付けるホスト（完全一致） */
const ALLOWED_INPUT_HOSTS = new Set([
  "maps.app.goo.gl",
  "goo.gl",
  "google.com",
  "www.google.com",
  "maps.google.com",
]);

const FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECT_HOPS = 5;

const USER_AGENT =
  "Mozilla/5.0 (compatible; WeekendPlanner/1.0; +https://github.com/yinoue-crypto/weekend-planner)";

function parseHttpUrl(raw: string): URL | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u;
  } catch {
    return null;
  }
}

/**
 * リダイレクト先として許容するか。
 * 許可リストのホストに加え、google 系 maps URL（国別ドメイン含む）を許容する。
 * 例: www.google.co.jp/maps/..., maps.google.co.jp/...
 */
function isAllowedGoogleUrl(u: URL): boolean {
  const host = u.hostname.toLowerCase();
  if (ALLOWED_INPUT_HOSTS.has(host)) return true;
  // google の既知ドメインパターンのみ（google.<attacker>.com の類は不一致）
  const googleHost = /^(www\.|maps\.)?google\.(com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/;
  if (!googleHost.test(host)) return false;
  return host.startsWith("maps.") || u.pathname.startsWith("/maps");
}

/**
 * 各ホップのホストを検証しながら手動でリダイレクトを辿る。
 * 許可外ホストへ向かうリダイレクトは fetch せずに打ち切る（SSRF封じ）。
 * 戻り値: 最終URL。許可外ホストに到達しようとした場合は null。
 */
async function resolveRedirectsSafely(startUrl: URL): Promise<string | null> {
  let current = startUrl;
  for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop += 1) {
    if (!isAllowedGoogleUrl(current)) return null;

    const res = await fetch(current.toString(), {
      redirect: "manual",
      cache: "no-store",
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      let next: URL;
      try {
        next = new URL(location, current);
      } catch {
        return current.toString();
      }
      if (next.protocol !== "https:" && next.protocol !== "http:") return null;
      current = next;
      continue;
    }
    return current.toString();
  }
  // ホップ超過: 現時点のURL（ホスト検証済み）を最終とみなす
  return isAllowedGoogleUrl(current) ? current.toString() : null;
}

export async function GET(request: Request) {
  const url = new URL(request.url).searchParams.get("url");
  if (!url) {
    return NextResponse.json({ error: "url required" }, { status: 400 });
  }

  const trimmed = url.trim();
  const inputUrl = parseHttpUrl(trimmed);
  if (!inputUrl) {
    return NextResponse.json({ error: "invalid url" }, { status: 400 });
  }

  // fetch 前にホストを許可リスト検証（Google Maps 系のみ）
  if (!ALLOWED_INPUT_HOSTS.has(inputUrl.hostname.toLowerCase())) {
    return NextResponse.json(
      { error: "unsupported host (Google Maps のURLのみ対応)" },
      { status: 400 },
    );
  }

  try {
    const finalUrl = await resolveRedirectsSafely(inputUrl);
    if (!finalUrl) {
      // リダイレクトが Google 系以外へ向かった
      return NextResponse.json({ error: "unsupported redirect" }, { status: 400 });
    }

    const parsed = parseGoogleMapsUrl(finalUrl);
    if (parsed) {
      return NextResponse.json(parsed);
    }

    const addressQ =
      extractAddressQueryFromMapsUrl(finalUrl) ??
      extractAddressQueryFromMapsUrl(trimmed);
    if (addressQ) {
      const geocoded = await geocodeJapaneseAddress(addressQ);
      if (geocoded) {
        return NextResponse.json(geocoded);
      }
    }

    const fromOriginal = parseGoogleMapsUrl(trimmed);
    if (fromOriginal) {
      return NextResponse.json(fromOriginal);
    }

    return NextResponse.json(null, { status: 422 });
  } catch {
    return NextResponse.json({ error: "resolve failed" }, { status: 502 });
  }
}
