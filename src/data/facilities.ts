/**
 * 設備投資定義。
 * 新規設備を追加する場合はこの配列に定義を追加するだけでUIと購入判定に反映される。
 */
import {
  INITIAL_STATE_CONFIG,
  MARKET_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SALVAGE_CONFIG,
  WAREHOUSE_CONFIG,
} from '../config/balance.ts';
import type { FacilityDef } from '../types.ts';

const maxShelfSlots = INITIAL_STATE_CONFIG.baseShelfSlots + 4;
const maxStorageSlots = WAREHOUSE_CONFIG.maxSlots;
const mktCustPct = Math.round(MARKET_CONFIG.marketingCustomerBonusPerLv * 100);
const mktBuyPt = Math.round(MARKET_CONFIG.marketingBuyProbBonusPerLv * 100);
const salvageMaxSlots = SALVAGE_CONFIG.maxMissionSlots;
const reactorBonusSteps = REBUILD_ENERGY_CONFIG.reactorBonusByLevel.map((b) => `+${b}`).join('/');
const reactorBonusTotal = REBUILD_ENERGY_CONFIG.reactorBonusByLevel.reduce((sum, b) => sum + b, 0);

export const FACILITIES: readonly FacilityDef[] = Object.freeze([
  Object.freeze({
    id: 'shelf',
    name: '陳列棚拡張',
    costs: Object.freeze([800, 2500, 8000, 20000]),
    description: `棚の枠を+1（最大${maxShelfSlots}枠）`,
    allowPhase1FirstLevel: true,
    toggle: null,
  }),
  Object.freeze({
    id: 'store',
    name: '倉庫拡張',
    costs: WAREHOUSE_CONFIG.upgradeCosts,
    description: `倉庫の枠を+1（最大${maxStorageSlots}枠）`,
    allowPhase1FirstLevel: true,
    toggle: null,
  }),
  Object.freeze({
    id: 'scan',
    name: '高精度スキャナ',
    costs: Object.freeze([2000, 6000, 20000]),
    description: '変異率の倍率を強化（基本5%→Lv1:50%／Lv2:80%／Lv3:100%）。OFFで基本値に戻せる',
    allowPhase1FirstLevel: false,
    toggle: Object.freeze({
      stateKey: 'mutOff',
      label: 'スキャナ',
    }),
  }),
  Object.freeze({
    id: 'drone',
    name: '自動陳列ドローン',
    costs: Object.freeze([4000]),
    description: '営業中、棚が売り切れたら同ジャンルの倉庫内最高額品を自動陳列（飽和・ニュース不利・同ジャンル在庫切れ時は需要の高い別ジャンルへ切替、ニュース不利ジャンルは陳列しない・ON/OFF可）',
    allowPhase1FirstLevel: false,
    toggle: Object.freeze({
      stateKey: 'droneOff',
      label: 'ドローン',
    }),
  }),
  Object.freeze({
    id: 'autoSupply',
    name: '自動仕入れ端末',
    costs: Object.freeze([3500, 15000]),
    description: 'Lv1: 朝補充を解放 ／ Lv2: 随時補充（営業中＆リビルド後）を解放。図鑑登録済みのリビルド素材が対象（最終加工品は累計999個販売で解放）',
    allowPhase1FirstLevel: false,
    toggle: null,
  }),
  Object.freeze({
    id: 'reactor',
    name: '工房リアクター',
    costs: Object.freeze([2500, 7000, 18000, 45000, 100000]),
    description: `1日の割り当てEN上限を段階強化（${reactorBonusSteps}、最大+${reactorBonusTotal}）`,
    allowPhase1FirstLevel: false,
    toggle: null,
  }),
  Object.freeze({
    id: 'mkt',
    name: '亜空間マーケティング',
    costs: Object.freeze([2500, 8000, 25000]),
    description: `来客+${mktCustPct}%・購入確率+${mktBuyPt}pt／Lv`,
    allowPhase1FirstLevel: false,
    toggle: null,
  }),
  Object.freeze({
    id: 'salvage',
    name: 'サルベージ探査機',
    costs: Object.freeze([2000, 7000, 22000]),
    description: `宙域サルベージの派遣枠を+1（最大${salvageMaxSlots}枠）。Lv2・Lv3で上位宙域も解禁`,
    allowPhase1FirstLevel: false,
    toggle: null,
  }),
  Object.freeze({
    id: 'massProd',
    name: '量子量産モジュール',
    costs: Object.freeze([30000, 80000, 180000]),
    description: 'リビルド時に確率で成果物+1個ボーナス（Lv1:10%／Lv2:20%／Lv3:30%）',
    allowPhase1FirstLevel: false,
    toggle: null,
  }),
]);
