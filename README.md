# スターポート・リビルダー

辺境宇宙港のリビルドショップを運営するブラウザゲームです。現行アプリは Svelte 5、TypeScript、Vite で構成され、商品を仕入れて陳列・販売し、加工や設備投資を通してショップを成長させます。

現行版の起動エントリーポイントは `src/entry.ts`、画面は `src/App.svelte`、ゲームルールと状態処理は `src/game/` です。以前の実装は仕様参照用として `docs/old-codes/` に保存しており、新アプリからは読み込んでいません。数値・挙動の説明は `docs/base-document.md` を参照してください。

## 開発環境

- Node.js 22.18 以上（テストで TypeScript を直接実行するため）
- npm

## セットアップと実行

```sh
npm ci
npm run dev
```

## 検証・ビルド

```sh
npm run typecheck  # svelte-check
npm test           # 新しいゲームロジックのテスト
npm run build      # 型チェック後に dist/ を生成
npm run preview    # ビルド成果物をローカル確認
```

## デプロイ

```sh
npm run deploy
```

Cloudflare Workers へのデプロイには、対象アカウントの Wrangler 認証と設定が必要です。静的アセットの出力先は `wrangler.jsonc` を参照してください。

## 構成

```text
src/
├── App.svelte          # 新しいSvelte画面
├── entry.ts            # Svelteアプリの起動
├── game/
│   ├── catalog.ts      # 商品・ジャンル・ニュースの新規データ表現
│   ├── rules.ts        # 初期値・ランク・設備・宙域ルール
│   ├── model.ts        # ゲーム状態・判定・セーブ正規化
│   ├── actions.ts      # 購入・加工・設備・昇格などの操作
│   ├── simulation.ts   # 販売・営業日更新
│   └── persistence.ts  # 現行形式の保存・読込
└── styles/svelte.css   # 新画面のスタイル

tests/svelte-game.test.ts
docs/old-codes/          # 仕様確認用に保管した旧実装
```

旧 `balance.ts` は仕様参照用として `docs/old-codes/src/config/balance.ts` に残しています。現行版では一つのファイルに集約せず、商品・価格・ニュースは `src/game/catalog.ts`、初期値・ランク・設備・サルベージは `src/game/rules.ts`、その他の計算や進行条件は `model.ts`・`actions.ts`・`simulation.ts` に分かれています。

## セーブデータ

新しいセーブは `localStorage` の `starport_svelte_v1` にバージョン1形式で保存されます。Svelte版以前のセーブは検出・読込・移行せず、元データにも触れません。JSON ファイルの読込も現行バージョンと形式のみ受け付けます。現行セーブはJSONファイルへ書き出し・読込できます。
