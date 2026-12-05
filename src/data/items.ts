/**
 * 全アイテム定義。
 * 配列インデックスに依存せず、明示的な文字列IDとプロパティで管理する。
 * アイテム追加時はこの配列にオブジェクトを追加し、対応するアイコンファイルを
 * public/assets/icons/items/<icon>.svg (または任意の画像) に配置するだけで反映される。
 */

import type { GenreId, ItemDef, ItemRoute, PhaseNumber } from '../types.ts';
import { RECYCLING_CONFIG, SUPPLY_CONFIG } from '../config/balance.ts';

interface ItemInput {
  id: string;
  genre: GenreId;
  route: ItemRoute;
  name: string;
  icon?: string;
  buyPrice?: number;
  wholesalePrice?: number;
  autoBuyPrice?: number;
  sellPrice: number;
  turnoverRate?: number;
  unlockPhase?: PhaseNumber;
  isMutation?: boolean;
  rebuild?: {
    to: string;
    unlockSold: number;
    difficulty?: number;
    mutation?: {
      itemId: string;
      baseRate: number;
    } | null;
  } | null;
}

const DEFAULT_REBUILD_DIFFICULTY: Readonly<Record<string, Readonly<Record<string, number>>>> =
  Object.freeze({
    r1: Object.freeze({ base: 2, mid: 3 }),
    g: Object.freeze({ by1: 1, by2: 1, mid: 2, final: 3 }),
    sp: Object.freeze({ base: 2, step1: 3, step2: 4 }),
    e1: Object.freeze({ base: 2, mid: 3 }),
    f: Object.freeze({ base1: 2, base2: 2, mid: 3 }),
    d1: Object.freeze({ base: 2, mid: 3 }),
    d2: Object.freeze({ base: 3, mid: 4 }),
    e2: Object.freeze({ base: 3, mid: 4 }),
    r2: Object.freeze({ base: 4 }),
  });

function resolveDefaultRebuildDifficulty(id: string, route: ItemRoute): number {
  const [, group, stage] = id.split('_');
  const resolved = DEFAULT_REBUILD_DIFFICULTY[group]?.[stage];
  if (resolved !== undefined) {
    return resolved;
  }
  return route === 'special' ? 3 : route === 'r2' ? 4 : 2;
}

function createItem(def: ItemInput): ItemDef {
  const isMutation = Boolean(def.isMutation);
  const [, group] = def.id.split('_');
  const source: ItemDef['source'] = isMutation
    ? 'mutation'
    : (group === 'e1' || group === 'e2') && def.id.endsWith('_base')
      ? 'trader'
      : group === 'f' && (def.id.endsWith('_base1') || def.id.endsWith('_base2'))
        ? 'salvage'
        : group === 'g' && (def.id.endsWith('_by1') || def.id.endsWith('_by2'))
          ? 'byproduct'
          : def.buyPrice && def.buyPrice > 0
            ? 'shop'
            : 'rebuild';
  const shopId: ItemDef['shopId'] =
    source !== 'shop'
      ? null
      : group === 'r2'
        ? 'deepSpace'
        : group === 'd1' || group === 'd2'
          ? def.genre === 'food' || def.genre === 'med'
            ? 'bio'
            : 'defense'
          : 'junk';
  const buyPrice = def.buyPrice ?? 0;
  const wholesalePrice = def.wholesalePrice ?? 0;
  const autoBuyPrice =
    source === 'trader' || source === 'salvage'
      ? 0
      : (def.autoBuyPrice ??
        (buyPrice > 0
          ? Math.round(buyPrice + (def.sellPrice - buyPrice) * SUPPLY_CONFIG.autoBuyMarketMarginFeeRate)
          : wholesalePrice > 0
            ? Math.round(
                wholesalePrice + (def.sellPrice - wholesalePrice) * SUPPLY_CONFIG.autoBuyWholesaleMarginFeeRate
              )
            : 0));
  return Object.freeze({
    id: def.id,
    genre: def.genre,
    route: def.route,
    source,
    shopId,
    name: def.name,
    icon: def.icon ?? def.id,
    buyPrice,
    wholesalePrice,
    autoBuyPrice,
    sellPrice: def.sellPrice,
    turnoverRate: def.turnoverRate ?? 1.0,
    unlockPhase: def.unlockPhase ?? UNLOCK_PHASE_BY_GROUP[group] ?? 1,
    isMutation,
    rebuild: def.rebuild
      ? Object.freeze({
          to: def.rebuild.to,
          unlockSold: def.rebuild.unlockSold,
          difficulty: def.rebuild.difficulty ?? resolveDefaultRebuildDifficulty(def.id, def.route),
          mutation: def.rebuild.mutation
            ? Object.freeze({
                itemId: def.rebuild.mutation.itemId,
                baseRate: def.rebuild.mutation.baseRate,
              })
            : null,
        })
      : null,
  });
}

type CatalogItemInput = Omit<ItemInput, 'genre' | 'route' | 'unlockPhase'>;

const UNLOCK_PHASE_BY_GROUP: Readonly<Record<string, PhaseNumber>> = Object.freeze({
  r1: 1,
  r2: 6,
  sp: 2,
  d1: 4,
  d2: 4,
  e1: 2,
  e2: 5,
  f: 3,
  g: 1,
});

