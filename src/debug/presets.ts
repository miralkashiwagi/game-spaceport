/**
 * デバッグ用フェーズプリセット・進行ショートカット・リソース操作（DOM非依存・v2）。
 */
import { AUTO_PRODUCER_MAX_COUNT, BUSTLE_CONFIG, GATE_STAGES } from '../config/balance.ts';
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
    summary: 'Day 5 / 借金残5,000 / 水耕1基・r1主力解放済',
  }),
  Object.freeze({
    id: 'debt_overdue',
    label: '借金延滞中',
    summary: 'Day 31 / 期日超過・残4,000 / 延滞利息確認用',
  }),
  Object.freeze({
    id: 'debt_cleared',
    label: '借金完済直後（0%）',
    summary: 'Day 11 / ビーコン設置 / bio契約・自動生産3基',
  }),
  Object.freeze({
    id: 'gate_1',
    label: 'ゲート20%（Stage 1）',
    summary: 'Day 23 / bio・defense契約 / 自動生産5基',
  }),
  Object.freeze({
    id: 'gate_2',
    label: 'ゲート40%（Stage 2）',
    summary: 'Day 38 / 中宙域6回 / 自動陳列Lv2',
  }),
  Object.freeze({
    id: 'gate_3',
    label: 'ゲート60%（Stage 3）',
    summary: 'Day 58 / 全常設店契約 / 深宙域解放',
  }),
  Object.freeze({
    id: 'gate_4',
    label: 'ゲート80%（Stage 4）',
    summary: 'Day 80 / 設備ほぼ最大 / 深宙域・変異品',
  }),
  Object.freeze({
    id: 'gate_5_clear',
    label: 'クリア後（100%）',
    summary: 'Day 105 / 全設備＆自動生産MAX / [鍵]変異4種',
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
    day: 5,
    cr: 3500,
    debt: 5000,
    debtCleared: false,
    debtRepaidOnDay: null,
    debtEarlyBonusClaimed: false,
    gateStage: 0,
    total: 16500,
    totalRebuilds: 8,
    bestDayRev: 4000,
    bustle: 25,
    traderBeacon: false,
    unlockedShops: { junk: true },
    lv: { shelf: 1, store: 1 },
    autoProducers: { hydroponic: 1 },
    tp: 15,
    tpLv: {},
    salvageExp: 2,
    salvageCounts: { f1: 2, f2: 0, f3: 0 },
    salvageDiscovered: ['food_f1_base', 'med_f1_base'],
    shelf: [
      { id: 'food_r1_mid', q: 12 },
      { id: 'food_r1_base', q: 15 },
      { id: 'gad_r1_base', q: 10 },
    ],
    inv: {
      med_r1_base: 8,
      arm_r1_base: 6,
      food_f1_base: 5,
      food_g_base: 6,
      gad_g_base: 4,
      food_p1_base: 6,
    },
    sold: {
      food_r1_base: 65,
      gad_r1_base: 40,
      food_r1_mid: 18,
      med_r1_base: 22,
      arm_r1_base: 10,
      food_g_base: 8,
    },
    autoMorning: {
      food_r1_base: true,
      gad_r1_base: true,
    },
    seenStories: ['opening', 'first_day_end', 'first_auto_supply', 'first_rebuild_unlock'],
  },

  debt_overdue: {
    day: 31,
    cr: 2500,
    debt: 4000,
    debtCleared: false,
    debtRepaidOnDay: null,
    debtEarlyBonusClaimed: false,
    gateStage: 0,
    total: 28000,
    totalRebuilds: 18,
    bestDayRev: 4800,
    bustle: 30,
    traderBeacon: false,
    unlockedShops: { junk: true },
    lv: { shelf: 1, store: 2 },
    autoProducers: { hydroponic: 1, solar: 1 },
    tp: 20,
    tpLv: {},
    salvageExp: 3,
    salvageCounts: { f1: 3, f2: 0, f3: 0 },
    salvageDiscovered: ['food_f1_base', 'gad_f1_base'],
    shelf: [
      { id: 'food_r1_mid', q: 12 },
      { id: 'gad_r1_mid', q: 10 },
      { id: 'food_f1_base', q: 12 },
    ],
    inv: {
      food_r1_base: 12,
      gad_r1_base: 10,
      med_r1_base: 8,
      arm_r1_base: 6,
      food_p1_base: 10,
      gad_p1_base: 8,
    },
    sold: {
      food_r1_base: 95,
      gad_r1_base: 75,
      food_r1_mid: 28,
      gad_r1_mid: 18,
      med_r1_base: 34,
      food_f1_base: 20,
    },
    autoMorning: {
      food_r1_base: true,
      gad_r1_base: true,
    },
    seenStories: ['opening', 'first_day_end', 'first_auto_supply', 'first_rebuild_unlock'],
  },

  debt_cleared: {
    day: 11,
    cr: 8000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 10,
    debtEarlyBonusClaimed: true,
    gateStage: 0,
    total: 52000,
    totalRebuilds: 35,
    bestDayRev: 8500,
    bustle: 40,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true },
    lv: { shelf: 2, store: 2, reactor: 1, drone: 1 },
    autoProducers: { hydroponic: 2, solar: 1 },
    tp: 40,
    tpLv: { techCraft: 1 },
    salvageExp: 12,
    salvageCounts: { f1: 5, f2: 0, f3: 0 },
    salvageDiscovered: ['food_f1_base', 'med_f1_base', 'gad_f1_base', 'arm_f1_base'],
    shelf: [
      { id: 'food_r1_final', q: 10 },
      { id: 'food_f1_mid', q: 10 },
      { id: 'med_d1_base', q: 12 },
      { id: 'gad_r1_mid', q: 10 },
    ],
    inv: {
      food_r1_base: 15,
      med_r1_base: 12,
      gad_r1_base: 12,
      arm_r1_base: 8,
      food_f1_base: 10,
      med_f1_base: 8,
      food_p1_base: 10,
      gad_p1_base: 6,
    },
    sold: {
      food_r1_base: 120,
      food_r1_mid: 65,
      food_r1_final: 12,
      gad_r1_base: 80,
      gad_r1_mid: 20,
      med_r1_base: 62,
      food_f1_base: 45,
      food_f1_mid: 14,
      med_d1_base: 20,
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
    day: 23,
    cr: 35000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 10,
    debtEarlyBonusClaimed: true,
    gateStage: 1,
    total: 280000,
    totalRebuilds: 95,
    bestDayRev: 24000,
    bustle: 55,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true, defense: true },
    lv: { shelf: 2, store: 3, reactor: 2, scan: 1, mkt: 1, drone: 1, probe: 1 },
    autoProducers: { hydroponic: 2, solar: 2, scrap: 1 },
    tp: 65,
    tpLv: { techCraft: 3, techEnergy: 1, techReputation: 1 },
    salvageExp: 16,
    salvageCounts: { f1: 7, f2: 2, f3: 0 },
    salvageDiscovered: [
      'food_f1_base',
      'med_f1_base',
      'gad_f1_base',
      'arm_f1_base',
      'food_f2_base',
      'med_f2_base',
    ],
    shelf: [
      { id: 'food_r1_final', q: 15 },
      { id: 'med_d1_mid', q: 12 },
      { id: 'food_f1_final', q: 10 },
      { id: 'gad_d1_mid', q: 10 },
    ],
    inv: {
      food_r1_base: 12,
      food_r1_mid: 12,
      med_r1_final: 6,
      gad_r1_final: 6,
      arm_r1_final: 6,
      food_d1_base: 18,
      med_d1_base: 15,
      gad_d1_base: 10,
      gad_d2_base: 12,
      arm_d2_base: 10,
      food_p1_base: 14,
      gad_p1_base: 8,
      food_g_base: 10,
      med_f1_mid: 6,
    },
    sold: {
      food_r1_base: 220,
      food_r1_mid: 155,
      food_r1_final: 85,
      med_r1_base: 110,
      gad_r1_base: 130,
      arm_r1_base: 75,
      med_d1_base: 110,
      med_d1_mid: 42,
      food_f1_base: 95,
      food_f1_mid: 65,
      food_f1_final: 24,
      gad_d1_base: 60,
    },
    autoMorning: {
      food_r1_base: true,
      med_d1_base: true,
      gad_d1_base: true,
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
    day: 38,
    cr: 180000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 10,
    debtEarlyBonusClaimed: true,
    gateStage: 2,
    total: 1250000,
    totalRebuilds: 210,
    bestDayRev: 68000,
    bustle: 70,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true, defense: true },
    lv: { shelf: 3, store: 4, reactor: 3, scan: 2, mkt: 2, drone: 2, probe: 1 },
    autoProducers: { hydroponic: 3, solar: 2, scrap: 2, nano: 1 },
    tp: 140,
    tpLv: { techCraft: 7, techEnergy: 3, techReputation: 3, techMutation: 2 },
    salvageExp: 25,
    salvageCounts: { f1: 8, f2: 6, f3: 0 },
    salvageDiscovered: [
      'food_f1_base',
      'med_f1_base',
      'gad_f1_base',
      'arm_f1_base',
      'food_f2_base',
      'med_f2_base',
      'gad_f2_base',
      'arm_f2_base',
    ],
    shelf: [
      { id: 'med_d1_final', q: 14 },
      { id: 'gad_d2_final', q: 12 },
      { id: 'food_f2_mid', q: 12 },
      { id: 'med_e1_mid', q: 10 },
      { id: 'arm_d2_mid', q: 10 },
    ],
    inv: {
      food_r1_base: 15,
      med_d1_base: 12,
      food_d1_final: 10,
      gad_d1_final: 8,
      arm_d1_final: 8,
      food_d2_base: 20,
      med_d2_base: 18,
      gad_d2_base: 20,
      arm_d2_base: 16,
      food_f2_base: 10,
      gad_f2_base: 8,
      med_e1_base: 10,
      food_p1_final: 10,
      gad_p1_final: 8,
      med_p1_base: 8,
      food_r1_mut: 3,
    },
    sold: {
      food_r1_base: 320,
      med_d1_base: 210,
      med_d1_mid: 160,
      med_d1_final: 75,
      gad_d2_base: 170,
      gad_d2_mid: 90,
      arm_d2_base: 120,
      food_f2_base: 75,
      food_f2_mid: 38,
      med_e1_base: 65,
      food_r1_final: 140,
    },
    extraDisc: ['food_e1_base', 'gad_e1_base', 'arm_e1_base', 'med_d1_mut_a'],
    autoMorning: {
      food_r1_base: true,
      med_d1_base: true,
      gad_d2_base: true,
    },
    autoRealtime: {
      food_r1_base: true,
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
    day: 58,
    cr: 900000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 10,
    debtEarlyBonusClaimed: true,
    gateStage: 3,
    total: 5800000,
    totalRebuilds: 420,
    bestDayRev: 240000,
    bustle: 82,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true, defense: true, deepSpace: true },
    lv: { shelf: 3, store: 5, reactor: 4, scan: 3, mkt: 3, drone: 2, probe: 2 },
    autoProducers: { hydroponic: 3, solar: 3, scrap: 2, nano: 2, debris: 1 },
    tp: 280,
    tpLv: { techCraft: 14, techEnergy: 6, techReputation: 5, techMutation: 4 },
    salvageExp: 45,
    salvageCounts: { f1: 10, f2: 10, f3: 0 },
    salvageDiscovered: [
      'food_f1_base',
      'med_f1_base',
      'gad_f1_base',
      'arm_f1_base',
      'food_f2_base',
      'med_f2_base',
      'gad_f2_base',
      'arm_f2_base',
    ],
    shelf: [
      { id: 'food_r2_mid', q: 15 },
      { id: 'gad_d2_final', q: 15 },
      { id: 'gad_f2_final', q: 12 },
      { id: 'med_e2_mid', q: 10 },
      { id: 'arm_r2_mid', q: 12 },
    ],
    inv: {
      med_d1_base: 12,
      gad_d2_base: 15,
      food_r2_base: 30,
      med_r2_base: 24,
      gad_r2_base: 25,
      arm_r2_base: 20,
      food_r2_final: 6,
      med_r2_final: 6,
      gad_r2_final: 6,
      arm_r2_final: 6,
      food_d2_final: 10,
      arm_d2_final: 8,
      med_e2_base: 10,
      gad_f2_mut_a: 4,
      med_d1_mut_a: 4,
      arm_p2_base: 8,
    },
    sold: {
      food_r1_base: 450,
      med_d1_base: 340,
      gad_d2_base: 310,
      gad_d2_mid: 180,
      food_r2_base: 190,
      gad_r2_base: 160,
      arm_d2_base: 220,
      gad_f2_base: 155,
      med_e2_base: 75,
      food_r2_mid: 65,
      arm_r2_mid: 45,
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
    day: 80,
    cr: 4500000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 10,
    debtEarlyBonusClaimed: true,
    gateStage: 4,
    total: 24000000,
    totalRebuilds: 780,
    bestDayRev: 750000,
    bustle: 90,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true, defense: true, deepSpace: true },
    lv: { shelf: 4, store: 6, reactor: 5, scan: 4, mkt: 4, drone: 2, probe: 2 },
    autoProducers: { hydroponic: 4, solar: 4, scrap: 3, nano: 3, debris: 2 },
    tp: 600,
    tpLv: { techCraft: 24, techEnergy: 10, techReputation: 8, techMutation: 6 },
    salvageExp: 75,
    salvageCounts: { f1: 12, f2: 14, f3: 5 },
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
      { id: 'gad_r2_final', q: 16 },
      { id: 'med_e2_final', q: 14 },
      { id: 'food_f3_final', q: 10 },
      { id: 'gad_f3_mid', q: 12 },
      { id: 'food_r2_mut', q: 6 },
      { id: 'med_e2_mut_a', q: 5 },
    ],
    inv: {
      food_f3_base: 12,
      med_f3_base: 10,
      gad_f3_base: 10,
      arm_f3_base: 8,
      food_f3_mid: 4,
      med_f3_mid: 4,
      arm_f3_mid: 4,
      food_r2_base: 35,
      med_r2_base: 30,
      gad_r2_base: 30,
      arm_r2_base: 25,
      food_e2_base: 12,
      med_e2_base: 12,
      gad_e2_base: 10,
      arm_p2_final: 6,
      gad_d2_mut_a: 5,
      gad_f2_mut_a: 4,
      arm_d2_mut: 4,
    },
    sold: {
      food_r2_base: 380,
      food_r2_mid: 310,
      gad_r2_base: 340,
      gad_r2_mid: 210,
      med_r2_base: 260,
      arm_r2_base: 220,
      food_f3_base: 95,
      gad_f3_base: 85,
      med_e2_base: 160,
      med_e2_mid: 90,
      gad_r2_final: 120,
      med_e2_final: 70,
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
      gad_r2_base: true,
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
    day: 105,
    cr: 12000000,
    debt: 0,
    debtCleared: true,
    debtRepaidOnDay: 10,
    debtEarlyBonusClaimed: true,
    gateStage: 5,
    end: true,
    clearDay: 103,
    total: 85000000,
    totalRebuilds: 1350,
    bestDayRev: 1850000,
    bustle: 100,
    boomDaysLeft: 2,
    traderBeacon: true,
    unlockedShops: { junk: true, bio: true, defense: true, deepSpace: true },
    lv: { shelf: 4, store: 6, reactor: 5, scan: 5, drone: 2, mkt: 5, probe: 2 },
    autoProducers: {
      hydroponic: AUTO_PRODUCER_MAX_COUNT,
      solar: AUTO_PRODUCER_MAX_COUNT,
      scrap: AUTO_PRODUCER_MAX_COUNT,
      nano: AUTO_PRODUCER_MAX_COUNT,
      debris: AUTO_PRODUCER_MAX_COUNT,
    },
    tp: 1200,
    tpLv: { techCraft: 40, techEnergy: 16, techReputation: 12, techMutation: 9 },
    salvageExp: 160,
    salvageCounts: { f1: 15, f2: 18, f3: 12 },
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
      { id: 'food_f3_mut', q: 3 },
      { id: 'gad_f3_mut', q: 3 },
      { id: 'med_e2_mut_a', q: 8 },
      { id: 'gad_r2_mut_a', q: 8 },
      { id: 'arm_e2_mut', q: 6 },
      { id: 'food_r2_final', q: 18 },
    ],
    inv: {
      med_f3_mut: 2,
      arm_f3_mut: 2,
      food_f3_final: 10,
      gad_f3_final: 8,
      med_f3_final: 8,
      arm_f3_final: 6,
      food_e2_final: 10,
      gad_e2_mut: 5,
      arm_p2_mut_a: 5,
      food_r2_base: 40,
      med_r2_base: 35,
      gad_r2_base: 35,
      arm_r2_base: 30,
      gad_r2_mut_b: 4,
      med_e2_mut_b: 4,
      food_e2_mut: 4,
    },
    sold: {
      food_r2_base: 620,
      food_r2_mid: 450,
      food_r2_final: 340,
      med_r2_base: 480,
      gad_r2_base: 540,
      arm_r2_base: 390,
      med_e2_base: 320,
      food_f3_base: 180,
      gad_f3_base: 165,
      med_f3_base: 140,
      arm_f3_base: 120,
      gad_r2_mut_a: 75,
      med_e2_mut_a: 62,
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
