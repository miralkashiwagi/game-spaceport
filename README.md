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

## 検証・ビルド

```sh
npm run typecheck  # tsc --noEmit
npm test           # tests/*.test.ts
npm run build      # 型チェック後にViteでdist/を生成
npm run preview    # ビルド成果物をローカル確認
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
│   └── assets/icons/items/
├── docs/
│   └── base-document.md
├── tests/
│   ├── engine.test.ts
│   └── ui.test.ts
└── src/
    ├── config/balance.ts       # 初期値、フェーズ、バランス定数
    ├── data/                   # アイテム、設備、ニュース、ジャンルのマスター
    ├── engine/                 # 状態、判定、アクション、営業・市場シミュレーション
    ├── ui/                     # DOM描画、モーダル、画面コンポーネント
    ├── styles/                 # デザイントークン、レイアウト、コンポーネントCSS
    ├── types.ts                # ドメイン型
    └── main.ts                 # 起動、イベント処理、描画同期
```

## 実装を変更するとき

- ゲーム内の数値・フェーズ条件は `src/config/balance.ts` を確認してください。
- アイテムや解禁ランクは `src/data/items.ts`、設備は `src/data/facilities.ts`、ニュースは `src/data/news.ts` が定義元です。
- 判定・進行処理は `src/engine/`、表示内容は `src/ui/` にあります。
- 仕様書だけを変更してゲームの挙動を変更したことにはなりません。実装変更時は関連テストも更新してください。

## セーブデータ

ブラウザの `localStorage` に保存します。保存キーとスキーマバージョンは `src/config/balance.ts` の `STORAGE_KEY` と `SCHEMA_VERSION` が定義元です。`src/engine/state.ts` では `SCHEMA_VERSION = 1` の正規化のみを行い、旧形式からのマイグレーションは持たず、バージョン不一致や不正データは初期状態へフォールバックします。
