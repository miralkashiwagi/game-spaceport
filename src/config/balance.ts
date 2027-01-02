/**
 * ゲーム全体のバランス定数・ルール設定（v2）。
 * 数値を調整したい場合はこのファイルを変更するだけで全体に反映される。
 */
import type {
  AutoProducerDef,
  AutoProducerId,
  FacilityId,
  GameSpeed,
  GateStage,
  GateStageDef,
  GenreId,
  ItemRoute,
  NewsPhase,
  SalvageZoneId,
  ShopId,
  StoryBeatId,
  TraderRoute,
  WorkshopGrowthKey,
} from '../types.ts';

export const STORAGE_KEY = 'starport_rebuilder_v2';
export const SCHEMA_VERSION = 2;

export const INITIAL_STATE_CONFIG = Object.freeze({
  day: 1,
  credits: 3000,
  debt: 10000,
  partialRepayStep: 1000,
  debtCleared: false,
  gateStage: 0 as GateStage,
  baseShelfSlots: 2,
  baseMaxEn: 100,
  baseCustomers: 12,
  baseMaxPurchaseQty: 2,
  initialNewsId: 'calm_port',
  initialNewsPhase: 'calm' as NewsPhase,
  initialNewsDaysLeft: 2,
});

export const DEBT_CONFIG = Object.freeze({
  total: 10000,
  partialRepayStep: 1000,
  dueDay: 30,
  earlyRepayBonusTiers: Object.freeze([
    Object.freeze({ minDaysRemaining: 10, bonusTp: 50 }),
    Object.freeze({ minDaysRemaining: 8, bonusTp: 45 }),
    Object.freeze({ minDaysRemaining: 6, bonusTp: 40 }),
    Object.freeze({ minDaysRemaining: 4, bonusTp: 35 }),
    Object.freeze({ minDaysRemaining: 2, bonusTp: 30 }),
    Object.freeze({ minDaysRemaining: 1, bonusTp: 25 }),
    Object.freeze({ minDaysRemaining: 0, bonusTp: 20 }),
  ] as const),
  overdueDeductionRate: 0.05,
  overdueDeductionRoundUnit: 10,
  overdueInterestRate: 0.01,
  overdueInterestDailyCap: 100,
});

export const WAREHOUSE_CONFIG = Object.freeze({
  baseSlots: 8,
  slotsPerLevel: 2,
  maxSlots: 18,
  upgradeCosts: Object.freeze([1000, 4000, 12000, 35000, 100000] as const),
});

export const FACILITY_COSTS: Readonly<Record<FacilityId, readonly number[]>> = Object.freeze({
  shelf: Object.freeze([3000, 15000, 80000, 400000] as const),
  store: WAREHOUSE_CONFIG.upgradeCosts,
  reactor: Object.freeze([2500, 12000, 48000, 160000, 500000, 1500000] as const),
  scan: Object.freeze([8000, 28000, 95000, 280000, 750000] as const),
  drone: Object.freeze([20000] as const),
  mkt: Object.freeze([5000, 25000, 110000, 400000, 1200000] as const),
  probe: Object.freeze([8000, 60000] as const),
  stabilizer: Object.freeze([25_000_000] as const),
});

export interface ShopConfig {
  readonly id: ShopId;
  readonly route: Extract<ItemRoute, 'r1' | 'd1' | 'd2' | 'r2'>;
  readonly name: string;
  readonly unlockCost: number;
  readonly description: string;
}

export const SHOP_CONFIG: readonly ShopConfig[] = Object.freeze([
  Object.freeze({
    id: 'junk',
    route: 'r1',
    name: '辺境ジャンク屋',
    unlockCost: 0,
    description: '序盤の基本仕入れ先（初期解放）',
  }),
  Object.freeze({
    id: 'bio',
    route: 'd1',
    name: 'バイオ・メディカル商会',
    unlockCost: 10000,
    description: '食品・薬品（チューニング主力）の専門卸',
  }),
  Object.freeze({
    id: 'defense',
    route: 'd2',
    name: '軌道軍需払い下げデポ',
    unlockCost: 20000,
    description: '機器（高容量セル）・武具（高EXP）の専門卸',
  }),
  Object.freeze({
    id: 'deepSpace',
    route: 'r2',
    name: '深宇宙ブローカー',
    unlockCost: 60000,
    description: '常設店舗の最上位仕入れ先',
  }),
]);

