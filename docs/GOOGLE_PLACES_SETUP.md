# Google Places API セットアップ（少額・スパイク防止つき）

週末ナビの Places 補強は **評価・営業中フラグだけ**を、プラン候補の **上位3件まで**取ります。  
写真はデフォルトOFFです。未設定でもライブ OSM だけで全国動作します。

---

## 1. Google Cloud でプロジェクトを用意

1. [Google Cloud Console](https://console.cloud.google.com/) を開く  
2. 上部のプロジェクト選択 → **新しいプロジェクト**  
   - 名前例: `shuumatsu-navi`  
3. 作成したプロジェクトを選択した状態にする  

---

## 2. Places API (New) を有効化

1. 左メニュー **「APIとサービス」→「ライブラリ」**  
2. 検索: **`Places API (New)`**  
   - 古い「Places API」ではなく、**(New)** の方  
3. **有効にする**  

Text Search（New）はこの API に含まれます。週末ナビは  
`places.googleapis.com/v1/places:searchText` を使います。

---

## 3. 請求先（Billing）をリンク

Places は従量課金のため、請求先アカウントのリンクが必要です。

1. **「お支払い」** で請求先を作成／リンク  
2. 心配な場合は **予算アラート** を設定（例: 月 ¥500 / ¥1,000）  
   - 「お支払い」→「予算とアラート」

無料枠がある場合がありますが、必ず予算アラートを付けてください。

---

## 4. API キーを作成（制限つき）

1. **「APIとサービス」→「認証情報」→「認証情報を作成」→「API キー」**  
2. 作成されたキーをコピー  
3. **キーを制限**（重要）:
   - **アプリケーションの制限**: 「なし」でも動きますが、本番は  
     - 「IP アドレス」に Vercel の出口を全部は固定しにくいので、  
     - まずは **API の制限**だけでもOK  
   - **API の制限**: 「キーを制限」→ **Places API (New)** のみ許可  

キー名例: `shuumatsu-navi-places`

---

## 5. Vercel に環境変数を入れる

1. [Vercel Dashboard](https://vercel.com/dashboard) → プロジェクト **shuumatsu-navi**  
2. **Settings → Environment Variables**  
3. 追加:

| Name | Value | Environment |
|------|--------|-------------|
| `GOOGLE_PLACES_API_KEY` | （作ったキー） | Production（+ Preview 推奨） |

任意（コスト調整）:

| Name | 意味 | 既定 |
|------|------|------|
| `PLACES_DAILY_BUDGET` | 1日の Text Search 新規呼び出し上限 | `40` |
| `PLACES_ENRICH_PHOTOS` | `1` で写真URLも付与（課金増） | 未設定=OFF |

4. **Deployments → 最新 → Redeploy**（環境変数反映に必須）

---

## 6. 動作確認

```
https://shuumatsu-navi.vercel.app/api/places/enrich
```

成功例:

```json
{
  "placesEnrichConfigured": true,
  "limits": {
    "maxPerRequest": 3,
    "dailyBudget": 40,
    "photosEnabled": false,
    "cacheDays": 30
  }
}
```

アプリ側: プラン結果で上位候補に `★4.5` や「営業中」が出ればOKです。

---

## アプリ側のスパイク防止（実装済み）

| 制限 | 内容 |
|------|------|
| 1回あたり | 最大 **3件** だけ Text Search |
| 1日あたり | 最大 **40回**（`PLACES_DAILY_BUDGET` で変更可）※Upstash 利用時 |
| キャッシュ | 同じスポットは **30日**再取得しない |
| 連打防止 | 同一IP は **45秒**クールダウン |
| 写真 | デフォルトOFF（別課金・キー露出を避ける） |
| 直列+間隔 | 連続呼び出しの間に短い待機 |

Upstash（家族同期で既に使っている Redis）があると、日次上限とIP制限が効きます。  
無い場合は「1リクエスト3件」とキャッシュ（プロセス内ではないので弱い）に依存します。

---

## 目安コスト

Text Search (New) は単価が変わりうるので、Cloud の「料金」ページを確認してください。  
目安として、家族利用・キャッシュありなら **月数十円〜数百円程度**に収まりやすい設定です（利用次第）。

---

## うまくいかないとき

| 症状 | 確認 |
|------|------|
| `placesEnrichConfigured: false` | 環境変数名、Redeploy したか |
| 403 / PERMISSION_DENIED | Places API (New) が有効か、キーのAPI制限 |
| 課金エラー | Billing がリンクされているか |
| 補強されない | 日次上限到達、または連打クールダウン中 |

詳細パイプライン: [`PLACES_PIPELINE.md`](./PLACES_PIPELINE.md)
