import {
  applySyncPayload,
  buildSyncPayload,
  mergeSyncPayload,
  parseSyncPayload,
  syncPayloadFingerprint,
  type FamilySyncPayloadV2,
} from "./syncPayload";
import { loadSyncCode, loadSyncMeta, saveSyncMeta } from "./storage";

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;
const PUSH_DEBOUNCE_MS = 1500;

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pushInFlight = false;
/** push 実行中に来た変更通知。完了後に必ず再 push する */
let pushQueued = false;
/** 最後にサーバへ送った（またはサーバと一致を確認した）内容。同一なら push をスキップ */
let lastPushed: { code: string; fingerprint: string } | null = null;

export function generateFamilyCode(): string {
  let code = "";
  const bytes = new Uint8Array(CODE_LENGTH);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += CODE_CHARS[bytes[i] % CODE_CHARS.length];
    }
  } else {
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
  }
  return code;
}

export function isValidFamilyCode(code: string): boolean {
  return /^[A-Z0-9]{6,12}$/.test(code.trim().toUpperCase());
}

export async function fetchRemotePayload(code: string): Promise<FamilySyncPayloadV2 | null> {
  const res = await fetch(`/api/family-sync?code=${encodeURIComponent(code)}`, {
    cache: "no-store",
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `同期の取得に失敗 (${res.status})`);
  }
  const data = await res.json();
  return parseSyncPayload(data);
}

export async function pushPayload(code: string, payload: FamilySyncPayloadV2): Promise<void> {
  const res = await fetch("/api/family-sync", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code, payload }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `同期の保存に失敗 (${res.status})`);
  }
}

export async function pullAndMerge(): Promise<"ok" | "no-code" | "error"> {
  const code = loadSyncCode();
  if (!code) return "no-code";

  try {
    const local = buildSyncPayload();
    const remote = await fetchRemotePayload(code);
    const merged = remote ? mergeSyncPayload(local, remote) : local;

    const mergedFp = syncPayloadFingerprint(merged);
    // マージ結果がローカルと同一なら apply（＝書込・notifyDataChanged）をスキップ
    if (mergedFp !== syncPayloadFingerprint(local)) {
      applySyncPayload(merged);
    }
    // マージ結果がリモートと同一なら push をスキップ
    if (!remote || mergedFp !== syncPayloadFingerprint(remote)) {
      await pushPayload(code, merged);
    }
    lastPushed = { code, fingerprint: mergedFp };
    saveSyncMeta({ lastSyncedAt: new Date().toISOString(), lastError: null });
    return "ok";
  } catch (e) {
    const message = e instanceof Error ? e.message : "同期に失敗しました";
    saveSyncMeta({ ...loadSyncMeta(), lastError: message });
    return "error";
  }
}

export async function pushLocalNow(): Promise<"ok" | "no-code" | "error"> {
  const code = loadSyncCode();
  if (!code) return "no-code";

  if (pushInFlight) {
    // 実行中に来た変更は取りこぼさず、完了後に再 push する
    pushQueued = true;
    return "ok";
  }
  pushInFlight = true;
  try {
    let pushed = false;
    do {
      pushQueued = false;
      const payload = buildSyncPayload();
      const fingerprint = syncPayloadFingerprint(payload);
      if (lastPushed && lastPushed.code === code && lastPushed.fingerprint === fingerprint) {
        continue; // 前回 push から変更なし: 書込スキップ（queued 分の再確認のためループ判定へ）
      }
      await pushPayload(code, payload);
      lastPushed = { code, fingerprint };
      pushed = true;
    } while (pushQueued);
    if (pushed) {
      saveSyncMeta({ lastSyncedAt: new Date().toISOString(), lastError: null });
    }
    return "ok";
  } catch (e) {
    const message = e instanceof Error ? e.message : "同期に失敗しました";
    saveSyncMeta({ ...loadSyncMeta(), lastError: message });
    return "error";
  } finally {
    pushInFlight = false;
  }
}

/** データ変更後にクラウドへ反映（デバウンス） */
export function scheduleSyncPush(): void {
  const code = loadSyncCode();
  if (!code) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void pushLocalNow();
  }, PUSH_DEBOUNCE_MS);
}

export async function checkSyncAvailable(): Promise<boolean> {
  try {
    const res = await fetch("/api/family-sync", { method: "HEAD", cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}
