"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Registers the service worker (production only) and shows an update toast
 * when a new version is waiting. Tapping the toast tells the waiting worker
 * to skipWaiting, then reloads once on controllerchange.
 */
export default function ServiceWorkerRegister() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const reloadedRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production") return;

    let registration: ServiceWorkerRegistration | undefined;
    let intervalId: number | undefined;

    // 初回インストールの clients.claim() では controllerchange が発火しても
    // リロードしない（controller が既に居たページ=更新適用時のみリロード）。
    const hadController = Boolean(navigator.serviceWorker.controller);

    // Reload exactly once when the new worker takes control (loop guard).
    const onControllerChange = () => {
      if (!hadController) return;
      if (reloadedRef.current) return;
      reloadedRef.current = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const trackInstalling = (sw: ServiceWorker | null) => {
      if (!sw) return;
      sw.addEventListener("statechange", () => {
        // "installed" + an existing controller means this is an update,
        // not a first install.
        if (sw.state === "installed" && navigator.serviceWorker.controller) {
          setWaitingWorker(sw);
        }
      });
    };

    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => {
        registration = reg;
        // An update may already be waiting from a previous visit.
        if (reg.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(reg.waiting);
        }
        reg.addEventListener("updatefound", () => trackInstalling(reg.installing));
        intervalId = window.setInterval(() => {
          reg.update().catch(() => undefined);
        }, 60_000);
      })
      .catch(() => undefined);

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        registration?.update().catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, []);

  if (!waitingWorker) return null;

  return (
    <button
      type="button"
      onClick={() => {
        waitingWorker.postMessage({ type: "SKIP_WAITING" });
        setWaitingWorker(null);
      }}
      className="animate-rise fixed bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-[var(--radius-md)] bg-[var(--accent)] px-4 py-3 text-sm font-semibold text-[#f7faf9] shadow-lg"
    >
      新しいバージョンがあります
      <span className="ml-2 text-xs font-normal opacity-80">タップして更新</span>
    </button>
  );
}
