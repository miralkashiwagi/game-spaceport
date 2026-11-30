---
sessionId: session-261130-102043-lstv
---

# Requirements

### Overview & Goals
『スターポート・リビルダー』を v2.0 仕様へ全面改修する。
序盤の借金返済（約10日想定）から正規ショップ認可（ランクG）〜最高峰ランクA（全9段階）までの段階的な成長体験を設計し、全48アイテムの価格序列・利幅・回転係数の差別化、市場の日次在庫上限と2段階自動仕入れ、およびモバイル（幅1000px以下・1カラム＋下部ドック）での視認性・操作性を高めるUI改善を実現する。

### Scope
#### In Scope
- **9段階の店舗ランク進行**：Phase 1（無認可・借金 3,500 CR / 初期所持金 500 CR）→ Phase 2〜8（ランクG〜A）→ Clear（星間交易オーナー・エンドレス）
- **価格序列とアイテム個性**：全48種への `wholesalePrice`・`autoBuyPrice`・`turnoverRate` 追加、ジャンル内での薄利・高利の混在、加工による利益率の跳ね上がり、変異品の個性付け
- **市場の日次在庫上限と2段階自動仕入れ**：ランク＆種別ごとの日次入荷上限と日次全回復、朝イチ自動仕入れ（累計100個解放）、図鑑卸発注（累計999個解放）、営業中リアルタイム自動仕入れ（累計999個解放）
- **UI改善4点**：ヘッダー目標のコンパクト化＆昇格モーダル化、市場行の日次在庫ゲージ＆利幅・回転タグ、自動仕入れ「朝／随時」2連トグル、図鑑カードの4価格比較表示
- **セーブデータ互換**：`localStorage` キー `starport_rebuilder_v1` を維持し、旧セーブ（Phase 1〜3・新フィールド未設定）を安全にマイグレーション

#### Out of Scope
- 新規アイテム・新規設備の追加（既存48種・7設備の枠組みを維持）
- バックエンドや外部API連携の導入

### Functional Requirements
1. **店舗ランク進行（全9段階）**
   - Phase 1（無認可）：借金 3,500 CR 完済で Phase 2（ランクG）へ昇格。初期所持金 500 CR。設備は棚拡張Lv1（800 CR）・倉庫拡張Lv1（500 CR）のみ先行解放。
   - Phase 2〜7（ランクG〜B）：累計売上・図鑑登録数・審査費を満たして昇格。Phase 2で全設備＆`special`素材解禁、Phase 5（ランクD）で購入上限3個、Phase 6（ランクC）で`r2`素材解禁。
   - Phase 8（ランクA）：星間交易ルート買収（1,000,000 CR）で Clear（星間交易オーナー・来客60人・エンドレス）へ移行。
2. **価格序列の不変条件**
   - 市場仕入れ対象素材（12種）：`sellPrice > autoBuyPrice > buyPrice > wholesalePrice`
   - リビルド通常品（24種）：`sellPrice > autoBuyPrice > wholesalePrice`（`buyPrice === 0`）
   - 変異品（12種）：`buyPrice === 0`, `wholesalePrice === 0`, `autoBuyPrice === 0`, `wholesaleEligible === false`
3. **市場の日次在庫と2段階自動仕入れ**
   - 市場購入時に該当アイテムの日次在庫を消費し、売り切れ時は購入不可。営業終了時に現在ランクの上限へ全回復。
   - 朝イチ自動仕入れ（100個解放）：営業開始（10:00）時に1回のみ、棚在庫が20個未満なら20個まで `autoBuyPrice` で一括補充（資金不足時は買える分だけ、ログ記録）。
   - 図鑑卸発注（999個解放）：営業前に `+1 / +10` で `wholesalePrice` にて手動発注（倉庫枠制限あり・市場在庫非消費）。
   - 営業中リアルタイム自動仕入れ（999個解放）：各ティックで棚在庫が10個未満になったら即座に20個まで `autoBuyPrice` で補充。
