"use client";

import { useEffect, useState } from "react";
import { pullAndMerge, scheduleSyncPush } from "@/lib/familySync";
import { SYNC_CODE_CHANGED_EVENT, loadSyncCode, onDataChanged } from "@/lib/storage";

const PULL_INTERVAL_MS = 45_000;

export default function FamilySyncProvider({ children }: { children: React.ReactNode }) {
  const [syncCode, setSyncCode] = useState<string | null>(null);

  // 家族コードを state で持ち、保存/解除イベントでリロード無しにセットアップし直す
  useEffect(() => {
    setSyncCode(loadSyncCode());

    function onCodeChanged() {
      setSyncCode(loadSyncCode());
    }

    window.addEventListener(SYNC_CODE_CHANGED_EVENT, onCodeChanged);
    return () => {
      window.removeEventListener(SYNC_CODE_CHANGED_EVENT, onCodeChanged);
    };
  }, []);

  useEffect(() => {
    if (!syncCode) return;

    void pullAndMerge();

    function onFocus() {
      void pullAndMerge();
    }

    const unsubscribe = onDataChanged(() => {
      scheduleSyncPush();
    });

    window.addEventListener("focus", onFocus);
    const interval = setInterval(() => {
      void pullAndMerge();
    }, PULL_INTERVAL_MS);

    return () => {
      window.removeEventListener("focus", onFocus);
      clearInterval(interval);
      unsubscribe();
    };
  }, [syncCode]);

  return children;
}
