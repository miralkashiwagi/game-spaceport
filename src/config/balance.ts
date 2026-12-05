/**
 * ゲーム全体のバランス定数・ルール設定。
 * 数値を調整したい場合はこのファイルを変更するだけで全体に反映される。
 */
import type { GameSpeed, PhaseNumber, SalvageZoneId, ShopId, TraderRoute } from '../types.ts';

export const STORAGE_KEY = 'starport_rebuilder_v1';
export const SCHEMA_VERSION = 1;

export const INITIAL_STATE_CONFIG = Object.freeze({
  day: 1,
  credits: 2000,
  debt: 8000,
  phase: 1 as PhaseNumber,
  baseShelfSlots: 2,
  baseStorageSlots: 3,
  initialNewsId: 'cargo_convoy',
});

export const WAREHOUSE_CONFIG = Object.freeze({
  maxSlots: 28,
  upgradeCosts: Object.freeze([
    800, 1800, 3800, 7500, 15000, 30000, 55000, 95000, 150000, 230000, 340000, 470000, 620000,
    780000, 980000, 1250000, 1550000, 1900000, 2350000, 2850000, 3450000, 4150000, 4950000,
    5850000, 6850000,
  ]),
});

export interface ShopConfig {
  readonly id: ShopId;
  readonly name: string;
}

export const SHOP_CONFIG: readonly ShopConfig[] = Object.freeze([
  Object.freeze({ id: 'junk', name: '辺境ジャンク屋' }),
  Object.freeze({ id: 'bio', name: '星間バイオ・メディカル商会' }),
  Object.freeze({ id: 'defense', name: '軌道軍需払い下げデポ' }),
  Object.freeze({ id: 'deepSpace', name: '古代遺物・深宇宙ブローカー' }),
]);

export const TRADER_CONFIG = Object.freeze({
  cycleDays: 4,
  e1UnlockPhase: 2 as PhaseNumber,
  e2UnlockPhase: 5 as PhaseNumber,
  normalSlotCount: 3,
  stockByRoute: Object.freeze<Record<TraderRoute, Readonly<{ min: number; max: number }>>>({
    e1: Object.freeze({ min: 8, max: 14 }),
    e2: Object.freeze({ min: 8, max: 14 }),
  }),
  bargainCountRange: Object.freeze({ min: 1, max: 2 }),
  earlyBargainStockRange: Object.freeze({ min: 3, max: 6 }),
  lateBargainFStockRange: Object.freeze({ min: 3, max: 5 }),
  lateBargainStepStockRange: Object.freeze({ min: 2, max: 4 }),
  lateBargainMutStockRange: Object.freeze({ min: 1, max: 2 }),
  lateBargainMutChance: 0.15,
  bargainBuyPriceRateRange: Object.freeze({ min: 0.9, max: 1.0 }),
  bargainSellPriceRate: 0.72,
});

export interface SalvageOutcomeWeights {
  readonly f1Base?: number;
  readonly legacyJunk?: number;
  readonly f2Base?: number;
  readonly f2Mid?: number;
  readonly f2Mut?: number;
  readonly f3Base?: number;
  readonly f3Final?: number;
  readonly f3Mut?: number;
}

export type SalvageOutcomeId =
  | 'f1Base'
  | 'legacyJunk'
  | 'f2Base'
  | 'f2Mid'
  | 'f2Mut'
  | 'f3Base'
  | 'f3Final'
  | 'f3Mut';

export interface SalvageZoneConfig {
  readonly unlockFacilityLevel: number;
  readonly durationDays: number;
  readonly dispatchCost: number;
  readonly outcomes: SalvageOutcomeWeights;
}

export const SALVAGE_CONFIG = Object.freeze({
  unlockPhase: 3 as PhaseNumber,
  maxMissionSlots: 3,
  dockCapacity: 10,
  rewardQtyByOutcome: Object.freeze<Record<SalvageOutcomeId, readonly [number, number]>>({
    f1Base: Object.freeze([3, 5] as const),
    legacyJunk: Object.freeze([5, 8] as const),
    f2Base: Object.freeze([3, 4] as const),
    f2Mid: Object.freeze([1, 2] as const),
    f2Mut: Object.freeze([1, 1] as const),
    f3Base: Object.freeze([2, 3] as const),
    f3Final: Object.freeze([1, 1] as const),
    f3Mut: Object.freeze([1, 1] as const),
  }),
  zones: Object.freeze<Record<SalvageZoneId, SalvageZoneConfig>>({
    nearbyDebris: Object.freeze({
      unlockFacilityLevel: 1,
      durationDays: 1,
      dispatchCost: 250,
      outcomes: Object.freeze({ f1Base: 0.65, legacyJunk: 0.35 }),
    }),
    derelictResearch: Object.freeze({
      unlockFacilityLevel: 2,
      durationDays: 2,
      dispatchCost: 1200,
      outcomes: Object.freeze({ f2Base: 0.6, f2Mid: 0.3, f2Mut: 0.1 }),
    }),
    deepRuin: Object.freeze({
      unlockFacilityLevel: 3,
      durationDays: 3,
      dispatchCost: 4000,
      outcomes: Object.freeze({ f3Base: 0.55, f3Final: 0.3, f3Mut: 0.15 }),
    }),
  }),
});