export const TRADER_CONFIG = Object.freeze({
  beaconCost: 2000,
  cycleDaysByGateStage: Object.freeze<Record<GateStage, number>>({
    0: 10,
    1: 8,
    2: 6,
    3: 6,
    4: 5,
    5: 5,
    6: 5,
  }),
  e2UnlockGateStage: 2 as GateStage,
  bothRoutesUnlockGateStage: 4 as GateStage,
  normalSlotCount: 4,
  stockByRoute: Object.freeze<Record<TraderRoute, Readonly<{ min: number; max: number }>>>({
    e1: Object.freeze({ min: 10, max: 15 }),
    e2: Object.freeze({ min: 10, max: 15 }),
  }),
  bargainCountRange: Object.freeze({ min: 1, max: 2 }),
  bargainStockRange: Object.freeze({ min: 3, max: 7 }),
  bargainBuyPriceRateRange: Object.freeze({ min: 0.7, max: 0.85 }),
});

export const MARKET_STOCK_CONFIG = Object.freeze({
  debtRepayingDailyStock: 15,
  dailyStockByGateStage: Object.freeze<Record<GateStage, number>>({
    0: 18,
    1: 24,
    2: 48,
    3: 56,
    4: 66,
    5: 70,
    6: 75,
  }),
});

export interface SalvageZoneConfig {
  readonly id: SalvageZoneId;
  readonly name: string;
  readonly description: string;
  readonly durationDays: number;
  readonly dispatchCost: number;
  readonly unlockLevel: number;
  readonly requiredReturnedZone?: SalvageZoneId;
  readonly requiredReturnedCount?: number;
  readonly qtyCapLevel: number;
  readonly expReward: number;
  readonly normalQtyRange: readonly [number, number];
  readonly deepQtyRange: readonly [number, number];
  readonly deepMidChance: number;
  readonly deepUpperZone: SalvageZoneId | null;
  readonly deepUpperChance: number;
}

export const SALVAGE_CONFIG = Object.freeze({
  baseMissionSlots: 1,
  slotsPerProbeLevel: 1,
  gateStage5MissionSlotBonus: 1,
  maxMissionSlots: 4,
  levelThresholds: Object.freeze([
    0, 9, 20, 35, 53, 75, 100, 128, 159, 193, 230, 270, 312, 356, 402, 450, 499, 549, 599, 650,
  ] as const),
  maxLevel: 20,
  maxNormalQtyRange: Object.freeze([8, 12] as const),
  maxDeepQtyRange: Object.freeze([5, 8] as const),
  gateStage1F1NormalQtyBonus: 3,
  gateStage4F3NormalQtyBonus: 4,
  gateStage4F3DurationDays: 2,
  zones: Object.freeze<Record<SalvageZoneId, SalvageZoneConfig>>({
    f1: Object.freeze({
      id: 'f1',
      name: '近宙域',
      description: 'ステーション外縁・旧連絡航路のデブリ帯。1日で安全に素材を回収できる。',
      durationDays: 1,
      dispatchCost: 150,
      unlockLevel: 1,
      qtyCapLevel: 10,
      expReward: 1,
      normalQtyRange: Object.freeze([3, 5] as const),
      deepQtyRange: Object.freeze([2, 3] as const),
      deepMidChance: 0.25,
      deepUpperZone: 'f2',
      deepUpperChance: 0.05,
    }),
    f2: Object.freeze({
      id: 'f2',
      name: '中宙域',
      description: '大位相嵐の難破船が眠る宙域。豪華客船や護衛艦の残骸から高価値品が出土する。',
      durationDays: 2,
      dispatchCost: 500,
      unlockLevel: 5,
      qtyCapLevel: 15,
      expReward: 3,
      normalQtyRange: Object.freeze([4, 6] as const),
      deepQtyRange: Object.freeze([3, 4] as const),
      deepMidChance: 0.25,
      deepUpperZone: 'f3',
      deepUpperChance: 0.05,
    }),
    f3: Object.freeze({
      id: 'f3',
      name: '深宙域',
      description: '大位相嵐で崩落した旧ゲートの残骸宙域。再起動の鍵となる遺物が眠る。',
      durationDays: 3,
      dispatchCost: 1950,
      unlockLevel: 10,
      requiredReturnedZone: 'f2',
      requiredReturnedCount: 1,
      qtyCapLevel: 20,
      expReward: 6,
      normalQtyRange: Object.freeze([5, 8] as const),
      deepQtyRange: Object.freeze([3, 5] as const),
      deepMidChance: 0.25,
      deepUpperZone: null,
      deepUpperChance: 0.05,
    }),
  }),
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
  bigSaleHighlightAmount: 10000,
  bulkSaleHighlightQty: 5,
});