4. **モバイル最優先UI**
   - 幅1000px以下の1カラムレイアウトおよび下部固定ドックを破壊しないこと。

### Non-Functional Requirements
- 数値・倍率は `src/config/balance.ts` と `src/data/items.ts` に集約し、後から素早く調整可能であること。
- TypeScript 厳格型チェック・Vite ビルド・既存および新規ユニットテストがすべてパスすること。

# 全48種 数値案

### 価格設計ルール検証
- **市場素材（12種）**：`sellPrice > autoBuyPrice > buyPrice > wholesalePrice` を厳守。`wholesalePrice` は市場価格の約75%、`autoBuyPrice` は市場価格の約115〜120%（かつ `sellPrice` 未満）。R1基本素材は利益率18〜21%程度。
- **リビルド通常品（24種）**：`sellPrice > autoBuyPrice > wholesalePrice` を厳守。`wholesalePrice` は売値の約50〜68%、`autoBuyPrice` は売値の約75〜88%。加工段階が上がるほど利益率が40〜50%へ跳ね上がり、各ジャンル内に薄利・高回転と高利・低回転を混在。
- **変異品（12種）**：10種を高利・高単価（低〜中回転 `0.65〜0.85`）、2種（`food_r1_mut`, `gad_r1_mut`）を薄利・超高回転（`1.45〜1.55`）の変わり種として設定。
- **`unlockPhase`**：`r1` は `1`、`special` は `2`、`r2` は `6`（ランクC）。

---

### 宇宙食 (`food`) — 12種

| ID | 名称 | 系統 | 解禁Ph | 卸 (`wholesale`) | 市場 (`buy`) | 自動 (`auto`) | 売値 (`sell`) | 利益率目安(市場/卸) | 回転係数 (`turnoverRate`) | 特徴 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `food_r1_base` | 圧縮栄養ブロック | r1 | 1 | 22 | 30 | 35 | 38 | 21.1% / 42.1% | `1.25` | 高回転・薄利 |
| `food_r1_mid` | 合成ステーキ | r1 | 1 | 78 | — | 102 | 125 | — / 37.6% | `1.15` | バランス |
| `food_r1_final` | 銀河ロイヤルコース | r1 | 1 | 200 | — | 295 | 380 | — / 47.4% | `0.90` | 高利益 |
| `food_r1_mut` | 黄金の宇宙トリュフ | r1(変) | 1 | — | — | — | 650 | 変異(変わり種) | `1.45` | 超高回転・変わり種 |
| `food_r2_base` | 凍結星雲キャビア | r2 | 6 | 1,120 | 1,500 | 1,780 | 2,250 | 33.3% / 50.2% | `0.95` | R2素材 |
| `food_r2_final` | 皇帝の晩餐セット | r2 | 6 | 3,100 | — | 4,600 | 6,000 | — / 48.3% | `0.80` | 高利益 |
| `food_r2_mut` | 不滅の果実 | r2(変) | 6 | — | — | — | 13,500 | 変異(高単価) | `0.70` | 高単価・低回転 |
| `food_sp_base` | 異星植物の乾燥種子 | sp | 2 | 300 | 400 | 470 | 600 | 33.3% / 50.0% | `1.05` | 特殊素材 |
| `food_sp_step1` | 発光キノコの培養パック | sp | 2 | 920 | — | 1,200 | 1,420 | — / 35.2% | `1.15` | 薄利・高回転 |
| `food_sp_step2` | 星雲熟成チーズ | sp | 2 | 1,950 | — | 2,750 | 3,500 | — / 44.3% | `0.95` | 中高利益 |
| `food_sp_final` | 銀河宮廷の晩餐コース | sp | 2 | 4,500 | — | 6,800 | 8,800 | — / 48.9% | `0.80` | 高利益 |
| `food_sp_mut` | 銀河の雫 | sp(変) | 2 | — | — | — | 16,500 | 変異(高単価) | `0.75` | 高単価 |

---

### メディカル (`med`) — 12種

