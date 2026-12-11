/**
 * デバッグ用フェーズプリセット・進行ショートカット・リソース操作（DOM非依存・v2）。
 */
import {
  AUTO_PRODUCER_MAX_COUNT,
  BUSTLE_CONFIG,
  GATE_STAGES,
  SCRAP_PRODUCER_MAX_COUNT,
} from '../config/balance.ts';
import { ITEMS, getItem } from '../data/registry.ts';
import { STORY_BEATS } from '../data/stories.ts';
import {
  getDailyEnergyMax,
  getGatePartRequirementStatus,
  getShelfSlotByItemId,
} from '../engine/selectors.ts';
import { appendLog, createDefaultState, ensureInitialLogs, normalizeState } from '../engine/state.ts';
import type {
  ActionResult,
  AutoProducerId,
  FacilityId,
  GameState,
  GateStage,
  ShelfSlot,
  ShopId,
  StoryBeatId,
  TpUpgradeId,
} from '../types.ts';

export type DebugPresetId =
  | 'debt_mid'
  | 'debt_overdue'
  | 'debt_cleared'
  | 'gate_1'
  | 'gate_2'
  | 'gate_3'
  | 'gate_4'
  | 'gate_5_clear';

export interface DebugPresetMeta {
  readonly id: DebugPresetId;
  readonly label: string;
  readonly summary: string;
}

export const DEBUG_PRESETS: readonly DebugPresetMeta[] = Object.freeze([
  Object.freeze({
    id: 'debt_mid',
    label: '借金返済中盤',
    summary: 'Day 18 / 借金残5,000 / 水耕2基・r1/p1主力',
  }),
  Object.freeze({
    id: 'debt_overdue',
    label: '借金延滞中',
    summary: 'Day 31 / 期日超過・残4,000 / 延滞利息確認用',
  }),
  Object.freeze({
    id: 'debt_cleared',
    label: '借金完済直後（0%）',
    summary: 'Day 22 / 借金完済・ビーコン設置 / 水耕2・ソーラー1',
  }),
  Object.freeze({
    id: 'gate_1',
    label: 'ゲート20%（Stage 1）',
    summary: 'Day 97 / bio契約・水耕5＆ソーラー5・スクラップ1',
  }),
  Object.freeze({
    id: 'gate_2',
    label: 'ゲート40%（Stage 2）',
    summary: 'Day 202 / defense契約・スクラップ2＆菌糸2・Lv14探索',
  }),
  Object.freeze({
    id: 'gate_3',
    label: 'ゲート60%（Stage 3）',
    summary: 'Day 273 / 全常設店契約・加工Lv27・探索Lv17',
  }),
  Object.freeze({
    id: 'gate_4',
    label: 'ゲート80%（Stage 4）',
    summary: 'Day 341 / 自動生産全MAX・TP強化MAX・r2/f3主力',
  }),
  Object.freeze({
    id: 'gate_5_clear',
    label: 'クリア後（100%）',
    summary: 'Day 453 / 全設備・自動生産・TP強化MAX / [鍵]変異4種',
  }),
]);

interface PresetSpec {
  readonly day: number;
  readonly cr: number;
  readonly debt: number;
  readonly debtCleared: boolean;
  readonly debtRepaidOnDay: number | null;
  readonly debtEarlyBonusClaimed: boolean;
  readonly gateStage: GateStage;
  readonly end?: boolean;
  readonly clearDay?: number | null;
  readonly total: number;
  readonly totalRebuilds: number;
  readonly bestDayRev: number;
  readonly bustle: number;
  readonly boomDaysLeft?: number;
  readonly traderBeacon: boolean;
  readonly unlockedShops: Partial<Record<ShopId, boolean>>;
  readonly lv: Partial<Record<FacilityId, number>>;
  readonly autoProducers: Partial<Record<AutoProducerId, number>>;
  readonly tp: number;
  readonly tpLv: Partial<Record<TpUpgradeId, number>>;
  readonly salvageExp: number;
  readonly salvageCounts: { f1: number; f2: number; f3: number };
  readonly salvageDiscovered?: readonly string[];
  readonly shelf: readonly ShelfSlot[];
  readonly inv: Readonly<Record<string, number>>;
  readonly sold: Readonly<Record<string, number>>;
  readonly extraDisc?: readonly string[];
  readonly autoMorning?: Readonly<Record<string, boolean>>;
  readonly autoRealtime?: Readonly<Record<string, boolean>>;
  readonly seenStories: readonly StoryBeatId[];
}