export const RECYCLING_CONFIG = Object.freeze({
  byproductChance: 0.25,
  gMutationUnlockSold: 35,
  byproductMaxRebuildCost: Object.freeze({ by1: 5, by2: 3 }),
});

export const SCAVENGE_CONFIG = Object.freeze({
  triggerCreditsThreshold: 100,
  qtyRange: Object.freeze([4, 6] as const),
});

export const BUSINESS_DAY_CONFIG = Object.freeze({
  startMinute: 10 * 60, // 10:00
  totalTicks: 120,
  minutesPerTick: 6, // 120 * 6 = 720分 (10:00 - 22:00)
  tickMsBySpeed: Object.freeze<Record<GameSpeed, number>>({
    1: 42,
    2: 21,
  }),
  customerVarianceMin: 0.8,
  customerVarianceRange: 0.4, // 0.8 .. 1.2
});

export interface MarketCapByRoute {
  readonly r1: number;
  readonly special: number;
  readonly shopMid: number;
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
  readonly repayCalloutMinDay: number;
  readonly repayCalloutBuffer: number;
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
    rewardSummary: '報酬: 正規ショップ認可(ランクG)・特殊素材・定期行商解禁',
    baseCustomers: 20,
    maxPurchaseQty: 2,
    marketCaps: Object.freeze({ r1: 22, special: 0, shopMid: 0, r2: 0 }),
    debtTotal: 8000,
    partialRepayStep: 1000,
    repayCalloutMinDay: 4,
    repayCalloutBuffer: 2000,
  }),
  2: Object.freeze({
    id: 2,
    kind: 'exam',
    code: 'RANK G',
    rankLabel: 'ランクG',
    nextRankLabel: 'ランクF',
    title: 'ランクF 昇格審査',
    rewardSummary: '報酬: サルベージ探査機・高精度スキャナ解禁',
    baseCustomers: 42,
    maxPurchaseQty: 3,
    marketCaps: Object.freeze({ r1: 46, special: 16, shopMid: 0, r2: 0 }),
    requiredTotalSales: 44000,
    requiredDiscovered: 8,
    examFee: 4500,
  }),
  3: Object.freeze({
    id: 3,
    kind: 'exam',
    code: 'RANK F',
    rankLabel: 'ランクF',
    nextRankLabel: 'ランクE',
    title: 'ランクE 昇格審査',
    rewardSummary: '報酬: 新たな店舗・自動陳列ドローン解禁',
    baseCustomers: 68,
    maxPurchaseQty: 4,
    marketCaps: Object.freeze({ r1: 82, special: 26, shopMid: 0, r2: 0 }),
    requiredTotalSales: 135000,
    requiredDiscovered: 12,
    examFee: 11000,
  }),
  4: Object.freeze({
    id: 4,
    kind: 'exam',
    code: 'RANK E',
    rankLabel: 'ランクE',
    nextRankLabel: 'ランクD',
    title: 'ランクD 昇格審査',
    rewardSummary: '報酬: 新たな店舗・定期行商 深域便・亜空間マーケティング解禁',
    baseCustomers: 112,
    maxPurchaseQty: 6,
    marketCaps: Object.freeze({ r1: 155, special: 44, shopMid: 70, r2: 0 }),
    requiredTotalSales: 880000,
    requiredDiscovered: 20,
    examFee: 40000,
  }),
  5: Object.freeze({
    id: 5,
    kind: 'exam',
    code: 'RANK D',
    rankLabel: 'ランクD',
    nextRankLabel: 'ランクC',
    title: 'ランクC 昇格審査',
    rewardSummary: '報酬: ランク2素材(R2)・新たな店舗解禁',
    baseCustomers: 165,
    maxPurchaseQty: 9,
    marketCaps: Object.freeze({ r1: 240, special: 64, shopMid: 125, r2: 0 }),
    requiredTotalSales: 5800000,
    requiredDiscovered: 35,
    examFee: 190000,
  }),
  6: Object.freeze({
    id: 6,
    kind: 'exam',
    code: 'RANK C',
    rankLabel: 'ランクC',
    nextRankLabel: 'ランクB',
    title: 'ランクB 昇格審査',
    rewardSummary: '報酬: 量子量産モジュール解禁・市場規模拡大',
    baseCustomers: 225,
    maxPurchaseQty: 12,
    marketCaps: Object.freeze({ r1: 330, special: 90, shopMid: 195, r2: 24 }),
    requiredTotalSales: 29000000,
    requiredDiscovered: 49,
    examFee: 650000,
  }),
  7: Object.freeze({
    id: 7,
    kind: 'exam',
    code: 'RANK B',
    rankLabel: 'ランクB',
    nextRankLabel: 'ランクA',
    title: 'ランクA 昇格審査',
    rewardSummary: '報酬: 星間交易ルート買収の解禁',
    baseCustomers: 275,
    maxPurchaseQty: 14,
    marketCaps: Object.freeze({ r1: 410, special: 110, shopMid: 255, r2: 32 }),
    requiredTotalSales: 62000000,
    requiredDiscovered: 66,
    examFee: 1400000,
  }),
  8: Object.freeze({
    id: 8,
    kind: 'buyout',
    code: 'RANK A',
    rankLabel: 'ランクA',
    nextRankLabel: '星間交易オーナー',
    title: '星間交易ルート買収',
    rewardSummary: '報酬: クリア＆エンドレス営業解放',
    baseCustomers: 325,
    maxPurchaseQty: 15,
    marketCaps: Object.freeze({ r1: 480, special: 128, shopMid: 310, r2: 42 }),
    routePrice: 78000000,
  }),
});

