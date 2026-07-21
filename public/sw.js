// GENERATED FILE — DO NOT EDIT.
// Built from public/sw.template.js by scripts/stamp-sw.mjs (runs before `next build`).
// Build ID: v1784592597462
// 週末ナビ service worker.
// Source of truth: public/sw.template.js — at build time scripts/stamp-sw.mjs
// stamps the cache-name build id and writes the result to public/sw.js.
//
// Strategy:
// - /api/ and RSC fetches (?_rsc= / Accept: text/x-component): never intercepted
// - immutable static assets (/_next/static/, /icons/, /manifest.json, fonts): cache-first
// - navigations: network-first, offline fallback to cached page, then "/"
// - other same-origin GETs: network-first (cache only res.ok)
const CACHE = "weekend-planner-v1784592597462";
const PRECACHE = [
  "/",
  "/manifest.json",
  "/icons/apple-touch-icon.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  // No skipWaiting() here: the new worker stays "waiting" until the page
  // opts in via the update toast, which posts SKIP_WAITING (see below).
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).catch(() => undefined),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// API routes and React Server Component payloads must never be served
// from (or written to) the cache — pass them straight to the network.
function isBypassed(req, url) {
  if (url.pathname.startsWith("/api/")) return true;
  if (url.searchParams.has("_rsc")) return true;
  const accept = req.headers.get("accept") || "";
  if (accept.includes("text/x-component")) return true;
  return false;
}

// Content-hashed / effectively-immutable assets: safe to serve cache-first.
function isImmutableAsset(req, url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.json" ||
    req.destination === "font"
  );
}

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) return cached;
  const res = await fetch(req);
  if (res && res.ok) {
    const cache = await caches.open(CACHE);
    cache.put(req, res.clone()).catch(() => undefined);
  }
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) {
      cache.put(req, res.clone()).catch(() => undefined);
    }
    return res;
  } catch (err) {
    const cached = await cache.match(req);
    if (cached) return cached;
    throw err;
  }
}

async function handleNavigation(req) {
  try {
    return await networkFirst(req);
  } catch {
    const shell = await caches.match("/");
    if (shell) return shell;
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Bypass cross-origin (weather API, Google Maps deep links)
  if (url.origin !== self.location.origin) return;
  // Bypass API + RSC entirely (no respondWith → browser fetches normally)
  if (isBypassed(req, url)) return;

  if (req.mode === "navigate") {
    event.respondWith(handleNavigation(req));
    return;
  }

  if (isImmutableAsset(req, url)) {
    event.respondWith(cacheFirst(req));
    return;
  }

  event.respondWith(networkFirst(req));
});