| ID | 名称 | 系統 | 解禁Ph | 卸 (`wholesale`) | 市場 (`buy`) | 自動 (`auto`) | 売値 (`sell`) | 利益率目安(市場/卸) | 回転係数 (`turnoverRate`) | 特徴 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `med_r1_base` | 期限切れアンプル | r1 | 1 | 38 | 50 | 58 | 62 | 19.4% / 38.7% | `1.15` | 高回転・薄利 |
| `med_r1_mid` | ナノ回復スプレー | r1 | 1 | 120 | — | 158 | 185 | — / 35.1% | `1.20` | 高回転・薄利 |
| `med_r1_final` | 万能再生エリクサー | r1 | 1 | 290 | — | 430 | 560 | — / 48.2% | `0.85` | 高利益 |
| `med_r1_mut` | 不老の遺伝子血清 | r1(変) | 1 | — | — | — | 1,350 | 変異(高単価) | `0.80` | 高単価 |
| `med_r2_base` | 未解析の異星細胞 | r2 | 6 | 1,650 | 2,200 | 2,600 | 3,250 | 32.3% / 49.2% | `0.90` | R2素材 |
| `med_r2_final` | 超再生ナノマシン | r2 | 6 | 4,300 | — | 6,500 | 8,400 | — / 48.8% | `0.75` | 高利益 |
| `med_r2_mut` | 魂の結晶カプセル | r2(変) | 6 | — | — | — | 19,500 | 変異(高単価) | `0.65` | 超高単価 |
| `med_sp_base` | 劣化した医療ナノ繊維 | sp | 2 | 375 | 500 | 590 | 720 | 30.6% / 47.9% | `0.95` | 特殊素材 |
| `med_sp_step1` | 自己増殖型止血ゲル | sp | 2 | 1,050 | — | 1,400 | 1,680 | — / 37.5% | `1.10` | 中回転 |
| `med_sp_step2` | 人工臓器培養ユニット | sp | 2 | 2,300 | — | 3,250 | 4,100 | — / 43.9% | `0.90` | 中高利益 |
| `med_sp_final` | 完全再生医療ポッド | sp | 2 | 5,100 | — | 7,700 | 10,000 | — / 49.0% | `0.75` | 高利益 |
| `med_sp_mut` | 時間逆行型細胞液 | sp(変) | 2 | — | — | — | 19,000 | 変異(高単価) | `0.70` | 超高単価 |

---

### 武具 (`arm`) — 12種

| ID | 名称 | 系統 | 解禁Ph | 卸 (`wholesale`) | 市場 (`buy`) | 自動 (`auto`) | 売値 (`sell`) | 利益率目安(市場/卸) | 回転係数 (`turnoverRate`) | 特徴 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `arm_r1_base` | 錆びたエネルギーセル | r1 | 1 | 60 | 80 | 92 | 98 | 18.4% / 38.8% | `1.05` | 薄利・標準 |
| `arm_r1_mid` | プラズマナイフ | r1 | 1 | 185 | — | 245 | 285 | — / 35.1% | `1.15` | 高回転・薄利 |
| `arm_r1_final` | 量子ブレード | r1 | 1 | 450 | — | 670 | 880 | — / 48.9% | `0.85` | 高利益 |
| `arm_r1_mut` | 古代の軌道レーザー砲 | r1(変) | 1 | — | — | — | 2,300 | 変異(高単価) | `0.75` | 高単価 |
| `arm_r2_base` | 古代兵器の残骸コア | r2 | 6 | 2,250 | 3,000 | 3,550 | 4,500 | 33.3% / 50.0% | `0.85` | R2素材 |
| `arm_r2_final` | 重力バリア発生器 | r2 | 6 | 6,000 | — | 9,000 | 11,800 | — / 49.2% | `0.75` | 高利益 |
| `arm_r2_mut` | 殲滅型自律ドローン | r2(変) | 6 | — | — | — | 27,000 | 変異(最高額) | `0.65` | 最高単価 |
| `arm_sp_base` | 破損した高出力砲身 | sp | 2 | 450 | 600 | 710 | 880 | 31.8% / 48.9% | `0.90` | 特殊素材 |
| `arm_sp_step1` | 高密度プラズマライフル | sp | 2 | 1,300 | — | 1,720 | 2,050 | — / 36.6% | `1.05` | 標準 |
| `arm_sp_step2` | 位相転移型重装甲 | sp | 2 | 2,700 | — | 3,850 | 4,900 | — / 44.9% | `0.85` | 中高利益 |
| `arm_sp_final` | 恒星要塞級迎撃システム | sp | 2 | 6,100 | — | 9,200 | 12,000 | — / 49.2% | `0.70` | 高利益 |
| `arm_sp_mut` | 次元断裂型兵装 | sp(変) | 2 | — | — | — | 23,000 | 変異(高単価) | `0.70` | 超高単価 |

