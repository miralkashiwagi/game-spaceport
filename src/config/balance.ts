/**
 * ゲーム全体のバランス定数・ルール設定。
 * 数値を調整したい場合はこのファイルを変更するだけで全体に反映される。
 */
import type { GameSpeed, PhaseNumber } from '../types.ts';

export const STORAGE_KEY = 'starport_rebuilder_v1';
export const SCHEMA_VERSION = 4;

export const INITIAL_STATE_CONFIG = Object.freeze({
  day: 1,
  credits: 500,
  debt: 3500,
  phase: 1 as PhaseNumber,
  baseShelfSlots: 2,
  baseStorageSlots: 3,
  initialNewsId: 'cargo_convoy',
});

export const BUSINESS_DAY_CONFIG = Object.freeze({
  startMinute: 10 * 60, // 10:00
  totalTicks: 120,
  minutesPerTick: 6, // 120 * 6 = 720分 (10:00 - 22:00)
  tickMsBySpeed: Object.freeze<Record<GameSpeed, number>>({
    1: 85,
    2: 42,
  }),
  customerVarianceMin: 0.8,
  customerVarianceRange: 0.4, // 0.8 .. 1.2
});

export interface MarketCapByRoute {
  readonly r1: number;
  readonly special: number;
  readonly r2: number;
}

interface BasePhaseConfig {
  readonly code: string;
  readonly rankLabel: string;
  readonly nextRankLabel: string | null;
  readonly title: string;
  readonly rewardSummary: string;
  readonly baseCustomers: number;
  readonly maxPurchaseQty: number;
  readonly marketCaps: MarketCapByRoute;
}

export interface DebtPhaseConfig extends BasePhaseConfig {
  readonly id: 1;
  readonly kind: 'debt';
  readonly debtTotal: number;
  readonly partialRepayStep: number;
}

export interface RankExamPhaseConfig extends BasePhaseConfig {
  readonly id: 2 | 3 | 4 | 5 | 6 | 7;
  readonly kind: 'exam';
  readonly requiredTotalSales: number;
  readonly requiredDiscovered: number;
  readonly examFee: number;
}

export interface RouteBuyoutPhaseConfig extends BasePhaseConfig {
  readonly id: 8;
  readonly kind: 'buyout';
  readonly routePrice: number;
}

export interface ClearPhaseConfig extends BasePhaseConfig {
  readonly id: 'clear';
  readonly kind: 'clear';
}

export type PhaseConfig = DebtPhaseConfig | RankExamPhaseConfig | RouteBuyoutPhaseConfig;
export type EffectivePhaseConfig = PhaseConfig | ClearPhaseConfig;