export const BUSTLE_CONFIG = Object.freeze({
  bustleMin: 0,
  bustleMax: 100,
  bustleGainPerFullDay: 18,
  bustleMinExpectedBuyers: 11,
  bustleExpectedBuyRate: 0.55,
  bustleChargeMaxCustomerBonus: 0.2,
  bustleChargeMaxBuyProbBonus: 0.1,
  bustleBoomCustomerBonus: 0.9,
  bustleBoomBuyProbBonus: 0.35,
  bustleBoomExtraPurchaseQty: 1,
  bustleDailyCarryoverRate: 0.9,
  bustleBoomDurationDays: Object.freeze([2, 3] as const),
  bustlePostBoomValue: 10,
  maxDayFoodCustomerBonus: 80,
  maxDayFoodBuyProbBonus: 25,
});

export const MARKET_CONFIG = Object.freeze({
  baseCustomers: INITIAL_STATE_CONFIG.baseCustomers,
  baseMaxPurchaseQty: INITIAL_STATE_CONFIG.baseMaxPurchaseQty,
  marketingCustomerBonusPerLv: 0.14,
  marketingMaxQtyBonusPerLv: 1, // +1/Lv
  gateStage1CustomerBonus: 0.2,
  gateStage2MaxQtyBonus: 1, // ゲート修復2/6でまとめ買い上限+1
  gateStage5CustomerBonus: 0.2,
  midTierMaxPurchaseRatio: 0.75,
  finalTierMaxPurchaseRatio: 0.5,
  minBuyProbability: 0.05,
  maxBuyProbability: 0.95,
});

export const SHELF_STREAK_CONFIG = Object.freeze({
  demandBonusPerDay: 2,
  maxDemandBonus: 30,
  maxEffectiveDemand: 60,
  maxStreakDays: 15,
  decayDaysPerMissedDay: 2,
});

export const NEWS_CONFIG = Object.freeze({
  historySize: 5,
  calmNewsId: 'calm_port',
  calmDurationDays: Object.freeze([2, 3] as const),
  rumorChanceAfterCalm: 0.8, // 80% -> rumor, 20% -> surprise
  rumorDurationDays: 2,
  activeDurationDays: Object.freeze([2, 3] as const),
  surpriseDurationDays: 1,
  defaultWeight: 10,
  traderSaleNewsId: 'merchant_caravan',
  traderSaleTriggerChance: 0.6,
});

export const REBUILD_ENERGY_CONFIG = Object.freeze({
  baseMaxEn: INITIAL_STATE_CONFIG.baseMaxEn,
  reactorBonusByLevel: Object.freeze([60, 70, 80, 90, 100, 110] as const),
  enCostPerDifficulty: 6, // 難度1=6EN 〜 難度5=30EN
  stabilizerEnDivisor: 10,
});

export const REBUILD_CONFIG = Object.freeze({
  baseSuccessRateAtDifficulty1: 95,
  successRatePenaltyPerDifficulty: 10, // 難度1:95% / 2:85% / 3:75% / 4:65% / 5:55%
  minSuccessRate: 20,
  maxSuccessRate: 100,
  maxDayMedBuffBonus: 60,
  stabilizerSuccessRateMultiplier: 2,
  baseMutationRate: 0.05, // 5%
  branchMutationBaseRate: 0.30, // 再リビルド可能な初期分岐mut用の基礎変異率 30%
  shortBranchMutationBaseRate: 0.20, // 1段階短縮分岐 med_r1_base 用の基礎変異率 20%
  scannerBonusPerLevel: 0.05, // +5%/Lv
  failByproductLowDifficultyMax: 3, // 難度1〜3: g base, 難度4〜5: g mid
  greatSuccessOvercapRatio: 0.75,
  greatSuccessMaxRate: 50,
  tpPointsPerWorkshopExp: 4, // 熟練ポイント制: 4ptごとに工房EXP +1（端数持ち越し）
  tpRewardByDifficulty: Object.freeze<Record<1 | 2 | 3 | 4 | 5, number>>({
    1: 1,
    2: 2,
    3: 3,
    4: 5,
    5: 8,
  }), // 難度別の獲得熟練ポイント
  failTpRewardRate: 0.5, // 失敗時は熟練ポイントを半減（切り捨て）
});