---

### ガジェット (`gad`) — 12種

| ID | 名称 | 系統 | 解禁Ph | 卸 (`wholesale`) | 市場 (`buy`) | 自動 (`auto`) | 売値 (`sell`) | 利益率目安(市場/卸) | 回転係数 (`turnoverRate`) | 特徴 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `gad_r1_base` | 壊れた旧型端末 | r1 | 1 | 30 | 40 | 46 | 50 | 20.0% / 40.0% | `1.20` | 高回転・薄利 |
| `gad_r1_mid` | リアルタイム翻訳機 | r1 | 1 | 98 | — | 130 | 155 | — / 36.8% | `1.25` | 高回転 |
| `gad_r1_final` | 家庭用AI執事 | r1 | 1 | 240 | — | 360 | 470 | — / 48.9% | `0.90` | 高利益 |
| `gad_r1_mut` | ホログラム歌姫ユニット | r1(変) | 1 | — | — | — | 880 | 変異(変わり種) | `1.55` | 超高回転・変わり種 |
| `gad_r2_base` | 量子演算チップ | r2 | 6 | 1,350 | 1,800 | 2,120 | 2,650 | 32.1% / 49.1% | `0.95` | R2素材 |
| `gad_r2_final` | 個人用ワープ通信機 | r2 | 6 | 3,600 | — | 5,400 | 7,000 | — / 48.6% | `0.80` | 高利益 |
| `gad_r2_mut` | ポケット次元倉庫 | r2(変) | 6 | — | — | — | 16,500 | 変異(高単価) | `0.70` | 超高単価 |
| `gad_sp_base` | 故障した量子測定器 | sp | 2 | 340 | 450 | 530 | 660 | 31.8% / 48.5% | `1.00` | 特殊素材 |
| `gad_sp_step1` | 高精度探査ビーコン | sp | 2 | 1,000 | — | 1,320 | 1,580 | — / 36.7% | `1.15` | 高回転 |
| `gad_sp_step2` | 並行世界観測端末 | sp | 2 | 2,100 | — | 3,000 | 3,800 | — / 44.7% | `0.90` | 中高利益 |
| `gad_sp_final` | 因果律演算コンピュータ | sp | 2 | 4,700 | — | 7,100 | 9,200 | — / 48.9% | `0.75` | 高利益 |
| `gad_sp_mut` | 無限分岐型ホログラム端末 | sp(変) | 2 | — | — | — | 17,500 | 変異(高単価) | `0.70` | 超高単価 |

# Technical Design

### Current Implementation
- `src/types.ts` / `src/config/balance.ts`: `PhaseNumber = 1 | 2 | 3` の3フェーズ制。`ItemDef` は `buyPrice` と `sellPrice` のみ。`GameState` には日次在庫マップがなく、自動仕入れも `auto: Record<string, boolean>` の1系統のみ。
- `src/engine/state.ts`: `STORAGE_KEY = 'starport_rebuilder_v1'`, `SCHEMA_VERSION = 3` で旧数値IDセーブのマイグレーションを実装済み。
- `src/engine/simulation.ts`: 来客時の棚選択重み・購入確率ともにジャンル回転率 `getTurnover(state, item.genre)` のみを使用。
- `src/ui/renderHeader.ts` / `renderLeft.ts` / `renderCenter.ts` / `modals.ts`: ヘッダー内に目標ゲージと返済/昇格ボタンを直接配置。モーダルは `<dialog>` ベース（`info-dialog`・`pick-dialog`）。

