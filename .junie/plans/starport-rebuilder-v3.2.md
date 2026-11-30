---
sessionId: session-261130-110520-sgb4
---

# Requirements

### 目的
『スターポート・リビルダー』を、提示された店舗ランク進行・経済ルール・入手経路・UI案に合わせて改修する。既存のTypeScript + Vite + HTML DOM構成とモバイル1カラムUIを維持する。

### 対象範囲
- Phase 1〜8とClearの進行条件、ランク、来客数、購入数、市場在庫上限を仕様に合わせる。借金3,500 CR、初期資金500 CR、倉庫最大28枠、新規設備・店舗も反映する。
- 提示された商品行を優先し、4ジャンル各34種、計136種（通常品116種・変異品20種）を登録する。名称、価格、回転率、解放フェーズ、レシピ、変異先、入手元を正とする。
- 常設専門店、4日周期のE1/E2行商、翌朝到着する宙域サルベージ、副産物生成とG系リサイクルを追加する。
- 卸発注、朝イチ・営業中の自動仕入れ、変異品の対象外制御を仕様どおりにする。
- ランク表示と昇格ダイアログ、仕入先フィルター、サルベージ管理、一時保管ドック、図鑑の価格・入手元表示を整える。
- `localStorage` キー `starport_rebuilder_v1` を維持し、旧セーブを安全に移行する。

### 制約
- 自動化機能には個別ON/OFFを設け、行商・サルベージ限定品と変異品を自動仕入れから除外する。
- 幅1000px以下では既存の縦1カラムと下部固定ドックを維持する。
- 過激な戦闘表現を避け、防衛・防護・エネルギー制御・環境・探査の語調を維持する。

# Technical Design

### 現在の実装
- `src/types.ts` の `ItemDef`、`GameState`、`UiState` が商品・永続状態・表示状態を定義し、`src/config/balance.ts` がPhase、価格・確率・設備等の調整値をまとめる。
- `src/data/items.ts` は48種の商品定義を持ち、`legacyId` と `src/data/registry.ts` の `legacyItemMap` で旧数値IDを移行している。
- `src/engine/actions.ts` に購入・卸・リビルド・設備操作、`selectors.ts` に解放条件と在庫・価格参照、`simulation.ts` に営業ティック・日次更新がある。朝イチ仕入れ、営業中補充、Phase進行、旧ランクA変換は既存テスト済みのため拡張する。
- `src/main.ts` がDOMイベント委譲と描画をまとめ、`src/ui/renderHeader.ts`、`renderLeft.ts`、`renderCenter.ts`、`renderRight.ts`、`modals.ts` が画面を分担する。`src/styles/layout.css` に1000px以下の縦並びと固定ドックが定義されている。

### 主要設計
- 選択された機能別分割を採用し、`actions.ts` をUI向け窓口に保つ。常設店・行商、サルベージ、リサイクルのルールを専用エンジンモジュールに分け、日付変更時の処理は `simulation.ts` が呼び出す。
- `ItemDef` に既存の価格・`turnoverRate`・`unlockPhase`・レシピを保ちつつ、仕入元と常設店舗IDを追加する。市場在庫枠用の既存 `route` と商品入手元を区別し、行商・サルベージ・副産物が通常市場在庫に混ざらないようにする。
- 提示された商品行の価格を維持する。`buyPrice === 0` は市場仕入れ不可を示す値として扱い、この商品の卸価格・自動価格は実際に利用できる調達価格として検証する。変異品の表記上の価格は保持するが、卸発注・自動仕入れの eligibility は無効にする。
- 重み付き棚選択は `genreTurnover * item.turnoverRate` を維持し、購入確率側は回転率を `Math.pow(turnoverRate, 0.4)` 相当で緩やかに反映する。

