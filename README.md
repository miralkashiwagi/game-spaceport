# スターポート・リビルダー（本番実装）

辺境宇宙港のテック・リビルドショップ経営シミュレーション。
ビルド不要の Pure ES Modules + 素のモダン CSS + HTML DOM で構成し、Cloudflare Workers（Static Assets）へそのままデプロイできます。

## ディレクトリ構成

```text
.
├── wrangler.jsonc                # Cloudflare Workers Static Assets 設定
├── package.json                  # dev / deploy / test / gen:icons スクリプト
├── scripts/
│   └── generate-placeholder-icons.mjs  # 24x24px 仮SVGアイコン生成
├── tests/
│   └── engine.test.mjs           # ゲームロジック自動テスト（node --test）
└── public/
    ├── index.html                # エントリHTML（IBM Plex Sans JP / Mono）
    ├── _headers                  # セキュリティ＆キャッシュヘッダー
    ├── assets/icons/items/       # 全48種の仮SVGアイコン（24x24px）
    ├── styles/
    │   ├── tokens.css            # デザイントークン（色・フォント・余白）
    │   ├── base.css              # ベーススタイル・操作ロック制御
    │   ├── layout.css            # レスポンシブ3ペイン／モバイル下部ドック
    │   └── components.css        # 計器ゲージ・アコーディオン・<dialog> 等
    └── src/
        ├── config/balance.js     # バランス定数・フェーズ設定の一元管理
        ├── data/
        │   ├── genres.js         # ジャンル定義
        │   ├── items.js          # 全48種アイテム・リビルド経路定義
        │   ├── facilities.js     # 設備投資定義
        │   ├── news.js           # 銀河ニュース定義
        │   └── registry.js       # 高速ルックアップ＆マスターデータ検証
        ├── engine/               # DOM非依存の純粋ゲームロジック
        │   ├── state.js          # 状態初期化・localStorage・旧セーブ移行
        │   ├── selectors.js      # 売値・回転率・リビルド効率・変異率計算
        │   ├── actions.js        # 仕入れ・リビルド・棚操作・設備・フェーズ進行
        │   └── simulation.js     # 1日の来客・購入・飽和・ニュース更新
        ├── ui/                   # HTML DOM レンダリング層
        └── main.js               # イベント委譲・タイマー・描画同期
```

## 拡張・調整ガイド

- **数値バランスの変更**: `public/src/config/balance.js` の定数を編集するだけで全体に反映されます。
- **アイテムの追加**: `public/src/data/items.js` に `createItem(...)` を追加し、`npm run gen:icons` で仮SVGアイコンを生成できます（既存アイコンは上書きされません）。
- **アイコン画像の差し替え**: `public/assets/icons/items/<id>.svg` を製作者のSVGに置き換えるか、PNG/WebP を配置して `items.js` の `icon`（例: `'food_r1_base.png'`）または `balance.js` の `UI_CONFIG.itemIconExt` を変更してください。表示サイズは `tokens.css` の `--icon-size`（デフォルト `24px`）で調整できます。
- **設備・ニュース・ジャンルの追加**: それぞれ `facilities.js` / `news.js` / `genres.js` に1オブジェクト追加するだけで UI とロジックに自動反映されます。

## コマンド

```powershell
# ゲームロジックの自動テスト
npm test

# ローカル開発サーバー（Cloudflare Workers 互換）
npm install
npm run dev

# Cloudflare Workers へデプロイ
npm run deploy
```