const PRESET_SPECS: Readonly<Record<DebugPresetId, PresetSpec>> = {
  debt_mid: {
    day: 18,
    cr: 1200,
    debt: 5000,
    debtCleared: false,
    debtRepaidOnDay: null,
    debtEarlyBonusClaimed: false,
    gateStage: 0,
    total: 11200,
    totalRebuilds: 35,
    bestDayRev: 1250,
    bustle: 65,
    traderBeacon: false,
    unlockedShops: { junk: true },
    lv: { store: 1 },
    autoProducers: { hydroponic: 2 },
    tp: 5,
    tpLv: {},
    salvageExp: 17,
    salvageCounts: { f1: 17, f2: 0, f3: 0 },
    salvageDiscovered: ['food_f1_base', 'med_f1_base', 'gad_f1_base', 'arm_f1_base'],
    shelf: [
      { id: 'food_p1_mid', q: 12 },
      { id: 'food_r1_mid', q: 12 },
    ],
    inv: {
      food_r1_base: 12,
      gad_r1_base: 10,
      med_r1_base: 8,
      arm_r1_base: 6,
      food_f1_base: 8,
      food_p1_base: 10,
      food_g_base: 4,
    },
    sold: {
      food_r1_base: 70,
      gad_r1_base: 45,
      food_r1_mid: 18,
      med_r1_base: 24,
      food_p1_base: 65,
      food_p1_mid: 15,
      food_f1_base: 18,
    },
    autoMorning: {
      food_r1_base: true,
      gad_r1_base: true,
    },
    seenStories: ['opening', 'first_day_end', 'first_auto_supply', 'first_rebuild_unlock'],
  },

  debt_overdue: {
    day: 31,
    cr: 1500,
    debt: 4000,
    debtCleared: false,
    debtRepaidOnDay: null,
    debtEarlyBonusClaimed: false,
    gateStage: 0,
    total: 18000,
    totalRebuilds: 55,
    bestDayRev: 1600,
    bustle: 45,
    traderBeacon: false,
    unlockedShops: { junk: true },
    lv: { shelf: 1, store: 2 },
    autoProducers: { hydroponic: 2, solar: 1 },
    tp: 15,
    tpLv: { techCraft: 1 },
    salvageExp: 19,
    salvageCounts: { f1: 19, f2: 0, f3: 0 },
    salvageDiscovered: ['food_f1_base', 'med_f1_base', 'gad_f1_base', 'arm_f1_base'],
    shelf: [
      { id: 'food_r1_mid', q: 12 },
      { id: 'food_p1_mid', q: 12 },
      { id: 'gad_r1_mid', q: 10 },
    ],
    inv: {
      food_r1_base: 12,
      gad_r1_base: 10,
      med_r1_base: 8,
      arm_r1_base: 6,
      food_f1_base: 10,
      food_p1_base: 10,
      gad_p1_base: 8,
    },
    sold: {
      food_r1_base: 95,
      gad_r1_base: 75,
      food_r1_mid: 28,
      gad_r1_mid: 18,
      med_r1_base: 34,
      food_p1_base: 80,
      food_f1_base: 24,
    },
    autoMorning: {
      food_r1_base: true,
      gad_r1_base: true,
    },
    seenStories: ['opening', 'first_day_end', 'first_auto_supply', 'first_rebuild_unlock'],
  },

  debt_cleared: {
    day: 22,
    cr: 2500,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 22,
    debtEarlyBonusClaimed: true,
    gateStage: 0,
    total: 16500,
    totalRebuilds: 70,
    bestDayRev: 1800,
    bustle: 70,
    traderBeacon: true,
    unlockedShops: { junk: true },
    lv: { shelf: 1, store: 2, reactor: 1 },
    autoProducers: { hydroponic: 2, solar: 1 },
    tp: 10,
    tpLv: { techCraft: 3 },
    salvageExp: 21,
    salvageCounts: { f1: 21, f2: 0, f3: 0 },
    salvageDiscovered: ['food_f1_base', 'med_f1_base', 'gad_f1_base', 'arm_f1_base'],
    shelf: [
      { id: 'food_p1_mid', q: 14 },
      { id: 'food_r1_mid', q: 12 },
      { id: 'gad_r1_mid', q: 10 },
    ],
    inv: {
      food_r1_base: 15,
      med_r1_base: 12,
      gad_r1_base: 12,
      arm_r1_base: 8,
      food_f1_base: 10,
      med_f1_base: 8,
      food_p1_base: 12,
      gad_p1_base: 8,
    },
    sold: {
      food_r1_base: 110,
      food_r1_mid: 35,
      gad_r1_base: 75,
      gad_r1_mid: 20,
      med_r1_base: 50,
      food_p1_base: 90,
      food_p1_mid: 24,
      food_f1_base: 36,
    },
    autoMorning: {
      food_r1_base: true,
      med_r1_base: true,
      gad_r1_base: true,
    },
    seenStories: [
      'opening',
      'first_day_end',
      'first_auto_supply',
      'first_rebuild_unlock',
      'debt_cleared',
    ],
  },

  gate_1: {
    day: 97,
    cr: 12000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 23,
    debtEarlyBonusClaimed: true,
    gateStage: 1,
    total: 175000,
    totalRebuilds: 1100,
    bestDayRev: 11000,
    bustle: 68,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true },
    lv: { shelf: 1, store: 3, reactor: 1, mkt: 1, probe: 1 },
    autoProducers: { hydroponic: 5, solar: 5, scrap: 1 },
    tp: 20,
    tpLv: { techCraft: 4, techEnergy: 2, techReputation: 1 },
    salvageExp: 91,
    salvageCounts: { f1: 33, f2: 17, f3: 8 },
    salvageDiscovered: [
      'food_f1_base',
      'med_f1_base',
      'gad_f1_base',
      'arm_f1_base',
      'food_f2_base',
      'med_f2_base',
      'gad_f2_base',
      'arm_f2_base',
      'food_f3_base',
      'med_f3_base',
      'gad_f3_base',
      'arm_f3_base',
    ],
    shelf: [
      { id: 'food_r1_final', q: 20 },
      { id: 'med_d1_mid', q: 18 },
      { id: 'gad_g_mid', q: 16 },
    ],
    inv: {
      food_r1_base: 16,
      med_d1_base: 16,
      food_d1_base: 14,
      gad_r1_base: 12,
      food_f1_base: 12,
      arm_f1_base: 10,
      food_f2_base: 8,
      gad_f2_base: 8,
      food_p1_base: 18,
      gad_p1_base: 14,
      food_g_base: 8,
      gad_g_base: 8,
      arm_g_base: 6,
    },
    sold: {
      food_r1_base: 260,
      food_r1_mid: 180,
      food_r1_final: 85,
      gad_r1_base: 180,
      gad_r1_mid: 95,
      med_d1_base: 120,
      med_d1_mid: 45,
      food_f1_base: 110,
      food_f1_mid: 65,
      food_p1_base: 240,
      gad_g_base: 70,
    },
    autoMorning: {
      food_r1_base: true,
      med_d1_base: true,
      gad_r1_base: true,
    },
    seenStories: [
      'opening',
      'first_day_end',
      'first_auto_supply',
      'first_rebuild_unlock',
      'debt_cleared',
      'gate_stage_1',
    ],
  },

  gate_2: {
    day: 202,
    cr: 45000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 23,
    debtEarlyBonusClaimed: true,
    gateStage: 2,
    total: 1120000,
    totalRebuilds: 4400,
    bestDayRev: 38000,
    bustle: 85,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true, defense: true },
    lv: { shelf: 2, store: 5, reactor: 3, scan: 1, mkt: 2, drone: 1, probe: 1 },
    autoProducers: { hydroponic: 5, solar: 5, scrap: SCRAP_PRODUCER_MAX_COUNT, nano: 2 },
    tp: 35,
    tpLv: { techCraft: 11, techEnergy: 4, techReputation: 2, techMutation: 1 },
    salvageExp: 221,
    salvageCounts: { f1: 47, f2: 42, f3: 30 },
    salvageDiscovered: [
      'food_f1_base',
      'med_f1_base',
      'gad_f1_base',
      'arm_f1_base',
      'food_f2_base',
      'med_f2_base',
      'gad_f2_base',
      'arm_f2_base',
      'food_f3_base',
      'med_f3_base',
      'gad_f3_base',
      'arm_f3_base',
    ],
    shelf: [
      { id: 'gad_g_final', q: 18 },
      { id: 'med_d1_final', q: 18 },
      { id: 'gad_d2_final', q: 16 },
      { id: 'food_p1_final', q: 24 },
    ],
    inv: {
      food_r1_base: 18,
      med_d1_base: 18,
      gad_d2_base: 20,
      arm_d2_base: 16,
      food_d2_base: 14,
      med_d2_base: 14,
      food_f2_base: 12,
      gad_f2_base: 12,
      food_f3_base: 10,
      med_e1_base: 10,
      food_p1_base: 20,
      gad_p1_base: 16,
      med_p1_base: 12,
      food_g_base: 12,
      gad_g_base: 12,
      arm_g_base: 10,
      gad_g_mut: 3,
    },
    sold: {
      food_r1_base: 380,
      med_d1_base: 320,
      med_d1_mid: 210,
      med_d1_final: 95,
      gad_d2_base: 240,
      gad_d2_mid: 130,
      arm_d2_base: 150,
      food_g_base: 160,
      gad_g_base: 160,
      arm_g_base: 140,
      food_f2_base: 130,
      food_f3_base: 45,
      food_p1_base: 310,
    },
    extraDisc: ['food_e1_base', 'gad_e1_base', 'arm_e1_base', 'med_d1_mut_a', 'arm_g_mut'],
    autoMorning: {
      food_r1_base: true,
      med_d1_base: true,
      gad_d2_base: true,
    },
    autoRealtime: {
      food_r1_base: true,
      med_d1_base: true,
    },
    seenStories: [
      'opening',
      'first_day_end',
      'first_auto_supply',
      'first_rebuild_unlock',
      'debt_cleared',
      'gate_stage_1',
      'gate_stage_2',
    ],
  },

  gate_3: {
    day: 273,
    cr: 150000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 23,
    debtEarlyBonusClaimed: true,
    gateStage: 3,
    total: 3000000,
    totalRebuilds: 9000,
    bestDayRev: 110000,
    bustle: 90,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true, defense: true, deepSpace: true },
    lv: { shelf: 3, store: 6, reactor: 3, scan: 1, mkt: 3, drone: 2, probe: 2 },
    autoProducers: { hydroponic: 5, solar: 5, scrap: SCRAP_PRODUCER_MAX_COUNT, nano: 2 },
    tp: 40,
    tpLv: { techCraft: 27, techEnergy: 8, techReputation: 6, techMutation: 4 },
    salvageExp: 336,
    salvageCounts: { f1: 87, f2: 60, f3: 43 },
    salvageDiscovered: [
      'food_f1_base',
      'med_f1_base',
      'gad_f1_base',
      'arm_f1_base',
      'food_f2_base',
      'med_f2_base',
      'gad_f2_base',
      'arm_f2_base',
      'food_f3_base',
      'med_f3_base',
      'gad_f3_base',
      'arm_f3_base',
    ],
    shelf: [
      { id: 'gad_d2_final', q: 28 },
      { id: 'arm_d2_final', q: 24 },
      { id: 'med_d1_final', q: 28 },
      { id: 'gad_g_final', q: 24 },
      { id: 'food_r2_mid', q: 24 },
    ],
    inv: {
      med_d1_base: 20,
      gad_d2_base: 24,
      arm_d2_base: 20,
      food_r2_base: 28,
      med_r2_base: 24,
      gad_r2_base: 24,
      arm_r2_base: 20,
      food_f3_base: 14,
      med_f3_base: 12,
      gad_f3_base: 12,
      arm_f3_base: 10,
      med_e2_base: 10,
      gad_f2_mut_a: 4,
      arm_g_final: 8,
      arm_p2_base: 6,
    },
    sold: {
      med_d1_base: 420,
      gad_d2_base: 380,
      gad_d2_mid: 210,
      arm_d2_base: 320,
      food_r2_base: 180,
      food_r2_mid: 75,
      gad_r2_base: 160,
      gad_g_final: 120,
      food_f3_base: 75,
      med_f3_base: 70,
      gad_f3_base: 70,
      arm_f3_base: 65,
    },
    extraDisc: ['food_e2_base', 'gad_e2_base', 'arm_e2_base', 'med_e2_final', 'gad_d2_mut_a'],
    autoMorning: {
      food_r2_base: true,
      gad_r2_base: true,
      gad_d2_base: true,
    },
    autoRealtime: {
      med_d1_base: true,
      gad_d2_base: true,
    },
    seenStories: [
      'opening',
      'first_day_end',
      'first_auto_supply',
      'first_rebuild_unlock',
      'debt_cleared',
      'gate_stage_1',
      'gate_stage_2',
      'gate_stage_3',
    ],
  },

  gate_4: {
    day: 341,
    cr: 1200000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 23,
    debtEarlyBonusClaimed: true,
    gateStage: 4,
    total: 14200000,
    totalRebuilds: 24000,
    bestDayRev: 1300000,
    bustle: 95,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true, defense: true, deepSpace: true },
    lv: { shelf: 4, store: 6, reactor: 5, scan: 4, mkt: 4, drone: 2, probe: 2 },
    autoProducers: {
      hydroponic: AUTO_PRODUCER_MAX_COUNT,
      solar: AUTO_PRODUCER_MAX_COUNT,
      scrap: SCRAP_PRODUCER_MAX_COUNT,
      nano: AUTO_PRODUCER_MAX_COUNT,
      debris: AUTO_PRODUCER_MAX_COUNT,
    },
    tp: 15000,
    tpLv: { techCraft: 50, techEnergy: 20, techReputation: 15, techMutation: 10 },
    salvageExp: 485,
    salvageCounts: { f1: 138, f2: 85, f3: 59 },
    salvageDiscovered: [
      'food_f1_base',
      'med_f1_base',
      'gad_f1_base',
      'arm_f1_base',
      'food_f2_base',
      'med_f2_base',
      'gad_f2_base',
      'arm_f2_base',
      'food_f3_base',
      'med_f3_base',
      'gad_f3_base',
      'arm_f3_base',
    ],
    shelf: [
      { id: 'gad_r2_final', q: 80 },
      { id: 'food_r2_final', q: 80 },
      { id: 'med_r2_mut', q: 40 },
      { id: 'gad_r2_mut_a', q: 35 },
      { id: 'food_r2_mut', q: 30 },
      { id: 'food_f3_final', q: 30 },
    ],
    inv: {
      food_f3_base: 18,
      med_f3_base: 16,
      gad_f3_base: 16,
      arm_f3_base: 14,
      food_f3_mid: 12,
      med_f3_mid: 10,
      gad_f3_mid: 10,
      arm_f3_mid: 10,
      food_r2_base: 40,
      med_r2_base: 35,
      gad_r2_base: 35,
      arm_r2_base: 30,
      gad_d2_base: 40,
      med_e2_base: 14,
      arm_p2_final: 12,
      gad_r2_mut_b: 12,
    },
    sold: {
      food_r2_base: 480,
      food_r2_mid: 380,
      food_r2_final: 220,
      med_r2_base: 360,
      med_r2_mid: 240,
      med_r2_final: 140,
      gad_r2_base: 440,
      gad_r2_mid: 310,
      gad_r2_final: 180,
      arm_r2_base: 320,
      arm_r2_mid: 200,
      arm_r2_final: 110,
      food_f3_base: 125,
      med_f3_base: 115,
      gad_f3_base: 120,
      arm_f3_base: 110,
      food_f3_mid: 48,
      med_f3_mid: 42,
      gad_f3_mid: 45,
      arm_f3_mid: 38,
    },
    extraDisc: [
      'food_r1_mut',
      'gad_r1_mut',
      'food_f1_mut',
      'med_f1_mut',
      'med_d1_mut_a',
      'med_d1_mut_b',
      'gad_r2_mut_a',
      'arm_p2_mut_a',
    ],
    autoMorning: {
      food_r2_base: true,
      med_r2_base: true,
      gad_r2_base: true,
      arm_r2_base: true,
    },
    autoRealtime: {
      food_r2_base: true,
      med_r2_base: true,
      gad_r2_base: true,
      arm_r2_base: true,
    },
    seenStories: [
      'opening',
      'first_day_end',
      'first_auto_supply',
      'first_rebuild_unlock',
      'debt_cleared',
      'gate_stage_1',
      'gate_stage_2',
      'gate_stage_3',
      'gate_stage_4',
    ],
  },

  gate_5_clear: {
    day: 453,
    cr: 35000000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 23,
    debtEarlyBonusClaimed: true,
    gateStage: 5,
    end: true,
    clearDay: 452,
    total: 140000000,
    totalRebuilds: 250000,
    bestDayRev: 2700000,
    bustle: 100,
    boomDaysLeft: 2,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true, defense: true, deepSpace: true },
    lv: { shelf: 4, store: 6, reactor: 5, scan: 5, drone: 2, mkt: 5, probe: 2 },
    autoProducers: {
      hydroponic: AUTO_PRODUCER_MAX_COUNT,
      solar: AUTO_PRODUCER_MAX_COUNT,
      scrap: SCRAP_PRODUCER_MAX_COUNT,
      nano: AUTO_PRODUCER_MAX_COUNT,
      debris: AUTO_PRODUCER_MAX_COUNT,
    },
    tp: 120000,
    tpLv: { techCraft: 50, techEnergy: 20, techReputation: 15, techMutation: 10 },
    salvageExp: 766,
    salvageCounts: { f1: 230, f2: 130, f3: 92 },
    salvageDiscovered: [
      'food_f1_base',
      'med_f1_base',
      'gad_f1_base',
      'arm_f1_base',
      'food_f2_base',
      'med_f2_base',
      'gad_f2_base',
      'arm_f2_base',
      'food_f3_base',
      'med_f3_base',
      'gad_f3_base',
      'arm_f3_base',
    ],
    shelf: [
      { id: 'gad_r2_mut_a', q: 60 },
      { id: 'med_e2_mut_a', q: 45 },
      { id: 'food_r2_mut', q: 60 },
      { id: 'gad_f3_final', q: 50 },
      { id: 'food_f3_mut', q: 8 },
      { id: 'gad_f3_mut', q: 8 },
    ],
    inv: {
      med_f3_mut: 4,
      arm_f3_mut: 4,
      food_f3_final: 24,
      med_f3_final: 20,
      arm_f3_final: 16,
      food_r2_final: 60,
      gad_r2_final: 60,
      med_r2_mut: 40,
      arm_e2_mut: 16,
      arm_p2_mut_a: 12,
      food_r2_base: 50,
      med_r2_base: 45,
      gad_r2_base: 45,
      arm_r2_base: 40,
      gad_r2_mut_b: 18,
      med_e2_mut_b: 12,
    },
    sold: {
      food_r2_base: 880,
      food_r2_mid: 680,
      food_r2_final: 520,
      med_r2_base: 640,
      med_r2_mid: 510,
      med_r2_final: 390,
      gad_r2_base: 790,
      gad_r2_mid: 610,
      gad_r2_final: 480,
      arm_r2_base: 560,
      arm_r2_mid: 420,
      med_e2_base: 340,
      food_f3_base: 220,
      med_f3_base: 195,
      gad_f3_base: 210,
      arm_f3_base: 185,
      food_f3_mid: 95,
      med_f3_mid: 80,
      gad_f3_mid: 88,
      arm_f3_mid: 74,
      gad_r2_mut_a: 140,
      med_e2_mut_a: 110,
    },
    extraDisc: ITEMS.filter(
      (item) => item.tier !== 'mut_b' || item.route === 'd1' || item.route === 'd2' || item.route === 'r2' || item.route === 'e2'
    ).map((item) => item.id),
    autoMorning: {
      food_r2_base: true,
      med_r2_base: true,
      gad_r2_base: true,
      arm_r2_base: true,
    },
    autoRealtime: {
      food_r2_base: true,
      med_r2_base: true,
      gad_r2_base: true,
      arm_r2_base: true,
    },
    seenStories: STORY_BEATS.map((beat) => beat.id),
  },
};

