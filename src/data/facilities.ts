/**
 * 設備投資定義（v2）。
 * 店舗・工房設備8種を定義する。
 */
import {
  AUTO_PRODUCERS,
  FACILITY_COSTS,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SALVAGE_CONFIG,
  WAREHOUSE_CONFIG,
} from '../config/balance.ts';
import type { FacilityDef } from '../types.ts';

const reactorBonusMin = REBUILD_ENERGY_CONFIG.reactorBonusByLevel[0] ?? 0;
const reactorBonusMax =
  REBUILD_ENERGY_CONFIG.reactorBonusByLevel[REBUILD_ENERGY_CONFIG.reactorBonusByLevel.length - 1] ??
  reactorBonusMin;
const reactorMaxEn =
  REBUILD_ENERGY_CONFIG.baseMaxEn +
  REBUILD_ENERGY_CONFIG.reactorBonusByLevel.reduce((sum, bonus) => sum + bonus, 0);
const scannerStepPct = Math.round(REBUILD_CONFIG.scannerBonusPerLevel * 100);
const stabilizerEnDivisor = REBUILD_ENERGY_CONFIG.stabilizerEnDivisor;
const stabilizerEnEfficiencyPct = stabilizerEnDivisor * 100;
const stabilizerSuccessMult = REBUILD_CONFIG.stabilizerSuccessRateMultiplier;

export const FACILITIES: readonly FacilityDef[] = Object.freeze([
  Object.freeze({
    id: 'shelf',
    name: '陳列棚拡張',
    costs: FACILITY_COSTS.shelf,
    description: `陳列棚+1枠`,
    maxDescription: '',
    toggle: null,
  }),
  Object.freeze({
    id: 'store',
    name: '倉庫拡張',
    costs: FACILITY_COSTS.store,
    description: `倉庫枠+${WAREHOUSE_CONFIG.slotsPerLevel}`,
    maxDescription: '',
    toggle: null,
  }),
  Object.freeze({
    id: 'reactor',
    name: '工房リアクター',
    costs: FACILITY_COSTS.reactor,
    description: `最大EN+${reactorBonusMin}〜${reactorBonusMax}/Lv（初期${REBUILD_ENERGY_CONFIG.baseMaxEn}→最大${reactorMaxEn}）`,
    maxDescription: '',
    toggle: null,
  }),
  Object.freeze({
    id: 'scan',
    name: '高精度スキャナ',
    costs: FACILITY_COSTS.scan,
    description: `変異発生率+${scannerStepPct}%/Lv。OFFで基本値に戻せる。`,
    maxDescription: 'OFFで基本値に戻せる。',
    toggle: Object.freeze({
      stateKey: 'mutOff',
      label: 'スキャナ',
    }),
  }),
  Object.freeze({
    id: 'drone',
    name: '自動陳列ドローン',
    costs: FACILITY_COSTS.drone,
    description:
      '在庫切れ棚の自動補充。陳列ルールは個別設定可。',
    requiresDebtCleared: true,
    toggle: Object.freeze({
      stateKey: 'droneOff',
      label: 'ドローン',
    }),
  }),
  Object.freeze({
    id: 'mkt',
    name: '亜空間マーケティング',
    costs: FACILITY_COSTS.mkt,
    description: '来客数アップ・まとめ買い増／Lv',
    maxDescription: '',
    toggle: null,
  }),
  Object.freeze({
    id: 'probe',
    name: '探査ドローン増設',
    costs: FACILITY_COSTS.probe,
    description: `探査機の同時派遣枠を+${SALVAGE_CONFIG.slotsPerProbeLevel}（設備強化で最大${SALVAGE_CONFIG.baseMissionSlots + FACILITY_COSTS.probe.length * SALVAGE_CONFIG.slotsPerProbeLevel}機）`,
    maxDescription: '',
    toggle: null,
  }),
  Object.freeze({
    id: 'stabilizer',
    name: '超精密リビルド安定器',
    costs: FACILITY_COSTS.stabilizer,
    description: `リビルド消費EN効率${stabilizerEnEfficiencyPct}%・最小1EN）・基礎成功率${stabilizerSuccessMult}倍`,
    requiresDebtCleared: true,
    hideWhenLocked: true,
    toggle: null,
  }),
]);

export { AUTO_PRODUCERS };