export const WORKSHOP_LEVEL_CONFIG = Object.freeze({
  needTpBase: 30,
  needTpStep: 20,
  materialDiscountLevels: Object.freeze([10, 20] as const),
  growthBagKeys: Object.freeze([
    'enEfficiency',
    'successRate',
    'mutationRate',
    'reputation',
  ] as const satisfies readonly WorkshopGrowthKey[]),
  growthParams: Object.freeze({
    enEfficiency: Object.freeze({ linearCount: 6, step: 5, cap: 50, decay: 0.8 }),
    successRate: Object.freeze({ linearCount: 6, step: 2, cap: 20, decay: 0.8 }),
    mutationRate: Object.freeze({ linearCount: 6, step: 1.5, cap: 15, decay: 0.8 }),
    reputation: Object.freeze({ step: 1.5 }),
  }),
});

export const SCAVENGE_CONFIG = Object.freeze({
  minShopPriceMultiplier: 3, // 解禁済み常設市場の最安仕入れ値 × 3 未満で発動
  grantQty: 3, // G系base品を3個回収
});

export const SUPPLY_CONFIG = Object.freeze({
  autoMorningUnlockSold: 25,
  rebuildUnlockSold: 50,
  rebuildMaterialCountBase: 3,
  rebuildMaterialCountByDifficulty: Object.freeze<Record<1 | 2 | 3 | 4 | 5, number>>({
    1: 2,
    2: 2,
    3: 3,
    4: 3,
    5: 4,
  }),
  rebuildMaterialCountMin: 1,
  rebuildEfficiencyUnlockSold: 100,
  autoRealtimeAndWholesaleUnlockSold: 300,
  normalBuyPriceRate: 0.7, // 売値の70%
  wholesaleBuyPriceRate: 0.55, // 売値の55%
  defaultTargetQty: 20,
  minTargetQty: 1,
  maxTargetQty: 999,
  targetQtyPresets: Object.freeze([10, 20, 50] as const),
});

const USE_EFFECT_ROUTE_BAND = Object.freeze<Record<ItemRoute, 'early' | 'mid' | 'late'>>({
  g: 'mid',
  r1: 'early',
  f1: 'early',
  p1: 'early',
  d1: 'mid',
  e1: 'mid',
  d2: 'mid',
  f2: 'mid',
  r2: 'late',
  e2: 'late',
  f3: 'late',
  p2: 'late',
});

export const USE_EFFECT_DEFAULTS = Object.freeze({
  routeBand: USE_EFFECT_ROUTE_BAND,
  chargeEnByBand: Object.freeze({
    early: Object.freeze({ mid: 50, final: 90 }),
    mid: Object.freeze({ base: 35, mid: 90, final: 150 }),
    late: Object.freeze({ mid: 120, final: 300 }),
  }),
  boostBuzzByBand: Object.freeze({
    early: Object.freeze({ final: Object.freeze({ customerBonus: 30, buyProbBonus: 12 }) }),
    mid: Object.freeze({ final: Object.freeze({ customerBonus: 45, buyProbBonus: 15 }) }),
    late: Object.freeze({ final: Object.freeze({ customerBonus: 65, buyProbBonus: 20 }) }),
  }),
  tuneSuccessByBand: Object.freeze<
    Record<'early' | 'mid' | 'late', Readonly<{ final: number }>>
  >({
    early: Object.freeze({ final: 25 }),
    mid: Object.freeze({ final: 35 }),
    late: Object.freeze({ final: 45 }),
  }),
});

export const ANALYZE_TP_CONFIG = Object.freeze({
  sellPriceDivisor: 40,
  minTp: 1,
});

export const GATE_MAX_STAGE = 6;
export const AUTO_PRODUCER_MAX_COUNT = 5;
export const AUTO_PRODUCER_DEBT_MAX_COUNT = 2;
export const SCRAP_PRODUCER_MAX_COUNT = 2;

