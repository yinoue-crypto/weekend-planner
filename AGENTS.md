# AGENTS.md — 週末ナビ (Weekend Planner)

家族で土日に「どこ行く？」を悩む時間をゼロにする、スマホPWA。
気分・天気・家族構成から半日〜終日プランを自動生成し、閲覧専用の共有URL・家族同期に対応。

## プロジェクト概要

- **フレームワーク**: Next.js 16 (App Router) + React 19 + TypeScript
- **スタイル**: Tailwind CSS 4（デザイントークンは `app/globals.css` の CSS 変数）
- **天気**: Open-Meteo API（APIキー不要・無料・対象日指定の7日予報）
- **データ保存**: localStorage（家族・お気に入り・訪問履歴・現在プラン）+ Upstash Redis（家族同期・共有プラン）
- **地図**: Google Maps ディープリンク（Places補強があれば正規POIリンク優先）
- **デプロイ**: Vercel（main への push で自動デプロイ、リージョン hnd1）

## ディレクトリ構成（主要）

```
weekend-planner/
├── app/
│   ├── page.tsx               # ホーム（つづきから/前回条件/週末天気/同期状態）
│   ├── decide/page.tsx        # 4ステップウィザード（誰と→行き先→気分→いつ・どのくらい）
│   ├── results/page.tsx       # プラン結果（スナップショット方式・差し替え・共有）
│   ├── p/[id]/page.tsx        # 共有プラン（server component・OGP対応）
│   ├── favorites/ excluded/ settings/
│   └── api/                   # nearby / enrich / generate-plan / plans / family-sync / geocode / resolve-maps-url
├── components/
│   ├── DayPlanView.tsx        # タイムライン表示 + 停留所差し替えUI + 共有2段階
│   ├── PlaceCard.tsx          # 候補カード（距離・プランに入れる）
│   ├── WeatherBanner.tsx      # ホームの今日+土日予報
│   └── wizard/                # StepShell / FamilyStep / MoodStep / ConstraintsStep（天気・日付込み）
├── lib/
│   ├── types.ts               # ★ 全データ型（targetDate / DayTimeWindow / DestinationRegion / CandidatePools）
│   ├── destination.ts         # 行き先 → 探索中心（resolveSearchCenter）
│   ├── scoring.ts             # rankCandidatePools: activities/food/onsen の3プール型ランキング
│   ├── plan.ts                # buildDayPlan(pools): 時間窓からスロット分割+時刻積み上げ
│   ├── geminiPlan.ts          # Gemini洗練（プール渡し・10秒タイムアウト・HH:MM検証）
│   ├── places.ts              # クライアント用: 厳選シードのみ（OSMシードは含めない！）
│   ├── placesServer.ts        # サーバ専用: バンドルOSMシード（600KB）はここだけが import
│   ├── planStorage.ts         # 現在プランの永続化 + 共有URL再利用
│   ├── storage.ts             # localStorage CRUD + 同期メタ/tombstone
│   ├── syncPayload.ts         # 家族同期ペイロードv2（項目別LWW + tombstone）
│   ├── weather.ts             # 対象日予報 fetchWeatherForDate / weatherIsStale
│   └── useWeather.ts          # ウィザード用の先読みフック
├── data/
│   ├── seed-places-*.json     # 厳選シード（クライアント同梱）
│   ├── seed-places-osm.json   # OSM一括取込（サーバ専用・/api/places/nearby が近傍分を配布）
│   └── catalog-stats.json     # 件数（scripts/gen-catalog-stats.mjs が生成）
├── scripts/
│   ├── gen-catalog-stats.mjs  # prebuild: シード件数を JSON 化
│   ├── stamp-sw.mjs           # prebuild: sw.template.js → sw.js（ビルドIDでキャッシュ名を刻印）
│   └── import-osm-places.ts   # OSM一括取込（実行後 stats も自動更新）
└── public/
    ├── sw.template.js         # ★ Service Worker の正本（sw.js は生成物・直接編集禁止）
    └── manifest.json
```

## 絶対に守る設計ルール

1. **`data/seed-places-osm.json` をクライアントコードから import しない**。必ず `lib/placesServer.ts` 経由（サーバのみ）。破ると初回JSが約600KB太る。
2. **Service Worker は `public/sw.template.js` を編集**する。`public/sw.js` はビルド時生成物。`/api/` と RSC フェッチは絶対にキャッシュしない。
3. **プラン生成は results ページの生成 effect だけ**が行う（スナップショット方式）。お気に入り・行った・Places補強でプランを再構成しない。補強は表示時オーバーレイ。
4. **ランチ枠は food プールから**。activities の候補を role: "lunch" に入れない（scoring/plan/geminiPlan すべて）。
5. **同期ペイロードはv2**（項目別時刻+tombstone）。v1受信の後方互換を壊さない。
6. **個人データはリポジトリに入れない**。全て localStorage / Upstash。

## よく触る場所のメモ

| やりたいこと | 触るファイル |
|--------------|--------------|
| スポットを増やす | `data/seed-places-nagoya.json` / `data/seed-places-kansai-tokai.json`（タグは `PlaceTag` 語彙のみ） |
| OSM から一括取り込み | `npm run import:osm`（品質フィルタは `lib/osmMapping.ts`） |
| スコアの重み・プール分け | `lib/scoring.ts` の `scorePlace` / `poolOf` |
| プラン組み立て・滞在時間 | `lib/plan.ts` の `buildDayPlan` / `STAY_MINUTES` |
| ウィザードのステップ | `app/decide/page.tsx` + `components/wizard/` |
| 行きたい地域の追加 | `lib/types.ts` の `DESTINATION_PRESETS` + `DestinationStep.tsx` |
| かけたい時間・開始終了 | `lib/types.ts` の `DayTimeWindow` + `TimeWindowControls.tsx` / スロット分割は `lib/plan.ts` の `buildSlotsForWindow` |
| 気分カテゴリの追加 | `lib/types.ts` の `Mood` + `MOOD_LABELS` + `MoodStep.tsx` |
| 天気判定の閾値 | `lib/weather.ts` の `shouldPreferIndoor` |
| 同期のマージ規則 | `lib/syncPayload.ts` |

## コマンド

```bash
npm install
npm run dev            # 開発サーバ（http://localhost:3000）
npm run build          # 本番ビルド（prebuild で stats生成+SW刻印。必ず通すこと）
npm run lint           # ESLint 9 (flat config)
npm run test           # vitest（scoring / plan / syncPayload 等の仕様固定）
npm run import:osm     # OSM → seed-places-osm.json + catalog-stats.json
```

## Cursor Cloud specific instructions

- 変更を加えたら **必ず `npm run build` と `npm run test` を通してからコミット**。
- UI 変更時はブラウザツールで http://localhost:3000 を開き、ホーム/ウィザード/結果のスクリーンショットを PR に添付する。
- 大きな機能変更は **小さな PR に分割**。家族がスマホで気軽にマージできるサイズに留める。
- コミットメッセージは日本語OK。1行目に種別プレフィックス: `feat:`, `fix:`, `docs:`, `style:`, `refactor:`, `test:`。

## 既知の注意

- Service Worker は本番ビルドのみ登録。更新は「新しいバージョンがあります」トースト経由（`components/ServiceWorkerRegister.tsx`）。
- Gemini（`GEMINI_API_KEY`）と Places 補強（`GOOGLE_PLACES_API_KEY`）は任意。未設定でもルールベースで全機能動作。
- `lib/placeEnrichment.ts` の `openStateFor` は端末ローカル時刻前提（クライアント専用）。サーバで使うとUTCで9時間ずれる。