### Key Decisions
1. **フェーズ型とエンドレス表現**：`PhaseNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8` とし、Clear 状態は既存の `state.end === true`（`phase === 8 && end === true`）で表現する。これにより既存セーブとの親和性を保ちつつ、`getEffectivePhaseConfig(state)` で Clear 時（来客60人）の設定を自然に返せる。
2. **2段階自動仕入れの状態分離**：`state.autoMorning: Record<string, boolean>` と `state.autoRealtime: Record<string, boolean>` に分離する。旧セーブの `state.auto` は読み込み時に `autoRealtime`（および `autoMorning`）へ安全に引き継ぐ。
3. **購入確率への `turnoverRate` マイルド反映**：棚選択重みは `genreTurnover * item.turnoverRate` とし、購入確率の乗数は `genreTurnover * (0.7 + 0.3 * item.turnoverRate)`（範囲クランプ）とすることで、低回転高額品の二重苦を緩和する。
4. **昇格モーダルの実装**：既存の `info-dialog`（`<dialog>`）を再利用するか専用の `openRankDialog` を `modals.ts` に追加し、ヘッダーを圧迫せずモバイルでのタップ操作性を確保する。

### Architecture Diagram
```mermaid
graph LR
  UI[UI Renderers & Modals] -->|Actions| EngineActions[engine/actions.ts]
  EngineActions -->|Mutate| State[GameState / state.ts]
  Sim[engine/simulation.ts] -->|Daily Tick & Restock| EngineActions
  Sim -->|Read| Selectors[engine/selectors.ts]
  UI -->|Read| Selectors
  Selectors -->|Config| Balance[config/balance.ts]
  Selectors -->|Master| Items[data/items.ts]
```

### Data Models / Contracts
- `src/types.ts`:
  - `export type PhaseNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;`
  - `ItemDef` に追加: `readonly wholesalePrice: number;`, `readonly autoBuyPrice: number;`, `readonly turnoverRate: number;`
  - `GameState` に追加: `marketStock: Record<string, number>;`, `autoMorning: Record<string, boolean>;`, `autoRealtime: Record<string, boolean>;`（`auto` はマイグレーション互換のため読み込み時のみ参照）
- `src/config/balance.ts`:
  - `MarketCapByRoute`: `{ readonly r1: number; readonly special: number; readonly r2: number }`
  - `PHASE_CONFIG`: `Record<PhaseNumber, PhaseConfig>` + `CLEAR_PHASE_CONFIG`（来客60人・購入上限3個・市場上限 `50/25/10`）
  - `SUPPLY_CONFIG`:
    - `morningAutoUnlockSold: 100`
    - `wholesaleUnlockSold: 999`
    - `realtimeAutoUnlockSold: 999`
    - `morningTargetQty: 20`
    - `realtimeTriggerBelow: 10`
    - `realtimeTargetQty: 20`

