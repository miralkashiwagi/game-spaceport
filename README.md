# スターポート・リビルダー（本番実装）

辺境宇宙港のテック・リビルドショップ経営シミュレーション。
TypeScript + Vite + 素のモダン CSS + HTML DOM で構成し、ビルド成果物（`dist/`）を Cloudflare Workers（Static Assets）へデプロイできます。

## ディレクトリ構成

```text
.
├── index.html                    # Vite エントリHTML（IBM Plex Sans JP / Mono）
├── tsconfig.json                 # TypeScript strict 設定
├── vite.config.ts                # Vite ビルド設定（出力先: dist/）
├── wrangler.jsonc                # Cloudflare Workers Static Assets 設定（./dist）
├── package.json                  # dev / build / typecheck / test / deploy / gen:icons
├── scripts/
│   └── generate-placeholder-icons.mjs  # 24x24px 仮SVGアイコン生成
├── tests/
│   └── engine.test.ts            # ゲームロジック自動テスト（node --test）
├── public/
│   ├── _headers                  # セキュリティ＆キャッシュヘッダー
│   └── assets/icons/items/       # 全48種の仮SVGアイコン（24x24px）
└── src/
    ├── types.ts                  # ドメイン共通型定義
    ├── styles/
    │   ├── tokens.css            # デザイントークン（色・フォント・余白）
    │   ├── base.css              # ベーススタイル・操作ロック制御
    │   ├── layout.css            # レスポンシブ3ペイン／モバイル下部ドック
    │   └── components.css        # 計器ゲージ・アコーディオン・<dialog> 等
    ├── config/balance.ts         # バランス定数・フェーズ設定の一元管理
    ├── data/
    │   ├── genres.ts             # ジャンル定義
    │   ├── items.ts              # 全48種アイテム・リビルド経路定義
    │   ├── facilities.ts         # 設備投資定義
    │   ├── news.ts               # 銀河ニュース定義
    │   └── registry.ts           # 高速ルックアップ＆マスターデータ検証
    ├── engine/                   # DOM非依存の純粋ゲームロジック
    │   ├── state.ts              # 状態初期化・localStorage・旧セーブ移行
    │   ├── selectors.ts          # 売値・回転率・リビルド効率・変異率計算
    │   ├── actions.ts            # 仕入れ・リビルド・棚操作・設備・フェーズ進行
    │   └── simulation.ts         # 1日の来客・購入・飽和・ニュース更新
    ├── ui/                       # HTML DOM レンダリング層
    └── main.ts                   # イベント委譲・タイマー・描画同期
```

## 拡張・調整ガイド

- **数値バランスの変更**: `src/config/balance.ts` の定数を編集するだけで全体に反映されます。
- **アイテムの追加**: `src/data/items.ts` に `createItem(...)` を追加し、`npm run gen:icons` で仮SVGアイコンを生成できます（既存アイコンは上書きされません）。
- **アイコン画像の差し替え**: `public/assets/icons/items/<id>.svg` を製作者のSVGに置き換えるか、PNG/WebP を配置して `src/data/items.ts` の `icon`（例: `'food_r1_base.png'`）または `src/config/balance.ts` の `UI_CONFIG.itemIconExt` を変更してください。表示サイズは `src/styles/tokens.css` の `--icon-size`（デフォルト `24px`）で調整できます。
- **設備・ニュース・ジャンルの追加**: それぞれ `facilities.ts` / `news.ts` / `genres.ts` に1オブジェクト追加するだけで UI とロジックに自動反映されます。

## コマンド

```powershell
# 依存パッケージのインストール
npm install

# 型チェック（tsc --noEmit）
npm run typecheck

# ゲームロジックの自動テスト（Node.js ネイティブ TS 実行）
npm test

# ローカル開発サーバー（Vite）
npm run dev

# 本番ビルド（dist/ へ出力）
npm run build

# Cloudflare Workers へデプロイ（ビルド後に自動デプロイ）
npm run deploy
```