function assertValidItemId(id: string): void {
  if (!getItem(id)) {
    throw new Error(`Invalid debug preset item id: ${id}`);
  }
}

/**
 * 指定フェーズのデバッグ用 GameState を生成して正規化する。
 */
export function createDebugPresetState(presetId: DebugPresetId): GameState {
  const spec = PRESET_SPECS[presetId];
  const meta = DEBUG_PRESETS.find((p) => p.id === presetId);
  const raw = createDefaultState();

  raw.day = spec.day;
  raw.cr = spec.cr;
  raw.debt = spec.debt;
  raw.debtCleared = spec.debtCleared;
  raw.debtRepaidOnDay = spec.debtRepaidOnDay;
  raw.debtEarlyBonusClaimed = spec.debtEarlyBonusClaimed;
  raw.gateStage = spec.gateStage;
  raw.end = Boolean(spec.end);
  raw.clearDay = spec.clearDay ?? null;
  raw.total = spec.total;
  raw.totalRebuilds = spec.totalRebuilds;
  raw.bestDayRev = spec.bestDayRev;
  raw.bustle = spec.bustle;
  raw.boomDaysLeft = spec.boomDaysLeft ?? 0;
  raw.traderBeacon = spec.traderBeacon;
  if (spec.traderBeacon) {
    raw.trader.nextArrivalDay = spec.day + 1;
  }

  for (const [shopId, unlocked] of Object.entries(spec.unlockedShops)) {
    raw.unlockedShops[shopId as ShopId] = Boolean(unlocked);
  }
  for (const [facId, lv] of Object.entries(spec.lv)) {
    if (typeof lv === 'number') {
      raw.lv[facId as FacilityId] = lv;
    }
  }
  for (const [prodId, count] of Object.entries(spec.autoProducers)) {
    if (typeof count === 'number') {
      raw.autoProducers[prodId as AutoProducerId] = count;
    }
  }

  raw.tp = spec.tp;
  for (const [tpId, lv] of Object.entries(spec.tpLv)) {
    if (typeof lv === 'number') {
      raw.tpLv[tpId as TpUpgradeId] = lv;
    }
  }
  raw.en = Number.MAX_SAFE_INTEGER;
  raw.salvageExp = spec.salvageExp;
  raw.salvageCounts = { ...spec.salvageCounts };
  for (const id of spec.salvageDiscovered ?? []) {
    assertValidItemId(id);
    raw.salvageDiscovered[id] = 1;
  }
  raw.marketStock = {};

  raw.shelf = spec.shelf.map((slot) => {
    if (slot.id) assertValidItemId(slot.id);
    return { id: slot.id, q: slot.q };
  });

  raw.inv = {};
  for (const [id, qty] of Object.entries(spec.inv)) {
    assertValidItemId(id);
    raw.inv[id] = qty;
  }

  raw.sold = {};
  for (const [id, qty] of Object.entries(spec.sold)) {
    assertValidItemId(id);
    raw.sold[id] = qty;
  }

  const disc: Record<string, 1> = {};
  for (const slot of raw.shelf) {
    if (slot.id) disc[slot.id] = 1;
  }
  for (const id of Object.keys(raw.inv)) {
    disc[id] = 1;
  }
  for (const id of Object.keys(raw.sold)) {
    disc[id] = 1;
  }
  for (const id of spec.extraDisc ?? []) {
    assertValidItemId(id);
    disc[id] = 1;
  }
  raw.disc = disc;

  if (spec.autoMorning) {
    for (const [id, enabled] of Object.entries(spec.autoMorning)) {
      assertValidItemId(id);
      raw.autoMorning[id] = enabled;
    }
  }
  if (spec.autoRealtime) {
    for (const [id, enabled] of Object.entries(spec.autoRealtime)) {
      assertValidItemId(id);
      raw.autoRealtime[id] = enabled;
    }
  }

  raw.seenStories = [...spec.seenStories];

  const normalized = normalizeState(raw);
  ensureInitialLogs(normalized);
  appendLog(normalized, `[DEBUG] プリセット適用: ${meta?.label ?? presetId}`, 'sys');
  return normalized;
}

