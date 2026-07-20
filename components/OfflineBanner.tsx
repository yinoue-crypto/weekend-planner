"use client";

import { useEffect, useState } from "react";

/**
 * Shows a slim banner at the top of the app shell while the device is
 * offline. Hidden on the server render (state starts false) to avoid
 * hydration mismatch; the effect syncs with navigator.onLine.
 */
export default function OfflineBanner() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      className="safe-top bg-[var(--surface-muted)] px-4 pb-1.5 text-center text-xs text-[var(--ink)]"
    >
      オフライン中 — 保存済みの内容を表示しています
    </div>
  );
}