### データと永続化契約
- `GameState` に行商の入港・日次在庫、派遣中サルベージ、受け取り待ちドックを保持する。ドックは最大10種類分、派遣枠は管制卓レベルに応じ最大3枠とする。
- 4日周期の来港、奇数回E1・偶数回E2、E2 Phase 5解放、翌日到着、日次の在庫更新、宙域別抽選率は `balance.ts` の定数で管理する。
- 変異品・卸・自動仕入れ eligibility、Phaseに応じた店舗開店と市場在庫、仕入元別フィルターは `selectors.ts` を共通の判定元にする。
- セーブスキーマを更新してもlocalStorageキーは変更しない。旧v1〜v3の数値商品IDは既存48種の `legacyId` に対応づけ、旧v3 Phase 3（旧ランクA）はPhase 8へ移す。v4以降の現行Phaseは保持し、追加フィールドは安全な初期値を設定し、不正値をクランプする。

### ファイル構成
- 変更: `src/types.ts` — 仕入元、店舗、行商、サルベージ、ドック、UIフィルターの型。
- 変更: `src/config/balance.ts` — Phase/市場枠、店舗、行商、サルベージ、端材確率、解放条件、倉庫上限の定数。
- 変更: `src/data/items.ts`、`src/data/facilities.ts` — 136商品と施設・設備データ。既存48商品の `legacyId` は保持する。
- 変更: `src/engine/state.ts`、`selectors.ts`、`actions.ts`、`simulation.ts` — 移行、判定、操作の委譲、日次遷移。
- 追加: `src/engine/shops.ts`、`src/engine/salvage.ts`、`src/engine/recycling.ts` — 専門店・行商、派遣と回収、端材生成と再生。
- 変更: `src/main.ts`、`src/ui/renderHeader.ts`、`renderLeft.ts`、`renderCenter.ts`、`modals.ts`。追加: `src/ui/renderSalvage.ts` — DOMイベントと既存ペイン内の新機能表示。
- 変更: `src/styles/components.css`、`src/styles/layout.css` — 店舗チップ・在庫・パネルを追加し、モバイルレイアウトを保護する。
- 変更: `tests/engine.test.ts`（必要なら機能別テストを追加） — 経済、移行、日次処理、UI向けselectorの回帰テスト。

### データフロー
```mermaid
graph LR
 UI[DOM UI] --> A[actions facade]
 A --> S[shops]
 A --> R[salvage]
 A --> C[recycling]
 T[simulation] --> S
 T --> R
 S --> G[GameState]
 R --> G
 C --> G
 Q[selectors] --> UI
 D[items and balance] --> A
 D --> T
```

### リスク・扱い
- 件数の文章（通常108・変異28）と具体的な商品行が一致しないため、今回の合意どおり具体的な各34行を採用して116通常・20変異とする。
- 「全品の `sellPrice > autoBuyPrice > buyPrice > wholesalePrice`」は `buyPrice === 0` かつ正の卸価格を持つ行と両立しない。`buyPrice === 0` の行は市場価格の比較対象外として扱い、卸・自動・売値の実価格序列を検証する。

# Testing

### 検証方針
- `tests/engine.test.ts` の既存Phase、在庫、価格、旧セーブ移行テストを仕様値に更新し、新システムの境界条件を追加する。
- 商品マスターで合計136種・各ジャンル34種・変異20種・提示された価格と回転率・解放Phase・レシピ参照を検証する。市場仕入れ品には厳密な価格順序を適用し、市場仕入れ不可品は卸・自動・売値の順序と仕入れeligibilityを確認する。
- 4日周期とE1/E2交互入港、日次在庫リセット、ランク別の購入枠・市場上限、サルベージ費用と翌朝到着、倉庫満杯時のドック退避、端材生成・CR不要の変換を決定的な乱数で確認する。
- 旧v1〜v3・旧48種の数値ID・未定義フィールド・旧Phase 3ランクAを含むセーブを `normalizeState` に通し、キー維持・既存所持数と棚の維持・新フィールドの安全な初期化を検証する。
- `npm test`、`npm run typecheck`、`npm run build` を実行し、幅1000px以下の1カラム・固定ドック・横スクロール店舗チップを確認する。