/**
 * 次の節目（借金完済、またはゲート次段階修復）に必要な資金・パーツを付与する。
 */
export function prepareNextMilestone(state: GameState): ActionResult {
  if (!state.debtCleared && state.debt > 0) {
    const neededCr = Math.max(0, state.debt - state.cr);
    if (neededCr > 0) {
      state.cr += neededCr;
      appendLog(state, `[DEBUG] 借金完済用資金を付与: +${neededCr.toLocaleString()} CR`, 'sys');
      return {
        ok: true,
        toast: `[DEBUG] 借金完済用の資金 +${neededCr.toLocaleString()} CR を付与しました`,
      };
    }
    return { ok: true, toast: '[DEBUG] 借金完済に必要な資金はすでに揃っています' };
  }

  if (state.gateStage >= 5) {
    return {
      ok: false,
      toast: '[DEBUG] 星間ゲート修復はすでに100%完了しています',
    };
  }

  const nextStageNum = (state.gateStage + 1) as Exclude<GateStage, 0>;
  const stageDef = GATE_STAGES.find((entry) => entry.stage === nextStageNum);
  if (!stageDef) {
    return { ok: false, toast: '[DEBUG] 次のゲート修復段階が見つかりません' };
  }

  const remainingCr = Math.max(0, stageDef.cost - state.gateRepair.creditsPaid);
  const neededCr = Math.max(0, remainingCr - state.cr);
  if (neededCr > 0) {
    state.cr += neededCr;
  }

  const partStatuses = getGatePartRequirementStatus(state, nextStageNum);
  let grantedPartsTotal = 0;

  for (const partStatus of partStatuses) {
    const shortage = Math.max(0, partStatus.required - partStatus.current);
    if (shortage <= 0) continue;

    const targetItemId =
      partStatus.requirement.kind === 'specific'
        ? partStatus.requirement.itemId
        : partStatus.matchingItemIds[0];

    if (!targetItemId || !getItem(targetItemId)) continue;

    const shelfSlot = getShelfSlotByItemId(state, targetItemId);
    if (shelfSlot) {
      shelfSlot.q += shortage;
    } else {
      state.inv[targetItemId] = (state.inv[targetItemId] || 0) + shortage;
    }
    state.disc[targetItemId] = 1;
    grantedPartsTotal += shortage;
  }

  appendLog(
    state,
    `[DEBUG] Stage ${nextStageNum}（${stageDef.name}）準備: +${neededCr.toLocaleString()} CR / パーツ +${grantedPartsTotal}個`,
    'sys'
  );
  return {
    ok: true,
    toast: `[DEBUG] Stage ${nextStageNum}（${stageDef.repairPercent}%）修復用の資金とパーツを付与しました`,
  };
}