export const AUTO_PRODUCERS: readonly AutoProducerDef[] = Object.freeze([
  Object.freeze({
    id: 'hydroponic' as AutoProducerId,
    name: '水耕バイオ培養槽',
    description: `「軌道スピルリナ株」×4〜6を生産（借金中最大${AUTO_PRODUCER_DEBT_MAX_COUNT}台／完済後最大${AUTO_PRODUCER_MAX_COUNT}台）`,
    baseCost: 1000,
    maxCount: AUTO_PRODUCER_MAX_COUNT,
    maxCountWhileInDebt: AUTO_PRODUCER_DEBT_MAX_COUNT,
    requiredGateStage: 0,
    outputQtyRange: Object.freeze([4, 6] as const),
    outputItemIds: Object.freeze(['food_p1_base']),
  }),
  Object.freeze({
    id: 'solar' as AutoProducerId,
    name: 'ソーラー蓄電ラック',
    description: `「太陽光蓄電セル」×3〜5を生産（借金中最大${AUTO_PRODUCER_DEBT_MAX_COUNT}台／完済後最大${AUTO_PRODUCER_MAX_COUNT}台）`,
    baseCost: 2000,
    maxCount: AUTO_PRODUCER_MAX_COUNT,
    maxCountWhileInDebt: AUTO_PRODUCER_DEBT_MAX_COUNT,
    requiredGateStage: 0,
    outputQtyRange: Object.freeze([3, 5] as const),
    outputItemIds: Object.freeze(['gad_p1_base']),
  }),
  Object.freeze({
    id: 'scrap' as AutoProducerId,
    name: 'スクラップ回収ドローン',
    description: `「ジャンク系基礎素材（ランダム）」×3〜5を回収（最大${SCRAP_PRODUCER_MAX_COUNT}台）`,
    baseCost: 3000,
    maxCount: SCRAP_PRODUCER_MAX_COUNT,
    requiredGateStage: 0,
    outputQtyRange: Object.freeze([3, 5] as const),
    outputItemIds: Object.freeze(['food_g_base', 'med_g_base', 'gad_g_base', 'arm_g_base']),
  }),
  Object.freeze({
    id: 'nano' as AutoProducerId,
    name: '無重力菌糸ラボ',
    description: `「発光マイセリウム」×2〜4を培養（最大${AUTO_PRODUCER_MAX_COUNT}台）`,
    baseCost: 12000,
    maxCount: AUTO_PRODUCER_MAX_COUNT,
    requiredGateStage: 0,
    outputQtyRange: Object.freeze([2, 4] as const),
    outputItemIds: Object.freeze(['med_p1_base']),
  }),
  Object.freeze({
    id: 'debris' as AutoProducerId,
    name: '星間ダスト凝縮炉',
    description: `「星間ダスト結晶塊」×2〜4を凝縮（ゲート修復3/${GATE_MAX_STAGE}で解禁・最大${AUTO_PRODUCER_MAX_COUNT}台）`,
    baseCost: 36000,
    maxCount: AUTO_PRODUCER_MAX_COUNT,
    requiredGateStage: 3,
    outputQtyRange: Object.freeze([2, 4] as const),
    outputItemIds: Object.freeze(['arm_p2_base']),
  }),
]);

export const GATE_CONFIG = Object.freeze({
  partialPayRatio: 0.1,
});