# Delivery Steps

### ✓ Step 1: 商品・進行・供給ルールのデータ定義を拡張
136種の商品と9段階の進行に必要な型・定数・マスターデータが揃う。
- `src/types.ts` に商品入手元、店舗ID、行商在庫、サルベージ派遣・受取待ち、UIフィルターの契約を追加する。
- `src/config/balance.ts` のPhase条件・来客数・購入上限・市場枠、店舗解放、行商周期、サルベージ費用/確率、副産物率、倉庫上限を指定値にそろえる。
- `src/data/items.ts` を提示行に基づく136種へ拡張し、既存48商品の `legacyId` を保ちながら価格、`turnoverRate`、ソース、解放Phase、加工・変異参照を登録する。
- `src/data/facilities.ts` にサルベージ管制卓と段階別費用を加え、倉庫上限28枠・Phase 1先行解放を反映する。
- 商品数、価格条件、アイテム参照、設備上限のマスターテストを追加・更新する。

### ✓ Step 2: セーブ移行と常設店・行商・自動仕入れを実装
既存セーブを保ったまま、新店舗・行商・卸・二段階自動仕入れが利用できる。
- `src/engine/state.ts` でスキーマを更新しつつ `starport_rebuilder_v1` キーを維持し、旧数値ID・旧Phase・欠損フィールドを正規化する。
- `src/engine/shops.ts` を追加し、常設店の仕入れ、E1/E2の4日周期・入港予告・日次在庫と購入を扱う。
- `src/engine/selectors.ts` の仕入元/Phase/在庫/卸/自動eligibility判定を拡張し、行商・サルベージ限定品と全変異品を自動対象外にする。
- `src/engine/actions.ts` はUI向け操作窓口として専用モジュールを呼び出し、卸注文と資金不足時の自動補充量を制御する。
- `src/engine/simulation.ts` の開店・日次更新に行商在庫と市場在庫の更新を接続する。
- `tests/engine.test.ts` で旧セーブ、店舗解放、入港周期、日次リセット、朝20個補充・随時補充・対象外品を検証する。

### ✓ Step 3: サルベージ・副産物・リサイクルを実装
派遣報酬が翌朝届き、倉庫が満杯でも回収が失われず、端材を再生加工できる。
- `src/engine/salvage.ts` で派遣枠、宙域ごとの費用・抽選、翌朝の報酬生成、倉庫満杯時の最大10枠ドック退避と受取処理を実装する。
- `src/engine/recycling.ts` を追加し、リビルド時の副産物抽選とG系端材から中間品・最終品・変異品へのCR不要の加工を実装する。
- `src/engine/actions.ts` と `simulation.ts` を接続し、メイン加工継続、設備レベル別派遣枠、日付変更時の到着処理を保証する。
- テストで派遣レベル・確率・翌朝到着、ドック容量、倉庫満杯時の主加工継続、端材確率と加工消費を確認する。

### ✓ Step 4: モバイルUIに新しい供給・進行情報を統合
ランク・店舗・サルベージ・図鑑情報が既存のDOM画面に加わり、モバイルの操作性を保つ。
- `src/ui/renderHeader.ts` と `modals.ts` にランクバッジ、次ランク進捗、審査費支払い、市場枠表示を追加する。
- `src/ui/renderLeft.ts` に横スクロールの店舗チップ、店別在庫ゲージ、行商の次回入港表示を加え、`src/ui/renderSalvage.ts` で派遣・到着・ドックを表示する。
- `src/ui/renderCenter.ts` の図鑑に入手元フィルター、卸/市場/自動/売値、朝/随時の独立トグルを反映する。
- `src/main.ts` のイベント委譲・描画・保存を新操作へ接続する。既存ペインに収めて画面カラムは増やさない。
- `src/styles/components.css` と `layout.css` を更新し、幅1000px以下の縦1カラム・固定ドック・safe-area余白を維持する。統合後に `npm test`、`npm run typecheck`、`npm run build` とモバイル用レイアウトを確認する。