export function debugAddCredits(state: GameState, amount: number): ActionResult {
  const add = Math.floor(amount);
  if (!Number.isFinite(amount) || add <= 0) {
    return { ok: false, toast: '[DEBUG] 加算するCRが不正です' };
  }
  state.cr += add;
  appendLog(state, `[DEBUG] 資金付与: +${add.toLocaleString()} CR`, 'sys');
  return { ok: true, toast: `[DEBUG] +${add.toLocaleString()} CR を付与しました` };
}

export function debugAddTp(state: GameState, amount: number): ActionResult {
  const add = Math.floor(amount);
  if (!Number.isFinite(amount) || add <= 0) {
    return { ok: false, toast: '[DEBUG] 加算するTPが不正です' };
  }
  state.tp += add;
  appendLog(state, `[DEBUG] TP付与: +${add.toLocaleString()} TP`, 'sys');
  return { ok: true, toast: `[DEBUG] +${add.toLocaleString()} TP を付与しました` };
}

export function debugRestoreEnergy(state: GameState): ActionResult {
  const maxEn = getDailyEnergyMax(state);
  state.en = maxEn;
  appendLog(state, `[DEBUG] EN全回復: ${state.en}/${maxEn}`, 'sys');
  return { ok: true, toast: `[DEBUG] ENを全回復しました（${state.en}/${maxEn}）` };
}

export function debugMaxBustle(state: GameState): ActionResult {
  state.bustle = BUSTLE_CONFIG.bustleMax;
  state.boomDaysLeft = Math.max(state.boomDaysLeft, BUSTLE_CONFIG.bustleBoomDurationDays[0]);
  appendLog(state, `[DEBUG] 賑わいMAX（ブーム ${state.boomDaysLeft}日）`, 'sys');
  return { ok: true, toast: `[DEBUG] 賑わいMAX＆ブーム状態にしました（${state.boomDaysLeft}日間）` };
}