export const GATE_STAGES: readonly GateStageDef[] = Object.freeze([
  Object.freeze({
    stage: 1,
    name: '外縁ビーコン＆補給処復旧',
    cost: 20000,
    parts: Object.freeze([
      Object.freeze({ kind: 'specific', label: '港の焼きクラッカー', itemId: 'food_r1_mid', qty: 5 }),
      Object.freeze({ kind: 'specific', label: '再生パワーパック', itemId: 'gad_r1_mid', qty: 5 }),
    ]),
    rewardSummary: '定期行商の来航周期短縮（10日→8日）／ 来客数アップ ／ 市場の仕入れ枠拡大',
  }),
  Object.freeze({
    stage: 2,
    name: '大型旅客ドック再生',
    cost: 35000,
    parts: Object.freeze([
      Object.freeze({ kind: 'specific', label: '復刻コンビーフ缶', itemId: 'food_f1_mid', qty: 5 }),
      Object.freeze({ kind: 'specific', label: '改造プラズマカッター', itemId: 'arm_f1_mid', qty: 5 }),
    ]),
    rewardSummary: '定期行商の来航周期短縮（8日→6日・深域便解禁）／ まとめ買い増 ／ 市場の仕入れ枠拡大',
  }),
  Object.freeze({
    stage: 3,
    name: '主動力コンデンサ置換',
    cost: 120000,
    parts: Object.freeze([
      Object.freeze({
        kind: 'category',
        label: '機器完成品（基準売値700 CR以上）',
        hintLabel: '700 CR級の機器',
        minSellPrice: 700,
        genre: 'gad',
        excludeMutationKinds: Object.freeze(['key'] as const),
        qty: 7,
      }),
      Object.freeze({
        kind: 'category',
        label: '薬品完成品（基準売値700 CR以上）',
        hintLabel: '700 CR級の薬品',
        minSellPrice: 700,
        genre: 'med',
        excludeMutationKinds: Object.freeze(['key'] as const),
        qty: 7,
      }),
    ]),
    rewardSummary: '自動生産「星間ダスト凝縮炉」解禁 ／ 市場の仕入れ枠拡大',
  }),
  Object.freeze({
    stage: 4,
    name: '位相制御リング再構築',
    cost: 200000,
    parts: Object.freeze([
      Object.freeze({
        kind: 'category',
        label: '完成品（基準売値1,800 CR以上）',
        hintLabel: '1,800 CR級の完成品',
        minSellPrice: 1800,
        excludeMutationKinds: Object.freeze(['key'] as const),
        qty: 20,
      }),
    ]),
    rewardSummary: '定期行商の来航周期短縮（6日→5日・両便同時陳列）／ サルベージ深宙域の効率UP ／ 市場の仕入れ枠拡大',
  }),
  Object.freeze({
    stage: 5,
    name: '跳躍支援システム確立',
    cost: 400000,
    parts: Object.freeze([
      Object.freeze({ kind: 'specific', label: '開拓一番船の黄金保存果', itemId: 'food_f3_mut', qty: 1 }),
      Object.freeze({ kind: 'specific', label: '星間跳躍・位相保護アンプル', itemId: 'med_f3_mut', qty: 1 }),
    ]),
    rewardSummary: '探査機の同時派遣枠+1機 ／ 来客数アップ ／ 市場の仕入れ枠拡大',
  }),
  Object.freeze({
    stage: 6,
    name: '星間ゲート再起動',
    cost: 600000,
    parts: Object.freeze([
      Object.freeze({ kind: 'specific', label: '古代星間ゲート主動力コア', itemId: 'gad_f3_mut', qty: 1 }),
      Object.freeze({ kind: 'specific', label: '航路防衛イージス迎撃砲', itemId: 'arm_f3_mut', qty: 1 }),
    ]),
    rewardSummary: '星間ゲート再起動＆エンディング達成 ／ 市場の仕入れ枠拡大',
  }),
]);

export const BONUS_BANQUET_CONFIG = Object.freeze({
  title: '辺境の星間大宴会',
  badgeLabel: '星間大宴会 主催',
  cost: 100_000,
  partialPayStep: 10_000,
  requiredItems: Object.freeze([
    Object.freeze({ itemId: 'food_e1_mut', sourceLabel: '定期行商・外縁便' }),
    Object.freeze({ itemId: 'food_e2_mut', sourceLabel: '定期行商・深域便' }),
    Object.freeze({ itemId: 'food_f2_vintage_final', sourceLabel: 'サルベージ中宙域' }),
  ] as const),
  buff: Object.freeze({
    genre: 'food' as GenreId,
    routes: Object.freeze(['e1', 'e2', 'f2'] as readonly ItemRoute[]),
    priceMultiplier: 1.1,
  }),
  unlockStoryId: 'bonus_banquet_unlock' as StoryBeatId,
  clearStoryId: 'bonus_banquet_clear' as StoryBeatId,
});

export const UI_CONFIG = Object.freeze({
  maxLogEntries: 150,
  visibleLogEntries: 70,
  toastDurationMs: 2000,
  unlockToastDurationMs: 3500,
  confirmArmTimeoutMs: 2500,
  droneRuleHistoryLimit: 50,
  itemIconBasePath: '/assets/icons/items',
  itemIconExt: 'svg',
  itemIconSize: 24,
});