### File-by-File Change Plan
- **`src/types.ts`**: `PhaseNumber` 拡張、`ItemDef` 3フィールド追加、`GameState` 3フィールド追加。
- **`src/config/balance.ts`**: `SCHEMA_VERSION = 4`、`INITIAL_STATE_CONFIG`（`credits: 500`, `debt: 3500`）、全9段階の `PHASE_CONFIG` + `CLEAR_PHASE_CONFIG`、`REBUILD_ENERGY_CONFIG.baseByPhase`（1:80, 2:100, 3:110, 4:120, 5:130, 6:145, 7:160, 8:180）、`SUPPLY_CONFIG` 更新。
- **`src/data/items.ts`**: 全48種に `wholesalePrice`, `autoBuyPrice`, `turnoverRate` を設定し、`r2` 素材の `unlockPhase` を `6` に変更。`wholesaleEligible` は `!isMutation`（全36種対象）。
- **`src/engine/state.ts`**: `createDefaultState` で `marketStock` を Phase 1 上限で初期化。`normalizeState` で旧スキーマ（`version < 4`）の `phase`（旧2→新2、旧3→新6 or `end`時は新8）、`debt`（旧Phase 1で3500超なら3500に丸めず現状維持または安全なクランプ）、`auto`→`autoMorning`/`autoRealtime`、`marketStock` 未定義時の初期補充を実装。
- **`src/engine/selectors.ts`**: `getMarketDailyCap`, `getMarketStock`, `isMorningAutoUnlocked`, `isRealtimeAutoUnlocked`, `isWholesaleUnlocked`（累計999個・`!isMutation`）、`canPromoteRank`, `getRankProgress`, `getItemProfitInfo` を実装。
- **`src/engine/actions.ts`**: `buyItem`（市場在庫消費＆チェック）、`buyWholesaleItem`（図鑑卸発注・市場在庫非消費・`wholesalePrice`）、`toggleMorningAuto` / `toggleRealtimeAuto`、`promoteRank`（Phase 2〜7汎用）、`tryMorningAutoOrderSlot`（在庫20未満→20まで補充・ログ記録）、`tryRealtimeAutoOrderSlot`（在庫10未満→20まで補充）を実装。
- **`src/engine/simulation.ts`**: `startBusinessDay` で朝イチ自動仕入れ実行、`processCustomer` で `turnoverRate` 反映＆随時自動仕入れ実行、`finishBusinessDay` で `marketStock` 全回復。
- **`src/ui/renderHeader.ts`**: 目標エリアを `[RANK G] 次(F)まで 68%` 形式のコンパクト表示＆モーダル起動ボタンに変更。
- **`src/ui/modals.ts`**: `openRankDialog` を追加（借金返済 / ランク昇格条件・審査費支払い・次ランク市場在庫枠増加 / 星間交易ルート買収を集約）。
- **`src/ui/renderLeft.ts`**: 市場行に `在庫 12/16`＋ミニゲージ（0で `SOLD OUT`）、粗利額・利益率・特徴タグ（`高回転`・`高利益` 等）を表示。解禁ヒントを「ランクC昇格で解禁」へ更新。
- **`src/ui/renderCenter.ts`**: 棚行・図鑑カードに `朝補充`・`随時補充` の2連トグルを追加。図鑑カードに `卸 / 市場 / 自動 / 売値` の4価格比較ブロックを追加。
- **`src/main.ts`**: `open-rank-modal`, `promote`, `buy-wholesale`, `toggle-auto-morning`, `toggle-auto-realtime` のイベントハンドラを接続。
- **`src/styles/components.css` / `src/styles/layout.css`**: 新UI要素（コンパクト目標ボタン、市場在庫ミニゲージ、特徴タグ、2連トグル、4価格比較グリッド）のスタイルを追加し、1000px以下のモバイル1カラム＋下部ドックを維持。

### Risks
- **旧セーブのPhase 3データ移行**：旧Phase 3は「ランクA（R2解禁・ルート買収待ち）」だったため、`version < 4` の `phase === 3` は新 `phase = 8`（または `end === true` なら `phase = 8, end = true`）にマッピングすることでR2素材やルート買収の進行を後退させない。
- **モバイルヘッダーの高さ増加**：目標エリアをコンパクト化しモーダルへ逃がすことで、むしろ現行より縦幅を節約する。

# Testing

### Validation Approach
- `npm test`（Vitest / Nodeテストランナー）で `tests/engine.test.ts` を実行し、ドメインロジック・価格序列・マイグレーション・シミュレーションの不変条件を自動検証する。
- `npm run build` で TypeScript 型チェックおよび Vite プロダクションビルドがエラーなく通ることを確認する。

