# スポット候補パイプライン（ライブOSM + 厳選 + Places任意）

## 構成

```
拠点（設定）
   ↓ 移動時間 → 半径km
ライブ OSM（Overpass・全国）  ──┐
厳選シード（JSON）             ──┼→ マージ（厳選優先）→ スコアリング
バンドル OSM シード            ──┘
   ↓
上位8件だけ Google Places 補強（任意・キーがあるとき）
   ↓
Gemini でプラン洗練（任意）
```

## エンドポイント

| API | 役割 | 費用 |
|-----|------|------|
| `GET /api/places/nearby` | 拠点半径のライブ OSM | 無料（Overpass） |
| `POST /api/places/enrich` | 上位の評価・営業・写真 | Places 従量（キー時のみ） |
| `POST /api/generate-plan` | プラン文面 | Gemini 従量（キー時のみ） |

`nearby` は Upstash があれば **6時間キャッシュ**します。

## Places 補強（任意）

Vercel 環境変数:

- `GOOGLE_PLACES_API_KEY`（推奨）または `GOOGLE_MAPS_API_KEY`
- Places API (New) の **Text Search** を有効化

未設定でもアプリは動きます（評価バッジなし）。

確認:

```
GET /api/places/enrich
→ { "placesEnrichConfigured": true/false }
```

## 注意

- Overpass は混雑時に遅い／失敗することがあります → シードのみでフォールバック
- Places は上位8件・直列呼び出し・14日キャッシュでコスト抑制
- 写真URLに API キーが含まれるため、公開スクレイピングには注意（短命表示用途）
