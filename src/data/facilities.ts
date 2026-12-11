/**
 * 設備投資定義（v2）。
 * 店舗・工房設備7種を定義する。
 */
import {
  AUTO_PRODUCERS,
  FACILITY_COSTS,
  INITIAL_STATE_CONFIG,
  REBUILD_CONFIG,
  REBUILD_ENERGY_CONFIG,
  SALVAGE_CONFIG,
  WAREHOUSE_CONFIG,
} from '../config/balance.ts';
import type { FacilityDef } from '../types.ts';

const maxShelfSlots = INITIAL_STATE_CONFIG.baseShelfSlots + FACILITY_COSTS.shelf.length;
const maxStorageSlots = WAREHOUSE_CONFIG.maxSlots;
const reactorMaxEn =
  REBUILD_ENERGY_CONFIG.baseMaxEn +
  REBUILD_ENERGY_CONFIG.reactorBonusPerLevel * FACILITY_COSTS.reactor.length;
const scannerBasePct = Math.round(REBUILD_CONFIG.baseMutationRate * 100);
const scannerStepPct = Math.round(REBUILD_CONFIG.scannerBonusPerLevel * 100);
const scannerMaxPct = scannerBasePct + scannerStepPct * FACILITY_COSTS.scan.length;

export const FACILITIES: readonly FacilityDef[] = Object.freeze([
  Object.freeze({
    id: 'shelf',
    name: '陳列棚拡張',
    costs: FACILITY_COSTS.shelf,
    description: `陳列棚を+1枠拡張（初期${INITIAL_STATE_CONFIG.baseShelfSlots}枠→最大${maxShelfSlots}枠）`,
    toggle: null,
  }),
  Object.freeze({
    id: 'store',
    name: '倉庫拡張',
    costs: FACILITY_COSTS.store,
    description: `倉庫枠を+${WAREHOUSE_CONFIG.slotsPerLevel}拡張（初期${WAREHOUSE_CONFIG.baseSlots}枠→最大${maxStorageSlots}枠）`,
    toggle: null,
  }),
  Object.freeze({
    id: 'reactor',
    name: '工房リアクター',
    costs: FACILITY_COSTS.reactor,
    description: `最大EN+${REBUILD_ENERGY_CONFIG.reactorBonusPerLevel}/Lv（初期${REBUILD_ENERGY_CONFIG.baseMaxEn}→最大${reactorMaxEn}）`,
    toggle: null,
  }),
  Object.freeze({
    id: 'scan',
    name: '高精度スキャナ',
    costs: FACILITY_COSTS.scan,
    description: `変異発生率+${scannerStepPct}%/Lv（初期${scannerBasePct}%→最大${scannerMaxPct}%）。OFFで基本値に戻せる`,
    toggle: Object.freeze({
      stateKey: 'mutOff',
      label: 'スキャナ',
    }),
  }),
  Object.freeze({
    id: 'drone',
    name: '自動陳列ドローン',
    costs: FACILITY_COSTS.drone,
    description: 'Lv1: 在庫切れ棚の自動補充 ／ Lv2（ゲート40%で解禁）: 利益優先の自動編成（ON/OFF可）。未納品ゲート素材と重要素材を自動保護',
    requiredGateStageByLevel: Object.freeze([0, 2] as const),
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
    toggle: null,
  }),
  Object.freeze({
    id: 'probe',
    name: '探査ドローン増設',
    costs: FACILITY_COSTS.probe,
    description: `探査機の同時派遣枠を+${SALVAGE_CONFIG.slotsPerProbeLevel}機拡張（初期${SALVAGE_CONFIG.baseMissionSlots}機→最大${SALVAGE_CONFIG.maxMissionSlots}機）`,
    toggle: null,
  }),
]);

export { AUTO_PRODUCERS };
