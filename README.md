# 週末ナビ (Weekend Planner)

家族で土日に「どこ行く？」を悩む時間をゼロにする、スマホPWA。
気分・天気・家族構成をタップするだけで、**半日〜終日のプランを自動生成**します。
作ったプランは保存され、閲覧専用の共有URLで家族・友人に送れます。

- 月額0円（Open-Meteo 天気 + Google Maps ディープリンク + Vercel Hobby）
- スマホPWA。ホーム画面に追加してネイティブアプリのように使える。更新はアプリ内トーストから1タップ
- 4ステップ（誰と→どこへ→気分→いつ・どのくらい）でプラン完成。行きたい地域(名古屋/京都/伊勢など15プリセット)と何時から何時までを選べて、対象日(今日/明日/土/日)のその地域の天気で提案が変わる
- プランは端末に保存。ホームの「つづきから」で再表示、「前回と同じ条件で」なら1タップで再生成
- 停留所ごとの「差し替え」、候補カードの「プランに入れる」でプランを自分好みに編集できる
- 個人データは全て端末内localStorage（リポジトリには入らない）。家族コードで端末間同期（削除も正しく同期されるv2プロトコル）
- プラン共有は Upstash Redis に約30日保存。LINEに貼るとプラン内容入りプレビューが出る
- （任意）Gemini API でプランの並べ方・説明を洗練（[`docs/GEMINI_API_SETUP.md`](docs/GEMINI_API_SETUP.md)、既定は Flash-Lite）
- スポットは **ライブ OSM（全国）+ 厳選シード**。任意で Places 上位補強（[`docs/GOOGLE_PLACES_SETUP.md`](docs/GOOGLE_PLACES_SETUP.md)）

## 使い方（家族向け）

1. ホームで「今日のプランをつくる」をタップ（2回目からは「前回と同じ条件でつくる」も使える）
2. 誰と → どこへ（行きたい地域）→ 気分 → いつ・何時から何時まで・予算（対象日の現地の天気は自動表示）
3. タイムライン付きプランが表示される → 気に入らない枠は「差し替え」→ 「家族に共有する」でリンク送信
4. 出先では「マップでコースを開く（自宅発）」でそのままナビへ

## スマホに「アプリ」として追加する

### iPhone (Safari)
1. Vercel の URL を Safari で開く
2. 共有ボタン → 「ホーム画面に追加」

### Android (Chrome)
1. Vercel の URL を Chrome で開く
2. メニュー → 「アプリをインストール」

## スマホから Cursor で改修する

このリポジトリは **Cursor Cloud Agents** に対応しています。スマホから指示するだけでコードが書き換わり、PRが立ち、マージすれば Vercel が自動デプロイします。

### 初回セットアップ（スマホ）

1. スマホで [cursor.com/agents](https://cursor.com/agents) を開く
2. ホーム画面に追加（iOS: 共有 → ホーム画面に追加 / Android: メニュー → アプリをインストール）
3. GitHubでログイン

### 改修の流れ

```
スマホでプロンプト
    ↓
Cursor Cloud Agent が VM で実行
    ↓
ブランチを切って PR を作成
    ↓
GitHub モバイルでマージ
    ↓
Vercel が自動デプロイ
    ↓
スマホPWAをリロードして確認
```

### プロンプト例

- 「気分カテゴリに『映え』を追加して、対応する seed の `moods` も更新して」
- 「家族構成ステップに『おじいちゃん・おばあちゃん』を追加して」
- 「結果カードの『ここにする』ボタンをもう少し大きく」
- 「seed-places-nagoya.json に碧南海浜水族館を追加（雨OK・子どもOK・水族館タグ）」

Agent は [`AGENTS.md`](AGENTS.md) と [`.cursor/rules/conventions.mdc`](.cursor/rules/conventions.mdc) を読んでから作業します。よく触る場所のマップ、UI規約（44pxタップ高さなど）、コミット規約はそこに書いてあります。

## ローカル開発

```bash
npm install
npm run dev      # http://localhost:3000
npm run build    # 本番ビルドの確認
```

スマホで試す場合は同一LAN内から `http://<PC-IP>:3000` でアクセス可能。

## 技術スタック

- Next.js 16 (App Router) + React 19 + TypeScript
- Tailwind CSS 4
- [Open-Meteo](https://open-meteo.com/) (天気・APIキー不要)
- localStorage (家族デフォルト、お気に入り、訪問履歴)
- PWA (manifest + Service Worker)

## デプロイ

`main` ブランチへの push で **Vercel が自動デプロイ** します。

### 初回だけ（Vercel で GitHub 連携）

1. https://vercel.com/new/import?s=https%3A%2F%2Fgithub.com%2Fyinoue-crypto%2Fweekend-planner を開く
2. **Import** → **Deploy**
3. 以後は `git push origin main` だけで本番 URL が更新されます

詳細は [`DEPLOY.md`](DEPLOY.md) を参照。

手動デプロイする場合:

```bash
npx vercel --prod
```
