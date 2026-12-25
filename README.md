# スターポート・リビルダー

辺境宇宙港のテック・リビルドショップを経営するブラウザゲームです。TypeScript、Vite、HTML DOM、CSSで構成しています。ゲームの挙動・数値・解禁条件の正本は `src/` 以下の実装です。このREADMEと `docs/` は実装を説明する資料であり、内容が食い違う場合はソースコードを優先してください。

## 開発環境

- Node.js（`node --test` でTypeScriptテストを実行できるバージョン）
- npm

## セットアップと実行

```sh
npm install
npm run dev
```

## 検証・ビルド・アイコン生成

```sh
npm run typecheck      # tsc --noEmit
npm test               # tests/*.test.ts
npm run build          # 型チェック後にViteでdist/を生成
npm run preview        # ビルド成果物をローカル確認
npm run gen:icons      # 仮アイテムアイコンSVG生成（--force で上書き）
npm run gen:pwa-icons  # PWA用アプリアイコン一式生成
```

## デプロイ

```sh
npm run deploy
```

Cloudflare Workersへのデプロイには、対象アカウントのWrangler認証と設定が必要です。静的アセットの出力先は `wrangler.jsonc` を参照してください。

## ディレクトリ構成

```text
.
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── wrangler.jsonc
├── public/
│   ├── _headers
│   ├── manifest.webmanifest
│   └── assets/icons/           # app-icon.svg, apple-touch-icon.png, icon-*.png, items/*.svg
├── docs/
│   ├── base-document.md
│   └── world-setting.md
├── scripts/
│   ├── generate-placeholder-icons.mjs
│   └── generate-pwa-icons.mjs
├── tests/
│   ├── balance-sim.test.ts
│   ├── debug.test.ts
│   ├── engine-core.test.ts
│   ├── engine-market-salvage.test.ts
│   ├── engine-progression.test.ts
│   ├── engine-rebuild.test.ts
│   ├── fx.test.ts
│   ├── helpers.ts
│   ├── ui-guardrails.test.ts
│   ├── ui-shop.test.ts
│   └── ui-tabs.test.ts
└── src/
    ├── app/                    # アプリ状態・イベント配線・ゲームループ・モーダル制御・保存制御
    ├── config/balance.ts       # 初期値、借金・ゲート修復・大宴会・各種バランス定数
    ├── data/                   # アイテム、設備、ニュース、ジャンル、ストーリー、マスター統合
    ├── debug/                  # デバッグモード、プリセット定義
    ├── engine/                 # 状態・ログ・在庫・判定(selectors/)・操作(actions/)・進行・市場・探索
    │   ├── actions/            # dock, facility, market, progression, rebuild, salvage, shelf, supply
    │   └── selectors/          # inventory, market, news, progression, rebuild, salvage, supply, trader
    ├── shared/                 # format.ts, random.ts（UI・エンジン共通ユーティリティ）
    ├── styles/                 # デザイントークン、レイアウト、コンポーネントCSS（components/*.css含む）
    ├── ui/                     # DOM描画、モーダル群（modals/*.ts）、ゲートパネル、供給コントロール、SE
    ├── types.ts                # ドメイン型
    └── main.ts                 # エントリーポイント・アプリ初期化
```

## 実装を変更するとき

- ゲーム内の数値・借金返済・ゲート修復段階や大宴会などの条件は `src/config/balance.ts` を確認してください。
- アイテムやリビルド・使用効果は `src/data/items.ts`、設備は `src/data/facilities.ts`、ニュースは `src/data/news.ts`、ストーリーは `src/data/stories.ts` が定義元です。
- 判定・進行処理は `src/engine/`、アプリ配線は `src/app/`、表示内容は `src/ui/` にあります。
- 仕様書だけを変更してゲームの挙動を変更したことにはなりません。実装変更時は関連テストも更新してください。

## セーブデータ

ブラウザの `localStorage` に保存します。保存キーとスキーマバージョンは `src/config/balance.ts` の `STORAGE_KEY` と `SCHEMA_VERSION` が定義元です。`src/engine/state.ts` では `SCHEMA_VERSION = 2` の正規化のみを行い、旧形式からのマイグレーションは持たず、バージョン不一致や不正データは初期状態へフォールバックします。
