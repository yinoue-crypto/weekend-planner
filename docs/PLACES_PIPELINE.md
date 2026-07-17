# スポット候補パイプライン（ライブOSM + 厳選 + Places任意）

## 構成

```
拠点（設定）
   ↓ 移動時間 → 半径km
ライブ OSM（Overpass・全国）  ──┐
厳選シード（JSON）             ──┼→ マージ（厳選優先）→ スコアリング
バンドル OSM シード            ──┘
   ↓
上位3件だけ Google Places 補強（任意・キーがあるとき）
   ↓
Gemini でプラン洗練（任意）
```

## エンドポイント

| API | 役割 | 費用 |
|-----|------|------|
| `GET /api/places/nearby` | 拠点半径のライブ OSM | 無料（Overpass） |
| `POST /api/places/enrich` | 上位の評価・営業 | Places 従量（キー時のみ） |
| `POST /api/generate-plan` | プラン文面 | Gemini 従量（キー時のみ） |

`nearby` は Upstash があれば **6時間キャッシュ**します。

## Places 補強（任意）

セットアップ手順は **[`GOOGLE_PLACES_SETUP.md`](./GOOGLE_PLACES_SETUP.md)** を参照。

環境変数:

- `GOOGLE_PLACES_API_KEY`（推奨）
- `PLACES_DAILY_BUDGET`（既定 40）
- `PLACES_ENRICH_PHOTOS=1`（写真ON・非推奨デフォルト）

未設定でもアプリは動きます（評価バッジなし）。

確認:

```
GET /api/places/enrich
→ { "placesEnrichConfigured": true, "limits": { ... } }
```

## スパイク防止

- 1リクエスト最大 **3** Text Search
- 日次上限 **40**（変更可・Upstash 時）
- 同一スポット **30日**キャッシュ
- 同一IP **45秒**クールダウン
- 写真デフォルトOFF

## 注意

- Overpass 失敗時はシードのみでフォールバック
- 写真URLにキーが載るため、通常はOFFのまま推奨
