/**
 * ゲーム全体のバランス定数・ルール設定。
 * 数値を調整したい場合はこのファイルを変更するだけで全体に反映される。
 */
import type { GameSpeed, PhaseNumber } from '../types.ts';

export const STORAGE_KEY = 'starport_rebuilder_v1';
export const SCHEMA_VERSION = 3;

export const INITIAL_STATE_CONFIG = Object.freeze({
  day: 1,
  credits: 900,
  debt: 20000,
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

export interface Phase1Config {
  readonly id: 1;
  readonly code: string;
  readonly title: string;
  readonly rewardSummary: string;
  readonly baseCustomers: number;
  readonly maxPurchaseQty: number;
  readonly debtTotal: number;
  readonly partialRepayStep: number;
}

export interface Phase2Config {
  readonly id: 2;
  readonly code: string;
  readonly title: string;
  readonly rewardSummary: string;
  readonly baseCustomers: number;
  readonly maxPurchaseQty: number;
  readonly requiredTotalSales: number;
  readonly requiredDiscovered: number;
  readonly examFee: number;
}

export interface Phase3Config {
  readonly id: 3;
  readonly code: string;
  readonly title: string;
  readonly rewardSummary: string;
  readonly baseCustomers: number;
  readonly maxPurchaseQty: number;
  readonly routePrice: number;
}

export type PhaseConfig = Phase1Config | Phase2Config | Phase3Config;

export const PHASE_CONFIG: {
  readonly 1: Phase1Config;
  readonly 2: Phase2Config;
  readonly 3: Phase3Config;
} = Object.freeze({
  1: Object.freeze({
    id: 1,
    code: 'PHASE 1',
    title: '開店資金の返済',
    rewardSummary: '報酬: 正規ショップ認可・設備解放',
    baseCustomers: 16,
    maxPurchaseQty: 1,
    debtTotal: 20000,
    partialRepayStep: 500,
  }),
  2: Object.freeze({
    id: 2,
    code: 'PHASE 2',
    title: 'ランクA昇格',
    rewardSummary: '報酬: ランク2仕入・購入上限3個',
    baseCustomers: 36,
    maxPurchaseQty: 2,
    requiredTotalSales: 50000,
    requiredDiscovered: 10,
    examFee: 10000,
  }),
  3: Object.freeze({
    id: 3,
    code: 'PHASE 3',
    title: '星間交易ルート買収',
    rewardSummary: '報酬: クリア＆エンドレス解放',
    baseCustomers: 54,
    maxPurchaseQty: 3,
    routePrice: 1000000,
  }),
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
  baseByPhase: Object.freeze({ 1: 80, 2: 120, 3: 160 }),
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
  wholesaleUnlockPhase: 2 as PhaseNumber,
  wholesaleUnlockSold: 100,
  wholesalePriceRate: 0.6,
  autoOrderUnlockSold: 999,
  autoOrderTriggerBelow: 10,
  autoOrderBatchQty: 20,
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
