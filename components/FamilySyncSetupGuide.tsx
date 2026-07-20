"use client";

type Props = {
  syncAvailable: boolean | null;
  onRecheck: () => void;
  rechecking: boolean;
};

const PRODUCTION_HOST = "shuumatsu-navi.vercel.app";

export default function FamilySyncSetupGuide({
  syncAvailable,
  onRecheck,
  rechecking,
}: Props) {
  if (syncAvailable === true) {
    return (
      <div className="mt-3 rounded-xl border border-[var(--line)] bg-[var(--accent-soft)] px-3 py-2.5">
        <p className="text-sm font-bold text-[var(--accent)]">
          🟢 クラウド同期: 利用可能
        </p>
        <p className="mt-0.5 text-xs text-muted">
          下で家族コードを設定すれば、複数スマホでデータが揃います。
        </p>
      </div>
    );
  }

  if (syncAvailable === null) {
    return (
      <p className="mt-2 text-xs text-muted">クラウド同期の状態を確認中…</p>
    );
  }

  // 未設定: 家族向けには1行だけ見せ、セットアップ手順は管理者向けに畳んでおく
  return (
    <div className="mt-3">
      <p className="text-sm font-bold text-[var(--warm)]">
        🛠 同期機能は準備中です
      </p>

      <details className="mt-2 rounded-xl border border-[var(--line)] bg-[var(--surface-muted)] px-3">
        <summary className="min-h-11 py-3 cursor-pointer select-none text-xs font-semibold text-muted">
          管理者の方へ（セットアップ手順）
        </summary>
        <div className="pb-3 space-y-3">
          <p className="text-xs text-muted leading-relaxed">
            今は各スマホにデータが別々に保存されています。以下は
            <strong className="text-[var(--ink)]"> 管理者が PC で1回</strong>
            やれば、家族全員のスマホで共有できるようになる手順です。
          </p>

          <ol className="text-xs text-[var(--ink)] space-y-2.5 list-decimal list-inside leading-relaxed">
            <li>
              PC で{" "}
              <a
                href="https://vercel.com/login"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-[var(--accent)] underline"
              >
                vercel.com
              </a>
              に GitHub でログイン
            </li>
            <li>
              プロジェクト{" "}
              <span className="font-mono font-bold">shuumatsu-navi</span> を開く
            </li>
            <li>
              一覧から <strong>Upstash</strong> をタップ
              <span className="block mt-0.5 text-muted pl-4">
                ※ 旧「KV」は廃止。Upstash の Redis が同じ用途です
              </span>
            </li>
            <li>
              <strong>Redis</strong> を選んで作成 → プロジェクト{" "}
              <span className="font-mono font-bold">shuumatsu-navi</span> に
              Connect
            </li>
            <li>
              <strong>Deployments</strong> → 最新の ⋯ →{" "}
              <strong>Redeploy</strong>（1〜2分待つ）
            </li>
            <li>この画面で下の「接続を再確認」をタップ</li>
          </ol>

          <div className="flex flex-col gap-2">
            <a
              href="https://vercel.com/dashboard"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost w-full text-sm"
            >
              Vercel ダッシュボードを開く ↗
            </a>
            <button
              type="button"
              onClick={onRecheck}
              disabled={rechecking}
              className="btn-primary w-full text-sm"
            >
              {rechecking ? "確認中…" : "🔄 接続を再確認"}
            </button>
          </div>

          <p className="text-xs text-muted leading-relaxed">
            詳しい手順はリポジトリの{" "}
            <code className="bg-[var(--paper)] px-1 rounded">
              docs/KV_SETUP.md
            </code>{" "}
            にあります。診断 URL:{" "}
            <a
              href={`https://${PRODUCTION_HOST}/api/family-sync`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-[var(--accent)] underline break-all"
            >
              {PRODUCTION_HOST}/api/family-sync
            </a>
            （503 → 未設定 / それ以外 → 接続済みの目安）
          </p>
        </div>
      </details>
    </div>
  );
}