function createCatalogItem(genre: GenreId, def: CatalogItemInput): ItemDef {
  const [, group] = def.id.split('_');
  const unlockPhase =
    (group === 'd1' || group === 'd2') && (genre === 'arm' || genre === 'gad')
      ? 5
      : UNLOCK_PHASE_BY_GROUP[group] ?? 1;
  const route: ItemRoute =
    group === 'r2'
      ? 'r2'
      : group === 'sp'
        ? 'special'
        : group === 'd1' || group === 'd2'
          ? 'shopMid'
          : 'r1';
  return createItem({
    ...def,
    genre,
    route,
    unlockPhase,
  });
}

export const ITEMS: readonly ItemDef[] = Object.freeze([
  // =========================================================================
  // 食品 (food)
  // =========================================================================
  // 系統A: ランク1ルート (Phase 1〜)
  createItem({
    id: 'food_r1_base',
    genre: 'food',
    route: 'r1',
    name: '圧縮栄養ブロック',
    wholesalePrice: 23,
    buyPrice: 30,
    sellPrice: 36,
    turnoverRate: 1.35,
    unlockPhase: 1,
    rebuild: { to: 'food_r1_mid', unlockSold: 15 },
  }),
  createItem({
    id: 'food_r1_mid',
    genre: 'food',
    route: 'r1',
    name: '合成ステーキ',
    wholesalePrice: 75,
    sellPrice: 120,
    turnoverRate: 1.05,
    rebuild: {
      to: 'food_r1_final',
      unlockSold: 25,
      mutation: { itemId: 'food_r1_mut', baseRate: 0.2 },
    },
  }),
  createItem({
    id: 'food_r1_final',
    genre: 'food',
    route: 'r1',
    name: '銀河ロイヤルコース',
    wholesalePrice: 190,
    sellPrice: 360,
    turnoverRate: 0.95,
  }),
  createItem({
    id: 'food_r1_mut',
    genre: 'food',
    route: 'r1',
    name: '黄金の宇宙トリュフ',
    wholesalePrice: 440,
    sellPrice: 800,
    turnoverRate: 1.05,
    isMutation: true,
  }),
  // 系統B: ランク2ルート (Phase 6〜 / ランクC)
  createItem({
    id: 'food_r2_base',
    genre: 'food',
    route: 'r2',
    name: '凍結星雲キャビア',
    wholesalePrice: 1125,
    buyPrice: 1500,
    sellPrice: 2200,
    turnoverRate: 0.9,
    unlockPhase: 6,
    rebuild: {
      to: 'food_r2_final',
      unlockSold: 15,
      mutation: { itemId: 'food_r2_mut', baseRate: 0.2 },
    },
  }),
  createItem({
    id: 'food_r2_final',
    genre: 'food',
    route: 'r2',
    name: '皇帝の晩餐セット',
    wholesalePrice: 4900,
    sellPrice: 9000,
    turnoverRate: 0.82,
  }),
  createItem({
    id: 'food_r2_mut',
    genre: 'food',
    route: 'r2',
    name: '不滅の果実',
    wholesalePrice: 10500,
    sellPrice: 19000,
    turnoverRate: 0.9,
    isMutation: true,
  }),
  // 系統C: 特殊規格4段階ルート (Phase 2〜 / ランクG)
  createItem({
    id: 'food_sp_base',
    genre: 'food',
    route: 'special',
    name: '異星植物の乾燥種子',
    wholesalePrice: 335,
    buyPrice: 445,
    sellPrice: 600,
    turnoverRate: 1.05,
    unlockPhase: 2,
    rebuild: { to: 'food_sp_step1', unlockSold: 15 },
  }),
  createItem({
    id: 'food_sp_step1',
    genre: 'food',
    route: 'special',
    name: '発光キノコの培養パック',
    wholesalePrice: 800,
    sellPrice: 1400,
    turnoverRate: 1.0,
    rebuild: { to: 'food_sp_step2', unlockSold: 25 },
  }),
  createItem({
    id: 'food_sp_step2',
    genre: 'food',
    route: 'special',
    name: '星雲熟成チーズ',
    wholesalePrice: 1850,
    sellPrice: 3400,
    turnoverRate: 0.95,
    rebuild: {
      to: 'food_sp_final',
      unlockSold: 35,
      mutation: { itemId: 'food_sp_mut', baseRate: 0.18 },
    },
  }),
  createItem({
    id: 'food_sp_final',
    genre: 'food',
    route: 'special',
    name: '銀河宮廷の晩餐コース',
    wholesalePrice: 4600,
    sellPrice: 8500,
    turnoverRate: 0.82,
  }),
  createItem({
    id: 'food_sp_mut',
    genre: 'food',
    route: 'special',
    name: '銀河の雫',
    wholesalePrice: 8800,
    sellPrice: 16000,
    turnoverRate: 0.9,
    isMutation: true,
  }),

  // =========================================================================
  // 薬品 (med)
  // =========================================================================
  createItem({
    id: 'med_r1_base',
    genre: 'med',
    route: 'r1',
    name: '期限切れアンプル',
    wholesalePrice: 38,
    buyPrice: 50,
    sellPrice: 60,
    turnoverRate: 1.1,
    unlockPhase: 1,
    rebuild: { to: 'med_r1_mid', unlockSold: 15 },
  }),
  createItem({
    id: 'med_r1_mid',
    genre: 'med',
    route: 'r1',
    name: 'ナノ回復スプレー',
    wholesalePrice: 110,
    sellPrice: 180,
    turnoverRate: 1.0,
    rebuild: {
      to: 'med_r1_final',
      unlockSold: 25,
      mutation: { itemId: 'med_r1_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'med_r1_final',
    genre: 'med',
    route: 'r1',
    name: '万能再生エリクサー',
    wholesalePrice: 290,
    sellPrice: 540,
    turnoverRate: 0.92,
  }),
  createItem({
    id: 'med_r1_mut',
    genre: 'med',
    route: 'r1',
    name: '不老の遺伝子血清',
    wholesalePrice: 720,
    sellPrice: 1300,
    turnoverRate: 0.95,
    isMutation: true,
  }),
  createItem({
    id: 'med_r2_base',
    genre: 'med',
    route: 'r2',
    name: '未解析の異星細胞',
    wholesalePrice: 1650,
    buyPrice: 2200,
    sellPrice: 3200,
    turnoverRate: 0.85,
    unlockPhase: 6,
    rebuild: {
      to: 'med_r2_final',
      unlockSold: 15,
      mutation: { itemId: 'med_r2_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'med_r2_final',
    genre: 'med',
    route: 'r2',
    name: '超再生ナノマシン',
    wholesalePrice: 6300,
    sellPrice: 11500,
    turnoverRate: 0.76,
  }),
  createItem({
    id: 'med_r2_mut',
    genre: 'med',
    route: 'r2',
    name: '魂の結晶カプセル',
    wholesalePrice: 13200,
    sellPrice: 24000,
    turnoverRate: 0.82,
    isMutation: true,
  }),
  createItem({
    id: 'med_sp_base',
    genre: 'med',
    route: 'special',
    name: '劣化した医療ナノ繊維',
    wholesalePrice: 390,
    buyPrice: 520,
    sellPrice: 700,
    turnoverRate: 1.0,
    unlockPhase: 2,
    rebuild: { to: 'med_sp_step1', unlockSold: 15 },
  }),
  createItem({
    id: 'med_sp_step1',
    genre: 'med',
    route: 'special',
    name: '自己増殖型止血ゲル',
    wholesalePrice: 950,
    sellPrice: 1650,
    turnoverRate: 0.95,
    rebuild: { to: 'med_sp_step2', unlockSold: 25 },
  }),
  createItem({
    id: 'med_sp_step2',
    genre: 'med',
    route: 'special',
    name: '人工臓器培養ユニット',
    wholesalePrice: 2200,
    sellPrice: 4000,
    turnoverRate: 0.9,
    rebuild: {
      to: 'med_sp_final',
      unlockSold: 35,
      mutation: { itemId: 'med_sp_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'med_sp_final',
    genre: 'med',
    route: 'special',
    name: '完全再生医療ポッド',
    wholesalePrice: 5400,
    sellPrice: 9800,
    turnoverRate: 0.78,
  }),
  createItem({
    id: 'med_sp_mut',
    genre: 'med',
    route: 'special',
    name: '時間逆行型細胞液',
    wholesalePrice: 10200,
    sellPrice: 18500,
    turnoverRate: 0.85,
    isMutation: true,
  }),

  // =========================================================================
  // 武具 (arm)
  // =========================================================================
  createItem({
    id: 'arm_r1_base',
    genre: 'arm',
    route: 'r1',
    name: '錆びたエネルギーセル',
    wholesalePrice: 60,
    buyPrice: 80,
    sellPrice: 95,
    turnoverRate: 0.9,
    unlockPhase: 1,
    rebuild: { to: 'arm_r1_mid', unlockSold: 15 },
  }),
  createItem({
    id: 'arm_r1_mid',
    genre: 'arm',
    route: 'r1',
    name: 'プラズマカッター',
    wholesalePrice: 170,
    sellPrice: 280,
    turnoverRate: 0.95,
    rebuild: {
      to: 'arm_r1_final',
      unlockSold: 25,
      mutation: { itemId: 'arm_r1_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'arm_r1_final',
    genre: 'arm',
    route: 'r1',
    name: '量子フォースブレード',
    wholesalePrice: 460,
    sellPrice: 850,
    turnoverRate: 0.85,
  }),
  createItem({
    id: 'arm_r1_mut',
    genre: 'arm',
    route: 'r1',
    name: '古代の軌道投射装置',
    wholesalePrice: 1200,
    sellPrice: 2200,
    turnoverRate: 0.88,
    isMutation: true,
  }),
  createItem({
    id: 'arm_r2_base',
    genre: 'arm',
    route: 'r2',
    name: '古代機構の動力コア',
    wholesalePrice: 2250,
    buyPrice: 3000,
    sellPrice: 4400,
    turnoverRate: 0.82,
    unlockPhase: 6,
    rebuild: {
      to: 'arm_r2_final',
      unlockSold: 15,
      mutation: { itemId: 'arm_r2_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'arm_r2_final',
    genre: 'arm',
    route: 'r2',
    name: '重力バリア発生器',
    wholesalePrice: 7900,
    sellPrice: 14500,
    turnoverRate: 0.7,
  }),
  createItem({
    id: 'arm_r2_mut',
    genre: 'arm',
    route: 'r2',
    name: '護衛型自律ドローン',
    wholesalePrice: 16500,
    sellPrice: 30000,
    turnoverRate: 0.75,
    isMutation: true,
  }),
  createItem({
    id: 'arm_sp_base',
    genre: 'arm',
    route: 'special',
    name: '破損した高出力コイル基部',
    wholesalePrice: 475,
    buyPrice: 630,
    sellPrice: 850,
    turnoverRate: 0.95,
    unlockPhase: 2,
    rebuild: { to: 'arm_sp_step1', unlockSold: 15 },
  }),
  createItem({
    id: 'arm_sp_step1',
    genre: 'arm',
    route: 'special',
    name: '高密度プラズマ投射機',
    wholesalePrice: 1150,
    sellPrice: 2000,
    turnoverRate: 0.9,
    rebuild: { to: 'arm_sp_step2', unlockSold: 25 },
  }),
  createItem({
    id: 'arm_sp_step2',
    genre: 'arm',
    route: 'special',
    name: '位相転移型重装甲',
    wholesalePrice: 2650,
    sellPrice: 4800,
    turnoverRate: 0.85,
    rebuild: {
      to: 'arm_sp_final',
      unlockSold: 35,
      mutation: { itemId: 'arm_sp_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'arm_sp_final',
    genre: 'arm',
    route: 'special',
    name: '恒星要塞級防衛システム',
    wholesalePrice: 6500,
    sellPrice: 11800,
    turnoverRate: 0.74,
  }),
  createItem({
    id: 'arm_sp_mut',
    genre: 'arm',
    route: 'special',
    name: '次元位相フィールド装具',
    wholesalePrice: 12200,
    sellPrice: 22000,
    turnoverRate: 0.8,
    isMutation: true,
  }),

  // =========================================================================
  // 機器 (gad)
  // =========================================================================
  createItem({
    id: 'gad_r1_base',
    genre: 'gad',
    route: 'r1',
    name: '壊れた旧型端末',
    wholesalePrice: 30,
    buyPrice: 40,
    sellPrice: 48,
    turnoverRate: 1.2,
    unlockPhase: 1,
    rebuild: { to: 'gad_r1_mid', unlockSold: 15 },
  }),
  createItem({
    id: 'gad_r1_mid',
    genre: 'gad',
    route: 'r1',
    name: 'リアルタイム翻訳機',
    wholesalePrice: 95,
    sellPrice: 150,
    turnoverRate: 1.05,
    rebuild: {
      to: 'gad_r1_final',
      unlockSold: 25,
      mutation: { itemId: 'gad_r1_mut', baseRate: 0.2 },
    },
  }),
  createItem({
    id: 'gad_r1_final',
    genre: 'gad',
    route: 'r1',
    name: '家庭用AI執事',
    wholesalePrice: 240,
    sellPrice: 450,
    turnoverRate: 0.98,
  }),
  createItem({
    id: 'gad_r1_mut',
    genre: 'gad',
    route: 'r1',
    name: 'ホログラム歌姫ユニット',
    wholesalePrice: 580,
    sellPrice: 1050,
    turnoverRate: 1.15,
    isMutation: true,
  }),
  createItem({
    id: 'gad_r2_base',
    genre: 'gad',
    route: 'r2',
    name: '量子演算チップ',
    wholesalePrice: 1350,
    buyPrice: 1800,
    sellPrice: 2600,
    turnoverRate: 0.9,
    unlockPhase: 6,
    rebuild: {
      to: 'gad_r2_final',
      unlockSold: 15,
      mutation: { itemId: 'gad_r2_mut', baseRate: 0.2 },
    },
  }),
  createItem({
    id: 'gad_r2_final',
    genre: 'gad',
    route: 'r2',
    name: '個人用ワープ通信機',
    wholesalePrice: 5600,
    sellPrice: 10200,
    turnoverRate: 0.8,
  }),
  createItem({
    id: 'gad_r2_mut',
    genre: 'gad',
    route: 'r2',
    name: 'ポケット次元倉庫',
    wholesalePrice: 11800,
    sellPrice: 21500,
    turnoverRate: 0.9,
    isMutation: true,
  }),
  createItem({
    id: 'gad_sp_base',
    genre: 'gad',
    route: 'special',
    name: '故障した量子測定器',
    wholesalePrice: 360,
    buyPrice: 480,
    sellPrice: 650,
    turnoverRate: 1.05,
    unlockPhase: 2,
    rebuild: { to: 'gad_sp_step1', unlockSold: 15 },
  }),
  createItem({
    id: 'gad_sp_step1',
    genre: 'gad',
    route: 'special',
    name: '高精度探査ビーコン',
    wholesalePrice: 880,
    sellPrice: 1550,
    turnoverRate: 1.0,
    rebuild: { to: 'gad_sp_step2', unlockSold: 25 },
  }),
  createItem({
    id: 'gad_sp_step2',
    genre: 'gad',
    route: 'special',
    name: '並行世界観測端末',
    wholesalePrice: 2050,
    sellPrice: 3700,
    turnoverRate: 0.95,
    rebuild: {
      to: 'gad_sp_final',
      unlockSold: 35,
      mutation: { itemId: 'gad_sp_mut', baseRate: 0.18 },
    },
  }),
  createItem({
    id: 'gad_sp_final',
    genre: 'gad',
    route: 'special',
    name: '因果律演算コンピュータ',
    wholesalePrice: 5000,
    sellPrice: 9000,
    turnoverRate: 0.82,
  }),
  createItem({
    id: 'gad_sp_mut',
    genre: 'gad',
    route: 'special',
    name: '無限分岐型ホログラム端末',
    wholesalePrice: 9500,
    sellPrice: 17000,
    turnoverRate: 0.88,
    isMutation: true,
  }),
  createCatalogItem('food', {
    id: 'food_d1_base',
    name: '培養クロレラ原液',
    buyPrice: 308,
    wholesalePrice: 230,
    sellPrice: 400,
    turnoverRate: 1.65,
    rebuild: { to: 'food_d1_mid', unlockSold: 10 },
  }),
  createCatalogItem('food', {
    id: 'food_d1_mid',
    name: '合成プロテインバー',
    wholesalePrice: 600,
    sellPrice: 1000,
    turnoverRate: 1.6,
    rebuild: { to: 'food_d1_final', unlockSold: 20 },
  }),
  createCatalogItem('food', {
    id: 'food_d1_final',
    name: '完全栄養ゼリー飲料',
    wholesalePrice: 1440,
    sellPrice: 2400,
    turnoverRate: 1.55,
  }),
  createCatalogItem('food', {
    id: 'food_d2_base',
    name: '未発酵の星間酵母',
    buyPrice: 908,
    wholesalePrice: 680,
    sellPrice: 1180,
    turnoverRate: 1.0,
    rebuild: { to: 'food_d2_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_d2_mid',
    name: '深宇宙クラフト麦酒',
    wholesalePrice: 1750,
    sellPrice: 3200,
    turnoverRate: 0.95,
    rebuild: { to: 'food_d2_final', unlockSold: 25 },
  }),
  createCatalogItem('food', {
    id: 'food_d2_final',
    name: '千年熟成アンブロシア',
    wholesalePrice: 4500,
    sellPrice: 8200,
    turnoverRate: 0.75,
  }),
  createCatalogItem('food', {
    id: 'food_e1_base',
    name: '隕石クレーターの岩塩',
    buyPrice: 630,
    wholesalePrice: 475,
    sellPrice: 880,
    turnoverRate: 1.05,
    rebuild: { to: 'food_e1_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_e1_mid',
    name: '真空乾燥ドラゴンミート',
    wholesalePrice: 1300,
    sellPrice: 2350,
    turnoverRate: 0.95,
    rebuild: { to: 'food_e1_final', unlockSold: 25 },
  }),
  createCatalogItem('food', {
    id: 'food_e1_final',
    name: '銀河貴族の燻製フルコース',
    wholesalePrice: 3200,
    sellPrice: 5900,
    turnoverRate: 0.85,
  }),
  createCatalogItem('food', {
    id: 'food_e2_base',
    name: '星屑ハーブの茶葉',
    buyPrice: 2320,
    wholesalePrice: 1740,
    sellPrice: 3250,
    turnoverRate: 0.95,
    rebuild: { to: 'food_e2_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_e2_mid',
    name: '精神安定アロマ茶',
    wholesalePrice: 4600,
    sellPrice: 8400,
    turnoverRate: 0.9,
    rebuild: { to: 'food_e2_final', unlockSold: 25 },
  }),
  createCatalogItem('food', {
    id: 'food_e2_final',
    name: '星詠みの霊薬ティー',
    wholesalePrice: 11000,
    sellPrice: 19500,
    turnoverRate: 0.72,
  }),
  createCatalogItem('food', {
    id: 'food_f_base1',
    name: '漂流冷凍ポッドの保存食',
    wholesalePrice: 180,
    sellPrice: 350,
    turnoverRate: 1.1,
    rebuild: { to: 'food_f_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_f_base2',
    name: '古代農園の休眠胞子',
    wholesalePrice: 350,
    sellPrice: 680,
    turnoverRate: 1.0,
    rebuild: { to: 'food_f_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_f_mid',
    name: '復刻オールドアース料理',
    wholesalePrice: 1100,
    sellPrice: 2050,
    turnoverRate: 0.95,
    rebuild: { to: 'food_f_final', unlockSold: 25 },
  }),
  createCatalogItem('food', {
    id: 'food_f_final',
    name: '失われた王朝の祝宴膳',
    wholesalePrice: 3600,
    sellPrice: 6700,
    turnoverRate: 0.85,
  }),
  createCatalogItem('food', {
    id: 'food_f_mut',
    name: '始原の生命スープ',
    wholesalePrice: 7600,
    sellPrice: 13800,
    turnoverRate: 0.9,
    isMutation: true,
  }),
  createCatalogItem('food', {
    id: 'food_g_by1',
    name: '焦げた栄養カス',
    wholesalePrice: 18,
    sellPrice: 36,
    turnoverRate: 1.2,
    rebuild: { to: 'food_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_g_by2',
    name: '濃縮フレーバー結晶',
    wholesalePrice: 45,
    sellPrice: 90,
    turnoverRate: 1.15,
    rebuild: { to: 'food_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_g_mid',
    name: '再生コンソメキューブ',
    wholesalePrice: 220,
    sellPrice: 410,
    turnoverRate: 1.1,
    rebuild: { to: 'food_g_final', unlockSold: 25 },
  }),
  createCatalogItem('food', {
    id: 'food_g_final',
    name: '特製スパイスミックス',
    wholesalePrice: 850,
    sellPrice: 1600,
    turnoverRate: 1.0,
    rebuild: { to: 'food_g_mut', unlockSold: RECYCLING_CONFIG.gMutationUnlockSold },
  }),
  createCatalogItem('food', {
    id: 'food_g_mut',
    name: '禁断の黄金蜜',
    wholesalePrice: 2300,
    sellPrice: 4200,
    turnoverRate: 1.6,
    isMutation: true,
  }),
  createCatalogItem('med', {
    id: 'med_d1_base',
    name: '使い捨て消毒パック',
    buyPrice: 400,
    wholesalePrice: 300,
    sellPrice: 520,
    turnoverRate: 1.5,
    rebuild: { to: 'med_d1_mid', unlockSold: 10 },
  }),
  createCatalogItem('med', {
    id: 'med_d1_mid',
    name: '即時凝固バンデージ',
    wholesalePrice: 760,
    sellPrice: 1300,
    turnoverRate: 1.45,
    rebuild: { to: 'med_d1_final', unlockSold: 20 },
  }),
  createCatalogItem('med', {
    id: 'med_d1_final',
    name: '携帯型救急キット',
    wholesalePrice: 1730,
    sellPrice: 3000,
    turnoverRate: 1.4,
  }),
  createCatalogItem('med', {
    id: 'med_d2_base',
    name: '神経鎮静ベース剤',
    buyPrice: 1150,
    wholesalePrice: 860,
    sellPrice: 1500,
    turnoverRate: 0.95,
    rebuild: { to: 'med_d2_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_d2_mid',
    name: '思考加速ブースター',
    wholesalePrice: 2100,
    sellPrice: 3900,
    turnoverRate: 0.9,
    rebuild: { to: 'med_d2_final', unlockSold: 25 },
  }),
  createCatalogItem('med', {
    id: 'med_d2_final',
    name: 'ニューロリンク最適化薬',
    wholesalePrice: 5200,
    sellPrice: 9500,
    turnoverRate: 0.72,
  }),
  createCatalogItem('med', {
    id: 'med_e1_base',
    name: '発光苔の抽出エキス',
    buyPrice: 770,
    wholesalePrice: 580,
    sellPrice: 1080,
    turnoverRate: 1.0,
    rebuild: { to: 'med_e1_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_e1_mid',
    name: '深層治癒軟膏',
    wholesalePrice: 1550,
    sellPrice: 2800,
    turnoverRate: 0.95,
    rebuild: { to: 'med_e1_final', unlockSold: 25 },
  }),
  createCatalogItem('med', {
    id: 'med_e1_final',
    name: '奇跡の再生バーム',
    wholesalePrice: 3800,
    sellPrice: 7000,
    turnoverRate: 0.85,
  }),
  createCatalogItem('med', {
    id: 'med_e2_base',
    name: '凍結保存された共生菌',
    buyPrice: 2860,
    wholesalePrice: 2145,
    sellPrice: 4000,
    turnoverRate: 0.9,
    rebuild: { to: 'med_e2_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_e2_mid',
    name: '適応型免疫カプセル',
    wholesalePrice: 5600,
    sellPrice: 10200,
    turnoverRate: 0.85,
    rebuild: { to: 'med_e2_final', unlockSold: 25 },
  }),
  createCatalogItem('med', {
    id: 'med_e2_final',
    name: '不死鳥の再生血清',
    wholesalePrice: 13200,
    sellPrice: 23500,
    turnoverRate: 0.7,
  }),
  createCatalogItem('med', {
    id: 'med_f_base1',
    name: '破損したバイタルセンサー',
    wholesalePrice: 240,
    sellPrice: 460,
    turnoverRate: 1.05,
    rebuild: { to: 'med_f_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_f_base2',
    name: '未開封の試作ワクチン',
    wholesalePrice: 450,
    sellPrice: 860,
    turnoverRate: 0.95,
    rebuild: { to: 'med_f_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_f_mid',
    name: '自動診断薬品ウォッチ',
    wholesalePrice: 1400,
    sellPrice: 2600,
    turnoverRate: 0.9,
    rebuild: { to: 'med_f_final', unlockSold: 25 },
  }),
  createCatalogItem('med', {
    id: 'med_f_final',
    name: '自律型ケアユニット',
    wholesalePrice: 4400,
    sellPrice: 8100,
    turnoverRate: 0.82,
  }),
  createCatalogItem('med', {
    id: 'med_f_mut',
    name: '神域の治癒フィールド発生器',
    wholesalePrice: 9200,
    sellPrice: 16800,
    turnoverRate: 0.85,
    isMutation: true,
  }),
  createCatalogItem('med', {
    id: 'med_g_by1',
    name: '使用済み培養培地',
    wholesalePrice: 25,
    sellPrice: 50,
    turnoverRate: 1.1,
    rebuild: { to: 'med_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_g_by2',
    name: '微量の活性酵素',
    wholesalePrice: 60,
    sellPrice: 118,
    turnoverRate: 1.05,
    rebuild: { to: 'med_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_g_mid',
    name: 'リサイクル栄養点滴',
    wholesalePrice: 290,
    sellPrice: 540,
    turnoverRate: 1.0,
    rebuild: { to: 'med_g_final', unlockSold: 25 },
  }),
  createCatalogItem('med', {
    id: 'med_g_final',
    name: '濃縮バイタルアンプル',
    wholesalePrice: 1100,
    sellPrice: 2050,
    turnoverRate: 0.95,
    rebuild: { to: 'med_g_mut', unlockSold: RECYCLING_CONFIG.gMutationUnlockSold },
  }),
  createCatalogItem('med', {
    id: 'med_g_mut',
    name: '変異促進カタリスト',
    wholesalePrice: 4200,
    sellPrice: 7800,
    turnoverRate: 1.0,
    isMutation: true,
  }),
  createCatalogItem('arm', {
    id: 'arm_d1_base',
    name: '軍用徹甲弾薬筒',
    buyPrice: 655,
    wholesalePrice: 490,
    sellPrice: 850,
    turnoverRate: 1.35,
    rebuild: { to: 'arm_d1_mid', unlockSold: 10 },
  }),
  createCatalogItem('arm', {
    id: 'arm_d1_mid',
    name: '高初速パルスツール',
    wholesalePrice: 1240,
    sellPrice: 2200,
    turnoverRate: 1.3,
    rebuild: { to: 'arm_d1_final', unlockSold: 20 },
  }),
  createCatalogItem('arm', {
    id: 'arm_d1_final',
    name: '電磁加速ビーコン投射器',
    wholesalePrice: 2920,
    sellPrice: 5200,
    turnoverRate: 1.25,
  }),
  createCatalogItem('arm', {
    id: 'arm_d2_base',
    name: '軍用偏向コイル',
    buyPrice: 1920,
    wholesalePrice: 1440,
    sellPrice: 2500,
    turnoverRate: 0.9,
    rebuild: { to: 'arm_d2_mid', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_d2_mid',
    name: '個人用エネルギーシールド',
    wholesalePrice: 3600,
    sellPrice: 6600,
    turnoverRate: 0.85,
    rebuild: { to: 'arm_d2_final', unlockSold: 25 },
  }),
  createCatalogItem('arm', {
    id: 'arm_d2_final',
    name: '戦艦級フェイズ障壁コア',
    wholesalePrice: 8270,
    sellPrice: 15200,
    turnoverRate: 0.68,
  }),
  createCatalogItem('arm', {
    id: 'arm_e1_base',
    name: '高硬度メテオライト鉱石',
    buyPrice: 815,
    wholesalePrice: 610,
    sellPrice: 1140,
    turnoverRate: 0.95,
    rebuild: { to: 'arm_e1_mid', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_e1_mid',
    name: '隕鉄の振動ブレード',
    wholesalePrice: 1750,
    sellPrice: 3200,
    turnoverRate: 0.88,
    rebuild: { to: 'arm_e1_final', unlockSold: 25 },
  }),
  createCatalogItem('arm', {
    id: 'arm_e1_final',
    name: '星輝のフォースブレード',
    wholesalePrice: 4400,
    sellPrice: 8100,
    turnoverRate: 0.8,
  }),
  createCatalogItem('arm', {
    id: 'arm_e2_base',
    name: '封印された高密度エネルギーセル',
    buyPrice: 3400,
    wholesalePrice: 2550,
    sellPrice: 4750,
    turnoverRate: 0.85,
    rebuild: { to: 'arm_e2_mid', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_e2_mid',
    name: 'マイクロ重力収束カプセル',
    wholesalePrice: 6800,
    sellPrice: 12400,
    turnoverRate: 0.8,
    rebuild: { to: 'arm_e2_final', unlockSold: 25 },
  }),
  createCatalogItem('arm', {
    id: 'arm_e2_final',
    name: '特異点フィールド投射機',
    wholesalePrice: 16000,
    sellPrice: 28500,
    turnoverRate: 0.68,
  }),
  createCatalogItem('arm', {
    id: 'arm_f_base1',
    name: '大破した防衛タレット基部',
    wholesalePrice: 280,
    sellPrice: 540,
    turnoverRate: 0.95,
    rebuild: { to: 'arm_f_mid', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_f_base2',
    name: '未解読の照準AI基板',
    wholesalePrice: 520,
    sellPrice: 980,
    turnoverRate: 0.9,
    rebuild: { to: 'arm_f_mid', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_f_mid',
    name: '自動迎撃セントリー機',
    wholesalePrice: 1650,
    sellPrice: 3000,
    turnoverRate: 0.85,
    rebuild: { to: 'arm_f_final', unlockSold: 25 },
  }),
  createCatalogItem('arm', {
    id: 'arm_f_final',
    name: '軌道防衛スキャンタレット',
    wholesalePrice: 5200,
    sellPrice: 9600,
    turnoverRate: 0.78,
  }),
  createCatalogItem('arm', {
    id: 'arm_f_mut',
    name: '古代文明の防壁衛星コア',
    wholesalePrice: 11000,
    sellPrice: 20000,
    turnoverRate: 0.8,
    isMutation: true,
  }),
  createCatalogItem('arm', {
    id: 'arm_g_by1',
    name: '金属スクラップ片',
    wholesalePrice: 30,
    sellPrice: 58,
    turnoverRate: 1.1,
    rebuild: { to: 'arm_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_g_by2',
    name: '残留プラズマ滓',
    wholesalePrice: 75,
    sellPrice: 145,
    turnoverRate: 1.0,
    rebuild: { to: 'arm_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_g_mid',
    name: '再生ジャンクツール',
    wholesalePrice: 360,
    sellPrice: 660,
    turnoverRate: 0.95,
    rebuild: { to: 'arm_g_final', unlockSold: 25 },
  }),
  createCatalogItem('arm', {
    id: 'arm_g_final',
    name: '過充電ディスチャージャー',
    wholesalePrice: 1350,
    sellPrice: 2500,
    turnoverRate: 0.9,
    rebuild: { to: 'arm_g_mut', unlockSold: RECYCLING_CONFIG.gMutationUnlockSold },
  }),
  createCatalogItem('arm', {
    id: 'arm_g_mut',
    name: '高出力エネルギー塊',
    wholesalePrice: 2950,
    sellPrice: 5400,
    turnoverRate: 1.55,
    isMutation: true,
  }),
  createCatalogItem('gad', {
    id: 'gad_d1_base',
    name: '軍用光学レンズ',
    buyPrice: 460,
    wholesalePrice: 345,
    sellPrice: 600,
    turnoverRate: 1.55,
    rebuild: { to: 'gad_d1_mid', unlockSold: 10 },
  }),
  createCatalogItem('gad', {
    id: 'gad_d1_mid',
    name: '高精度スターマップ端末',
    wholesalePrice: 900,
    sellPrice: 1550,
    turnoverRate: 1.5,
    rebuild: { to: 'gad_d1_final', unlockSold: 20 },
  }),
  createCatalogItem('gad', {
    id: 'gad_d1_final',
    name: '亜空間ナビゲーションAI',
    wholesalePrice: 2070,
    sellPrice: 3600,
    turnoverRate: 1.45,
  }),
  createCatalogItem('gad', {
    id: 'gad_d2_base',
    name: '旧式の暗号化チップ',
    buyPrice: 1445,
    wholesalePrice: 1085,
    sellPrice: 1880,
    turnoverRate: 0.95,
    rebuild: { to: 'gad_d2_mid', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_d2_mid',
    name: '量子スクランブル通信機',
    wholesalePrice: 2710,
    sellPrice: 5000,
    turnoverRate: 0.9,
    rebuild: { to: 'gad_d2_final', unlockSold: 25 },
  }),
  createCatalogItem('gad', {
    id: 'gad_d2_final',
    name: '銀河連邦級情報端末',
    wholesalePrice: 6650,
    sellPrice: 12200,
    turnoverRate: 0.75,
  }),
  createCatalogItem('gad', {
    id: 'gad_e1_base',
    name: '共鳴クォーツの原石',
    buyPrice: 700,
    wholesalePrice: 525,
    sellPrice: 980,
    turnoverRate: 1.05,
    rebuild: { to: 'gad_e1_mid', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_e1_mid',
    name: '重力波探知コンパス',
    wholesalePrice: 1450,
    sellPrice: 2650,
    turnoverRate: 0.98,
    rebuild: { to: 'gad_e1_final', unlockSold: 25 },
  }),
  createCatalogItem('gad', {
    id: 'gad_e1_final',
    name: '次元座標トラッカー',
    wholesalePrice: 3600,
    sellPrice: 6600,
    turnoverRate: 0.88,
  }),
  createCatalogItem('gad', {
    id: 'gad_e2_base',
    name: '謎の幾何学ダイス',
    buyPrice: 2570,
    wholesalePrice: 1930,
    sellPrice: 3600,
    turnoverRate: 0.95,
    rebuild: { to: 'gad_e2_mid', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_e2_mid',
    name: '確率偏重シミュレータ',
    wholesalePrice: 5100,
    sellPrice: 9300,
    turnoverRate: 0.88,
    rebuild: { to: 'gad_e2_final', unlockSold: 25 },
  }),
  createCatalogItem('gad', {
    id: 'gad_e2_final',
    name: '未来予測オラクル端末',
    wholesalePrice: 11800,
    sellPrice: 21000,
    turnoverRate: 0.72,
  }),
  createCatalogItem('gad', {
    id: 'gad_f_base1',
    name: '折れた高利得アンテナ',
    wholesalePrice: 210,
    sellPrice: 400,
    turnoverRate: 1.1,
    rebuild: { to: 'gad_f_mid', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_f_base2',
    name: 'ブラックボックス記憶媒体',
    wholesalePrice: 400,
    sellPrice: 770,
    turnoverRate: 1.0,
    rebuild: { to: 'gad_f_mid', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_f_mid',
    name: '長距離サルベージレーダー',
    wholesalePrice: 1250,
    sellPrice: 2300,
    turnoverRate: 0.95,
    rebuild: { to: 'gad_f_final', unlockSold: 25 },
  }),
  createCatalogItem('gad', {
    id: 'gad_f_final',
    name: '全宙域スキャン衛星',
    wholesalePrice: 4000,
    sellPrice: 7400,
    turnoverRate: 0.85,
  }),
  createCatalogItem('gad', {
    id: 'gad_f_mut',
    name: 'アカシックレコード接続機',
    wholesalePrice: 8500,
    sellPrice: 15400,
    turnoverRate: 0.9,
    isMutation: true,
  }),
  createCatalogItem('gad', {
    id: 'gad_g_by1',
    name: '断線した光ファイバー',
    wholesalePrice: 22,
    sellPrice: 44,
    turnoverRate: 1.15,
    rebuild: { to: 'gad_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_g_by2',
    name: 'ジャンクコンデンサ',
    wholesalePrice: 52,
    sellPrice: 102,
    turnoverRate: 1.1,
    rebuild: { to: 'gad_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_g_mid',
    name: '手作りバッテリーパック',
    wholesalePrice: 250,
    sellPrice: 470,
    turnoverRate: 1.05,
    rebuild: { to: 'gad_g_final', unlockSold: 25 },
  }),
  createCatalogItem('gad', {
    id: 'gad_g_final',
    name: '無限循環エコジェネレータ',
    wholesalePrice: 980,
    sellPrice: 1840,
    turnoverRate: 0.98,
    rebuild: { to: 'gad_g_mut', unlockSold: RECYCLING_CONFIG.gMutationUnlockSold },
  }),
  createCatalogItem('gad', {
    id: 'gad_g_mut',
    name: '永久機関のミニチュア模型',
    wholesalePrice: 4800,
    sellPrice: 8800,
    turnoverRate: 0.95,
    isMutation: true,
  }),
]);
