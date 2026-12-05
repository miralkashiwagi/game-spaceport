/**
 * 全アイテム定義。
 * 配列インデックスに依存せず、明示的な文字列IDとプロパティで管理する。
 * アイテム追加時はこの配列にオブジェクトを追加し、対応するアイコンファイルを
 * public/assets/icons/items/<icon>.svg (または任意の画像) に配置するだけで反映される。
 */

import type { GenreId, ItemDef, ItemRoute, PhaseNumber } from '../types.ts';
import { SUPPLY_CONFIG } from '../config/balance.ts';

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
    r1: Object.freeze({ base: 2, mid: 3, alt: 3 }),
    g: Object.freeze({ by1: 1, by2: 1, mid: 2 }),
    sp: Object.freeze({ base: 2, step1: 3, step2: 4 }),
    e1: Object.freeze({ base: 2, mid: 3 }),
    f1: Object.freeze({ base: 2 }),
    f2: Object.freeze({ base: 2, mid: 3 }),
    f3: Object.freeze({ base: 3 }),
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
      : (group === 'f1' || group === 'f2' || group === 'f3') && def.id.endsWith('_base')
        ? 'salvage'
        : group === 'g' && def.id.endsWith('_by1')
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
    def.autoBuyPrice ??
    (buyPrice > 0
      ? Math.round(buyPrice + (def.sellPrice - buyPrice) * SUPPLY_CONFIG.autoBuyMarketMarginFeeRate)
      : wholesalePrice > 0
        ? Math.round(
            wholesalePrice + (def.sellPrice - wholesalePrice) * SUPPLY_CONFIG.autoBuyWholesaleMarginFeeRate
          )
        : 0);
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
  f1: 3,
  f2: 3,
  f3: 3,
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
  // 食品 (food) - 40種
  // =========================================================================
  // r1 (6)
  createItem({
    id: 'food_r1_base',
    genre: 'food',
    route: 'r1',
    name: '粗製栄養ペースト',
    wholesalePrice: 23,
    buyPrice: 30,
    sellPrice: 40,
    turnoverRate: 1.35,
    unlockPhase: 1,
    rebuild: {
      to: 'food_r1_mid',
      unlockSold: 15,
      mutation: { itemId: 'food_r1_alt_mid', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'food_r1_mid',
    genre: 'food',
    route: 'r1',
    name: '圧縮プロテインブロック',
    wholesalePrice: 90,
    sellPrice: 160,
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
    name: '高密度バランスミール',
    wholesalePrice: 350,
    sellPrice: 650,
    turnoverRate: 0.95,
  }),
  createItem({
    id: 'food_r1_mut',
    genre: 'food',
    route: 'r1',
    name: '分子設計フルコース',
    wholesalePrice: 1300,
    sellPrice: 2400,
    turnoverRate: 1.05,
    isMutation: true,
  }),
  createItem({
    id: 'food_r1_alt_mid',
    genre: 'food',
    route: 'r1',
    name: '特異発酵ペースト',
    wholesalePrice: 490,
    sellPrice: 900,
    turnoverRate: 1.0,
    isMutation: true,
    rebuild: { to: 'food_r1_alt_final', unlockSold: 10, difficulty: 3 },
  }),
  createItem({
    id: 'food_r1_alt_final',
    genre: 'food',
    route: 'r1',
    name: '超高純度バイオエキス',
    wholesalePrice: 1750,
    sellPrice: 3200,
    turnoverRate: 0.95,
  }),
  // g (5)
  createCatalogItem('food', {
    id: 'food_g_by1',
    name: '未処理ろ過残渣',
    wholesalePrice: 20,
    sellPrice: 40,
    turnoverRate: 1.2,
    rebuild: { to: 'food_g_by2', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_g_by2',
    name: '電解精製ベース液',
    wholesalePrice: 70,
    sellPrice: 140,
    turnoverRate: 1.15,
    rebuild: { to: 'food_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_g_mid',
    name: '高純度濃縮エキス',
    wholesalePrice: 220,
    sellPrice: 420,
    turnoverRate: 1.1,
    rebuild: {
      to: 'food_g_final',
      unlockSold: 25,
      mutation: { itemId: 'food_g_mut', baseRate: 0.18 },
    },
  }),
  createCatalogItem('food', {
    id: 'food_g_final',
    name: '分子調合ブイヨン',
    wholesalePrice: 850,
    sellPrice: 1600,
    turnoverRate: 1.0,
  }),
  createCatalogItem('food', {
    id: 'food_g_mut',
    name: '臨界抽出エッセンス',
    wholesalePrice: 3200,
    sellPrice: 6000,
    turnoverRate: 1.4,
    isMutation: true,
  }),
  // sp (5)
  createItem({
    id: 'food_sp_base',
    genre: 'food',
    route: 'special',
    name: '休眠培養シード',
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
    name: '人工菌糸培養パック',
    wholesalePrice: 800,
    sellPrice: 1400,
    turnoverRate: 1.0,
    rebuild: { to: 'food_sp_step2', unlockSold: 25 },
  }),
  createItem({
    id: 'food_sp_step2',
    genre: 'food',
    route: 'special',
    name: '低温熟成バイオチーズ',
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
    name: '軌道ラボ特製フルコース',
    wholesalePrice: 4600,
    sellPrice: 8500,
    turnoverRate: 0.82,
  }),
  createItem({
    id: 'food_sp_mut',
    genre: 'food',
    route: 'special',
    name: '完全合成ニュートリエント結晶',
    wholesalePrice: 19500,
    sellPrice: 36000,
    turnoverRate: 0.9,
    isMutation: true,
  }),
  // e1 (3)
  createCatalogItem('food', {
    id: 'food_e1_base',
    name: '真空乾燥タンパク片',
    buyPrice: 630,
    wholesalePrice: 475,
    sellPrice: 880,
    turnoverRate: 1.05,
    rebuild: { to: 'food_e1_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_e1_mid',
    name: '低温燻製スペースミート',
    wholesalePrice: 1300,
    sellPrice: 2350,
    turnoverRate: 0.95,
    rebuild: { to: 'food_e1_final', unlockSold: 25 },
  }),
  createCatalogItem('food', {
    id: 'food_e1_final',
    name: '加圧熟成プレミアムロースト',
    wholesalePrice: 3200,
    sellPrice: 5900,
    turnoverRate: 0.85,
  }),
  // f1 (2)
  createCatalogItem('food', {
    id: 'food_f1_base',
    name: '旧型冷凍レーション',
    wholesalePrice: 220,
    sellPrice: 420,
    turnoverRate: 1.1,
    rebuild: { to: 'food_f1_final', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_f1_final',
    name: '復刻スタンダード配給食',
    wholesalePrice: 760,
    sellPrice: 1400,
    turnoverRate: 1.0,
  }),
  // f2 (4)
  createCatalogItem('food', {
    id: 'food_f2_base',
    name: '休眠バイオ胞子ポッド',
    wholesalePrice: 400,
    sellPrice: 750,
    turnoverRate: 1.0,
    rebuild: { to: 'food_f2_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_f2_mid',
    name: '人工農場クローン食材',
    wholesalePrice: 1200,
    sellPrice: 2250,
    turnoverRate: 0.95,
    rebuild: {
      to: 'food_f2_final',
      unlockSold: 25,
      mutation: { itemId: 'food_f2_mut', baseRate: 0.16 },
    },
  }),
  createCatalogItem('food', {
    id: 'food_f2_final',
    name: '惑星軌道バイオ会席',
    wholesalePrice: 3900,
    sellPrice: 7200,
    turnoverRate: 0.85,
  }),
  createCatalogItem('food', {
    id: 'food_f2_mut',
    name: '原始DNA完全再現コース',
    wholesalePrice: 17500,
    sellPrice: 32000,
    turnoverRate: 0.9,
    isMutation: true,
  }),
  // f3 (3)
  createCatalogItem('food', {
    id: 'food_f3_base',
    name: '異星軌道サンプル果実',
    wholesalePrice: 2050,
    sellPrice: 3800,
    turnoverRate: 0.92,
    rebuild: {
      to: 'food_f3_final',
      unlockSold: 15,
      mutation: { itemId: 'food_f3_mut', baseRate: 0.15 },
    },
  }),
  createCatalogItem('food', {
    id: 'food_f3_final',
    name: '量子安定化エキゾチック食材',
    wholesalePrice: 8100,
    sellPrice: 15000,
    turnoverRate: 0.82,
  }),
  createCatalogItem('food', {
    id: 'food_f3_mut',
    name: '零点エネルギー濃縮果実',
    wholesalePrice: 37000,
    sellPrice: 68000,
    turnoverRate: 0.88,
    isMutation: true,
  }),
  // d1 (3)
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
    name: '濃縮アミノ酸バー',
    wholesalePrice: 600,
    sellPrice: 1000,
    turnoverRate: 1.6,
    rebuild: { to: 'food_d1_final', unlockSold: 20 },
  }),
  createCatalogItem('food', {
    id: 'food_d1_final',
    name: '即効チャージ栄養ゼリー',
    wholesalePrice: 1440,
    sellPrice: 2400,
    turnoverRate: 1.55,
  }),
  // d2 (3)
  createCatalogItem('food', {
    id: 'food_d2_base',
    name: '未発酵スターター酵母',
    buyPrice: 908,
    wholesalePrice: 680,
    sellPrice: 1180,
    turnoverRate: 1.0,
    rebuild: { to: 'food_d2_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_d2_mid',
    name: '無重力クラフトエール',
    wholesalePrice: 1750,
    sellPrice: 3200,
    turnoverRate: 0.95,
    rebuild: { to: 'food_d2_final', unlockSold: 25 },
  }),
  createCatalogItem('food', {
    id: 'food_d2_final',
    name: '長期軌道熟成ヴィンテージ',
    wholesalePrice: 4500,
    sellPrice: 8200,
    turnoverRate: 0.75,
  }),
  // e2 (3)
  createCatalogItem('food', {
    id: 'food_e2_base',
    name: '星間乾燥リーフ',
    buyPrice: 2320,
    wholesalePrice: 1740,
    sellPrice: 3250,
    turnoverRate: 0.95,
    rebuild: { to: 'food_e2_mid', unlockSold: 15 },
  }),
  createCatalogItem('food', {
    id: 'food_e2_mid',
    name: '神経鎮静アロマ抽出液',
    wholesalePrice: 4600,
    sellPrice: 8400,
    turnoverRate: 0.9,
    rebuild: { to: 'food_e2_final', unlockSold: 25 },
  }),
  createCatalogItem('food', {
    id: 'food_e2_final',
    name: '分子調合ブレインリフレッシュ茶',
    wholesalePrice: 11000,
    sellPrice: 19500,
    turnoverRate: 0.72,
  }),
  // r2 (3)
  createItem({
    id: 'food_r2_base',
    genre: 'food',
    route: 'r2',
    name: '極低温凍結キャビア原卵',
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
    name: '分子再構成VIPディナー',
    wholesalePrice: 6000,
    sellPrice: 11000,
    turnoverRate: 0.82,
  }),
  createItem({
    id: 'food_r2_mut',
    genre: 'food',
    route: 'r2',
    name: '超臨界フレーバー結晶体',
    wholesalePrice: 26000,
    sellPrice: 48000,
    turnoverRate: 0.9,
    isMutation: true,
  }),

  // =========================================================================
  // 薬品 (med) - 40種
  // =========================================================================
  // r1 (6)
  createItem({
    id: 'med_r1_base',
    genre: 'med',
    route: 'r1',
    name: '期限切れ生理食塩水',
    wholesalePrice: 38,
    buyPrice: 50,
    sellPrice: 65,
    turnoverRate: 1.1,
    unlockPhase: 1,
    rebuild: {
      to: 'med_r1_mid',
      unlockSold: 15,
      mutation: { itemId: 'med_r1_alt_mid', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'med_r1_mid',
    genre: 'med',
    route: 'r1',
    name: '応急止血ナノスプレー',
    wholesalePrice: 150,
    sellPrice: 265,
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
    name: '高速細胞修復アンプル',
    wholesalePrice: 580,
    sellPrice: 1080,
    turnoverRate: 0.92,
  }),
  createItem({
    id: 'med_r1_mut',
    genre: 'med',
    route: 'r1',
    name: 'ナノ医療オートリペア剤',
    wholesalePrice: 2150,
    sellPrice: 4000,
    turnoverRate: 0.95,
    isMutation: true,
  }),
  createItem({
    id: 'med_r1_alt_mid',
    genre: 'med',
    route: 'r1',
    name: '活性ナノ培養液',
    wholesalePrice: 810,
    sellPrice: 1500,
    turnoverRate: 0.95,
    isMutation: true,
    rebuild: { to: 'med_r1_alt_final', unlockSold: 10, difficulty: 3 },
  }),
  createItem({
    id: 'med_r1_alt_final',
    genre: 'med',
    route: 'r1',
    name: '神経反射オーバークロック剤',
    wholesalePrice: 2950,
    sellPrice: 5400,
    turnoverRate: 0.92,
  }),
  // g (5)
  createCatalogItem('med', {
    id: 'med_g_by1',
    name: '使用済み培養培地',
    wholesalePrice: 28,
    sellPrice: 55,
    turnoverRate: 1.1,
    rebuild: { to: 'med_g_by2', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_g_by2',
    name: 'ろ過活性酵素液',
    wholesalePrice: 95,
    sellPrice: 190,
    turnoverRate: 1.05,
    rebuild: { to: 'med_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_g_mid',
    name: '再生ビタミン点滴パック',
    wholesalePrice: 300,
    sellPrice: 580,
    turnoverRate: 1.0,
    rebuild: {
      to: 'med_g_final',
      unlockSold: 25,
      mutation: { itemId: 'med_g_mut', baseRate: 0.18 },
    },
  }),
  createCatalogItem('med', {
    id: 'med_g_final',
    name: '高濃度バイタル血清',
    wholesalePrice: 1150,
    sellPrice: 2200,
    turnoverRate: 0.95,
  }),
  createCatalogItem('med', {
    id: 'med_g_mut',
    name: '細胞代謝ブースト触媒',
    wholesalePrice: 4500,
    sellPrice: 8400,
    turnoverRate: 1.0,
    isMutation: true,
  }),
  // sp (5)
  createItem({
    id: 'med_sp_base',
    genre: 'med',
    route: 'special',
    name: '劣化医療ナノ繊維',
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
    name: '自己修復バイオゲル',
    wholesalePrice: 950,
    sellPrice: 1650,
    turnoverRate: 0.95,
    rebuild: { to: 'med_sp_step2', unlockSold: 25 },
  }),
  createItem({
    id: 'med_sp_step2',
    genre: 'med',
    route: 'special',
    name: '人工組織培養カートリッジ',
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
    name: '全身再生メディカルポッド',
    wholesalePrice: 5400,
    sellPrice: 9800,
    turnoverRate: 0.78,
  }),
  createItem({
    id: 'med_sp_mut',
    genre: 'med',
    route: 'special',
    name: '細胞劣化リバース血清',
    wholesalePrice: 23000,
    sellPrice: 42000,
    turnoverRate: 0.85,
    isMutation: true,
  }),
  // e1 (3)
  createCatalogItem('med', {
    id: 'med_e1_base',
    name: '高純度バイオ苔エキス',
    buyPrice: 770,
    wholesalePrice: 580,
    sellPrice: 1080,
    turnoverRate: 1.0,
    rebuild: { to: 'med_e1_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_e1_mid',
    name: '抗菌ナノ軟膏',
    wholesalePrice: 1550,
    sellPrice: 2800,
    turnoverRate: 0.95,
    rebuild: { to: 'med_e1_final', unlockSold: 25 },
  }),
  createCatalogItem('med', {
    id: 'med_e1_final',
    name: '深層組織再生バーム',
    wholesalePrice: 3800,
    sellPrice: 7000,
    turnoverRate: 0.85,
  }),
  // f1 (2)
  createCatalogItem('med', {
    id: 'med_f1_base',
    name: '破損バイタルパッチ',
    wholesalePrice: 280,
    sellPrice: 540,
    turnoverRate: 1.05,
    rebuild: { to: 'med_f1_final', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_f1_final',
    name: '再生オート診断バンド',
    wholesalePrice: 980,
    sellPrice: 1800,
    turnoverRate: 0.95,
  }),
  // f2 (4)
  createCatalogItem('med', {
    id: 'med_f2_base',
    name: '冷凍試作ワクチン株',
    wholesalePrice: 510,
    sellPrice: 960,
    turnoverRate: 0.95,
    rebuild: { to: 'med_f2_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_f2_mid',
    name: '広域抗体ナノカプセル',
    wholesalePrice: 1550,
    sellPrice: 2900,
    turnoverRate: 0.9,
    rebuild: {
      to: 'med_f2_final',
      unlockSold: 25,
      mutation: { itemId: 'med_f2_mut', baseRate: 0.16 },
    },
  }),
  createCatalogItem('med', {
    id: 'med_f2_final',
    name: '自律型生体ケアユニット',
    wholesalePrice: 5000,
    sellPrice: 9200,
    turnoverRate: 0.82,
  }),
  createCatalogItem('med', {
    id: 'med_f2_mut',
    name: 'ナノフィールド全域治癒機',
    wholesalePrice: 21500,
    sellPrice: 40000,
    turnoverRate: 0.85,
    isMutation: true,
  }),
  // f3 (3)
  createCatalogItem('med', {
    id: 'med_f3_base',
    name: '未解析異星プロテイン株',
    wholesalePrice: 2600,
    sellPrice: 4800,
    turnoverRate: 0.88,
    rebuild: {
      to: 'med_f3_final',
      unlockSold: 15,
      mutation: { itemId: 'med_f3_mut', baseRate: 0.15 },
    },
  }),
  createCatalogItem('med', {
    id: 'med_f3_final',
    name: '生体適合超再生セラム',
    wholesalePrice: 10200,
    sellPrice: 19000,
    turnoverRate: 0.78,
  }),
  createCatalogItem('med', {
    id: 'med_f3_mut',
    name: '分子構造リライト医療コア',
    wholesalePrice: 46000,
    sellPrice: 85000,
    turnoverRate: 0.84,
    isMutation: true,
  }),
  // d1 (3)
  createCatalogItem('med', {
    id: 'med_d1_base',
    name: '使い捨て滅菌パック',
    buyPrice: 400,
    wholesalePrice: 300,
    sellPrice: 520,
    turnoverRate: 1.5,
    rebuild: { to: 'med_d1_mid', unlockSold: 10 },
  }),
  createCatalogItem('med', {
    id: 'med_d1_mid',
    name: '即時凝固メディカルテープ',
    wholesalePrice: 760,
    sellPrice: 1300,
    turnoverRate: 1.45,
    rebuild: { to: 'med_d1_final', unlockSold: 20 },
  }),
  createCatalogItem('med', {
    id: 'med_d1_final',
    name: '携帯型ファーストエイドキット',
    wholesalePrice: 1730,
    sellPrice: 3000,
    turnoverRate: 1.4,
  }),
  // d2 (3)
  createCatalogItem('med', {
    id: 'med_d2_base',
    name: '神経鎮静ベース溶液',
    buyPrice: 1150,
    wholesalePrice: 860,
    sellPrice: 1500,
    turnoverRate: 0.95,
    rebuild: { to: 'med_d2_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_d2_mid',
    name: 'シナプス活性ブースター',
    wholesalePrice: 2100,
    sellPrice: 3900,
    turnoverRate: 0.9,
    rebuild: { to: 'med_d2_final', unlockSold: 25 },
  }),
  createCatalogItem('med', {
    id: 'med_d2_final',
    name: 'ニューロリンク最適化アンプル',
    wholesalePrice: 5200,
    sellPrice: 9500,
    turnoverRate: 0.72,
  }),
  // e2 (3)
  createCatalogItem('med', {
    id: 'med_e2_base',
    name: '凍結共生バクテリア',
    buyPrice: 2860,
    wholesalePrice: 2145,
    sellPrice: 4000,
    turnoverRate: 0.9,
    rebuild: { to: 'med_e2_mid', unlockSold: 15 },
  }),
  createCatalogItem('med', {
    id: 'med_e2_mid',
    name: '適応型マイクロ免疫カプセル',
    wholesalePrice: 5600,
    sellPrice: 10200,
    turnoverRate: 0.85,
    rebuild: { to: 'med_e2_final', unlockSold: 25 },
  }),
  createCatalogItem('med', {
    id: 'med_e2_final',
    name: '自己進化型レジリエンス血清',
    wholesalePrice: 13200,
    sellPrice: 23500,
    turnoverRate: 0.7,
  }),
  // r2 (3)
  createItem({
    id: 'med_r2_base',
    genre: 'med',
    route: 'r2',
    name: '未解析ステムセル原液',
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
    name: '超高速ナノマシン治療薬',
    wholesalePrice: 8400,
    sellPrice: 15500,
    turnoverRate: 0.76,
  }),
  createItem({
    id: 'med_r2_mut',
    genre: 'med',
    route: 'r2',
    name: '生体時間固定ナノカプセル',
    wholesalePrice: 36000,
    sellPrice: 66000,
    turnoverRate: 0.82,
    isMutation: true,
  }),

  // =========================================================================
  // 武具 (arm) - 40種
  // =========================================================================
  // r1 (6)
  createItem({
    id: 'arm_r1_base',
    genre: 'arm',
    route: 'r1',
    name: '劣化パワーセル',
    wholesalePrice: 60,
    buyPrice: 80,
    sellPrice: 105,
    turnoverRate: 0.9,
    unlockPhase: 1,
    rebuild: {
      to: 'arm_r1_mid',
      unlockSold: 15,
      mutation: { itemId: 'arm_r1_alt_mid', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'arm_r1_mid',
    genre: 'arm',
    route: 'r1',
    name: '安定化プラズマカッター',
    wholesalePrice: 250,
    sellPrice: 425,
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
    name: '高出力エネルギーブレード',
    wholesalePrice: 930,
    sellPrice: 1720,
    turnoverRate: 0.85,
  }),
  createItem({
    id: 'arm_r1_mut',
    genre: 'arm',
    route: 'r1',
    name: '位相収束レーザーキャノン',
    wholesalePrice: 3500,
    sellPrice: 6500,
    turnoverRate: 0.88,
    isMutation: true,
  }),
  createItem({
    id: 'arm_r1_alt_mid',
    genre: 'arm',
    route: 'r1',
    name: '過負荷コンデンサセル',
    wholesalePrice: 1300,
    sellPrice: 2400,
    turnoverRate: 0.9,
    isMutation: true,
    rebuild: { to: 'arm_r1_alt_final', unlockSold: 10, difficulty: 3 },
  }),
  createItem({
    id: 'arm_r1_alt_final',
    genre: 'arm',
    route: 'r1',
    name: '指向性EMPディスラプター',
    wholesalePrice: 4650,
    sellPrice: 8600,
    turnoverRate: 0.86,
  }),
  // g (5)
  createCatalogItem('arm', {
    id: 'arm_g_by1',
    name: '金属スクラップ片',
    wholesalePrice: 33,
    sellPrice: 65,
    turnoverRate: 1.1,
    rebuild: { to: 'arm_g_by2', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_g_by2',
    name: '圧縮合金インゴット',
    wholesalePrice: 115,
    sellPrice: 225,
    turnoverRate: 1.0,
    rebuild: { to: 'arm_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_g_mid',
    name: '再生フィールドツール',
    wholesalePrice: 360,
    sellPrice: 680,
    turnoverRate: 0.95,
    rebuild: {
      to: 'arm_g_final',
      unlockSold: 25,
      mutation: { itemId: 'arm_g_mut', baseRate: 0.18 },
    },
  }),
  createCatalogItem('arm', {
    id: 'arm_g_final',
    name: '過充電パルスユニット',
    wholesalePrice: 1400,
    sellPrice: 2600,
    turnoverRate: 0.9,
  }),
  createCatalogItem('arm', {
    id: 'arm_g_mut',
    name: '高密度プラズマコア',
    wholesalePrice: 5300,
    sellPrice: 9800,
    turnoverRate: 1.35,
    isMutation: true,
  }),
  // sp (5)
  createItem({
    id: 'arm_sp_base',
    genre: 'arm',
    route: 'special',
    name: '破損高出力コイル',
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
    name: '位相転移コンポジット装甲',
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
    name: '軌道要塞級ディフェンスユニット',
    wholesalePrice: 6500,
    sellPrice: 11800,
    turnoverRate: 0.74,
  }),
  createItem({
    id: 'arm_sp_mut',
    genre: 'arm',
    route: 'special',
    name: '次元位相バリアジェネレータ',
    wholesalePrice: 28500,
    sellPrice: 52000,
    turnoverRate: 0.8,
    isMutation: true,
  }),
  // e1 (3)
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
    name: '高周波振動ブレード',
    wholesalePrice: 1750,
    sellPrice: 3200,
    turnoverRate: 0.88,
    rebuild: { to: 'arm_e1_final', unlockSold: 25 },
  }),
  createCatalogItem('arm', {
    id: 'arm_e1_final',
    name: 'モノモレキュラー・ブレード',
    wholesalePrice: 4400,
    sellPrice: 8100,
    turnoverRate: 0.8,
  }),
  // f1 (2)
  createCatalogItem('arm', {
    id: 'arm_f1_base',
    name: '破損タレット銃身',
    wholesalePrice: 340,
    sellPrice: 650,
    turnoverRate: 0.95,
    rebuild: { to: 'arm_f1_final', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_f1_final',
    name: '再生オートパルス砲',
    wholesalePrice: 1200,
    sellPrice: 2200,
    turnoverRate: 0.88,
  }),
  // f2 (4)
  createCatalogItem('arm', {
    id: 'arm_f2_base',
    name: '未解読照準AI基板',
    wholesalePrice: 620,
    sellPrice: 1150,
    turnoverRate: 0.9,
    rebuild: { to: 'arm_f2_mid', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_f2_mid',
    name: '自律迎撃セントリー機',
    wholesalePrice: 1900,
    sellPrice: 3500,
    turnoverRate: 0.85,
    rebuild: {
      to: 'arm_f2_final',
      unlockSold: 25,
      mutation: { itemId: 'arm_f2_mut', baseRate: 0.16 },
    },
  }),
  createCatalogItem('arm', {
    id: 'arm_f2_final',
    name: '軌道スキャン防衛タレット',
    wholesalePrice: 6000,
    sellPrice: 11000,
    turnoverRate: 0.78,
  }),
  createCatalogItem('arm', {
    id: 'arm_f2_mut',
    name: '自律衛星防衛システムコア',
    wholesalePrice: 26000,
    sellPrice: 48000,
    turnoverRate: 0.8,
    isMutation: true,
  }),
  // f3 (3)
  createCatalogItem('arm', {
    id: 'arm_f3_base',
    name: '未知合金シールド片',
    wholesalePrice: 3150,
    sellPrice: 5800,
    turnoverRate: 0.84,
    rebuild: {
      to: 'arm_f3_final',
      unlockSold: 15,
      mutation: { itemId: 'arm_f3_mut', baseRate: 0.15 },
    },
  }),
  createCatalogItem('arm', {
    id: 'arm_f3_final',
    name: '重力偏向フィールド発生器',
    wholesalePrice: 12500,
    sellPrice: 23000,
    turnoverRate: 0.75,
  }),
  createCatalogItem('arm', {
    id: 'arm_f3_mut',
    name: '特異点パルス迎撃ユニット',
    wholesalePrice: 55000,
    sellPrice: 102000,
    turnoverRate: 0.8,
    isMutation: true,
  }),
  // d1 (3)
  createCatalogItem('arm', {
    id: 'arm_d1_base',
    name: '軍用徹甲カートリッジ',
    buyPrice: 655,
    wholesalePrice: 490,
    sellPrice: 850,
    turnoverRate: 1.35,
    rebuild: { to: 'arm_d1_mid', unlockSold: 10 },
  }),
  createCatalogItem('arm', {
    id: 'arm_d1_mid',
    name: '高初速電磁パルスツール',
    wholesalePrice: 1240,
    sellPrice: 2200,
    turnoverRate: 1.3,
    rebuild: { to: 'arm_d1_final', unlockSold: 20 },
  }),
  createCatalogItem('arm', {
    id: 'arm_d1_final',
    name: '電磁加速レールランチャー',
    wholesalePrice: 2920,
    sellPrice: 5200,
    turnoverRate: 1.25,
  }),
  // d2 (3)
  createCatalogItem('arm', {
    id: 'arm_d2_base',
    name: '軍用偏向フィールドコイル',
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
    name: '艦載級フェイズ障壁コア',
    wholesalePrice: 8270,
    sellPrice: 15200,
    turnoverRate: 0.68,
  }),
  // e2 (3)
  createCatalogItem('arm', {
    id: 'arm_e2_base',
    name: '封印高密度エネルギーセル',
    buyPrice: 3400,
    wholesalePrice: 2550,
    sellPrice: 4750,
    turnoverRate: 0.85,
    rebuild: { to: 'arm_e2_mid', unlockSold: 15 },
  }),
  createCatalogItem('arm', {
    id: 'arm_e2_mid',
    name: 'マイクロ重力収束ユニット',
    wholesalePrice: 6800,
    sellPrice: 12400,
    turnoverRate: 0.8,
    rebuild: { to: 'arm_e2_final', unlockSold: 25 },
  }),
  createCatalogItem('arm', {
    id: 'arm_e2_final',
    name: '局所重力場プロジェクタ',
    wholesalePrice: 16000,
    sellPrice: 28500,
    turnoverRate: 0.68,
  }),
  // r2 (3)
  createItem({
    id: 'arm_r2_base',
    genre: 'arm',
    route: 'r2',
    name: '旧世代オーバーテク動力コア',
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
    name: '広域重力バリア発生器',
    wholesalePrice: 10800,
    sellPrice: 20000,
    turnoverRate: 0.7,
  }),
  createItem({
    id: 'arm_r2_mut',
    genre: 'arm',
    route: 'r2',
    name: '完全自律型エスコートドローン',
    wholesalePrice: 47000,
    sellPrice: 86000,
    turnoverRate: 0.75,
    isMutation: true,
  }),

  // =========================================================================
  // 機器 (gad) - 40種
  // =========================================================================
  // r1 (6)
  createItem({
    id: 'gad_r1_base',
    genre: 'gad',
    route: 'r1',
    name: '破損旧型ハンド端末',
    wholesalePrice: 30,
    buyPrice: 40,
    sellPrice: 52,
    turnoverRate: 1.2,
    unlockPhase: 1,
    rebuild: {
      to: 'gad_r1_mid',
      unlockSold: 15,
      mutation: { itemId: 'gad_r1_alt_mid', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'gad_r1_mid',
    genre: 'gad',
    route: 'r1',
    name: 'リアルタイム音声翻訳機',
    wholesalePrice: 120,
    sellPrice: 210,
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
    name: '汎用パーソナルAIアシスト',
    wholesalePrice: 460,
    sellPrice: 850,
    turnoverRate: 0.98,
  }),
  createItem({
    id: 'gad_r1_mut',
    genre: 'gad',
    route: 'r1',
    name: 'ホログラム統合エンターテイメント機',
    wholesalePrice: 1750,
    sellPrice: 3200,
    turnoverRate: 1.15,
    isMutation: true,
  }),
  createItem({
    id: 'gad_r1_alt_mid',
    genre: 'gad',
    route: 'r1',
    name: '改変プロトコル端末',
    wholesalePrice: 650,
    sellPrice: 1200,
    turnoverRate: 1.0,
    isMutation: true,
    rebuild: { to: 'gad_r1_alt_final', unlockSold: 10, difficulty: 3 },
  }),
  createItem({
    id: 'gad_r1_alt_final',
    genre: 'gad',
    route: 'r1',
    name: '量子デクリプション解析機',
    wholesalePrice: 2350,
    sellPrice: 4300,
    turnoverRate: 0.98,
  }),
  // g (5)
  createCatalogItem('gad', {
    id: 'gad_g_by1',
    name: '断線光ファイバー束',
    wholesalePrice: 24,
    sellPrice: 48,
    turnoverRate: 1.15,
    rebuild: { to: 'gad_g_by2', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_g_by2',
    name: '再生コンデンサモジュール',
    wholesalePrice: 85,
    sellPrice: 165,
    turnoverRate: 1.1,
    rebuild: { to: 'gad_g_mid', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_g_mid',
    name: 'リサイクルバッテリーパック',
    wholesalePrice: 260,
    sellPrice: 500,
    turnoverRate: 1.05,
    rebuild: {
      to: 'gad_g_final',
      unlockSold: 25,
      mutation: { itemId: 'gad_g_mut', baseRate: 0.18 },
    },
  }),
  createCatalogItem('gad', {
    id: 'gad_g_final',
    name: '高効率エコジェネレータ',
    wholesalePrice: 1000,
    sellPrice: 1900,
    turnoverRate: 0.98,
  }),
  createCatalogItem('gad', {
    id: 'gad_g_mut',
    name: '零点エネルギー回収セル',
    wholesalePrice: 3900,
    sellPrice: 7200,
    turnoverRate: 1.05,
    isMutation: true,
  }),
  // sp (5)
  createItem({
    id: 'gad_sp_base',
    genre: 'gad',
    route: 'special',
    name: '故障量子センサー',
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
    name: '高精度ディープスキャン探知機',
    wholesalePrice: 880,
    sellPrice: 1550,
    turnoverRate: 1.0,
    rebuild: { to: 'gad_sp_step2', unlockSold: 25 },
  }),
  createItem({
    id: 'gad_sp_step2',
    genre: 'gad',
    route: 'special',
    name: 'マルチバンド観測ターミナル',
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
    name: '量子確率演算コンピュータ',
    wholesalePrice: 5000,
    sellPrice: 9000,
    turnoverRate: 0.82,
  }),
  createItem({
    id: 'gad_sp_mut',
    genre: 'gad',
    route: 'special',
    name: '並列シミュレーション予測端末',
    wholesalePrice: 21000,
    sellPrice: 39000,
    turnoverRate: 0.88,
    isMutation: true,
  }),
  // e1 (3)
  createCatalogItem('gad', {
    id: 'gad_e1_base',
    name: '共鳴クォーツ原石',
    buyPrice: 700,
    wholesalePrice: 525,
    sellPrice: 980,
    turnoverRate: 1.05,
    rebuild: { to: 'gad_e1_mid', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_e1_mid',
    name: '重力波トラッキングコンパス',
    wholesalePrice: 1450,
    sellPrice: 2650,
    turnoverRate: 0.98,
    rebuild: { to: 'gad_e1_final', unlockSold: 25 },
  }),
  createCatalogItem('gad', {
    id: 'gad_e1_final',
    name: '亜空間座標ナビゲータ',
    wholesalePrice: 3600,
    sellPrice: 6600,
    turnoverRate: 0.88,
  }),
  // f1 (2)
  createCatalogItem('gad', {
    id: 'gad_f1_base',
    name: '破損高利得アンテナ',
    wholesalePrice: 250,
    sellPrice: 480,
    turnoverRate: 1.1,
    rebuild: { to: 'gad_f1_final', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_f1_final',
    name: '再生広域リレー発信機',
    wholesalePrice: 870,
    sellPrice: 1600,
    turnoverRate: 1.0,
  }),
  // f2 (4)
  createCatalogItem('gad', {
    id: 'gad_f2_base',
    name: '破損ブラックボックス媒体',
    wholesalePrice: 460,
    sellPrice: 850,
    turnoverRate: 1.0,
    rebuild: { to: 'gad_f2_mid', unlockSold: 15 },
  }),
  createCatalogItem('gad', {
    id: 'gad_f2_mid',
    name: '長距離サルベージレーダー',
    wholesalePrice: 1400,
    sellPrice: 2600,
    turnoverRate: 0.95,
    rebuild: {
      to: 'gad_f2_final',
      unlockSold: 25,
      mutation: { itemId: 'gad_f2_mut', baseRate: 0.16 },
    },
  }),
  createCatalogItem('gad', {
    id: 'gad_f2_final',
    name: '全宙域マッピング衛星',
    wholesalePrice: 4400,
    sellPrice: 8200,
    turnoverRate: 0.85,
  }),
  createCatalogItem('gad', {
    id: 'gad_f2_mut',
    name: '全宇宙データリンク接続端末',
    wholesalePrice: 19500,
    sellPrice: 36000,
    turnoverRate: 0.9,
    isMutation: true,
  }),
  // f3 (3)
  createCatalogItem('gad', {
    id: 'gad_f3_base',
    name: '異星規格演算プリズム',
    wholesalePrice: 2250,
    sellPrice: 4200,
    turnoverRate: 0.92,
    rebuild: {
      to: 'gad_f3_final',
      unlockSold: 15,
      mutation: { itemId: 'gad_f3_mut', baseRate: 0.15 },
    },
  }),
  createCatalogItem('gad', {
    id: 'gad_f3_final',
    name: '超光速エンタングル通信機',
    wholesalePrice: 9100,
    sellPrice: 16800,
    turnoverRate: 0.82,
  }),
  createCatalogItem('gad', {
    id: 'gad_f3_mut',
    name: '時空座標マッピングコア',
    wholesalePrice: 41000,
    sellPrice: 75000,
    turnoverRate: 0.88,
    isMutation: true,
  }),
  // d1 (3)
  createCatalogItem('gad', {
    id: 'gad_d1_base',
    name: '軍用光学センサーレンズ',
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
    name: '亜空間オートパイロットAI',
    wholesalePrice: 2070,
    sellPrice: 3600,
    turnoverRate: 1.45,
  }),
  // d2 (3)
  createCatalogItem('gad', {
    id: 'gad_d2_base',
    name: '旧式ハードウェア暗号チップ',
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
    name: '連邦規格コマンドターミナル',
    wholesalePrice: 6650,
    sellPrice: 12200,
    turnoverRate: 0.75,
  }),
  // e2 (3)
  createCatalogItem('gad', {
    id: 'gad_e2_base',
    name: '多面体量子乱数モジュール',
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
    name: '高精度トレンド予測端末',
    wholesalePrice: 11800,
    sellPrice: 21000,
    turnoverRate: 0.72,
  }),
  // r2 (3)
  createItem({
    id: 'gad_r2_base',
    genre: 'gad',
    route: 'r2',
    name: '超高密度量子演算チップ',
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
    name: 'パーソナルワープ通信機',
    wholesalePrice: 7000,
    sellPrice: 13000,
    turnoverRate: 0.8,
  }),
  createItem({
    id: 'gad_r2_mut',
    genre: 'gad',
    route: 'r2',
    name: '空間圧縮ポケットストレージ',
    wholesalePrice: 30000,
    sellPrice: 56000,
    turnoverRate: 0.9,
    isMutation: true,
  }),
]);