### Key Scenarios
1. **全48種の価格序列不変条件**：全市場素材で `sellPrice > autoBuyPrice > buyPrice > wholesalePrice`、全リビルド通常品で `sellPrice > autoBuyPrice > wholesalePrice`、全変異品で `wholesaleEligible === false` であることをテストで一括検証。
2. **9段階ランク進行**：Phase 1（借金3,500 CR完済）→ Phase 2（ランクG）→ … → Phase 6（ランクCでR2素材解禁）→ Phase 8（ランクAでルート買収解禁）→ Clear（来客60人）の一連の遷移を検証。
3. **市場日次在庫の消費と日次全回復**：市場購入で `marketStock` が減少し、0で売り切れエラーになり、`finishBusinessDay` 後に現在ランクの上限値へ全回復することを検証。
4. **2段階自動仕入れ＆卸発注**：
   - 累計100個販売で朝イチ自動仕入れが解放され、`startBusinessDay` で棚在庫20未満→20まで `autoBuyPrice` で補充されること。
   - 累計999個販売で図鑑卸発注（`wholesalePrice`・市場在庫非消費）と営業中リアルタイム自動仕入れ（10未満→20まで補充）が解放されること。
5. **回転係数の反映**：`turnoverRate` の高いアイテムが棚選択で優先されつつ、低回転アイテムの購入確率が極端に落ちないことを検証。

### Edge Cases
- 旧スキーマ（v3・Phase 1〜3・`marketStock` 未定義・旧 `auto` のみ）のセーブJSONを `normalizeState()` に渡しても例外が出ず、`marketStock` と `autoMorning`/`autoRealtime` が安全に補完されること。
- 朝イチ自動仕入れ時に資金が20個分に満たない場合、買える分だけ補充されること。
- 変異品（`isMutation: true`）は累計999個売っても卸発注・自動仕入れの対象外であること。

### Test Changes
- `tests/engine.test.ts`: 既存テストを新フェーズ・新初期値（初期CR 500・借金 3,500）に合わせて更新し、上記シナリオ・エッジケースのテストを追加する。

# Delivery Steps

### ✓ Step 1: 型定義・バランス定数・全48種アイテムデータの刷新
全9段階のフェーズ構成、4価格序列・回転係数を持つ型定義、および全48種のアイテム数値データが整備される。

- `src/types.ts` の `PhaseNumber` を `1 | 2 | 3 | 4 | 5 | 6 | 7 | 8` に拡張し、`ItemDef` に `wholesalePrice`・`autoBuyPrice`・`turnoverRate`、`GameState` に `marketStock: Record<string, number>`・`autoMorning: Record<string, boolean>`・`autoRealtime: Record<string, boolean>` を追加する。
- `src/config/balance.ts` の `INITIAL_STATE_CONFIG`（初期所持金 500 CR・借金 3,500 CR）、`PHASE_CONFIG`（Phase 1〜8 + Clear の来客数・購入上限・市場入荷上限・昇格条件）、`REBUILD_ENERGY_CONFIG.baseByPhase`（1〜8）、`SUPPLY_CONFIG`（朝イチ100個・卸/随時999個・補充閾値/目標在庫）を更新し、`SCHEMA_VERSION` を `4` に引き上げる。
- `src/data/items.ts` の `createItem` と全48種定義を更新し、価格序列（`sellPrice > autoBuyPrice > buyPrice > wholesalePrice`）・`turnoverRate`・`r2` 素材の `unlockPhase: 6` を反映する。

### ✓ Step 2: 状態管理・セーブ互換マイグレーションとセレクタの拡張
旧セーブデータ（v1〜v3）を安全にマイグレーションでき、新フェーズ・日次在庫・2段階自動仕入れ・回転係数の派生値を計算できる。

