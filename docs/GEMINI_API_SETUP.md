# Gemini API（プラン洗練・最小コスト）セットアップ

候補スポットはアプリ側で選び、**並べ方・時刻・ヒント文だけ**を Gemini に任せます。
キー未設定／失敗時はルールベースに自動フォールバックします。

## コスト方針

| 項目 | 内容 |
|------|------|
| 既定モデル | `gemini-2.5-flash-lite`（安価な Flash-Lite 系） |
| 候補数 | 最大16件・説明文を短縮してトークン節約 |
| 出力 | JSON 固定・`maxOutputTokens=800` |

無料枠でも試せます（[Google AI Studio](https://aistudio.google.com/apikey)）。  
有料でも 1 回あたりだいたい **1円未満** 程度の想定です（利用量による）。

## Vercel（本番）

1. [Google AI Studio](https://aistudio.google.com/apikey) で API キー作成  
2. Vercel → **shuumatsu-navi** → Settings → Environment Variables  
3. 追加:
   - `GEMINI_API_KEY` = （キー）
   - （任意）`GEMINI_MODEL` = `gemini-2.5-flash-lite`
4. **Redeploy**

確認:

```
GET https://shuumatsu-navi.vercel.app/api/generate-plan
→ { "geminiConfigured": true }
```

## ローカル

`.env.local`:

```
GEMINI_API_KEY=...
# GEMINI_MODEL=gemini-2.5-flash-lite
```

`npm run dev` を再起動。

## 挙動

1. 結果ページでルールベースを即表示  
2. `POST /api/generate-plan` で Gemini が差し替え  
3. 成功時はバッジに「Gemini」  
4. 「別のプラン」で再生成  

`GOOGLE_GENERATIVE_AI_API_KEY` も同じキーとして認識します。
