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
  debt: 10000,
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
  stockByRoute: Object.freeze<Record<TraderRoute, Readonly<{ min: number; max: number }>>>({
    e1: Object.freeze({ min: 6, max: 8 }),
    e2: Object.freeze({ min: 4, max: 6 }),
  }),
});

export interface SalvageOutcomeWeights {
  readonly base1?: number;
  readonly base2?: number;
  readonly legacyJunk?: number;
  readonly processed?: number;
  readonly final?: number;
  readonly mutation?: number;
}

export type SalvageOutcomeId =
  | 'base1'
  | 'base2'
  | 'legacyJunk'
  | 'processed'
  | 'final'
  | 'mutation';

export interface SalvageZoneConfig {
  readonly unlockFacilityLevel: number;
  readonly dispatchCost: number;
  readonly outcomes: SalvageOutcomeWeights;
}

export const SALVAGE_CONFIG = Object.freeze({
  unlockPhase: 3 as PhaseNumber,
  maxMissionSlots: 3,
  dockCapacity: 10,
  mutationChanceByFacilityLevel: Object.freeze([0, 0, 0.02, 0.05] as const),
  rewardQtyByOutcome: Object.freeze<Record<SalvageOutcomeId, readonly [number, number]>>({
    base1: Object.freeze([2, 3] as const),
    base2: Object.freeze([2, 3] as const),
    legacyJunk: Object.freeze([2, 3] as const),
    processed: Object.freeze([1, 2] as const),
    final: Object.freeze([1, 1] as const),
    mutation: Object.freeze([1, 1] as const),
  }),
  zones: Object.freeze<Record<SalvageZoneId, SalvageZoneConfig>>({
    nearbyDebris: Object.freeze({
      unlockFacilityLevel: 1,
      dispatchCost: 200,
      outcomes: Object.freeze({ base1: 0.55, base2: 0.35, legacyJunk: 0.1 }),
    }),
    derelictResearch: Object.freeze({
      unlockFacilityLevel: 2,
      dispatchCost: 800,
      outcomes: Object.freeze({ base1: 0.3, base2: 0.4, processed: 0.3 }),
    }),
    deepRuin: Object.freeze({
      unlockFacilityLevel: 3,
      dispatchCost: 2500,
      outcomes: Object.freeze({ base2: 0.2, processed: 0.4, final: 0.25, mutation: 0.15 }),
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
    baseCustomers: 14,
    maxPurchaseQty: 1,
    marketCaps: Object.freeze({ r1: 10, special: 0, shopMid: 0, r2: 0 }),
    debtTotal: 10000,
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
    baseCustomers: 20,
    maxPurchaseQty: 2,
    marketCaps: Object.freeze({ r1: 12, special: 6, shopMid: 0, r2: 0 }),
    requiredTotalSales: 100000,
    requiredDiscovered: 14,
    examFee: 10000,
  }),
  3: Object.freeze({
    id: 3,
    kind: 'exam',
    code: 'RANK F',
    rankLabel: 'ランクF',
    nextRankLabel: 'ランクE',
    title: 'ランクE 昇格審査',
    rewardSummary: '報酬: 新たな店舗・自動陳列ドローン解禁',
    baseCustomers: 25,
    maxPurchaseQty: 2,
    marketCaps: Object.freeze({ r1: 14, special: 8, shopMid: 0, r2: 0 }),
    requiredTotalSales: 200000,
    requiredDiscovered: 22,
    examFee: 20000,
  }),
  4: Object.freeze({
    id: 4,
    kind: 'exam',
    code: 'RANK E',
    rankLabel: 'ランクE',
    nextRankLabel: 'ランクD',
    title: 'ランクD 昇格審査',
    rewardSummary: '報酬: 新たな店舗・定期行商 深域便・亜空間マーケティング解禁',
    baseCustomers: 30,
    maxPurchaseQty: 2,
    marketCaps: Object.freeze({ r1: 16, special: 8, shopMid: 8, r2: 0 }),
    requiredTotalSales: 330000,
    requiredDiscovered: 32,
    examFee: 28000,
  }),
  5: Object.freeze({
    id: 5,
    kind: 'exam',
    code: 'RANK D',
    rankLabel: 'ランクD',
    nextRankLabel: 'ランクC',
    title: 'ランクC 昇格審査',
    rewardSummary: '報酬: ランク2素材(R2)・新たな店舗解禁',
    baseCustomers: 36,
    maxPurchaseQty: 3,
    marketCaps: Object.freeze({ r1: 18, special: 10, shopMid: 10, r2: 0 }),
    requiredTotalSales: 750000,
    requiredDiscovered: 44,
    examFee: 65000,
  }),
  6: Object.freeze({
    id: 6,
    kind: 'exam',
    code: 'RANK C',
    rankLabel: 'ランクC',
    nextRankLabel: 'ランクB',
    title: 'ランクB 昇格審査',
    rewardSummary: '報酬: 量子量産モジュール解禁・市場規模拡大',
    baseCustomers: 42,
    maxPurchaseQty: 3,
    marketCaps: Object.freeze({ r1: 22, special: 12, shopMid: 12, r2: 4 }),
    requiredTotalSales: 1650000,
    requiredDiscovered: 58,
    examFee: 150000,
  }),
  7: Object.freeze({
    id: 7,
    kind: 'exam',
    code: 'RANK B',
    rankLabel: 'ランクB',
    nextRankLabel: 'ランクA',
    title: 'ランクA 昇格審査',
    rewardSummary: '報酬: 星間交易ルート買収の解禁',
    baseCustomers: 48,
    maxPurchaseQty: 3,
    marketCaps: Object.freeze({ r1: 26, special: 14, shopMid: 14, r2: 6 }),
    requiredTotalSales: 3600000,
    requiredDiscovered: 72,
    examFee: 350000,
  }),
  8: Object.freeze({
    id: 8,
    kind: 'buyout',
    code: 'RANK A',
    rankLabel: 'ランクA',
    nextRankLabel: '星間交易オーナー',
    title: '星間交易ルート買収',
    rewardSummary: '報酬: クリア＆エンドレス営業解放',
    baseCustomers: 55,
    maxPurchaseQty: 3,
    marketCaps: Object.freeze({ r1: 30, special: 16, shopMid: 16, r2: 8 }),
    routePrice: 3500000,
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
  baseCustomers: 60,
  maxPurchaseQty: 3,
  marketCaps: Object.freeze({ r1: 30, special: 16, shopMid: 16, r2: 8 }),
});

export const MARKET_CONFIG = Object.freeze({
  saturationMin: 0,
  saturationMax: 100,
  saturationGainPerSold: 1.5,
  saturationRecoverOtherPerSold: 1.0,
  saturationDailyRecovery: 30,
  turnoverMin: 0.3,
  turnoverSaturationFactor: 0.007,
  turnoverBuyProbExponent: 0.7,
  turnoverExtraQtyFactor: 1.0,
  baseBuyProbability: 0.8,
  marketingCustomerBonusPerLv: 0.15,
  marketingBuyProbBonusPerLv: 0.05,
  droneSaturationSwitchThreshold: 0.85,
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
    3: 140,
    4: 165,
    5: 195,
    6: 225,
    7: 260,
    8: 300,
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
  morningTargetQty: 20,
  realtimeTargetQty: 20,
  defaultTargetQty: 20,
  minTargetQty: 1,
  maxTargetQty: 999,
  targetQtyPresets: Object.freeze([20, 50] as const),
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