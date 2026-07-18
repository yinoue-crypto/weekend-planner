# AGENTS.md — 週末ナビ (Weekend Planner)

家族で土日に「どこ行く？」を悩む時間をゼロにする、東海・関西向けスマホPWA。
半日〜終日プランの自動生成と、閲覧専用の共有URLに対応。

## プロジェクト概要

- **フレームワーク**: Next.js 16 (App Router) + React 19 + TypeScript
- **スタイル**: Tailwind CSS 4
- **天気**: Open-Meteo API（APIキー不要・無料）
- **データ保存**: localStorage（家族デフォルト・お気に入り・訪問履歴）
- **地図**: Google Maps ディープリンクのみ（API利用なし）
- **デプロイ**: Vercel（main ブランチへの push で自動デプロイ）

## ディレクトリ構成

```
weekend-planner/
├── app/                       # Next.js App Router ページ
│   ├── page.tsx               # ホーム
│   ├── decide/page.tsx        # 4ステップウィザード
│   ├── results/page.tsx       # プラン結果 + 差し替え候補
│   ├── p/[id]/page.tsx       # 共有プラン（閲覧専用）
│   ├── favorites/page.tsx     # お気に入り管理
│   └── settings/page.tsx      # 拠点・家族デフォルト・データ管理
├── components/
│   ├── DayPlanView.tsx        # タイムライン付きプラン表示・共有
│   ├── PlaceCard.tsx          # 結果カード
│   ├── WeatherBanner.tsx      # ホーム上部の天気表示
│   ├── ServiceWorkerRegister.tsx
│   └── wizard/                # ウィザード各ステップ
├── lib/
│   ├── types.ts               # ★ 全データ型はここに集約
│   ├── storage.ts             # localStorage CRUD
│   ├── places.ts              # シードデータ + 拡張マージ
│   ├── plan.ts                # 半日/終日プラン自動生成
│   ├── scoring.ts             # フィルタ + スコアリング
│   ├── weather.ts             # Open-Meteo クライアント
│   └── googleMapsUrl.ts       # ディープリンク生成 + 共有URLパース
├── data/
│   ├── seed-places-nagoya.json
│   ├── seed-places-kansai-tokai.json
│   └── seed-places-osm.json
└── public/
    ├── manifest.json          # PWA
    ├── sw.js                  # Service Worker
    └── icons/
```

## よく触る場所のメモ

| やりたいこと | 触るファイル |
|--------------|--------------|
| スポットを増やす | [`data/seed-places-nagoya.json`](data/seed-places-nagoya.json) / [`data/seed-places-kansai-tokai.json`](data/seed-places-kansai-tokai.json) — 既存形式に揃え、タグは `PlaceTag` 型の語彙のみ |
| OSM から一括取り込み | `npm run import:osm` → [`data/seed-places-osm.json`](data/seed-places-osm.json)（範囲は東海・関西、ルールは [`lib/osmMapping.ts`](lib/osmMapping.ts)） |
| スコアの重みを調整 | [`lib/scoring.ts`](lib/scoring.ts) の `scorePlace` 関数 |
| プラン組み立て | [`lib/plan.ts`](lib/plan.ts) の `buildDayPlan` |
| ウィザードのステップ追加/変更 | [`app/decide/page.tsx`](app/decide/page.tsx) と [`components/wizard/`](components/wizard/) |
| 気分カテゴリの追加 | [`lib/types.ts`](lib/types.ts) の `Mood` 型 + `MOOD_LABELS` + [`components/wizard/MoodStep.tsx`](components/wizard/MoodStep.tsx) |
| 拠点プリセットの追加 | [`app/settings/page.tsx`](app/settings/page.tsx) の `HOME_PRESETS` |
| 天気判定の閾値 | [`lib/weather.ts`](lib/weather.ts) の `shouldPreferIndoor` |
| PWAのアイコン | [`public/icons/`](public/icons/) |

## コマンド

```bash
npm install            # 依存インストール
npm run dev            # 開発サーバ（http://localhost:3000）
npm run build          # 本番ビルド（必ず通すこと）
npm run lint           # Lint
npm run import:osm     # OSM → seed-places-osm.json（Overpass・数分）
```

## 設計上の制約

- **個人データはリポジトリに入れない**。家族構成・お気に入り・訪問履歴は全て localStorage。
- **API キーを使う機能**は原則避ける。例外として Gemini プラン洗練（`GEMINI_API_KEY`）は Vercel 環境変数経由のみ。セットアップは [`docs/GEMINI_API_SETUP.md`](docs/GEMINI_API_SETUP.md)。
- **プラン共有（閲覧専用）**: [`app/api/plans/route.ts`](app/api/plans/route.ts) → `/p/[id]`（同じ Upstash Redis）
- **スポット候補**: ライブ OSM（拠点半径）+ 厳選シード優先 + 任意で Places 上位補強。詳細は [`docs/PLACES_PIPELINE.md`](docs/PLACES_PIPELINE.md)。
- **プラン生成**: ルールベース [`lib/plan.ts`](lib/plan.ts) + 任意で Gemini [`lib/geminiPlan.ts`](lib/geminiPlan.ts) / [`app/api/generate-plan/route.ts`](app/api/generate-plan/route.ts)

## Cursor Cloud specific instructions

- **Node.js 22**（`.github/workflows/ci.yml` と同じ）。`npm install` のみで依存は足りる（DB・Docker 不要）。
- 起動時に `.cursor/environment.json` が `npm install` を実行し、`next-dev` ターミナルで `npm run dev` がポート **3000** で立ち上がる。ターミナルが無い場合は tmux で `npm run dev` を起動する。
- **`npm run lint` は Next.js 16 では未対応**（`next lint` サブコマンドが無く、現状は失敗する）。Lint の代わりに **`npm run build`**（TypeScript チェック込み）を使う。CI も build のみ。
- 変更を加えたら **必ず `npm run build` を通してからコミット**。型エラーで CI が落ちないように。
- 天気バナー・ウィザード天気ステップは **Open-Meteo** へのクライアント `fetch` が必要（オフラインだと表示が空/エラーになりうる）。設定の住所ジオコードは **`/api/geocode`**（Nominatim プロキシ）がネットワーク必須。
- UI 変更時はブラウザツールで http://localhost:3000 を開き、ホーム/ウィザード/結果のスクリーンショットを PR に添付する。
- スポット追加など `data/seed-places-nagoya.json` を編集したら、結果ページで実際に出現することを確認する。
- 大きな機能変更は **小さな PR に分割**。家族がスマホで気軽にマージできるサイズに留める。
- コミットメッセージは日本語OK。1行目に種別プレフィックスを付ける: `feat:`, `fix:`, `docs:`, `style:`, `refactor:`。

## 既知の注意

- Next.js は `next-env.d.ts` を自動生成する。コミットしてもしなくても動くが、現状の `.gitignore` には載せていない。
- Service Worker は本番ビルドのみ登録する（[`components/ServiceWorkerRegister.tsx`](components/ServiceWorkerRegister.tsx) で `NODE_ENV === "production"` をチェック）。dev 中にキャッシュが詰まることはない。
