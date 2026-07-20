import { defineConfig, globalIgnores } from "eslint/config";
import nextPlugin from "eslint-config-next";

export default defineConfig([
  globalIgnores([
    ".next/**",
    "node_modules/**",
    "public/sw.js",
    "next-env.d.ts",
  ]),
  ...nextPlugin,
  {
    rules: {
      "react-hooks/exhaustive-deps": "warn",
      // localStorage をマウント後の effect で読む定石パターン
      // （hydration ミスマッチ回避）を全画面で使っているため警告に留める
      "react-hooks/set-state-in-effect": "warn",
    },
  },
]);