- `src/engine/state.ts` の `createDefaultState()` で `marketStock`（全市場素材の初期在庫）・`autoMorning`・`autoRealtime` を初期化する。
- `src/engine/state.ts` の `normalizeState()` で旧 `phase`（1〜3）と `auto` を安全に引き継ぎ、未設定フィールドをデフォルト値へ補完するマイグレーションを実装する。
- `src/engine/selectors.ts` に `getMarketDailyCap`・`getMarketStock`・`isMorningAutoUnlocked`・`isRealtimeAutoUnlocked`・`isWholesaleUnlocked`（999個基準）・`canPromoteToNextRank`・`getNextPhaseConfig`・`getItemProfitInfo`（粗利額・利益率・特徴タグ）を追加・更新する。

### ✓ Step 3: アクションと営業シミュレーションの改修
市場の日次在庫消費と日次回復、2段階自動仕入れ、8段階昇格、およびアイテム固有の回転係数を用いた販売シミュレーションが動作する。

- `src/engine/actions.ts` の `buyItem` を市場仕入れ（日次在庫チェック・消費）と図鑑卸発注（`wholesalePrice`・市場在庫非消費）に分岐対応させ、`toggleMorningAuto`・`toggleRealtimeAuto`・`promoteRank`（Phase 2〜7の汎用昇格）・`tryMorningAutoOrderSlot`・`tryRealtimeAutoOrderSlot` を実装する。
- `src/engine/simulation.ts` の `startBusinessDay` で朝イチ自動仕入れ（10:00に1回、在庫20個未満なら20個まで補充・ログ記録）を実行する。
- `src/engine/simulation.ts` の `processCustomer` で棚選択重みを `genreTurnover * item.turnoverRate` に、購入確率への `turnoverRate` 影響をマイルド（例：`0.7 + 0.3 * item.turnoverRate` のクランプ）に調整し、販売後に `tryRealtimeAutoOrderSlot` を実行する。
- `src/engine/simulation.ts` の `finishBusinessDay` で翌日の `marketStock` を現在ランクの上限値へ全回復させる。

### ✓ Step 4: UIコンポーネント・モーダル・イベント委譲の改修
ヘッダーのコンパクト化＆昇格モーダル、市場の日次在庫ゲージ＆タグ、2連トグル、図鑑の4価格比較がすべて操作可能になる。

- `src/ui/renderHeader.ts` の目標エリアを `[RANK G] 次(F)まで 68%` 形式のコンパクトボタンに改修し、タップで昇格モーダルを開く導線を設ける。
- `src/ui/modals.ts` に `openRankDialog` を追加し、必要累計売上・必要図鑑数・審査費支払い（または借金返済・ルート買収）ボタン・次ランクで増える市場在庫枠を集約する。
- `src/ui/renderLeft.ts` の市場行に日次在庫ゲージ（`在庫 12/16` / `SOLD OUT`）・粗利/利益率・特徴タグ（`高回転`・`高利益` 等）を追加し、解禁ヒントを新ランク（ランクC）へ更新する。
- `src/ui/renderCenter.ts` の棚行・図鑑カードに `朝補充`（100個解放）・`随時補充`（999個解放）の2連トグルを追加し、図鑑カードに `卸 / 市場 / 自動 / 売値` の4価格比較表示を組み込む。
- `src/main.ts` に新アクション（`open-rank-modal`・`promote`・`toggle-auto-morning`・`toggle-auto-realtime`・`buy-wholesale`）のイベント委譲を接続する。

### ✓ Step 5: モバイル対応スタイル調整とテスト検証
スマホ（1カラム・下部固定ドック）での視認性と操作性を維持しつつ、全テストがパスする。

- `src/styles/components.css` と `src/styles/layout.css` に、コンパクト目標ボタン・市場在庫ミニバー・利幅/回転タグ・2連トグル・図鑑4価格グリッドのスタイルを追加し、幅1000px以下の1カラム＆下部ドックレイアウトが崩れないことを確認する。
- `tests/engine.test.ts` を9段階フェーズ・価格序列不変条件（全48種）・市場日次在庫消費＆回復・朝/随時2段階自動仕入れ・旧v3セーブマイグレーションの検証ケースで更新・拡充し、`npm test` と `npm run build` で検証する。