export const CLEAR_PHASE_CONFIG: ClearPhaseConfig = Object.freeze({
  id: 'clear',
  kind: 'clear',
  code: 'OWNER',
  rankLabel: '星間交易オーナー',
  nextRankLabel: null,
  title: '図鑑コンプリート',
  rewardSummary: 'エンドレス営業中',
  baseCustomers: 340,
  maxPurchaseQty: 16,
  marketCaps: Object.freeze({ r1: 480, special: 130, shopMid: 300, r2: 44 }),
});

export const BUSTLE_CONFIG = Object.freeze({
  bustleMin: 0,
  bustleMax: 100,
  bustleGainPerSold: 1.8,
  bustleGenreMultipliers: Object.freeze([1.0, 1.2, 1.4, 1.6] as const),
  bustleMaxCustomerBonus: 0.6,
  bustleMaxBuyProbBonus: 0.15,
  bustleDailyCarryoverRate: 0.3,
});

export const MARKET_CONFIG = Object.freeze({
  turnoverBuyProbExponent: 0.7,
  turnoverExtraQtyFactor: 1.0,
  baseBuyProbability: 0.8,
  marketingCustomerBonusPerLv: 0.15,
  marketingBuyProbBonusPerLv: 0.05,
});

export const NEWS_CONFIG = Object.freeze({
  defaultWeight: 10,
  rareWeight: 3,
  historySize: 3,
  initialDurationDays: 3,
  defaultDurationDays: Object.freeze([3, 3] as const),
  calmNewsId: 'calm_port',
  calmChanceAfterEvent: 0.6,
  calmDurationDays: Object.freeze([1, 2] as const),
});

export const REBUILD_ENERGY_CONFIG = Object.freeze({
  baseByPhase: Object.freeze<Record<PhaseNumber, number>>({
    1: 100,
    2: 120,
    3: 220,
    4: 380,
    5: 560,
    6: 760,
    7: 980,
    8: 1220,
  }),
  reactorBonusByLevel: Object.freeze([50, 80, 120, 170, 240] as const),
  baseCostPerDifficulty: 8,
  xpPerDifficulty: 10,
  masteryXpPerLevel: 100,
  masteryEnergyReductionPerLevel: 0.01,
  maxMasteryEnergyReduction: 0.5,
  maxMasteryLevel: 50,
});

export const REBUILD_CONFIG = Object.freeze({
  efficiencyStepPerDifficulty: 25,
  masteryLevelsPerCostReduction: 5,
  scannerMultipliers: Object.freeze([0.05, 0.5, 0.8, 1.0] as const),
  massProdBonusChanceByLevel: Object.freeze([0, 0.1, 0.2, 0.3] as const),
});

export const SUPPLY_CONFIG = Object.freeze({
  feeDiscountStep1Sold: 100,
  feeDiscountStep1Rate: 0.3,
  feeDiscountStep2Sold: 500,
  feeDiscountStep2Rate: 0.6,
  wholesaleUnlockSold: 999,
  morningTargetQty: 50,
  realtimeTargetQty: 50,
  defaultTargetQty: 50,
  minTargetQty: 1,
  maxTargetQty: 999,
  targetQtyPresets: Object.freeze([50, 100, 200] as const),
  autoBuyMarketMarginFeeRate: 0.35,
  autoBuyWholesaleMarginFeeRate: 0.45,
});

export const UI_CONFIG = Object.freeze({
  maxLogEntries: 150,
  visibleLogEntries: 70,
  toastDurationMs: 2000,
  unlockToastDurationMs: 3500,
  confirmArmTimeoutMs: 2500,
  itemIconBasePath: './assets/icons/items',
  itemIconExt: 'svg',
  itemIconSize: 24,
});