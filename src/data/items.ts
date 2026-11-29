/**
 * 全アイテム定義。
 * 配列インデックスに依存せず、明示的な文字列IDとプロパティで管理する。
 * アイテム追加時はこの配列にオブジェクトを追加し、対応するアイコンファイルを
 * public/assets/icons/items/<icon>.svg (または任意の画像) に配置するだけで反映される。
 */

import type { GenreId, ItemDef, ItemRoute, PhaseNumber } from '../types.ts';

interface ItemInput {
  id: string;
  legacyId?: number | null;
  genre: GenreId;
  route: ItemRoute;
  name: string;
  icon?: string;
  buyPrice?: number;
  sellPrice: number;
  unlockPhase?: PhaseNumber;
  isMutation?: boolean;
  wholesaleEligible?: boolean;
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

function createItem(def: ItemInput): ItemDef {
  const isBuyable = (def.buyPrice ?? 0) > 0;
  const isMutation = Boolean(def.isMutation);
  return Object.freeze({
    id: def.id,
    legacyId: def.legacyId ?? null,
    genre: def.genre,
    route: def.route,
    name: def.name,
    icon: def.icon ?? def.id,
    buyPrice: def.buyPrice ?? 0,
    sellPrice: def.sellPrice,
    unlockPhase: def.unlockPhase ?? 1,
    isMutation,
    wholesaleEligible: def.wholesaleEligible ?? (!isBuyable && !isMutation),
    rebuild: def.rebuild
      ? Object.freeze({
          to: def.rebuild.to,
          unlockSold: def.rebuild.unlockSold,
          difficulty: def.rebuild.difficulty ?? (def.route === 'special' ? 3 : def.route === 'r2' ? 4 : 2),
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

export const ITEMS: readonly ItemDef[] = Object.freeze([
  // =========================================================================
  // 宇宙食 (food)
  // =========================================================================
  // 系統A: ランク1ルート (Phase 1〜)
  createItem({
    id: 'food_r1_base',
    legacyId: 0,
    genre: 'food',
    route: 'r1',
    name: '圧縮栄養ブロック',
    buyPrice: 30,
    sellPrice: 50,
    unlockPhase: 1,
    rebuild: { to: 'food_r1_mid', unlockSold: 10 },
  }),
  createItem({
    id: 'food_r1_mid',
    legacyId: 1,
    genre: 'food',
    route: 'r1',
    name: '合成ステーキ',
    sellPrice: 120,
    rebuild: {
      to: 'food_r1_final',
      unlockSold: 15,
      mutation: { itemId: 'food_r1_mut', baseRate: 0.2 },
    },
  }),
  createItem({
    id: 'food_r1_final',
    legacyId: 2,
    genre: 'food',
    route: 'r1',
    name: '銀河ロイヤルコース',
    sellPrice: 360,
  }),
  createItem({
    id: 'food_r1_mut',
    legacyId: 3,
    genre: 'food',
    route: 'r1',
    name: '黄金の宇宙トリュフ',
    sellPrice: 800,
    isMutation: true,
  }),
  // 系統B: ランク2ルート (Phase 3〜)
  createItem({
    id: 'food_r2_base',
    legacyId: 4,
    genre: 'food',
    route: 'r2',
    name: '凍結星雲キャビア',
    buyPrice: 1500,
    sellPrice: 2200,
    unlockPhase: 3,
    rebuild: {
      to: 'food_r2_final',
      unlockSold: 10,
      mutation: { itemId: 'food_r2_mut', baseRate: 0.2 },
    },
  }),
  createItem({
    id: 'food_r2_final',
    legacyId: 5,
    genre: 'food',
    route: 'r2',
    name: '皇帝の晩餐セット',
    sellPrice: 5800,
  }),
  createItem({
    id: 'food_r2_mut',
    legacyId: 6,
    genre: 'food',
    route: 'r2',
    name: '不滅の果実',
    sellPrice: 13000,
    isMutation: true,
  }),
  // 系統C: 特殊規格4段階ルート (Phase 2〜)
  createItem({
    id: 'food_sp_base',
    legacyId: 7,
    genre: 'food',
    route: 'special',
    name: '異星植物の乾燥種子',
    buyPrice: 400,
    sellPrice: 600,
    unlockPhase: 2,
    rebuild: { to: 'food_sp_step1', unlockSold: 10 },
  }),
  createItem({
    id: 'food_sp_step1',
    legacyId: 8,
    genre: 'food',
    route: 'special',
    name: '発光キノコの培養パック',
    sellPrice: 1400,
    rebuild: { to: 'food_sp_step2', unlockSold: 15 },
  }),
  createItem({
    id: 'food_sp_step2',
    legacyId: 9,
    genre: 'food',
    route: 'special',
    name: '星雲熟成チーズ',
    sellPrice: 3400,
    rebuild: {
      to: 'food_sp_final',
      unlockSold: 20,
      mutation: { itemId: 'food_sp_mut', baseRate: 0.18 },
    },
  }),
  createItem({
    id: 'food_sp_final',
    legacyId: 10,
    genre: 'food',
    route: 'special',
    name: '銀河宮廷の晩餐コース',
    sellPrice: 8500,
  }),
  createItem({
    id: 'food_sp_mut',
    legacyId: 11,
    genre: 'food',
    route: 'special',
    name: '銀河の雫',
    sellPrice: 16000,
    isMutation: true,
  }),

  // =========================================================================
  // メディカル (med)
  // =========================================================================
  createItem({
    id: 'med_r1_base',
    legacyId: 12,
    genre: 'med',
    route: 'r1',
    name: '期限切れアンプル',
    buyPrice: 50,
    sellPrice: 80,
    unlockPhase: 1,
    rebuild: { to: 'med_r1_mid', unlockSold: 10 },
  }),
  createItem({
    id: 'med_r1_mid',
    legacyId: 13,
    genre: 'med',
    route: 'r1',
    name: 'ナノ回復スプレー',
    sellPrice: 180,
    rebuild: {
      to: 'med_r1_final',
      unlockSold: 15,
      mutation: { itemId: 'med_r1_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'med_r1_final',
    legacyId: 14,
    genre: 'med',
    route: 'r1',
    name: '万能再生エリクサー',
    sellPrice: 540,
  }),
  createItem({
    id: 'med_r1_mut',
    legacyId: 15,
    genre: 'med',
    route: 'r1',
    name: '不老の遺伝子血清',
    sellPrice: 1300,
    isMutation: true,
  }),
  createItem({
    id: 'med_r2_base',
    legacyId: 16,
    genre: 'med',
    route: 'r2',
    name: '未解析の異星細胞',
    buyPrice: 2200,
    sellPrice: 3200,
    unlockPhase: 3,
    rebuild: {
      to: 'med_r2_final',
      unlockSold: 10,
      mutation: { itemId: 'med_r2_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'med_r2_final',
    legacyId: 17,
    genre: 'med',
    route: 'r2',
    name: '超再生ナノマシン',
    sellPrice: 8200,
  }),
  createItem({
    id: 'med_r2_mut',
    legacyId: 18,
    genre: 'med',
    route: 'r2',
    name: '魂の結晶カプセル',
    sellPrice: 19000,
    isMutation: true,
  }),
  createItem({
    id: 'med_sp_base',
    legacyId: 19,
    genre: 'med',
    route: 'special',
    name: '劣化した医療ナノ繊維',
    buyPrice: 500,
    sellPrice: 700,
    unlockPhase: 2,
    rebuild: { to: 'med_sp_step1', unlockSold: 10 },
  }),
  createItem({
    id: 'med_sp_step1',
    legacyId: 20,
    genre: 'med',
    route: 'special',
    name: '自己増殖型止血ゲル',
    sellPrice: 1650,
    rebuild: { to: 'med_sp_step2', unlockSold: 15 },
  }),
  createItem({
    id: 'med_sp_step2',
    legacyId: 21,
    genre: 'med',
    route: 'special',
    name: '人工臓器培養ユニット',
    sellPrice: 4000,
    rebuild: {
      to: 'med_sp_final',
      unlockSold: 20,
      mutation: { itemId: 'med_sp_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'med_sp_final',
    legacyId: 22,
    genre: 'med',
    route: 'special',
    name: '完全再生医療ポッド',
    sellPrice: 9800,
  }),
  createItem({
    id: 'med_sp_mut',
    legacyId: 23,
    genre: 'med',
    route: 'special',
    name: '時間逆行型細胞液',
    sellPrice: 18500,
    isMutation: true,
  }),

  // =========================================================================
  // 武具 (arm)
  // =========================================================================
  createItem({
    id: 'arm_r1_base',
    legacyId: 24,
    genre: 'arm',
    route: 'r1',
    name: '錆びたエネルギーセル',
    buyPrice: 80,
    sellPrice: 125,
    unlockPhase: 1,
    rebuild: { to: 'arm_r1_mid', unlockSold: 10 },
  }),
  createItem({
    id: 'arm_r1_mid',
    legacyId: 25,
    genre: 'arm',
    route: 'r1',
    name: 'プラズマナイフ',
    sellPrice: 280,
    rebuild: {
      to: 'arm_r1_final',
      unlockSold: 15,
      mutation: { itemId: 'arm_r1_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'arm_r1_final',
    legacyId: 26,
    genre: 'arm',
    route: 'r1',
    name: '量子ブレード',
    sellPrice: 850,
  }),
  createItem({
    id: 'arm_r1_mut',
    legacyId: 27,
    genre: 'arm',
    route: 'r1',
    name: '古代の軌道レーザー砲',
    sellPrice: 2200,
    isMutation: true,
  }),
  createItem({
    id: 'arm_r2_base',
    legacyId: 28,
    genre: 'arm',
    route: 'r2',
    name: '古代兵器の残骸コア',
    buyPrice: 3000,
    sellPrice: 4400,
    unlockPhase: 3,
    rebuild: {
      to: 'arm_r2_final',
      unlockSold: 10,
      mutation: { itemId: 'arm_r2_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'arm_r2_final',
    legacyId: 29,
    genre: 'arm',
    route: 'r2',
    name: '重力バリア発生器',
    sellPrice: 11500,
  }),
  createItem({
    id: 'arm_r2_mut',
    legacyId: 30,
    genre: 'arm',
    route: 'r2',
    name: '殲滅型自律ドローン',
    sellPrice: 26000,
    isMutation: true,
  }),
  createItem({
    id: 'arm_sp_base',
    legacyId: 31,
    genre: 'arm',
    route: 'special',
    name: '破損した高出力砲身',
    buyPrice: 600,
    sellPrice: 850,
    unlockPhase: 2,
    rebuild: { to: 'arm_sp_step1', unlockSold: 10 },
  }),
  createItem({
    id: 'arm_sp_step1',
    legacyId: 32,
    genre: 'arm',
    route: 'special',
    name: '高密度プラズマライフル',
    sellPrice: 2000,
    rebuild: { to: 'arm_sp_step2', unlockSold: 15 },
  }),
  createItem({
    id: 'arm_sp_step2',
    legacyId: 33,
    genre: 'arm',
    route: 'special',
    name: '位相転移型重装甲',
    sellPrice: 4800,
    rebuild: {
      to: 'arm_sp_final',
      unlockSold: 20,
      mutation: { itemId: 'arm_sp_mut', baseRate: 0.15 },
    },
  }),
  createItem({
    id: 'arm_sp_final',
    legacyId: 34,
    genre: 'arm',
    route: 'special',
    name: '恒星要塞級迎撃システム',
    sellPrice: 11800,
  }),
  createItem({
    id: 'arm_sp_mut',
    legacyId: 35,
    genre: 'arm',
    route: 'special',
    name: '次元断裂型兵装',
    sellPrice: 22000,
    isMutation: true,
  }),

  // =========================================================================
  // ガジェット (gad)
  // =========================================================================
  createItem({
    id: 'gad_r1_base',
    legacyId: 36,
    genre: 'gad',
    route: 'r1',
    name: '壊れた旧型端末',
    buyPrice: 40,
    sellPrice: 65,
    unlockPhase: 1,
    rebuild: { to: 'gad_r1_mid', unlockSold: 10 },
  }),
  createItem({
    id: 'gad_r1_mid',
    legacyId: 37,
    genre: 'gad',
    route: 'r1',
    name: 'リアルタイム翻訳機',
    sellPrice: 150,
    rebuild: {
      to: 'gad_r1_final',
      unlockSold: 15,
      mutation: { itemId: 'gad_r1_mut', baseRate: 0.2 },
    },
  }),
  createItem({
    id: 'gad_r1_final',
    legacyId: 38,
    genre: 'gad',
    route: 'r1',
    name: '家庭用AI執事',
    sellPrice: 450,
  }),
  createItem({
    id: 'gad_r1_mut',
    legacyId: 39,
    genre: 'gad',
    route: 'r1',
    name: 'ホログラム歌姫ユニット',
    sellPrice: 1050,
    isMutation: true,
  }),
  createItem({
    id: 'gad_r2_base',
    legacyId: 40,
    genre: 'gad',
    route: 'r2',
    name: '量子演算チップ',
    buyPrice: 1800,
    sellPrice: 2600,
    unlockPhase: 3,
    rebuild: {
      to: 'gad_r2_final',
      unlockSold: 10,
      mutation: { itemId: 'gad_r2_mut', baseRate: 0.2 },
    },
  }),
  createItem({
    id: 'gad_r2_final',
    legacyId: 41,
    genre: 'gad',
    route: 'r2',
    name: '個人用ワープ通信機',
    sellPrice: 6800,
  }),
  createItem({
    id: 'gad_r2_mut',
    legacyId: 42,
    genre: 'gad',
    route: 'r2',
    name: 'ポケット次元倉庫',
    sellPrice: 16000,
    isMutation: true,
  }),
  createItem({
    id: 'gad_sp_base',
    legacyId: 43,
    genre: 'gad',
    route: 'special',
    name: '故障した量子測定器',
    buyPrice: 450,
    sellPrice: 650,
    unlockPhase: 2,
    rebuild: { to: 'gad_sp_step1', unlockSold: 10 },
  }),
  createItem({
    id: 'gad_sp_step1',
    legacyId: 44,
    genre: 'gad',
    route: 'special',
    name: '高精度探査ビーコン',
    sellPrice: 1550,
    rebuild: { to: 'gad_sp_step2', unlockSold: 15 },
  }),
  createItem({
    id: 'gad_sp_step2',
    legacyId: 45,
    genre: 'gad',
    route: 'special',
    name: '並行世界観測端末',
    sellPrice: 3700,
    rebuild: {
      to: 'gad_sp_final',
      unlockSold: 20,
      mutation: { itemId: 'gad_sp_mut', baseRate: 0.18 },
    },
  }),
  createItem({
    id: 'gad_sp_final',
    legacyId: 46,
    genre: 'gad',
    route: 'special',
    name: '因果律演算コンピュータ',
    sellPrice: 9000,
  }),
  createItem({
    id: 'gad_sp_mut',
    legacyId: 47,
    genre: 'gad',
    route: 'special',
    name: '無限分岐型ホログラム端末',
    sellPrice: 17000,
    isMutation: true,
  }),
]);