export const PHASE_CONFIG: {
  readonly 1: DebtPhaseConfig;
  readonly 2: RankExamPhaseConfig;
  readonly 3: RankExamPhaseConfig;
  readonly 4: RankExamPhaseConfig;
  readonly 5: RankExamPhaseConfig;
  readonly 6: RankExamPhaseConfig;
  readonly 7: RankExamPhaseConfig;
  readonly 8: RouteBuyoutPhaseConfig;
} = Object.freeze({
  1: Object.freeze({
    id: 1,
    kind: 'debt',
    code: '無認可',
    rankLabel: '無認可（見習い）',
    nextRankLabel: 'ランクG',
    title: '開店資金の返済',
    rewardSummary: '報酬: 正規ショップ認可(ランクG)・全設備＆特殊素材解禁',
    baseCustomers: 14,
    maxPurchaseQty: 1,
    marketCaps: Object.freeze({ r1: 12, special: 0, r2: 0 }),
    debtTotal: 3500,
    partialRepayStep: 500,
  }),
  2: Object.freeze({
    id: 2,
    kind: 'exam',
    code: 'RANK G',
    rankLabel: 'ランクG',
    nextRankLabel: 'ランクF',
    title: 'ランクF 昇格審査',
    rewardSummary: '報酬: 来客増加・市場入荷枠の拡張',
    baseCustomers: 20,
    maxPurchaseQty: 2,
    marketCaps: Object.freeze({ r1: 16, special: 6, r2: 0 }),
    requiredTotalSales: 8000,
    requiredDiscovered: 8,
    examFee: 1500,
  }),
  3: Object.freeze({
    id: 3,
    kind: 'exam',
    code: 'RANK F',
    rankLabel: 'ランクF',
    nextRankLabel: 'ランクE',
    title: 'ランクE 昇格審査',
    rewardSummary: '報酬: 来客増加・市場入荷枠の拡張',
    baseCustomers: 25,
    maxPurchaseQty: 2,
    marketCaps: Object.freeze({ r1: 20, special: 8, r2: 0 }),
    requiredTotalSales: 20000,
    requiredDiscovered: 12,
    examFee: 4000,
  }),
  4: Object.freeze({
    id: 4,
    kind: 'exam',
    code: 'RANK E',
    rankLabel: 'ランクE',
    nextRankLabel: 'ランクD',
    title: 'ランクD 昇格審査',
    rewardSummary: '報酬: 来客増加・客の購入上限3個に増加',
    baseCustomers: 30,
    maxPurchaseQty: 2,
    marketCaps: Object.freeze({ r1: 25, special: 10, r2: 0 }),
    requiredTotalSales: 50000,
    requiredDiscovered: 18,
    examFee: 10000,
  }),
  5: Object.freeze({
    id: 5,
    kind: 'exam',
    code: 'RANK D',
    rankLabel: 'ランクD',
    nextRankLabel: 'ランクC',
    title: 'ランクC 昇格審査',
    rewardSummary: '報酬: ランク2素材(R2)仕入れ解禁・市場枠拡張',
    baseCustomers: 36,
    maxPurchaseQty: 3,
    marketCaps: Object.freeze({ r1: 30, special: 13, r2: 0 }),
    requiredTotalSales: 120000,
    requiredDiscovered: 24,
    examFee: 25000,
  }),
  6: Object.freeze({
    id: 6,
    kind: 'exam',
    code: 'RANK C',
    rankLabel: 'ランクC',
    nextRankLabel: 'ランクB',
    title: 'ランクB 昇格審査',
    rewardSummary: '報酬: 来客増加・R2素材市場入荷枠の増加',
    baseCustomers: 42,
    maxPurchaseQty: 3,
    marketCaps: Object.freeze({ r1: 36, special: 16, r2: 4 }),
    requiredTotalSales: 300000,
    requiredDiscovered: 30,
    examFee: 60000,
  }),
  7: Object.freeze({
    id: 7,
    kind: 'exam',
    code: 'RANK B',
    rankLabel: 'ランクB',
    nextRankLabel: 'ランクA',
    title: 'ランクA 昇格審査',
    rewardSummary: '報酬: 星間交易ルート買収の解禁・市場枠最大',
    baseCustomers: 48,
    maxPurchaseQty: 3,
    marketCaps: Object.freeze({ r1: 42, special: 20, r2: 7 }),
    requiredTotalSales: 700000,
    requiredDiscovered: 36,
    examFee: 150000,
  }),
  8: Object.freeze({
    id: 8,
    kind: 'buyout',
    code: 'RANK A',
    rankLabel: 'ランクA',
    nextRankLabel: '星間交易オーナー',
    title: '星間交易ルート買収',
    rewardSummary: '報酬: クリア＆エンドレス解放（来客60人）',
    baseCustomers: 55,
    maxPurchaseQty: 3,
    marketCaps: Object.freeze({ r1: 50, special: 25, r2: 10 }),
    routePrice: 1000000,
  }),
});

export const CLEAR_PHASE_CONFIG: ClearPhaseConfig = Object.freeze({
  id: 'clear',
  kind: 'clear',
  code: 'OWNER',
  rankLabel: '星間交易オーナー',
  nextRankLabel: null,
  title: '図鑑コンプリート',
  rewardSummary: 'エンドレス営業中（来客60人）',
  baseCustomers: 60,
  maxPurchaseQty: 3,
  marketCaps: Object.freeze({ r1: 50, special: 25, r2: 10 }),
});

export const MARKET_CONFIG = Object.freeze({
  saturationMin: 0,
  saturationMax: 100,
  saturationGainPerSold: 1.5,
  saturationRecoverOtherPerSold: 1.0,
  saturationDailyRecovery: 30,
  turnoverMin: 0.3,
  turnoverSaturationFactor: 0.007,
  baseBuyProbability: 0.9,
  marketingCustomerBonusPerLv: 0.15,
  marketingBuyProbBonusPerLv: 0.04,
  newsIntervalDays: 3,
});

export const REBUILD_ENERGY_CONFIG = Object.freeze({
  baseByPhase: Object.freeze<Record<PhaseNumber, number>>({
    1: 80,
    2: 100,
    3: 110,
    4: 120,
    5: 130,
    6: 145,
    7: 160,
    8: 180,
  }),
  reactorBonusPerLevel: 20,
  maxReactorLevel: 5,
  baseCostPerDifficulty: 8,
  xpPerDifficulty: 10,
  masteryXpPerLevel: 100,
  masteryEnergyReductionPerLevel: 0.02,
  maxMasteryEnergyReduction: 0.3,
  maxMasteryLevel: 15,
});

export const REBUILD_CONFIG = Object.freeze({
  efficiencyStepSold: 100,
  bulkBatchSize: 5,
  scannerMultipliers: Object.freeze([0.05, 0.5, 0.8, 1.0] as const),
});

export const SUPPLY_CONFIG = Object.freeze({
  morningAutoUnlockSold: 100,
  wholesaleUnlockSold: 999,
  realtimeAutoUnlockSold: 999,
  morningTargetQty: 20,
  realtimeTriggerBelow: 10,
  realtimeTargetQty: 20,
});

export const UI_CONFIG = Object.freeze({
  maxLogEntries: 150,
  visibleLogEntries: 70,
  toastDurationMs: 2000,
  confirmArmTimeoutMs: 2500,
  itemIconBasePath: './assets/icons/items',
  itemIconExt: 'svg',
  itemIconSize: 24,
});
